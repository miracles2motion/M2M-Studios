/**
 * Pack v1 `.pack.md` IO (v0.14.22) — strict YAML frontmatter + fenced
 * machine blocks, three export views from one source of truth:
 *   - lean  ("Copy for Film Directing"): frontmatter + §1 rules + §2 asset
 *     catalog + assetRef snippet; all `m2m-asset:*` fences stripped.
 *   - full  ("Export Full .pack.md"): lean + every fence (lossless round-trip).
 * Parsing never throws: per-block zod validation collects diagnostics so an
 * LLM-edited pack surfaces field-level issues instead of dying wholesale.
 * The legacy adapter projects Skill v2.0/v2.1 packages into Pack v1
 * (components[] → kind:"component" assets) with zero behaviour change.
 */
import { load as yamlLoad, dump as yamlDump } from 'js-yaml';
import {
  assetDefinitionSchema,
  packAssetRef,
  packManifestSchema,
  skillV3PayloadSchema,
  type AssetDefinition,
  type PackManifest,
} from '../types/packSchema';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';

export interface PackParseIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  ref?: string;
}

export interface PackParseResult {
  manifest: PackManifest | null;
  issues: PackParseIssue[];
  frontmatterFound: boolean;
}

export type PackImportFormat =
  | 'pack-markdown'
  | 'skill-markdown'
  | 'project-json'
  | 'skill-json'
  | 'unknown';

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?/;
const SKILL_FENCE_RE = /```json\s+m2m-skill\s*\n([\s\S]*?)```/;
const ASSET_FENCE_RE = /```json\s+m2m-asset:([a-z0-9]+):([a-z0-9-_]+)\s*\n([\s\S]*?)```/g;

/** Rough LLM token estimate (chars/4) — budget guard for the Lean view. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** True when the text is a Pack v1 markdown document (frontmatter or fences). */
export function isPackMarkdown(text: string): boolean {
  if (ASSET_FENCE_RE.test(text)) {
    ASSET_FENCE_RE.lastIndex = 0;
    return true;
  }
  ASSET_FENCE_RE.lastIndex = 0;
  const fm = FRONTMATTER_RE.exec(text.trimStart());
  if (!fm) return false;
  try {
    const parsed = yamlLoad(fm[1]) as Record<string, unknown> | null;
    return Boolean(parsed && typeof parsed === 'object' && (parsed.packVersion === '1.0' || Array.isArray(parsed.includes) || typeof parsed.id === 'string'));
  } catch {
    return false;
  }
}

/** Content sniffing for the unified `+ Import Skill / Pack` entrypoint. */
export function detectImportFormat(text: string): PackImportFormat {
  const trimmed = text.trimStart();
  if (isPackMarkdown(text)) return 'pack-markdown';
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && (Array.isArray(parsed.beats) || typeof parsed.title === 'string')) return 'project-json';
      if (parsed && typeof parsed === 'object' && ('skillVersion' in parsed || 'palette' in parsed || 'components' in parsed)) return 'skill-json';
    } catch {
      /* fall through */
    }
    return 'unknown';
  }
  if (FRONTMATTER_RE.test(trimmed) || /skill/i.test(text.slice(0, 4000))) return 'skill-markdown';
  return 'unknown';
}

function slugifyId(raw: string, fallback: string): string {
  const slug = raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return slug && /^[a-z0-9]/.test(slug) ? slug : fallback;
}

/**
 * Parse a `.pack.md` document. Assets validate against the discriminated
 * union (invalid fences are reported and skipped, never fatal); the skill
 * fence validates against the Skill v3 payload when authored. `{{palette.*}}`
 * tokens are preserved raw in storage (resolution happens on a hydration
 * clone, §5.2).
 */
