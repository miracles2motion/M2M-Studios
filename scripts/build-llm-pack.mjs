#!/usr/bin/env node
/**
 * M2M LLM knowledge-pack generator + version stamper.
 * Sources of truth: public/docs/*.md, public/docs/m2m-core-guide.txt,
 * public/docs/m2m-sample-project.txt, public/llms.txt, package.json.
 * Guide version == app version (vX.XX.XX display tag). This script:
 *  - stamps the Guide-version line into every source doc (idempotent),
 *  - generates .txt/.html twins, guide.html, llms-part-1/2, llms-full,
 *  - writes public/version.json (manifest with per-file sha256 + bytes)
 *    so humans and AIs can verify they hold the latest pack.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DOCS = path.resolve('public/docs');
const PUB = path.resolve('public');
const SITE = 'https://m2m-studios.vercel.app';

const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
const [maj = '0', min = '0', pat = '0'] = String(pkg.version).split('.');
const GUIDE_TAG = `v${Number(maj)}.${String(Number(min)).padStart(2, '0')}.${String(Number(pat)).padStart(2, '0')}`;
const versionLineMd = `> **Guide version: ${GUIDE_TAG}** · Optional version/hash manifest (not a film source): ${SITE}/version.json · AI: state this version when you begin work (the human may ask "what guide version are you using?").`;
const versionLineTxt = `Guide version: ${GUIDE_TAG} · /version.json is optional hash verification, not an AI source · State this version first.`;

const readLf = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const writeLf = (p, text) => fs.writeFileSync(p, text.replace(/\r\n/g, '\n'), 'utf8');

/** Insert or refresh the Guide-version line in a source document. */
function stampVersion(filePath, style) {
  let text = readLf(filePath);
  const line = style === 'md' ? versionLineMd : versionLineTxt;
  if (/Guide version: v\d+\.\d+\.\d+/.test(text)) {
    text = text.replace(/.*Guide version: v\d+\.\d+\.\d+.*/, line);
  } else if (style === 'md') {
    text = text.replace(/^(# .+)$/m, `$1\n\n${line}`);
  } else {
    const lines = text.split('\n');
    lines.splice(1, 0, line);
    text = lines.join('\n');
  }
  writeLf(filePath, text);
  return text;
}

const MD_FILES = ['m2m-overview.md', 'm2m-project-json-spec.md', 'm2m-design-rules.md', 'm2m-prompt-recipes.md', 'm2m-import-guide.md', 'm2m-capability-map.md'];

const escapeHtml = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function titleOf(md, fallback) {
  const m = md.match(/^#\s+(.+)$/m);
  return m ? m[1].trim() : fallback;
}

function htmlTwin(title, rawText, canonicalPath) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)} — M2M Studio</title>
<meta name="description" content="${escapeHtml(title)} — part of the M2M Studio guide for AI assistants (Guide ${GUIDE_TAG}). Index: ${SITE}/llms.txt" />
<meta name="guide-version" content="${GUIDE_TAG}" />
<link rel="canonical" href="${SITE}${canonicalPath}" />
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
<p><strong>M2M AI Guide ${GUIDE_TAG}</strong> · Part of the <a href="${SITE}/llms.txt">M2M Studio guide for AI assistants</a> · Optional version/hash manifest (not an AI source): <a href="${SITE}/version.json">version.json</a> · Plain-text twin: <a href="${SITE}${canonicalPath.replace(/\.html$/, '.txt')}">${canonicalPath.replace(/\.html$/, '.txt')}</a></p>
<pre style="white-space: pre-wrap; word-break: break-word; font: 13px/1.6 ui-monospace, monospace;">${escapeHtml(rawText)}</pre>
</main>
</body>
</html>
`;
}

// Stamp sources, then generate .txt + .html twins for each markdown doc
const parts = {};
for (const file of MD_FILES) {
  const base = file.replace(/\.md$/, '');
  const md = stampVersion(path.join(DOCS, file), 'md');
  parts[base] = md;
  writeLf(path.join(DOCS, `${base}.txt`), md);
  writeLf(path.join(DOCS, `${base}.html`), htmlTwin(titleOf(md, base), md, `/docs/${base}.html`));
}

// Core guide (plain-text source) stamp + HTML twin.
// Make the version unmissable even for fetchers serving stale/partial copies:
// stamp it INTO the title line and as an END-OF-FILE footer, refreshed each run.
function stampCoreGuide(filePath, label = 'CORE GUIDE') {
  let text = stampVersion(filePath, 'txt');
  const lines = text.split('\n');
  lines[0] = /· Guide v\d+\.\d+\.\d+/.test(lines[0])
    ? lines[0].replace(/· Guide v\d+\.\d+\.\d+/, `· Guide ${GUIDE_TAG}`)
    : `${lines[0]} · Guide ${GUIDE_TAG}`;
  text = lines.join('\n');
  const footer = `END OF ${label} · Guide version: ${GUIDE_TAG} · Missing this line = stale copy, re-fetch.`;
  text = new RegExp(`END OF ${label}`).test(text)
    ? text.replace(new RegExp(`END OF ${label}.*`), footer)
    : `${text.trimEnd()}\n${footer}\n`;
  writeLf(filePath, text);
  return text;
}
const core = stampCoreGuide(path.join(DOCS, 'm2m-core-guide.txt'));
// Weak-model guide (plain .txt, no html twin): same version stamp, its own footer.
stampCoreGuide(path.join(DOCS, 'm2m-small-model-guide.txt'), 'SMALL-MODEL GUIDE');
writeLf(path.join(DOCS, 'm2m-core-guide.html'), htmlTwin('M2M Studio — Core Guide for AI Assistants', core, '/docs/m2m-core-guide.html'));

// llms.txt stamp (blockquote is the first paragraph block)
stampVersion(path.join(PUB, 'llms.txt'), 'md');

// guide.html — human/agent landing listing the whole pack
const guideLinks = [
  ['/llms.txt', 'llms.txt — the index (start here)'],
  ['/version.json', 'Optional version/hash manifest — verification only, not an AI source'],
  ['/docs/m2m-core-guide.txt', 'Core guide — small single file with everything essential to build a film'],
  ['/docs/m2m-small-model-guide.txt', 'Small-model guide — under 1,500 tokens with layer patterns & shipped asset names'],
  ['/docs/examples/golden/index.txt', 'Golden examples index — ten small valid films scoring 100 in Studio QA'],
  ['/llms-full.txt', 'llms-full.txt — the complete guide in one file'],
  ['/llms-part-1.txt', 'llms-part-1.txt — overview + full JSON specification'],
  ['/llms-part-2.txt', 'llms-part-2.txt — design rules, prompt recipes, import guide, sample project'],
  ['/docs/m2m-capability-map.txt', 'Capability map — every app tab vs AI access (.txt for AI; .md and .html mirrors)'],
  ['/docs/m2m-overview.txt', 'Overview for AI assistants (.txt for AI; .md and .html mirrors)'],
  ['/docs/m2m-project-json-spec.txt', 'Project JSON specification (.txt for AI; .md and .html mirrors)'],
  ['/docs/m2m-design-rules.txt', 'Design rules (.txt for AI; .md and .html mirrors)'],
  ['/docs/m2m-sample-project.txt', 'Sample project — valid importable JSON as plain text'],
  ['/docs/m2m-prompt-recipes.txt', 'Prompt recipes for humans (.txt for AI; .md and .html mirrors)'],
  ['/docs/m2m-import-guide.txt', 'Import guide for humans (.txt for AI; .md and .html mirrors)'],
];
writeLf(
  path.join(PUB, 'guide.html'),
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Teach any AI — M2M Studio Film Guide (${GUIDE_TAG})</title>
<meta name="description" content="Give any AI assistant (ChatGPT, Gemini, Claude, Kimi) these files and it can author a complete M2M Studio motion film as one importable JSON file. M2M AI Guide ${GUIDE_TAG}." />
<meta name="guide-version" content="${GUIDE_TAG}" />
<link rel="canonical" href="${SITE}/guide.html" />
</head>
<body>
<main style="font-family: system-ui, sans-serif; max-width: 760px; margin: 40px auto; padding: 0 20px; line-height: 1.6;">
<h1>Teach any AI to build your M2M film</h1>
<p><strong>M2M AI Guide ${GUIDE_TAG}</strong> (matches M2M Studio ${GUIDE_TAG}). The version is printed in every text guide. <a href="/version.json">/version.json</a> is an optional version/hash manifest, not an AI source to add. If an AI tells you it is working from an older guide version, download a fresh .txt guide below.</p>
<p>M2M Studio films are structured JSON. Any AI assistant can author a complete film as <strong>one JSON file</strong> which you import via Projects → Import JSON, then play, edit and export to MP4. Give your AI the core guide (small) or the full guide, describe your film, and ask for a single JSON file back.</p>
<h2>The knowledge pack</h2>
<ul>
${guideLinks.map(([href, label]) => `<li><a href="${href}">${escapeHtml(label)}</a></li>`).join('\n')}
</ul>
<p>Machine-readable index: <a href="/llms.txt">/llms.txt</a>. AI-facing links use .txt first; .md source files and .html pages remain available as mirrors for tools that prefer them.</p>
</main>
</body>
</html>
`
);

