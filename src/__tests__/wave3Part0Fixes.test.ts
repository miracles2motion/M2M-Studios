/**
 * Wave 3 · Part 0 — the five `v0.14.06` live-render fixes (gate W3-G0).
 *
 * 1. Z-up → Y-up: Bob's DSL authors height on +Z with `z0 = 0` on the floor,
 *    but Three.js is Y-up — `box(1,1,2)` rendered squat and `spinAxis: "y"`
 *    spun the wrong axis.
 * 2. Strict material precedence: `glbNodeOverrides[].pbr > script mat() > layer pbr`
 *    (the layer block used to clobber every per-part metal with one flat steel).
 * 3. physicalSky: dome behind the scene + single-rig exposure (the legacy 3-point
 *    rig used to double-light the auto studio rig into flat gray).
 * 4. `bevel("all")` on `box()` must never drop geometry.
 * 5. Eager worker pre-compile of every ParametricScript3D script on project open.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  buildParametricGroup,
  buildParametricGroupFromLayer,
  compileParametric,
  preloadParametricScripts,
} from '../parametric/sceneBridge';
import { stageLayerSchema, type StageLayer } from '../types/motionDoc';
import { syncPhysicalSkyScenes } from '../stage/three/materials3d';

function makeLayer(patch: Record<string, unknown> = {}): StageLayer {
  return stageLayerSchema.parse({ id: 'p0-layer', kind: 'model3d', ...patch });
}

async function build(script: string, patch: Record<string, unknown> = {}) {
  const compiled = await compileParametric(script);
  expect(compiled.ok, JSON.stringify(compiled.errors)).toBe(true);
  return { compiled, group: buildParametricGroup(compiled, makeLayer(patch)) };
}

function meshBox(group: THREE.Group) {
  group.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(group);
}

describe('Wave 3 Part 0 — live-render fixes (W3-G0)', () => {
  it('1. Z-up → Y-up: (x, y, z) -> (x, z, -y) is baked into every part', async () => {
    // The unit-fit normalises the LARGEST extent to 1 and centres the part, so
    // which axis comes out at 1.0 tells us exactly how the DSL axes mapped.
    const dims = async (script: string) => {
      const { group } = await build(script);
      const size = meshBox(group).getSize(new THREE.Vector3());
      return [size.x, size.y, size.z].map((v) => Number(v.toFixed(5)));
    };

    // DSL depth on +Z (height) -> stage +Y. Before the fix this came out Z-up.
    expect(await dims('box(1, 1, 2) | mat("steel")')).toEqual([0.5, 1, 0.5]);
    // DSL +Y (depth) -> stage -Z.
    expect(await dims('box(1, 2, 1) | mat("steel")')).toEqual([0.5, 0.5, 1]);
    // DSL +X (width) -> stage +X (untouched).
    expect(await dims('box(2, 1, 1) | mat("steel")')).toEqual([1, 0.5, 0.5]);

    const { group, compiled } = await build('box(1, 1, 2, at = (0, 0, 0)) | mat("steel")');
    expect(compiled.parts).toHaveLength(1);
    const box = meshBox(group);
    // The uniform fit keeps the part centred on the origin (unit-box convention).
    expect(Math.abs(box.min.y + box.max.y)).toBeLessThan(1e-6);
    // Deterministic + finite positions (det +1 rotation keeps winding valid).
    const pos = (group.children[0] as THREE.Mesh).geometry.getAttribute('position');
    expect(pos.count).toBeGreaterThan(0);
    for (let i = 0; i < pos.count; i++) {
      expect(Number.isFinite(pos.getX(i))).toBe(true);
      expect(Number.isFinite(pos.getY(i))).toBe(true);
      expect(Number.isFinite(pos.getZ(i))).toBe(true);
    }
  });

  it('2. material precedence: script mat() beats layer pbr; layer pbr is only a fallback', async () => {
    const layerPbr = { preset: 'ceramic', clearcoat: 0.8 };

    // (a) script mat() present -> layer pbr must NOT apply (clearcoat stays 0).
    const withScript = await build('box(1, 1, 1) | mat("gold")', { pbr: layerPbr });
    const scriptMat = (withScript.group.children[0] as THREE.Mesh).material as THREE.MeshPhysicalMaterial;
    expect(scriptMat.clearcoat).toBe(0);

    // (b) no script mat() -> layer pbr IS the fallback and applies.
    const fallbackOnly = await build('box(1, 1, 1)', { pbr: layerPbr });
    const fallbackMat = (fallbackOnly.group.children[0] as THREE.Mesh).material as THREE.MeshPhysicalMaterial;
    expect(fallbackMat.clearcoat).toBeCloseTo(0.8, 5);

    // (c) a matching glbNodeOverrides[].pbr also outranks the layer block.
    const partName = withScript.compiled.parts[0]?.name ?? 'part0';
    const nodeWins = await build('box(1, 1, 1) | mat("gold")', {
      pbr: layerPbr,
      glbNodeOverrides: [{ nodeName: partName, pbr: { preset: 'gold', clearcoat: 0.15 } }],
    });
    const nodeMat = (nodeWins.group.children[0] as THREE.Mesh).material as THREE.MeshPhysicalMaterial;
    expect(nodeMat.clearcoat).toBe(0);
  });

  it('3. physicalSky: dome renders behind the scene and the legacy rig is parked (single rig)', () => {
    const background = new THREE.Group();
    const foreground = new THREE.Group();
    const legacyFill = new THREE.HemisphereLight('#FFFFFF', '#22263A', 0.95);
    const legacyKey = new THREE.DirectionalLight('#FFF9F0', 2.15);
    const legacyRim = new THREE.DirectionalLight('#8FD7EF', 1.2);
    foreground.add(legacyFill, legacyKey, legacyRim);
    const bounds = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));

    syncPhysicalSkyScenes({ background, foreground }, true, () => bounds);

    const dome = background.getObjectByName('m2mPhysicalSkyDome') as THREE.Mesh;
    expect(dome).toBeDefined();
    // Drawn behind everything so no later pass can paint an opaque wall over it.
    expect(dome.renderOrder).toBeLessThan(0);
    expect(dome.frustumCulled).toBe(false);
    // Double lighting removed: the legacy rig is parked, the studio rig is not.
    expect(legacyFill.intensity).toBe(0);
    expect(legacyKey.intensity).toBe(0);
    expect(legacyRim.intensity).toBe(0);
    const rig = foreground.getObjectByName('m2mPhysicalSkyRig')!;
    const rigLights = rig.children as THREE.PointLight[];
    expect(rigLights).toHaveLength(3);
    for (const light of rigLights) expect(light.intensity).toBeGreaterThan(0);

    // Idempotent: re-sync keeps the parked state and never stacks lights.
    syncPhysicalSkyScenes({ background, foreground }, true, () => bounds);
    expect(background.children.filter((c) => c.name === 'm2mPhysicalSkyDome')).toHaveLength(1);
    expect(foreground.children.filter((c) => c.name === 'm2mPhysicalSkyRig')).toHaveLength(1);
    expect(legacyKey.intensity).toBe(0);

    // Deactivation restores the legacy rig exactly.
    syncPhysicalSkyScenes({ background, foreground }, false, () => bounds);
    expect(background.getObjectByName('m2mPhysicalSkyDome')).toBeUndefined();
    expect(foreground.getObjectByName('m2mPhysicalSkyRig')).toBeUndefined();
    expect(legacyFill.intensity).toBeCloseTo(0.95, 5);
    expect(legacyKey.intensity).toBeCloseTo(2.15, 5);
    expect(legacyRim.intensity).toBeCloseTo(1.2, 5);
  });

  it('4. bevel("all") on box() keeps non-zero triangles and a positive volume', async () => {
    const { group } = await build(
      'box(0.76, 0.76, 0.76, at = (0, -0.58, 0.62)) | bevel("all", 0.06, segs = 2) | mat("wood")'
    );
    let triangles = 0;
    let volume = 0;
    for (const child of group.children) {
      const mesh = child as THREE.Mesh;
      const geo = mesh.geometry;
      const pos = geo.getAttribute('position');
      const index = geo.getIndex();
      const triCount = index ? index.count / 3 : pos.count / 3;
      expect(triCount).toBeGreaterThan(0);
      triangles += triCount;
      const read = (i: number): [number, number, number] => [pos.getX(i), pos.getY(i), pos.getZ(i)];
      const idx = (k: number) => (index ? index.getX(k) : k);
      for (let t = 0; t < triCount; t++) {
        const a = read(idx(t * 3));
        const b = read(idx(t * 3 + 1));
        const c = read(idx(t * 3 + 2));
        volume +=
          (a[0] * (b[1] * c[2] - b[2] * c[1]) -
            a[1] * (b[0] * c[2] - b[2] * c[0]) +
            a[2] * (b[0] * c[1] - b[1] * c[0])) /
          6;
        for (const v of [...a, ...b, ...c]) expect(Number.isFinite(v)).toBe(true);
      }
    }
    expect(triangles).toBeGreaterThan(12); // strictly more than the raw 12-tri box
    expect(Math.abs(volume)).toBeGreaterThan(0.1);
  });

  it('5. eager pre-compile: preload makes the first Stage build a cache hit', async () => {
    const script = 'box(1, 1, 1) | mat("brass")';
    const layer = makeLayer({ parametricScript3d: script, assembly3d: 'ParametricScript3D' });
    await preloadParametricScripts({ beats: [{ layers: [layer] }] } as never);
    const group = buildParametricGroupFromLayer(layer);
    // A pending group is the pre-fix first pass (empty — the live audit saw
    // `triangles: 10` for ~2 s on Beat 2's first pass).
    expect(group.userData.parametricPending).toBeUndefined();
    expect(group.children.length).toBeGreaterThan(0);
    expect((group.children[0] as THREE.Mesh).geometry).toBeInstanceOf(THREE.BufferGeometry);
  });

  it('5b. the Stage queues the whole document on mount and pre-compiles the lookahead beat', () => {
    // Source contract: both eager paths stay wired (the live Stage itself needs
    // a real WebGL context, so the mount/lookahead wiring is asserted here).
    const src = fs.readFileSync(path.resolve(__dirname, '../stage/three/ThreeVolumetricStage.tsx'), 'utf8');
    expect(src).toContain('preloadParametricScripts(doc)');
    expect(src).toContain('compileParametric(l.parametricScript3d)');
    expect(src).toContain('compileAsync');
  });
});