export function parsePackMarkdown(text: string): PackParseResult {
  const issues: PackParseIssue[] = [];
  const source = text.replace(/^\uFEFF/, '');
  const fmMatch = FRONTMATTER_RE.exec(source.trimStart());
  let frontmatter: Record<string, unknown> = {};
  let frontmatterFound = false;
  if (fmMatch) {
    frontmatterFound = true;
    try {
      const parsed = yamlLoad(fmMatch[1]);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) frontmatter = parsed as Record<string, unknown>;
      else issues.push({ severity: 'error', code: 'frontmatter-map', message: 'Pack frontmatter must be a YAML mapping.' });
    } catch (error) {
      issues.push({ severity: 'error', code: 'frontmatter-yaml', message: `Invalid YAML frontmatter: ${error instanceof Error ? error.message : String(error)}` });
    }
  } else {
    issues.push({ severity: 'error', code: 'frontmatter-missing', message: 'No YAML frontmatter found; a Pack .pack.md starts with a --- frontmatter block.' });
  }

  // Skill fence (optional).
  let skill: Record<string, unknown> | undefined;
  const skillMatch = SKILL_FENCE_RE.exec(source);
  if (skillMatch) {
    try {
      const parsed = JSON.parse(skillMatch[1]) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        skill = parsed as Record<string, unknown>;
        const v3 = skillV3PayloadSchema.safeParse(skill);
        if (!v3.success) {
          for (const issue of v3.error.issues.slice(0, 4)) {
            issues.push({ severity: 'warning', code: 'skill-v3-block', message: `Skill block ${issue.path.join('.')}: ${issue.message}` });
          }
        }
      } else {
        issues.push({ severity: 'error', code: 'skill-fence-shape', message: 'The m2m-skill fence must contain a JSON object.' });
      }
    } catch (error) {
      issues.push({ severity: 'error', code: 'skill-fence-json', message: `m2m-skill fence is not valid JSON: ${error instanceof Error ? error.message : String(error)}` });
    }
  }

  // Asset fences (repeatable, validated independently).
  const assets: AssetDefinition[] = [];
  const seenRefs = new Set<string>();
  ASSET_FENCE_RE.lastIndex = 0;
  let fenceMatch: RegExpExecArray | null;
  while ((fenceMatch = ASSET_FENCE_RE.exec(source)) !== null) {
    const [, fenceKind, fenceId, body] = fenceMatch;
    const ref = `${fenceKind}/${fenceId}`;
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch (error) {
      issues.push({ severity: 'error', code: 'asset-fence-json', ref, message: `Asset fence ${ref} is not valid JSON: ${error instanceof Error ? error.message : String(error)}` });
      continue;
    }
    const result = assetDefinitionSchema.safeParse(parsed);
    if (!result.success) {
      for (const issue of result.error.issues.slice(0, 4)) {
        issues.push({ severity: 'error', code: 'asset-schema', ref, message: `Asset ${ref} ${issue.path.join('.')}: ${issue.message}` });
      }
      continue;
    }
    const asset = result.data;
    if (asset.kind !== fenceKind || asset.id !== fenceId) {
      issues.push({ severity: 'error', code: 'asset-fence-mismatch', ref, message: `Asset fence ${ref} declares kind/id "${asset.kind}/${asset.id}".` });
      continue;
    }
    const key = `${asset.kind}/${asset.id}`;
    if (seenRefs.has(key)) {
      issues.push({ severity: 'error', code: 'asset-duplicate', ref, message: `Duplicate asset fence ${ref}; keeping the first.` });
      continue;
    }
    seenRefs.add(key);
    assets.push(asset);
  }

  const candidate: Record<string, unknown> = {
    packVersion: typeof frontmatter.packVersion === 'string' ? frontmatter.packVersion : '1.0',
    id: frontmatter.id,
    name: frontmatter.name,
    description: frontmatter.description,
    revision: frontmatter.revision,
    author: frontmatter.author,
    dimensionProfile: frontmatter.dimensionProfile,
    skill,
    assets,
    binaryAssets: frontmatter.binaryAssets,
  };
  const manifestResult = packManifestSchema.safeParse(candidate);
  if (!manifestResult.success) {
    for (const issue of manifestResult.error.issues.slice(0, 6)) {
      issues.push({ severity: 'error', code: 'manifest-schema', message: `Pack manifest ${issue.path.join('.') || '(root)'}: ${issue.message}` });
    }
    return { manifest: null, issues, frontmatterFound };
  }
  return { manifest: manifestResult.data, issues, frontmatterFound };
}