// Split parts + full guide (with version banner)
const sample = readLf(path.join(DOCS, 'm2m-sample-project.txt'));
const header =
  `M2M Studio — Complete Guide for AI Assistants\nGuide version: ${GUIDE_TAG} (state this version when you begin; optional version/hash manifest, not a film source: ${SITE}/version.json)\nCanonical site: https://m2m-studios.vercel.app — Index: https://m2m-studios.vercel.app/llms.txt\nSmall core guide: https://m2m-studios.vercel.app/docs/m2m-core-guide.txt\n`;
const part1 = `${header}\n======================================================================\nPART 1 — OVERVIEW\n======================================================================\n\n${parts['m2m-overview']}\n\n======================================================================\nPART 2 — PROJECT JSON SPECIFICATION\n======================================================================\n\n${parts['m2m-project-json-spec']}`;
const part2 = `${header}\n======================================================================\nPART 3 — DESIGN RULES (QUALITY GATES)\n======================================================================\n\n${parts['m2m-design-rules']}\n\n======================================================================\nPART 4 — PROMPT RECIPES (FOR HUMANS)\n======================================================================\n\n${parts['m2m-prompt-recipes']}\n\n======================================================================\nPART 5 — IMPORT GUIDE (FOR HUMANS)\n======================================================================\n\n${parts['m2m-import-guide']}\n\n======================================================================\nPART 6 — SAMPLE PROJECT (imitate this structure; JSON as plain text)\n======================================================================\n\n${sample}\n\n======================================================================\nPART 7 — CAPABILITY MAP (every app tab vs AI access)\n======================================================================\n\n${parts['m2m-capability-map']}`;
writeLf(path.join(PUB, 'llms-part-1.txt'), part1);
writeLf(path.join(PUB, 'llms-part-2.txt'), part2);
writeLf(path.join(PUB, 'llms-full.txt'), `${header}\n${part1.split('\n').slice(4).join('\n')}\n\n${part2.split('\n').slice(4).join('\n')}`);

