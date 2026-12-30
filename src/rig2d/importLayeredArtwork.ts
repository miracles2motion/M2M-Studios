import type {
  MeshRig2d,
  Rig2dPart,
  Rig2dRotationDeformer,
  Rig2dVectorPartLayer,
  VectorPaint,
} from '../types/motionDoc';
import { flattenPathData } from '../stage/lighting2d/lighting2dEval';

/**
 * v0.16.1 (Living 2.5D Phase 2): layered-artwork importers.
 * `importLayeredSvgToRig2d` turns an SVG with named `<g id>` groups into
 * meshRig2d parts (document order = draw order), applying the spec's
 * auto-rig heuristics: iris groups clip to their sclera, `*_closed` eye
 * groups become blink visibility swaps at eyeBlink >= 0.82, and
 * `earring_*` / `hair_front_*` groups gain pivot rotation deformers fed
 * by a physics2d pendulum chain. `importPngStackToRig2d` alpha-trims a
 * PNG layer stack into imageUrl parts. Pure string/buffer math — no DOM,
 * so the MCP server and the studio run the identical code.
 */

export interface LayeredSvgImportResult {
  meshRig2d: MeshRig2d;
  warnings: string[];
}

export interface PngStackLayerInput {
  id: string;
  width: number;
  height: number;
  /** RGBA pixels, row-major (alpha-trim source). */
  rgba: Uint8ClampedArray | Uint8Array;
  /** Image source stored on the part (data URL or binaryAssets path). */
  imageUrl: string;
}

const NUM = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)';

function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`).exec(tag) ?? new RegExp(`\\b${name}\\s*=\\s*'([^']*)'`).exec(tag);
  return m?.[1];
}

function numAttr(tag: string, name: string, fallback = 0): number {
  const v = attr(tag, name);
  const n = v === undefined ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  return `M ${cx - rx} ${cy} a ${rx} ${ry} 0 1 0 ${2 * rx} 0 a ${rx} ${ry} 0 1 0 ${-2 * rx} 0 Z`;
}

function solidPaint(color: string, opacity = 1): VectorPaint {
  return { kind: 'solid', color, opacity, secondaryColor: color, angleDeg: 0 };
}
function nonePaint(): VectorPaint {
  return { kind: 'none', color: 'none', opacity: 1, secondaryColor: 'none', angleDeg: 0 };
}

function paintFromAttrs(tag: string, kind: 'fill' | 'stroke', warnings: string[]): VectorPaint | undefined {
  const raw = attr(tag, kind)?.trim();
  const style = attr(tag, 'style') ?? '';
  const styleMatch = new RegExp(`(?:^|;)\\s*${kind}\\s*:\\s*([^;]+)`).exec(style);
  const value = (styleMatch?.[1] ?? raw ?? '').trim();
  if (kind === 'stroke' && !value) return undefined;
  if (value === '') return kind === 'fill' ? solidPaint('#000000') : undefined;
  if (value === 'none' || value === 'transparent') return nonePaint();
  if (value.startsWith('url(')) {
    warnings.push(`paint value "${value}" (${kind}) is a reference — imported as none`);
    return nonePaint();
  }
  const hex = /^#([0-9A-Fa-f]{6})$/.exec(value);
  if (hex) return solidPaint(`#${hex[1].toUpperCase()}`);
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)$/.exec(value);
  if (rgb) {
    const toHex = (n: string) => Number(n).toString(16).padStart(2, '0').toUpperCase();
    return solidPaint(`#${toHex(rgb[1])}${toHex(rgb[2])}${toHex(rgb[3])}`, rgb[4] !== undefined ? Math.min(1, Math.max(0, Number(rgb[4]))) : 1);
  }
  warnings.push(`unrecognized ${kind} value "${value}" — imported as none`);
  return nonePaint();
}

