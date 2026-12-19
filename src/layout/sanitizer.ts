/**
 * Phase 1 (v0.13) — Lossless Sanitizer (proposal 4.2).
 *
 * Invariants:
 *   - ZERO silent layer deletions — ever.
 *   - Circular intent is preserved: `radiusPx ≥ 500` / `vectorCornerRadius ≥ 50`
 *     on a square box becomes a native circle/ellipse, NEVER a rounded box.
 *   - Clamp, never delete (heightScale 0.1..3, vectorCornerRadius ≤50).
 *   - Unknown `componentRef` surfaces as an explicit error listing valid IDs
 *     (strict) or a notice (advisory) — the layer is kept.
 *   - Plan-UI copy ("APPROVE TO BUILD", "END OF PLAN", …) is scrubbed out of
 *     film copy — the layer/line is kept, the workflow chrome is removed.
 *   - Duplicate layer ids inside a beat are renamed (-dup2…) — both survive.
 *   - Advisory group-aware geometry audit + ≤4% micro-nudge on RAW beats only.
 */
import type { BeatNode, MotionDoc, StageLayer } from '../types/motionDoc';
import { motionChannelSchema } from '../types/motionDoc';
import type { TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { auditBeatGeometry, type GeometryFinding } from './geometryAudit';
import { findPlanUiCopyLeaks, PLAN_UI_LEAK_PHRASES, scrubPlanUiCopy } from './planUiLeak';

export { findPlanUiCopyLeaks, PLAN_UI_LEAK_PHRASES, scrubPlanUiCopy };

export type SanitizeNoticeKind = 'clamp' | 'circle' | 'componentRef' | 'copyLeak' | 'nudge' | 'info';

export interface SanitizeNotice {
  kind: SanitizeNoticeKind;
  beatId?: string;
  layerId?: string;
  message: string;
}

export interface SanitizeOptions {
  /** Strict mode throws on copy leaks & unknown componentRefs (tool path). */
  strict?: boolean;
  /** Active skill for componentRef resolution (fuzzy/alias matching). */
  skill?: TasteSkillSpec;
  /** ≤4% micro-nudge for minor sibling text overlap on RAW beats. Default on. */
  nudgeMinorOverlaps?: boolean;
}

export interface SanitizeResult {
  doc: MotionDoc;
  notices: SanitizeNotice[];
  findings: GeometryFinding[];
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Layer box aspect test: does this layer read as a circle candidate? */
function isSquareishBox(layer: Record<string, unknown>, stageAspectWH: number): boolean {
  void stageAspectWH;
  const heightScale = typeof layer.heightScale === 'number' && Number.isFinite(layer.heightScale) ? layer.heightScale : 1;
  // For square-authored art, rendered aspect ≈ heightScale (1 = square).
  return heightScale >= 0.6 && heightScale <= 1.67;
}

/**
 * Layer-level lossless normalization. Never deletes; only clamps / converts
 * with notices. Called from `losslessSanitizeDoc` and directly by tools.
 */
export function losslessSanitizeLayer(
  raw: StageLayer,
  ctx: { stageAspectWH: number; durationSec?: number },
  notices: SanitizeNotice[],
): StageLayer {
  const layer: StageLayer = { ...raw };
  const id = layer.id;
  const stageAspectWH = ctx.stageAspectWH;

  // --- Circular shape preservation (proposal 4.2) ------------------------
  const style = layer.boxStyle;
  const styleRadius = style && typeof style.radiusPx === 'number' ? style.radiusPx : undefined;
  const wantsCircle =
    (styleRadius !== undefined && styleRadius >= 500) ||
    (typeof layer.vectorCornerRadius === 'number' && layer.vectorCornerRadius >= 50);
  if (wantsCircle) {
    const square = isSquareishBox(layer as unknown as Record<string, unknown>, stageAspectWH);
    if (layer.kind === 'shape') {
      if (!layer.shapeKind) {
        // Box-shaped intent with circular radius → native circle/ellipse
        // vector (NEVER a rounded box).
        const style2 = layer.boxStyle;
        (layer as Record<string, unknown>).kind = 'vector';
        (layer as Record<string, unknown>).vectorPrimitive = square ? 'circle' : 'ellipse';
        delete (layer as Record<string, unknown>).shapeKind;
        if (!layer.vectorViewBox) (layer as Record<string, unknown>).vectorViewBox = '0 0 100 100';
        if (style2?.fill && !layer.vectorFill) {
          (layer as Record<string, unknown>).vectorFill = { kind: 'solid', color: style2.fill };
        }
        if (style2?.borderColor && !layer.vectorStroke) {
          (layer as Record<string, unknown>).vectorStroke = { kind: 'solid', color: style2.borderColor };
        }
        if (typeof style2?.borderWidthPx === 'number' && layer.vectorStrokeWidth === undefined) {
          (layer as Record<string, unknown>).vectorStrokeWidth = style2.borderWidthPx;
        }
        layer.vectorCornerRadius = 0;
        notices.push({
          kind: 'circle',
          layerId: id,
          message: `"${id}": radiusPx ≥ 500 preserved as vectorPrimitive "${square ? 'circle' : 'ellipse'}" (never a rounded box).`,
        });
      }
    } else if (layer.kind === 'vector') {
      if (square && layer.vectorPrimitive !== 'path' && layer.vectorPrimitive !== 'line') {
        (layer as Record<string, unknown>).vectorPrimitive = 'circle';
        layer.vectorCornerRadius = 0;
        if (!layer.vectorViewBox) (layer as Record<string, unknown>).vectorViewBox = '0 0 100 100';
        notices.push({
          kind: 'circle',
          layerId: id,
          message: `"${id}": corner radius ≥ 50 on a square box normalized to vectorPrimitive "circle".`,
        });
      } else if (typeof layer.vectorCornerRadius === 'number' && layer.vectorCornerRadius > 50) {
        layer.vectorCornerRadius = 50;
        notices.push({ kind: 'clamp', layerId: id, message: `"${id}": vectorCornerRadius clamped to 50 (schema max).` });
      }
    }
    if (styleRadius !== undefined && styleRadius >= 500 && style) {
      style.radiusPx = 12; // intent moved into circle/ellipse geometry
    }
  }

  // --- Clamp, never delete ---------------------------------------------
  if (typeof layer.vectorCornerRadius === 'number' && layer.vectorCornerRadius > 50) {
    layer.vectorCornerRadius = 50;
    notices.push({ kind: 'clamp', layerId: id, message: `"${id}": vectorCornerRadius clamped from >50 to 50.` });
  }
  if (typeof layer.heightScale === 'number' && Number.isFinite(layer.heightScale) && (layer.heightScale < 0.1 || layer.heightScale > 3)) {
    const next = round3(clampNumber(layer.heightScale, 0.1, 3));
    layer.heightScale = next;
    notices.push({ kind: 'clamp', layerId: id, message: `"${id}": heightScale clamped to ${next} (allowed 0.1..3).` });
  }
  if (typeof layer.inSec === 'number' && typeof ctx.durationSec === 'number' && ctx.durationSec > 0 && layer.inSec >= ctx.durationSec) {
    const next = round3(Math.max(0, ctx.durationSec - 0.1));
    layer.inSec = next;
    notices.push({ kind: 'clamp', layerId: id, message: `"${id}": inSec clamped to ${next} (< beat duration).` });
  }

  return layer;
}

/** Strict componentRef resolution with fuzzy/alias matching (proposal 4.2). */
export function resolveComponentRefStrict(
  ref: string,
  skill?: TasteSkillSpec,
): { ok: true; id: string } | { ok: false; error: string } {
  const components = skill?.components ?? [];
  if (!components.length) {
    return { ok: false, error: `componentRef "${ref}" cannot resolve: the active Skill has no components. Valid IDs: (none).` };
  }
  const exact = components.find((component) => component.id === ref);
  if (exact) return { ok: true, id: exact.id };
  const lower = ref.toLowerCase();
  const fuzzy = components.find(
    (component) => component.id.toLowerCase() === lower || component.id.toLowerCase().includes(lower) || lower.includes(component.id.toLowerCase()),
  );
  if (fuzzy) return { ok: true, id: fuzzy.id };
  const valid = components.map((component) => component.id).join(', ');
  const close = components.filter((component) => {
    const a = component.id.toLowerCase();
    let shared = 0;
    for (const ch of lower) if (a.includes(ch)) shared += 1;
    return shared >= Math.max(3, lower.length - 2);
  });
  return {
    ok: false,
    error: close.length
      ? `Unknown componentRef "${ref}" — did you mean "${close[0].id}"? Valid IDs: ${valid}.`
      : `Unknown componentRef "${ref}". Valid IDs: ${valid}.`,
  };
}

/** ≤4% micro-nudge: shift the second box out of a minor sibling overlap. */
export function nudgeMinorTextOverlap(
  beat: BeatNode,
  [firstId, secondId]: [string, string],
  overlapPct: number,
): { layers: StageLayer[]; moved: boolean } {
  const layers = beat.layers.map((layer) => ({ ...layer }));
  const first = layers.find((layer) => layer.id === firstId);
  const second = layers.find((layer) => layer.id === secondId);
  if (!first || !second) return { layers: beat.layers, moved: false };
  const dx = Math.abs((first.x ?? 50) - (second.x ?? 50));
  const dy = Math.abs((first.y ?? 50) - (second.y ?? 50));
  const shift = Math.max(0.6, Math.min(3, overlapPct / 2 + 0.6));
  if (dy <= dx) {
    second.y = round3(clampNumber((second.y ?? 50) + (second.y >= first.y ? shift : -shift), 4, 96));
  } else {
    second.x = round3(clampNumber((second.x ?? 50) + (second.x >= first.x ? shift : -shift), 4, 96));
  }
  return { layers, moved: true };
}

/**
 * Document-level lossless normalization: clamp/circle every layer, scrub
 * Plan-UI copy, surface unknown componentRefs, dedupe ids, run the advisory
 * geometry audit and micro-nudge ≤4% overlaps on RAW beats. NEVER deletes.
 */
export function losslessSanitizeDoc(candidate: MotionDoc, options: SanitizeOptions = {}): SanitizeResult {
  const notices: SanitizeNotice[] = [];
  const findings: GeometryFinding[] = [];
  const stageAspectWH =
    (candidate.format?.aspectRatio ?? '16:9') === '9:16' || candidate.format?.aspectRatio === '4:5'
      ? 9 / 16
      : candidate.format?.aspectRatio === '1:1'
        ? 1
        : 16 / 9;

  const beats = candidate.beats.map((rawBeat) => {
    let beat = rawBeat;
    // Copy leak filter (strict → throw with the offending phrase; advisory →
    // scrub the phrase out of the copy — workflow chrome never ships as film
    // copy, and the line itself is never deleted).
    for (const field of ['voiceoverLine', 'headline'] as const) {
      const scrubbed = scrubPlanUiCopy(beat[field]);
      if (scrubbed.removed.length) {
        if (options.strict) {
          throw new Error(
            `Plan-UI copy leak "${scrubbed.removed[0]}" blocked on beat ${beat.id}: workflow chrome must never ship as film copy.`,
          );
        }
        beat = { ...beat, [field]: scrubbed.text };
        for (const phrase of scrubbed.removed) {
          notices.push({
            kind: 'copyLeak',
            beatId: beat.id,
            message: `Plan-UI copy leak "${phrase}" blocked on beat ${beat.id}: phrase removed from film copy (line kept).`,
          });
        }
      }
    }

    // Unknown componentRefs (strict → throw listing valid IDs; advisory →
    // fuzzy-resolve to the canonical id when possible, otherwise surface a
    // notice with the valid ID list — never drop the layer).
    if (options.skill) {
      for (const layer of beat.layers) {
        if (!layer.componentRef) continue;
        const resolved = resolveComponentRefStrict(layer.componentRef, options.skill);
        if (!resolved.ok) {
          if (options.strict) throw new Error(resolved.error);
          notices.push({ kind: 'componentRef', beatId: beat.id, layerId: layer.id, message: resolved.error });
        } else if (resolved.id !== layer.componentRef) {
          notices.push({
            kind: 'componentRef',
            beatId: beat.id,
            layerId: layer.id,
            message: `componentRef "${layer.componentRef}" fuzzy-resolved to "${resolved.id}" on beat ${beat.id}.`,
          });
          layer.componentRef = resolved.id;
        }
      }
    }

    // Clamp/circle every layer — never drop any; scrub Plan-UI phrases out of
    // on-screen text (the LAYER is kept — only the workflow chrome is removed).
    let layers = beat.layers.map((layer) => {
      const next = losslessSanitizeLayer(layer, { stageAspectWH, durationSec: beat.durationSec }, notices);
      if (next.kind !== 'text') return next;
      const scrubbed = scrubPlanUiCopy(next.text);
      if (!scrubbed.removed.length) return next;
      if (options.strict) {
        throw new Error(
          `Plan-UI copy leak "${scrubbed.removed[0]}" blocked on beat ${beat.id} (${next.id}): workflow chrome must never ship as film copy.`,
        );
      }
      for (const phrase of scrubbed.removed) {
        notices.push({
          kind: 'copyLeak',
          beatId: beat.id,
          layerId: next.id,
          message: `Plan-UI copy leak "${phrase}" blocked on beat ${beat.id} (${next.id}): phrase removed from film copy (layer kept).`,
        });
      }
      return { ...next, text: scrubbed.text };
    });

    // Duplicate layer IDs inside a beat: rename later copies (-dup2, -dup3…)
    // so BOTH layers survive — never delete to dedupe (Gate 3/5: 0 duplicate
    // layer ids after sanitize).
    const seenIds = new Set<string>();
    layers = layers.map((layer) => {
      if (!seenIds.has(layer.id)) {
        seenIds.add(layer.id);
        return layer;
      }
      let n = 2;
      let nextId = `${layer.id}-dup${n}`;
      while (seenIds.has(nextId)) {
        n += 1;
        nextId = `${layer.id}-dup${n}`;
      }
      seenIds.add(nextId);
      notices.push({
        kind: 'info',
        beatId: beat.id,
        layerId: nextId,
        message: `Duplicate layer id "${layer.id}" renamed to "${nextId}" — both layers kept (never delete to dedupe).`,
      });
      return { ...layer, id: nextId };
    });

    // Advisory geometry audit (group-aware; never rejects).
    const audited: BeatNode = { ...beat, layers };
    const beatFindings = auditBeatGeometry(audited, candidate, {
      aspectRatio: candidate.format?.aspectRatio ?? '16:9',
      sceneTreeBacked: Boolean(beat.sceneTree),
    });
    findings.push(...beatFindings);

    // Micro-nudge for minor sibling text overlap on RAW beats only.
    if (options.nudgeMinorOverlaps !== false && !beat.sceneTree) {
      const overlapFinding = beatFindings.find(
        (finding) => finding.kind === 'textOverlap' && finding.overlapPct !== undefined && finding.overlapPct <= 4,
      );
      if (overlapFinding && overlapFinding.layerIds.length >= 2) {
        const nudged = nudgeMinorTextOverlap(audited, [overlapFinding.layerIds[0], overlapFinding.layerIds[1]], overlapFinding.overlapPct ?? 0);
        if (nudged.moved) {
          layers = nudged.layers;
          notices.push({
            kind: 'nudge',
            beatId: beat.id,
            layerId: overlapFinding.layerIds[1],
            message: `"${overlapFinding.layerIds[1]}" micro-nudged ${overlapFinding.overlapPct?.toFixed(1)}% sibling overlap instead of rejecting the beat.`,
          });
        }
      }
    }

    return { ...beat, layers };
  });

  return { doc: { ...candidate, beats }, notices, findings };
}

/** Beat `layout` values the schema accepts (beatLayoutSchema). */
const BEAT_LAYOUTS = new Set(['autoReflow', 'solo', 'stack', 'split', 'warning', 'cta']);

/**
 * PRE-PARSE lossless repair on raw model-authored beat JSON (v0.13 P0 cutover,
 * proposal 0.5.1). Runs BEFORE Zod validation so a single clampable field can
 * never reject the whole beat:
 *   - `fontSizeMu < 1.4` (or > 18)  → clamp (Optical Fitter solves exact size)
 *   - `heightScale` outside 0.1..3  → clamp
 *   - `vectorCornerRadius > 50`     → clamp to 50 (layer kept)
 *   - unknown `layout` string       → mapped to "autoReflow" (plateRef wins if set)
 *   - `inSec >= duration` / `outSec <= inSec` / `outSec > duration` → clamped inside [0, duration]
 *   - invalid `motionKeyframes[].channel` → ONLY that keyframe is dropped (with a
 *     notice) — never the layer, never the beat.
 * Never deletes a layer. Post-parse, `losslessSanitizeDoc` still runs (copy-leak
 * scrub, circle intent, dedupe, geometry audit).
 */
export function preSanitizeRawBeat(
  rawBeat: Record<string, unknown>,
  notices: SanitizeNotice[],
): Record<string, unknown> {
  const beat = { ...rawBeat };
  const beatId = typeof beat.id === 'string' ? beat.id : undefined;
  const duration = typeof beat.durationSec === 'number' && Number.isFinite(beat.durationSec) && beat.durationSec > 0
    ? beat.durationSec
    : undefined;

  if (typeof beat.layout === 'string' && !BEAT_LAYOUTS.has(beat.layout)) {
    const unknownLayout = beat.layout;
    if (beat.plateRef === undefined) beat.layout = 'autoReflow';
    else delete beat.layout;
    notices.push({
      kind: 'clamp',
      beatId,
      message: `Unknown layout "${unknownLayout}" mapped to ${beat.plateRef !== undefined ? 'the Skill plateRef' : '"autoReflow"'} (beat kept).`,
    });
  }

  if (Array.isArray(beat.layers)) {
    beat.layers = beat.layers.map((rawLayer) => {
      const layer = rawLayer && typeof rawLayer === 'object' && !Array.isArray(rawLayer) ? { ...(rawLayer as Record<string, unknown>) } : rawLayer;
      if (!layer || typeof layer !== 'object') return rawLayer;
      const layerId = typeof layer.id === 'string' ? layer.id : undefined;

      if (typeof layer.fontSizeMu === 'number' && Number.isFinite(layer.fontSizeMu) && (layer.fontSizeMu < 1.4 || layer.fontSizeMu > 18)) {
        const next = round3(clampNumber(layer.fontSizeMu, 1.4, 18));
        layer.fontSizeMu = next;
        notices.push({ kind: 'clamp', beatId, layerId, message: `"${layerId ?? '?'}": fontSizeMu clamped to ${next} (allowed 1.4–18; the Optical Fitter solves exact sizing).` });
      }
      if (typeof layer.heightScale === 'number' && Number.isFinite(layer.heightScale) && (layer.heightScale < 0.1 || layer.heightScale > 3)) {
        const next = round3(clampNumber(layer.heightScale, 0.1, 3));
        layer.heightScale = next;
        notices.push({ kind: 'clamp', beatId, layerId, message: `"${layerId ?? '?'}": heightScale clamped to ${next} (allowed 0.1–3).` });
      }
      if (typeof layer.vectorCornerRadius === 'number' && Number.isFinite(layer.vectorCornerRadius) && layer.vectorCornerRadius > 50) {
        layer.vectorCornerRadius = 50;
        notices.push({ kind: 'clamp', beatId, layerId, message: `"${layerId ?? '?'}": vectorCornerRadius clamped to 50 (schema max; layer kept).` });
      }

      // Lifetime clamps: keep every layer inside [0, durationSec], never drop it.
      if (duration !== undefined) {
        if (typeof layer.inSec === 'number' && Number.isFinite(layer.inSec) && (layer.inSec < 0 || layer.inSec >= duration)) {
          const next = round3(clampNumber(layer.inSec, 0, Math.max(0, duration - 0.1)));
          layer.inSec = next;
          notices.push({ kind: 'clamp', beatId, layerId, message: `"${layerId ?? '?'}": inSec clamped to ${next} (inside [0, ${duration}s]).` });
        }
        const inSec = typeof layer.inSec === 'number' && Number.isFinite(layer.inSec) ? layer.inSec : 0;
        if (typeof layer.outSec === 'number' && Number.isFinite(layer.outSec) && (layer.outSec > duration || layer.outSec <= inSec)) {
          const next = round3(Math.min(duration, Math.max(inSec + 0.05, layer.outSec > duration ? duration : inSec + 0.05)));
          layer.outSec = next;
          notices.push({ kind: 'clamp', beatId, layerId, message: `"${layerId ?? '?'}": outSec clamped to ${next} (after inSec, inside the beat).` });
        }
      }

      // Drop ONLY invalid keyframes — never the layer (b3-order-slip fix).
      if (Array.isArray(layer.motionKeyframes)) {
        const validChannels = new Set<string>(motionChannelSchema.options);
        const kept: unknown[] = [];
        const dropped: string[] = [];
        for (const key of layer.motionKeyframes) {
          const kf = key && typeof key === 'object' && !Array.isArray(key) ? key as Record<string, unknown> : undefined;
          if (!kf || typeof kf.channel !== 'string' || !validChannels.has(kf.channel)) {
            dropped.push(kf && typeof kf.channel === 'string' ? kf.channel : String(kf?.channel ?? '?'));
            continue;
          }
          if (typeof kf.timeSec === 'number' && Number.isFinite(kf.timeSec) && (kf.timeSec < 0 || kf.timeSec > 30)) {
            kf.timeSec = round3(clampNumber(kf.timeSec, 0, 30));
          }
          kept.push(kf);
        }
        if (dropped.length) {
          layer.motionKeyframes = kept;
          notices.push({
            kind: 'clamp',
            beatId,
            layerId,
            message: `"${layerId ?? '?'}": dropped ${dropped.length} keyframe(s) with invalid channel (${dropped.join(', ')}) — the layer and beat were kept.`,
          });
        }
      }

      return layer;
    });
  }

  return beat;
}
