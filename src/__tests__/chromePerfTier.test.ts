import { describe, expect, it, beforeEach } from 'vitest';
import * as THREE from 'three';
import {
  getChromePerfPreference,
  getChromeTierProfile,
  probeWebGlCapabilities,
  resetWebGlProbeForTests,
  resolveChromePerfTier,
  setChromePerfPreference,
} from '../stage/chromePerfTier';
import { disposeObject3dResources } from '../stage/three/dispose3d';
import { buildSpaceNebula } from '../engine3d/scenes/presets';
import { buildProjectJsonExport, importProjectJson } from '../export/projectJson';
import { EMPTY_ASSET_LIBRARY, registerAsset } from '../assets/projectAssetLibrary';
import { createStarterProjectRecord } from '../data/starterProjects';

describe('Milestone 1 — Chrome perf tiers, GPU disposal & round-trip integrity', () => {
  beforeEach(() => {
    resetWebGlProbeForTests();
    window.localStorage.clear();
  });

  it('resolves explicit preferences and maps low-end profiles cleanly', () => {
    setChromePerfPreference('low');
    expect(getChromePerfPreference()).toBe('low');
    expect(resolveChromePerfTier()).toBe('low');

    const low = getChromeTierProfile('low');
    expect(low.maxDpr).toBe(1);
    expect(low.shadows).toBe(false);
    expect(low.ssao).toBe(false);
    expect(low.cssBloom).toBe(false);
    expect(low.assetTier).toBe('low');

    const cinema = getChromeTierProfile('cinema');
    expect(cinema.maxDpr).toBe(2);
    expect(cinema.shadows).toBe(true);
    expect(cinema.assetTier).toBe('high');
  });

  it('auto-drops to low tier when WebGL probes SwiftShader or small texture limits', () => {
    const fakeGl = {
      MAX_TEXTURE_SIZE: 0x0d33,
      RENDERER: 0x1f01,
      getExtension: () => null,
      getParameter: (param: number) => (param === 0x0d33 ? 4096 : 'Google SwiftShader'),
    } as unknown as WebGLRenderingContext;
    probeWebGlCapabilities(fakeGl);
    expect(resolveChromePerfTier('auto')).toBe('low');
  });

  it('declares uniform float uTime in space.nebula fragment shader', () => {
    const built = buildSpaceNebula({ seed: 1, density: 0.5 }, 'low');
    const sky = built.object.children[0] as THREE.Mesh;
    const mat = sky.material as THREE.ShaderMaterial;
    expect(mat.fragmentShader).toContain('uniform float uTime;');
    disposeObject3dResources(built.object);
  });

  it('preserves assetLibrary across project.json export and re-import', () => {
    const base = createStarterProjectRecord('editorial-pacing-9x16');
    base.assetLibrary = registerAsset(EMPTY_ASSET_LIBRARY, {
      id: 'asset-test-1',
      kind: 'image',
      name: 'Brand Mark',
      dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      at: '2026-12-04T00:00:00.000Z',
    }).library;
    const json = JSON.stringify(
      buildProjectJsonExport({
        project: base,
        includeDiagnostics: false,
        uiInteractionLog: [],
        renderDiagnostics: [],
      })
    );
    const reimported = importProjectJson(json);
    expect((reimported.assetLibrary as { assets: Array<{ id: string }> }).assets[0].id).toBe('asset-test-1');
  });
});
