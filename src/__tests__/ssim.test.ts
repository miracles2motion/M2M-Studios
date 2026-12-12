import { describe, expect, it } from 'vitest';
import {
  FIDELITY_PASS_THRESHOLD,
  buildFidelityReport,
  ssimPlanes,
  ssimRgba,
  toLumaPlane,
} from '../export/ssim';

/** Build an RGBA buffer from a per-pixel grey value. */
function greyFrame(width: number, height: number, value: number | ((x: number, y: number) => number)) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = typeof value === 'function' ? value(x, y) : value;
      const p = (y * width + x) * 4;
      data[p] = v;
      data[p + 1] = v;
      data[p + 2] = v;
      data[p + 3] = 255;
    }
  }
  return data;
}

describe('ssim — identical and degenerate frames', () => {
  it('scores an identical frame as 1', () => {
    const frame = greyFrame(32, 32, (x, y) => (x * 7 + y * 3) % 256);
    expect(ssimRgba(frame, frame, 32, 32).score).toBeCloseTo(1, 6);
  });

  it('scores a flat black frame against a flat white frame near 0', () => {
    const black = greyFrame(32, 32, 0);
    const white = greyFrame(32, 32, 255);
    expect(ssimRgba(black, white, 32, 32).score).toBeLessThan(0.01);
  });

  it('scores two identical flat frames as 1 even though variance is zero', () => {
    const flat = greyFrame(32, 32, 128);
    expect(ssimRgba(flat, flat, 32, 32).score).toBeCloseTo(1, 6);
  });

  it('handles a frame smaller than one window', () => {
    const a = greyFrame(4, 4, 100);
    const b = greyFrame(4, 4, 100);
    const result = ssimRgba(a, b, 4, 4);
    expect(result.windows).toBe(1);
    expect(result.score).toBeCloseTo(1, 6);
  });

  it('rejects mismatched plane sizes instead of returning a wrong number', () => {
    expect(() => ssimPlanes(new Float32Array(16), new Float32Array(9), 4, 4)).toThrow(/size mismatch/);
  });
});

describe('ssim — sensitivity to real failures', () => {
  it('drops sharply when a block of the frame is missing', () => {
    const base = greyFrame(64, 64, (x, y) => (x * 4 + y * 2) % 256);
    const withHole = greyFrame(64, 64, (x, y) => (x >= 16 && x < 48 && y >= 16 && y < 48 ? 0 : (x * 4 + y * 2) % 256));
    const result = ssimRgba(base, withHole, 64, 64);
    expect(result.score).toBeLessThan(0.9);
    expect(result.brokenFraction).toBeGreaterThan(0);
  });

  it('stays high for a small shift that a viewer would not notice', () => {
    const base = greyFrame(64, 64, (x, y) => (x * 4 + y * 2) % 256);
    const shifted = greyFrame(64, 64, (x, y) => ((x + 1) * 4 + y * 2) % 256);
    expect(ssimRgba(base, shifted, 64, 64).score).toBeGreaterThan(0.5);
  });

  it('weights luminance, not raw channels', () => {
    const plane = toLumaPlane(greyFrame(2, 1, 200), 2, 1);
    expect(plane[0]).toBeCloseTo(200, 4);
  });

  it('does not let a flat background hide a completely different subject', () => {
    // The failure this guards against: two motion-graphics frames are mostly
    // empty background, so an unweighted SSIM scores them ~0.97 and passes
    // everything. Content weighting has to make the difference visible.
    // A small subject in a large flat field, which is what a title card looks
    // like: ~2% of the frame carries the design, the rest is background.
    const flat = 240;
    const subjectA = greyFrame(128, 128, (x, y) =>
      x >= 54 && x < 74 && y >= 54 && y < 74 ? 20 : flat
    );
    const subjectB = greyFrame(128, 128, (x, y) =>
      x >= 54 && x < 74 && y >= 54 && y < 74 ? 200 : flat
    );
    const weighted = ssimRgba(subjectA, subjectB, 128, 128);
    const plain = ssimRgba(subjectA, subjectB, 128, 128, { contentWeighted: false });
    expect(plain.score).toBeGreaterThan(0.9); // the trap
    expect(weighted.score).toBeLessThan(0.9); // the fix
    expect(weighted.score).toBeLessThan(plain.score);
  });

  it('still scores two identical flat frames as 1 when weighting is on', () => {
    const flat = greyFrame(64, 64, 200);
    expect(ssimRgba(flat, flat, 64, 64).score).toBeCloseTo(1, 6);
  });
});

describe('ssim — fidelity contract', () => {
  const frame = (score: number, index: number) => ({
    frame: index,
    timeSec: index * 0.1,
    score,
    brokenFraction: 0,
  });

  it('passes when the mean and the per-frame rate both clear the bar', () => {
    const report = buildFidelityReport(Array.from({ length: 20 }, (_, i) => frame(0.95, i)));
    expect(report.passed).toBe(true);
    expect(report.meanScore).toBeCloseTo(0.95, 6);
    expect(report.passFraction).toBe(1);
  });

  it('fails when the mean is high but too many frames are wrong', () => {
    // 17 perfect frames and 3 mediocre ones: mean still clears 0.90 (0.91), but
    // only 85% of frames pass, so the contract must fail.
    const frames = [
      ...Array.from({ length: 17 }, (_, i) => frame(1, i)),
      ...Array.from({ length: 3 }, (_, i) => frame(0.4, 17 + i)),
    ];
    const report = buildFidelityReport(frames);
    expect(report.meanScore).toBeGreaterThan(FIDELITY_PASS_THRESHOLD);
    expect(report.passFraction).toBeLessThan(0.9);
    expect(report.passed).toBe(false);
  });

  it('names the worst frames so a failure is actionable', () => {
    const frames = [frame(0.99, 0), frame(0.2, 1), frame(0.5, 2), frame(0.95, 3)];
    const report = buildFidelityReport(frames, { worstCount: 2 });
    expect(report.worstFrames.map((f) => f.frame)).toEqual([1, 2]);
  });

  it('fails an empty comparison rather than passing it', () => {
    expect(buildFidelityReport([]).passed).toBe(false);
  });
});
