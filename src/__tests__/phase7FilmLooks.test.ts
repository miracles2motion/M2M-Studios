import { describe, expect, it } from 'vitest';
import {
  POST_FX_OFF,
  chromaticAberrationMaxPx,
  chromaticAberrationPixels,
  gradeCssFilter,
  gradePixel,
  gradeRgbaPixels,
  halationBackdropFilter,
  halationCanvasFilter,
  halationPlan,
  isGradeIdentity,
  overlayFxComposite,
  overlayFxPixel,
  overlayFxTileHash,
  paintOverlayFxRgba,
  resolveFilmGrade,
  resolvePostFx,
} from '../stage/postFx2d';
import { motionDocSchema } from '../types/motionDoc';

const SAMPLES: Array<[number, number, number]> = [
  [0, 0, 0],
  [255, 255, 255],
  [128, 128, 128],
  [200, 50, 50],
  [30, 160, 220],
  [16, 16, 16],
];

function docWithPostFx(postFx: unknown) {
  return motionDocSchema.parse({
    id: 'c3', title: 'C3', renderMode: '2dMinimal', format: { aspectRatio: '16:9', fps: 30, posterizeFps: 0 },
    typography: { archetype: 'precisionGrotesk' }, brandKit: {}, audio: {}, background: { postFx },
    beats: [{ id: 'b1', displayName: 'b1', role: 'premise', durationSec: 3, layers: [{ id: 't', kind: 'text', name: 'T', text: 'Hi', x: 50, y: 50, widthPct: 30 }] }],
  });
}

describe('Phase 7 film looks (shared Stage/export grade math)', () => {
  it('neutral is the exact identity on sample pixels', () => {
    const grade = resolveFilmGrade({ filmLook: 'neutral' });
    expect(grade.filmLook).toBe('neutral');
    expect(isGradeIdentity(grade)).toBe(true);
    for (const [r, g, b] of SAMPLES) {
      expect(gradePixel(r, g, b, grade)).toEqual([r, g, b]);
    }
    const src = new Uint8ClampedArray([200, 50, 50, 255, 0, 0, 0, 128]);
    expect(Array.from(gradeRgbaPixels(src, grade))).toEqual(Array.from(src));
  });

  it('POST_FX_OFF resolves to an identity grade (legacy docs render unchanged)', () => {
    const fx = resolvePostFx(POST_FX_OFF);
    expect(isGradeIdentity(resolveFilmGrade(fx))).toBe(true);
    expect(fx.overlayFx).toBe('none');
    expect(fx.halation).toBe(0);
    expect(fx.chromaticAberration).toBe(0);
  });

  it('kodak2383Warm pushes red over blue', () => {
    const grade = resolveFilmGrade({ filmLook: 'kodak2383Warm' });
    expect(isGradeIdentity(grade)).toBe(false);
    const [r, g, b] = gradePixel(128, 128, 128, grade);
    expect(r).toBeGreaterThan(128);
    expect(b).toBeLessThan(128);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
  });

  it('fujiEternaSoft lifts blacks above zero', () => {
    const grade = resolveFilmGrade({ filmLook: 'fujiEternaSoft' });
    const [r, g, b] = gradePixel(0, 0, 0, grade);
    expect(r).toBeGreaterThan(0);
    expect(g).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(0);
  });

  it('bleachBypass desaturates and stretches contrast', () => {
    const grade = resolveFilmGrade({ filmLook: 'bleachBypass' });
    const [r, g] = gradePixel(200, 50, 50, grade);
    expect(r - g).toBeLessThan(150);
    const [mr, mg, mb] = gradePixel(128, 128, 128, grade);
    expect(Math.abs(mr - 128)).toBeLessThanOrEqual(3);
    expect(Math.abs(mg - 128)).toBeLessThanOrEqual(3);
    expect(Math.abs(mb - 128)).toBeLessThanOrEqual(3);
    const [d] = gradePixel(20, 20, 20, grade);
    const [l] = gradePixel(230, 230, 230, grade);
    expect(l - d).toBeGreaterThan(210);
  });

  it('cyberHalation keeps magenta highlights ahead of blue', () => {
    const grade = resolveFilmGrade({ filmLook: 'cyberHalation' });
    const [r, g, b] = gradePixel(255, 200, 200, grade);
    expect(r).toBeGreaterThan(b);
    expect([r, g, b]).not.toEqual([255, 200, 200]);
  });

  it('temperature/tint/contrast combine with the preset in one grade', () => {
    const warm = resolveFilmGrade({ filmLook: 'neutral', temperature: 1 });
    const [r, , b] = gradePixel(128, 128, 128, warm);
    expect(r).toBeGreaterThan(128);
    expect(b).toBeLessThan(128);
    const magenta = resolveFilmGrade({ filmLook: 'neutral', tint: 1 });
    const [tr, tg] = gradePixel(128, 128, 128, magenta);
    expect(tr).toBeGreaterThan(tg);
    const flat = resolveFilmGrade({ filmLook: 'neutral', contrast: 0 });
    expect(gradePixel(200, 50, 50, flat)).toEqual([128, 128, 128]);
    // Preset + user temperature stack inside the -1..1 rails.
    const stacked = resolveFilmGrade({ filmLook: 'kodak2383Warm', temperature: 1 });
    expect(stacked.temperature).toBe(1);
    expect(stacked.contrast).toBeCloseTo(1.06, 6);
  });

  it('grade pixels stay in byte range and pass alpha through', () => {
    const grade = resolveFilmGrade({ filmLook: 'cyberHalation', temperature: -1, tint: 1, contrast: 2 });
    for (const [r, g, b] of SAMPLES) {
      const [or, og, ob] = gradePixel(r, g, b, grade);
      for (const v of [or, og, ob]) {
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(255);
      }
    }
    const src = new Uint8ClampedArray([10, 20, 30, 77, 200, 100, 50, 0]);
    const out = gradeRgbaPixels(src, grade);
    expect(out[3]).toBe(77);
    expect(out[7]).toBe(0);
  });

  it('gradeCssFilter is a documented approximation (none for neutral, hint filters otherwise)', () => {
    expect(gradeCssFilter(resolveFilmGrade({ filmLook: 'neutral' }))).toBe('none');
    const kodak = gradeCssFilter(resolveFilmGrade({ filmLook: 'kodak2383Warm' }));
    expect(kodak).toContain('saturate(');
    expect(kodak).toContain('contrast(');
    const cool = gradeCssFilter(resolveFilmGrade({ filmLook: 'neutral', temperature: -1 }));
    expect(cool).toContain('hue-rotate(');
  });
});

