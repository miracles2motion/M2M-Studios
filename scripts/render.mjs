#!/usr/bin/env node
/**
 * M2M Studio — headless render CLI (Phase A / A2).
 *
 *   npm run render -- project.json --out film.mp4 --report hashes.json
 *
 * Renders a project without opening the app, using the app's own export engine
 * inside headless Chromium. There is deliberately no second renderer: a CLI pass
 * has to predict an export pass, or the tool is worthless for CI.
 *
 * Emits:
 *   - the encoded film (mp4 by default)
 *   - a JSON report with a SHA-256 hash of every rendered frame, so two renders
 *     can be proven identical or the first divergent frame can be named
 *   - optionally, PNG frames on disk (`--frames <dir>`) for the fidelity scorer
 *
 * Exits non-zero when the project fails schema validation or the render fails.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fail, parseArgs, withAppPage } from './lib/browserHarness.mjs';
import { applyLoudnessMaster, parseTargetLufs } from './lib/loudnessMaster.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const USAGE = `Usage:
  npm run render -- <project.json> [options]

Options:
  --out <file>        Output film path (default: <project-slug>.mp4)
  --report <file>     Per-frame hash report path (default: <out>.hashes.json)
  --frames <dir>      Also write PNG frames here (for the fidelity scorer)
  --format <fmt>      mp4 | webm (default: mp4)
  --tier <tier>       Resolution tier override (e.g. 1080p, 720p)
  --lufs <LUFS>       Broadcast mastering pass (ffmpeg loudnorm + bounded x264, MP4 only)
  --no-audio          Skip the audio mix
  --no-hashes         Skip the per-frame hash pass (faster, weaker verification)
  --validate-only     Validate the project and exit without rendering
  --quiet             Only print the final summary line`;

async function main() {
  const { flags, positional } = parseArgs(process.argv.slice(2));
  if (flags.help || positional.length === 0) fail('No project file given.', USAGE);

  const projectPath = path.resolve(process.cwd(), positional[0]);
  if (!fs.existsSync(projectPath)) fail(`Project not found: ${projectPath}`, USAGE);

  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(projectPath, 'utf8'));
  } catch (error) {
    fail(`Project is not valid JSON: ${error.message}`, USAGE);
  }

  // A project file may be a bare doc or a wrapper with `doc` inside (the export
  // format). Accept both so the CLI takes whatever the app hands you.
  const docInput = raw && typeof raw === 'object' && raw.doc ? raw.doc : raw;

  const format = String(flags.format ?? 'mp4').toLowerCase();

  let targetLufs = null;
  try {
    targetLufs = parseTargetLufs(flags.lufs);
  } catch (error) {
    fail(error.message, USAGE);
  }
  if (targetLufs !== null && flags['no-audio']) fail('--lufs needs an audio track; remove --no-audio.', USAGE);
  if (targetLufs !== null && format !== 'mp4') fail('--lufs mastering writes MP4 (libx264/AAC); use --format mp4.', USAGE);
  if (!['mp4', 'webm'].includes(format)) fail(`Unsupported format: ${format}`, USAGE);

  const slug =
    String(docInput?.title ?? 'm2m-film')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'm2m-film';
  const outPath = path.resolve(process.cwd(), String(flags.out ?? `${slug}.${format}`));
  const reportPath = path.resolve(process.cwd(), String(flags.report ?? `${outPath}.hashes.json`));
  const framesDir = flags.frames ? path.resolve(process.cwd(), String(flags.frames)) : null;
  const quiet = Boolean(flags.quiet);
  const wantHashes = !flags['no-hashes'];

  const log = (line) => {
    if (!quiet) process.stdout.write(`${line}\n`);
  };

  log(`M2M render — ${path.basename(projectPath)}`);

  const result = await withAppPage(ROOT, async (page) => {
    // Stream progress out of the page so a stall is visible instead of silent.
    await page.exposeFunction('__m2mProgress', (stage, detail) => {
      if (!quiet) process.stdout.write(`  [${stage}] ${detail}\n`);
    });

    return page.evaluate(
      async ({ docInput, format, tier, includeAudio, validateOnly, wantFrames, wantHashes }) => {
        const report = (stage, detail) => {
          try {
            window.__m2mProgress?.(stage, detail);
          } catch {
            /* progress is best-effort */
          }
        };

        const engine = await import('/src/export/videoExportEngine.ts');
        const types = await import('/src/types/motionDoc.ts');
        const events = await import('/src/audio/eventsBus.ts');
        report('boot', 'engine modules loaded');

        // 1. Validate through the same schema the editor uses. A project that
        //    fails here would fail in the app too, so the CLI refuses it.
        const parsed = types.motionDocSchema.safeParse(docInput);
        if (!parsed.success) {
          return {
            ok: false,
            stage: 'validate',
            issues: parsed.error.issues.slice(0, 20).map((issue) => ({
              path: issue.path.join('.'),
              message: issue.message,
            })),
          };
        }
        const doc = parsed.data;
        report('validate', `${doc.title} — ${doc.beats.length} beats, schema valid`);
        if (validateOnly) {
          return { ok: true, stage: 'validate', title: doc.title, beats: doc.beats.length };
        }

        const dims = types.resolvePixelDimensions(doc.format.aspectRatio, tier ?? doc.format.resolutionTier);
        const width = dims.width - (dims.width % 2);
        const height = dims.height - (dims.height % 2);
        const fps = doc.format.fps;
        const durationSec = Math.max(0.5, events.computeEffectivePlaybackDurationSec(doc));
        const totalFrames = Math.max(1, Math.round(durationSec * fps));
        report('plan', `${width}x${height} @ ${fps}fps, ${totalFrames} frames, ${durationSec.toFixed(2)}s`);

        // 2. Encode the deliverable first, through the shipped export path. If the
        //    hash pass later runs out of memory, the film still exists.
        report('encode', 'starting export');
        const outcome = await engine.exportStudioDeliverable({
          doc,
          format,
          resolutionTier: tier ?? doc.format.resolutionTier,
          includeAudio,
        });
        if (!outcome.ok || !outcome.blob) {
          return { ok: false, stage: 'encode', error: outcome.error ?? 'Export returned no blob.' };
        }
        report('encode', `done — ${outcome.encoderLabel}, ${outcome.elapsedMs}ms`);

        const buffer = new Uint8Array(await outcome.blob.arrayBuffer());
        let binary = '';
        const CHUNK = 0x8000;
        for (let i = 0; i < buffer.length; i += CHUNK) {
          binary += String.fromCharCode.apply(null, buffer.subarray(i, i + CHUNK));
        }
        const filmBase64 = btoa(binary);

        // 3. Optional: render every frame through the canonical frame renderer and
        //    hash the pixels. Hashing encoded bytes would measure the encoder, not
        //    the film; hashing rendered frames is what makes two machines comparable.
        let hashes = null;
        let framePngs = null;
        if (wantHashes || wantFrames) {
          report('frames', 'preloading media');
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return { ok: false, stage: 'frames', error: 'No 2D context available.' };

          const loadedImages = await engine.preloadDocImages(doc);
          const loadedVideos = await engine.preloadDocVideos(doc);
          const any3D = doc.beats.some((beat) =>
            (beat.layers ?? []).some((layer) => layer.kind === 'model3d' || layer.kind === 'rig_anchor')
          );
          const threeRig = any3D ? new engine.OffscreenThreeExportRig(width, height) : null;
          // Ink-Story-Shorts Phase 5: await cut-out rig textures before Frame 0
          // so hashing/capturing never races an SVG decode.
          if (threeRig) await threeRig.prepareCutoutRigs(doc);
          report('frames', `rendering ${totalFrames} frames${any3D ? ' (3D rig)' : ''}`);

          hashes = [];
          framePngs = wantFrames ? [] : null;
          for (let frame = 0; frame < totalFrames; frame++) {
            const timeSec = frame / fps;
            ctx.clearRect(0, 0, width, height);
            engine.renderMotionDocSubframeToCtx({
              ctx,
              doc,
              timeSec,
              width,
              height,
              threeRig,
              loadedImages,
              loadedVideos,
            });
            const pixels = ctx.getImageData(0, 0, width, height).data;
            const digest = await crypto.subtle.digest('SHA-256', pixels);
            hashes.push(
              Array.from(new Uint8Array(digest))
                .map((b) => b.toString(16).padStart(2, '0'))
                .join('')
            );
            if (framePngs) framePngs.push(canvas.toDataURL('image/png'));
            if (frame % 30 === 0 || frame === totalFrames - 1) {
              report('frames', `${frame + 1}/${totalFrames}`);
            }
          }
        }

        return {
          ok: true,
          stage: 'done',
          title: doc.title,
          width,
          height,
          fps,
          totalFrames,
          durationSec,
          encoderLabel: outcome.encoderLabel,
          elapsedMs: outcome.elapsedMs,
          hashes,
          framePngs,
          filmBase64,
        };
      },
      {
        docInput,
        format,
        tier: flags.tier ? String(flags.tier) : undefined,
        includeAudio: !flags['no-audio'],
        validateOnly: Boolean(flags['validate-only']),
        wantFrames: Boolean(framesDir),
        wantHashes,
      }
    );
  });

  if (!result.ok) {
    if (result.stage === 'validate') {
      process.stderr.write('\nProject failed schema validation:\n');
      for (const issue of result.issues ?? []) {
        process.stderr.write(`  ${issue.path || '(root)'}: ${issue.message}\n`);
      }
      process.exit(1);
    }
    fail(`Render failed at ${result.stage}: ${result.error}`, USAGE);
  }

  if (result.stage === 'validate') {
    process.stdout.write(`OK: ${result.title} — ${result.beats} beats, schema valid.\n`);
    return;
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, Buffer.from(result.filmBase64, 'base64'));

  // Optional broadcast mastering (Phase 5): loudnorm to the target LUFS with
  // bounded x264 rate control. Replaces the film in place; the report below
  // (bytes + film hash) is measured after mastering.
  let mastering = null;
  if (targetLufs !== null) {
    const masteredPath = `${outPath}.mastering.mp4`;
    // v0.14.19 (Part 0.5): thread the FULL mastering payload (measured /
    // final LUFS, correction passes, filter) into report.mastering — the
    // return value already is the describeMastering summary plus metrics.
    mastering = await applyLoudnessMaster({ input: outPath, output: masteredPath, lufs: targetLufs });
    fs.renameSync(masteredPath, outPath);
    process.stdout.write(`    mastered: loudnorm ${mastering.audioFilter}, ${mastering.video}\n`);
  }

  if (framesDir && result.framePngs) {
    fs.mkdirSync(framesDir, { recursive: true });
    result.framePngs.forEach((dataUrl, index) => {
      const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      fs.writeFileSync(
        path.join(framesDir, `frame-${String(index).padStart(5, '0')}.png`),
        Buffer.from(base64, 'base64')
      );
    });
  }

  const report = {
    tool: 'm2m-render',
    version: 1,
    project: path.basename(projectPath),
    title: result.title,
    width: result.width,
    height: result.height,
    fps: result.fps,
    totalFrames: result.totalFrames,
    durationSec: result.durationSec,
    encoderLabel: result.encoderLabel,
    elapsedMs: result.elapsedMs,
    filmBytes: fs.statSync(outPath).size,
    // The whole point: a stable per-frame fingerprint of the rendered film.
    frameHashes: result.hashes,
    filmHash: await sha256File(outPath),
    mastering,
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);

  process.stdout.write(
    `OK: ${path.relative(process.cwd(), outPath)} — ${result.totalFrames} frames, ` +
      `${result.width}x${result.height} @ ${result.fps}fps, ${(report.filmBytes / 1024 / 1024).toFixed(2)} MB\n` +
      `    report: ${path.relative(process.cwd(), reportPath)}\n`
  );
}

async function sha256File(filePath) {
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

main().catch((error) => {
  process.stderr.write(`\n${error?.stack ?? error}\n`);
  process.exit(1);
});
