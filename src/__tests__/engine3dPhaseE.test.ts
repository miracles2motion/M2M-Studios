import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildAsset } from '../engine3d/buildAsset';
import { buildScene } from '../engine3d/buildScene';
import { resolveAssetName } from '../engine3d/catalogue';
import { hashFloats } from '../engine3d/rng';
import { LIMITS } from '../engine3d/budget';
import { buildBuilding, buildingSchema } from '../engine3d/gen/building';

const meshesOf = (o: THREE.Object3D) => { const out: THREE.Mesh[] = []; o.traverse((x) => { if ((x as THREE.Mesh).isMesh) out.push(x as THREE.Mesh); }); return out; };
const trisOf = (m: THREE.Mesh) => {
  const per = (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
  return (m as THREE.InstancedMesh).isInstancedMesh ? per * (m as THREE.InstancedMesh).count : per;
};
const totalTris = (o: THREE.Object3D) => meshesOf(o).reduce((s, m) => s + trisOf(m), 0);

/** Side silhouette: occupancy of the body vertices projected onto XY, on a 48 by 48 grid. */
function silhouette(obj: THREE.Object3D): Set<number> {
  const body = meshesOf(obj).find((m) => m.name === 'car-body')!;
  const pos = body.geometry.attributes.position as THREE.BufferAttribute;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < pos.count; i++) { x0 = Math.min(x0, pos.getX(i)); x1 = Math.max(x1, pos.getX(i)); y0 = Math.min(y0, pos.getY(i)); y1 = Math.max(y1, pos.getY(i)); }
  const cells = new Set<number>();
  for (let i = 0; i < pos.count; i++) {
    const cx = Math.min(47, Math.floor(((pos.getX(i) - x0) / (x1 - x0)) * 48));
    const cy = Math.min(47, Math.floor(((pos.getY(i) - y0) / (y1 - y0)) * 48));
    cells.add(cy * 48 + cx);
  }
  return cells;
}
const iou = (a: Set<number>, b: Set<number>) => {
  let inter = 0; for (const v of a) if (b.has(v)) inter++;
  return inter / (a.size + b.size - inter);
};

describe('catalogue names (machines)', () => {
  it('resolves car, bus, van and building names, with the spec fuzzy example', () => {
    expect(resolveAssetName('car.coupe').match?.id).toBe('car.coupe');
    expect(resolveAssetName('cars').match?.id).toBe('car.coupe');
    expect(resolveAssetName('car.suv').match?.id).toBe('car.suv');
    expect(resolveAssetName('truck').match?.id).toBe('car.truck');
    expect(resolveAssetName('bus').match?.id).toBe('bus');
    expect(resolveAssetName('van').match?.id).toBe('van');
    expect(resolveAssetName('building.tower').match?.id).toBe('building.tower');
    expect(resolveAssetName('house').match?.id).toBe('building.house');
    expect(resolveAssetName('dragon.fire').match).toBeNull();
  });
});

