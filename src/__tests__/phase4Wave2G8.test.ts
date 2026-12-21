/**
 * Wave 2 G8 gate — sets/variants batching · alpha-safe preview shrink · 5 s heartbeats.
 *   1. ONE generateVariantBatch call yields 5 clean MotionDoc/ParametricScript3D variants.
 *   2. shrinkPreviewPng keeps PNGs ≤800 px wide AND ≤700 KB with straight-alpha-weighted
 *      filtering (transparent black never bleeds) — full-res stays at the caller.
 *   3. HEARTBEAT_MS is 5000; withHeartbeat emits notifications/progress and rejects with
 *      CancelledError the moment the request's AbortSignal fires.
 */
import { describe, it, expect } from 'vitest';
import {
  deepMerge,
  fillTemplate,
  generateVariantBatch,
  shrinkPreviewPng,
  encodePng,
  decodePng,
  withHeartbeat,
  CancelledError,
  HEARTBEAT_MS,
  DEFAULT_MAX_WIDTH,
  DEFAULT_MAX_BYTES,
} from '../../mcp-server/src/g8';
import { motionDocSchema } from '../types/motionDoc';

const BASE_DOC = JSON.stringify(
  motionDocSchema.parse({
    title: 'G8 base',
    beats: [{ id: 'b1', role: 'premise', durationSec: 4, layers: [] }],
  }),
);

function compileOk(source: string) {
  if (source.includes('FAIL')) return Promise.resolve({ ok: false, error: 'compile failed: FAIL token' });
  return Promise.resolve({ ok: true, summary: `${(source.match(/box\(/g) ?? []).length} boxes` });
}

describe('G8 · sets/variants batching (single MCP call)', () => {
  it('builds 5 mixed film/3D variants in ONE call, all clean', async () => {
    const summary = await generateVariantBatch(
      { motionDocJson: BASE_DOC, scriptTemplate: 'const {{n}} = box({{n}}, {{s}}, {{s}}, {{s}});' },
      [
        { id: 'v1', kind: 'motionDoc', aspectRatio: '9:16' },
        { id: 'v2', kind: 'motionDoc', overrides: { title: 'Wider cut' } },
        { id: 'v3', kind: 'motionDoc', aspectRatio: '1:1', overrides: { title: 'Square cut' } },
        { id: 'v4', kind: 'parametric', params: { n: 'a', s: 2 } },
        { id: 'v5', kind: 'parametric', script: 'const b = box("b", 1, 1, 1); const c = box("c", 2, 2, 2);' },
      ],
      compileOk,
    );
    expect(summary.ok).toBe(true);
    expect(summary.count).toBe(5);
    expect(summary.results.map((r) => r.id)).toEqual(['v1', 'v2', 'v3', 'v4', 'v5']);
    expect(summary.results.every((r) => r.ok && r.ms >= 0)).toBe(true);
    // aspect + merge variants carry through the canonical schema path
    expect(summary.results[0].summary).toContain('9:16');
    expect(summary.results[1].summary).toContain('Wider cut');
    expect(summary.results[3].summary).toBe('1 boxes');
  });

  it('reports per-variant failures without aborting the batch', async () => {
    const summary = await generateVariantBatch(
      { scriptTemplate: 'FAIL {{x}}' },
      [
        { id: 'ok', script: 'const a = box("a", 1, 1, 1);' },
        { id: 'bad', params: { x: 1 } },
        { id: 'missing-param', params: {} },
      ],
      compileOk,
    );
    expect(summary.ok).toBe(false);
    expect(summary.count).toBe(3);
    expect(summary.results[0].ok).toBe(true);
    expect(summary.results[1].ok).toBe(false);
    expect(summary.results[1].error).toContain('compile failed');
    expect(summary.results[2].ok).toBe(false);
    expect(summary.results[2].error).toContain('missing params');
  });

  it('deepMerge nests objects and replaces arrays; fillTemplate sorts missing keys', () => {
    const merged = deepMerge({ a: 1, nest: { x: 1, keep: 2 }, list: [1] }, { nest: { x: 9 }, list: [2, 3] });
    expect(merged).toEqual({ a: 1, nest: { x: 9, keep: 2 }, list: [2, 3] });
    expect(fillTemplate('p={{p}} q={{q}}', { p: 3, q: 's' })).toBe('p=3 q=s');
    try {
      fillTemplate('{{b}}{{a}}', {});
      expect.unreachable();
    } catch (err) {
      expect((err as Error).message).toBe('missing params: a, b');
    }
  });

  it('aborts the remaining variants on cancellation', async () => {
    const controller = new AbortController();
    let seen = 0;
    await expect(
      generateVariantBatch(
        { scriptTemplate: 'const a = box("a", 1, 1, 1);' },
        [
          { id: 'v1' }, { id: 'v2' }, { id: 'v3' }, { id: 'v4' }, { id: 'v5' },
        ],
        async (src) => {
          seen += 1;
          if (seen === 2) controller.abort();
          return compileOk(src);
        },
        undefined,
        controller.signal,
      ),
    ).rejects.toBeInstanceOf(CancelledError);
    expect(seen).toBe(2); // v1 ran, v2 aborted mid-flight, v3+ never started
  });
});