function describeAssetControls(asset: AssetDefinition): string[] {
  const lines: string[] = [];
  const slots = asset.colorSlots ?? [];
  /* v0.16.1 (Pack v1.1): rig2d Lean control surface — params, poses and part
     names only; geometry (parts[].vectorLayers, warp controlPoints) lives
     solely in the Full fence, keeping the Director View <1,800 tokens. */
  if (asset.kind === 'rig2d') {
    const rig = asset as unknown as Record<string, unknown>;
    const params = (rig.params as Array<{ id: string; label?: string; min: number; defaultValue: number; max: number }> | undefined) ?? [];
    if (params.length > 0) {
      lines.push(`  - \`rig2dParams\`: ${params.map((p) => `\`${p.id}\` (${p.min}..${p.max}, default ${p.defaultValue})`).join(', ')}`);
      lines.push('  - Drive via layer `rig2dParamValues` / `rig2dParamKeyframes` or `assetOverrides.rig2dParamValues`; blink/mouth auto-bind through `faceRig` when the layer carries word timings.');
    }
    const poses = (rig.posePresets as Array<{ id: string }> | undefined) ?? [];
    if (poses.length > 0) lines.push(`  - \`pose\`: ${poses.map((p) => `\`${p.id}\``).join(' | ')}`);
    const expressions = (rig.expressionPresets as Array<{ id: string }> | undefined) ?? [];
    if (expressions.length > 0) lines.push(`  - \`expression\` (pose preset): ${expressions.map((p) => `\`${p.id}\``).join(' | ')}`);
    const rigParts = (rig.parts as Array<{ id: string }> | undefined) ?? [];
    if (rigParts.length > 0) lines.push(`  - \`rig2dParts\`: ${rigParts.map((p) => `\`${p.id}\``).join(', ')}`);
    if ((rig.physics2d as unknown[] | undefined)?.length) lines.push('  - `physics2d` pendulum chains react to param motion automatically (scrub-exact).');
    if (slots.length > 0) {
      lines.push(`  - \`colorSlots\`: ${slots.map((s) => `\`${s.slotId}\``).join(', ')}`);
    }
    return lines;
  }
  if (slots.length > 0) {
    lines.push(`  - \`colorSlots\`: ${slots.map((s) => `\`${s.slotId}\` (${s.mode === 'pinned' ? s.value : s.value})`).join(', ')}`);
  }
  const record = asset as unknown as Record<string, unknown>;
  const variants = record.surfaceVariants as Array<{ variantGroupId: string; variants: Record<string, unknown> }> | undefined;
  if (variants && variants.length > 0) {
    lines.push(`  - \`surfaceVariants\`: ${variants.map((g) => `\`${g.variantGroupId}\` (${Object.keys(g.variants).map((v) => `\`${v}\``).join(' | ')})`).join(', ')}`);
  }
  const toggles = record.accessoryToggles as Array<{ accessoryId: string; defaultVisible: boolean }> | undefined;
  if (toggles && toggles.length > 0) {
    lines.push(`  - \`accessories\`: ${toggles.map((t) => `\`${t.accessoryId}\` (\`${String(t.defaultVisible)}\`)`).join(', ')}`);
  }
  const poses = record.posePresets as Array<{ poseId: string }> | undefined;
  if (poses && poses.length > 0) {
    lines.push(`  - \`posePresets\`: ${poses.map((p) => `\`${p.poseId}\``).join(', ')}`);
  }
  const pivots = record.exposedPivots as Array<{ partId: string }> | undefined;
  if (pivots && pivots.length > 0) {
    lines.push(`  - \`exposedPivots\`: ${pivots.map((p) => `\`${p.partId}\``).join(', ')}`);
  }
  // v0.17 PR5 (Pack v1.2): Lean control surface — clip/socket/target IDs and
  // the gait kind only; keyframes, socket transforms and part geometry stay
  // in the Full fence so the Director View remains <1,800 tokens.
  const clips = record.actionClips as Array<{ id: string }> | undefined;
  if (clips && clips.length > 0) {
    lines.push(`  - \`actionClips\`: ${clips.map((c) => `\`${c.id}\``).join(', ')} (drive via layer \`assetOverrides.actions\` or authored playClip steps)`);
  }
  const sockets = record.attachSockets as Array<{ id: string }> | undefined;
  if (sockets && sockets.length > 0) {
    lines.push(`  - \`attachSockets\`: ${sockets.map((s) => `\`${s.id}\``).join(', ')} (attachTo socketId)`);
  }
  const cutTargets = record.cutawayTargets as string[] | undefined;
  if (cutTargets && cutTargets.length > 0) {
    lines.push(`  - \`cutawayTargets\`: ${cutTargets.map((t) => `\`${t}\``).join(', ')} (cutaway3d.targetPartIds default)`);
  }
  if (typeof record.gaitProfile === 'string') {
    lines.push(`  - \`gaitProfile\`: \`${record.gaitProfile}\` (walkDriver3d joints.gait on hydration)`);
  }
  const params = record.exposedParams as Array<{ name: string; defaultValue: number }> | undefined;
  if (params && params.length > 0) {
    lines.push(`  - \`paramValues\`: ${params.map((p) => `\`${p.name}\` (${p.defaultValue})`).join(', ')}`);
  }
  const expressions = record.exposedExpressions as string[] | undefined;
  if (expressions && expressions.length > 0) {
    lines.push(`  - \`expression\`: ${expressions.map((e) => `\`${e}\``).join(' | ')}`);
  }
  const parts = record.animatableParts as Array<{ partId: string }> | undefined;
  if (parts && parts.length > 0) {
    lines.push(`  - \`partOverrides\`: ${parts.map((p) => `\`${p.partId}\``).join(', ')}`);
  }
  const slotNames = record.slots as string[] | undefined;
  if (slotNames && slotNames.length > 0) {
    lines.push(`  - \`slots\`: ${slotNames.map((s) => `\`${s}\``).join(', ')}`);
  }
  return lines;
}

function catalogHeader(asset: AssetDefinition): string {
  const record = asset as unknown as Record<string, unknown>;
  const parts = record.parts3d as unknown[] | undefined;
  const setParts = record.setGroup3dParts as unknown[] | undefined;
  const rigParts = asset.kind === 'rig2d' ? (record.parts as unknown[] | undefined) : undefined;
  const count = parts?.length ?? setParts?.length ?? rigParts?.length;
  const sizeNote = count ? (asset.kind === 'rig2d' ? `, ${count} rig parts` : `, ${count} parts`) : '';
  return `- \`${packAssetRef('', asset).replace(/^\//, '')}\` (**${asset.kind}**${sizeNote}): ${asset.description}`;
}

