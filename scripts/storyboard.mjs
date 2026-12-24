#!/usr/bin/env node
/**
 * M2M Studio — headless 3-frame Storyboard PNG (no app UI needed).
 *
 *   node scripts/storyboard.mjs <project.json> [--out sheet.png] [--frames dir]
 *                               [--density 3-frame|1-frame] [--thumb 720]
 *
 * Drives the SHIPPED Storyboard path (`renderStoryboardColumns` +
 * `exportStoryboardSheetPng`) inside headless Chromium, so what lands on disk
 * is byte-for-byte the same renderer the Studio's Storyboard PNG button uses.
 * Progress stops for `3-frame` are Intro 0.18 / Mid 0.55 / Settled 0.88.
 *
 * Requires a Chromium binary (Playwright's CDN is not reachable here):
 *   M2M_CHROMIUM_EXE=/tmp/chromium M2M_CHROMIUM_LIBS=/tmp/al2023/lib \
 *     node scripts/storyboard.mjs project.json --out sheet.png
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fail, parseArgs, withAppPage } from './lib/browserHarness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const USAGE = `Usage:
  node scripts/storyboard.mjs <project.json> [options]

Options:
  --out <file>      Composite sheet PNG (default: <title>-storyboard.png)
  --frames <dir>    Also write the individual frames as PNGs
  --density <d>     3-frame (default) | 1-frame
  --thumb <px>      Longest frame edge in px (default 720)
  --quiet           Only print the output paths`;

function dataUrlToFile(dataUrl, filePath) {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.from(base64, 'base64'));
}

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
  const docInput = raw && typeof raw === 'object' && raw.doc ? raw.doc : raw;

  const density = String(flags.density ?? '3-frame');
  if (!['1-frame', '3-frame'].includes(density)) fail(`Unsupported density: ${density}`, USAGE);
  const thumb = Number(flags.thumb ?? 720);
  const quiet = Boolean(flags.quiet);
  const log = (line) => {
    if (!quiet) process.stdout.write(`${line}\n`);
  };

  const slug =
    String(docInput?.title ?? 'm2m-film')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'm2m-film';
  const outPath = path.resolve(process.cwd(), String(flags.out ?? `${slug}-storyboard.png`));
  const framesDir = flags.frames ? path.resolve(process.cwd(), String(flags.frames)) : null;

  log(`M2M storyboard — ${path.basename(projectPath)} (${density})`);

  const result = await withAppPage(ROOT, async (page) => {
    await page.exposeFunction('__m2mProgress', (stage, detail) => {
      if (!quiet) process.stdout.write(`  [${stage}] ${detail}\n`);
    });
    return page.evaluate(
      async ({ docInput, density, thumb }) => {
        const report = (stage, detail) => {
          try {
            window.__m2mProgress?.(stage, detail);
          } catch {
            /* progress is best-effort */
          }
        };
        const sb = await import('/src/export/storyboardExport.ts');
        const types = await import('/src/types/motionDoc.ts');
        const parsed = types.motionDocSchema.safeParse(docInput);
        if (!parsed.success) {
          return {
            ok: false,
            stage: 'validate',
            issues: parsed.error.issues.slice(0, 20).map((i) => ({
              path: i.path.join('.'),
              message: i.message,
            })),
          };
        }
        const doc = parsed.data;
        report('validate', `${doc.title} — ${doc.beats.length} beat(s), schema valid`);

        const columns = await sb.renderStoryboardColumns(doc, {
          density,
          maxThumbEdge: thumb,
          onProgress: (pct, msg) => report('render', `${pct}% ${msg}`),
        });
        const sheet = await sb.exportStoryboardSheetPng(doc, { density, columns });
        return {
          ok: true,
          sheetDataUrl: sheet.dataUrl,
          sheetWidth: sheet.width,
          sheetHeight: sheet.height,
          elapsedMs: sheet.elapsedMs,
          warnings: sheet.warnings ?? [],
          columns: columns.map((col) => ({
            role: col.role,
            scriptLine: col.scriptLine,
            frames: col.frames.map((f) => ({
              label: f.label,
              timeSec: f.timeSec,
              progress: f.progress,
              dataUrl: f.dataUrl,
            })),
          })),
        };
      },
      { docInput, density, thumb }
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
    fail(`Storyboard failed at ${result.stage}: ${result.error ?? 'unknown'}`, USAGE);
  }

  dataUrlToFile(result.sheetDataUrl, outPath);
  log(`OK: ${path.relative(process.cwd(), outPath)} — ${result.sheetWidth}x${result.sheetHeight}, ${result.elapsedMs}ms`);

  if (framesDir) {
    fs.mkdirSync(framesDir, { recursive: true });
    for (const col of result.columns) {
      const roleSlug = col.role.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      for (const frame of col.frames) {
        const file = path.join(framesDir, `${roleSlug}-${frame.label.toLowerCase()}-${frame.timeSec.toFixed(1)}s.png`);
        dataUrlToFile(frame.dataUrl, file);
        log(`    ${path.relative(process.cwd(), file)}`);
      }
    }
  }
  if (result.warnings.length) log(`warnings: ${result.warnings.join('; ')}`);
}

main().catch((error) => {
  process.stderr.write(`\n${error?.stack ?? error}\n`);
  process.exit(1);
});
