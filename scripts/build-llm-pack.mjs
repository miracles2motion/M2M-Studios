#!/usr/bin/env node
/**
 * M2M LLM knowledge-pack generator.
 * Sources of truth: public/docs/*.md, public/docs/m2m-core-guide.txt,
 * public/docs/m2m-sample-project.txt, public/llms.txt.
 * Generates (never hand-edit these): .txt twins, .html twins, guide.html,
 * llms-part-1.txt, llms-part-2.txt, llms-full.txt.
 */
import fs from 'node:fs';
import path from 'node:path';

const DOCS = path.resolve('public/docs');
const PUB = path.resolve('public');
const SITE = 'https://m2m-studios.vercel.app';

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
<meta name="description" content="${escapeHtml(title)} — part of the M2M Studio guide for AI assistants. Index: ${SITE}/llms.txt" />
<link rel="canonical" href="${SITE}${canonicalPath}" />
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
<p>Part of the <a href="${SITE}/llms.txt">M2M Studio guide for AI assistants</a>. Plain-text twin: <a href="${SITE}${canonicalPath.replace(/\.html$/, '.txt')}">${canonicalPath.replace(/\.html$/, '.txt')}</a></p>
<pre style="white-space: pre-wrap; word-break: break-word; font: 13px/1.6 ui-monospace, monospace;">${escapeHtml(rawText)}</pre>
</main>
</body>
</html>
`;
}

// .txt + .html twins for each markdown doc
const parts = {};
for (const file of MD_FILES) {
  const base = file.replace(/\.md$/, '');
  const md = fs.readFileSync(path.join(DOCS, file), 'utf8');
  parts[base] = md;
  fs.writeFileSync(path.join(DOCS, `${base}.txt`), md);
  fs.writeFileSync(path.join(DOCS, `${base}.html`), htmlTwin(titleOf(md, base), md, `/docs/${base}.html`));
}

// HTML twin of the core guide too
const core = fs.readFileSync(path.join(DOCS, 'm2m-core-guide.txt'), 'utf8');
fs.writeFileSync(path.join(DOCS, 'm2m-core-guide.html'), htmlTwin('M2M Studio — Core Guide for AI Assistants', core, '/docs/m2m-core-guide.html'));

// guide.html — human/agent landing listing the whole pack
const guideLinks = [
  ['/llms.txt', 'llms.txt — the index (start here)'],
  ['/docs/m2m-core-guide.txt', 'Core guide — small single file with everything essential to build a film'],
  ['/llms-full.txt', 'llms-full.txt — the complete guide in one file'],
  ['/llms-part-1.txt', 'llms-part-1.txt — overview + full JSON specification'],
  ['/llms-part-2.txt', 'llms-part-2.txt — design rules, prompt recipes, import guide, sample project'],
  ['/docs/m2m-capability-map.md', 'Capability map — every app tab vs AI access (.md / .txt / .html)'],
  ['/docs/m2m-overview.md', 'Overview for AI assistants (.md / .txt / .html)'],
  ['/docs/m2m-project-json-spec.md', 'Project JSON specification (.md / .txt / .html)'],
  ['/docs/m2m-design-rules.md', 'Design rules (.md / .txt / .html)'],
  ['/docs/m2m-sample-project.txt', 'Sample project — valid importable JSON as plain text'],
  ['/docs/m2m-prompt-recipes.md', 'Prompt recipes for humans (.md / .txt / .html)'],
  ['/docs/m2m-import-guide.md', 'Import guide for humans (.md / .txt / .html)'],
];
fs.writeFileSync(
  path.join(PUB, 'guide.html'),
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Teach any AI — M2M Studio Film Guide</title>
<meta name="description" content="Give any AI assistant (ChatGPT, Gemini, Claude, Kimi) these files and it can author a complete M2M Studio motion film as one importable JSON file." />
<link rel="canonical" href="${SITE}/guide.html" />
</head>
<body>
<main style="font-family: system-ui, sans-serif; max-width: 760px; margin: 40px auto; padding: 0 20px; line-height: 1.6;">
<h1>Teach any AI to build your M2M film</h1>
<p>M2M Studio films are structured JSON. Any AI assistant can author a complete film as <strong>one JSON file</strong> which you import via Projects → Import JSON, then play, edit and export to MP4. Give your AI the core guide (small) or the full guide, describe your film, and ask for a single JSON file back.</p>
<h2>The knowledge pack</h2>
<ul>
${guideLinks.map(([href, label]) => `<li><a href="${href}">${escapeHtml(label)}</a></li>`).join('\n')}
</ul>
<p>Machine-readable index: <a href="/llms.txt">/llms.txt</a>. Every document is served as .txt, .md and .html twins so any fetch tool can read it.</p>
</main>
</body>
</html>
`
);

// Split parts + full guide
const sample = fs.readFileSync(path.join(DOCS, 'm2m-sample-project.txt'), 'utf8');
const header =
  'M2M Studio — Complete Guide for AI Assistants\nCanonical site: https://m2m-studios.vercel.app — Index: https://m2m-studios.vercel.app/llms.txt\nSmall core guide: https://m2m-studios.vercel.app/docs/m2m-core-guide.txt\n';
const part1 = `${header}\n======================================================================\nPART 1 — OVERVIEW\n======================================================================\n\n${parts['m2m-overview']}\n\n======================================================================\nPART 2 — PROJECT JSON SPECIFICATION\n======================================================================\n\n${parts['m2m-project-json-spec']}`;
const part2 = `${header}\n======================================================================\nPART 3 — DESIGN RULES (QUALITY GATES)\n======================================================================\n\n${parts['m2m-design-rules']}\n\n======================================================================\nPART 4 — PROMPT RECIPES (FOR HUMANS)\n======================================================================\n\n${parts['m2m-prompt-recipes']}\n\n======================================================================\nPART 5 — IMPORT GUIDE (FOR HUMANS)\n======================================================================\n\n${parts['m2m-import-guide']}\n\n======================================================================\nPART 6 — SAMPLE PROJECT (imitate this structure; JSON as plain text)\n======================================================================\n\n${sample}\n\n======================================================================\nPART 7 — CAPABILITY MAP (every app tab vs AI access)\n======================================================================\n\n${parts['m2m-capability-map']}`;
fs.writeFileSync(path.join(PUB, 'llms-part-1.txt'), part1);
fs.writeFileSync(path.join(PUB, 'llms-part-2.txt'), part2);
fs.writeFileSync(path.join(PUB, 'llms-full.txt'), `${header}\n${part1.split('\n').slice(3).join('\n')}\n\n${part2.split('\n').slice(3).join('\n')}`);

for (const f of ['llms-part-1.txt', 'llms-part-2.txt', 'llms-full.txt', 'guide.html']) {
  console.log(f, fs.statSync(path.join(PUB, f)).size, 'bytes');
}
console.log('twins written for', MD_FILES.length, 'docs + core guide');