// ── alpha-safe preview shrink ────────────────────────────────────────────────

function noiseRgba(width: number, height: number, seed = 42): Buffer {
  const data = Buffer.alloc(width * height * 4);
  let s = seed;
  for (let i = 0; i < data.length; i++) {
    s = (s * 1664525 + 1013904223) >>> 0;
    data[i] = (s >>> 24) & 0xff;
  }
  return data;
}

describe('G8 · alpha-safe preview shrinking', () => {
  it('round-trips encode/decode and enforces the ≤800 px / ≤700 KB gates on noisy RGBA', () => {
    const src = encodePng(1600, 900, 4, noiseRgba(1600, 900));
    expect(src.length).toBeGreaterThan(DEFAULT_MAX_BYTES); // genuinely over budget
    const out = shrinkPreviewPng(src, {});
    expect(out.width).toBeLessThanOrEqual(DEFAULT_MAX_WIDTH);
    expect(out.bytes).toBeLessThanOrEqual(DEFAULT_MAX_BYTES);
    const decoded = decodePng(out.png);
    expect(decoded.width).toBe(out.width);
    expect(decoded.channels).toBe(4); // alpha plane intact
  });

  it('box-filters RGB alpha-weighted so transparent black never bleeds', () => {
    // 2×2: one opaque red pixel, three fully transparent BLACK pixels.
    const px = Buffer.from([255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const png = encodePng(2, 2, 4, px);
    const out = shrinkPreviewPng(png, { maxWidth: 1, maxBytes: 700 * 1024 });
    expect(out.width).toBe(1);
    const one = decodePng(out.png);
    // Alpha-weighted: rgb stays red (255·1 / 1) instead of naive (255/4 ≈ 64).
    expect(one.data[0]).toBeGreaterThan(200);
    // Alpha is a plain mean: (255+0+0+0)/4 ≈ 64 — plane preserved, not flattened to opaque.
    expect(one.data[3]).toBeGreaterThanOrEqual(60);
    expect(one.data[3]).toBeLessThanOrEqual(68);
  });

  it('keeps stepping down until the byte budget holds', () => {
    const src = encodePng(1400, 1400, 4, noiseRgba(1400, 1400, 7));
    const out = shrinkPreviewPng(src, { maxWidth: 800, maxBytes: 200 * 1024 });
    expect(out.bytes).toBeLessThanOrEqual(200 * 1024);
    expect(out.width).toBeLessThan(800); // stepped BELOW the width cap to hit the byte budget
  });
});

// ── 5 s progress heartbeats + clean cancellation ─────────────────────────────

describe('G8 · 5 s progress heartbeats & clean cancellation', () => {
  it('contract constant is exactly 5000 ms', () => {
    expect(HEARTBEAT_MS).toBe(5000);
  });

  it('emits notifications/progress on the request token while work runs', async () => {
    const sent: Array<{ progressToken: string | number; progress: number; total?: number; message?: string }> = [];
    const result = await withHeartbeat(
      {
        progressToken: 'tok-1',
        heartbeatMs: 25,
        total: 5,
        message: 'rendering',
        send: (n) => sent.push(n),
      },
      async (ctl) => {
        await new Promise((r) => setTimeout(r, 90));
        ctl.report(4, 'variant 4');
        return 'done';
      },
    );
    expect(result).toBe('done');
    expect(sent.length).toBeGreaterThanOrEqual(2); // ≥2 beats inside 90 ms at 25 ms cadence
    expect(sent.every((n) => n.progressToken === 'tok-1')).toBe(true);
    expect(sent.every((n) => n.total === 5)).toBe(true);
    expect(sent.some((n) => n.message === 'variant 4' && n.progress === 4)).toBe(true);
  });

  it('rejects with CancelledError the moment the AbortSignal fires, and stops the timer', async () => {
    const controller = new AbortController();
    const sent: unknown[] = [];
    let workFinished = false;
    const started = Date.now();
    const run = withHeartbeat(
      { signal: controller.signal, progressToken: 'tok-2', heartbeatMs: 20, send: (n) => sent.push(n) },
      async () => {
        await new Promise((r) => setTimeout(r, 500));
        workFinished = true;
        return 'never';
      },
    );
    setTimeout(() => controller.abort(), 30);
    await expect(run).rejects.toBeInstanceOf(CancelledError);
    expect(Date.now() - started).toBeLessThan(400); // aborted promptly, not after the work loop
    const beatsAtReject = sent.length;
    await new Promise((r) => setTimeout(r, 80));
    expect(sent.length).toBe(beatsAtReject); // heartbeat interval cleared — no zombie notifications
    expect(workFinished).toBe(false); // work lost the race; caller sees a clean cancel
  });

  it('runs without a progressToken (signal-only) and never sends notifications', async () => {
    const sent: unknown[] = [];
    const out = await withHeartbeat({ send: (n) => sent.push(n), heartbeatMs: 10 }, async () => 7);
    expect(out).toBe(7);
    expect(sent).toHaveLength(0);
  });
});