describe('vehicle kit (spec section 4)', () => {
  const kinds = ['car.coupe', 'car.suv', 'car.truck', 'bus', 'van'];
  for (const asset of kinds) for (const tier of ['low', 'mid', 'high'] as const) {
    it(`${asset} at ${tier}: no lints, under budget, budget tight (within 10% of real)`, () => {
      const r = buildAsset({ asset, tier, params: { seed: 2 } });
      expect(r.lints).toEqual([]);
      const real = totalTris(r.object);
      expect(real).toBeLessThanOrEqual(r.budget.tris);
      expect(r.budget.tris / real).toBeLessThanOrEqual(1.1);
      expect(meshesOf(r.object).length).toBeLessThanOrEqual(r.budget.drawCalls);
      expect(real).toBeLessThanOrEqual(LIMITS[tier].tris);
    });
  }

  it('coupe and truck are visibly different silhouettes from params alone', () => {
    const coupe = silhouette(buildAsset({ asset: 'car.coupe', tier: 'mid', params: { seed: 1 } }).object);
    const truck = silhouette(buildAsset({ asset: 'car.truck', tier: 'mid', params: { seed: 1 } }).object);
    expect(iou(coupe, truck)).toBeLessThan(0.85);
  });

  it('four wheels in an instanced kit, and wheels spin on film time', () => {
    const r = buildAsset({ asset: 'car.coupe', tier: 'low', params: { seed: 1, spin: 1 } });
    const tyres = meshesOf(r.object).find((m) => m.name === 'car-tyres') as THREE.InstancedMesh;
    expect(tyres.count).toBe(4);
    const snap = () => { const m = new THREE.Matrix4(); tyres.getMatrixAt(0, m); return hashFloats(m.elements); };
    const upd = r.object.userData.update as (t: number, bpm: number) => void;
    upd(0, 120);
    const a = snap();
    upd(0.5, 120);
    const b = snap();
    expect(b).not.toBe(a);
    upd(0.5, 120);
    expect(snap()).toBe(b); // same film time, same pose
  });

  it('warm and cool lights are different colours', () => {
    const warm = buildAsset({ asset: 'car.coupe', tier: 'low', params: { lights: 'warm' } }).object;
    const cool = buildAsset({ asset: 'car.coupe', tier: 'low', params: { lights: 'cool' } }).object;
    const col = (o: THREE.Object3D) => (meshesOf(o).find((m) => m.name === 'car-lights')!.material as THREE.MeshBasicMaterial).color.getHex();
    expect(col(warm)).not.toBe(col(cool));
  });

  it('paint colour goes through the layer material path (toonCel body)', () => {
    const r = buildAsset({ asset: 'car.coupe', tier: 'low', params: {}, material3d: 'toonCel' });
    expect((meshesOf(r.object).find((m) => m.name === 'car-body')!.material as THREE.Material).type).toBe('MeshToonMaterial');
  });
});

describe('architecture and city.night (spec section 4.9)', () => {
  it('building roof types all build, and produce different geometry', () => {
    // Compare roof geometry directly: gable and hip can share a triangle count, so totals are not enough.
    const roofHash = (roof: 'flat' | 'gable' | 'hip') => {
      const p = buildingSchema.parse({ roof, floors: 4 });
      const g = buildBuilding(p, 'mid', () => new THREE.MeshBasicMaterial());
      const r = meshesOf(g).find((m) => m.name === 'building-roof');
      return r ? hashFloats(r.geometry.attributes.position.array as Float32Array) : 'none';
    };
    const flat = roofHash('flat'), gable = roofHash('gable'), hip = roofHash('hip');
    expect(flat).toBe('none');
    expect(gable).not.toBe(hip);
    expect(gable).not.toBe('none');
    expect(hip).not.toBe('none');
  });

  it('window instances: floors times all 4 faces (front/back and two sides), lit ratio 1 lights every window', () => {
    const p = buildingSchema.parse({ floors: 3, width: 0.3, depth: 0.25, litRatio: 1 });
    const g = buildBuilding(p, 'mid', () => new THREE.MeshBasicMaterial());
    const win = meshesOf(g).find((m) => m.name === 'building-windows') as THREE.InstancedMesh;
    const cols = Math.floor(0.3 / 0.07), sideCols = Math.floor(0.25 / 0.07);
    expect(win.count).toBe(3 * 2 * (cols + sideCols));
    const c = new THREE.Color();
    win.getColorAt(0, c);
    expect(c.getHexString()).toBe('ffd27a');
  });

  for (const tier of ['low', 'mid', 'high'] as const) {
    it(`city.night at ${tier} builds under budget with no lints`, () => {
      const s = buildScene({ scene: 'city.night', tier, params: { seed: 42 } });
      expect(s.lints).toEqual([]);
      const real = totalTris(s.object);
      expect(real).toBeLessThanOrEqual(s.budget.tris);
      expect(real).toBeLessThanOrEqual(LIMITS[tier].tris);
      expect(meshesOf(s.object).length).toBeLessThanOrEqual(LIMITS[tier].drawCalls);
    });
  }

  it('city.night is deterministic for the same seed and params', () => {
    const h = () => {
      const s = buildScene({ scene: 'city.night', tier: 'mid', params: { seed: 7, density: 0.6 } });
      return meshesOf(s.object).map((m) => hashFloats(m.geometry.attributes.position.array as Float32Array)).join('|');
    };
    expect(h()).toBe(h());
  });

  it('density 0 places no buildings and says so', () => {
    const s = buildScene({ scene: 'city.night', tier: 'low', params: { density: 0 } });
    expect(s.lints.some((l) => /No buildings placed/.test(l.msg))).toBe(true);
  });
});