describe('Phase 7 halation + chromatic aberration params', () => {
  it('clamps the new params and defaults them to off/neutral', () => {
    const fx = resolvePostFx({ halation: 9, chromaticAberration: -2, temperature: 5, tint: -5, contrast: 9 });
    expect(fx.halation).toBe(1);
    expect(fx.chromaticAberration).toBe(0);
    expect(fx.temperature).toBe(1);
    expect(fx.tint).toBe(-1);
    expect(fx.contrast).toBe(2);
    const dflt = resolvePostFx({});
    expect(dflt).toMatchObject({
      filmLook: 'neutral', halation: 0, chromaticAberration: 0,
      temperature: 0, tint: 0, contrast: 1, overlayFx: 'none',
    });
    const unknown = resolvePostFx({ filmLook: 'nope' as never, overlayFx: 'nope' as never });
    expect(unknown.filmLook).toBe('neutral');
    expect(unknown.overlayFx).toBe('none');
  });

  it('halation plan is null when off and grows monotonically', () => {
    expect(halationPlan(0)).toBeNull();
    expect(halationPlan(Number.NaN)).toBeNull();
    const weak = halationPlan(0.2)!;
    const strong = halationPlan(0.9)!;
    expect(strong.blurPx).toBeGreaterThan(weak.blurPx);
    expect(strong.alpha).toBeGreaterThan(weak.alpha);
    expect(strong.brightness).toBeGreaterThan(weak.brightness);
  });

  it('Stage and export share one halation filter string with a warm fringe', () => {
    const plan = halationPlan(0.5)!;
    expect(halationCanvasFilter(plan)).toContain('sepia(');
    expect(halationCanvasFilter(plan)).toContain(`blur(${plan.blurPx.toFixed(2)}px)`);
    expect(halationBackdropFilter(plan)).toBe(halationCanvasFilter(plan));
  });

  it('chromatic aberration max offset is 0 when off, monotonic, and capped', () => {
    expect(chromaticAberrationMaxPx(0, 1920)).toBe(0);
    expect(chromaticAberrationMaxPx(1, 0)).toBe(0);
    expect(chromaticAberrationMaxPx(0.9, 1920)).toBeGreaterThan(chromaticAberrationMaxPx(0.2, 1920));
    expect(chromaticAberrationMaxPx(1, 100000)).toBeLessThanOrEqual(12);
  });

  it('chromatic aberration pixels are identical when off and shift red at the edge when on', () => {
    const w = 512;
    const h = 256;
    const src = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        src[o] = x % 256;
        src[o + 1] = 128;
        src[o + 2] = 255 - (x % 256);
        src[o + 3] = 255;
      }
    }
    expect(Array.from(chromaticAberrationPixels(src, w, h, 0))).toEqual(Array.from(src));
    const out = chromaticAberrationPixels(src, w, h, 1);
    expect(out.length).toBe(src.length);
    // Frame center is unshifted (dist < 0.5 px shortcut keeps it exact).
    const c = (128 * w + 256) * 4;
    expect(out[c]).toBe(src[c]);
    expect(out[c + 2]).toBe(src[c + 2]);
    // Right edge red samples toward the center, so it drops.
    const e = (128 * w + 511) * 4;
    expect(out[e]).toBeLessThan(src[e]);
    // Alpha passes through untouched.
    for (let i = 3; i < out.length; i += 4) expect(out[i]).toBe(255);
  });
});

