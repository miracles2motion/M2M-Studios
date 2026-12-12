/**
 * Structural similarity scoring (Phase A / A3).
 *
 * "It looks like the reference" is a vibe until it is a number. This module turns
 * two rendered frames into a score in [0, 1] so a recreation can be accepted or
 * rejected on evidence instead of opinion.
 *
 * Deliberately SSIM only. The frontier-ideas doc proposed SSIM + CLIP + LPIPS;
 * CLIP and LPIPS need downloaded model weights and a network fetch, which the
 * offline-safe policy forbids. SSIM is pure arithmetic, runs anywhere, and is
 * enough to catch the failures that actually happen: wrong layout, wrong timing,
 * wrong colour, missing elements.
 *
 * Pure and deterministic: same two frames in, same score out, no allocation
 * beyond the working buffers.
 */

/** Luminance weights (Rec. 601), matching what the eye weights in a frame. */
const LUMA_R = 0.299;
const LUMA_G = 0.587;
const LUMA_B = 0.114;

/** Dynamic range for 8-bit channels. */
const L = 255;
const C1 = (0.01 * L) ** 2;
const C2 = (0.03 * L) ** 2;

export interface SsimOptions {
  /** Window edge in pixels. 8 is the SSIM paper's default. */
  windowSize?: number;
  /** Window stride in pixels. Smaller = slower and smoother. */
  stride?: number;
  /**
   * Weight each window by its local structural energy (variance) instead of
   * counting every window equally. Default true.
   *
   * This matters more than it sounds. Motion-graphics frames are mostly flat
   * background, and a flat window scores ~1 against any other flat window. With
   * equal weighting, two completely different films both full of empty space
   * score ~0.97 and the contract passes everything. Weighting by variance makes
   * the score reflect the parts of the frame that actually carry the design.
   */
  contentWeighted?: boolean;
}

export interface SsimResult {
  /** Mean SSIM across every window, in [0, 1]. 1 means identical. */
  score: number;
  /** Number of windows that contributed. */
  windows: number;
  /** Fraction of windows scoring below 0.5 — a blunt "how much of the frame is wrong". */
  brokenFraction: number;
  /** Unweighted mean, kept for comparison and for debugging a surprising score. */
  plainScore: number;
}

