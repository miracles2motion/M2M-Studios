import * as THREE from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION } from 'three-bvh-csg';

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
  maxVertices: 60_000,
  maxExtrudeSegments: 24,
  maxLatheSegments: 96,
  maxTubeSegments: 384,
  maxRadialSegments: 24,
  minTubePointSpacing: 1e-3,
  fitSize: 1.6,
} as const;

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
  assembly3d: 'Extrude3D' | 'Lathe3D' | 'Tube3D' | 'CSG3D';
  csg?: CsgSpec;
  geometryPathData?: string;
  extrudeDepth?: number;
  latheProfile?: LatheProfilePoint[];
  tubePoints?: TubePoint[];
  tubeRadius?: number;
  tubeTaper?: number;
  geometrySegments?: number;
}

export function geometryVertexCount(geometry: THREE.BufferGeometry): number {
  return geometry.getAttribute('position')?.count ?? 0;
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

/** Places a built geometry. Default: centre on its own box and fit. A shared frame replaces it (World engine H). */
export type GeometryFinish = (geometry: THREE.BufferGeometry) => THREE.BufferGeometry;

function assertBudget(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const count = geometryVertexCount(geometry);
  if (count > PROCEDURAL_GEOMETRY_BUDGET.maxVertices) {
    geometry.dispose();
    throw new Error(`Geometry needs ${count} vertices; the limit is ${PROCEDURAL_GEOMETRY_BUDGET.maxVertices}. Simplify the path or lower the segment count.`);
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

/**
 * Extrude a closed, filled SVG path. SVG's downward y-axis is flipped so the artwork reads upright
 * in 3D. Bevel is proportional to depth and only applied when the depth is large enough to show it.
 */
export function buildExtrudeGeometry(pathData: string, depth: number, segments: number, finish: GeometryFinish = fitGeometryToUnitBox, capSubdivision = false): THREE.BufferGeometry {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"><path d="${pathData.replace(/"/g, '')}"/></svg>`;
  const parsed = new SVGLoader().parse(svg);
  const shapes = parsed.paths.flatMap((path) => path.toShapes());
  if (shapes.length === 0) throw new Error('Extrude3D needs a closed, filled SVG path.');
  if (shapes.length > PROCEDURAL_GEOMETRY_BUDGET.maxExtrudeSegments) throw new Error('Extrude3D accepts at most 24 filled sub-shapes.');
  const clampedDepth = Math.min(1, Math.max(0.02, depth));
  const curveSegments = Math.min(PROCEDURAL_GEOMETRY_BUDGET.maxExtrudeSegments, Math.max(2, Math.round(segments / 4)));
  const geometry = new THREE.ExtrudeGeometry(shapes, {
    depth: clampedDepth,
    curveSegments,
    bevelEnabled: clampedDepth >= 0.06,
    bevelThickness: clampedDepth * 0.12,
    bevelSize: clampedDepth * 0.1,
    bevelOffset: 0,
    bevelSegments: 2,
  });
  geometry.scale(1, -1, 1);
  // Flipping one axis reverses triangle winding; restore it so the front faces stay outward.
  reverseTriangleWinding(geometry);
  if (capSubdivision) subdivideCaps(geometry);
  return assertBudget(finish(geometry));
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
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const distance = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (!(distance >= PROCEDURAL_GEOMETRY_BUDGET.minTubePointSpacing)) {
      throw new Error('Tube3D control points must be distinct from their neighbours.');
    }
  }
  const curve = new THREE.CatmullRomCurve3(
    points.map((p) => new THREE.Vector3(p.x, p.y, p.z)),
    false,
    'centripetal'
  );
  const tubular = Math.min(PROCEDURAL_GEOMETRY_BUDGET.maxTubeSegments, Math.max(8, Math.round(segments * 4)));
  const radial = Math.min(PROCEDURAL_GEOMETRY_BUDGET.maxRadialSegments, Math.max(6, Math.round(segments / 2)));
  const clampedRadius = Math.min(0.3, Math.max(0.01, radius));
  const tubeGeo = new THREE.TubeGeometry(curve, tubular, clampedRadius, radial, false);
  const clampedTaper = Math.min(1, Math.max(0, taper));
  if (clampedTaper > 0) {
    const pos = tubeGeo.getAttribute('position');
    const center = new THREE.Vector3();
    for (let i = 0; i <= tubular; i++) {
      const u = i / tubular;
      curve.getPointAt(u, center);
      const scale = 1 - clampedTaper * 0.88 * Math.pow(u, 0.85);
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
  return assertBudget(finish(tubeGeo));
}

/** One entry point for every geometry spec. Throws with a human-readable reason on bad input. */
export function buildProceduralGeometry(spec: ProceduralGeometrySpec, options: { finish?: GeometryFinish; capSubdivision?: boolean } = {}): THREE.BufferGeometry {
  const finish = options.finish ?? fitGeometryToUnitBox;
  const segments = Math.min(96, Math.max(8, Math.round(spec.geometrySegments ?? 32)));
  switch (spec.assembly3d) {
    case 'Extrude3D':
      if (!spec.geometryPathData) throw new Error('Extrude3D needs geometryPathData.');
      return buildExtrudeGeometry(spec.geometryPathData, spec.extrudeDepth ?? 0.25, segments, finish, options.capSubdivision === true);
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
  return assembly === 'Extrude3D' || assembly === 'Lathe3D' || assembly === 'Tube3D' || assembly === 'CSG3D';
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
