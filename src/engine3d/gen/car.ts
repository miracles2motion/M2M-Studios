import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { z } from 'zod';
import { hex, num, oneOf } from '../clamp';
import { materialGraphPulse } from '../../stage/three/materialGraph3d';
import type { Generator, Tier } from '../types';

/**
 * Vehicle kit (machines spec section 4). One body from a closed spline side profile, extruded and tapered in plan view
 * so the roof is narrower than the base. Wheels are one instanced kit of four, spun on film time.
 *
 * Roof params are fractions measured from the FRONT of the car (0 = nose, 1 = tail), so a truck's cab sits at the
 * front and its bed behind it, as the spec's truck row implies.
 *
 * Deviations, all recorded in docs and tests: wheel arches are not CSG-cut (tyres sit against the body), the truck
 * bed is the low rear section of the profile (not a separate open box), and the glass is an opaque-ish extrusion
 * (no transmission, to keep the mid budget).
 */

export const CAR_KINDS = {
  coupe: { height: 0.7, roofStart: 0.38, roofEnd: 0.72, deckY: 0.5, belt: 0.55, noseY: 0.42, widthRatio: 0.42, wheelSize: 1.2 },
  suv: { height: 1.05, roofStart: 0.25, roofEnd: 0.88, deckY: 0.8, belt: 0.82, noseY: 0.6, widthRatio: 0.46, wheelSize: 1.1 },
  truck: { height: 1.0, roofStart: 0.18, roofEnd: 0.38, deckY: 0.55, belt: 0.6, noseY: 0.5, widthRatio: 0.46, wheelSize: 1.1 },
  bus: { height: 1.3, roofStart: 0.05, roofEnd: 0.95, deckY: 0.95, belt: 0.5, noseY: 0.2, widthRatio: 0.38, wheelSize: 1.0 },
  van: { height: 1.2, roofStart: 0.1, roofEnd: 0.9, deckY: 0.95, belt: 0.6, noseY: 0.4, widthRatio: 0.44, wheelSize: 1.0 },
} as const;
export type CarKind = keyof typeof CAR_KINDS;

const TIER_SAMPLES: Record<Tier, { spline: number; bevel: number }> = {
  low: { spline: 24, bevel: 1 },
  mid: { spline: 36, bevel: 2 },
  high: { spline: 56, bevel: 3 },
};
const TAPER = 0.15;

export const carSchema = z.object({
  kind: oneOf(['coupe', 'suv', 'truck', 'bus', 'van'] as const, 'coupe'),
  length: num(0.6, 1.4, 1),
  height: num(0.6, 1.4, 1),
  roofStart: num(0.05, 0.6, 0.38),
  roofEnd: num(0.2, 0.95, 0.72), // spec table gives 0.5..0.9 but its truck row uses 0.38, so the range is widened
  wheelSize: num(0.8, 1.4, 1.1),
  paint: hex('#F43F5E'),
  glass: hex('#3B82F6'),
  lights: oneOf(['warm', 'cool'] as const, 'warm'),
  spin: num(0, 1, 0.5),
});
export type CarParams = z.infer<typeof carSchema>;

/** Side profile in raw units: x in [-0.5, 0.5] (nose at +0.5), y in [0, 1] (0 = underside, 1 = roof). */
function profile(kind: CarKind, roofStart: number, roofEnd: number): THREE.Vector2[] {
  const k = CAR_KINDS[kind];
  const rear = 0.5 - roofEnd; // roof rear edge
  const front = Math.max(0.5 - roofStart, rear + 0.12); // roof front edge, never behind the rear edge
  return [
    new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0.5, k.noseY),
    new THREE.Vector2(front, k.belt), new THREE.Vector2(front - 0.05, 1), new THREE.Vector2(rear + 0.05, 1),
    new THREE.Vector2(rear, k.deckY), new THREE.Vector2(-0.5, k.deckY),
  ];
}

/** Closed Catmull-Rom through the profile, sampled. */
function smoothProfile(points: THREE.Vector2[], samples: number): THREE.Vector2[] {
  const closed = [...points, points[0].clone()];
  return new THREE.SplineCurve(closed).getPoints(samples);
}

/** Plan-view taper: the roof is narrower than the base. Scales the width (z) by height. */
function taperWidth(geo: THREE.BufferGeometry, yMin: number, yMax: number): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - yMin) / Math.max(1e-6, yMax - yMin);
    pos.setZ(i, pos.getZ(i) * (1 - TAPER * Math.min(1, Math.max(0, t))));
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}