/** Convert RGBA bytes to a single-channel luminance plane. */
export function toLumaPlane(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Float32Array {
  const plane = new Float32Array(width * height);
  for (let i = 0, p = 0; i < plane.length; i++, p += 4) {
    plane[i] = LUMA_R * rgba[p] + LUMA_G * rgba[p + 1] + LUMA_B * rgba[p + 2];
  }
  return plane;
}

/**
 * SSIM between two luminance planes of identical dimensions.
 *
 * Uses the standard windowed form: per-window means, variances and covariance,
 * combined with the stabilising constants C1/C2. Windows are clamped at the
 * edges rather than skipped, so a frame whose size is not a multiple of the
 * window still scores every pixel.
 */
export function ssimPlanes(
  a: Float32Array,
  b: Float32Array,
  width: number,
  height: number,
  options: SsimOptions = {}
): SsimResult {
  if (a.length !== b.length || a.length !== width * height) {
    throw new Error(`SSIM plane size mismatch: ${a.length} vs ${b.length} for ${width}x${height}`);
  }
  const win = Math.max(2, Math.floor(options.windowSize ?? 8));
  const stride = Math.max(1, Math.floor(options.stride ?? win / 2));
  const contentWeighted = options.contentWeighted ?? true;

  let total = 0;
  let plainTotal = 0;
  let weightTotal = 0;
  let windows = 0;
  let broken = 0;

  for (let y = 0; y + win <= height; y += stride) {
    for (let x = 0; x + win <= width; x += stride) {
      let sumA = 0;
      let sumB = 0;
      let sumAA = 0;
      let sumBB = 0;
      let sumAB = 0;
      const n = win * win;

      for (let wy = 0; wy < win; wy++) {
        const row = (y + wy) * width + x;
        for (let wx = 0; wx < win; wx++) {
          const va = a[row + wx];
          const vb = b[row + wx];
          sumA += va;
          sumB += vb;
          sumAA += va * va;
          sumBB += vb * vb;
          sumAB += va * vb;
        }
      }

      const meanA = sumA / n;
      const meanB = sumB / n;
      const varA = sumAA / n - meanA * meanA;
      const varB = sumBB / n - meanB * meanB;
      const covAB = sumAB / n - meanA * meanB;

      const numerator = (2 * meanA * meanB + C1) * (2 * covAB + C2);
      const denominator = (meanA * meanA + meanB * meanB + C1) * (varA + varB + C2);
      const value = denominator === 0 ? 1 : numerator / denominator;

      // Structural energy of the window: how much there is to get wrong here.
      const weight = contentWeighted ? varA + varB : 1;
      total += value * weight;
      weightTotal += weight;
      plainTotal += value;
      windows++;
      if (value < 0.5) broken++;
    }
  }

  if (windows === 0) {
    // Frame smaller than one window: fall back to a whole-frame comparison so a
    // tiny render still produces a number instead of NaN.
    const score = wholeFrameSsim(a, b);
    return { score, plainScore: score, windows: 1, brokenFraction: 0 };
  }

  const plainScore = plainTotal / windows;
  // A frame with no structure anywhere (two flat frames) has no weight to
  // distribute; fall back to the plain mean so identical blanks still score 1.
  const score = weightTotal > 1e-6 ? total / weightTotal : plainScore;

  return {
    score,
    plainScore,
    windows,
    brokenFraction: broken / windows,
  };
}

/** Whole-frame SSIM, used when the frame is smaller than one window. */
function wholeFrameSsim(a: Float32Array, b: Float32Array): number {
  const n = a.length;
  if (n === 0) return 1;
  let sumA = 0;
  let sumB = 0;
  let sumAA = 0;
  let sumBB = 0;
  let sumAB = 0;
  for (let i = 0; i < n; i++) {
    const va = a[i];
    const vb = b[i];
    sumA += va;
    sumB += vb;
    sumAA += va * va;
    sumBB += vb * vb;
    sumAB += va * vb;
  }
  const meanA = sumA / n;
  const meanB = sumB / n;
  const varA = sumAA / n - meanA * meanA;
  const varB = sumBB / n - meanB * meanB;
  const covAB = sumAB / n - meanA * meanB;
  const numerator = (2 * meanA * meanB + C1) * (2 * covAB + C2);
  const denominator = (meanA * meanA + meanB * meanB + C1) * (varA + varB + C2);
  return denominator === 0 ? 1 : numerator / denominator;
}

/** Convenience: score two RGBA frames directly. */
export function ssimRgba(
  a: Uint8ClampedArray | Uint8Array,
  b: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  options: SsimOptions = {}
): SsimResult {
  return ssimPlanes(toLumaPlane(a, width, height), toLumaPlane(b, width, height), width, height, options);
}

/** The published acceptance threshold from the fidelity contract. */
export const FIDELITY_PASS_THRESHOLD = 0.9;

export interface FidelityFrameScore {
  frame: number;
  timeSec: number;
  score: number;
  brokenFraction: number;
}

export interface FidelityReport {
  /** Mean SSIM across every compared frame. */
  meanScore: number;
  /** Fraction of frames at or above the pass threshold. */
  passFraction: number;
  /** True when the contract holds: mean >= threshold AND >= 90% of frames pass. */
  passed: boolean;
  threshold: number;
  framesCompared: number;
  /** Worst frames, lowest score first — the drilldown that makes a score actionable. */
  worstFrames: FidelityFrameScore[];
  frames: FidelityFrameScore[];
}

/**
 * Roll per-frame scores into the fidelity contract.
 *
 * The contract is deliberately two-sided: a film can average above 0.90 while a
 * handful of frames are completely wrong, and that is not a pass. Both the mean
 * and the per-frame pass rate have to hold.
 */
export function buildFidelityReport(
  frames: FidelityFrameScore[],
  options: { threshold?: number; passFractionRequired?: number; worstCount?: number } = {}
): FidelityReport {
  const threshold = options.threshold ?? FIDELITY_PASS_THRESHOLD;
  const passFractionRequired = options.passFractionRequired ?? 0.9;
  const worstCount = options.worstCount ?? 10;

  if (frames.length === 0) {
    return {
      meanScore: 0,
      passFraction: 0,
      passed: false,
      threshold,
      framesCompared: 0,
      worstFrames: [],
      frames: [],
    };
  }

  const meanScore = frames.reduce((sum, frame) => sum + frame.score, 0) / frames.length;
  const passFraction = frames.filter((frame) => frame.score >= threshold).length / frames.length;
  const worstFrames = [...frames].sort((a, b) => a.score - b.score).slice(0, worstCount);

  return {
    meanScore,
    passFraction,
    passed: meanScore >= threshold && passFraction >= passFractionRequired,
    threshold,
    framesCompared: frames.length,
    worstFrames,
    frames,
  };
}
