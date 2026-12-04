import type { Mesh } from 'three';
import { buildAsset } from '../engine3d/buildAsset';
import { resolveAccessibleStagePalette } from '../stage/stageContrast';
import { auditBeatSafeZone, measureLayerSafeBox } from './safeZoneEngine';
import { normalizeMotionDoc, resolvePixelDimensions, validateComponentInstances, autoLayoutShrinkReport, type AspectRatio, type BeatNode, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { sanitizeNarrationLine } from './narrationIntegrity';
import { findThinHighlights } from './highlightFit';
import { assertDocumentLocks } from '../ai/changeReceipt';

export function estimateLayerBoxPct(layer: StageLayer, aspectRatio: AspectRatio): { left: number; right: number; top: number; bottom: number; widthPct: number; heightPct: number } {
  const { left, right, top, bottom, widthPct, heightPct } = measureLayerSafeBox(layer, aspectRatio);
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
  // World engine (Phase A): asset lints (not found, clamped params, reduced detail, over budget) come from the same
  // buildAsset that Stage and Export use, so the report matches what renders. Info notes stay out of the report.
  for (const beat of doc.beats) {
    for (const layer of beat.layers) {
      if (layer.assembly3d !== 'Asset3D') continue;
      const built = buildAsset({ asset: layer.asset, params: layer.params, material3d: layer.material3d });
      built.object.traverse((o) => { const mesh = o as Mesh; if (mesh.isMesh) mesh.geometry.dispose(); });
      for (const lint of built.lints) {
        if (lint.level !== 'warn') continue;
        checks.push({ id: `asset-${layer.id}`, severity: 'warn', category: 'spatial', message: `Asset "${layer.asset ?? ''}": ${lint.msg}`, beatId: beat.id });
        penalty += 5;
      }
    }
  }
  const palette = resolveAccessibleStagePalette(doc);
  if (palette.primaryContrast < 4.5 || palette.accentContrast < 4.5) { checks.push({ id: 'stage-wcag', severity: 'warn', category: 'contrast', message: `Theme WCAG contrast warning (${palette.primaryContrast}:1 primary, ${palette.accentContrast}:1 accent). Inspect actual artwork and custom paints separately.` }); penalty += 10; }
  else checks.push({ id: 'stage-wcag', severity: 'pass', category: 'contrast', message: `Theme WCAG AA contrast (${palette.primaryContrast}:1 primary, ${palette.accentContrast}:1 accent). This is not visual certification of every painted element.` });
  if (doc.format.posterizeFps > 0 && doc.format.fps % doc.format.posterizeFps !== 0) { checks.push({ id: 'posterize-fps', severity: 'warn', category: 'format', message: 'Posterized frame holds do not divide the selected frame rate evenly.' }); penalty += 8; }
  if (doc.beats.length >= 4) {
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
    const audit = auditBeatSafeZone({ ...beat, layers: beat.layers.filter((layer) => layer.opacity > 0.005 && layer.layerRole !== 'background') }, doc.format.aspectRatio, index);
    for (const issue of audit.violations) { checks.push({ id: `safe-${issue.layerId}`, severity: 'warn', category: 'spatial', beatId: beat.id, message: `Beat ${index + 1}: "${issue.layerName}" exceeds the safe zone (${issue.reasons.join(', ')}).` }); penalty += 4; }
    const layers = beat.layers.filter((layer) => layer.opacity > 0.005 && layer.kind !== 'shape' && layer.layerRole !== 'background');
    for (let a = 0; a < layers.length; a++) for (let b = a + 1; b < layers.length; b++) {
      const first = layers[a]; const second = layers[b];
      if (first.groupId && first.groupId === second.groupId) continue;
      if (!['text', 'metric'].includes(first.kind) && !['text', 'metric'].includes(second.kind)) continue;
      const x = estimateLayerBoxPct(first, doc.format.aspectRatio); const y = estimateLayerBoxPct(second, doc.format.aspectRatio);
      if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1) {
        checks.push({ id: `overlap-${beat.id}-${first.id}-${second.id}`, severity: 'warn', category: 'spatial', beatId: beat.id, message: `Beat ${index + 1}: reading-area overlap between "${first.name}" and "${second.name}". Inspect the composition; no objects were rearranged.` }); penalty += 6;
      }
    }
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
