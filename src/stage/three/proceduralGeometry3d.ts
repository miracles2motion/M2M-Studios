import * as THREE from 'three';
import { PRIMITIVE_PART_BASE_DIMS } from './worldGrounding3d';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION } from 'three-bvh-csg';
import { textToSvgPath } from './text3d';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SMOOTH_ANGLE_DEFAULT_DEG } from '../../parametric/sceneBridge';

/**
 * Bounded parametric geometry for the alien-3D roadmap (Phase 3): SVG extrusion, lathe and spline
 * tubes. Every builder is a pure function of its inputs, so Stage and MP4 export produce the same
 * mesh. Each result is centred on the origin and uniformly scaled so its longest side equals
 * `PROCEDURAL_GEOMETRY_BUDGET.fitSize`, matching the existing primitive dimensions.
 *
 * Budgets are hard limits. A layer that exceeds them is rejected with an explicit error rather than
 * silently simplified; the caller shows the error and draws a labelled placeholder.
 */
export const PROCEDURAL_GEOMETRY_BUDGET = {
  // Legacy default vertex ceiling. Runtime tiers opt into VERTEX_BUDGET_BY_TIER
  // via withVertexBudget (Stage preview) and export opts into EXPORT_VERTEX_BUDGET.
  maxVertices: 60_000,
  maxExtrudeSegments: 24,
  maxLatheSegments: 128,
  maxTubeSegments: 1024,
  maxRadialSegments: 24,
  minTubePointSpacing: 1e-3,
  fitSize: 1.6,
} as const;

/** Macro 3D (v0.13.5): per-tier vertex budgets (runtime low/balanced/cinema + export). */
export const VERTEX_BUDGET_BY_TIER = {
  low: 60_000,
  balanced: 120_000,
  cinema: 200_000,
} as const;
/** Export always renders at the cinema budget (proposal: cinema + export = 200k). */
export const EXPORT_VERTEX_BUDGET = VERTEX_BUDGET_BY_TIER.cinema;

let activeVertexBudget: number = PROCEDURAL_GEOMETRY_BUDGET.maxVertices;

/** Scopes geometry builds to a vertex budget (Stage tier wrap / export wrap). */
export function withVertexBudget<T>(budget: number, fn: () => T): T {
  const prev = activeVertexBudget;
  activeVertexBudget = budget;
  try {
    return fn();
  } finally {
    activeVertexBudget = prev;
  }
}

export interface LatheProfilePoint {
  r: number;
  y: number;
}

export interface TubePoint {
  x: number;
  y: number;
  z: number;
}

export type CsgShape = 'box' | 'sphere' | 'cylinder' | 'torus';
export type CsgOperation = 'union' | 'subtract' | 'intersect';

export interface CsgSpec {
  operation: CsgOperation;
  baseShape: CsgShape;
  toolShape: CsgShape;
  /** Tool offset from the base centre, in base-relative units (−0.6…0.6). */
  toolOffset: [number, number, number];
  /** Tool size multiplier relative to the base (0.2…1.2). */
  toolScale: number;
}

export interface ProceduralGeometrySpec {
  assembly3d: 'Extrude3D' | 'Sheet3D' | 'Lathe3D' | 'Tube3D' | 'CSG3D' | 'Text3D';
  csg?: CsgSpec;
  /** Text3D only: the string, its resolved font stack and its type settings. */
  text3d?: { text: string; fontFamily: string; fontSize: number; fontWeight: number; letterSpacingEm?: number; fontStyle?: 'normal' | 'italic' };
  geometryPathData?: string;
  extrudeDepth?: number;
  bevelSize?: number;
  bevelThickness?: number;
  bevelSegments?: number;
  subdivisions?: number;
  latheProfile?: LatheProfilePoint[];
  tubePoints?: TubePoint[];
  tubeRadius?: number;
  tubeTaper?: number;
  geometrySegments?: number;
}

export function geometryVertexCount(geometry: THREE.BufferGeometry): number {
  return geometry.getAttribute('position')?.count ?? 0;
}

