#!/usr/bin/env node
/**
 * M2M Studio — fidelity scorer (Phase A / A3).
 *
 *   npm run fidelity -- --reference ref.mp4 --candidate film.mp4
 *
 * Compares a rendered film against a reference at matching timestamps and reports
 * a per-frame SSIM score, a whole-film mean, and the worst frames with their
 * timestamps. This is the measurement contract that makes "it matches the
 * reference" a claim instead of a vibe.
 *
 * Both videos are decoded in headless Chromium (the same browser the studio
 * ships in), so what is scored is what a viewer sees. No model weights, no
 * network, no server.
 *
 * Exits non-zero when the fidelity contract fails, so it can gate CI.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fail, parseArgs, withAppPage } from './lib/browserHarness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const USAGE = `Usage:
  npm run fidelity -- --reference <ref.mp4> --candidate <film.mp4> [options]

Options:
  --report <file>     Write the full JSON report here (default: <candidate>.fidelity.json)
  --threshold <n>     Per-frame pass score (default: 0.90)
  --frames <n>        Frames to sample (default: 60)
  --quiet             Only print the final summary

Exit codes:
  0  contract holds (mean >= threshold and >= 90% of frames pass)
  1  contract failed, or the inputs could not be read`;

async function main() {
  const { flags } = parseArgs(process.argv.slice(2));
  if (flags.help) fail('', USAGE);

  const referencePath = flags.reference ? path.resolve(process.cwd(), String(flags.reference)) : null;
  const candidatePath = flags.candidate ? path.resolve(process.cwd(), String(flags.candidate)) : null;
  if (!referencePath || !candidatePath) fail('Both --reference and --candidate are required.', USAGE);
  for (const [label, file] of [['reference', referencePath], ['candidate', candidatePath]]) {
    if (!fs.existsSync(file)) fail(`${label} not found: ${file}`, USAGE);
  }

  const threshold = flags.threshold !== undefined ? Number(flags.threshold) : 0.9;
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1) {
    fail(`--threshold must be between 0 and 1, got ${flags.threshold}`, USAGE);
  }
  const sampleCount = flags.frames !== undefined ? Math.max(2, Math.floor(Number(flags.frames))) : 60;
  const quiet = Boolean(flags.quiet);
  const log = (line) => {
    if (!quiet) process.stdout.write(`${line}\n`);
  };

  log(`M2M fidelity — ${path.basename(candidatePath)} vs ${path.basename(referencePath)}`);

  const toDataUrl = (file) => `data:video/mp4;base64,${fs.readFileSync(file).toString('base64')}`;
  const referenceUrl = toDataUrl(referencePath);
  const candidateUrl = toDataUrl(candidatePath);

  const result = await withAppPage(ROOT, async (page) => {
    return page.evaluate(
      async ({ referenceUrl, candidateUrl, sampleCount, threshold }) => {
        const ssim = await import('/src/export/ssim.ts');

        /** Load a video from a data URL and report its duration and dimensions. */
        const loadVideo = (url) =>
          new Promise((resolve, reject) => {
            const video = document.createElement('video');
            video.muted = true;
            video.playsInline = true;
            video.preload = 'auto';
            video.src = url;
            video.onloadedmetadata = () => {
              if (!Number.isFinite(video.duration) || video.duration <= 0) {
                reject(new Error('Video reported no duration.'));
                return;
              }
              resolve(video);
            };
            video.onerror = () => reject(new Error('Video failed to decode.'));
          });

        /** Seek to a time and return the frame's RGBA pixels. */
        const grabFrame = (video, timeSec, width, height) =>
          new Promise((resolve, reject) => {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            const onSeeked = () => {
              video.removeEventListener('seeked', onSeeked);
              try {
                ctx.drawImage(video, 0, 0, width, height);
                resolve(ctx.getImageData(0, 0, width, height).data);
              } catch (error) {
                reject(error);
              }
            };
            video.addEventListener('seeked', onSeeked);
            video.currentTime = Math.min(timeSec, Math.max(0, video.duration - 0.001));
          });

        let reference;
        let candidate;
        try {
          reference = await loadVideo(referenceUrl);
          candidate = await loadVideo(candidateUrl);
        } catch (error) {
          return { ok: false, error: error.message };
        }

        // Score at the candidate's resolution: the reference is resampled to it,
        // so a 4K reference and a 1080p render are still comparable.
        const width = candidate.videoWidth;
        const height = candidate.videoHeight;
        if (!width || !height) return { ok: false, error: 'Candidate has no video dimensions.' };

        const duration = Math.min(reference.duration, candidate.duration);
        if (duration <= 0) return { ok: false, error: 'No overlapping duration to compare.' };

        const frames = [];
        for (let i = 0; i < sampleCount; i++) {
          // Sample at frame centres so we never land exactly on a cut boundary.
          const timeSec = ((i + 0.5) / sampleCount) * duration;
          const refPixels = await grabFrame(reference, timeSec, width, height);
          const candPixels = await grabFrame(candidate, timeSec, width, height);
          const scored = ssim.ssimRgba(refPixels, candPixels, width, height);
          frames.push({
            frame: i,
            timeSec,
            score: scored.score,
            // Unweighted SSIM, kept so a surprising score can be explained: a big
            // gap between the two means the frames differ only in empty space.
            plainScore: scored.plainScore,
            brokenFraction: scored.brokenFraction,
          });
        }

        const report = ssim.buildFidelityReport(frames, { threshold });
        return {
          ok: true,
          width,
          height,
          referenceDuration: reference.duration,
          candidateDuration: candidate.duration,
          comparedDuration: duration,
          report,
        };
      },
      { referenceUrl, candidateUrl, sampleCount, threshold }
    );
  });

  if (!result.ok) fail(`Fidelity scoring failed: ${result.error}`, USAGE);

  const reportPath = path.resolve(
    process.cwd(),
    String(flags.report ?? `${candidatePath}.fidelity.json`)
  );
  const payload = {
    tool: 'm2m-fidelity',
    version: 1,
    reference: path.basename(referencePath),
    candidate: path.basename(candidatePath),
    width: result.width,
    height: result.height,
    referenceDuration: result.referenceDuration,
    candidateDuration: result.candidateDuration,
    comparedDuration: result.comparedDuration,
    threshold,
    meanScore: result.report.meanScore,
    meanPlainScore:
      result.report.frames.reduce((sum, frame) => sum + (frame.plainScore ?? frame.score), 0) /
      Math.max(1, result.report.frames.length),
    passFraction: result.report.passFraction,
    passed: result.report.passed,
    framesCompared: result.report.framesCompared,
    worstFrames: result.report.worstFrames,
    frames: result.report.frames,
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(payload, null, 2)}\n`);

  const pct = (value) => `${(value * 100).toFixed(1)}%`;
  process.stdout.write(
    `${result.report.passed ? 'PASS' : 'FAIL'}: mean SSIM ${result.report.meanScore.toFixed(4)} ` +
      `(threshold ${threshold}), ${pct(result.report.passFraction)} of ${result.report.framesCompared} frames pass\n`
  );
  if (result.report.worstFrames.length > 0) {
    process.stdout.write('  worst frames:\n');
    for (const frame of result.report.worstFrames.slice(0, 5)) {
      process.stdout.write(
        `    ${frame.timeSec.toFixed(2)}s  score ${frame.score.toFixed(4)}  ` +
          `(${pct(frame.brokenFraction)} of frame wrong)\n`
      );
    }
  }
  process.stdout.write(`  report: ${path.relative(process.cwd(), reportPath)}\n`);

  if (!result.report.passed) process.exit(1);
}

main().catch((error) => {
  process.stderr.write(`\n${error?.stack ?? error}\n`);
  process.exit(1);
});
