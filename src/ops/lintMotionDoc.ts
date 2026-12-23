import { contrastRatio, resolveAccessibleStagePalette, resolveLayerBackingFill, resolveTextLayerColor } from '../stage/stageContrast';
import { layerStartSec } from '../stage/layerTiming';
import { layersOverlapInTime, measureLayerBox } from './layerBounds';
import type { TextBoxTypography } from '../types/layerBoxModel';
import { normalizeMotionDoc, resolvePixelDimensions, validateComponentInstances, autoLayoutShrinkReport, type AspectRatio, type BeatNode, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { sanitizeNarrationLine } from './narrationIntegrity';
import { findThinHighlights } from './highlightFit';
import { assertDocumentLocks } from '../ai/changeReceipt';
import { typographyDiagnostics } from './typographyQa';
import { collectParametricDiagnostics } from '../parametric/scriptDiagnostics';

export function estimateLayerBoxPct(layer: StageLayer, aspectRatio: AspectRatio, typography?: TextBoxTypography): { left: number; right: number; top: number; bottom: number; widthPct: number; heightPct: number } {
  const { left, right, top, bottom, widthPct, heightPct } = measureLayerBox(layer, aspectRatio, typography);
  return { left, right, top, bottom, widthPct, heightPct };
}

export interface QACheckItem { id: string; severity: 'pass' | 'warn' | 'error'; category: 'readTime' | 'camera' | 'format' | 'harmony' | 'contrast' | 'spatial'; message: string; beatId?: string }
export interface QAReport { score: number; totalDurationSec: number; checks: QACheckItem[]; scope?: 'technical-advisory'; visualQuality?: 'not-evaluated'; fulfillment?: 'not-evaluated' }

export function countCleanWords(markup: string): number { return markup.replace(/[*~/]/g, ' ').trim().split(/\s+/).filter(Boolean).length; }

export function computeBeatReadTimeFloorSec(beat: BeatNode): number {
  let primary = 0; let secondary = 0; let widget = false;
  if (beat.layers.length) for (const layer of beat.layers) {
    if (layer.kind === 'text' && layer.text) {
      if (layer.textRole === 'subtitle' || layer.textRole === 'caption') secondary += countCleanWords(layer.text);
      else primary += countCleanWords(layer.text);
    } else if (layer.kind === 'metric') primary += countCleanWords(`${layer.metricValue ?? ''} ${layer.metricLabel ?? ''}`);
    else if (layer.kind === 'widget' && layer.widgetKind !== 'none') widget = true;
  } else { primary = countCleanWords(beat.headline); widget = beat.cardWidget !== 'none'; }
  return !primary && !secondary && !widget ? 1.5 : Number(Math.max(1.8, 0.55 + primary * 0.2 + secondary * 0.14 + (widget ? 0.45 : 0)).toFixed(2));
}

const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const emptyText = (layer: StageLayer) => layer.kind === 'text' && layer.text !== undefined && !layer.text.trim();

function normalizeHexColor(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!HEX_COLOR_RE.test(trimmed)) return null;
  if (trimmed.length === 4) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
  }
  return trimmed;
}

function entranceFamily(entrance: string | undefined): string | null {
  if (!entrance || entrance === 'none') return null;
  if (['wordBlurRise', 'wordFocusDim', 'editorialMaskSlide', 'focusPull'].includes(entrance)) return 'editorial';
  if (['typewriter', 'typewriterCursor', 'wordStagger', 'letterWave', 'scrambleDecode', 'highlightSweep', 'marqueeScroll'].includes(entrance)) return 'kineticType';
  if (['slideLeft', 'slideRight', 'slideUp', 'slideDown'].includes(entrance)) return 'slide';
  if (['dropBounce', 'popSpring', 'elasticPop'].includes(entrance)) return 'springPop';
  if (entrance === 'scaleSnapLock') return 'scaleLock';
  return entrance;
}

