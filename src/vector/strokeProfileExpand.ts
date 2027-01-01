import type { VectorStrokeProfile } from '../types/motionDoc';
import { compoundVectorPaths, createVectorGeometry, pointsToCubicSvgPath, type VectorPoint } from './pathEditing';
import { MAX_VECTOR_NODES, MAX_VECTOR_PATH_LENGTH } from './pathValidation';

/**
 * v0.16.0 (Living 2.5D Phase 1): variable-width stroke profiles.
 *
 * Browsers cannot stroke with a varying width, so a profiled stroke is
 * expanded on CPU into a closed filled ribbon (the same geometry feeds the
 * Stage SVG markup and the Canvas2D export painter, so both surfaces draw
 * identical outlines). Deterministic: pure function of (path, width,
 * profile, trim). Absent/uniform profiles never reach this module — the
 * renderers keep the legacy constant-width stroke (and legacy strokeTaper).
 */

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Fritsch–Carlson monotone cubic slopes for pressure stops (sorted by t). */
function monotoneSlopes(ts: number[], ws: number[]): number[] {
  const n = ts.length;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const h = Math.max(1e-9, ts[i + 1] - ts[i]);
    d.push((ws[i + 1] - ws[i]) / h);
  }
  const m: number[] = new Array(n).fill(0);
  m[0] = d[0] ?? 0;
  m[n - 1] = d[n - 2] ?? 0;
  for (let i = 1; i < n - 1; i++) {
    m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  }
  for (let i = 0; i < n - 1; i++) {
    const delta = d[i];
    if (delta === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / delta;
    const b = m[i + 1] / delta;
    const s = a * a + b * b;
    if (s > 9) {
      const tau = 3 / Math.sqrt(s);
      m[i] = tau * a * delta;
      m[i + 1] = tau * b * delta;
    }
  }
  return m;
}

/** Evaluate the monotone-cubic pressure curve at `t` (stops sorted + clamped). */
export function pressureCurveWidthAt(
  stops: ReadonlyArray<{ t: number; widthRatio: number }>,
  t: number,
): number {
  if (stops.length === 0) return 1;
  const sorted = [...stops].sort((a, b) => a.t - b.t);
  const ts: number[] = [];
  const ws: number[] = [];
  for (const stop of sorted) {
    const tt = clamp01(stop.t);
    const ww = Math.min(4, Math.max(0, stop.widthRatio));
    if (ts.length && Math.abs(ts[ts.length - 1] - tt) < 1e-9) { ws[ws.length - 1] = ww; continue; }
    ts.push(tt); ws.push(ww);
  }
  if (ts.length === 1) return ws[0];
  const c = clamp01(t);
  if (c <= ts[0]) return ws[0];
  if (c >= ts[ts.length - 1]) return ws[ws.length - 1];
  let i = 0;
  while (i < ts.length - 2 && c > ts[i + 1]) i++;
  const m = monotoneSlopes(ts, ws);
  const h = Math.max(1e-9, ts[i + 1] - ts[i]);
  const s = (c - ts[i]) / h;
  const s2 = s * s;
  const s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = s3 - s2;
  return h00 * ws[i] + h10 * h * m[i] + h01 * ws[i + 1] + h11 * h * m[i + 1];
}

/**
 * Width multiplier at normalized arc position `t` (`tangentRad` only used by
 * `calligraphic`). Mirrors the spec formulas exactly; `uniform` returns 1.
 */
export function strokeProfileWidthAt(
  profile: VectorStrokeProfile,
  t: number,
  tangentRad = 0,
): number {
  const c = clamp01(t);
  const min = profile.minWidthRatio;
  const max = profile.maxWidthRatio;
  switch (profile.kind) {
    case 'taperBoth':
      return min + (max - min) * Math.pow(Math.sin(Math.PI * c), profile.taperPower);
    case 'taperStart':
      return min + (max - min) * Math.pow(c, profile.taperPower);
    case 'taperEnd':
      return min + (max - min) * Math.pow(1 - c, profile.taperPower);
    case 'calligraphic': {
      const nib = (profile.nibAngleDeg * Math.PI) / 180;
      return min + (max - min) * Math.abs(Math.sin(tangentRad - nib));
    }
    case 'pressureCurve':
      return profile.pressureStops?.length
        ? Math.min(4, Math.max(0, pressureCurveWidthAt(profile.pressureStops, c)))
        : 1;
    case 'uniform':
    default:
      return 1;
  }
}

export interface StrokeRibbon {
  left: VectorPoint[];
  right: VectorPoint[];
  closed: boolean;
}