describe('Phase 7 deterministic overlay VFX', () => {
  it('is deterministic per (kind, time) and time-animated except scanlines', () => {
    const w = 48;
    const h = 27;
    expect(overlayFxTileHash('caustics', w, h, 1.25)).toBe(overlayFxTileHash('caustics', w, h, 1.25));
    expect(overlayFxTileHash('warmLightLeak', w, h, 2.5)).toBe(overlayFxTileHash('warmLightLeak', w, h, 2.5));
    expect(overlayFxTileHash('subtleScanlines', w, h, 0)).toBe(overlayFxTileHash('subtleScanlines', w, h, 99.9));
    expect(overlayFxTileHash('caustics', w, h, 1.25)).not.toBe(overlayFxTileHash('caustics', w, h, 2.5));
    expect(overlayFxTileHash('warmLightLeak', w, h, 2.5)).not.toBe(overlayFxTileHash('warmLightLeak', w, h, 9.75));
  });

  it('kinds differ from each other and none stays blank', () => {
    const a = overlayFxTileHash('caustics', 48, 27, 1);
    const b = overlayFxTileHash('warmLightLeak', 48, 27, 1);
    const c = overlayFxTileHash('subtleScanlines', 48, 27, 1);
    expect(new Set([a, b, c]).size).toBe(3);
    expect(paintOverlayFxRgba(16, 9, 'none', 3).every((v) => v === 0)).toBe(true);
    expect(overlayFxTileHash('none', 16, 9, 3)).toBe(overlayFxTileHash('none', 16, 9, 4));
  });

  it('pixels stay in byte range with the per-kind composite recipe', () => {
    expect(overlayFxComposite('caustics').mode).toBe('screen');
    expect(overlayFxComposite('warmLightLeak').mode).toBe('screen');
    expect(overlayFxComposite('subtleScanlines').mode).toBe('multiply');
    for (const kind of ['caustics', 'warmLightLeak', 'subtleScanlines'] as const) {
      for (const [nx, ny] of [[0, 0], [0.5, 0.5], [1, 1], [0.2, 0.8]]) {
        const [r, g, b, a] = overlayFxPixel(kind, nx, ny, 4.2);
        for (const v of [r, g, b, a]) {
          expect(Number.isInteger(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(255);
        }
      }
    }
  });
});

describe('Phase 7 postFx schema back-compat', () => {
  it('legacy postFx parses byte-identically (no new keys injected)', () => {
    const doc = docWithPostFx({ vignette: 0.4, grain: 0.2 });
    expect(doc.background.postFx).toEqual({ vignette: 0.4, grain: 0.2, bloom: 0, ssao: 0 });
  });

  it('accepts the new optical fields and rejects out-of-range values', () => {
    const doc = docWithPostFx({
      vignette: 0.2, filmLook: 'kodak2383Warm', halation: 0.5, chromaticAberration: 0.3,
      temperature: 0.4, tint: -0.2, contrast: 1.2, overlayFx: 'caustics',
    });
    expect(doc.background.postFx).toMatchObject({ filmLook: 'kodak2383Warm', halation: 0.5, overlayFx: 'caustics' });
    expect(docWithPostFx({ filmLook: 'neutral', overlayFx: 'none' }).background.postFx).toMatchObject({
      filmLook: 'neutral', overlayFx: 'none',
    });
    for (const bad of [
      { halation: 2 }, { chromaticAberration: -1 }, { temperature: 2 }, { tint: -1.5 },
      { contrast: 3 }, { filmLook: 'nope' }, { overlayFx: 'nope' },
    ]) {
      expect(() => docWithPostFx(bad), JSON.stringify(bad)).toThrow();
    }
  });
});
