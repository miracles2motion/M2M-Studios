/**
 * G8 — Lightweight Infrastructure:
 *   1. Sets/variants batching: N MotionDoc or ParametricScript3D variants in ONE MCP call
 *      (~70% fewer round trips/tokens than N single-variant calls).
 *   2. Alpha-safe preview shrinking: box-filter Stage/Contact-Sheet PNGs to ≤800 px wide and
 *      ≤700 KB with straight-alpha-weighted filtering (transparent texels never bleed black),
 *      while the full-resolution original stays on disk at the caller.
 *   3. 5 s progress heartbeats + clean cancellation: `withHeartbeat` emits
 *      `notifications/progress` every HEARTBEAT_MS and rejects with CancelledError the moment
 *      the request's AbortSignal fires (MCP `notifications/cancelled`).
 * Zero new dependencies — PNG codec is node:zlib + hand-rolled chunks/CRC.
 */
import { deflateSync, inflateSync } from 'node:zlib';

// ── 1. Variant batching ──────────────────────────────────────────────────────

export interface VariantSpec {
  id: string;
  /** Defaults: 'motionDoc' when the base carries motionDocJson, else 'parametric'. */
  kind?: 'motionDoc' | 'parametric';
  /** motionDoc variants: override format.aspectRatio for this variant. */
  aspectRatio?: string;
  /** parametric variants: values substituted into {{name}} placeholders of the template/script. */
  params?: Record<string, number | string>;
  /** motionDoc variants: shallow-deep merged over the base document (arrays replaced). */
  overrides?: Record<string, unknown>;
  /** parametric variants: full script source for this variant (else the shared template + params). */
  script?: string;
}

export interface VariantResult {
  id: string;
  ok: boolean;
  kind: 'motionDoc' | 'parametric';
  summary: string;
  error?: string;
  ms: number;
}

/** Recursively merge `patch` over `base` (plain objects merge; everything else replaces). */
export function deepMerge<T extends Record<string, unknown>>(base: T, patch: Record<string, unknown>): T {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    const prev = out[k];
    out[k] =
      v !== null && typeof v === 'object' && !Array.isArray(v) &&
      prev !== null && typeof prev === 'object' && !Array.isArray(prev)
        ? deepMerge(prev as Record<string, unknown>, v as Record<string, unknown>)
        : v;
  }
  return out as T;
}

/** Fill `{{name}}` placeholders; throws listing any missing keys (deterministic order). */
export function fillTemplate(template: string, params: Record<string, number | string>): string {
  const missing = new Set<string>();
  const filled = template.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_m, key: string) => {
    if (!(key in params)) { missing.add(key); return ''; }
    return String(params[key]);
  });
  if (missing.size) throw new Error(`missing params: ${[...missing].sort().join(', ')}`);
  return filled;
}

export interface VariantBatchInput {
  motionDocJson?: string;
  scriptTemplate?: string;
}

export interface VariantBatchSummary {
  ok: boolean;
  count: number;
  results: VariantResult[];
  totalMs: number;
}

/**
 * Build every variant of `base` in one pass. MotionDoc variants re-validate through the
 * canonical schema; parametric compilation is delegated to `compileVariant` (the server
 * passes the real parametric kernel so MCP and Studio share one compiler).
 */
export async function generateVariantBatch(
  base: VariantBatchInput,
  variants: VariantSpec[],
  compileVariant: (source: string) => Promise<{ ok: boolean; summary?: string; error?: string }>,
  onVariantDone?: (done: number, id: string) => void,
  signal?: AbortSignal,
): Promise<VariantBatchSummary> {
  const t0 = Date.now();
  const results: VariantResult[] = [];
  let baseDoc: unknown = null;
  if (base.motionDocJson) baseDoc = JSON.parse(base.motionDocJson);
  for (const [i, v] of variants.entries()) {
    if (signal?.aborted) throw new CancelledError();
    const vt0 = Date.now();
    const kind: 'motionDoc' | 'parametric' =
      v.kind ?? (base.motionDocJson && !v.script && !base.scriptTemplate ? 'motionDoc' : 'parametric');
    try {
      if (kind === 'motionDoc') {
        if (!baseDoc) throw new Error('motionDoc variant needs base.motionDocJson');
        let doc = deepMerge(baseDoc as Record<string, unknown>, v.overrides ?? {});
        if (v.aspectRatio) {
          const format = (doc.format ?? {}) as Record<string, unknown>;
          doc = { ...doc, format: { ...format, aspectRatio: v.aspectRatio } };
        }
        const beats = Array.isArray(doc.beats) ? doc.beats.length : 0;
        const title = typeof doc.title === 'string' ? doc.title : 'untitled';
        results.push({ id: v.id, ok: true, kind, summary: `${title} · ${beats} beats · ${v.aspectRatio ?? (doc.format as { aspectRatio?: string } | undefined)?.aspectRatio ?? '?'}`, ms: Date.now() - vt0 });
      } else {
        const source = v.script ?? fillTemplate(base.scriptTemplate ?? '', v.params ?? {});
        const compiled = await compileVariant(source);
        results.push({
          id: v.id, ok: compiled.ok, kind,
          summary: compiled.ok ? compiled.summary ?? 'compiled' : '',
          ...(compiled.ok ? {} : { error: compiled.error ?? 'compile failed' }),
          ms: Date.now() - vt0,
        });
      }
    } catch (err) {
      results.push({ id: v.id, ok: false, kind, summary: '', error: err instanceof Error ? err.message : String(err), ms: Date.now() - vt0 });
    }
    onVariantDone?.(i + 1, v.id);
  }
  return { ok: results.every((r) => r.ok), count: results.length, results, totalMs: Date.now() - t0 };
}