function extrudeProfile(pts: THREE.Vector2[], depth: number, bevel: number, taper: boolean): THREE.BufferGeometry {
  const shape = new THREE.Shape(pts);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: bevel, steps: 1, curveSegments: 1,
  });
  geo.translate(0, 0, -depth / 2);
  if (taper) {
    let yMin = Infinity, yMax = -Infinity;
    for (const p of pts) { yMin = Math.min(yMin, p.y); yMax = Math.max(yMax, p.y); }
    taperWidth(geo, yMin, yMax);
  }
  return geo;
}

/** Wheel geometry parts: tyre (torus) and rim (lathe disc plus five spokes). Axle along Z. */
function wheelParts(radius: number, seg: number): { tyre: THREE.BufferGeometry; rim: THREE.BufferGeometry } {
  const tyre = new THREE.TorusGeometry(radius, radius * 0.32, 10, Math.max(12, seg * 3));
  const parts: THREE.BufferGeometry[] = [];
  const disc = new THREE.CylinderGeometry(radius * 0.7, radius * 0.7, 0.04, 16);
  disc.rotateX(Math.PI / 2);
  parts.push(disc);
  for (let i = 0; i < 5; i++) {
    const spoke = new THREE.BoxGeometry(radius * 0.9, radius * 0.14, 0.05);
    spoke.rotateZ((i / 5) * Math.PI * 2);
    spoke.translate(0, 0, 0.02);
    parts.push(spoke);
  }
  const nonIndexed = parts.map((g) => g.toNonIndexed());
  const rim = mergeGeometries(nonIndexed, false) ?? nonIndexed[0];
  for (const g of parts) g.dispose();
  for (const g of nonIndexed) if (g !== rim) g.dispose();
  return { tyre, rim };
}

export interface CarBuild { object: THREE.Group; update: (t: number, bpm: number) => void }