/** Bounded deterministic torus knot, fitted to the shared primitive envelope. */
export function torusKnotGeometry(p = 2, q = 3, tubeRadius = 0.06): THREE.TorusKnotGeometry {
  const geometry = new THREE.TorusKnotGeometry(0.52, tubeRadius, 160, 20, p, q);
  geometry.center(); geometry.computeBoundingBox();
  const size = geometry.boundingBox!.getSize(new THREE.Vector3());
  const longest = Math.max(size.x, size.y, size.z);
  if (longest > 1e-6) geometry.scale(PRIMITIVE_PART_BASE_DIMS.torusKnot[0] / longest, PRIMITIVE_PART_BASE_DIMS.torusKnot[0] / longest, PRIMITIVE_PART_BASE_DIMS.torusKnot[0] / longest);
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return geometry;
}

/** Centre on the origin and scale the longest side to the shared fit size. */
export function fitGeometryToUnitBox(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox ?? new THREE.Box3();
  const center = box.getCenter(new THREE.Vector3());
  geometry.translate(-center.x, -center.y, -center.z);
  const size = box.getSize(new THREE.Vector3());
  const longest = Math.max(size.x, size.y, size.z);
  if (longest > 1e-9) geometry.scale(PROCEDURAL_GEOMETRY_BUDGET.fitSize / longest, PROCEDURAL_GEOMETRY_BUDGET.fitSize / longest, PROCEDURAL_GEOMETRY_BUDGET.fitSize / longest);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Sheet fit that respects the authored root edge: scale to the shared fit size
 * WITHOUT midpoint re-centering, so positive-side SVG coordinates stay on the
 * positive side of an authored hinge (pivot at x=0 keeps its wing at x>=0) and
 * mirror pairs do not collapse onto each other after symmetry expansion.
 */
export function fitSheetToAuthoredRoot(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox ?? new THREE.Box3();
  const size = box.getSize(new THREE.Vector3());
  const longest = Math.max(size.x, size.y, size.z);
  if (longest > 1e-9) {
    const k = PROCEDURAL_GEOMETRY_BUDGET.fitSize / longest;
    geometry.scale(k, k, k);
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Default sheet finish: the root-preserving fit unless the caller opts into
 *  an explicit finish (shared frames, group-part bbox-only finishing). */
function sheetDefaultFinish(finish: GeometryFinish): GeometryFinish {
  return finish === fitGeometryToUnitBox ? fitSheetToAuthoredRoot : finish;
}

/**
 * Mirror a built geometry across an axis for symmetry-expanded parts: a
 * negative scale flips triangle winding (which would render flipped normals,
 * dark reflections and shadow acne), so swap the second/third corner of every
 * triangle back and recompute outward normals. Bounding volumes follow.
 */
export function mirrorGeometryAcrossAxis(geometry: THREE.BufferGeometry, axis: 'x' | 'y' | 'z'): void {
  if (axis === 'x') geometry.scale(-1, 1, 1);
  else if (axis === 'y') geometry.scale(1, -1, 1);
  else geometry.scale(1, 1, -1);
  reverseTriangleWinding(geometry);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

/** Places a built geometry. Default: centre on its own box and fit. A shared frame replaces it (World engine H). */
export type GeometryFinish = (geometry: THREE.BufferGeometry) => THREE.BufferGeometry;

function assertBudget(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const count = geometryVertexCount(geometry);
  if (count > activeVertexBudget) {
    geometry.dispose();
    throw new Error(`Geometry needs ${count} vertices; the limit is ${activeVertexBudget}. Simplify the path or lower the segment count.`);
  }
  return geometry;
}

/**
 * Swaps the second and third corner of every triangle. Handles indexed and non-indexed geometry. (ExtrudeGeometry is
 * non-indexed; the earlier code only handled the indexed case, so Extrude3D faces were inside out.)
 */
export function reverseTriangleWinding(geometry: THREE.BufferGeometry): void {
  const index = geometry.getIndex();
  if (index) {
    const array = index.array;
    for (let i = 0; i < array.length; i += 3) {
      const tmp = array[i + 1];
      array[i + 1] = array[i + 2];
      array[i + 2] = tmp;
    }
    index.needsUpdate = true;
    return;
  }
  for (const name of Object.keys(geometry.attributes)) {
    const attr = geometry.getAttribute(name) as THREE.BufferAttribute;
    const size = attr.itemSize;
    const array = attr.array as Float32Array;
    for (let t = 0; t + 2 < attr.count; t += 3) {
      for (let k = 0; k < size; k++) {
        const i1 = (t + 1) * size + k;
        const i2 = (t + 2) * size + k;
        const tmp = array[i1];
        array[i1] = array[i2];
        array[i2] = tmp;
      }
    }
    attr.needsUpdate = true;
  }
}

/** Normalizes planar X/Y coordinates into clean [0..1] UV space for predictable SVG/PBR surface mapping. */
export function normalizePlanarUvs(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const pos = geometry.getAttribute('position');
  if (!box || !pos) return geometry;
  const spanX = Math.max(1e-6, box.max.x - box.min.x);
  const spanY = Math.max(1e-6, box.max.y - box.min.y);
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = (pos.getX(i) - box.min.x) / spanX;
    uvs[i * 2 + 1] = (pos.getY(i) - box.min.y) / spanY;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geometry;
}

/** Collect all SVG contours before classifying containment: even/odd depth alternates solid and holes across paths. */
export function svgContainmentShapes(pathData: string): THREE.Shape[] {
  const raw = pathData.trim();
  const svg = raw.startsWith('<svg') ? raw : `<svg xmlns="http://www.w3.org/2000/svg"><path d="${raw.replace(/"/g, '')}"/></svg>`;
  const parsed = new SVGLoader().parse(svg);
  const combined = new THREE.ShapePath();
  combined.userData = { style: { fillRule: 'evenodd' } };
  for (const path of parsed.paths) {
    if ((path.userData?.style as { fill?: string } | undefined)?.fill === 'none') continue;
    combined.subPaths.push(...path.subPaths);
  }
  const shapes = combined.toShapes();
  // SVG design coordinates are arbitrary (often 0..100); normalize oversized artwork to the shared
  // geometry frame before bevel/depth, without changing relative contour positions or world-unit paths.
  const box = new THREE.Box2();
  for (const shape of shapes) for (const point of shape.getPoints(12)) box.expandByPoint(point);
  const size = box.getSize(new THREE.Vector2());
  const span = Math.max(size.x, size.y);
  if (span > PROCEDURAL_GEOMETRY_BUDGET.fitSize * 2) {
    const center = box.getCenter(new THREE.Vector2());
    const scale = PROCEDURAL_GEOMETRY_BUDGET.fitSize / span;
    // Respect the authored root edge: when the SVG origin lies inside/on the
    // artwork bbox it IS the hinge/anchor (a wing authored on positive-side
    // coords must stay positive of x=0). Blind midpoint re-centering here put
    // the hinge at the bbox centre, so symmetry mirrors overlapped (coplanar
    // Z-fighting) and pairs collapsed to ~half the intended framing. Anchor
    // artwork that touches the origin at (0,0) — scale about it, never
    // translate; artwork clear of the origin keeps the legacy centreing so
    // off-origin world paths stay framed.
    const anchored =
      box.min.x <= 1e-6 && box.max.x >= -1e-6 && box.min.y <= 1e-6 && box.max.y >= -1e-6;
    const anchor = anchored ? new THREE.Vector2(0, 0) : center;
    const transform = (path: THREE.Path) => {
      for (const curve of path.curves) {
        const c = curve as unknown as Record<string, unknown>;
        for (const key of ['v0', 'v1', 'v2', 'v3']) {
          const v = c[key];
          if (v instanceof THREE.Vector2) v.sub(anchor).multiplyScalar(scale);
        }
        if (typeof c.aX === 'number' && typeof c.aY === 'number') {
          c.aX = (c.aX - anchor.x) * scale; c.aY = (c.aY - anchor.y) * scale;
          if (typeof c.xRadius === 'number') c.xRadius *= scale;
          if (typeof c.yRadius === 'number') c.yRadius *= scale;
        }
      }
      path.currentPoint.sub(anchor).multiplyScalar(scale);
    };
    for (const shape of shapes) { transform(shape); for (const hole of shape.holes) transform(hole); }
  }
  return shapes;
}

function svgPlanarSpan(shapes: readonly THREE.Shape[]): number {
  const box = new THREE.Box2();
  for (const shape of shapes) for (const point of shape.getPoints(12)) box.expandByPoint(point);
  const size = box.getSize(new THREE.Vector2());
  return Math.max(size.x, size.y, 1e-6);
}

/**
 * Zero-thickness subdivided planar vector silhouette (`Sheet3D` or `Extrude3D` with `extrudeDepth === 0`).
 * Uniformly midpoint-subdivides triangles so membranes, wings, petals, leaves, paper, and fins flex
 * smoothly under `deform3d` without thick slab edges or fan-triangle creases.
 */
export function buildSheetGeometry(
  pathData: string,
  subdivisions = 2,
  segments = 32,
  finish: GeometryFinish = fitSheetToAuthoredRoot,
): THREE.BufferGeometry {
  const shapes = svgContainmentShapes(pathData);
  if (shapes.length === 0) throw new Error('Sheet3D needs a closed, filled SVG path.');
  if (shapes.length > PROCEDURAL_GEOMETRY_BUDGET.maxExtrudeSegments) throw new Error('Sheet3D accepts at most 24 filled sub-shapes.');
  // Zero-thickness sheets show every tessellation artifact (faceted curve
  // edges, shading bands): keep curveSegments at the budget floor of 24
  // instead of segments/3 (10 for the default 32).
  const curveSegments = Math.min(PROCEDURAL_GEOMETRY_BUDGET.maxExtrudeSegments, Math.max(24, Math.round(segments / 3)));
  const raw = new THREE.ShapeGeometry(shapes, curveSegments);
  const geometry = raw.index ? raw.toNonIndexed() : raw;
  if (geometry !== raw) raw.dispose();
  geometry.scale(1, -1, 1);
  reverseTriangleWinding(geometry);
  geometry.computeVertexNormals();
  normalizePlanarUvs(geometry);
  const targetSubdiv = Math.max(0, Math.min(4, Math.round(subdivisions)));
  if (targetSubdiv > 0) {
    subdivideFlatTriangles(geometry, targetSubdiv, CAP_SUBDIVISION.triBudget);
  }
  return assertBudget(finish(geometry));
}

function subdivideFlatTriangles(
  geometry: THREE.BufferGeometry,
  maxLevels: number,
  triBudget: number,
): THREE.BufferGeometry {
  const pos = geometry.getAttribute('position');
  const nor = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  if (!pos || !nor || !uv) return geometry;
  let tris: Corner[][] = [];
  for (let t = 0; t + 2 < pos.count; t += 3) {
    const corner = (i: number): Corner => ({
      p: [pos.getX(i), pos.getY(i), pos.getZ(i)],
      n: [nor.getX(i), nor.getY(i), nor.getZ(i)],
      uv: [uv.getX(i), uv.getY(i)],
    });
    tris.push([corner(t), corner(t + 1), corner(t + 2)]);
  }
  let level = 0;
  while (level < maxLevels && tris.length * 4 <= triBudget) {
    const next: Corner[][] = [];
    for (const [a, b, c] of tris) {
      const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
      next.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
    }
    tris = next;
    level++;
  }
  const count = tris.length * 3;
  const P = new Float32Array(count * 3), N = new Float32Array(count * 3), U = new Float32Array(count * 2);
  let v = 0;
  for (const tri of tris) {
    for (const c of tri) {
      P.set(c.p, v * 3); N.set(c.n, v * 3); U.set(c.uv, v * 2); v++;
    }
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  geometry.computeBoundingBox();
  return geometry;
}

/**
 * Extrude a closed, filled SVG path. SVG's downward y-axis is flipped so the artwork reads upright
 * in 3D. Bevel is proportional to depth (or explicit bevel controls) and zero depth delegates to Sheet3D.
 */
export function buildExtrudeGeometry(
  pathData: string,
  depth: number,
  segments: number,
  finish: GeometryFinish = fitGeometryToUnitBox,
  capSubdivision = false,
  bevelOpts?: { bevelSize?: number; bevelThickness?: number; bevelSegments?: number; subdivisions?: number },
): THREE.BufferGeometry {
  if (depth <= 0.0001) {
    return buildSheetGeometry(pathData, bevelOpts?.subdivisions ?? 2, segments, sheetDefaultFinish(finish));
  }
  const shapes = svgContainmentShapes(pathData);
  if (shapes.length === 0) throw new Error('Extrude3D needs a closed, filled SVG path.');
  if (shapes.length > PROCEDURAL_GEOMETRY_BUDGET.maxExtrudeSegments) throw new Error('Extrude3D accepts at most 24 filled sub-shapes.');
  const clampedDepth = Math.min(2, Math.max(0.002, depth));
  const curveSegments = Math.min(PROCEDURAL_GEOMETRY_BUDGET.maxExtrudeSegments, Math.max(2, Math.round(segments / 4)));
  const bevelScale = svgPlanarSpan(shapes) / PROCEDURAL_GEOMETRY_BUDGET.fitSize;
  const explicitBevel = bevelOpts?.bevelSize !== undefined || bevelOpts?.bevelThickness !== undefined;
  const bevelEnabled = explicitBevel ? ((bevelOpts?.bevelSize ?? 0) > 0 || (bevelOpts?.bevelThickness ?? 0) > 0) : clampedDepth >= 0.06;
  const geometry = new THREE.ExtrudeGeometry(shapes, {
    depth: clampedDepth,
    curveSegments,
    bevelEnabled,
    bevelThickness: bevelOpts?.bevelThickness ?? clampedDepth * 0.12,
    bevelSize: (bevelOpts?.bevelSize ?? clampedDepth * 0.1) * bevelScale,
    bevelOffset: 0,
    bevelSegments: bevelOpts?.bevelSegments ?? 2,
  });
  geometry.scale(1, -1, 1);
  // Flipping one axis reverses triangle winding; restore it so the front faces stay outward.
  reverseTriangleWinding(geometry);
  normalizePlanarUvs(geometry);
  if (capSubdivision || (bevelOpts?.subdivisions ?? 0) > 0) subdivideCaps(geometry);
  const finished = finish(geometry);
  // v0.14.9 (Fix 6): ExtrudeGeometry hands back flat side walls, so a bevelled
  // edge stair-steps under motion (the `bridge-left` / `bridge-right` macro
  // aliasing). Rebuild normals with a crease threshold: the cap stays crisp,
  // the bevel+wall run reads as one smooth surface.
  const creased = bevelEnabled
    ? toCreasedNormals(finished, THREE.MathUtils.degToRad(SMOOTH_ANGLE_DEFAULT_DEG))
    : finished;
  return assertBudget(creased);
}

/* ---------- World engine Phase H (3): cap subdivision for Extrude3D deform ----------
 * ExtrudeGeometry triangulates each flat cap from its outline only, so a bend has no interior vertices to move.
 * Midpoint-splitting the cap triangles gives interior vertices. The split is uniform, so neighbouring cap triangles
 * still share their edge points. The level is the largest 0..3 whose cap triangle count stays within the budget.
 */
export const CAP_SUBDIVISION = { maxLevel: 3, triBudget: 8000 } as const;

interface Corner { p: number[]; n: number[]; uv: number[] }

function midpoint(a: Corner, b: Corner): Corner {
  const avg = (x: number[], y: number[]) => x.map((v, i) => (v + y[i]) / 2);
  return { p: avg(a.p, b.p), n: a.n, uv: avg(a.uv, b.uv) };
}

/** Splits every flat cap triangle (all three normals on ±z) by midpoints. Non-indexed input, group 0 = caps. */
export function subdivideCaps(geometry: THREE.BufferGeometry, triBudget: number = CAP_SUBDIVISION.triBudget): THREE.BufferGeometry {
  const pos = geometry.getAttribute('position');
  const nor = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  if (geometry.getIndex() || !pos || !nor || !uv) throw new Error('subdivideCaps expects non-indexed geometry with normals and uvs.');
  const corner = (i: number): Corner => ({
    p: [pos.getX(i), pos.getY(i), pos.getZ(i)],
    n: [nor.getX(i), nor.getY(i), nor.getZ(i)],
    uv: [uv.getX(i), uv.getY(i)],
  });
  const isCapCorner = (i: number) => Math.abs(Math.abs(nor.getZ(i)) - 1) < 1e-4;
  const caps: Corner[][] = [];
  const sides: Corner[][] = [];
  for (let t = 0; t + 2 < pos.count; t += 3) {
    const tri = [corner(t), corner(t + 1), corner(t + 2)];
    (isCapCorner(t) && isCapCorner(t + 1) && isCapCorner(t + 2) ? caps : sides).push(tri);
  }
  let level = 0;
  while (level < CAP_SUBDIVISION.maxLevel && caps.length * 4 ** (level + 1) <= triBudget) level++;
  let split = caps;
  for (let k = 0; k < level; k++) {
    const next: Corner[][] = [];
    for (const [a, b, c] of split) {
      const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
      next.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
    }
    split = next;
  }
  const flat = [...split, ...sides];
  const count = flat.length * 3;
  const P = new Float32Array(count * 3), N = new Float32Array(count * 3), U = new Float32Array(count * 2);
  let v = 0;
  for (const tri of flat) {
    for (const c of tri) {
      P.set(c.p, v * 3); N.set(c.n, v * 3); U.set(c.uv, v * 2); v++;
    }
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  geometry.clearGroups();
  const capVerts = split.length * 3;
  geometry.addGroup(0, capVerts, 0);
  geometry.addGroup(capVerts, count - capVerts, 1);
  geometry.computeBoundingBox();
  return geometry;
}

/** Revolve a radius/height profile around the Y axis. Points run from bottom to top. */
export function buildLatheGeometry(profile: readonly LatheProfilePoint[], segments: number, finish: GeometryFinish = fitGeometryToUnitBox): THREE.BufferGeometry {
  if (profile.length < 2) throw new Error('Lathe3D needs at least two profile points.');
  if (profile.some((p) => !Number.isFinite(p.r) || !Number.isFinite(p.y) || p.r < 0)) {
    throw new Error('Lathe3D profile radii must be non-negative finite numbers.');
  }
  const points = profile.map((p) => new THREE.Vector2(p.r, p.y));
  const lathe = Math.min(PROCEDURAL_GEOMETRY_BUDGET.maxLatheSegments, Math.max(8, Math.round(segments)));
  return assertBudget(finish(new THREE.LatheGeometry(points, lathe)));
}

/**
 * Tube along a centripetal Catmull-Rom spline through the control points. Adjacent control points
 * must be distinct, otherwise the tangent is undefined and the tube would fold.
 */
export function buildTubeGeometry(points: readonly TubePoint[], radius: number, segments: number, finish: GeometryFinish = fitGeometryToUnitBox, taper = 0): THREE.BufferGeometry {
  if (points.length < 2) throw new Error('Tube3D needs at least two control points.');
  const first = points[0], last = points[points.length - 1];
  const closed = points.length >= 4 && first.x === last.x && first.y === last.y && first.z === last.z;
  const controls = closed ? points.slice(0, -1) : points;
  for (let i = 1; i < controls.length; i++) {
    const a = controls[i - 1];
    const b = controls[i];
    const distance = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (!(distance >= PROCEDURAL_GEOMETRY_BUDGET.minTubePointSpacing)) {
      throw new Error('Tube3D control points must be distinct from their neighbours.');
    }
  }
  const curve = new THREE.CatmullRomCurve3(
    controls.map((p) => new THREE.Vector3(p.x, p.y, p.z)),
    closed,
    'centripetal'
  );
  // Macro 3D: segments above the legacy 96 cap (new docs only) sample 8× the
  // control count for up to 1024 tubular segments; legacy values keep 4× exactly.
  const tubular = Math.min(PROCEDURAL_GEOMETRY_BUDGET.maxTubeSegments, Math.max(8, Math.round(segments * (segments > 96 ? 8 : 4))));
  const radial = Math.min(PROCEDURAL_GEOMETRY_BUDGET.maxRadialSegments, Math.max(6, Math.round(segments / 2)));
  const clampedRadius = Math.min(0.3, Math.max(0.01, radius));
  const tubeGeo = new THREE.TubeGeometry(curve, tubular, clampedRadius, radial, closed);
  const clampedTaper = Math.min(1, Math.max(0, taper));
  if (clampedTaper > 0) {
    const pos = tubeGeo.getAttribute('position');
    const center = new THREE.Vector3();
    for (let i = 0; i <= tubular; i++) {
      const u = i / tubular;
      curve.getPointAt(u, center);
      const scale = 1 - clampedTaper * 0.88 * (closed ? Math.sin(Math.PI * u) ** 2 : Math.pow(u, 0.85));
      for (let j = 0; j <= radial; j++) {
        const idx = i * (radial + 1) + j;
        pos.setXYZ(
          idx,
          center.x + (pos.getX(idx) - center.x) * scale,
          center.y + (pos.getY(idx) - center.y) * scale,
          center.z + (pos.getZ(idx) - center.z) * scale,
        );
      }
    }
    pos.needsUpdate = true;
    tubeGeo.computeVertexNormals();
  }
  if (closed) {
    const normals = tubeGeo.getAttribute('normal');
    const lastRing = tubular * (radial + 1);
    const n = new THREE.Vector3();
    for (let j = 0; j <= radial; j++) {
      n.set(normals.getX(j) + normals.getX(lastRing + j), normals.getY(j) + normals.getY(lastRing + j), normals.getZ(j) + normals.getZ(lastRing + j)).normalize();
      normals.setXYZ(j, n.x, n.y, n.z); normals.setXYZ(lastRing + j, n.x, n.y, n.z);
    }
    for (let i = 0; i <= tubular; i++) {
      const a = i * (radial + 1), b = a + radial;
      n.set(normals.getX(a) + normals.getX(b), normals.getY(a) + normals.getY(b), normals.getZ(a) + normals.getZ(b)).normalize();
      normals.setXYZ(a, n.x, n.y, n.z); normals.setXYZ(b, n.x, n.y, n.z);
    }
    normals.needsUpdate = true;
  }
  return assertBudget(finish(tubeGeo));
}

/** One entry point for every geometry spec. Throws with a human-readable reason on bad input. */
export function buildProceduralGeometry(spec: ProceduralGeometrySpec, options: { finish?: GeometryFinish; capSubdivision?: boolean } = {}): THREE.BufferGeometry {
  const finish = options.finish ?? fitGeometryToUnitBox;
  const segments = Math.min(96, Math.max(8, Math.round(spec.geometrySegments ?? 32)));
  switch (spec.assembly3d) {
    case 'Text3D': {
      // Phase C (R5.1): real extruded type. The glyph outline comes from the
      // browser's font engine, then rides the same extrude path as any other
      // procedural part, so materials, shadows and deform all apply unchanged.
      if (!spec.text3d) throw new Error('Text3D needs text3d settings.');
      // v0.12.13 (Bug 1): pixel-traced contours explode past the extrusion
      // vertex budget (bevel rings multiply the side walls), which used to
      // throw and leave an empty Group — 0 pixels in multi-3D exports. Retry
      // with escalating contour decimation until the geometry fits the budget;
      // only budget errors are retried, anything else still throws.
      const spacings = [0, 2, 4, 8, 16, 32];
      let lastError: unknown = new Error('Text3D could not trace an outline for this string.');
      for (const spacing of spacings) {
        const outline = textToSvgPath(spec.text3d, spacing);
        if (!outline) continue;
        try {
          return buildExtrudeGeometry(
            outline,
            spec.extrudeDepth ?? 0.25,
            segments,
            finish,
            options.capSubdivision === true,
            { bevelSize: spec.bevelSize, bevelThickness: spec.bevelThickness, bevelSegments: spec.bevelSegments, subdivisions: spec.subdivisions }
          );
        } catch (error) {
          lastError = error;
          const message = error instanceof Error ? error.message : String(error);
          if (!/vertices|vertex budget|the limit is/i.test(message)) throw error;
        }
      }
      throw lastError instanceof Error ? lastError : new Error(String(lastError));
    }
    case 'Sheet3D':
      if (!spec.geometryPathData) throw new Error('Sheet3D needs geometryPathData.');
      return buildSheetGeometry(spec.geometryPathData, spec.subdivisions ?? 2, segments, sheetDefaultFinish(finish));
    case 'Extrude3D':
      if (!spec.geometryPathData) throw new Error('Extrude3D needs geometryPathData.');
      return buildExtrudeGeometry(
        spec.geometryPathData,
        spec.extrudeDepth ?? 0.25,
        segments,
        finish,
        options.capSubdivision === true,
        {
          bevelSize: spec.bevelSize,
          bevelThickness: spec.bevelThickness,
          bevelSegments: spec.bevelSegments,
          subdivisions: spec.subdivisions,
        },
      );
    case 'Lathe3D':
      if (!spec.latheProfile) throw new Error('Lathe3D needs latheProfile points.');
      return buildLatheGeometry(spec.latheProfile, segments, finish);
    case 'Tube3D':
      if (!spec.tubePoints) throw new Error('Tube3D needs tubePoints control points.');
      return buildTubeGeometry(spec.tubePoints, spec.tubeRadius ?? 0.06, segments, finish, spec.tubeTaper ?? 0);
    case 'CSG3D':
      if (!spec.csg) throw new Error('CSG3D needs csg operands.');
      return buildCsgGeometry(spec.csg, finish);
  }
}

export function isProceduralGeometryAssembly(assembly: string | undefined): assembly is ProceduralGeometrySpec['assembly3d'] {
  return assembly === 'Extrude3D' || assembly === 'Sheet3D' || assembly === 'Lathe3D' || assembly === 'Tube3D' || assembly === 'CSG3D' || assembly === 'Text3D';
}

const CSG_OPERATIONS = { union: ADDITION, subtract: SUBTRACTION, intersect: INTERSECTION } as const;

function csgShapeGeometry(shape: CsgShape): THREE.BufferGeometry {
  switch (shape) {
    case 'box': return new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
    case 'sphere': return new THREE.SphereGeometry(0.7, 24, 16);
    case 'cylinder': return new THREE.CylinderGeometry(0.55, 0.55, 1.1, 24, 1);
    case 'torus': return new THREE.TorusGeometry(0.5, 0.18, 12, 32);
  }
}

/**
 * Boolean combination of two bounded primitives (alien-3D roadmap, CSG3D). The base sits at the
 * origin; the tool is offset and scaled from it. Deterministic: the same spec always gives the
 * same mesh. Operands are built from fixed primitive shapes only, never from user geometry.
 */
export function buildCsgGeometry(spec: CsgSpec, finish: GeometryFinish = fitGeometryToUnitBox): THREE.BufferGeometry {
  const base = new Brush(csgShapeGeometry(spec.baseShape));
  const tool = new Brush(csgShapeGeometry(spec.toolShape));
  tool.scale.setScalar(Math.min(1.2, Math.max(0.2, spec.toolScale)));
  tool.position.set(
    Math.min(0.6, Math.max(-0.6, spec.toolOffset[0])),
    Math.min(0.6, Math.max(-0.6, spec.toolOffset[1])),
    Math.min(0.6, Math.max(-0.6, spec.toolOffset[2]))
  );
  base.updateMatrixWorld();
  tool.updateMatrixWorld();
  const evaluator = new Evaluator();
  const result = evaluator.evaluate(base, tool, CSG_OPERATIONS[spec.operation]);
  const geometry = result.geometry;
  base.geometry.dispose();
  tool.geometry.dispose();
  if (geometry.getAttribute('position').count === 0) {
    geometry.dispose();
    throw new Error('CSG3D produced an empty result. Change the operation or move the tool so the shapes overlap.');
  }
  return assertBudget(finish(geometry));
}

/* ---------- World engine Phase H (2): shared frame ----------
 * Layers that name the same `frameId` share one centre and one scale, taken from the union box of all members.
 * Their relative positions are kept, so a bell and its tentacles line up. Stage and Export call the same code.
 */

export interface SharedFrame {
  centre: [number, number, number];
  scale: number;
}

export const IDENTITY_FRAME: SharedFrame = { centre: [0, 0, 0], scale: 1 };

/** Union box of the members (built raw, unfitted). A member that fails to build is skipped; it shows its own error. */
export function computeSharedFrame(specs: readonly ProceduralGeometrySpec[]): SharedFrame {
  const box = new THREE.Box3();
  for (const spec of specs) {
    try {
      const geometry = buildProceduralGeometry(spec, { finish: (g) => g });
      geometry.computeBoundingBox();
      if (geometry.boundingBox) box.union(geometry.boundingBox);
      geometry.dispose();
    } catch {
      // skipped on purpose: the failing layer reports its own geometry error
    }
  }
  if (box.isEmpty()) return IDENTITY_FRAME;
  const size = box.getSize(new THREE.Vector3());
  const longest = Math.max(size.x, size.y, size.z);
  const centre = box.getCenter(new THREE.Vector3());
  const scale = longest > 1e-9 ? PROCEDURAL_GEOMETRY_BUDGET.fitSize / longest : 1;
  return { centre: [centre.x, centre.y, centre.z], scale };
}

const frameMemo = new Map<string, SharedFrame>();

/** Memoised by member specs, so a per-frame render does not rebuild the frame. */
export function sharedFrameFor(specs: readonly ProceduralGeometrySpec[]): SharedFrame {
  const key = JSON.stringify(specs);
  const hit = frameMemo.get(key);
  if (hit) return hit;
  if (frameMemo.size > 256) frameMemo.clear();
  const frame = computeSharedFrame(specs);
  frameMemo.set(key, frame);
  return frame;
}

/** The finish step for a frame: the same translation and scale for every member. */
export function applySharedFrame(frame: SharedFrame): GeometryFinish {
  return (geometry) => {
    geometry.translate(-frame.centre[0], -frame.centre[1], -frame.centre[2]);
    geometry.scale(frame.scale, frame.scale, frame.scale);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  };
}