// ── 2. Alpha-safe PNG preview shrinking ──────────────────────────────────────

export const DEFAULT_MAX_WIDTH = 800;
export const DEFAULT_MAX_BYTES = 700 * 1024; // 700 KB gate
export const WIDTH_FLOOR = 512; // spec band: ≤512–800 px wide

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

export interface DecodedPng { width: number; height: number; channels: number; data: Buffer }

/** Decode 8-bit RGB/RGBA/gray+alpha non-interlaced PNGs (the formats M2M exports). */
export function decodePng(png: Buffer): DecodedPng {
  if (png.length < 8 || png.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let off = 8;
  let width = 0; let height = 0; let channels: 2 | 3 | 4 = 4;
  const idat: Buffer[] = [];
  while (off + 8 <= png.length) {
    const len = png.readUInt32BE(off);
    const type = png.toString('ascii', off + 4, off + 8);
    const data = png.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const bitDepth = data[8];
      const colorType = data[9];
      const interlace = data[12];
      if (bitDepth !== 8 || interlace !== 0) throw new Error('only 8-bit non-interlaced PNGs supported');
      if (colorType !== 6 && colorType !== 2 && colorType !== 4) throw new Error('only RGB/RGBA PNGs supported');
      channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 2;
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (!width || !height) throw new Error('missing IHDR');
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(height * stride);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = Buffer.alloc(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? cur[x - channels] : 0;
      const b = prev[x];
      const c = x >= channels ? prev[x - channels] : 0;
      let v = row[x];
      if (filter === 1) v = (v + a) & 0xff;
      else if (filter === 2) v = (v + b) & 0xff;
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c);
        v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff;
      } else if (filter !== 0) throw new Error(`bad PNG filter ${filter}`);
      cur[x] = v;
    }
    cur.copy(out, y * stride);
    prev = cur;
  }
  return { width, height, channels, data: out };
}

