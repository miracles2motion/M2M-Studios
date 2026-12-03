import { describe, expect, it } from 'vitest';
import { resolveVideoTargetBitrate } from '../export/videoExportEngine';
import {
  PIXEL_MATRIX,
  resolutionTierSchema,
  resolvePixelDimensions,
  type AspectRatio,
  type ResolutionTier,
} from '../types/motionDoc';

describe('low-resolution export tiers', () => {
  it('offers 240p and 480p alongside the existing export tiers', () => {
    expect(resolutionTierSchema.options).toEqual(['240p', '480p', '720p', '1080p', '1440p', '2160p']);
    expect(resolvePixelDimensions('9:16', '240p')).toEqual({ width: 240, height: 426 });
    expect(resolvePixelDimensions('16:9', '480p')).toEqual({ width: 854, height: 480 });
    expect(resolvePixelDimensions('4:5', '480p')).toEqual({ width: 480, height: 600 });
  });

  it('keeps every aspect-ratio/tier cell even-pixel and anchored to the tier on its short axis', () => {
    for (const aspect of Object.keys(PIXEL_MATRIX) as AspectRatio[]) {
      for (const tier of resolutionTierSchema.options as ResolutionTier[]) {
        const dimensions = resolvePixelDimensions(aspect, tier);
        expect(dimensions.width % 2).toBe(0);
        expect(dimensions.height % 2).toBe(0);
        expect(Math.min(dimensions.width, dimensions.height)).toBe(Number.parseInt(tier, 10));
      }
    }
  });

  it('uses compact encoding bitrates for 240p/480p and retains existing HD/4K targets', () => {
    expect(resolveVideoTargetBitrate(426, 240)).toBe(700_000);
    expect(resolveVideoTargetBitrate(854, 480)).toBe(2_500_000);
    expect(resolveVideoTargetBitrate(1280, 720)).toBe(7_500_000);
    expect(resolveVideoTargetBitrate(1920, 1080)).toBe(12_000_000);
    expect(resolveVideoTargetBitrate(3840, 2160)).toBe(38_000_000);
  });
});
