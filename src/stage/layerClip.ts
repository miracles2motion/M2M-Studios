import type { StageLayer } from '../types/motionDoc';
import { parseVectorViewBox } from '../vector/pathEditing';

export function layerCornerRadius(layer: Pick<StageLayer, 'cornerRadiusPx' | 'glassmorphic'>): number {
  return Math.max(0, Math.min(256, layer.cornerRadiusPx ?? layer.glassmorphic?.cornerRadius ?? 0));
}

/** The same vector mask path is used by Stage CSS and Canvas export. The SVG viewBox scales to the layer box. */
export function layerMaskSvg(layer: Pick<StageLayer, 'clipContent' | 'vectorClipPathData' | 'vectorMaskMode' | 'vectorMaskOpacity' | 'vectorMaskPaint' | 'vectorFillRule' | 'vectorViewBox'>): string | undefined {
  if (!layer.clipContent || !layer.vectorClipPathData?.trim()) return undefined;
  const box = parseVectorViewBox(layer.vectorViewBox);
  const mode = layer.vectorMaskMode ?? 'none';
  const inverted = mode === 'inverted';
  const opacity = mode === 'clip' || mode === 'none' ? 1 : Math.max(0, Math.min(1, (layer.vectorMaskOpacity ?? 1) * (layer.vectorMaskPaint?.opacity ?? 1) * (mode === 'luminance' ? maskLuminance(layer.vectorMaskPaint?.color ?? '#FFFFFF') : 1)));
  const path = layer.vectorClipPathData.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const outer = `M ${box.minX} ${box.minY} H ${box.minX + box.width} V ${box.minY + box.height} H ${box.minX} Z `;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.minX} ${box.minY} ${box.width} ${box.height}" preserveAspectRatio="none"><path d="${inverted ? outer + path : path}" fill="white" fill-rule="${inverted ? 'evenodd' : layer.vectorFillRule ?? 'evenodd'}" opacity="${opacity}"/></svg>`;
}

export function layerMaskCss(layer: Parameters<typeof layerMaskSvg>[0]): { maskImage?: string; WebkitMaskImage?: string; maskSize?: string; WebkitMaskSize?: string; maskRepeat?: string; WebkitMaskRepeat?: string } {
  const svg = layerMaskSvg(layer);
  if (!svg) return {};
  const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  return { maskImage: url, WebkitMaskImage: url, maskSize: '100% 100%', WebkitMaskSize: '100% 100%', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat' };
}

export function maskLuminance(color: string): number {
  const hex = color.trim().replace('#', '');
  if (!/^(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) return 1;
  const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
  const r = parseInt(full.slice(0, 2), 16) / 255, g = parseInt(full.slice(2, 4), 16) / 255, b = parseInt(full.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Canvas mask mode for the layer frame; a path alone implies clip, preserving the existing vector defaults. */
export function layerMaskMode(layer: Pick<StageLayer, 'vectorMaskMode'>): 'clip' | 'alpha' | 'luminance' | 'inverted' {
  return layer.vectorMaskMode && layer.vectorMaskMode !== 'none' ? layer.vectorMaskMode : 'clip';
}
