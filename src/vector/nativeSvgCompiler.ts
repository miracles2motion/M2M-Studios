import svgpath from 'svgpath';
import { assertVectorPath, isSafeVectorColor } from './pathValidation';

const GEOMETRY = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const STYLE = new Set(['fill', 'stroke', 'stroke-width', 'vector-effect', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'fill-opacity', 'stroke-opacity', 'fill-rule', 'opacity', 'display', 'visibility']);
const numberPattern = '[+-]?(?:\\d*\\.\\d+|\\d+\\.?\\d*)(?:[eE][+-]?\\d+)?';
const numberRe = new RegExp(numberPattern, 'g');
const num = (value: number) => Number(value.toFixed(4));
const p = (x: number, y: number) => `${num(x)} ${num(y)}`;
const finite = (value: string | undefined, fallback = 0) => { const n = value === undefined ? fallback : Number(value); if (!Number.isFinite(n) || Math.abs(n) > 1e6) throw new Error(`Invalid SVG coordinate: ${value}.`); return n; };
const transformError = (value: string) => { if (!value) return; let rest = value; for (const match of value.matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^()]*)\)/gi)) { const name = match[1].toLowerCase(); const values = (match[2].match(numberRe) ?? []).map(Number); const allowed = name === 'matrix' ? [6] : name === 'translate' || name === 'scale' ? [1, 2] : name === 'rotate' ? [1, 3] : [1]; if (!allowed.includes(values.length) || values.some((n) => !Number.isFinite(n) || Math.abs(n) > 1e6) || match[2].replace(numberRe, '').replace(/[\s,]/g, '')) throw new Error(`Invalid SVG ${name} transform.`); rest = rest.replace(match[0], ''); } if (rest.replace(/[\s,]/g, '')) throw new Error('Unsupported SVG transform. Use matrix, translate, scale, rotate, skewX or skewY.'); };
const canonicalTransform = (value: string) => value.replace(/\b(matrix|translate|scale|rotate|skewX|skewY)(?=\s*\()/gi, (name) => name.toLowerCase() === 'skewx' ? 'skewX' : name.toLowerCase() === 'skewy' ? 'skewY' : name.toLowerCase());
/** Geometric mean of the CTM singular values (sqrt(|det|)); uniform scales are exact, rotations do not thicken strokes. */
function transformStrokeScale(transform: string): number {
  if (!transform) return 1;
  const points: number[][] = [];
  svgpath('M0 0L1 0M0 0L0 1').transform(transform).iterate((segment) => { if (segment[0] === 'M' || segment[0] === 'L') points.push([segment[1], segment[2]]); });
  if (points.length !== 4) return 1;
  const [origin, x, , y] = points;
  const a = x[0] - origin[0], b = x[1] - origin[1], c = y[0] - origin[0], d = y[1] - origin[1];
  const scale = Math.sqrt(Math.abs(a * d - b * c));
  return Number.isFinite(scale) ? scale : 1;
}
const decode = (value: string) => value.replace(/&(?:amp|lt|gt|quot|apos|#(\d+)|#x([\da-f]+));/gi, (whole, decimal: string | undefined, hex: string | undefined) => decimal ? String.fromCodePoint(Number(decimal)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" }[whole] ?? whole));

interface Node { tag: string; attrs: Record<string, string>; children: Node[] }

/** Only compiler-generated, same-group children of the replaced SVG root are stale. */
export function staleSvgContourIds<T extends { id: string; groupId?: string; kind?: string; vectorPathData?: string }>(rootId: string, groupId: string | undefined, layers: readonly T[], newIds: ReadonlySet<string>): T[] {
  const group = groupId ?? rootId;
  return layers.filter((item) => item.id !== rootId && item.id.startsWith(`${rootId}-`) && item.groupId === group && item.kind === 'vector' && Boolean(item.vectorPathData) && !newIds.has(item.id));
}

/** Bounded geometric SVG parser; no DOM, network, scripts, effects or sandbox required. */
function parseSvg(source: string): Node {
  if (source.length > 96000 || /<!|<\?|&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/i.test(source)) throw new Error('SVG must be bounded (96,000 characters) and cannot contain entities, declarations or processing instructions.');
  const stack: Node[] = []; let root: Node | undefined; let end = 0; let count = 0;
  const tagRe = /<\s*(\/?)\s*([a-z][\w:-]*)\b([^>]*?)\s*(\/?)>|<!--[^]*?-->/gi;
  for (const match of source.matchAll(tagRe)) {
    if (source.slice(end, match.index).trim() && !source.slice(end, match.index).trim().startsWith('<!--')) throw new Error('SVG text is not supported; expand text to paths.');
    end = match.index! + match[0].length;
    if (match[0].startsWith('<!--')) continue;
    const [, closing, rawTag, body, self] = match; const tag = rawTag.toLowerCase();
    if (!['svg', 'g', ...GEOMETRY].includes(tag)) throw new Error(`Unsupported SVG element: ${tag}. Expand it to geometric paths.`);
    if (closing) { if (stack.pop()?.tag !== tag || self) throw new Error('Unbalanced SVG tags.'); continue; }
    if (++count > 200 || stack.length >= 16) throw new Error('SVG supports at most 200 elements and 16 nested groups.');
    if (!root && tag !== 'svg') throw new Error('SVG must start with <svg viewBox="…">.');
    if (root && tag === 'svg') throw new Error('Nested SVG roots are not supported; use <g>.');
    const attrs: Record<string, string> = {}; let offset = 0;
    const attrRe = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    for (const attr of body.matchAll(attrRe)) {
      if (body.slice(offset, attr.index).trim()) throw new Error('Invalid SVG attribute syntax.');
      offset = attr.index! + attr[0].length;
      const key = attr[1].toLowerCase(); const value = decode(attr[2] ?? attr[3] ?? '');
      if (/^on|href|src|style|filter|clip-path|mask/.test(key) && key !== 'style' || /(?:javascript:|https?:|data:|url\s*\(|@import)/i.test(value) && key !== 'xmlns') throw new Error('SVG cannot contain active content, links or external paint.');
      attrs[key] = value;
    }
    if (body.slice(offset).trim()) throw new Error('Invalid SVG attribute syntax.');
    const node = { tag, attrs, children: [] };
    if (stack.length) stack[stack.length - 1].children.push(node); else if (root) throw new Error('Only one SVG root is allowed.'); else root = node;
    if (!self) stack.push(node);
  }
  if (source.slice(end).trim() || stack.length || !root) throw new Error('Unbalanced or empty SVG.');
  if (!root.attrs.viewbox) throw new Error('SVG requires a bounded viewBox: minX minY width height.');
  const box = root.attrs.viewbox.trim().split(/[\s,]+/).map(Number);
  if (box.length !== 4 || box.some((n) => !Number.isFinite(n) || Math.abs(n) > 1e6) || box[2] <= 0 || box[3] <= 0) throw new Error('SVG viewBox needs four finite values and positive width/height.');
  return root;
}

function pathFor(node: Node): string {
  const a = node.attrs; const x = finite(a.x), y = finite(a.y), w = finite(a.width), h = finite(a.height);
  if (node.tag === 'path') return a.d ?? '';
  if (node.tag === 'line') return `M ${p(finite(a.x1), finite(a.y1))} L ${p(finite(a.x2), finite(a.y2))}`;
  if (node.tag === 'rect') {
    if (w < 0 || h < 0) throw new Error('SVG rect width/height cannot be negative.');
    const rx = Math.min(Math.max(0, finite(a.rx, finite(a.ry))), w / 2), ry = Math.min(Math.max(0, finite(a.ry, finite(a.rx))), h / 2);
    if (!rx || !ry) return `M ${p(x, y)} H ${num(x + w)} V ${num(y + h)} H ${num(x)} Z`;
    return `M ${p(x + rx, y)} H ${num(x + w - rx)} A ${p(rx, ry)} 0 0 1 ${p(x + w, y + ry)} V ${num(y + h - ry)} A ${p(rx, ry)} 0 0 1 ${p(x + w - rx, y + h)} H ${num(x + rx)} A ${p(rx, ry)} 0 0 1 ${p(x, y + h - ry)} V ${num(y + ry)} A ${p(rx, ry)} 0 0 1 ${p(x + rx, y)} Z`;
  }
  if (node.tag === 'circle' || node.tag === 'ellipse') {
    const cx = finite(a.cx), cy = finite(a.cy), rx = finite(node.tag === 'circle' ? a.r : a.rx), ry = finite(node.tag === 'circle' ? a.r : a.ry);
    if (rx <= 0 || ry <= 0) return '';
    return `M ${p(cx - rx, cy)} A ${p(rx, ry)} 0 1 0 ${p(cx + rx, cy)} A ${p(rx, ry)} 0 1 0 ${p(cx - rx, cy)} Z`;
  }
  if (node.tag === 'polyline' || node.tag === 'polygon') {
    const raw = a.points ?? ''; const clean = raw.replace(numberRe, '').replace(/[\s,]/g, '');
    if (clean) throw new Error('Invalid SVG polygon coordinates.');
    const values = (raw.match(numberRe) ?? []).map(Number);
    if (values.length % 2 || values.length > 4096 || values.some((n) => !Number.isFinite(n) || Math.abs(n) > 1e6)) throw new Error('Invalid or over-budget SVG polygon coordinates.');
    if (values.length < 4) return '';
    return `M ${Array.from({ length: values.length / 2 }, (_, i) => p(values[i * 2], values[i * 2 + 1])).join(' L ')}${node.tag === 'polygon' ? ' Z' : ''}`;
  }
  return '';
}

const styleOf = (node: Node, inherited: Record<string, string>) => {
  const style = { ...inherited }; delete style.opacity;
  for (const [key, value] of Object.entries(node.attrs)) if (STYLE.has(key)) style[key] = value;
  for (const part of (node.attrs.style ?? '').split(';')) {
    const index = part.indexOf(':'); if (index < 0) continue;
    const key = part.slice(0, index).trim().toLowerCase(), value = part.slice(index + 1).trim();
    if (!STYLE.has(key)) throw new Error(`Unsupported SVG style: ${key}.`);
    style[key] = value;
  }
  if (style['vector-effect'] === 'inherit') { if (inherited['vector-effect']) style['vector-effect'] = inherited['vector-effect']; else delete style['vector-effect']; }
  if (style['vector-effect'] !== undefined && !['none', 'non-scaling-stroke'].includes(style['vector-effect'])) throw new Error('SVG vector-effect must be none or non-scaling-stroke.');
  return style;
};

function paint(value: string | undefined, opacity: number): Record<string, unknown> | undefined {
  if (value === undefined) return undefined;
  if (value === 'none') return { kind: 'none' };
  if (!isSafeVectorColor(value)) throw new Error('SVG paint must be a literal CSS color; external paint is not supported.');
  return { kind: 'solid', color: value, opacity: Math.min(1, Math.max(0, opacity)) };
}

export function compileNativeSvgLayer(layer: Record<string, unknown>, notes?: string[]): Record<string, unknown>[] {
  const source = layer.svg;
  if (typeof source !== 'string' || !source.trim()) throw new Error('SVG must be a bounded inline string with a viewBox.');
  const root = parseSvg(source.trim()); const viewBox = root.attrs.viewbox.trim();
  const group = typeof layer.groupId === 'string' && layer.groupId.trim() ? layer.groupId : String(layer.id ?? 'svg');
  const layers: Record<string, unknown>[] = [];
  const rawFill = layer.vectorFill && typeof layer.vectorFill === 'object' ? layer.vectorFill as Record<string, unknown> : undefined;
  const rawStroke = layer.vectorStroke && typeof layer.vectorStroke === 'object' ? layer.vectorStroke as Record<string, unknown> : undefined;
  const paletteStroke = typeof layer.customColor === 'string' && /^#[0-9a-f]{3,8}$/i.test(layer.customColor) ? layer.customColor : 'var(--m2m-accent)';
  const baseStyle: Record<string, string> = {};
  if (typeof layer.vectorFill === 'string') baseStyle.fill = layer.vectorFill;
  if (typeof layer.vectorStroke === 'string') baseStyle.stroke = layer.vectorStroke;
  if (typeof layer.vectorStrokeWidth === 'number') baseStyle['stroke-width'] = String(layer.vectorStrokeWidth);
  if (layer.vectorNonScalingStroke === true) baseStyle['vector-effect'] = 'non-scaling-stroke';
  if (layer.vectorNonScalingStroke === false) baseStyle['vector-effect'] = 'none';
  const walk = (node: Node, inherited: Record<string, string>, transform: string, opacity: number, parent: string[]) => {
    const style = styleOf(node, inherited); const combined = canonicalTransform(`${transform} ${node.attrs.transform ?? ''}`.trim());
    if (combined && /[^\w.,+\-\s()]/.test(combined)) throw new Error('Unsupported SVG transform syntax.');
    transformError(combined);
    const alpha = opacity * Math.min(1, Math.max(0, finite(style.opacity, 1)));
    const ids = node.tag === 'g' && node.attrs.id ? [...parent, node.attrs.id] : parent;
    if (style.display === 'none' || style.visibility === 'hidden') return;
    if (node.tag === 'g' || node.tag === 'svg') { for (const child of node.children) walk(child, style, combined, alpha, ids); return; }
    const original = pathFor(node); if (!original) return;
    assertVectorPath(original);
    const data = combined ? svgpath(original).transform(combined).abs().round(4).toString() : original;
    assertVectorPath(data);
    const index = layers.length + 1; const baseId = String(layer.id ?? 'svg');
    const ownId = node.attrs.id?.replace(/[^\w.-]+/g, '-').slice(0, 48);
    const proposed = index === 1 ? baseId : `${baseId}-${ownId ?? index}`.slice(0, 120);
    let id = proposed; let suffix = 2; while (layers.some((item) => item.id === id)) id = `${proposed.slice(0, 110)}-${suffix++}`;
    const dash = style['stroke-dasharray'];
    const nonScaling = style['vector-effect'] === 'non-scaling-stroke';
    const strokeScale = nonScaling ? 1 : transformStrokeScale(combined);
    const scaledDash = dash && dash !== 'none' ? (dash.match(numberRe) ?? []).map((part) => num(Number(part) * strokeScale)).join(' ') : dash;
    if (dash && dash !== 'none' && (dash.length > 80 || dash.replace(numberRe, '').replace(/[\s,]/g, '') || (dash.match(numberRe) ?? []).some((part) => Number(part) < 0))) throw new Error('SVG stroke-dasharray must be a bounded list of non-negative numbers.');
    const resolvePaint = (key: 'fill' | 'stroke', raw: Record<string, unknown> | undefined, fallback: Record<string, unknown>) => {
      if (style[key] !== undefined) return paint(style[key], finite(style[`${key}-opacity`], 1))!;
      if (raw) return style[`${key}-opacity`] === undefined ? raw : { ...raw, opacity: (typeof raw.opacity === 'number' ? raw.opacity : 1) * finite(style[`${key}-opacity`], 1) };
      return style[`${key}-opacity`] === undefined ? fallback : { ...fallback, opacity: finite(style[`${key}-opacity`], 1) };
    };
    const thin = /line|rule|divider|hairline|bar|underline|arrow|connector|rail|curve|path/i.test(`${layer.id ?? ''} ${layer.name ?? ''}`) || node.tag === 'line' || node.tag === 'polyline';
    const fill = resolvePaint('fill', rawFill, thin ? { kind: 'none' } : { kind: 'solid', color: '#000000' });
    const stroke = resolvePaint('stroke', rawStroke, thin ? { kind: 'solid', color: paletteStroke } : { kind: 'none' });
    const rest = { ...layer }; delete rest.svg; delete rest.vectorFill; delete rest.vectorStroke; delete rest.vectorStrokeWidth; delete rest.vectorPathData; delete rest.vectorSymbolId; delete rest.vectorSymbolSourceId; delete rest.vectorMacro; delete rest.vectorMacroParams; delete rest.vectorNonScalingStroke;
    const linecap = style['stroke-linecap'] ?? layer.vectorStrokeLinecap; const linejoin = style['stroke-linejoin'] ?? layer.vectorStrokeLinejoin;
    const fillRule = style['fill-rule'] ?? layer.vectorFillRule;
    layers.push({ ...rest, id, kind: 'vector', name: (node.attrs.id || [layer.name, ...ids, node.tag].filter(Boolean).join(' / ') || `SVG ${node.tag}`).slice(0, 60), groupId: group.slice(0, 64), vectorPrimitive: 'path', vectorPathData: data, vectorViewBox: viewBox, heightScale: typeof layer.heightScale === 'number' ? layer.heightScale : 1, vectorFill: fill, vectorStroke: stroke, vectorStrokeWidth: Math.min(1000000, Math.max(0, finite(style['stroke-width'], typeof layer.vectorStrokeWidth === 'number' ? layer.vectorStrokeWidth : 1) * strokeScale)), ...(style['vector-effect'] === 'non-scaling-stroke' || style['vector-effect'] === 'none' ? { vectorNonScalingStroke: nonScaling } : {}), vectorStrokeLinecap: linecap === 'butt' || linecap === 'round' || linecap === 'square' ? linecap : 'butt', vectorStrokeLinejoin: linejoin === 'miter' || linejoin === 'round' || linejoin === 'bevel' ? linejoin : 'miter', vectorMiterLimit: style['stroke-miterlimit'] ? Math.min(100, Math.max(1, finite(style['stroke-miterlimit'], 4))) : typeof layer.vectorMiterLimit === 'number' ? layer.vectorMiterLimit : 4, ...(dash ? { vectorDashArray: dash === 'none' ? '' : scaledDash } : {}), ...(style['stroke-dashoffset'] ? { vectorDashOffset: Math.min(10000, Math.max(-10000, finite(style['stroke-dashoffset']) * strokeScale)) } : {}), vectorFillRule: fillRule === 'nonzero' || fillRule === 'evenodd' ? fillRule : 'nonzero', opacity: (typeof layer.opacity === 'number' ? layer.opacity : 1) * alpha });
  };
  walk(root, baseStyle, '', 1, []);
  if (!layers.length) throw new Error('SVG needs at least one visible geometric path.');
  notes?.push(`Auto-healed: compiled ${layers.length} SVG contour(s) to editable native vector paths (${viewBox}); layer motion and group were preserved.`);
  return layers;
}