function estimateLocalBackingHex(
  layer: StageLayer,
  layerIdx: number,
  beat: BeatNode,
  aspectRatio: AspectRatio,
  stageBgHex: string,
  stageAccentHex: string
): string {
  // 1. Explicit text box backing fill takes immediate precedence.
  const boxFill = normalizeHexColor(layer.boxStyle?.fill);
  if (boxFill) return boxFill;

  // 2. Check overlapping solid backing layers painted behind this layer (lower z, or equal z & earlier index).
  const targetBox = estimateLayerBoxPct(layer, aspectRatio);
  const cx = (targetBox.left + targetBox.right) / 2;
  const cy = (targetBox.top + targetBox.bottom) / 2;
  const layerZ = layer.z ?? 0;

  let bestHex: string | null = null;
  let bestZ = -Infinity;
  let bestIdx = -1;

  for (let i = 0; i < beat.layers.length; i++) {
    const candidate = beat.layers[i];
    if (candidate.id === layer.id || candidate.opacity <= 0.25) continue;
    const candZ = candidate.z ?? 0;
    const paintedBehind = candZ < layerZ || (candZ === layerZ && i < layerIdx);
    if (!paintedBehind) continue;

    let fillHex: string | null = null;
    if (candidate.kind === 'vector') {
      if (candidate.vectorFill?.kind === 'solid' && (candidate.vectorFill.opacity ?? 1) > 0.25) {
        fillHex = normalizeHexColor(candidate.vectorFill.color);
      }
    } else if (candidate.kind === 'shape') {
      const isCardLike =
        candidate.shapeKind === 'frameBox' ||
        candidate.shapeKind === 'highlightBlock' ||
        candidate.shapeKind === 'pillLine' ||
        candidate.shapeKind === 'circleOrb' ||
        /\b(?:card|panel|box|pill|highlight|bar|bg|backdrop)\b/i.test(candidate.name ?? '');
      if (isCardLike && candidate.fillMode !== 'outline') {
        fillHex =
          normalizeHexColor(candidate.customColor) ??
          (candidate.vectorFill?.kind === 'solid' ? normalizeHexColor(candidate.vectorFill.color) : null) ??
          (candidate.shapeKind === 'highlightBlock' ? normalizeHexColor(stageAccentHex) : null);
      }
    } else if (candidate.kind === 'widget') {
      fillHex = normalizeHexColor(candidate.widgetBgColor);
    }
    if (!fillHex) continue;

    const candBox = estimateLayerBoxPct(candidate, aspectRatio);
    const coversCenter =
      cx >= candBox.left - 1 && cx <= candBox.right + 1 && cy >= candBox.top - 1 && cy <= candBox.bottom + 1;
    if (!coversCenter) continue;

    if (candZ > bestZ || (candZ === bestZ && i > bestIdx)) {
      bestZ = candZ;
      bestIdx = i;
      bestHex = fillHex;
    }
  }

  return bestHex ?? stageBgHex;
}

const CAMERA_EXEMPT_TASTE_SKILLS = new Set(['editorial-still', 'swiss-brutalist-grid']);
const CENTERED_EXEMPT_TASTE_SKILLS = new Set(['editorial-still', 'kinetic-typography-manifesto']);
const MORPH_COMPATIBLE_TRANSITIONS = new Set(['magicMoveMorph', 'floodShapeMorph', 'worldCameraContinuous']);

/**
 * Asset3D lints (Phase A) run through buildAsset — geometry + three — so the
 * heavy module is injected instead of imported. Registered by
 * `src/ops/assetLints.ts`; unregistered on the dashboard entry graph (G1) and
 * until the studio finishes its post-mount dynamic import (G2 mount path).
 */
export type AssetDocLinter = (doc: MotionDoc) => { checks: QACheckItem[]; penalty: number };
let assetDocLinter: AssetDocLinter | null = null;
export function registerAssetDocLinter(linter: AssetDocLinter | null): void {
  assetDocLinter = linter;
}

/**
 * v0.14.0 (G1): skill-lock QA needs the taste-skill registry (169 KB of skill
 * data) — registered from the studio side (and test setup) instead of imported,
 * so lint never drags the registry into the /projects entry graph. Unbound =
 * skill-lock checks skip; the studio re-lints once the registry lands.
 */
export type SkillQaCheckers = typeof import('../marketplace/tasteSkillsRegistry');
let skillQaCheckers: SkillQaCheckers | null = null;
export function registerSkillQaCheckers(mod: SkillQaCheckers | null): void {
  skillQaCheckers = mod;
}