function shapeToLayer(tag: string, warnings: string[]): Rig2dVectorPartLayer | null {
  const name = /^<([a-zA-Z]+)/.exec(tag)?.[1].toLowerCase();
  let pathData: string | null = null;
  if (name === 'path') {
    pathData = attr(tag, 'd') ?? null;
  } else if (name === 'ellipse') {
    pathData = ellipsePath(numAttr(tag, 'cx'), numAttr(tag, 'cy'), numAttr(tag, 'rx', 1), numAttr(tag, 'ry', 1));
  } else if (name === 'circle') {
    const r = numAttr(tag, 'r', 1);
    pathData = ellipsePath(numAttr(tag, 'cx'), numAttr(tag, 'cy'), r, r);
  } else if (name === 'rect') {
    const x = numAttr(tag, 'x'); const y = numAttr(tag, 'y');
    const w = numAttr(tag, 'width', 1); const h = numAttr(tag, 'height', 1);
    pathData = `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`;
  } else if (name === 'polygon' || name === 'polyline') {
    const pts = (attr(tag, 'points') ?? '').match(new RegExp(NUM, 'g')) ?? [];
    if (pts.length >= 4) {
      const pairs: string[] = [];
      for (let i = 0; i + 1 < pts.length; i += 2) pairs.push(`${pts[i]} ${pts[i + 1]}`);
      pathData = `M ${pairs.join(' L ')}${name === 'polygon' ? ' Z' : ''}`;
    }
  } else if (name === 'line') {
    pathData = `M ${numAttr(tag, 'x1')} ${numAttr(tag, 'y1')} L ${numAttr(tag, 'x2')} ${numAttr(tag, 'y2')}`;
  }
  if (!pathData) return null;
  const fill = paintFromAttrs(tag, 'fill', warnings) ?? solidPaint('#000000');
  const stroke = paintFromAttrs(tag, 'stroke', warnings);
  return {
    pathData,
    fill,
    stroke,
    strokeWidth: stroke ? Math.max(0, numAttr(tag, 'stroke-width', 1)) : 0,
    fillRule: 'evenodd',
    blurPx: 0,
    opacity: 1,
  };
}

function pathBounds(paths: readonly string[]): [number, number, number, number] {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const p of paths) {
    for (const pt of flattenPathData(p)) {
      minX = Math.min(minX, pt.x); maxX = Math.max(maxX, pt.x);
      minY = Math.min(minY, pt.y); maxY = Math.max(maxY, pt.y);
    }
  }
  if (!Number.isFinite(minX)) return [0, 0, 1, 1];
  return [minX, minY, Math.max(0.01, maxX - minX), Math.max(0.01, maxY - minY)];
}

interface ParsedGroup {
  id: string;
  inner: string;
}

function parseGroups(svg: string, warnings: string[]): ParsedGroup[] {
  const groups: ParsedGroup[] = [];
  const gRe = /<g\b([^>]*)>([\s\S]*?)<\/g>/g;
  let m: RegExpExecArray | null;
  const seen = new Set<string>();
  while ((m = gRe.exec(svg)) !== null) {
    const id = attr(m[1], 'id');
    if (!id) continue;
    // Nested groups: the innermost content also appears in outer matches;
    // keep the deepest (last) occurrence per id so shapes aren't duplicated.
    if (seen.has(id)) continue;
    seen.add(id);
    groups.push({ id, inner: m[2] });
  }
  // Top-level shapes with ids (outside any <g>) become their own parts.
  const withoutGroups = svg.replace(/<g\b[\s\S]*?<\/g>/g, '');
  const shapeRe = /<(path|circle|ellipse|rect|polygon|polyline|line)\b[^>]*\bid="([^"]+)"[^>]*\/?>/g;
  let sm: RegExpExecArray | null;
  while ((sm = shapeRe.exec(withoutGroups)) !== null) {
    if (seen.has(sm[2])) continue;
    seen.add(sm[2]);
    groups.push({ id: sm[2], inner: sm[0] });
  }
  if (groups.length === 0) warnings.push('no named <g id> groups or id-bearing shapes found — imported as a single part');
  return groups;
}

function sideOf(id: string): 'L' | 'R' | null {
  const lower = id.toLowerCase();
  if (/[_-]l\b/.test(lower) || lower.endsWith('_l') || lower.includes('left')) return 'L';
  if (/[_-]r\b/.test(lower) || lower.endsWith('_r') || lower.includes('right')) return 'R';
  return null;
}

/**
 * Convert a layered SVG into a meshRig2d payload. `opts.idPrefix` keeps
 * generated part/deformer ids inside the pack's namespace.
 */
