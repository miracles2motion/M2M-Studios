import React from 'react';
import type { StageLayer } from '../types/motionDoc';
import {
  convergeFieldTokens,
  frameDecorationGeometry,
  thermalHeatColor,
  thermalStippleDots,
} from './primitives';

/**
 * Milestone B (Phase 5 item 9): Stage SVG overlays for `frameDecoration` and
 * `revealEffect`. Same seeded geometry as the Canvas2D export painters
 * (`revealOverlayPaint.ts`), so preview and export agree. Purely visual;
 * pointer-events are always off.
 */

export const FrameDecorationOverlay: React.FC<{ layer: Pick<StageLayer, 'frameDecoration'> }> = ({
  layer,
}) => {
  const kind = layer.frameDecoration ?? 'none';
  if (kind === 'none') return null;
  const geo = frameDecorationGeometry(kind);
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', overflow: 'visible' }}
    >
      {kind === 'selectionHandles' && (
        <>
          <rect x={0} y={0} width={100} height={100} fill="none" stroke="#0D99FF" strokeWidth={0.6} vectorEffect="non-scaling-stroke" />
          {geo.handles.map((h, i) => (
            <rect
              key={i}
              x={h.u * 100 - 1.75}
              y={h.v * 100 - 1.75}
              width={3.5}
              height={3.5}
              fill="#FFFFFF"
              stroke="#0D99FF"
              strokeWidth={0.6}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </>
      )}
      {kind === 'cornerRegistrationDots' &&
        geo.dots.map((d, i) => <circle key={i} cx={d.u * 100} cy={d.v * 100} r={1.6} fill="#111111" />)}
      {kind === 'crosshairTicks' && (
        <g stroke="rgba(17,17,17,0.85)" strokeWidth={0.6} vectorEffect="non-scaling-stroke">
          {geo.ticks.map((t, i) => (
            <line key={i} x1={t.x1 * 100} y1={t.y1 * 100} x2={t.x2 * 100} y2={t.y2 * 100} />
          ))}
        </g>
      )}
    </svg>
  );
};

export const RevealEffectOverlay: React.FC<{
  layer: Pick<StageLayer, 'id' | 'revealEffect' | 'revealSeed'>;
  progress: number;
}> = ({ layer, progress }) => {
  const effect = layer.revealEffect ?? 'none';
  if (effect === 'none') return null;
  if (effect === 'thermalDiffusion') {
    const dots = thermalStippleDots(layer.id, layer.revealSeed ?? 1, 140, progress);
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', overflow: 'visible' }}
      >
        {dots.map((dot, i) =>
          dot.alpha <= 0.01 ? null : (
            <circle
              key={i}
              cx={dot.u * 100}
              cy={dot.v * 100}
              r={dot.r * 100}
              fill={thermalHeatColor(dot.heat)}
              opacity={Math.min(1, dot.alpha)}
            />
          )
        )}
      </svg>
    );
  }
  const tokens = convergeFieldTokens(layer.id, layer.revealSeed ?? 1, 28, progress);
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', overflow: 'visible' }}
    >
      {tokens.map((tok, i) =>
        tok.alpha <= 0.02 ? null : (
          <text
            key={i}
            x={tok.u * 100}
            y={tok.v * 100}
            textAnchor="middle"
            dominantBaseline="central"
            fontFamily="ui-monospace, monospace"
            fontWeight={600}
            fontSize={tok.size * 100}
            fill="#FFFFFF"
            opacity={tok.alpha}
          >
            {tok.glyph}
          </text>
        )
      )}
    </svg>
  );
};
