import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { motionDocSchema, normalizeMotionDoc } from '../types/motionDoc';
import { buildProceduralForegroundGroup, evaluateOscillateWave, updateProceduralForegroundGroup } from '../stage/three/proceduralForeground3d';
import { buildSheetGeometry, buildExtrudeGeometry } from '../stage/three/proceduralGeometry3d';
import { createProceduralPatternTexture } from '../stage/three/surfaceDetail3d';
import { createStudio3DMaterial } from '../stage/three/materials3d';
import { applyMaterialGraphToGroup } from '../stage/three/materialGraph3d';
import { resolveEffectiveFloorMode } from '../stage/three/sceneRig3d';
import { applyStudioEdits } from '../ai/studioEdits';
import { EMPTY_ASSET_LIBRARY, registerAsset, removeAsset, resolveProjectAsset } from '../assets/projectAssetLibrary';

describe('M2M Engine V6 Architecture (NEON + Claude Proposals & AI Asset Pipeline)', () => {
  it('1. Sheet3D & Extrude3D(depth=0) build subdivided planar silhouettes with normalized [0..1] UVs', () => {
    const path = 'M 10 10 L 90 10 L 90 90 L 10 90 Z';
    const sheet = buildSheetGeometry(path, 2, 24);
    const zeroExtrude = buildExtrudeGeometry(path, 0, 24);
    expect(sheet.getAttribute('position').count).toBeGreaterThan(24);
    expect(zeroExtrude.getAttribute('position').count).toBe(sheet.getAttribute('position').count);
    const uv = sheet.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      expect(uv.getX(i)).toBeGreaterThanOrEqual(-1e-5);
      expect(uv.getX(i)).toBeLessThanOrEqual(1 + 1e-5);
      expect(uv.getY(i)).toBeGreaterThanOrEqual(-1e-5);
      expect(uv.getY(i)).toBeLessThanOrEqual(1 + 1e-5);
    }
    sheet.dispose();
    zeroExtrude.dispose();
  });

  it('2. radialArray distributes scaled Primitive3D instances at true radius without collapsing to center', () => {
    const doc = motionDocSchema.parse({
      title: 'Radial Test',
      renderMode: 'hybridCinema',
      beats: [
        {
          id: 'b1',
          role: 'hook',
          durationSec: 3,
          layers: [
            {
              id: 'g1',
              kind: 'model3d',
              assembly3d: 'Group3D',
              parts3d: [
                {
                  id: 'beads',
                  kind: 'Primitive3D',
                  primitiveShape: 'sphere',
                  scale: [0.12, 0.12, 0.12],
                  radialArray: { count: 6, radius: 0.8, phaseStep: 0.2, yOffset: 0, tiltOutDeg: 0, jitterSeed: 0 },
                },
              ],
            },
          ],
        },
      ],
    });
    const group = buildProceduralForegroundGroup(doc.beats[0].layers[0]);
    const partGroup = group.getObjectByName('group3d-part-beads')!;
    expect(partGroup).toBeDefined();
    expect(partGroup.scale.x).toBe(1);
    // v0.14.9 (Fix 3): a rigid radial set is ONE draw call (InstancedMesh)
    // instead of one Group per bead. The distribution guarantees move to the
    // per-instance matrices.
    expect(partGroup.children).toHaveLength(1);
    const inst = partGroup.children[0] as THREE.InstancedMesh;
    expect(inst.isInstancedMesh).toBe(true);
    expect(inst.count).toBe(6);
    const m = new THREE.Matrix4();
    inst.getMatrixAt(0, m);
    const pos = new THREE.Vector3().setFromMatrixPosition(m);
    expect(Math.hypot(pos.x, pos.z)).toBeCloseTo(0.8, 3);
    const scl = new THREE.Vector3().setFromMatrixScale(m);
    expect(scl.x).toBeCloseTo(0.12, 3);
    // Every instance sits on the authored radius, none collapse to centre.
    for (let i = 0; i < inst.count; i++) {
      inst.getMatrixAt(i, m);
      const p = new THREE.Vector3().setFromMatrixPosition(m);
      expect(Math.hypot(p.x, p.z)).toBeCloseTo(0.8, 3);
      expect(Number.isFinite(p.y)).toBe(true);
    }
  });

  it('3. Pivot3D hierarchy + 6-DOF oscillate waveforms + strict child material isolation work deterministically', () => {
    expect(evaluateOscillateWave(0, 'asymmetricStroke', 0.3)).toBeCloseTo(-1, 3);
    expect(evaluateOscillateWave(Math.PI * 2 * 0.3, 'asymmetricStroke', 0.3)).toBeCloseTo(1, 3);

    const doc = motionDocSchema.parse({
      title: 'Pivot Wing Test',
      renderMode: 'hybridCinema',
      beats: [
        {
          id: 'b1',
          role: 'hook',
          durationSec: 3,
          layers: [
            {
              id: 'butterfly',
              kind: 'model3d',
              assembly3d: 'Group3D',
              material3d: 'glossyVinylToy',
              primitiveColor: '#FFFFFF',
              materialGraph: { emissive: { color: '#FF00AA', peak: 1.4, rate: 'beat' } },
              parts3d: [
                {
                  id: 'wing-hinge',
                  kind: 'Pivot3D',
                  position: [0.08, 0, 0],
                  oscillate: { ampRotZ: 45, speed: 2, phaseOffset: 0, waveShape: 'asymmetricStroke', powerRatio: 0.35 },
                },
                {
                  id: 'wing-blade',
                  parentPartId: 'wing-hinge',
                  kind: 'Sheet3D',
                  geometryPathData: 'M 0 0 L 80 20 L 70 80 L 0 50 Z',
                  primitiveColor: '#07080D',
                  pbr: { sheen: 0.85, sheenColor: '#FF7A18', iridescence: 0.6 },
                },
              ],
            },
          ],
        },
      ],
    });
    const layer = doc.beats[0].layers[0];
    const group = buildProceduralForegroundGroup(layer);
    updateProceduralForegroundGroup(group, layer, 0.5, { filmTimeSec: 0.5, bpm: 120 });
    const hinge = group.getObjectByName('group3d-part-wing-hinge')!;
    expect(hinge.rotation.z).not.toBe(0);

    // Child material with explicit primitiveColor/pbr must be isolated from parent layer.materialGraph
    const bladeGroup = group.getObjectByName('group3d-part-wing-blade')!;
    const bladeMesh = bladeGroup.children[0] as THREE.Mesh;
    expect(bladeMesh.userData.isolatedMaterial).toBe(true);
    applyMaterialGraphToGroup(group, layer.materialGraph, 0, 120);
    const mat = bladeMesh.material as THREE.MeshPhysicalMaterial;
    expect(mat.emissiveIntensity).toBe(0);
    expect(mat.sheen).toBeCloseTo(0.85, 3);
    expect(mat.iridescence).toBeCloseTo(0.6, 3);
  });

  it('4. dark albedo contrast calibration & procedural surfaceMap patterns + floorMode resolve cleanly', () => {
    const darkMat = createStudio3DMaterial({ preset: 'pixarSoftClay', colorHex: '#07080D' }) as THREE.MeshPhysicalMaterial;
    expect(darkMat.sheen).toBeLessThanOrEqual(0.12);
    expect(darkMat.envMapIntensity).toBeLessThanOrEqual(0.42);

    const veinTex = createProceduralPatternTexture({
      kind: 'veins',
      primaryColor: '#FF7A18',
      secondaryColor: '#090A0F',
      scale: 6,
      seed: 3,
      lineWidth: 2.5,
    }, 64);
    expect(veinTex.image.width).toBe(64);

    const doc = motionDocSchema.parse({ title: 'Floor', background: { floorMode: 'none' }, beats: [{ id: 'b1', role: 'hook', durationSec: 3, layers: [] }] });
    expect(resolveEffectiveFloorMode(doc.background)).toBe('none');
  });

  it('5. thingDefinitions compile mirror symmetry & colorSlots deterministically into Group3D parts', () => {
    const parsed = motionDocSchema.parse({
      title: 'Thing Compiler',
      renderMode: 'hybridCinema',
      thingDefinitions: [
        {
          id: 'winged-bot',
          name: 'Winged Bot',
          defaultSlots: { wing: '#FF5500' },
          parts: [
            { id: 'body', kind: 'Primitive3D', primitiveShape: 'capsule', scale: [0.25, 0.7, 0.25] },
            {
              id: 'wing',
              kind: 'Sheet3D',
              geometryPathData: 'M 0 0 L 70 15 L 60 75 L 0 40 Z',
              position: [0.1, 0.05, 0],
              pivot: [0.05, 0, 0],
              colorSlot: 'wing',
              oscillate: { ampRotZ: 38, speed: 2.4, waveShape: 'asymmetricStroke' },
              symmetry: { kind: 'mirror', axis: 'x' },
            },
          ],
        },
      ],
      beats: [
        {
          id: 'b1',
          role: 'hook',
          durationSec: 3,
          layers: [
            {
              id: 'hero',
              kind: 'model3d',
              thingInstance: { thingId: 'winged-bot', slots: { wing: '#22D3EE' } },
            },
          ],
        },
      ],
    });
    const norm = normalizeMotionDoc(parsed);
    const hero = norm.beats[0].layers[0];
    expect(hero.assembly3d).toBe('Group3D');
    expect(hero.parts3d).toHaveLength(3);
    const rightWing = hero.parts3d!.find((p) => p.id === 'wing')!;
    const leftWing = hero.parts3d!.find((p) => p.id === 'wing_mirror')!;
    expect(rightWing.primitiveColor).toBe('#22D3EE');
    expect(leftWing.position![0]).toBeCloseTo(-0.1, 4);
    expect(leftWing.oscillate!.ampRotZ).toBeCloseTo(-38, 4);
  });

  it('6. studioEdits resolves exact case-sensitive assetId/name, duplicates layers, and arranges touching circles', () => {
    const at = '2026-12-07T00:00:00Z';
    const brokenUsdc = 'data:image/png;base64,YnJva2Vu';
    const realUSDC = 'data:image/png;base64,cmVhbFVTRENQTkc=';
    let lib = registerAsset(EMPTY_ASSET_LIBRARY, { kind: 'image', name: 'usdc', dataUrl: brokenUsdc, at }).library;
    lib = registerAsset(lib, { kind: 'image', name: 'USDC.png', dataUrl: realUSDC, at }).library;

    expect(resolveProjectAsset(lib, 'USDC.png')?.dataUrl).toBe(realUSDC);
    expect(resolveProjectAsset(lib, 'usdc')?.dataUrl).toBe(brokenUsdc);

    const base = motionDocSchema.parse({
      title: 'Coin Ring',
      format: { aspectRatio: '9:16', fps: 30, posterizeFps: 0 },
      beats: [
        {
          id: 'beat-1',
          role: 'hook',
          durationSec: 3,
          layers: [
            { id: 'coin-1', kind: 'media', name: 'BTC', mediaKind: 'image', mediaUrl: brokenUsdc, mediaShape: 'circle', x: 50, y: 50, widthPct: 14 },
          ],
        },
      ],
    });

    const edited = applyStudioEdits(
      base,
      [
        { operation: 'arrangeCircular', targetIds: ['coin-1'], options: { cx: 50, cy: 50, radiusPct: 22, count: 8, touching: true } },
        { operation: 'patchLayer', targetIds: ['coin-1'], options: { patch: { assetId: 'USDC.png' } } },
        { operation: 'groupLayers', targetIds: ['coin-1', 'coin-1_ring_1'], options: { groupId: 'motion' } },
      ],
      undefined,
      [],
      lib,
    );

    expect(edited.beats[0].layers).toHaveLength(8);
    expect(edited.beats[0].layers[0].mediaUrl).toBe(realUSDC);
    expect(edited.beats[0].layers[0].groupId).toBe('motion');
    const afterRemove = removeAsset(lib, resolveProjectAsset(lib, 'usdc')!.asset.id);
    expect(afterRemove.assets).toHaveLength(1);
    expect(afterRemove.assets[0].name).toBe('USDC.png');
  });
});
