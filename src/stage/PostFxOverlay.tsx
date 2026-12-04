import {
  GRAIN_TILE_SIZE,
  bloomBackdropFilter,
  bloomPlan,
  grainAlpha,
  grainOffsetPx,
  grainTileRgba,
  vignetteGradient,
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

export function PostFxOverlay({
  postFx,
  timeSec,
  disableBloom = false,
  zIndexBase = 42,
}: {
  postFx: PostFxSettings;
  timeSec: number;
  disableBloom?: boolean;
  zIndexBase?: number;
}) {
  const bloom = !disableBloom ? bloomPlan(postFx.bloom) : null;
  const grainUrl = postFx.grain > 0 ? getGrainDataUrl() : null;
  const grainOffset = grainUrl ? grainOffsetPx(timeSec) : { x: 0, y: 0 };
  const hasVignetteOrGrain = postFx.vignette > 0 || Boolean(grainUrl);

  if (!bloom && !hasVignetteOrGrain) return null;

  return (
    <>
      {bloom && (
        <div
          aria-hidden="true"
          data-testid="stage-bloom"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            zIndex: zIndexBase,
            backdropFilter: bloomBackdropFilter(bloom),
            WebkitBackdropFilter: bloomBackdropFilter(bloom),
            mixBlendMode: 'screen',
            opacity: bloom.alpha,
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
            zIndex: zIndexBase + 1,
          }}
        >
          {postFx.vignette > 0 && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: `radial-gradient(ellipse at 50% 50%, rgba(0,0,0,0) ${Math.round(
                  vignetteGradient(postFx.vignette).innerRadiusFactor * 100
                )}%, rgba(0,0,0,${vignetteGradient(postFx.vignette).edgeAlpha.toFixed(4)}) 100%)`,
              }}
            />
          )}
          {grainUrl && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                backgroundImage: `url(${grainUrl})`,
                backgroundRepeat: 'repeat',
                backgroundSize: `${GRAIN_TILE_SIZE}px ${GRAIN_TILE_SIZE}px`,
                backgroundPosition: `${grainOffset.x}px ${grainOffset.y}px`,
                opacity: grainAlpha(postFx.grain),
              }}
            />
          )}
        </div>
      )}
    </>
  );
}
