import * as THREE from 'three';
import { z } from 'zod';
import { num } from '../clamp';
import { mulberry32 } from '../rng';
import { buildBuilding, type BuildingParams } from '../gen/building';
import type { Lint, Tier } from '../types';
import type { SceneBuild } from './forest';

/**
 * city.night scene preset (machines spec section 4.9). A grid of footprint buildings on a dark ground, two streets,
 * lamp posts with emissive heads. Layout is seeded, so Stage and Export match.
 */

export const citySchema = z.object({
  seed: num(0, 999999, 42),
  density: num(0, 1, 0.6),
  lit: num(0, 1, 0.4),
});

const GRID: Record<Tier, number> = { low: 3, mid: 4, high: 5 };
const LAMPS: Record<Tier, number> = { low: 4, mid: 8, high: 12 };
const CELL = 0.5;

export function buildCityNight(params: unknown, tier: Tier): SceneBuild {
  const lints: Lint[] = [];
  const p = citySchema.parse(typeof params === 'object' && params ? params : {});
  const rng = mulberry32(Math.round(p.seed));
  const group = new THREE.Group();
  group.name = 'city.night';

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(CELL * GRID[tier] * 2, CELL * GRID[tier] * 2), new THREE.MeshBasicMaterial({ color: '#1B2433' }));
  ground.rotation.x = -Math.PI / 2;
  ground.name = 'city-ground';
  group.add(ground);

  const sky = new THREE.Mesh(new THREE.SphereGeometry(12, 12, 8), new THREE.MeshBasicMaterial({ color: '#0B1026', side: THREE.BackSide }));
  sky.name = 'city-sky';
  group.add(sky);

  // Streets: two dark ribbons between building rows.
  const streetMat = new THREE.MeshBasicMaterial({ color: '#2A3341' });
  const span = CELL * GRID[tier];
  for (const z0 of [-CELL / 2, CELL / 2]) {
    const street = new THREE.Mesh(new THREE.PlaneGeometry(span * 2, CELL * 0.22), streetMat);
    street.rotation.x = -Math.PI / 2;
    street.position.set(0, 0.001, z0 * 1.0);
    street.name = 'city-street';
    group.add(street);
  }

  const n = GRID[tier];
  let buildingCount = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (rng() > p.density) continue;
    const kind = rng();
    const bp: BuildingParams = {
      floors: Math.round(3 + rng() * 14),
      width: 0.16 + rng() * 0.12,
      depth: 0.16 + rng() * 0.1,
      roof: kind < 0.6 ? 'flat' : kind < 0.85 ? 'gable' : 'hip',
      facade: ['#E2E8F0', '#CBD5E1', '#94A3B8', '#F1F5F9'][Math.floor(rng() * 4)],
      litRatio: p.lit,
      seed: Math.floor(rng() * 999999),
    };
    const b = buildBuilding(
      bp,
      tier,
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.72, metalness: 0.14 })
    );
    b.position.set((i - (n - 1) / 2) * CELL, 0, (j - (n - 1) / 2) * CELL);
    group.add(b);
    buildingCount += 1;
  }

  // Lamp posts along the streets: one instanced pole set, glowing heads, and warm street pools.
  const lampCount = LAMPS[tier];
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 6), new THREE.MeshBasicMaterial({ color: '#374151' }), lampCount);
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.014, 6, 4), new THREE.MeshBasicMaterial({ color: '#FFE8A3' }), lampCount);
  const pools = new THREE.InstancedMesh(
    new THREE.CircleGeometry(0.09, 10),
    new THREE.MeshBasicMaterial({ color: '#FFD27A', transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false }),
    lampCount
  );
  poles.name = 'city-lamp-poles';
  heads.name = 'city-lamp-heads';
  pools.name = 'city-lamp-pools';
  const m = new THREE.Matrix4();
  const poolRot = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
  for (let k = 0; k < lampCount; k++) {
    const x = (k / Math.max(1, lampCount - 1) - 0.5) * span * 1.6;
    const z = (k % 2 === 0 ? -1 : 1) * CELL * 0.14;
    m.makeTranslation(x, 0.06, z); poles.setMatrixAt(k, m);
    m.makeTranslation(x, 0.125, z); heads.setMatrixAt(k, m);
    m.makeTranslation(x, 0.003, z).multiply(poolRot); pools.setMatrixAt(k, m);
  }
  poles.instanceMatrix.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true;
  pools.instanceMatrix.needsUpdate = true;
  group.add(poles, heads, pools);

  // Budget is the built count, so it can never undercount.
  let tris = 0, drawCalls = 0, instances = 0;
  group.traverse((o) => {
    const mesh = o as THREE.Mesh | THREE.InstancedMesh;
    if (!mesh.isMesh) return;
    drawCalls += 1;
    const per = mesh.geometry.index ? mesh.geometry.index.count / 3 : mesh.geometry.attributes.position.count / 3;
    if ((mesh as THREE.InstancedMesh).isInstancedMesh) { tris += per * (mesh as THREE.InstancedMesh).count; instances += (mesh as THREE.InstancedMesh).count; } else tris += per;
  });
  if (buildingCount === 0) lints.push({ level: 'info', path: 'params.density', msg: 'No buildings placed. Raise density.' });
  return { object: group, budget: { tris: Math.ceil(tris), instances, drawCalls }, lints, update: () => {} };
}
