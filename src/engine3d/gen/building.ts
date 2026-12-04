import * as THREE from 'three';
import { z } from 'zod';
import { hex, num, oneOf } from '../clamp';
import { mulberry32 } from '../rng';
import type { Generator, Tier } from '../types';

/**
 * Architecture kit (machines spec section 4.9). A footprint box with a flat, gable or hip roof. Windows are one
 * instanced grid per face, lit or dark by a seeded ratio (night-time emissive randomisation). Facade colour goes
 * through ctx.material, so the layer preset applies.
 */

export const buildingSchema = z.object({
  floors: num(1, 30, 6),
  width: num(0.1, 0.5, 0.3),
  depth: num(0.1, 0.5, 0.25),
  roof: oneOf(['flat', 'gable', 'hip'] as const, 'flat'),
  facade: hex('#E2E8F0'),
  litRatio: num(0, 1, 0.35),
  seed: num(0, 999999, 1),
});
export type BuildingParams = z.infer<typeof buildingSchema>;

const WINDOW_TIER: Record<Tier, number> = { low: 0.09, mid: 0.07, high: 0.055 };
const FLOOR_H = 0.1;

/** Builds the building around its base centre. Returns the group. */
export function buildBuilding(p: BuildingParams, tier: Tier, material: (hex: string) => THREE.Material): THREE.Group {
  const group = new THREE.Group();
  group.name = 'building';
  const h = p.floors * FLOOR_H;
  const body = new THREE.Mesh(new THREE.BoxGeometry(p.width, h, p.depth), material(p.facade));
  body.position.y = h / 2;
  body.name = 'building-body';
  group.add(body);

  const roofH = p.roof === 'flat' ? 0 : Math.min(p.width, p.depth) * 0.5;
  if (p.roof === 'gable') {
    // Triangular prism along the depth axis.
    const tri = new THREE.Shape([new THREE.Vector2(-p.width / 2, 0), new THREE.Vector2(p.width / 2, 0), new THREE.Vector2(0, roofH)]);
    const geo = new THREE.ExtrudeGeometry(tri, { depth: p.depth, bevelEnabled: false, steps: 1 });
    geo.translate(0, 0, -p.depth / 2);
    const roof = new THREE.Mesh(geo, material('#B45309'));
    roof.position.y = h;
    roof.name = 'building-roof';
    group.add(roof);
  } else if (p.roof === 'hip') {
    // Four-sided pyramid, stretched to the footprint.
    const geo = new THREE.CylinderGeometry(0, Math.hypot(p.width, p.depth) / 2, roofH, 4, 1);
    geo.rotateY(Math.PI / 4);
    geo.scale(p.width / Math.hypot(p.width, p.depth) * Math.SQRT2, 1, p.depth / Math.hypot(p.width, p.depth) * Math.SQRT2);
    const roof = new THREE.Mesh(geo, material('#B45309'));
    roof.position.y = h + roofH / 2;
    roof.name = 'building-roof';
    group.add(roof);
  }

  // Windows: one instanced grid per face (front +z, back -z, right +x, left -x) using 2-tri planes.
  const cols = Math.max(1, Math.floor(p.width / WINDOW_TIER[tier]));
  const sideCols = Math.max(1, Math.floor(p.depth / WINDOW_TIER[tier]));
  const rng = mulberry32(p.seed);
  const winGeo = new THREE.PlaneGeometry(1, 1);
  const count = p.floors * 2 * (cols + sideCols);
  const windows = new THREE.InstancedMesh(winGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), count);
  windows.name = 'building-windows';
  const lit = new THREE.Color('#FFD27A');
  const dark = new THREE.Color('#1E2A3A');
  const m = new THREE.Matrix4();
  const qRotY = new THREE.Quaternion();
  const vPos = new THREE.Vector3();
  const vScale = new THREE.Vector3();
  let i = 0;
  const ws = WINDOW_TIER[tier] * 0.55;
  const wh = FLOOR_H * 0.45;
  for (let f = 0; f < p.floors; f++) {
    const y = (f + 0.5) * FLOOR_H;
    // +Z and -Z faces
    for (const dirZ of [1, -1]) {
      qRotY.setFromAxisAngle(new THREE.Vector3(0, 1, 0), dirZ > 0 ? 0 : Math.PI);
      for (let c = 0; c < cols; c++) {
        const x = -p.width / 2 + ((c + 0.5) * p.width) / cols;
        vPos.set(x, y, dirZ * (p.depth / 2 + 0.002));
        vScale.set(ws, wh, 1);
        m.compose(vPos, qRotY, vScale);
        windows.setMatrixAt(i, m);
        windows.setColorAt(i, rng() < p.litRatio ? lit : dark);
        i += 1;
      }
    }
    // +X and -X faces
    for (const dirX of [1, -1]) {
      qRotY.setFromAxisAngle(new THREE.Vector3(0, 1, 0), dirX > 0 ? Math.PI / 2 : -Math.PI / 2);
      for (let c = 0; c < sideCols; c++) {
        const z = -p.depth / 2 + ((c + 0.5) * p.depth) / sideCols;
        vPos.set(dirX * (p.width / 2 + 0.002), y, z);
        vScale.set(ws, wh, 1);
        m.compose(vPos, qRotY, vScale);
        windows.setMatrixAt(i, m);
        windows.setColorAt(i, rng() < p.litRatio ? lit : dark);
        i += 1;
      }
    }
  }
  windows.instanceMatrix.needsUpdate = true;
  if (windows.instanceColor) windows.instanceColor.needsUpdate = true;
  group.add(windows);
  return group;
}

const gen: Generator<BuildingParams> = {
  id: 'building',
  schema: buildingSchema,
  budget: (p, tier) => {
    const cols = Math.max(1, Math.floor(p.width / WINDOW_TIER[tier]));
    const sideCols = Math.max(1, Math.floor(p.depth / WINDOW_TIER[tier]));
    const windows = p.floors * 2 * (cols + sideCols);
    // Box body 12, roof up to 8, windows 2 tris per plane on all 4 facades.
    return { tris: 12 + 8 + windows * 2, instances: windows, drawCalls: 3 };
  },
  build(p, ctx) {
    return buildBuilding(p, ctx.tier, ctx.material);
  },
};
export default gen;
