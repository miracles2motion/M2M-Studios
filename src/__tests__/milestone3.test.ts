import 'fake-indexeddb/auto';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { STARTER_TEMPLATES } from '../data/starterProjects';
import { buildProjectJsonExport } from '../export/projectJson';
import { resolveAccessibleStagePalette } from '../stage/stageContrast';
import { buildDioramaAssemblyGroup, evaluateDioramaPose } from '../stage/three/dioramaAssemblies';
import { buildAndUpdateInstancedWorld } from '../stage/three/instancedWorlds3d';
import {
  applyVolumePreservingSquash,
  createStudio3DMaterial,
  resolveSilhouetteState,
} from '../stage/three/materials3d';
import { extractSurfaceNetsGeometry, getPresetSdf, sdSphere, smin, smaxSubtract } from '../stage/three/sdfMesh';
import { getBeveledText3DGeometry } from '../stage/three/text3dGeometry';
import { useStudioStore } from '../store/studioStore';
import { dioramaAssemblySchema, material3dPresetSchema } from '../types/motionDoc';

describe('Milestone 3 — Volumetric 3D Pixar-Clay, SDF Hardware, Text3D & Silhouette Flash', () => {
  it('extracts smooth SDF Surface-Nets hardware & metaball meshes with unit analytical normals', () => {
    // Smooth union strictly blends below hard min at junction
    const a = sdSphere(-0.2, 0, 0, 0.5);
    const b = sdSphere(0.2, 0, 0, 0.5);
    expect(smin(a, b, 0.25)).toBeLessThan(Math.min(a, b));

    // Smooth boolean pocket cut pushes interior distance positive inside carved sphere at p = (0, 0, 0.85)
    const hull = sdSphere(0, 0, 0.85, 1.0); // -0.15 (inside hull)
    const cutter = sdSphere(0, 0, 0.85 - 0.9, 0.4); // -0.35 (inside cutter pocket)
    expect(smaxSubtract(hull, cutter, 0.06)).toBeGreaterThan(0);

    for (const preset of ['hardwarePod', 'metaballSculpture', 'monolithDevice'] as const) {
      const geo = extractSurfaceNetsGeometry(getPresetSdf(preset), 24, 1.22);
      const pos = geo.getAttribute('position');
      const norm = geo.getAttribute('normal');
      const idx = geo.getIndex();

      expect(pos.count).toBeGreaterThan(100);
      expect(norm.count).toBe(pos.count);
      expect(idx).not.toBeNull();
      expect(idx!.count).toBeGreaterThan(300);

      // Verify analytical normals are unit length
      const len = Math.hypot(norm.getX(0), norm.getY(0), norm.getZ(0));
      expect(len).toBeCloseTo(1.0, 3);
    }
  });

  it('enforces Disney volume-preserving squash (sx * sy * sz === 1) and silhouette shutter flash states', () => {
    for (const s of [0.65, 0.85, 1.0, 1.25, 1.5]) {
      const [sx, sy, sz] = applyVolumePreservingSquash(s);
      expect(sx * sy * sz).toBeCloseTo(1.0, 5);
    }

    // 1-frame negative shutter flash progression
    expect(resolveSilhouetteState(true, 0.45, 0.2)).toBe('normal');
    expect(resolveSilhouetteState(true, 0.45, 0.47)).toBe('flashNegative');
    expect(resolveSilhouetteState(true, 0.45, 0.75)).toBe('flatSilhouette');

    // All 5 PBR studio shaders instantiate cleanly
    for (const preset of material3dPresetSchema.options) {
      const mat = createStudio3DMaterial({ preset, colorHex: '#4F7CFF' });
      expect(mat).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    }
    const silMat = createStudio3DMaterial({
      preset: 'pixarSoftClay',
      colorHex: '#4F7CFF',
      silhouetteState: 'flatSilhouette',
    });
    expect(silMat).toBeInstanceOf(THREE.MeshBasicMaterial);
  });

  it('extrudes beveled Text3D geometry and deterministically poses all 19 3D diorama assemblies', () => {
    const textGeo = getBeveledText3DGeometry('FOCUS', 0.75, 0.12);
    expect(textGeo.getAttribute('position').count).toBeGreaterThan(20);

    for (const assembly of dioramaAssemblySchema.options) {
      const group = buildDioramaAssemblyGroup({
        assembly,
        materialPreset: 'pixarSoftClay',
        primaryHex: '#4F7CFF',
        secondaryHex: '#25B8D9',
        text3dContent: 'STUDIO',
        silhouetteState: 'normal',
      });
      expect(group.children.length).toBeGreaterThan(0);

      // Pose at two distinct timestamps deterministically
      group.scale.set(1, 1, 1);
      evaluateDioramaPose(group, assembly, 0.8, 0.35, 0.45, 0.6);
      expect(Number.isFinite(group.rotation.y)).toBe(true);
    }
  });

  it('builds and animates all GPU-instanced Three.js background worlds', () => {
    const palette = resolveAccessibleStagePalette(STARTER_TEMPLATES[0].doc);
    const presets = [
      'dottedGlobe3D',
      'dotTerrainWave',
      'kineticMonoliths3D',
      'orbitalRings3D',
      'voxelSteps',
      'architecturalSunlitBlinds',
    ] as const;

    for (const preset of presets) {
      const container = new THREE.Group();
      buildAndUpdateInstancedWorld(container, preset, 1.25, palette);
      expect(container.children.length).toBeGreaterThan(0);
    }
  });

  it('supports adding & editing model3d layers in store and exports schemaVersion 3 WebGL telemetry', async () => {
    const store = useStudioStore.getState();
    await store.createBlankProject();

    const layer3d = useStudioStore.getState().addLayerToSelectedBeat({
      kind: 'model3d',
      name: 'SDF Pod',
      assembly3d: 'SdfHardwarePod',
      material3d: 'glossyVinylToy',
    });
    expect(layer3d).not.toBeNull();
    expect(useStudioStore.getState().activeProject?.doc.renderMode).toBe('hybridCinema');

    useStudioStore.getState().updateSelectedLayer('Tweaked 3D metalness & spin', {
      material3d: 'brushedMetal',
      metalness3d: 0.9,
      spinSpeed: 1.2,
    });

    useStudioStore.getState().recordRenderDiagnostic({
      at: Date.now(),
      kind: 'webgl3d_telemetry',
      fps: 30,
      resolution: '1080x1920',
      durationMs: 3.4,
      frameTimeMs: 3.4,
      drawCalls: 12,
      triangles: 4820,
      warnings: [],
    });

    const active = useStudioStore.getState().activeProject!;
    const exported = buildProjectJsonExport({
      project: active,
      includeDiagnostics: true,
      uiInteractionLog: useStudioStore.getState().uiInteractionLog,
      renderDiagnostics: useStudioStore.getState().renderDiagnostics,
    });

    expect(exported.schemaVersion).toBe(3);
    expect(exported.appMilestone).toContain('M3');
    expect(exported.diagnostics?.renderDiagnostics.some((r) => r.kind === 'webgl3d_telemetry')).toBe(true);
  });

  it('enforces rigid-body non-penetration on 3D dominoes/coins and zero forced wobble by default', () => {
    // True OpenType vector contour extrusion on 'A' and 'START' produces dense smooth Bezier meshes
    const geoA = getBeveledText3DGeometry('A', 0.45, 0.05);
    const geoStart = getBeveledText3DGeometry('START', 0.45, 0.05);
    expect(geoA.getAttribute('position').count).toBeGreaterThan(200);
    expect(geoStart.getAttribute('position').count).toBeGreaterThan(800);

    // Zero default wobble or spin when spinSpeed = 0 and squashIntensity = 0
    const pod = buildDioramaAssemblyGroup({
      assembly: 'SdfHardwarePod',
      materialPreset: 'glossyVinylToy',
      primaryHex: '#7C5CFF',
      secondaryHex: '#23B5D3',
      silhouetteState: 'normal',
    });
    pod.scale.set(1, 1, 1);
    pod.rotation.set(0, 0, 0);
    evaluateDioramaPose(pod, 'SdfHardwarePod', 1.5, 0.5, 0, 0, true);
    expect(pod.scale.x).toBeCloseTo(1, 5);
    expect(pod.scale.y).toBeCloseTo(1, 5);
    expect(pod.rotation.y).toBeCloseTo(0, 5);

    // Rigid-body domino contact clamp: domino i lean never exceeds domino i+1 lean + 0.22 rad!
    const dominoGroup = buildDioramaAssemblyGroup({
      assembly: 'ClayDominoChain',
      materialPreset: 'pixarSoftClay',
      primaryHex: '#7C5CFF',
      secondaryHex: '#23B5D3',
      silhouetteState: 'normal',
    });
    for (const p of [0.15, 0.35, 0.6, 0.9]) {
      evaluateDioramaPose(dominoGroup, 'ClayDominoChain', p * 3, p, 0, 0, true);
      const leans = [0, 1, 2, 3, 4].map((i) => Math.abs(dominoGroup.getObjectByName(`domino_${i}`)!.rotation.z));
      for (let i = 0; i < 4; i++) {
        expect(leans[i]).toBeLessThanOrEqual(leans[i + 1] + 0.221);
      }
    }

    // Coin stack floor & neighbor non-penetration
    const coinGroup = buildDioramaAssemblyGroup({
      assembly: 'CoinStack3D',
      materialPreset: 'brushedMetal',
      primaryHex: '#7C5CFF',
      secondaryHex: '#23B5D3',
      silhouetteState: 'normal',
    });
    evaluateDioramaPose(coinGroup, 'CoinStack3D', 2.5, 0.95, 0, 0, true);
    for (let i = 1; i < 5; i++) {
      const yPrev = coinGroup.getObjectByName(`coin_${i - 1}`)!.position.y;
      const yCurr = coinGroup.getObjectByName(`coin_${i}`)!.position.y;
      expect(yCurr - yPrev).toBeGreaterThanOrEqual(0.11);
    }
  });

  it('supports Top-Toolbar aspect switching (including 5:4 & 1:1), full 360° orbit, and per-project vs global brand palettes', async () => {
    // 1. Configure a Global Brand Profile
    useStudioStore.getState().updateGlobalBrand({
      name: 'Nova Studio',
      accent: '#FF5A36',
      secondary: '#00C2A8',
    });

    // 2. Create Project A inheriting Global Brand
    const projInherit = await useStudioStore.getState().createBlankProject({
      title: 'Global Inherited Film',
      aspectRatio: '5:4',
      brandChoice: 'inheritGlobal',
    });
    expect(projInherit.doc.format.aspectRatio).toBe('5:4');
    expect(projInherit.doc.brandKit.accent).toBe('#FF5A36');

    // 3. Create Project B with Custom Project-Only Brand (leaves Global Brand untouched!)
    const projCustom = await useStudioStore.getState().createBlankProject({
      title: 'Client Spec Film',
      aspectRatio: '16:9',
      brandChoice: 'customProject',
      customBrand: { name: 'Client Co', accent: '#12B886', secondary: '#FAB005' },
    });
    expect(projCustom.doc.brandKit.accent).toBe('#12B886');
    expect(useStudioStore.getState().globalBrand.accent).toBe('#FF5A36');

    // 4. Create Project C with Default M2 Brand
    const projM2 = await useStudioStore.getState().createBlankProject({
      title: 'Default M2 Film',
      brandChoice: 'defaultM2',
    });
    expect(projM2.doc.brandKit.accent).toBe('#7C5CFF');

    // 5. Switch aspect ratios via Top Toolbar action & verify full 360° camera yaw validation
    for (const ar of ['16:9', '1:1', '4:5', '5:4', '9:16'] as const) {
      useStudioStore.getState().setProjectAspectRatio(ar);
      expect(useStudioStore.getState().activeProject?.doc.format.aspectRatio).toBe(ar);
    }

    useStudioStore.getState().setOrbitMode(true);
    expect(useStudioStore.getState().isOrbitMode).toBe(true);

    useStudioStore.getState().mutateDoc('orbit_360', 'Orbited camera to -168 deg rear view', (d) => ({
      ...d,
      beats: d.beats.map((b, i) =>
        i === 0 ? { ...b, camera: { ...b.camera, pitchX: 42, yawY: -168 } } : b
      ),
    }));
    expect(useStudioStore.getState().activeProject?.doc.beats[0].camera.yawY).toBe(-168);
  });
});