const RIBBON_CACHE_MAX = 48;
const ribbonCache = new Map<string, string>();

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

/**
 * Expand a path + stroke profile into closed ribbon outline(s) as SVG path
 * data (viewBox units). Trim is baked in arc-length space; with
 * `trimRemapPressure` the width parameter `t` renormalizes over the trimmed
 * sub-arc so draw-ons keep a live tapered tip. Returns '' for degenerate
 * input, zero width, or when the outline cannot fit the pathValidation caps
 * (callers then keep the plain stroke).
 */
// v0.16.04 (W2.1): static profile expansions are memoized by content
// hash — the Stage/export painters expand the same (path, width, profile,
// trim) every frame during playback; the ribbon geometry does not change.
const profileExpansionCache = new Map<string, string>();
const PROFILE_EXPANSION_CACHE_MAX = 32;

export function strokeProfileExpansionCacheSize(): number {
  return profileExpansionCache.size;
}

export function clearStrokeProfileExpansionCache(): void {
  profileExpansionCache.clear();
}

function profileExpansionKey(data: string, strokeWidthPx: number, profile: VectorStrokeProfile, trimStart: number, trimEnd: number): string {
  let hash = 0x811c9dc5;
  const mix = (text: string): void => {
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
  };
  mix(data);
  mix(`|${strokeWidthPx}|${trimStart}|${trimEnd}|${JSON.stringify(profile)}`);
  return (hash >>> 0).toString(16);
}

export function expandStrokeProfilePath(
  data: string,
  strokeWidthPx: number,
  profile: VectorStrokeProfile,
  trimStart = 0,
  trimEnd = 1,
): string {
  if (!(strokeWidthPx > 0) || !data.trim() || profile.kind === 'uniform') return '';
  const key = profileExpansionKey(data, strokeWidthPx, profile, trimStart, trimEnd);
  const hit = profileExpansionCache.get(key);
  if (hit !== undefined) return hit;
  const result = expandStrokeProfilePathUncached(data, strokeWidthPx, profile, trimStart, trimEnd);
  profileExpansionCache.set(key, result);
  if (profileExpansionCache.size > PROFILE_EXPANSION_CACHE_MAX) {
    const oldest = profileExpansionCache.keys().next().value;
    if (oldest) profileExpansionCache.delete(oldest);
  }
  return result;
}