/**
 * Serialize a PackManifest to `.pack.md`. `mode: 'lean'` emits the Director
 * View (frontmatter + §1 rules + §2 catalog + assetRef snippet, fences
 * stripped); `mode: 'full'` additionally appends every machine fence for
 * lossless round-trip editing.
 */
export function exportPackMarkdown(manifest: PackManifest, mode: 'lean' | 'full'): string {
  const lines: string[] = [];
  const frontmatter: Record<string, unknown> = {
    packVersion: manifest.packVersion,
    id: manifest.id,
    name: manifest.name,
    revision: manifest.revision,
    dimensionProfile: manifest.dimensionProfile,
    description: manifest.description,
    includes: {
      skill: Boolean(manifest.skill),
      assets: manifest.assets.map((a) => `${a.kind}/${a.id}`),
    },
  };
  if (manifest.author) frontmatter.author = manifest.author;
  if (manifest.binaryAssets && manifest.binaryAssets.length > 0) frontmatter.binaryAssets = manifest.binaryAssets;
  lines.push('---', yamlDump(frontmatter, { lineWidth: 120 }).trimEnd(), '---', '');
  lines.push(`# M2M Pack: ${manifest.name}`, '');

  // §1 Director rules (generated from the skill payload when present).
  lines.push('## 1. Director\'s Skill Rules & Look-Dev Lock', '');
  const skill = manifest.skill as Record<string, unknown> | undefined;
  const lookDev = (skill?.lookDev3d ?? {}) as Record<string, unknown>;
  const palette = (skill?.palette ?? {}) as Record<string, unknown>;
  const lookParts: string[] = [];
  if (lookDev.toneMapping) lookParts.push(`toneMapping: ${JSON.stringify(lookDev.toneMapping)}`);
  if (lookDev.lightingRig) lookParts.push(`lightingRig: ${JSON.stringify(lookDev.lightingRig)}`);
  if (lookDev.envPreset) lookParts.push(`envPreset: ${JSON.stringify(lookDev.envPreset)}`);
  if (lookDev.floorMode) lookParts.push(`floorMode: ${JSON.stringify(lookDev.floorMode)}`);
  const postFx = lookDev.postFxDefaults as Record<string, unknown> | undefined;
  if (postFx?.ssao !== undefined) lookParts.push(`postFx.ssao: ${postFx.ssao}`);
  lines.push(lookParts.length > 0 ? `- **3D Look-Dev:** ${lookParts.join(', ')}.` : '- **3D Look-Dev:** project defaults (no skill lookDev3d authored).');
  const paletteBits = Object.entries(palette).filter(([, v]) => typeof v === 'string').map(([k, v]) => `${k} ${v}`);
  if (paletteBits.length > 0) lines.push(`- **Palette:** ${paletteBits.join(', ')}.`);
  const cameraGrammar = (skill?.cameraGrammar ?? {}) as Record<string, unknown>;
  const allowed = cameraGrammar.allowedMovePresets as string[] | undefined;
  if (allowed && allowed.length > 0) lines.push(`- **Camera Grammar:** ${allowed.map((m) => `\`${m}\``).join(', ')}${cameraGrammar.focalLengthRangeMm ? ` (${(cameraGrammar.focalLengthRangeMm as number[]).join('mm–')}mm)` : ''}.`);
  const bans = (skill?.antiSlopBans ?? []) as string[];
  if (bans.length > 0) lines.push(`- **Anti-Slop Bans:** ${bans.join('; ')}.`);
  lines.push('');

  // §2 Asset control catalog.
  lines.push('## 2. Asset Control Catalog (Use `assetRef` — Never Duplicate Geometry)', '');
  if (manifest.assets.length === 0) {
    lines.push('- _(no assets — standalone Skill pack)_', '');
  } else {
    for (const asset of manifest.assets) {
      lines.push(catalogHeader(asset).replace('- `','- `'+`${manifest.id}/`));
      lines.push(...describeAssetControls(asset));
    }
    lines.push('');
  }

  // assetRef usage snippet.
  const firstRef = manifest.assets[0] ? `${manifest.id}/${manifest.assets[0].kind}/${manifest.assets[0].id}` : `${manifest.id}/group3d/<assetId>`;
  lines.push('## 3. Film Usage (assetRef)', '');
  lines.push('```json');
  lines.push(JSON.stringify({
    packDependencies: [{ packId: manifest.id, minRevision: manifest.revision, packName: manifest.name }],
    beats: [{ id: 'beat-1', durationSec: 4, layers: [{ id: 'b1-hero', kind: 'model3d', x: 50, y: 50, widthPct: 60, assetRef: firstRef, assetOverrides: { pose: 'idle' } }] }],
  }, null, 2));
  lines.push('```', '');
  lines.push(`_Reference any catalog asset as \`<packId>/<kind>/<assetId>\` (e.g. \`${firstRef}\`) and store only \`assetOverrides\` per beat. Never copy asset geometry into a film._`, '');

  if (mode === 'full') {
    lines.push('<!-- ===== M2M MACHINE SOURCE OF TRUTH (STRIPPED IN LEAN DIRECTOR VIEW) ===== -->', '');
    if (skill) {
      lines.push('```json m2m-skill', JSON.stringify(skill, null, 2), '```', '');
    }
    for (const asset of manifest.assets) {
      lines.push(`\`\`\`json m2m-asset:${asset.kind}:${asset.id}`, JSON.stringify(asset, null, 2), '```', '');
    }
  }
  return lines.join('\n');
}