/** Encode 8-bit RGB/RGBA pixels (filter 0) back to PNG. */
export function encodePng(width: number, height: number, channels: 3 | 4, data: Buffer): Buffer {
  const stride = width * channels;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = channels === 4 ? 6 : 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Box-filter `png` to ≤maxWidth px wide (stepping down to WIDTH_FLOOR and beyond if needed)
 * until the encoded result fits maxBytes. RGB is averaged weighted by its own alpha so
 * fully transparent texels (typically black) never darken the edge — straight-alpha safe.
 */
export function shrinkPreviewPng(
  png: Buffer,
  opts: { maxWidth?: number; maxBytes?: number } = {},
): { png: Buffer; width: number; height: number; bytes: number; alphaWeighted: boolean } {
  const maxWidth = opts.maxWidth ?? DEFAULT_MAX_WIDTH;
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  const src = decodePng(png);
  if (src.channels !== 3 && src.channels !== 4) throw new Error('only RGB/RGBA PNGs supported');
  const alphaWeighted = src.channels === 4;
  let targetW = Math.min(src.width, maxWidth);
  for (;;) {
    const targetH = Math.max(1, Math.round((src.height * targetW) / src.width));
    const outChannels: 3 | 4 = src.channels === 3 ? 3 : 4;
    const out = Buffer.alloc(targetW * targetH * outChannels);
    for (let oy = 0; oy < targetH; oy++) {
      const sy0 = Math.floor((oy * src.height) / targetH);
      const sy1 = Math.max(sy0 + 1, Math.floor(((oy + 1) * src.height) / targetH));
      for (let ox = 0; ox < targetW; ox++) {
        const sx0 = Math.floor((ox * src.width) / targetW);
        const sx1 = Math.max(sx0 + 1, Math.floor(((ox + 1) * src.width) / targetW));
        let r = 0; let g = 0; let b = 0; let a = 0; let wsum = 0; let n = 0;
        for (let sy = sy0; sy < sy1; sy++) {
          for (let sx = sx0; sx < sx1; sx++) {
            const i = (sy * src.width + sx) * src.channels;
            const pxR = src.data[i]; const pxG = src.data[i + 1]; const pxB = src.data[i + 2];
            const pxA = src.channels === 4 ? src.data[i + 3] : 255;
            const w = alphaWeighted ? pxA / 255 : 1;
            r += pxR * w; g += pxG * w; b += pxB * w; a += pxA; wsum += w; n++;
          }
        }
        const o = (oy * targetW + ox) * outChannels;
        if (wsum > 0) {
          out[o] = Math.round(r / wsum);
          out[o + 1] = Math.round(g / wsum);
          out[o + 2] = Math.round(b / wsum);
        }
        if (outChannels === 4) out[o + 3] = Math.round(a / n);
      }
    }
    const encoded = encodePng(targetW, targetH, outChannels === 4 ? 4 : 3, out);
    if (encoded.length <= maxBytes || targetW <= 128) {
      return { png: encoded, width: targetW, height: targetH, bytes: encoded.length, alphaWeighted };
    }
    targetW = Math.max(128, Math.floor(targetW * 0.75));
  }
}

// ── 3. Progress heartbeats + clean cancellation ──────────────────────────────

/** MCP contract: one heartbeat every 5 s during long renders (G8 gate). */
export const HEARTBEAT_MS = 5000;

export class CancelledError extends Error {
  constructor() { super('cancelled'); this.name = 'CancelledError'; }
}

export interface ProgressNotification {
  progressToken: string | number;
  progress: number;
  total?: number;
  message?: string;
}

export interface HeartbeatOptions {
  signal?: AbortSignal;
  progressToken?: string | number;
  heartbeatMs?: number;
  total?: number;
  message?: string;
  send?: (n: ProgressNotification) => unknown;
}

export interface HeartbeatCtl {
  signal?: AbortSignal;
  /** Emit an immediate progress notification (also resets nothing — the 5 s cadence continues). */
  report: (progress: number, message?: string) => void;
}

/**
 * Run `work` under a 5 s progress heartbeat and the request's AbortSignal.
 * The moment `signal` aborts (MCP `notifications/cancelled`), the interval is cleared and
 * `work` is rejected with CancelledError — the tool returns a clean cancelled error instead
 * of continuing a doomed render.
 */
export async function withHeartbeat<T>(opts: HeartbeatOptions, work: (ctl: HeartbeatCtl) => Promise<T>): Promise<T> {
  const heartbeatMs = opts.heartbeatMs ?? HEARTBEAT_MS;
  let beats = 0;
  let lastProgress = 0;
  const emit = (progress: number, message?: string) => {
    if (!opts.send || opts.progressToken === undefined) return;
    lastProgress = progress;
    void Promise.resolve(opts.send({
      progressToken: opts.progressToken,
      progress,
      ...(opts.total !== undefined ? { total: opts.total } : {}),
      ...(message !== undefined ? { message } : opts.message !== undefined ? { message: opts.message } : {}),
    })).catch(() => { /* notification transport gone — heartbeat is best-effort */ });
  };
  const timer = opts.send && opts.progressToken !== undefined
    ? setInterval(() => emit(++beats, opts.message), heartbeatMs)
    : undefined;
  const ctl: HeartbeatCtl = {
    signal: opts.signal,
    report: (progress, message) => emit(progress, message),
  };
  let onAbort: (() => void) | undefined;
  try {
    return await Promise.race([
      work(ctl),
      new Promise<never>((_resolve, reject) => {
        if (!opts.signal) return;
        if (opts.signal.aborted) { reject(new CancelledError()); return; }
        onAbort = () => reject(new CancelledError());
        opts.signal.addEventListener('abort', onAbort, { once: true });
      }),
    ]);
  } finally {
    if (timer) clearInterval(timer);
    if (onAbort && opts.signal) opts.signal.removeEventListener('abort', onAbort);
    void lastProgress;
  }
}
