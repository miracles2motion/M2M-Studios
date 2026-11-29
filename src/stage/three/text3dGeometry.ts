import * as THREE from 'three';

const text3dCache = new Map<string, THREE.BufferGeometry>();

/**
 * Builds crisp, beveled 3D typography (`THREE.ExtrudeGeometry` with smooth chamfer bevels)
 * directly from any font & string using offscreen contour marching + Chaikin corner smoothing —
 * zero external `.typeface.json` network requests, works with bundled & custom fonts!
 */
export function getBeveledText3DGeometry(
  rawText: string,
  extrudeDepth = 0.65,
  bevelSize = 0.1,
  fontFamily = '"Space Grotesk Variable", "Inter Variable", sans-serif'
): THREE.BufferGeometry {
  const text = (rawText || '3D').trim().slice(0, 24) || '3D';
  const key = `${text}|${extrudeDepth.toFixed(2)}|${bevelSize.toFixed(2)}|${fontFamily}`;
  const cached = text3dCache.get(key);
  if (cached) return cached;

  // Headless / SSR / jsdom safety fallback (returns clean beveled block array per character)
  if (
    typeof document === 'undefined' ||
    (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))
  ) {
    return buildFallbackGlyphBlocks(text, extrudeDepth, bevelSize);
  }

  const canvas = document.createElement('canvas');
  const cw = Math.min(840, Math.max(220, text.length * 68));
  const ch = 128;
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return buildFallbackGlyphBlocks(text, extrudeDepth, bevelSize);
  }

  ctx.clearRect(0, 0, cw, ch);
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 76px ${fontFamily}`;
  ctx.fillText(text, cw / 2, ch / 2, cw - 24);

  let imgData: ImageData;
  try {
    imgData = ctx.getImageData(0, 0, cw, ch);
  } catch {
    return buildFallbackGlyphBlocks(text, extrudeDepth, bevelSize);
  }

  // Extract boundary contour loops from binary alpha grid via Moore-Neighbor / Marching Squares
  const loops = traceBinaryContours(imgData.data, cw, ch);
  if (loops.length === 0) {
    const fallback = buildFallbackGlyphBlocks(text, extrudeDepth, bevelSize);
    text3dCache.set(key, fallback);
    return fallback;
  }

  // Separate outer glyph contours (positive signed area in Y-up coords) from inner counter holes
  const scaleToWorld = 3.2 / ch;
  const parsedLoops = loops
    .map((pts) => {
      const worldPts = smoothChaikinLoop(
        pts.map(([px, py]) => new THREE.Vector2((px - cw / 2) * scaleToWorld, (ch / 2 - py) * scaleToWorld)),
        2
      );
      return { pts: worldPts, area: THREE.ShapeUtils.area(worldPts) };
    })
    .filter((l) => Math.abs(l.area) > 0.0025);

  if (parsedLoops.length === 0) {
    const fallback = buildFallbackGlyphBlocks(text, extrudeDepth, bevelSize);
    text3dCache.set(key, fallback);
    return fallback;
  }

  // Largest-magnitude loops with dominant winding are outer glyph hulls; opposite winding inside bounding box are holes
  parsedLoops.sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
  const primarySign = Math.sign(parsedLoops[0].area) || 1;

  const outers: Array<{ shape: THREE.Shape; box: THREE.Box2 }> = [];
  const holes: Array<{ path: THREE.Path; sample: THREE.Vector2 }> = [];

  for (const loop of parsedLoops) {
    if (Math.sign(loop.area) === primarySign) {
      const pts = loop.area < 0 ? [...loop.pts].reverse() : loop.pts;
      const shape = new THREE.Shape(pts);
      const box = new THREE.Box2().setFromPoints(pts);
      outers.push({ shape, box });
    } else {
      const pts = loop.area > 0 ? [...loop.pts].reverse() : loop.pts;
      holes.push({ path: new THREE.Path(pts), sample: pts[0] });
    }
  }

  for (const h of holes) {
    // Attach hole to smallest enclosing outer glyph bounding box
    let bestOuter: THREE.Shape | null = null;
    let bestArea = Infinity;
    for (const o of outers) {
      if (o.box.containsPoint(h.sample)) {
        const sz = new THREE.Vector2();
        o.box.getSize(sz);
        const a = sz.x * sz.y;
        if (a < bestArea) {
          bestArea = a;
          bestOuter = o.shape;
        }
      }
    }
    if (bestOuter) {
      bestOuter.holes.push(h.path);
    }
  }

  const shapes = outers.map((o) => o.shape);
  const geo = new THREE.ExtrudeGeometry(shapes, {
    depth: extrudeDepth * 0.48,
    bevelEnabled: bevelSize > 0.005,
    bevelThickness: bevelSize * 0.45,
    bevelSize: bevelSize * 0.38,
    bevelSegments: 3,
    curveSegments: 4,
  });
  geo.center();
  geo.computeVertexNormals();

  if (text3dCache.size > 40) {
    const oldest = text3dCache.keys().next().value;
    if (oldest) text3dCache.delete(oldest);
  }
  text3dCache.set(key, geo);
  return geo;
}

function buildFallbackGlyphBlocks(text: string, depth: number, bevel: number): THREE.BufferGeometry {
  const count = Math.max(1, Math.min(10, text.replace(/\s+/g, '').length));
  const shapes: THREE.Shape[] = [];
  const totalW = count * 0.52;
  for (let i = 0; i < count; i++) {
    const x0 = -totalW / 2 + i * 0.52 + 0.04;
    const s = new THREE.Shape();
    s.moveTo(x0, -0.42);
    s.lineTo(x0 + 0.4, -0.42);
    s.lineTo(x0 + 0.4, 0.42);
    s.lineTo(x0, 0.42);
    s.closePath();
    shapes.push(s);
  }
  const geo = new THREE.ExtrudeGeometry(shapes, {
    depth: depth * 0.45,
    bevelEnabled: bevel > 0.005,
    bevelThickness: bevel * 0.4,
    bevelSize: bevel * 0.35,
    bevelSegments: 2,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

function smoothChaikinLoop(pts: THREE.Vector2[], iterations: number): THREE.Vector2[] {
  let current = pts;
  // Subsample first so dense pixel steps become smooth curves
  if (current.length > 24) {
    const stride = Math.max(2, Math.floor(current.length / 90));
    current = current.filter((_, idx) => idx % stride === 0);
  }
  for (let it = 0; it < iterations; it++) {
    if (current.length < 4) break;
    const next: THREE.Vector2[] = [];
    for (let i = 0; i < current.length; i++) {
      const p0 = current[i];
      const p1 = current[(i + 1) % current.length];
      next.push(
        new THREE.Vector2(0.75 * p0.x + 0.25 * p1.x, 0.75 * p0.y + 0.25 * p1.y),
        new THREE.Vector2(0.25 * p0.x + 0.75 * p1.x, 0.25 * p0.y + 0.75 * p1.y)
      );
    }
    current = next;
  }
  return current;
}

function traceBinaryContours(rgba: Uint8ClampedArray, w: number, h: number): Array<Array<[number, number]>> {
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    solid[i] = rgba[i * 4 + 3] > 120 ? 1 : 0;
  }

  // Build directed marching-squares boundary segments around solid pixels
  // Vertex coordinates lie on grid corners [0..w] x [0..h]
  const nextEdge = new Map<number, number[]>();
  const keyPt = (x: number, y: number) => y * (w + 1) + x;
  const addSeg = (x0: number, y0: number, x1: number, y1: number) => {
    const k0 = keyPt(x0, y0);
    const k1 = keyPt(x1, y1);
    const arr = nextEdge.get(k0);
    if (arr) arr.push(k1);
    else nextEdge.set(k0, [k1]);
  };

  const at = (x: number, y: number) => (x >= 0 && x < w && y >= 0 && y < h ? solid[y * w + x] : 0);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!at(x, y)) continue;
      if (!at(x, y - 1)) addSeg(x, y, x + 1, y); // Top edge -> right
      if (!at(x + 1, y)) addSeg(x + 1, y, x + 1, y + 1); // Right edge -> down
      if (!at(x, y + 1)) addSeg(x + 1, y + 1, x, y + 1); // Bottom edge -> left
      if (!at(x - 1, y)) addSeg(x, y + 1, x, y); // Left edge -> up
    }
  }

  const loops: Array<Array<[number, number]>> = [];
  for (const [startKey, targets] of nextEdge.entries()) {
    while (targets.length > 0) {
      const loop: Array<[number, number]> = [];
      let curr = startKey;
      let guard = 0;
      while (guard++ < 8000) {
        const cx = curr % (w + 1);
        const cy = Math.floor(curr / (w + 1));
        loop.push([cx, cy]);
        const outs = nextEdge.get(curr);
        if (!outs || outs.length === 0) break;
        const next = outs.pop()!;
        if (next === startKey) break;
        curr = next;
      }
      if (loop.length >= 6) {
        loops.push(loop);
      }
    }
  }
  return loops;
}