export interface PackDiffEntry {
  ref: string;
  changedFields: string[];
}

export interface PackDiffResult {
  added: string[];
  edited: PackDiffEntry[];
  unchanged: string[];
  skillChanged: boolean;
  incomingRevision: number;
  existingRevision: number;
}

function changedTopLevelFields(a: unknown, b: unknown): string[] {
  const ra = (a ?? {}) as Record<string, unknown>;
  const rb = (b ?? {}) as Record<string, unknown>;
  const keys = new Set([...Object.keys(ra), ...Object.keys(rb)]);
  const changed: string[] = [];
  for (const key of keys) {
    if (JSON.stringify(ra[key]) !== JSON.stringify(rb[key])) changed.push(key);
  }
  return changed.sort();
}

/** Field-level diff between an installed pack and an incoming `.pack.md`. */
export function diffPacks(existing: PackManifest, incoming: PackManifest): PackDiffResult {
  const existingByRef = new Map(existing.assets.map((a) => [`${a.kind}/${a.id}`, a]));
  const incomingByRef = new Map(incoming.assets.map((a) => [`${a.kind}/${a.id}`, a]));
  const added: string[] = [];
  const edited: PackDiffEntry[] = [];
  const unchanged: string[] = [];
  for (const [ref, asset] of incomingByRef) {
    const prev = existingByRef.get(ref);
    if (!prev) {
      added.push(ref);
    } else {
      const fields = changedTopLevelFields(prev, asset);
      if (fields.length > 0) edited.push({ ref, changedFields: fields });
      else unchanged.push(ref);
    }
  }
  return {
    added: added.sort(),
    edited: edited.sort((x, y) => x.ref.localeCompare(y.ref)),
    unchanged: unchanged.sort(),
    skillChanged: JSON.stringify(existing.skill ?? null) !== JSON.stringify(incoming.skill ?? null),
    incomingRevision: incoming.revision,
    existingRevision: existing.revision,
  };
}