export function importLayeredSvgToRig2d(svgText: string, opts: { idPrefix?: string } = {}): LayeredSvgImportResult {
  const warnings: string[] = [];
  const prefix = opts.idPrefix ?? '';
  const vbMatch = /<svg\b[^>]*\bviewBox\s*=\s*"([^"]+)"/.exec(svgText);
  let viewBox: [number, number] = [100, 100];
  if (vbMatch) {
    const nums = vbMatch[1].trim().split(/[\s,]+/).map(Number);
    if (nums.length === 4 && nums.every(Number.isFinite) && nums[2] > 0 && nums[3] > 0) {
      viewBox = [nums[2], nums[3]];
      if (nums[0] !== 0 || nums[1] !== 0) warnings.push(`non-zero viewBox origin (${nums[0]}, ${nums[1]}) — geometry kept in source coordinates, rig viewBox starts at 0,0`);
    }
  }
  const groups = parseGroups(svgText, warnings);
  const shapeTagRe = /<(?:path|circle|ellipse|rect|polygon|polyline|line)\b[^>]*>/g;

  const parts: Rig2dPart[] = [];
  const partIds: string[] = [];
  groups.forEach((group, gi) => {
    const tags = group.inner.match(shapeTagRe) ?? [];
    const layers: Rig2dVectorPartLayer[] = [];
    for (const tag of tags) {
      const layer = shapeToLayer(tag, warnings);
      if (layer && layer.pathData.length <= 24000) layers.push(layer);
      else if (layer) warnings.push(`shape in "${group.id}" exceeds the 24000-char path budget and was skipped`);
    }
    if (layers.length === 0) {
      warnings.push(`group "${group.id}" carried no usable shapes and was skipped`);
      return;
    }
    const pid = `${prefix}${group.id}`.replace(/[^a-zA-Z0-9-_]/g, '_');
    partIds.push(pid);
    parts.push({
      id: pid,
      sourceKind: 'vectorPaths',
      vectorLayers: layers,
      bounds: pathBounds(layers.map((l) => l.pathData)),
      drawOrder: gi * 10,
      zOffset: 0,
      invertClipMask: false,
      meshSubdivision: 6,
      blendMode: 'normal',
      opacity: 1,
      textureSizePx: 512,
    });
  });

  if (parts.length === 0 && groups.length === 0) {
    // Last resort: every shape in the document as one part.
    const tags = svgText.match(shapeTagRe) ?? [];
    const layers: Rig2dVectorPartLayer[] = [];
    for (const tag of tags) {
      const layer = shapeToLayer(tag, warnings);
      if (layer) layers.push(layer);
    }
    if (layers.length > 0) {
      parts.push({
        id: `${prefix}artwork`,
        sourceKind: 'vectorPaths',
        vectorLayers: layers,
        bounds: pathBounds(layers.map((l) => l.pathData)),
        drawOrder: 0,
        zOffset: 0,
        invertClipMask: false,
        meshSubdivision: 6,
        blendMode: 'normal',
        opacity: 1,
        textureSizePx: 512,
      });
      partIds.push(`${prefix}artwork`);
    }
  }

  const rotationDeformers: Rig2dRotationDeformer[] = [];
  const needBlink = parts.some((p) => /eye|lash|closed/i.test(p.id));
  const needSway = parts.some((p) => /^(earring|hair_front)/i.test(p.id.replace(prefix, '')));
  const params: MeshRig2d['params'] = [
    { id: 'angleX', label: 'Head turn X', min: -30, defaultValue: 0, max: 30 },
    { id: 'angleY', label: 'Head turn Y', min: -18, defaultValue: 0, max: 18 },
  ];
  if (needBlink) {
    params.push({ id: 'eyeBlinkL', label: 'Blink L', min: 0, defaultValue: 0, max: 1 });
    params.push({ id: 'eyeBlinkR', label: 'Blink R', min: 0, defaultValue: 0, max: 1 });
  }
  params.push({ id: 'mouthOpen', label: 'Mouth open', min: 0, defaultValue: 0, max: 1 });
  if (needSway) {
    params.push({ id: 'hairSway', label: 'Hair sway', min: -24, defaultValue: 0, max: 24 });
    params.push({ id: 'earringSwing', label: 'Earring swing', min: -32, defaultValue: 0, max: 32 });
  }

  // Auto-rig heuristics (spec §D importer rules).
  const physicsOutputs: Array<{ pendulumIndex: number; targetParamId: string; scale: number }> = [];
  let pendulumCount = 0;
  for (const part of parts) {
    const localId = part.id.slice(prefix.length);
    const lower = localId.toLowerCase();
    const side = sideOf(localId);
    // Iris/pupil clips to its sclera/white sibling.
    if (/(iris|pupil)/.test(lower)) {
      const stem = lower.replace(/(iris|pupil)/, '');
      const mask = parts.find((p) => p.id !== part.id && new RegExp(stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(p.id.toLowerCase()) && /(white|sclera)/.test(p.id.toLowerCase()))
        ?? parts.find((p) => p.id !== part.id && /(white|sclera)/.test(p.id.toLowerCase()) && sideOf(p.id) === side);
      if (mask) part.clipMaskPartIds = [mask.id];
    }
    // Closed-eye/lash groups become the blink>=0.82 cel; open parts gate below it.
    const isClosed = /(closed|lash)/.test(lower);
    if (needBlink && /eye/.test(lower) && side) {
      const blinkParam = side === 'L' ? 'eyeBlinkL' : 'eyeBlinkR';
      if (isClosed) {
        part.visibilityRanges = [{ paramId: blinkParam, min: 0.82, maxInclusive: true, feather: 0 }];
      } else if (/(white|sclera|iris|pupil|highlight)/.test(lower)) {
        part.visibilityRanges = [{ paramId: blinkParam, max: 0.82, maxInclusive: false, feather: 0 }];
      }
    }
    // Earrings + front hair locks swing from top-center pivots via physics.
    const swingParam = /^earring_/i.test(localId) ? 'earringSwing' : /^hair_front_/i.test(localId) ? 'hairSway' : null;
    if (swingParam && pendulumCount < 4) {
      const [bx, by, bw] = part.bounds;
      const deformerId = `${prefix}${localId}_swing`;
      rotationDeformers.push({
        id: deformerId,
        pivot: [bx + bw / 2, by],
        paramIds: [swingParam],
        keyforms: [
          { paramValues: { [swingParam]: -20 }, angleDeg: -12, dx: 0, dy: 0, scaleX: 1, scaleY: 1 },
          { paramValues: { [swingParam]: 0 }, angleDeg: 0, dx: 0, dy: 0, scaleX: 1, scaleY: 1 },
          { paramValues: { [swingParam]: 20 }, angleDeg: 12, dx: 0, dy: 0, scaleX: 1, scaleY: 1 },
        ],
      });
      part.deformerId = deformerId;
      physicsOutputs.push({ pendulumIndex: pendulumCount, targetParamId: swingParam, scale: 0.08 });
      pendulumCount++;
    }
  }

  const meshRig2d: MeshRig2d = {
    viewBox,
    params,
    parts,
    ...(rotationDeformers.length > 0 ? { rotationDeformers } : {}),
    ...(pendulumCount > 0
      ? {
          physics2d: [{
            id: `${prefix}auto-swing`,
            preRollSec: 0.5,
            inputs: [
              { paramId: 'angleX', weight: 0.6, kind: 'position' },
              { paramId: 'angleY', weight: 0.4, kind: 'position' },
            ],
            pendulums: Array.from({ length: pendulumCount }, () => ({
              length: 1.0, stiffness: 32, damping: 0.87, mass: 1.0, maxAngleDeg: 24,
            })),
            outputs: physicsOutputs,
          }],
        }
      : {}),
    ...(needBlink ? { faceRig: { blinkIntervalSec: 2.6 } } : {}),
  };
  return { meshRig2d, warnings };
}

