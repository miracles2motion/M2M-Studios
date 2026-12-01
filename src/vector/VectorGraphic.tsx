import { useId } from 'react';
import type { StageLayer } from '../types/motionDoc';
import { vectorSvgMarkup } from './vectorRendering';
import { parseVectorViewBox } from './pathEditing';

export function VectorGraphic({
  layer,
  progress = 1,
  fallbackColor,
}: {
  layer: StageLayer;
  progress?: number;
  fallbackColor?: string;
}) {
  const id = `vector-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const box = parseVectorViewBox(layer.vectorViewBox);
  return (
    <svg
      data-vector-graphic="true"
      viewBox={layer.vectorViewBox}
      preserveAspectRatio="none"
      style={{
        display: 'block',
        width: '100%',
        height: 'auto',
        aspectRatio: `${box.width} / ${box.height * layer.heightScale}`,
        overflow: 'visible',
      }}
      role="img"
      aria-label={layer.name}
      dangerouslySetInnerHTML={{ __html: vectorSvgMarkup(layer, progress, id, fallbackColor) }}
    />
  );
}