/**
 * Merge an incoming pack over an installed one. `update` keeps the pack id
 * and guarantees a strictly higher revision; `copy` installs under a new id
 * (the caller-chosen slug) without touching the original.
 */
export function mergePackUpdate(existing: PackManifest, incoming: PackManifest, mode: 'update' | 'copy', copyId?: string): PackManifest {
  if (mode === 'copy') {
    const id = slugifyId(copyId ?? `${incoming.id}-copy`, `${incoming.id}-copy`);
    return { ...structuredCloneSafe(incoming), id };
  }
  const revision = incoming.revision > existing.revision ? incoming.revision : existing.revision + 1;
  return { ...structuredCloneSafe(incoming), id: existing.id, revision };
}

function structuredCloneSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Legacy adapter (§1 archetype 3): project a Skill v2.0/v2.1 package into a
 * Pack v1 manifest — the skill payload travels as-is and every component
 * recipe becomes a `kind: "component"` asset addressed by stable id.
 */
export function skillToPackManifest(skill: TasteSkillSpec): PackManifest {
  const packId = slugifyId(skill.id || skill.skillId || skill.name || 'skill-pack', 'skill-pack');
  const componentCategories = new Set(['text', 'card', 'callout', 'hud', 'control', 'surface', '3d']);
  const assets: AssetDefinition[] = (skill.components ?? []).map((component, index) => {
    const assetId = slugifyId(component.id || component.name || `component-${index + 1}`, `component-${index + 1}`);
    const category = componentCategories.has(component.category) ? component.category : 'card';
    return {
      kind: 'component',
      id: assetId,
      name: component.name || assetId,
      description: (component.description || '').slice(0, 320),
      tags: [],
      revision: 1,
      category: category as 'card',
      slots: component.slots ?? [],
      layers: (component.layers ?? []).map((l) => ({ ...l }) as Record<string, unknown>),
    } as AssetDefinition;
  }).filter((a) => a.kind === 'component' && (a as { layers: unknown[] }).layers.length > 0);

  const skillPayload: Record<string, unknown> = {
    skillVersion: skill.skillVersion ?? '2.1',
    id: skill.id,
    name: skill.name,
    palette: skill.palette,
    fontPairing: skill.fontPairing,
    motionSignature: skill.motionSignature,
    motionDna: skill.motionDna,
    variableModes: skill.variableModes,
    antiSlopBans: skill.antiSlopBans,
  };
  if (skill.lookDev3d) skillPayload.lookDev3d = skill.lookDev3d;
  if (skill.cameraGrammar) skillPayload.cameraGrammar = skill.cameraGrammar;
  if (skill.audioIdentity) skillPayload.audioIdentity = skill.audioIdentity;

  return packManifestSchema.parse({
    packVersion: '1.0',
    id: packId,
    name: skill.name || packId,
    description: (skill.tagline || skill.visualThesis || '').slice(0, 320),
    revision: 1,
    dimensionProfile: skill.dimensionProfile ?? '2d+3d',
    skill: skillPayload,
    assets,
  });
}
