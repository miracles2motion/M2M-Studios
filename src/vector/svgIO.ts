import svgpath from 'svgpath';
import {
  resolvePixelDimensions,
  stageLayerSchema,
  vectorPaintSchema,
  type MotionDoc,
  type StageLayer,
  type VectorPaint,
} from '../types/motionDoc';
import { assertVectorPath, isSafeVectorColor } from './pathValidation';
import { createVectorGeometry, parseVectorViewBox } from './pathEditing';
import { escapeSvg, vectorSvgMarkup } from './vectorRendering';
import { resolveVectorSymbol, vectorLayerMatrix } from './vectorScene';

export function exportVectorSvg(doc: MotionDoc, beatId: string, ids: string[] = []): string {
  const beat = doc.beats.find((b) => b.id === beatId);
  if (!beat) throw new Error('Select a beat before exporting vectors.');
  const layers = beat.layers.filter(
    (layer) => layer.kind === 'vector' && (!ids.length || ids.includes(layer.id))
  );
  if (!layers.length)
    throw new Error('Select vectors, or deselect everything to export all vectors in this beat.');
  const dims = resolvePixelDimensions(doc.format.aspectRatio, doc.format.resolutionTier);
  const content = layers
    .map((source, i) => {
      const layer = resolveVectorSymbol(doc, source);
      return `<g transform="matrix(${vectorLayerMatrix(layer, doc).join(' ')})" opacity="${layer.opacity}"><title>${escapeSvg(layer.name)}</title><metadata data-m2m-vector="true">${escapeSvg(JSON.stringify(layer))}</metadata>${vectorSvgMarkup(layer, 1, `m2-export-${i}`, doc.brandKit.accent)}</g>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${dims.width}" height="${dims.height}" viewBox="0 0 ${dims.width} ${dims.height}"><title>${escapeSvg(doc.title)}</title>${content}</svg>`;
}

let importSequence = 0;
export function importVectorSvg(source: string, doc: MotionDoc): StageLayer[] {
  if (source.length > 1000000 || /<!DOCTYPE|<!ENTITY/i.test(source))
    throw new Error('SVG must be under 1 MB and cannot contain document types or entities.');
  const xml = new DOMParser().parseFromString(source, 'image/svg+xml');
  if (xml.querySelector('parsererror') || xml.documentElement.localName !== 'svg')
    throw new Error('This file is not valid SVG.');
  const allowed = new Set([
    'svg',
    'g',
    'path',
    'rect',
    'circle',
    'ellipse',
    'line',
    'polygon',
    'polyline',
    'defs',
    'linearGradient',
    'radialGradient',
    'stop',
    'clipPath',
    'mask',
    'metadata',
    'title',
    'desc',
  ]);
  for (const node of xml.querySelectorAll('*')) {
    if (!allowed.has(node.localName))
      throw new Error(
        `Unsupported SVG element: ${node.localName}. Expand text, references, images, and effects to paths first.`
      );
    for (const attribute of node.attributes)
      if (
        /^on/i.test(attribute.name) ||
        /href/i.test(attribute.name) ||
        (/(?:javascript:|https?:|data:|@import)/i.test(attribute.value) &&
          !attribute.name.startsWith('xmlns'))
      )
        throw new Error(
          'Active content and external resources are not allowed in vector SVG imports.'
        );
  }
  const prefix = `svg-${Date.now().toString(36)}-${++importSequence}`;
  const metadata = [...xml.querySelectorAll('metadata[data-m2m-vector="true"]')];
  if (metadata.length) {
    if (metadata.length > 200) throw new Error('Import at most 200 vector layers at once.');
    const parsed = metadata.map((node, i) =>
      stageLayerSchema.parse({
        ...JSON.parse(node.textContent ?? '{}'),
        id: `${prefix}-${i}`,
        kind: 'vector',
      })
    );
    const masters = new Map(
      [
        ...new Set(
          parsed.map((layer) => layer.vectorSymbolId).filter((id): id is string => Boolean(id))
        ),
      ].map((id, i) => [id, `${prefix}-symbol-${i}`])
    );
    const groups = new Map(
      [
        ...new Set(parsed.map((layer) => layer.groupId).filter((id): id is string => Boolean(id))),
      ].map((id, i) => [id, `${prefix}-group-${i}`])
    );
    return parsed.map((layer) =>
      stageLayerSchema.parse({
        ...layer,
        groupId: layer.groupId ? groups.get(layer.groupId) : undefined,
        vectorSymbolId: layer.vectorSymbolId ? masters.get(layer.vectorSymbolId) : undefined,
        vectorSymbolSourceId: layer.vectorSymbolSourceId
          ? masters.get(layer.vectorSymbolSourceId)
          : undefined,
        vectorSourceIds: [],
      })
    );
  }
  const root = xml.documentElement;
  const box = parseVectorViewBox(
    root.getAttribute('viewBox') ??
      `0 0 ${parseFloat(root.getAttribute('width') ?? '100')} ${parseFloat(root.getAttribute('height') ?? '100')}`
  );
  const viewBox = `${box.minX} ${box.minY} ${box.width} ${box.height}`;
  const byId = new Map([...xml.querySelectorAll('[id]')].map((node) => [node.id, node]));
  const number = (node: Element, key: string, fallback = 0) => {
    const value = node.getAttribute(key);
    const n = value === null ? fallback : Number(value);
    if (!Number.isFinite(n) || Math.abs(n) > 1e6) throw new Error(`Invalid SVG ${key}.`);
    return n;
  };
  const pathFor = (node: Element): string => {
    const n = (key: string, fallback = 0) => number(node, key, fallback);
    let data = '';
    if (node.localName === 'path') data = node.getAttribute('d') ?? '';
    if (node.localName === 'line') data = `M ${n('x1')} ${n('y1')} L ${n('x2')} ${n('y2')}`;
    if (node.localName === 'rect') {
      const x = n('x'),
        y = n('y'),
        w = n('width'),
        h = n('height'),
        r = Math.min(n('rx', n('ry')), w / 2, h / 2);
      data = `M ${x + r} ${y} H ${x + w - r} Q ${x + w} ${y} ${x + w} ${y + r} V ${y + h - r} Q ${x + w} ${y + h} ${x + w - r} ${y + h} H ${x + r} Q ${x} ${y + h} ${x} ${y + h - r} V ${y + r} Q ${x} ${y} ${x + r} ${y} Z`;
    }
    if (node.localName === 'circle' || node.localName === 'ellipse') {
      const x = n('cx'),
        y = n('cy'),
        rx = n(node.localName === 'circle' ? 'r' : 'rx'),
        ry = n(node.localName === 'circle' ? 'r' : 'ry');
      data = `M ${x - rx} ${y} A ${rx} ${ry} 0 1 0 ${x + rx} ${y} A ${rx} ${ry} 0 1 0 ${x - rx} ${y} Z`;
    }
    if (node.localName === 'polygon' || node.localName === 'polyline') {
      const p = (node.getAttribute('points') ?? '')
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      if (p.length % 2 || !p.every(Number.isFinite))
        throw new Error('Invalid polygon coordinates.');
      data = p.length
        ? `M ${Array.from({ length: p.length / 2 }, (_, i) => `${p[i * 2]} ${p[i * 2 + 1]}`).join(' L ')}${node.localName === 'polygon' ? ' Z' : ''}`
        : '';
    }
    assertVectorPath(data);
    return data;
  };
  const styleOf = (node: Element, inherited: Record<string, string>): Record<string, string> => {
    const style = { ...inherited };
    for (const attr of node.attributes)
      if (
        [
          'fill',
          'stroke',
          'fill-opacity',
          'stroke-opacity',
          'stroke-width',
          'stroke-linecap',
          'stroke-linejoin',
          'stroke-miterlimit',
          'stroke-dasharray',
          'stroke-dashoffset',
          'fill-rule',
          'clip-path',
          'mask',
          'display',
          'visibility',
          'color',
        ].includes(attr.name)
      )
        style[attr.name] = attr.value;
    for (const part of (node.getAttribute('style') ?? '').split(';')) {
      const colon = part.indexOf(':');
      if (colon > 0) style[part.slice(0, colon).trim()] = part.slice(colon + 1).trim();
    }
    if (style.filter || (style['mix-blend-mode'] && style['mix-blend-mode'] !== 'normal'))
      throw new Error('Expand SVG filters and blend effects before importing.');
    return style;
  };
  const paintFor = (
    value: string,
    opacity: number,
    bounds: paper.Rectangle,
    transform: string
  ): VectorPaint => {
    const reference = value.match(/^url\(#([^\s)]+)\)$/);
    if (!reference) {
      if (!isSafeVectorColor(value))
        throw new Error('SVG paint must be a color or a local gradient.');
      return vectorPaintSchema.parse({
        kind: value === 'none' ? 'none' : 'solid',
        color: value,
        opacity,
      });
    }
    const gradient = byId.get(reference[1]);
    if (!gradient || !['linearGradient', 'radialGradient'].includes(gradient.localName))
      throw new Error('Missing or unsupported SVG gradient.');
    const objectUnits = gradient.getAttribute('gradientUnits') !== 'userSpaceOnUse';
    const coordinate = (key: string, fallback: number, axis: 'x' | 'y') => {
      const value = gradient.getAttribute(key);
      const n = value === null ? fallback : parseFloat(value) / (value.endsWith('%') ? 100 : 1);
      if (!Number.isFinite(n)) throw new Error('Invalid gradient coordinate.');
      return objectUnits
        ? axis === 'x'
          ? bounds.x + n * bounds.width
          : bounds.y + n * bounds.height
        : n;
    };
    const radial = gradient.localName === 'radialGradient';
    let points = `M ${coordinate(radial ? 'cx' : 'x1', radial ? 0.5 : 0, 'x')} ${coordinate(radial ? 'cy' : 'y1', radial ? 0.5 : 0, 'y')} L ${coordinate(radial ? 'cx' : 'x2', radial ? 0.5 : 1, 'x') + (radial ? coordinate('r', 0.5, 'x') - (objectUnits ? bounds.x : 0) : 0)} ${coordinate(radial ? 'cy' : 'y2', radial ? 0.5 : 0, 'y')}`;
    points = svgpath(points)
      .transform(`${transform} ${gradient.getAttribute('gradientTransform') ?? ''}`)
      .abs()
      .toString();
    const transformed = createVectorGeometry(points).children[0] as paper.Path;
    const stops = [...gradient.children]
      .filter((node) => node.localName === 'stop')
      .map((node) => {
        const style = styleOf(node, {});
        const offset = node.getAttribute('offset') ?? '0';
        return {
          offset: parseFloat(offset) / (offset.endsWith('%') ? 100 : 1),
          color: style['stop-color'] ?? node.getAttribute('stop-color') ?? '#000000',
          opacity: Number(style['stop-opacity'] ?? node.getAttribute('stop-opacity') ?? 1),
        };
      });
    return vectorPaintSchema.parse({
      kind: radial ? 'radialGradient' : 'linearGradient',
      color: stops[0]?.color ?? '#000000',
      secondaryColor: stops.at(-1)?.color ?? '#000000',
      opacity,
      stops,
      startX: (transformed.firstSegment.point.x - box.minX) / box.width,
      startY: (transformed.firstSegment.point.y - box.minY) / box.height,
      endX: (transformed.lastSegment.point.x - box.minX) / box.width,
      endY: (transformed.lastSegment.point.y - box.minY) / box.height,
    });
  };
  const layers: StageLayer[] = [];
  let groupSeq = 0;
  const walk = (
    node: Element,
    inherited: Record<string, string>,
    parentTransform: string,
    opacity: number,
    depth: number,
    currentGroupId?: string
  ) => {
    if (depth > 16) throw new Error('SVG nesting exceeds the 16-level limit.');
    if (['defs', 'metadata', 'title', 'desc'].includes(node.localName)) return;
    const style = styleOf(node, inherited);
    if (style.display === 'none' || style.visibility === 'hidden') return;
    const transform = `${parentTransform} ${node.getAttribute('transform') ?? ''}`.trim();
    const alpha = opacity * number(node, 'opacity', 1);
    if (node.localName === 'svg' || node.localName === 'g') {
      const nextGroupId =
        node.localName === 'g'
          ? currentGroupId ?? `${prefix}-g-${++groupSeq}`
          : currentGroupId;
      for (const child of node.children) walk(child, style, transform, alpha, depth + 1, nextGroupId);
      return;
    }
    if (layers.length >= 200) throw new Error('Import at most 200 vector layers at once.');
    const original = pathFor(node);
    if (!original) return;
    const path = svgpath(original).transform(transform).abs().round(4).toString();
    assertVectorPath(path);
    const bounds = createVectorGeometry(original).bounds;
    const init: Partial<StageLayer> = {
      vectorPrimitive: 'path',
      vectorPathData: path,
      vectorViewBox: viewBox,
      vectorFill: paintFor(
        style.fill ?? '#000000',
        Number(style['fill-opacity'] ?? 1),
        bounds,
        transform
      ),
      vectorStroke: paintFor(
        style.stroke ?? 'none',
        Number(style['stroke-opacity'] ?? 1),
        bounds,
        transform
      ),
      vectorStrokeWidth: Number(style['stroke-width'] ?? 1),
      vectorStrokeLinecap: (style['stroke-linecap'] as StageLayer['vectorStrokeLinecap']) ?? 'butt',
      vectorStrokeLinejoin:
        (style['stroke-linejoin'] as StageLayer['vectorStrokeLinejoin']) ?? 'miter',
      vectorMiterLimit: Number(style['stroke-miterlimit'] ?? 10),
      vectorDashArray:
        style['stroke-dasharray'] === 'none' ? '' : (style['stroke-dasharray'] ?? ''),
      vectorDashOffset: Number(style['stroke-dashoffset'] ?? 0),
      vectorFillRule: style['fill-rule'] === 'nonzero' ? 'nonzero' : 'evenodd',
    };
    const maskRef = (style['clip-path'] ?? style.mask)?.match(/^url\(#([^\s)]+)\)$/);
    if (maskRef) {
      const mask = byId.get(maskRef[1]);
      const children = mask ? [...mask.children].filter((child) => pathFor(child)) : [];
      if (!mask || children.length !== 1)
        throw new Error('Import masks as one expanded path, or use an M2 Vector SVG export.');
      init.vectorClipPathData = svgpath(pathFor(children[0])).transform(transform).toString();
      init.vectorMaskMode =
        mask.localName === 'clipPath'
          ? 'clip'
          : (mask.getAttribute('mask-type') ?? '').includes('alpha')
            ? 'alpha'
            : 'luminance';
      init.vectorMaskPaint = paintFor(
        children[0].getAttribute('fill') ?? '#FFFFFF',
        number(children[0], 'opacity', 1),
        bounds,
        transform
      );
    }
    layers.push(
      stageLayerSchema.parse({
        id: `${prefix}-${layers.length}`,
        kind: 'vector',
        name: (node.id || `Imported ${node.localName}`).slice(0, 60),
        x: 50,
        y: 50,
        widthPct: 64,
        opacity: alpha,
        entrance: 'none',
        ...(currentGroupId ? { groupId: currentGroupId } : {}),
        ...init,
      })
    );
  };
  walk(root, {}, '', 1, 0, undefined);
  if (!layers.length) throw new Error('No editable vector geometry was found.');
  void doc;
  return layers;
}
