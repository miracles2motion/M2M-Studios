#!/usr/bin/env node
/**
 * M2M Studio — Taste Skill Self-Linter (scripts/check-skills.mjs)
 *
 * Audits every folder in public/docs/skills/*:
 * 1. Valid SKILL.md YAML frontmatter + valid components.json (and skill.json if present)
 * 2. If rules.glassmorphic === 'forbidden', fails if any component uses fillMode: 'glass'
 * 3. If rules.maxRadiusPx is set, fails if any component has previewRadiusPx > rules.maxRadiusPx
 *    or boxStyle.radiusPx > rules.maxRadiusPx
 * 4. Fails if motionSignature.easing says overshoot while overshootRatio === 0 or anti-slop bans forbid bounce
 * 5. Fails if any component layer contains hardcoded fake stat strings like "98.4%" or "Verified fidelity"
 *    instead of {{placeholder}} tokens
 * 6. Checks WCAG AA contrast (>= 4.5:1) on previewInk vs previewBg for every component
 */
import fs from 'node:fs';
import path from 'node:path';

const SKILLS_DIR = path.resolve('public/docs/skills');

const FAKE_STAT_PATTERNS = [
  /98\.4%/i,
  /verified fidelity/i,
];

function readLf(p) {
  return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
}

function expandHex(hex) {
  const clean = String(hex).trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return clean.split('').map((c) => c + c).join('');
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean) || /^[0-9a-fA-F]{8}$/.test(clean)) {
    return clean.slice(0, 6);
  }
  return null;
}