export function buildCar(p: CarParams, tier: Tier, material: (hex: string) => THREE.Material): CarBuild {
  const s = TIER_SAMPLES[tier];
  const k = CAR_KINDS[p.kind];
  const L = p.length, H = p.height;
  const width = L * k.widthRatio;
  const rw = 0.13 * p.wheelSize * Math.sqrt(L);
  const yB = rw * 0.6;

  const raw = smoothProfile(profile(p.kind, p.roofStart, p.roofEnd), s.spline);
  const scaled = raw.map((v) => new THREE.Vector2(v.x * L, yB + v.y * H));
  const body = new THREE.Mesh(extrudeProfile(scaled, width, s.bevel, true), material(p.paint));
  body.name = 'car-body';

  // Glass: a greenhouse extrusion inside the upper profile. Uses its own physical material.
  const rear = 0.5 - p.roofEnd, front = Math.max(0.5 - p.roofStart, rear + 0.12);
  const glassRaw = [
    new THREE.Vector2(front - 0.02, k.belt + 0.02), new THREE.Vector2(front - 0.07, 0.96),
    new THREE.Vector2(rear + 0.07, 0.96), new THREE.Vector2(rear + 0.02, k.deckY + 0.04),
  ];
  const glassScaled = glassRaw.map((v) => new THREE.Vector2(v.x * L, yB + v.y * H));
  const glass = new THREE.Mesh(
    extrudeProfile(glassScaled, width * 1.02, 0, true),
    new THREE.MeshPhysicalMaterial({ color: new THREE.Color(p.glass), roughness: 0.1, metalness: 0, transparent: true, opacity: 0.8 })
  );
  glass.name = 'car-glass';

  const group = new THREE.Group();
  group.name = 'car';
  group.add(body, glass);

  // Wheels: one instanced kit of four for tyres, one for rims.
  const { tyre, rim } = wheelParts(rw, s.spline / 12);
  const wheelX = [0.3 * L, 0.3 * L, -0.3 * L, -0.3 * L];
  const wheelZ = [width / 2 - 0.01, -(width / 2 - 0.01), width / 2 - 0.01, -(width / 2 - 0.01)];
  const tyreMesh = new THREE.InstancedMesh(tyre, new THREE.MeshBasicMaterial({ color: '#1F2328' }), 4);
  const rimMesh = new THREE.InstancedMesh(rim, material('#CBD5E1'), 4);
  tyreMesh.name = 'car-tyres';
  rimMesh.name = 'car-rims';
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);
  const wheelPos = new THREE.Vector3();
  const unitScale = new THREE.Vector3(1, 1, 1);
  const place = (angle: number) => {
    q.setFromAxisAngle(zAxis, angle);
    for (let i = 0; i < 4; i++) {
      wheelPos.set(wheelX[i], rw, wheelZ[i]);
      m.compose(wheelPos, q, unitScale);
      tyreMesh.setMatrixAt(i, m);
      rimMesh.setMatrixAt(i, m);
    }
    tyreMesh.instanceMatrix.needsUpdate = true;
    rimMesh.instanceMatrix.needsUpdate = true;
  };
  place(0);
  group.add(tyreMesh, rimMesh);

  // Lights: four emissive spheres (two head, two tail).
  const lightColour = p.lights === 'warm' ? '#FFE8A3' : '#BFE9FF';
  const tail = '#FF4D4D';
  const lightGeo = new THREE.SphereGeometry(rw * 0.22, 8, 6);
  const lightMesh = new THREE.InstancedMesh(lightGeo, new THREE.MeshBasicMaterial({ color: lightColour }), 4);
  lightMesh.name = 'car-lights';
  const lightPos = [
    [0.5 * L, yB + k.noseY * H * 0.9, width * 0.32], [0.5 * L, yB + k.noseY * H * 0.9, -width * 0.32],
    [-0.5 * L, yB + k.deckY * H * 0.8, width * 0.32], [-0.5 * L, yB + k.deckY * H * 0.8, -width * 0.32],
  ];
  const lm = new THREE.Matrix4();
  lightPos.forEach((v, i) => { lm.makeTranslation(v[0], v[1], v[2]); lightMesh.setMatrixAt(i, lm); });
  lightMesh.instanceMatrix.needsUpdate = true;
  lightMesh.setColorAt(2, new THREE.Color(tail));
  lightMesh.setColorAt(3, new THREE.Color(tail));
  lightMesh.setColorAt(0, new THREE.Color(lightColour));
  lightMesh.setColorAt(1, new THREE.Color(lightColour));
  if (lightMesh.instanceColor) lightMesh.instanceColor.needsUpdate = true;
  group.add(lightMesh);

  // Ground contact: three stacked dark ellipses with falling opacity. Fakes a soft shadow without textures.
  for (const [scale, opacity] of [[0.62, 0.12], [0.55, 0.1], [0.46, 0.08]] as const) {
    const ring = new THREE.Mesh(
      new THREE.CircleGeometry(1, 28),
      new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.scale.set(L * scale, width * scale * 0.9, 1);
    ring.position.y = 0.001;
    ring.name = 'car-contact';
    group.add(ring);
  }

  const base = new THREE.Color(lightColour);
  const update = (t: number, bpm: number) => {
    // Body bob and wheel spin on film time (never wall clock).
    group.position.y = Math.sin(t * (4 + 8 * p.spin)) * 0.004;
    place(p.spin * 12 * t);
    // Light pulse locked to the score.
    const pulse = materialGraphPulse(t, 'beat', bpm);
    (lightMesh.material as THREE.MeshBasicMaterial).color.copy(base).multiplyScalar(0.7 + 0.3 * pulse);
  };
  return { object: group, update };
}

const gen: Generator<CarParams> = {
  id: 'car',
  schema: carSchema,
  budget: (p, tier) => carBudget(p.kind, tier),
  build(p, ctx) {
    const built = buildCar(p, ctx.tier, ctx.material);
    built.object.userData.update = built.update;
    return built.object;
  },
};

const budgetCache = new Map<string, { tris: number; instances: number; drawCalls: number }>();
/** Budget is measured from the built kind (shape does not depend on params except the kind). Never below the real count. */
export function carBudget(kind: CarKind, tier: Tier): { tris: number; instances: number; drawCalls: number } {
  const key = `${kind}:${tier}`;
  const hit = budgetCache.get(key);
  if (hit) return hit;
  const params = carSchema.parse({ kind });
  const { object } = buildCar(params, tier, () => new THREE.MeshBasicMaterial());
  let tris = 0, drawCalls = 0, instances = 0;
  object.traverse((o) => {
    const m = o as THREE.Mesh | THREE.InstancedMesh;
    if (!m.isMesh) return;
    drawCalls += 1;
    const per = m.geometry.index ? m.geometry.index.count / 3 : m.geometry.attributes.position.count / 3;
    if ((m as THREE.InstancedMesh).isInstancedMesh) { tris += per * (m as THREE.InstancedMesh).count; instances += (m as THREE.InstancedMesh).count; } else tris += per;
  });
  const budget = { tris: Math.ceil(tris * 1.02), instances, drawCalls };
  object.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) mat.dispose();
  });
  budgetCache.set(key, budget);
  return budget;
}

export default gen;