/**
 * Alpha-trim a PNG layer stack into imageUrl parts. Bounds are computed
 * from pixels with alpha > 8; fully transparent layers are skipped with
 * a warning-free drop (returns them in `skipped` for the caller).
 */
export function importPngStackToRig2d(
  layers: readonly PngStackLayerInput[],
  opts: { viewBox?: [number, number]; idPrefix?: string } = {},
): { meshRig2d: MeshRig2d; skipped: string[] } {
  const skipped: string[] = [];
  const parts: Rig2dPart[] = [];
  layers.forEach((layer, i) => {
    let minX = Infinity; let minY = Infinity; let maxX = -1; let maxY = -1;
    const { width, height, rgba } = layer;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (rgba[(y * width + x) * 4 + 3] > 8) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) {
      skipped.push(layer.id);
      return;
    }
    parts.push({
      id: `${opts.idPrefix ?? ''}${layer.id}`.replace(/[^a-zA-Z0-9-_]/g, '_'),
      sourceKind: 'imageUrl',
      imageUrl: layer.imageUrl,
      bounds: [minX, minY, maxX - minX + 1, maxY - minY + 1],
      drawOrder: i * 10,
      zOffset: 0,
      invertClipMask: false,
      meshSubdivision: 6,
      blendMode: 'normal',
      opacity: 1,
      textureSizePx: 512,
    });
  });
  const viewBox: [number, number] = opts.viewBox ?? [layers[0]?.width ?? 100, layers[0]?.height ?? 100];
  return {
    meshRig2d: {
      viewBox,
      params: [
        { id: 'angleX', label: 'Head turn X', min: -30, defaultValue: 0, max: 30 },
        { id: 'angleY', label: 'Head turn Y', min: -18, defaultValue: 0, max: 18 },
      ],
      parts,
    },
    skipped,
  };
}