function relLuminance(hex) {
  const clean = expandHex(hex);
  if (!clean) return null;
  const rgb = [0, 2, 4].map((i) => {
    const c = parseInt(clean.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrastRatio(c1, c2) {
  const l1 = relLuminance(c1);
  const l2 = relLuminance(c2);
  if (l1 === null || l2 === null) return null;
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** Parse simple YAML frontmatter (supports scalars, inline arrays, and 1-level nested maps). */
function parseFrontmatter(md) {
  const match = md.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return null;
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

function collectLayerStrings(layer) {
  const out = [];
  if (typeof layer.text === 'string') out.push(layer.text);
  if (typeof layer.metricValue === 'string') out.push(layer.metricValue);
  if (typeof layer.metricLabel === 'string') out.push(layer.metricLabel);
  if (typeof layer.widgetTitle === 'string') out.push(layer.widgetTitle);
  if (layer.widgetData && typeof layer.widgetData === 'object') {
    if (typeof layer.widgetData.primaryText === 'string') out.push(layer.widgetData.primaryText);
    if (typeof layer.widgetData.secondaryText === 'string') out.push(layer.widgetData.secondaryText);
    if (Array.isArray(layer.widgetData.items)) {
      for (const item of layer.widgetData.items) {
        if (typeof item === 'string') out.push(item);
      }
    }
  }
  return out;
}

const errors = [];
const fail = (skillId, msg) => errors.push(`[${skillId}] ${msg}`);

if (!fs.existsSync(SKILLS_DIR)) {
  console.error(`FAIL: ${SKILLS_DIR} does not exist.`);
  process.exit(1);
}

const dirs = fs
  .readdirSync(SKILLS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

if (dirs.length === 0) {
  console.error('FAIL: No skill directories found under public/docs/skills.');
  process.exit(1);
}

let totalComponents = 0;
let skillV2Count = 0;

for (const dirName of dirs) {
  const skillDir = path.join(SKILLS_DIR, dirName);
  const skillMdPath = path.join(skillDir, 'SKILL.md');
  const compJsonPath = path.join(skillDir, 'components.json');
  const skillJsonPath = path.join(skillDir, 'skill.json');

  // 1. SKILL.md YAML frontmatter
  if (!fs.existsSync(skillMdPath)) {
    fail(dirName, 'Missing SKILL.md');
    continue;
  }
  const md = readLf(skillMdPath);
  const fm = parseFrontmatter(md);
  if (!fm) {
    fail(dirName, 'SKILL.md missing valid YAML frontmatter');
    continue;
  }
  for (const reqField of ['id', 'name', 'dimensionProfile', 'motionSignature', 'fontPairing', 'motionDna', 'tokens']) {
    if (fm[reqField] === undefined || fm[reqField] === null || fm[reqField] === '') {
      fail(dirName, `SKILL.md frontmatter missing required field "${reqField}"`);
    }
  }
  if (fm.id && fm.id !== dirName) {
    fail(dirName, `SKILL.md frontmatter id "${fm.id}" does not match folder name "${dirName}"`);
  }

  // 1b. components.json
  if (!fs.existsSync(compJsonPath)) {
    fail(dirName, 'Missing components.json');
    continue;
  }
  let components = null;
  try {
    components = JSON.parse(readLf(compJsonPath));
    if (!Array.isArray(components) || components.length === 0) {
      fail(dirName, 'components.json must be a non-empty array');
      components = [];
    }
  } catch (err) {
    fail(dirName, `components.json invalid JSON: ${err.message}`);
    components = [];
  }

  // 1c. skill.json (optional v2 compiled package)
  let skillJson = null;
  if (fs.existsSync(skillJsonPath)) {
    skillV2Count += 1;
    try {
      skillJson = JSON.parse(readLf(skillJsonPath));
      if (!skillJson || typeof skillJson !== 'object' || Array.isArray(skillJson)) {
        fail(dirName, 'skill.json must be a JSON object');
        skillJson = null;
      } else {
        if (!skillJson.skillVersion) fail(dirName, 'skill.json missing skillVersion');
        if (skillJson.id && skillJson.id !== dirName) {
          fail(dirName, `skill.json id "${skillJson.id}" does not match folder name "${dirName}"`);
        }
      }
    } catch (err) {
      fail(dirName, `skill.json invalid JSON: ${err.message}`);
      skillJson = null;
    }
  }

  const rules = skillJson?.rules ?? {};
  const antiSlopSection = md.match(/##\s*Anti-Slop Bans[\s\S]*?(?=\n##\s|$)/i)?.[0] ?? '';
  const forbidsBounce =
    /\b(no|zero|never|forbid\w*)\b[^\n]*\b(bounce|bouncy|elastic|overshoot)\b/i.test(antiSlopSection) ||
    (Array.isArray(rules.forbiddenEntrances) &&
      rules.forbiddenEntrances.some((e) => /bounce|elastic|spring/i.test(String(e))));

  // 4. Easing overshoot vs overshootRatio === 0 or bounce ban
  const easing = String(fm.motionSignature?.easing ?? '');
  const overshootRatio = fm.motionDna?.overshootRatio;
  if (/overshoot/i.test(easing) && (overshootRatio === 0 || forbidsBounce)) {
    fail(
      dirName,
      `Contradiction: motionSignature.easing is "${easing}" while overshootRatio=${overshootRatio} or Anti-Slop Bans forbid bounce/overshoot`
    );
  }

  // Check both components.json and skill.json.components (if present)
  const componentSets = [{ label: 'components.json', list: components }];
  if (Array.isArray(skillJson?.components)) {
    componentSets.push({ label: 'skill.json#components', list: skillJson.components });
  }

  for (const { label, list } of componentSets) {
    for (const comp of list) {
      if (label === 'components.json') totalComponents += 1;
      const cid = comp?.id || '(unnamed)';
      if (!comp?.id || !Array.isArray(comp?.layers) || comp.layers.length === 0) {
        fail(dirName, `${label} component "${cid}" must have id and non-empty layers[]`);
        continue;
      }

      // 3. maxRadiusPx check on previewRadiusPx
      if (typeof rules.maxRadiusPx === 'number' && typeof comp.previewRadiusPx === 'number') {
        if (comp.previewRadiusPx > rules.maxRadiusPx) {
          fail(
            dirName,
            `${label} component "${cid}" previewRadiusPx=${comp.previewRadiusPx} exceeds rules.maxRadiusPx=${rules.maxRadiusPx}`
          );
        }
      }

      // 6. WCAG AA contrast (>= 4.5:1) on previewInk vs previewBg
      if (comp.previewBg && comp.previewInk) {
        const ratio = contrastRatio(comp.previewInk, comp.previewBg);
        if (ratio !== null && ratio < 4.5) {
          fail(
            dirName,
            `${label} component "${cid}" previewInk (${comp.previewInk}) on previewBg (${comp.previewBg}) fails WCAG AA: ${ratio.toFixed(2)}:1 < 4.5:1`
          );
        }
      }

      for (const layer of comp.layers) {
        // 2. glassmorphic forbidden check
        if (rules.glassmorphic === 'forbidden') {
          if (layer.fillMode === 'glass' || layer.cardChrome === 'glass') {
            fail(
              dirName,
              `${label} component "${cid}" layer "${layer.name || layer.id || layer.kind}" uses glass while rules.glassmorphic="forbidden"`
            );
          }
        }

        // 3b. maxRadiusPx check on boxStyle.radiusPx
        if (typeof rules.maxRadiusPx === 'number' && typeof layer.boxStyle?.radiusPx === 'number') {
          if (layer.boxStyle.radiusPx > rules.maxRadiusPx) {
            fail(
              dirName,
              `${label} component "${cid}" layer "${layer.name || layer.kind}" boxStyle.radiusPx=${layer.boxStyle.radiusPx} exceeds rules.maxRadiusPx=${rules.maxRadiusPx}`
            );
          }
        }

        // 5. Hardcoded fake stat strings
        for (const str of collectLayerStrings(layer)) {
          for (const pat of FAKE_STAT_PATTERNS) {
            if (pat.test(str)) {
              fail(
                dirName,
                `${label} component "${cid}" contains hardcoded fake stat "${str}" (use {{placeholder}} tokens instead)`
              );
            }
          }
        }
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`FAIL [check-skills] Found ${errors.length} issue(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(
  `OK [check-skills] ${dirs.length} skills audited (${skillV2Count} v2 skill.json), ${totalComponents} components verified.`
);
