import { useEffect, useRef } from 'react';
import {
  GRAIN_TILE_SIZE,
  bloomBackdropFilter,
  bloomPlan,
  chromaticAberrationFringe,
  gradeCssFilter,
  grainAlpha,
  grainOffsetPx,
  grainTileRgba,
  halationBackdropFilter,
  halationPlan,
  isGradeIdentity,
  overlayFxComposite,
  overlayFxPixel,
  resolveFilmGrade,
  resolvePostFx,
  darkStudioVignetteMood,
  vignetteColors,
  vignetteGradient,
  type OverlayFxKind,
  type PostFxSettings,
} from './postFx2d';

let grainDataUrlCache: string | null = null;

/** Same seeded tile as Canvas2D export, encoded once for CSS overlay parity. */
export function getGrainDataUrl(): string | null {
  if (grainDataUrlCache) return grainDataUrlCache;
  if (typeof document === 'undefined') return null;
  const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
  if (isJsdom) return null;
  const canvas = document.createElement('canvas');
  canvas.width = GRAIN_TILE_SIZE;
  canvas.height = GRAIN_TILE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const image = ctx.createImageData(GRAIN_TILE_SIZE, GRAIN_TILE_SIZE);
  image.data.set(grainTileRgba());
  ctx.putImageData(image, 0, 0);
  grainDataUrlCache = canvas.toDataURL('image/png');
  return grainDataUrlCache;
}

type RgbaPixel = [number, number, number, number];

/** Paint a small procedural canvas from a pure per-pixel sampler (CA fringe, overlay VFX). No-ops without a 2D context (e.g. jsdom). */
function paintSamplerCanvas(
  canvas: HTMLCanvasElement | null,
  w: number,
  h: number,
  sample: (nx: number, ny: number) => RgbaPixel
): void {
  if (!canvas) return;
  try {
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const image = ctx.createImageData(w, h);
    const d = image.data;
    for (let y = 0; y < h; y++) {
      const ny = h === 1 ? 0 : y / (h - 1);
      for (let x = 0; x < w; x++) {
        const nx = w === 1 ? 0 : x / (w - 1);
        const [r, g, b, a] = sample(nx, ny);
        const o = (y * w + x) * 4;
        d[o] = r;
        d[o + 1] = g;
        d[o + 2] = b;
        d[o + 3] = a;
      }
    }
    ctx.putImageData(image, 0, 0);
  } catch {
    // Headless DOM without canvas: overlay canvases stay blank; export still renders exactly.
  }
}

/**
 * Stage post-effect stack. Layer order bottom -> top mirrors the MP4 export
 * pass order (grade, halation, bloom, CA fringe, vignette/grain, overlay VFX).
 * Grade and halation use backdrop-filter approximations of the exact export
 * pixel math (see gradeCssFilter/halationBackdropFilter); CA is a procedural
 * edge-fringe canvas because the DOM cannot shift frame channels; overlay VFX
 * shares overlayFxPixel exactly with export.
 */
export function PostFxOverlay({
  postFx,
  timeSec,
  disableBloom = false,
  zIndexBase = 42,
  stageMood,
}: {
  postFx: PostFxSettings;
  timeSec: number;
  disableBloom?: boolean;
  zIndexBase?: number;
  /** Wave 3A §1.4: enables the dark-studio vignette tint on obsidian/cyclorama-dark. */
  stageMood?: string;
}) {
  const fx = resolvePostFx(postFx);
  const bloom = !disableBloom ? bloomPlan(fx.bloom) : null;
  const grade = resolveFilmGrade(fx);
  const gradeFilter = isGradeIdentity(grade) ? null : gradeCssFilter(grade);
  const halation = halationPlan(fx.halation);
  const caStrength = fx.chromaticAberration;
  const overlayKind: OverlayFxKind = fx.overlayFx;
  const overlayRecipe = overlayFxComposite(overlayKind);
  const grainUrl = fx.grain > 0 ? getGrainDataUrl() : null;
  const grainOffset = grainUrl ? grainOffsetPx(timeSec) : { x: 0, y: 0 };
  const hasVignetteOrGrain = fx.vignette > 0 || Boolean(grainUrl);

  const caRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (caStrength > 0) {
      paintSamplerCanvas(caRef.current, 160, 90, (nx, ny) => chromaticAberrationFringe(nx, ny, caStrength));
    }
  }, [caStrength]);
  useEffect(() => {
    if (overlayKind !== 'none') {
      paintSamplerCanvas(overlayRef.current, 192, 108, (nx, ny) => overlayFxPixel(overlayKind, nx, ny, timeSec));
    }
  }, [overlayKind, timeSec]);

  if (!bloom && !hasVignetteOrGrain && !gradeFilter && !halation && caStrength <= 0 && overlayKind === 'none') {
    return null;
  }

  return (
    <>
      {gradeFilter && (
        <div
          aria-hidden="true"
          data-testid="stage-grade"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            zIndex: zIndexBase,
            backdropFilter: gradeFilter,
            WebkitBackdropFilter: gradeFilter,
          }}
        />
      )}
      {halation && (
        <div
          aria-hidden="true"
          data-testid="stage-halation"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            zIndex: zIndexBase + 1,
            backdropFilter: halationBackdropFilter(halation),
            WebkitBackdropFilter: halationBackdropFilter(halation),
            mixBlendMode: 'screen',
            opacity: halation.alpha,
          }}
        />
      )}
      {bloom && (
        <div
          aria-hidden="true"
          data-testid="stage-bloom"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            zIndex: zIndexBase + 2,
            backdropFilter: bloomBackdropFilter(bloom),
            WebkitBackdropFilter: bloomBackdropFilter(bloom),
            mixBlendMode: 'screen',
            opacity: bloom.alpha,
          }}
        />
      )}
      {caStrength > 0 && (
        <canvas
          ref={caRef}
          aria-hidden="true"
          data-testid="stage-ca"
          width={160}
          height={90}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
            zIndex: zIndexBase + 3,
            mixBlendMode: 'screen',
          }}
        />
      )}
      {hasVignetteOrGrain && (
        <div
          aria-hidden="true"
          data-testid="stage-post-fx"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            zIndex: zIndexBase + 4,
          }}
        >
          {fx.vignette > 0 && (() => {
            const g = vignetteGradient(fx.vignette);
            const c = vignetteColors(darkStudioVignetteMood(stageMood));
            return (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: `radial-gradient(ellipse at 50% 50%, ${c.center} ${Math.round(
                    g.innerRadiusFactor * 100
                  )}%, rgba(${c.edge[0]},${c.edge[1]},${c.edge[2]},${g.edgeAlpha.toFixed(4)}) 100%)`,
                }}
              />
            );
          })()}
          {grainUrl && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                backgroundImage: `url(${grainUrl})`,
                backgroundRepeat: 'repeat',
                backgroundSize: `${GRAIN_TILE_SIZE}px ${GRAIN_TILE_SIZE}px`,
                backgroundPosition: `${grainOffset.x}px ${grainOffset.y}px`,
                opacity: grainAlpha(fx.grain),
              }}
            />
          )}
        </div>
      )}
      {overlayKind !== 'none' && (
        <canvas
          ref={overlayRef}
          aria-hidden="true"
          data-testid="stage-overlay-fx"
          width={192}
          height={108}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
            zIndex: zIndexBase + 5,
            mixBlendMode: overlayRecipe.mode,
            opacity: overlayRecipe.alpha,
          }}
        />
      )}
    </>
  );
}