function expandStrokeProfilePathUncached(
  data: string,
  strokeWidthPx: number,
  profile: VectorStrokeProfile,
  trimStart = 0,
  trimEnd = 1,
): string {
  if (!(strokeWidthPx > 0) || !data.trim() || profile.kind === 'uniform') return '';
  const t0 = clamp01(trimStart);
  const t1 = clamp01(trimEnd);
  if (t1 - t0 < 1e-9) return '';
  const cacheKey = fnv1a(
    [data, strokeWidthPx, profile.kind, profile.minWidthRatio, profile.maxWidthRatio,
      profile.taperPower, profile.nibAngleDeg, profile.samplesPerSegment,
      profile.miterLimitRatio, profile.trimRemapPressure ? 1 : 0,
      JSON.stringify(profile.pressureStops ?? []), t0, t1].join('|'),
  );
  const hit = ribbonCache.get(cacheKey);
  if (hit !== undefined) return hit;

  let result = '';
  try {
    const geom = createVectorGeometry(data);
    const children = geom.children as paper.Path[];
    const build = (sampleScale: number): string => {
      const parts: string[] = [];
      for (const child of children) {
        const len = Number.isFinite(child.length) ? Math.max(0, child.length) : 0;
        if (len <= 1e-9 || !child.segments || child.segments.length === 0) continue;
        const d0 = t0 * len;
        const d1 = t1 * len;
        if (d1 - d0 < 1e-6) continue;
        const closedLoop = Boolean(child.closed) && t0 <= 0 && t1 >= 1;
        const segCount = Math.max(1, child.segments.length);
        const wanted = Math.round(segCount * profile.samplesPerSegment * sampleScale);
        const n = closedLoop
          ? Math.max(8, Math.min(256, wanted))
          : Math.max(4, Math.min(256, Math.max(2, wanted)));
        const centres: VectorPoint[] = [];
        const tangents: Array<{ x: number; y: number }> = [];
        const widths: number[] = [];
        for (let i = 0; i < n; i++) {
          const frac = closedLoop ? i / n : n === 1 ? 0 : i / (n - 1);
          const dist = closedLoop ? frac * len : d0 + frac * (d1 - d0);
          const pt = child.getPointAt(Math.min(len, Math.max(0, dist)));
          const tangent = child.getTangentAt(Math.min(len, Math.max(0, dist)));
          if (!pt) continue;
          const tx = tangent?.x ?? 1;
          const ty = tangent?.y ?? 0;
          const tl = Math.hypot(tx, ty) || 1;
          const txu = tx / tl;
          const tyu = ty / tl;
          const uAbs = len > 0 ? dist / len : 0;
          const tt = profile.trimRemapPressure ? frac : uAbs;
          const w = Math.max(0.01, strokeWidthPx * strokeProfileWidthAt(profile, tt, Math.atan2(tyu, txu)));
          centres.push({ x: pt.x, y: pt.y });
          tangents.push({ x: txu, y: tyu });
          widths.push(w);
        }
        if (centres.length < 2 && !closedLoop) continue;
        if (centres.length < 3 && closedLoop) continue;
        const m = centres.length;
        const normals = tangents.map((tg) => ({ x: -tg.y, y: tg.x }));
        const left: VectorPoint[] = [];
        const right: VectorPoint[] = [];
        const miterCap = (w: number): number => profile.miterLimitRatio * 0.5 * w;
        for (let i = 0; i < m; i++) {
          const p = centres[i];
          const nrm = normals[i];
          const w = widths[i];
          let lo = { x: p.x + nrm.x * (w / 2), y: p.y + nrm.y * (w / 2) };
          let ro = { x: p.x - nrm.x * (w / 2), y: p.y - nrm.y * (w / 2) };
          // Corner miter clamp: at sharp turns replace the offset with a
          // bisector miter whose length is clamped to miterLimitRatio*w/2,
          // so acute corners bevel instead of spiking.
          const prevIdx = closedLoop ? (i - 1 + m) % m : i - 1;
          if (prevIdx >= 0 && prevIdx !== i) {
            const tp = tangents[prevIdx];
            const tc = tangents[i];
            const dot = tp.x * tc.x + tp.y * tc.y;
            if (dot < 0.7) {
              const np = normals[prevIdx];
              let bx = np.x + nrm.x;
              let by = np.y + nrm.y;
              const bl = Math.hypot(bx, by);
              if (bl > 1e-9) {
                bx /= bl; by /= bl;
                const cosHalf = Math.sqrt(Math.max(0.02, (1 + Math.min(1, dot)) / 2));
                const off = Math.min((w / 2) / cosHalf, miterCap(w));
                lo = { x: p.x + bx * off, y: p.y + by * off };
                ro = { x: p.x - bx * off, y: p.y - by * off };
              }
            }
          }
          left.push(lo);
          right.push(ro);
        }
        const outline: VectorPoint[] = [...left];
        if (!closedLoop) {
          // Round caps: semicircle fans around the end centreline points so
          // tapered tips close like a brush lift, not a flat cut. Both fans
          // sweep −π (through the outward tangent) in traversal order: the
          // end cap enters at the +normal angle, the start cap at −normal.
          const capFan = (ci: number, entryOffset: number): VectorPoint[] => {
            const p = centres[ci];
            const nrm = normals[ci];
            const r = widths[ci] / 2;
            const base = Math.atan2(nrm.y, nrm.x) + entryOffset;
            const pts: VectorPoint[] = [];
            const steps = 5;
            for (let sIdx = 1; sIdx < steps; sIdx++) {
              const a = base - (Math.PI * sIdx) / steps;
              pts.push({ x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r });
            }
            return pts;
          };
          outline.push(...capFan(m - 1, 0));
          outline.push(...right.reverse());
          outline.push(...capFan(0, -Math.PI));
        } else {
          outline.push(...right.reverse());
        }
        if (outline.length >= 3) parts.push(pointsToCubicSvgPath(outline, true));
      }
      return compoundVectorPaths(parts);
    };
    let scale = 1;
    result = build(scale);
    while (scale > 0.2) {
      if (!result) break;
      const segments = (result.match(/[Cc]/g) ?? []).length;
      if (result.length <= MAX_VECTOR_PATH_LENGTH && segments <= MAX_VECTOR_NODES) break;
      scale /= 2;
      result = build(scale);
    }
    if (result && (result.length > MAX_VECTOR_PATH_LENGTH || (result.match(/[Cc]/g) ?? []).length > MAX_VECTOR_NODES)) {
      result = '';
    }
  } catch {
    result = '';
  }
  ribbonCache.set(cacheKey, result);
  if (ribbonCache.size > RIBBON_CACHE_MAX) {
    const oldest = ribbonCache.keys().next().value;
    if (oldest) ribbonCache.delete(oldest);
  }
  return result;
}
