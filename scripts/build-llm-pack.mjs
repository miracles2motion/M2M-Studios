#!/usr/bin/env node
/**
 * M2M LLM knowledge-pack generator + version stamper.
 * Sources of truth: public/docs/*.md, public/docs/m2m-core-guide.txt,
 * public/docs/m2m-sample-project.txt, public/docs/m2m-schema-skeleton.txt,
 * public/docs/skills/<id>/(SKILL.md|components.json), public/llms.txt, package.json.
 * Guide version == app version (vX.XX.XX display tag). This script:
 *  - stamps the Guide-version line into every source doc (idempotent),
 *  - generates .txt/.html twins, guide.html, llms-part-1/2, llms-full, llms-full-2d,
 *  - generates public/docs/skills/index.json from public/docs/skills/*,
 *  - writes public/version.json (manifest with per-file sha256 + bytes)
 *    so humans and AIs can verify they hold the latest pack.
 *  - supports --check to verify freshness without mutating files.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const IS_CHECK = process.argv.includes('--check');
const DOCS = path.resolve('public/docs');
const SKILLS_DIR = path.join(DOCS, 'skills');
const PUB = path.resolve('public');
const SITE = 'https://m2m-studios.vercel.app';

const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
const [maj = '0', min = '0', pat = '0'] = String(pkg.version).split('.');
const GUIDE_TAG = `v${Number(maj)}.${String(Number(min)).padStart(2, '0')}.${String(Number(pat)).padStart(2, '0')}`;
const versionLineMd = `> **Guide version: ${GUIDE_TAG}** · Optional version/hash manifest (not a film source): ${SITE}/version.json · AI: state this version when you begin work (the human may ask "what guide version are you using?").`;
const versionLineTxt = `Guide version: ${GUIDE_TAG} · /version.json is optional hash verification, not an AI source · State this version first.`;

const readLf = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const writeLf = (p, text) => fs.writeFileSync(p, text.replace(/\r\n/g, '\n'), 'utf8');

if (IS_CHECK) {
  const required = [
    path.join(PUB, 'llms-full.txt'),
    path.join(PUB, 'llms-full-2d.txt'),
    path.join(SKILLS_DIR, 'index.json'),
    path.join(PUB, 'version.json'),
  ];
  let ok = true;
  for (const file of required) {
    if (!fs.existsSync(file)) {
      console.error(`[docs:check] missing required file: ${path.relative(process.cwd(), file)}`);
      ok = false;
    }
  }
  if (!ok) process.exit(1);

  const manifest = JSON.parse(readLf(path.join(PUB, 'version.json')));
  if (manifest.appVersion !== pkg.version || manifest.guideVersion !== GUIDE_TAG) {
    console.error(
      `[docs:check] version mismatch: version.json has ${manifest.appVersion} (${manifest.guideVersion}), package.json has ${pkg.version} (${GUIDE_TAG})`
    );
    ok = false;
  }

  for (const entry of manifest.files ?? []) {
    const abs = path.join(PUB, entry.path.replace(/^\/+/, ''));
    if (!fs.existsSync(abs)) {
      console.error(`[docs:check] manifest entry missing on disk: ${entry.path}`);
      ok = false;
      continue;
    }
    const buf = fs.readFileSync(abs);
    const sha = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
    if (buf.length !== entry.bytes || sha !== entry.sha256) {
      console.error(`[docs:check] stale file: ${entry.path} (run "node scripts/build-llm-pack.mjs")`);
      ok = false;
    }
  }

  const llmsFull = readLf(path.join(PUB, 'llms-full.txt'));
  const llmsFull2d = readLf(path.join(PUB, 'llms-full-2d.txt'));
  const llmsIndex = readLf(path.join(PUB, 'llms.txt'));
  const specMd = readLf(path.join(DOCS, 'm2m-project-json-spec.md'));
  const specTxt = readLf(path.join(DOCS, 'm2m-project-json-spec.txt'));
  const generatedIndex = buildGeneratedEnumIndex();
  if (generatedIndex && !specTxt.includes(generatedIndex.trimEnd())) {
    console.error('[docs:check] generated enum index is stale; run node scripts/build-llm-pack.mjs');
    ok = false;
  }
  if (generatedIndex && !llmsFull.includes(generatedIndex.trimEnd())) {
    console.error('[docs:check] llms-full.txt enum index is stale');
    ok = false;
  }
  const example = (text) => text.match(/<!-- point-cloud-examples:start -->[\s\S]*?<!-- point-cloud-examples:end -->/)?.[0];
  if (!example(specMd) || [llmsIndex, specTxt, llmsFull].some((text) => example(text) !== example(specMd))) {
    console.error('[docs:check] point-cloud examples differ between llms.txt, spec markdown/twin and llms-full.txt');
    ok = false;
  }
  if (!llmsFull.includes(GUIDE_TAG)) {
    console.error(`[docs:check] llms-full.txt missing guide tag ${GUIDE_TAG}`);
    ok = false;
  }
  if (!llmsFull2d.includes(GUIDE_TAG)) {
    console.error(`[docs:check] llms-full-2d.txt missing guide tag ${GUIDE_TAG}`);
    ok = false;
  }

  const skillsIndex = JSON.parse(readLf(path.join(SKILLS_DIR, 'index.json')));
  if (skillsIndex.guideVersion !== GUIDE_TAG || !Array.isArray(skillsIndex.skills) || skillsIndex.skills.length < 10) {
    console.error(`[docs:check] public/docs/skills/index.json is stale or incomplete`);
    ok = false;
  }

  if (!ok) process.exit(1);
  console.log(`[docs:check] OK (${GUIDE_TAG}; ${manifest.files.length} manifest files; ${skillsIndex.skills.length} skills)`);
  process.exit(0);
}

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

const MD_FILES = [
  'm2m-overview.md',
  'm2m-project-json-spec.md',
  'm2m-design-rules.md',
  'm2m-art-director.md',
  'm2m-taste-extractor.md',
  'm2m-prompt-recipes.md',
  'm2m-import-guide.md',
  'm2m-capability-map.md',
];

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

/** Parse simple YAML frontmatter (supports scalars, inline arrays, and 1-level nested maps). */
function parseFrontmatter(md) {
  const match = md.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return {};
  const lines = match[1].split('\n');
  const root = {};
  let currentKey = null;

  const parseVal = (raw) => {
    const v = raw.trim();
    if (v === 'true') return true;
    if (v === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
    if (v.startsWith('[') && v.endsWith(']')) {
      return v
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    }
    return v.replace(/^["']|["']$/g, '');
  };

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const indent = line.match(/^(\s*)/)[1].length;
    const kv = line.trim().match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    const [, key, rawVal] = kv;
    if (indent === 0) {
      if (rawVal === '') {
        root[key] = {};
        currentKey = key;
      } else {
        root[key] = parseVal(rawVal);
        currentKey = null;
      }
    } else if (currentKey && typeof root[currentKey] === 'object' && !Array.isArray(root[currentKey])) {
      root[currentKey][key] = parseVal(rawVal);
    }
  }
  return root;
}

/** Strip 3D-only documentation sections so 2D/UI films save ~35-45% tokens. */
function strip3dSectionsFromSpec(specMd) {
  let out = specMd;
  // Remove model3d block in §3.2 (from **`model3d`** until --- before ## 4.)
  out = out.replace(/\*\*`model3d`\*\*[\s\S]*?(?=\n---\n\n## 4\. Composition quick reference)/, '_(`model3d` 3D assembly documentation omitted in 2D-only pack; fetch `/llms-full.txt` for 3D projects.)_\n');
  // Remove ## 6. Rigs section until ## 7. Reusable components
  out = out.replace(/## 6\. Rigs[\s\S]*?(?=\n## 7\. Reusable components)/, '## 6. Rigs\n_(Omitted in 2D-only pack; fetch `/llms-full.txt` if rigging characters.)_\n');
  // Remove ## 9. V4 Global Engine Capabilities (mostly 3D point cloud / shaders / 3-axis rigs)
  out = out.replace(/## 9\. V4 Global Engine Capabilities[\s\S]*?(?=\n---\n\n## 10\. Media Placeholders)/, '## 9. Flat Studio Grounds & Global Layers\n- `studioCycloramaWhite` (`#FFFFFF`) and `studioCycloramaDark` (`#0B0D12`) provide flat texture-free grounds.\n');
  // Remove ## 11. V6 Global 3D Surface, Kinematics, Instancing & Object Definitions through end
  out = out.replace(/\n---\n\n## 11\. V6 Global 3D[\s\S]*$/, '\n');
  // Remove 3D-only bullets from §1.2 and §5d
  out = out.replace(/^- `lightingRig`:.*\n/gm, '');
  out = out.replace(/^- `splatBackground`.*\n/gm, '');
  out = out.replace(/^- \*\*GLSL Shader 3D.*\n/gm, '');
  out = out.replace(/^- \*\*Massive swarms.*\n/gm, '');
  out = out.replace(/^- \*\*Swarm formations.*\n/gm, '');
  out = out.replace(/^- \*\*2-Bone IK.*\n/gm, '');
  out = out.replace(/^- `camera\.splinePoints`.*\n/gm, '');
  out = out.replace(/^\| `camera3dPath`.*\n/gm, '');
  return out;
}

function strip3dSectionsFromDesignRules(rulesMd) {
  return rulesMd.replace(/## 8b\. 3D scenes, lighting and camera[\s\S]*?(?=\n### Authoring mistakes)/, '');
}


// --- Generated enum index (P3 drift-proof): extract live zod enum values from
// src/types/motionDoc.ts so the guide cannot silently lag the validator.
function extractEnumValues(fileText, exportName) {
  const re = new RegExp(`export const ${exportName} = z\\.enum\\(\\[([\\s\\S]*?)\\]\\);`);
  const m = fileText.match(re);
  if (!m) return null;
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}
function buildGeneratedEnumIndex() {
  const schemaPath = path.resolve('src/types/motionDoc.ts');
  if (!fs.existsSync(schemaPath)) return null;
  const src = readLf(schemaPath);
  // Pack v1 (v0.14.23): asset kinds/colour binding live in packSchema.ts.
  const packSchemaPath = path.resolve('src/types/packSchema.ts');
  const packSrc = fs.existsSync(packSchemaPath) ? readLf(packSchemaPath) : '';
  const fieldEnum = (field, scope = src) => {
    const m = scope.match(new RegExp(`${field}:\\s*z\\.enum\\(\\[([^\\]]+)\\]\\)`));
    return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : null;
  };
  const enums = {
    entrance: extractEnumValues(src, 'layerEntranceSchema'),
    widgetKind: extractEnumValues(src, 'cardWidgetKindSchema'),
    shapeKind: extractEnumValues(src, 'shapeKindSchema'),
    // v0.14.27 hotfix §2: vectorPrimitive was missing from Appendix A even
    // though it is a core layer enum (section 3.2 vector fields).
    vectorPrimitive: extractEnumValues(src, 'vectorPrimitiveSchema'),
    backgroundFamily: extractEnumValues(src, 'backgroundFamilySchema'),
    backgroundPreset: extractEnumValues(src, 'backgroundPresetSchema'),
    duplicatorDistribution: (() => { const m = src.match(/duplicatorDistribution:\s*z\.enum\(\[([^\]]+)\]\)/); return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : null; })(),
    floorMode: (() => { const m = src.match(/floorMode:\s*z\.enum\(\[([^\]]+)\]\)/); return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : null; })(),
    vectorModifierKind: (() => { const i = src.indexOf('export const vectorModifierSchema'); const m = i >= 0 ? src.slice(i).match(/kind:\s*z\.enum\(\[([^\]]+)\]\)/) : null; return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : null; })(),
    vectorMaskMode: fieldEnum('vectorMaskMode'),
    particleTier: fieldEnum('particleTier'),
    particleShape3d: fieldEnum('particleShape3d'),
    swarmFormation: fieldEnum('swarmFormation'),
    swarmSource: fieldEnum('swarmSource'),
    pointSamplingMode: fieldEnum('pointSamplingMode'),
    swarmTargetShape: extractEnumValues(src, 'primitive3dShapeSchema'),
    colorGradientAxis: (() => {
      const block = src.match(/export const swarmColorGradientSchema = z\.object\(\{([\s\S]*?)\}\);/);
      return block ? fieldEnum('axis', block[1]) : null;
    })(),
    // Macro 3D (v0.13.5-7): keep the index in lockstep with the validator.
    envPreset: extractEnumValues(src, 'envPresetSchema'),
    // Wave 3A (v0.14.8) colour engine + Wave 3C (v0.14.8) CameraRig v2 enums.
    toneMapping: fieldEnum('toneMapping'),
    splineTiming: fieldEnum('splineTiming'),
    collisionAvoidance: fieldEnum('collisionAvoidance'),
    // Zero-UV procedural PBR (v0.14 G7): pbr.preset / pbr.pattern / pbr.brush,
    // scoped to the pbrOverridesSchema block (multi-line `z\n .enum([...])`).
    'pbr.preset': (() => {
      const i = src.indexOf('export const pbrOverridesSchema');
      const block = i >= 0 ? src.slice(i, src.indexOf('export type PbrOverrides', i)) : '';
      const m = block.match(/preset:\s*z\s*\.enum\(\[([^\]]+)\]\)/);
      return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : null;
    })(),
    'pbr.pattern': (() => {
      const i = src.indexOf('export const pbrOverridesSchema');
      const block = i >= 0 ? src.slice(i, src.indexOf('export type PbrOverrides', i)) : '';
      const m = block.match(/pattern:\s*z\s*\.enum\(\[([^\]]+)\]\)/);
      return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : null;
    })(),
    'pbr.brush': (() => {
      const i = src.indexOf('export const pbrOverridesSchema');
      const block = i >= 0 ? src.slice(i, src.indexOf('export type PbrOverrides', i)) : '';
      const m = block.match(/brush:\s*z\s*\.enum\(\[([^\]]+)\]\)/);
      return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : null;
    })(),
    material3d: extractEnumValues(src, 'material3dPresetSchema'),
    glbClipMode: fieldEnum('glbClipMode'),
    cameraMove: extractEnumValues(src, 'cameraMoveSchema'),
    // Ink-Story-Shorts (v0.14.16): word-timed visemes, cut-out billboard views,
    // travelling camera move presets and the ligne-claire palette.
    visemeShape: extractEnumValues(src, 'visemeShapeSchema'),
    cutoutViewName: extractEnumValues(src, 'cutoutViewNameSchema'),
    cameraMovePreset: extractEnumValues(src, 'cameraMovePresetSchema'),
    inkShortPalette: extractEnumValues(src, 'inkShortPaletteSchema'),
    // Layer 2 (v0.14.19+): face expressions + the 34 canonical rig bones.
    faceExpression: extractEnumValues(src, 'faceExpressionSchema'),
    canonicalBoneName: extractEnumValues(src, 'canonicalBoneNameSchema'),
    // Pack v1 (v0.14.22+): asset kinds, colour binding mode, prop3d source kinds.
    assetKind: extractEnumValues(packSrc, 'assetKindSchema'),
    colorBindingMode: extractEnumValues(packSrc, 'colorBindingModeSchema'),
    prop3dSourceKind: fieldEnum('sourceKind', packSrc),
    layerEasing: extractEnumValues(src, 'layerEasingSchema'),
    // Living 2.5D (v0.16.0-v0.16.2): layer kinds, ink/mesh enums, rig2d and
    // cel-lighting enums — block-scoped so Appendix A tracks the validator.
    layerKind: extractEnumValues(src, 'layerKindSchema'),
    strokeProfileKind: (() => { const i = src.indexOf('export const vectorStrokeProfileSchema'); const block = i >= 0 ? src.slice(i, src.indexOf('export type VectorStrokeProfile', i)) : ''; return fieldEnum('kind', block); })(),
    vectorBrushKind: (() => { const i = src.indexOf('export const vectorBrushSchema'); const block = i >= 0 ? src.slice(i, src.indexOf('export type VectorBrush', i)) : ''; return fieldEnum('kind', block); })(),
    vectorPaintKind: (() => { const i = src.indexOf('export const vectorPaintObjectSchema'); const block = i >= 0 ? src.slice(i, src.indexOf('export type VectorPaint', i)) : ''; return fieldEnum('kind', block); })(),
    meshGradientInterpolation: (() => { const i = src.indexOf('export const meshGradientSpecSchema'); const block = i >= 0 ? src.slice(i, src.indexOf('export type MeshGradientSpec', i)) : ''; return fieldEnum('interpolation', block); })(),
    meshGradientColorSpace: (() => { const i = src.indexOf('export const meshGradientSpecSchema'); const block = i >= 0 ? src.slice(i, src.indexOf('export type MeshGradientSpec', i)) : ''; return fieldEnum('colorSpace', block); })(),
    rig2dPartSourceKind: (() => { const i = src.indexOf('export const rig2dPartSchema'); const block = i >= 0 ? src.slice(i, src.indexOf('export type Rig2dPart', i)) : ''; return fieldEnum('sourceKind', block); })(),
    rig2dPartBlendMode: (() => { const i = src.indexOf('export const rig2dPartSchema'); const block = i >= 0 ? src.slice(i, src.indexOf('export type Rig2dPart', i)) : ''; return fieldEnum('blendMode', block); })(),
    rig2dPhysicsInputKind: (() => { const i = src.indexOf('export const rig2dPhysicsInputSchema'); const block = i >= 0 ? src.slice(i, src.indexOf('export type Rig2dPhysicsInput', i)) : ''; return fieldEnum('kind', block); })(),
    rig2dModifierKind: (() => { const i = src.indexOf('export const rig2dParamModifierSchema'); const block = i >= 0 ? src.slice(i, src.indexOf('export type Rig2dParamModifier', i)) : ''; return fieldEnum('kind', block); })(),
    light2dGoboKind: (() => { const i = src.indexOf('export const light2dGoboSchema'); const block = i >= 0 ? src.slice(i, src.indexOf('export type Light2dGobo', i)) : ''; return fieldEnum('kind', block); })(),
    light2dKeyBlendMode: (() => { const i = src.indexOf('export const light2dGoboSchema'); const block = i >= 0 ? src.slice(i, src.indexOf('export type Light2dGobo', i)) : ''; return fieldEnum('blendMode', block); })(),
    light2dKeyframeChannel: (() => { const i = src.indexOf('export const light2dKeyframeSchema'); const block = i >= 0 ? src.slice(i, src.indexOf('export type Light2dKeyframe', i)) : ''; return fieldEnum('channel', block); })(),
    // v0.14.5: named schema (same lockstep idiom as envPreset) so Appendix A
    // follows assembly3dSchema wherever it lives in the validator file.
    assembly3d: extractEnumValues(src, 'assembly3dSchema'),
    proceduralPatternKind: (() => {
      const block = src.match(/export const proceduralSurfacePatternSchema = z\.object\(\{([\s\S]*?)\}\);/);
      return block ? fieldEnum('kind', block[1]) : null;
    })(),
    // v0.17 Pure Three.js + Vector Cinema (PR5 §5.2): every new v0.17 enum is
    // extracted live from the validator — shading cascade, edges, gaits,
    // atmosphere FX, spatial anchors, choreography steps, stage deltas.
    shadingMode: extractEnumValues(src, 'shadingModeSchema'),
    edgeStyleMode: extractEnumValues(src, 'edgeStyleModeSchema'),
    gaitKind: extractEnumValues(src, 'gaitKindSchema'),
    fxEmitter3dKind: extractEnumValues(src, 'fxEmitter3dKindSchema'),
    fxStyle: extractEnumValues(src, 'fxStyleSchema'),
    spatialAlign: extractEnumValues(src, 'spatialAlignSchema'),
    inheritStage: (() => { const m = src.match(/inheritStage:\s*z\.enum\(\[([^\]]+)\]\)/); return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : null; })(),
    actionStepKind: (() => { const i = src.indexOf('export const actionStepSchema'); const block = i >= 0 ? src.slice(i, src.indexOf('export type ActionStep', i)) : ''; return [...block.matchAll(/kind:\s*z\.literal\('([^']+)'\)/g)].map((x) => x[1]); })(),
    stageDeltaOp: (() => { const i = src.indexOf('export const stageDeltaOpSchema'); const block = i >= 0 ? src.slice(i, src.indexOf('export type StageDeltaOp', i)) : ''; return [...block.matchAll(/op:\s*z\.literal\('([^']+)'\)/g)].map((x) => x[1]); })(),
    cutawayMode: (() => { const i = src.indexOf('export const cutaway3dSchema'); const block = i >= 0 ? src.slice(i, src.indexOf('export type Cutaway3d', i)) : ''; return fieldEnum('mode', block); })(),
    worldPlaneFacing: (() => { const i = src.indexOf('export const worldPlane3dSchema'); const block = i >= 0 ? src.slice(i, src.indexOf('export type WorldPlane3d', i)) : ''; return fieldEnum('facing', block); })(),
    skillVersion: fieldEnum('skillVersion', packSrc),
  };
  const lines = [
    '<!-- GENERATED by scripts/build-llm-pack.mjs from src/types/motionDoc.ts - do not hand-edit. CI (docs:check) fails if this index lags the validator. -->',
    '## Appendix A. Generated enum index (validator truth)',
    '',
    'Every value below is accepted by the live validator. If a value you need is absent here, it does not exist - do not guess it.',
    '',
  ];
  for (const [name, values] of Object.entries(enums)) {
    if (!values || !values.length) { lines.push(`- ${name}: (extraction failed - see src/types/motionDoc.ts)`); continue; }
    lines.push(`- ${name} (${values.length}): ${values.map((v) => '`' + v + '`').join(' ')}`);
  }
  lines.push('');
  return lines.join('\n');
}
const GENERATED_ENUM_INDEX = buildGeneratedEnumIndex();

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
if (GENERATED_ENUM_INDEX) {
  const specKey = 'm2m-project-json-spec';
  const base = parts[specKey].replace(/<!-- GENERATED by scripts\/build-llm-pack\.mjs[\s\S]*?$/, '').trimEnd();
  parts[specKey] = `${base}\n\n---\n\n${GENERATED_ENUM_INDEX}`;
  writeLf(path.join(DOCS, `${specKey}.txt`), parts[specKey]);
  writeLf(path.join(DOCS, `${specKey}.html`), htmlTwin(titleOf(parts[specKey], specKey), parts[specKey], `/docs/${specKey}.html`));
}
const core = stampCoreGuide(path.join(DOCS, 'm2m-core-guide.txt'));
stampCoreGuide(path.join(DOCS, 'm2m-small-model-guide.txt'), 'SMALL-MODEL GUIDE');
writeLf(path.join(DOCS, 'm2m-core-guide.html'), htmlTwin('M2M Studio — Core Guide for AI Assistants', core, '/docs/m2m-core-guide.html'));

// llms.txt stamp
stampVersion(path.join(PUB, 'llms.txt'), 'md');

// Build public/docs/skills/index.json from public/docs/skills/<id>/(SKILL.md + components.json)
const skillCatalog = [];
if (fs.existsSync(SKILLS_DIR)) {
  const entries = fs
    .readdirSync(SKILLS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  for (const dirName of entries) {
    const skillMdPath = path.join(SKILLS_DIR, dirName, 'SKILL.md');
    const compJsonPath = path.join(SKILLS_DIR, dirName, 'components.json');
    const skillJsonPath = path.join(SKILLS_DIR, dirName, 'skill.json');
    if (!fs.existsSync(skillMdPath) || !fs.existsSync(compJsonPath)) continue;
    const fm = parseFrontmatter(readLf(skillMdPath));
    const components = JSON.parse(readLf(compJsonPath));
    const hasSkillJson = fs.existsSync(skillJsonPath);
    skillCatalog.push({
      id: fm.id || dirName,
      ...(fm.skillVersion ? { skillVersion: String(fm.skillVersion) } : {}),
      name: fm.name || dirName,
      description: fm.description || '',
      autoinvoke: fm.autoinvoke !== false,
      dimensionProfile: fm.dimensionProfile || '2d',
      backgroundPreset: fm.backgroundPreset || 'swissHairlineGrid',
      stageMood: fm.stageMood || 'warmPaper',
      typographyArchetype: fm.typographyArchetype || 'precisionGrotesk',
      motionSignature: fm.motionSignature || {},
      fontPairing: fm.fontPairing || {},
      motionDna: fm.motionDna || {},
      tokens: fm.tokens || {},
      componentCount: Array.isArray(components) ? components.length : 0,
      componentIds: Array.isArray(components) ? components.map((c) => c.id) : [],
      skillPath: `/docs/skills/${dirName}/SKILL.md`,
      componentsPath: `/docs/skills/${dirName}/components.json`,
      ...(hasSkillJson ? { skillJsonPath: `/docs/skills/${dirName}/skill.json` } : {}),
    });
  }
}
const skillsIndexPayload = {
  guideVersion: GUIDE_TAG,
  count: skillCatalog.length,
  skills: skillCatalog,
};
writeLf(path.join(SKILLS_DIR, 'index.json'), JSON.stringify(skillsIndexPayload, null, 2) + '\n');

// guide.html — human/agent landing listing the whole pack
const guideLinks = [
  ['/llms.txt', 'llms.txt — the index (start here)'],
  ['/version.json', 'Optional version/hash manifest — verification only, not an AI source'],
  ['/docs/m2m-core-guide.txt', 'Core guide — small single file with everything essential to build a film'],
  ['/docs/m2m-small-model-guide.txt', 'Small-model guide — under 1,500 tokens with layer patterns & shipped asset names'],
  ['/docs/examples/golden/index.txt', 'Golden examples index — ten small valid films scoring 100 in Studio QA'],
  ['/docs/examples/point-cloud-storyboard.json', 'Deterministic point-cloud storyboard — primitive, Extrude3D, Group3D and masked Earth'],
  ['/llms-full.txt', 'llms-full.txt — the complete guide in one file (2D + 3D)'],
  ['/llms-full-2d.txt', 'llms-full-2d.txt — token-lean 2D/UI guide (3D sections stripped)'],
  ['/llms-part-1.txt', 'llms-part-1.txt — overview + full JSON specification'],
  ['/llms-part-2.txt', 'llms-part-2.txt — design rules, prompt recipes, import guide, sample project'],
  ['/docs/m2m-art-director.txt', 'Art director & Anti-Slop taste guide (.txt for AI; .md and .html mirrors)'],
  ['/docs/m2m-taste-extractor.txt', 'Taste extractor — reverse-engineer references into SKILL.md (.txt for AI; .md and .html mirrors)'],
  ['/docs/m2m-schema-skeleton.txt', 'Neutral 2-beat schema skeleton — zero-bias MotionDoc starter JSON'],
  ['/docs/skills/index.json', 'Standardized Taste Skills catalog — 11 skills & component kits'],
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
<p>M2M Studio films are structured JSON. Any AI assistant can author a complete film as <strong>one JSON file</strong> which you import via Projects → Import JSON, then play, edit and export to MP4. Give your AI the core guide (small), the 2D-only pack, or the full guide, describe your film, and ask for a single JSON file back.</p>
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

// Split parts + full guide + 2D-trimmed guide (with version banner)
const sample = readLf(path.join(DOCS, 'm2m-sample-project.txt'));
const skeleton = readLf(path.join(DOCS, 'm2m-schema-skeleton.txt'));
const header =
  `M2M Studio — Complete Guide for AI Assistants\nGuide version: ${GUIDE_TAG} (state this version when you begin; optional version/hash manifest, not a film source: ${SITE}/version.json)\nCanonical site: https://m2m-studios.vercel.app — Index: https://m2m-studios.vercel.app/llms.txt\nSmall core guide: https://m2m-studios.vercel.app/docs/m2m-core-guide.txt\n`;
const part1 = `${header}\n======================================================================\nPART 1 — OVERVIEW\n======================================================================\n\n${parts['m2m-overview']}\n\n======================================================================\nPART 2 — PROJECT JSON SPECIFICATION\n======================================================================\n\n${parts['m2m-project-json-spec']}`;
const part2 = `${header}\n======================================================================\nPART 3 — DESIGN RULES (QUALITY GATES)\n======================================================================\n\n${parts['m2m-design-rules']}\n\n======================================================================\nPART 4 — ART DIRECTOR, ANTI-SLOP LAWS & SKILL V2 CONTRACT\n======================================================================\n\n${parts['m2m-art-director']}\n\n======================================================================\nPART 5 — PROMPT RECIPES (FOR HUMANS)\n======================================================================\n\n${parts['m2m-prompt-recipes']}\n\n======================================================================\nPART 6 — IMPORT GUIDE (FOR HUMANS)\n======================================================================\n\n${parts['m2m-import-guide']}\n\n======================================================================\nPART 7 — SAMPLE PROJECT (imitate this structure; JSON as plain text)\n======================================================================\n\n${sample}\n\n======================================================================\nPART 8 — CAPABILITY MAP (every app tab vs AI access)\n======================================================================\n\n${parts['m2m-capability-map']}`;
writeLf(path.join(PUB, 'llms-part-1.txt'), part1);
writeLf(path.join(PUB, 'llms-part-2.txt'), part2);
writeLf(path.join(PUB, 'llms-full.txt'), `${header}\n${part1.split('\n').slice(4).join('\n')}\n\n${part2.split('\n').slice(4).join('\n')}`);

// 2D-focused guide (strips 3D-only spec & design rules, uses neutral skeleton + art director)
const skills2dSummary = skillCatalog
  .filter((s) => s.dimensionProfile === '2d')
  .map((s) => `- ${s.id}: ${s.name} — ${s.description} (components: ${s.componentIds.join(', ')})`)
  .join('\n');

const header2d =
  `M2M Studio — 2D & UI Motion Guide for AI Assistants (3D Sections Stripped)\nGuide version: ${GUIDE_TAG} (state this version when you begin; full 2D+3D pack: ${SITE}/llms-full.txt)\nCanonical site: https://m2m-studios.vercel.app — Index: https://m2m-studios.vercel.app/llms.txt\n`;
const llmsFull2d = `${header2d}
======================================================================
PART 1 — ART DIRECTOR & ANTI-SLOP TASTE GUIDE
======================================================================

${parts['m2m-art-director']}

======================================================================
PART 2 — 2D TASTE SKILLS CATALOG (${skillCatalog.filter((s) => s.dimensionProfile === '2d').length} Skills)
======================================================================

${skills2dSummary}

======================================================================
PART 3 — PROJECT JSON SPECIFICATION (2D / UI SUBSET)
======================================================================

${strip3dSectionsFromSpec(parts['m2m-project-json-spec'])}

======================================================================
PART 4 — DESIGN RULES (2D QUALITY GATES)
======================================================================

${strip3dSectionsFromDesignRules(parts['m2m-design-rules'])}

======================================================================
PART 5 — NEUTRAL 2-BEAT SCHEMA SKELETON (ZERO DESIGN BIAS)
======================================================================

${skeleton}
`;
writeLf(path.join(PUB, 'llms-full-2d.txt'), llmsFull2d);

// Version manifest
const manifestFiles = [
  'llms.txt',
  'llms-full.txt',
  'llms-full-2d.txt',
  'llms-part-1.txt',
  'llms-part-2.txt',
  'guide.html',
  ...MD_FILES.flatMap((f) => {
    const b = `docs/${f.replace(/\.md$/, '')}`;
    return [`${b}.md`, `${b}.txt`, `${b}.html`];
  }),
  'docs/m2m-core-guide.txt',
  'docs/m2m-core-guide.html',
  'docs/m2m-sample-project.txt',
  'docs/m2m-schema-skeleton.txt',
  'docs/m2m-small-model-guide.txt',
  'docs/m2m-create-a-pack-guide.md',
  'docs/examples/golden/index.txt',
  'docs/examples/point-cloud-storyboard.json',
  'docs/skills/index.json',
];
// Ensure static LF-tracked text files in manifest also stay LF on Windows
writeLf(path.join(DOCS, 'm2m-sample-project.txt'), sample);
writeLf(path.join(DOCS, 'm2m-schema-skeleton.txt'), skeleton);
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

const fullSize = fs.statSync(path.join(PUB, 'llms-full.txt')).size;
const twoDSize = fs.statSync(path.join(PUB, 'llms-full-2d.txt')).size;
const savedPct = Math.round((1 - twoDSize / fullSize) * 100);
console.log(
  `guide ${GUIDE_TAG}; manifest files=${files.length}; skills=${skillCatalog.length}; llms-full=${fullSize}B; llms-full-2d=${twoDSize}B (-${savedPct}%)`
);