export function lintMotionDoc(raw: MotionDoc): QAReport {
  const doc = normalizeMotionDoc(raw); const checks: QACheckItem[] = []; let penalty = 0;
  const dimensions = resolvePixelDimensions(doc.format.aspectRatio, doc.format.resolutionTier);
  if (dimensions.width % 2 || dimensions.height % 2) { checks.push({ id: 'even-pixels', severity: 'error', category: 'format', message: 'H.264 export dimensions must be even integers.' }); penalty += 25; }
  else checks.push({ id: 'even-pixels', severity: 'pass', category: 'format', message: `${dimensions.width}x${dimensions.height} (${doc.format.aspectRatio}, ${doc.format.fps}fps) H.264 even-pixel verified.` });
  // highlightBlock used as a backing bar, thinner than the text it covers (the reported "$100,000+ crossed by a line").
  for (const hit of findThinHighlights(doc)) {
    const fix = hit.reachable
      ? `Set heightScale to ${hit.neededScale} or more, or let Fix N issues do it.`
      : `Use a smaller fontSizeMu, or split the text over two beats.`;
    checks.push({
      id: `highlight-${hit.beatId}-${hit.barId}`,
      severity: 'warn',
      category: 'spatial',
      beatId: hit.beatId,
      message: `[${hit.beatId} / ${hit.barId}] highlight bar is ${hit.barPx} px tall, thinner than the text it sits on ("${hit.text}", ${hit.textPx} px). What was done: nothing yet. How to fix: ${fix}`,
    });
  }
  // Blueprint R1: a container that had to shrink its children to fit is reported, so the owner sees it.
  for (const shrink of autoLayoutShrinkReport(raw)) { checks.push({ id: 'auto-layout-shrink', severity: 'warn', category: 'spatial', message: `Auto-layout container \"${shrink.containerName}\" shrank its children to fit. Shorten their text or give the container more width or height.`, beatId: shrink.beatId }); penalty += 5; }
  // Blueprint R3: a component instance that cannot expand is dropped at normalisation; report why.
  for (const message of validateComponentInstances(raw)) { checks.push({ id: 'component-instance', severity: 'error', category: 'spatial', message }); penalty += 25; }
  // World engine asset lints (not found, clamped params, reduced detail, over budget) come from the
  // same buildAsset that Stage and Export use, so the report matches what renders. Info notes stay out.
  // v0.14.0 (G1): buildAsset imports three, and three must never reach the /projects entry graph —
  // the linter registers from src/ops/assetLints.ts when the studio side loads, and openProject
  // refreshes the QA report once that dynamic import lands (G2 mount path).
  if (assetDocLinter) {
    const fromAssets = assetDocLinter(doc);
    for (const check of fromAssets.checks) checks.push(check);
    penalty += fromAssets.penalty;
  }
  for (const beat of doc.beats) {
    // Phase 6 (C2a): track-matte source validation. Invalid sources render the
    // content layer unmasked in both Stage and export.
    for (const layer of beat.layers) {
      if (!layer.trackMatte) continue;
      const sourceId = layer.trackMatte.sourceLayerId;
      const source = beat.layers.find((candidate) => candidate.id === sourceId);
      if (!source || source.id === layer.id) {
        checks.push({ id: `track-matte-${layer.id}`, severity: 'warn', category: 'spatial', beatId: beat.id, message: `Beat "${beat.displayName || beat.id}": "${layer.name || layer.id}" points at missing track-matte source "${sourceId ?? ''}"; matte ignored, layer renders unmasked.` });
        penalty += 5;
      } else if (source.kind === 'model3d') {
        checks.push({ id: `track-matte-${layer.id}`, severity: 'warn', category: 'spatial', beatId: beat.id, message: `Beat "${beat.displayName || beat.id}": track-matte source "${source.name || source.id}" is 3D; matte ignored, layer renders unmasked.` });
        penalty += 5;
      }
    }
  }
  const palette = resolveAccessibleStagePalette(doc);
  if (palette.primaryContrast < 4.5 || palette.accentContrast < 4.5) { checks.push({ id: 'stage-wcag', severity: 'warn', category: 'contrast', message: `Theme WCAG contrast warning (${palette.primaryContrast}:1 primary, ${palette.accentContrast}:1 accent). Inspect actual artwork and custom paints separately.` }); penalty += 10; }
  else checks.push({ id: 'stage-wcag', severity: 'pass', category: 'contrast', message: `Theme WCAG AA contrast (${palette.primaryContrast}:1 primary, ${palette.accentContrast}:1 accent). This is not visual certification of every painted element.` });
  if (doc.format.posterizeFps > 0 && doc.format.fps % doc.format.posterizeFps !== 0) { checks.push({ id: 'posterize-fps', severity: 'warn', category: 'format', message: 'Posterized frame holds do not divide the selected frame rate evenly.' }); penalty += 8; }
  if (doc.beats.length >= 4) {
    const cameraExempt = Boolean(
      doc.camera3dPath ||
      doc.beats.some((beat) => beat.transitionOut === 'worldCameraContinuous') ||
      (doc.tasteSkillId && CAMERA_EXEMPT_TASTE_SKILLS.has(doc.tasteSkillId))
    );
    if (cameraExempt) {
      checks.push({ id: 'camera-variety', severity: 'pass', category: 'camera', message: 'Camera monotony gate exempt for continuous 3D camera path or editorial stillness skill.' });
    } else {
      const moveCounts = new Map<string, number>();
      for (const beat of doc.beats) moveCounts.set(beat.camera.move, (moveCounts.get(beat.camera.move) ?? 0) + 1);
      const [dominantMove, dominantCount] = [...moveCounts.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['static', 0];
      let longestRun = 1; let run = 1;
      for (let i = 1; i < doc.beats.length; i++) { run = doc.beats[i].camera.move === doc.beats[i - 1].camera.move ? run + 1 : 1; longestRun = Math.max(longestRun, run); }
      if (dominantMove !== 'static' && (dominantCount / doc.beats.length >= 0.6 || longestRun >= 3)) {
        checks.push({ id: 'camera-monotony', severity: 'warn', category: 'camera', message: `Camera monotony: ${dominantCount} of ${doc.beats.length} beats use ${dominantMove} (longest run ${longestRun}). Vary the move family or use stillness deliberately.` });
        penalty += 10;
      } else checks.push({ id: 'camera-variety', severity: 'pass', category: 'camera', message: 'Camera moves are not mechanically repeated across the film.' });
    }
  }
  // Totem-Pole Centering Detector: on widescreen films with >= 4 beats, warn when >= 80% of primary reading layers
  // sit strictly at x in [46, 54] with identical vertical stacking (exempting intentional centered skills and portrait/square canvases).
  const isWideCanvas = doc.format.aspectRatio === '16:9' || doc.format.aspectRatio === '4:3' || doc.format.aspectRatio === '5:4';
  const isCenteredExempt = Boolean(
    !isWideCanvas ||
    (doc.tasteSkillId &&
      (CENTERED_EXEMPT_TASTE_SKILLS.has(doc.tasteSkillId) || /manifesto|centered/i.test(doc.tasteSkillId)))
  );
  if (doc.beats.length >= 4 && !isCenteredExempt) {
    const primaryReadings: StageLayer[] = [];
    const stackSignatures = new Map<string, number>();
    for (const beat of doc.beats) {
      const readings = beat.layers.filter(
        (layer) => (layer.kind === 'text' || layer.kind === 'metric') && layer.opacity > 0.005 && layer.layerRole !== 'background' && !(layer.kind === 'text' && layer.text !== undefined && !layer.text.trim())
      );
      if (!readings.length) continue;
      primaryReadings.push(...readings);
      if (readings.every((layer) => layer.x >= 46 && layer.x <= 54)) {
        const sig = readings
          .map((layer) => Math.round(layer.y / 6))
          .sort((a, b) => a - b)
          .join(',');
        stackSignatures.set(sig, (stackSignatures.get(sig) ?? 0) + 1);
      }
    }
    const centeredCount = primaryReadings.filter((layer) => layer.x >= 46 && layer.x <= 54).length;
    const maxIdenticalStackBeats = Math.max(0, ...stackSignatures.values());
    if (
      primaryReadings.length >= 4 &&
      centeredCount / primaryReadings.length >= 0.8 &&
      maxIdenticalStackBeats / doc.beats.length >= 0.8
    ) {
      checks.push({
        id: 'totem-pole-centering',
        severity: 'warn',
        category: 'spatial',
        message: `Totem-pole centering: ${centeredCount} of ${primaryReadings.length} reading layers sit at x ∈ [46, 54] with identical vertical stacking across ${maxIdenticalStackBeats} of ${doc.beats.length} beats. Vary horizontal composition across beats.`,
      });
      penalty += 6;
    }
  }
  if (doc.audio.voiceoverEnabled) {
    const productionNotes = doc.beats.filter((beat) => beat.voiceoverLine?.trim() && !sanitizeNarrationLine(beat.voiceoverLine));
    if (productionNotes.length) {
      checks.push({ id: 'narration-integrity', severity: 'warn', category: 'harmony', message: `${productionNotes.length} narration field(s) contain production notes rather than speakable words; they must not be synthesized as voiceover.` });
      penalty += 12;
    }
  }
  for (const [index, beat] of doc.beats.entries()) {
    const floor = computeBeatReadTimeFloorSec(beat);
    if (beat.durationSec + 0.05 < floor) { checks.push({ id: `read-${beat.id}`, severity: 'warn', category: 'readTime', beatId: beat.id, message: `Beat ${index + 1}: ${beat.durationSec.toFixed(1)}s is below the estimated ${floor.toFixed(1)}s reading floor. Timing was not changed.` }); penalty += 7; }
    // Phase D: safe-zone audit retired. Off-stage geometry is still surfaced via overlap/QA checks; full-bleed layers are intentional.
    const layers = beat.layers.filter((layer) => layer.opacity > 0.005 && layer.kind !== 'shape' && layer.kind !== 'adjustment' && layer.layerRole !== 'background' && !emptyText(layer) && !(layer.hideMatteSource && beat.layers.some((s) => s.trackMatte?.sourceLayerId === layer.id)));
    for (let a = 0; a < layers.length; a++) for (let b = a + 1; b < layers.length; b++) {
      const first = layers[a]; const second = layers[b];
      if (first.groupId && first.groupId === second.groupId) continue;
      if (!['text', 'metric'].includes(first.kind) && !['text', 'metric'].includes(second.kind)) continue;
      if (!layersOverlapInTime(first, second, beat.durationSec)) continue;
      const x = estimateLayerBoxPct(first, doc.format.aspectRatio); const y = estimateLayerBoxPct(second, doc.format.aspectRatio);
      if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1) {
        checks.push({ id: `overlap-${beat.id}-${first.id}-${second.id}`, severity: 'warn', category: 'spatial', beatId: beat.id, message: `Beat ${index + 1}: reading-area overlap between "${first.name}" and "${second.name}". Inspect the composition; no objects were rearranged.` }); penalty += 6;
      }
    }

    // 1. Local-Surface WCAG Contrast for text/metric layers with explicit customColor.
    const beatPalette = resolveAccessibleStagePalette(doc, beat);
    beat.layers.forEach((layer, lIdx) => {
      if (layer.opacity <= 0.005 || (layer.kind !== 'text' && layer.kind !== 'metric') || emptyText(layer)) return;
      const fgHex = normalizeHexColor(layer.kind === 'metric' && layer.colorTone === 'primary' ? beatPalette.fgAccent : resolveTextLayerColor(layer, beatPalette));
      if (!fgHex) return;
      const backingHex = resolveLayerBackingFill(layer, beat.layers, beatPalette.bgBaseHex, doc, beat) || estimateLocalBackingHex(layer, lIdx, beat, doc.format.aspectRatio, beatPalette.bgBaseHex, beatPalette.fgAccent);
      const ratio = contrastRatio(fgHex, backingHex);
      if (ratio < 4.5) {
        checks.push({
          id: `local-contrast-${beat.id}-${layer.id}`,
          severity: 'error',
          category: 'contrast',
          beatId: beat.id,
          message: `Beat ${index + 1}: "${layer.name || layer.id}" (${fgHex}) has low contrast (${ratio.toFixed(2)}:1 < 4.5:1) against local surface ${backingHex}.`,
        });
        penalty += 12;
      }
    });

    // 3. Motion-Salad Detector: flag beats mixing >= 4 distinct conflicting entrance families on simultaneous layers.
    const activeAnimLayers = beat.layers.filter(
      (layer) => layer.opacity > 0.005 && layer.kind !== 'adjustment' && layer.layerRole !== 'background' && !emptyText(layer) && entranceFamily(layer.entrance) !== null
    );
    if (activeAnimLayers.length >= 4) {
      let saladFamilies: Set<string> | null = null;
      for (const anchor of activeAnimLayers) {
        const anchorStart = layerStartSec(anchor);
        const families = new Set<string>();
        for (const peer of activeAnimLayers) {
          if (Math.abs(layerStartSec(peer) - anchorStart) <= 0.25) {
            const fam = entranceFamily(peer.entrance);
            if (fam) families.add(fam);
          }
        }
        if (families.size >= 4) {
          saladFamilies = families;
          break;
        }
      }
      if (saladFamilies) {
        checks.push({
          id: `motion-salad-${beat.id}`,
          severity: 'warn',
          category: 'harmony',
          beatId: beat.id,
          message: `Beat ${index + 1}: motion salad detected — simultaneous layers mix ${saladFamilies.size} conflicting entrance families (${[...saladFamilies].join(', ')}). Lock to one coherent motion signature.`,
        });
        penalty += 8;
      }
    }

    // 4. Duplicate Same-Beat morphId & Non-Morph Transition Check.
    const morphCounts = new Map<string, number>();
    for (const layer of beat.layers) {
      const mId = layer.morphId?.trim();
      if (!mId) continue;
      morphCounts.set(mId, (morphCounts.get(mId) ?? 0) + 1);
    }
    for (const [mId, count] of morphCounts.entries()) {
      if (count >= 2) {
        checks.push({
          id: `morph-duplicate-${beat.id}-${mId}`,
          severity: 'error',
          category: 'harmony',
          beatId: beat.id,
          message: `Beat ${index + 1}: duplicate morphId "${mId}" on ${count} layers inside the same beat. Each morphId must be unique per beat.`,
        });
        penalty += 10;
      }
    }
    const nextBeat = doc.beats[index + 1];
    if (nextBeat) {
      const currentMorphs = new Set(
        [beat.morphId?.trim(), ...beat.layers.map((l) => l.morphId?.trim())].filter((v): v is string => Boolean(v))
      );
      const nextMorphs = new Set(
        [nextBeat.morphId?.trim(), ...nextBeat.layers.map((l) => l.morphId?.trim())].filter((v): v is string => Boolean(v))
      );
      const shared = [...currentMorphs].filter((id) => nextMorphs.has(id));
      if (shared.length > 0 && !MORPH_COMPATIBLE_TRANSITIONS.has(beat.transitionOut)) {
        checks.push({
          id: `morph-transition-${beat.id}`,
          severity: 'warn',
          category: 'harmony',
          beatId: beat.id,
          message: `Beat ${index + 1}: shares morphId (${shared.join(', ')}) with Beat ${index + 2} but uses transitionOut "${beat.transitionOut}" instead of magicMoveMorph, floodShapeMorph, or worldCameraContinuous.`,
        });
        penalty += 6;
      }
    }

    // 5. Sensory Safety Gate (OpenMotion pattern): flag vestibular flash/spin hazards (> 3 Hz oscillation/pulse or rapid spin/flash spikes).
    for (const layer of beat.layers) {
      if (layer.opacity <= 0.005) continue;
      let hazardReason: string | null = null;
      for (const mod of layer.motionModifiers ?? []) {
        if ((mod.kind === 'oscillate' || mod.kind === 'pulse' || mod.kind === 'bounce') && mod.frequencyHz > 3) {
          hazardReason = `${mod.kind} modifier on "${mod.channel}" runs at ${mod.frequencyHz} Hz (> 3 Hz photosensitive/vestibular threshold)`;
          break;
        }
        if (mod.kind === 'spin' && (mod.frequencyHz > 3 || Math.abs(mod.amplitude) * mod.frequencyHz > 360)) {
          hazardReason = `spin modifier exceeds safe rotation velocity (${mod.frequencyHz} Hz, amplitude ${mod.amplitude})`;
          break;
        }
      }
      if (!hazardReason && layer.motionKeyframes?.length) {
        const rotKeys = layer.motionKeyframes
          .filter((k) => k.channel === 'rotationDeg')
          .sort((a, b) => a.timeSec - b.timeSec);
        for (let k = 1; k < rotKeys.length; k++) {
          const dt = rotKeys[k].timeSec - rotKeys[k - 1].timeSec;
          if (dt > 0 && Math.abs(rotKeys[k].value - rotKeys[k - 1].value) / dt > 720) {
            hazardReason = `rapid rotation spike (${Math.round(Math.abs(rotKeys[k].value - rotKeys[k - 1].value) / dt)} deg/s > 720 deg/s)`;
            break;
          }
        }
      }
      if (!hazardReason && layer.motionKeyframes?.length) {
        const opKeys = layer.motionKeyframes
          .filter((k) => k.channel === 'opacity')
          .sort((a, b) => a.timeSec - b.timeSec);
        const flashTimes: number[] = [];
        for (let k = 1; k < opKeys.length; k++) {
          if (Math.abs(opKeys[k].value - opKeys[k - 1].value) >= 0.5) {
            flashTimes.push(opKeys[k].timeSec);
          }
        }
        for (let f = 0; f < flashTimes.length; f++) {
          const inWindow = flashTimes.filter((t) => t >= flashTimes[f] && t <= flashTimes[f] + 1.0).length;
          if (inWindow >= 4) {
            hazardReason = `rapid opacity flashing (${inWindow} flashes/sec > 3 Hz threshold)`;
            break;
          }
        }
      }
      if (hazardReason) {
        checks.push({
          id: `sensory-safety-${beat.id}-${layer.id}`,
          severity: 'error',
          category: 'harmony',
          beatId: beat.id,
          message: `Beat ${index + 1}: sensory safety hazard on "${layer.name || layer.id}" — ${hazardReason}.`,
        });
        penalty += 15;
      }
    }
  }

  // 6. Skill v2 Rules Linter: enforce active Taste Skill rules (transitions, entrances, glass, radii, banned copy).
  for (const diagnostic of typographyDiagnostics(doc)) { checks.push({ id: `${diagnostic.code}-${diagnostic.beatId}-${diagnostic.layerId}`, severity: 'error', category: 'spatial', beatId: diagnostic.beatId, message: diagnostic.message }); penalty += diagnostic.code === 'mid_word_break' ? 12 : 8; }
  const activeSkill = doc.tasteSkillId && skillQaCheckers ? skillQaCheckers.getSkillById(doc.tasteSkillId) : undefined;
  const skillRules = activeSkill?.rules;
  if (activeSkill && (skillRules || activeSkill.copyRules?.bannedPhrases?.length)) {
    const skillName = activeSkill.name;
    const allowedTransitions = Array.isArray(skillRules?.allowedTransitions) && skillRules.allowedTransitions.length
      ? new Set(skillRules.allowedTransitions)
      : null;
    const forbiddenTransitions = new Set(Array.isArray(skillRules?.forbiddenTransitions) ? skillRules.forbiddenTransitions : []);
    const forbiddenEntrances = new Set(Array.isArray(skillRules?.forbiddenEntrances) ? skillRules.forbiddenEntrances : []);
    const bannedCopyRegexes = [...new Set([...(Array.isArray(skillRules?.bannedCopyPhrases) ? skillRules.bannedCopyPhrases : []), ...(Array.isArray(activeSkill.copyRules?.bannedPhrases) ? activeSkill.copyRules.bannedPhrases : [])])]
      .filter((p) => typeof p === 'string' && p.trim().length > 0)
      .map((phrase) => ({
        phrase,
        re: new RegExp(`${/^\w/.test(phrase) ? '\\b' : ''}${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${/\w$/.test(phrase) ? '\\b' : ''}`, 'i'),
      }));

    for (const [index, beat] of doc.beats.entries()) {
      if ((allowedTransitions && !allowedTransitions.has(beat.transitionOut)) || forbiddenTransitions.has(beat.transitionOut)) {
        checks.push({
          id: `skill-transition-${beat.id}`,
          severity: 'warn',
          category: 'harmony',
          beatId: beat.id,
          message: `Beat ${index + 1}: transitionOut "${beat.transitionOut}" is outside ${activeSkill.name} ${allowedTransitions ? `allowedTransitions (${[...allowedTransitions].join(', ')})` : `forbiddenTransitions (${[...forbiddenTransitions].join(', ')})`}.`,
        });
        penalty += 6;
      }

      if (bannedCopyRegexes.length) for (const field of ['headline', 'voiceoverLine', 'calloutPill', 'metricLabel'] as const) {
        const value = beat[field];
        if (!value) continue;
        for (const { phrase, re } of bannedCopyRegexes) {
          if (re.test(value)) {
            checks.push({
              id: `skill-banned-copy-${beat.id}-${field}`,
              severity: 'warn',
              category: 'harmony',
              beatId: beat.id,
              message: `Beat ${index + 1}: ${field} contains banned generic copy phrase "${phrase}" (${activeSkill.name}).`,
            });
            penalty += 5;
            break;
          }
        }
      }

      for (const layer of beat.layers) inspectLayer(layer, beat, index);
    }
    for (const layer of doc.globalLayers ?? []) inspectLayer(layer);

    function inspectLayer(layer: StageLayer, beat?: BeatNode, index = 0): void {
        const scope = beat ? `Beat ${index + 1}` : 'Global layer';
        const scopeId = beat?.id ?? 'global';
        const beatField = beat ? { beatId: beat.id } : {};
        if (forbiddenEntrances.has(layer.entrance)) {
          checks.push({
            id: `skill-entrance-${scopeId}-${layer.id}`,
            severity: 'warn',
            category: 'harmony',
            ...beatField,
            message: `${scope}: "${layer.name || layer.id}" uses forbidden entrance "${layer.entrance}" for ${skillName}.`,
          });
          penalty += 6;
        }

        if (skillQaCheckers!.skillGlassForbidden(skillRules) && (layer.fillMode === 'glass' || layer.glassmorphic?.enabled)) {
          checks.push({
            id: `skill-glass-${scopeId}-${layer.id}`,
            severity: 'warn',
            category: 'harmony',
            ...beatField,
            message: `${scope}: "${layer.name || layer.id}" uses forbidden glassmorphic surface for ${skillName}.`,
          });
          penalty += 6;
        }

        if (typeof skillRules?.maxRadiusPx === 'number') {
          const exempt = skillQaCheckers!.skillPillRadiusExempt(layer, skillRules);
          const radii = [exempt ? undefined : layer.boxStyle?.radiusPx, layer.kind === 'widget' ? layer.widgetCornerRadius : undefined, layer.kind === 'vector' ? layer.vectorCornerRadius : undefined, layer.clipContent || layer.kind === 'vector' && layer.vectorPrimitive === 'roundedRectangle' ? layer.cornerRadiusPx : undefined, layer.kind === 'media' ? layer.mediaCornerRadius : undefined].filter((value): value is number => typeof value === 'number');
          if (radii.some((value) => value > skillRules.maxRadiusPx!)) {
            const actual = Math.max(...radii);
            checks.push({
              id: `skill-radius-${scopeId}-${layer.id}`,
              severity: 'warn',
              category: 'harmony',
              ...beatField,
              message: `${scope}: "${layer.name || layer.id}" corner radius ${actual}px exceeds ${skillName} maxRadiusPx (${skillRules.maxRadiusPx}px).`,
            });
            penalty += 5;
          }
        }

        if (bannedCopyRegexes.length) {
          const copyText = [layer.text, layer.metricLabel, layer.widgetTitle, layer.widgetData?.primaryText, layer.widgetData?.secondaryText, ...(layer.widgetData?.items ?? [])].filter(Boolean).join(' ');
          if (copyText) {
            for (const { phrase, re } of bannedCopyRegexes) {
              if (re.test(copyText)) {
                checks.push({
                  id: `skill-banned-copy-${scopeId}-${layer.id}`,
                  severity: 'warn',
                  category: 'harmony',
                  ...beatField,
                  message: `${scope}: "${layer.name || layer.id}" contains banned generic copy phrase "${phrase}" (${skillName}).`,
                });
                penalty += 5;
                break;
              }
            }
          }
        }
    }
  }
  // v0.14.12 (Workstream 2): a ParametricScript3D layer that fails to compile
  // renders nothing on the Stage, so a doc carrying one must never lint as a
  // clean 100 — this is what keeps `opLog[].qaScoreAfter` honest on export.
  const parametric = collectParametricDiagnostics(doc);
  if (parametric.scriptErrors.length > 0) {
    const sample = parametric.scriptErrors
      .slice(0, 3)
      .map((e) => `${e.layerId}${e.line !== undefined ? ` line ${e.line}` : ''}: ${e.message}`)
      .join('; ');
    checks.push({
      id: 'parametric-script-error',
      severity: 'error',
      category: 'spatial',
      beatId: parametric.scriptErrors[0].beatId,
      message: `${parametric.scriptErrors.length} ParametricScript3D compile error(s) — ${sample}`,
    });
    penalty += 30;
  }
  if (parametric.parametricPreFlight.length > 0) {
    const kinds = [...new Set(parametric.parametricPreFlight.map((issue) => issue.kind))];
    checks.push({
      id: 'parametric-pre-flight',
      severity: 'warn',
      category: 'spatial',
      beatId: parametric.parametricPreFlight[0].beatId,
      message: `${parametric.parametricPreFlight.length} ParametricScript3D pre-flight warning(s) (${kinds.join(', ')}).`,
    });
    penalty += 5;
  }
  return { score: Math.max(0, 100 - penalty), totalDurationSec: Number(doc.beats.reduce((sum, beat) => sum + beat.durationSec, 0).toFixed(2)), checks, scope: 'technical-advisory', visualQuality: 'not-evaluated', fulfillment: 'not-evaluated' };
}

export function normalizeSmartTypography(raw: string): { text: string; changed: boolean } {
  const text = raw.replace(/\s--\s/g, ' — ').replace(/--/g, '—').replace(/(^|[\s([{\/])"([^"]+)"/g, '$1“$2”').replace(/(\w)'(\w)/g, '$1’$2');
  return { text, changed: text !== raw };
}

export interface AIHealResult { doc: MotionDoc; qa: QAReport; autoHealed: string[]; rejectedOps: string[] }

/** Legacy entry point: validate locks and report advisory checks; never rewrite artistic choices. */
export function healAndLintAIDoc(candidate: MotionDoc, base?: MotionDoc): AIHealResult {
  let doc = normalizeMotionDoc(structuredClone(candidate)); const rejectedOps: string[] = [];
  if (base) try { assertDocumentLocks(base, doc); } catch (error) { doc = structuredClone(base); rejectedOps.push(error instanceof Error ? error.message : 'Locked content was preserved.'); }
  return { doc, qa: lintMotionDoc(doc), autoHealed: [], rejectedOps };
}