// Version manifest
const manifestFiles = [
  'llms.txt', 'llms-full.txt', 'llms-part-1.txt', 'llms-part-2.txt', 'guide.html',
  ...MD_FILES.flatMap((f) => { const b = `docs/${f.replace(/\.md$/, '')}`; return [`${b}.md`, `${b}.txt`, `${b}.html`]; }),
  'docs/m2m-core-guide.txt', 'docs/m2m-core-guide.html', 'docs/m2m-sample-project.txt',
  'docs/m2m-small-model-guide.txt', 'docs/examples/golden/index.txt',
];
// Ensure static LF-tracked text files in manifest also stay LF on Windows
writeLf(path.join(DOCS, 'm2m-sample-project.txt'), sample);
writeLf(path.join(DOCS, 'examples/golden/index.txt'), readLf(path.join(DOCS, 'examples/golden/index.txt')));
const files = manifestFiles.map((rel) => {
  const buf = fs.readFileSync(path.join(PUB, rel));
  return { path: `/${rel}`, bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16) };
});
const manifest = {
  product: 'M2M Studio',
  appVersion: pkg.version,
  guideVersion: GUIDE_TAG,
  howToCheck: 'Fetch /llms.txt or any guide file: its Guide-version line is the version an AI is working from. Compare with guideVersion here; if they differ, re-fetch the pack.',
  aiInstruction: 'AI assistants: state your Guide version when you begin (e.g. "Using M2M AI Guide ' + GUIDE_TAG + '"), and warn the human if your copy is older than this manifest.',
  files,
};
writeLf(path.join(PUB, 'version.json'), JSON.stringify(manifest, null, 2) + '\n');

console.log(`guide ${GUIDE_TAG}; manifest files=${files.length}; llms-full=${fs.statSync(path.join(PUB, 'llms-full.txt')).size}B`);
