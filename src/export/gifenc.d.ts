/**
 * Phase 7 (C4a): minimal ambient types for `gifenc` (MIT, v1.0.3), which
 * ships no bundled TypeScript declarations. Signatures verified against
 * `node_modules/gifenc/dist/gifenc.js` (GIFEncoder/quantize/applyPalette).
 */
declare module 'gifenc' {
  export type GifPalette = Array<[number, number, number]>;
  export interface GifFrameOptions {
    palette?: GifPalette | null;
    repeat?: number;
    delay?: number;
    dispose?: number;
    transparent?: boolean;
    transparentIndex?: number;
    colorDepth?: number;
    first?: boolean;
  }
  export interface GifEncoderInstance {
    reset(): void;
    finish(): void;
    bytes(): Uint8Array;
    bytesView(): Uint8Array;
    writeHeader(): void;
    writeFrame(index: Uint8Array, width: number, height: number, opts?: GifFrameOptions): void;
  }
  export function GIFEncoder(opts?: { initialCapacity?: number; auto?: boolean }): GifEncoderInstance;
  export function quantize(
    rgba: Uint8Array | Uint8ClampedArray,
    maxColors: number,
    opts?: {
      format?: 'rgb565' | 'rgb444' | 'rgba4444';
      clearAlpha?: boolean;
      clearAlphaColor?: number;
      clearAlphaThreshold?: number;
      oneBitAlpha?: boolean;
      useSqrt?: boolean;
    }
  ): GifPalette;
  export function applyPalette(
    rgba: Uint8Array | Uint8ClampedArray,
    palette: GifPalette,
    format?: 'rgb565' | 'rgb444' | 'rgba4444'
  ): Uint8Array;
}
