/**
 * v0.14.4 — physical-sky environment wiring (G7, MP4 parity).
 *
 * Proves that envPreset "physicalSky" no longer silently falls through to the
 * default studio env-map, that the dome + 3-point studio rig helpers install
 * idempotently (so Stage and MP4 Export stay pixel-identical), and that both
 * renderers wire the SAME shared helpers.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyEnvironmentToGroup, getProceduralStudioEnvMap, syncPhysicalSkyScenes } from '../stage/three/materials3d';

const ROOT = path.resolve(__dirname, '../..');

describe('physicalSky environment (v0.14.4 G7)', () => {
  it('getProceduralStudioEnvMap("physicalSky") is a real sky, not the studio fall-through', () => {
    const sky = getProceduralStudioEnvMap('physicalSky');
    const studio = getProceduralStudioEnvMap('studio');
    expect(sky).not.toBe(studio); // separate cache entry — never a shared studio texture
    const skyData = sky.image.data as Float32Array;
    const studioData = studio.image.data as Float32Array;
    const width = sky.image.width;
    const height = sky.image.height;
    // Data row 0 is the zenith (v = 1): sky zenith must differ from studio.
    expect(skyData[0]).not.toBeCloseTo(studioData[0], 2);
    // Bottom row is the horizon (v = 0): sky horizon is bright and blue-dominant,
    // the studio floor is a dark bounce — the old fall-through failed this.
    const bottom = (height - 1) * width * 4;
    expect(skyData[bottom]).toBeGreaterThan(0.5); // horizon red ≈ 0.66
    expect(skyData[bottom + 2]).toBeGreaterThan(skyData[bottom]); // blue > red
    expect(studioData[bottom]).toBeLessThan(0.4); // studio floor stays dark
  });

  it('applyEnvironmentToGroup attaches the sky env-map, never the studio one', () => {
    const sky = getProceduralStudioEnvMap('physicalSky');
    const studio = getProceduralStudioEnvMap('studio');
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
    group.add(mesh);
    applyEnvironmentToGroup(group, 'physicalSky', 1, undefined);
    const mat = mesh.material as THREE.MeshStandardMaterial;
    expect(mat.envMap).toBe(sky);
    expect(mat.envMap).not.toBe(studio);
    // Switching away detaches the sky map (mirrors the per-frame re-apply).
    applyEnvironmentToGroup(group, 'studio', 1, undefined);
    expect(mat.envMap).toBe(studio);
    expect(mat.envMap).not.toBe(sky);
  });

  it('syncPhysicalSkyScenes installs the dome + studio rig idempotently and removes them cleanly', () => {
    const bg = new THREE.Group();
    const fg = new THREE.Group();
    const bounds = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    const getBounds = () => bounds;

    syncPhysicalSkyScenes({ background: bg, foreground: fg }, true, getBounds);
    const dome = bg.getObjectByName('m2mPhysicalSkyDome') as THREE.Mesh | undefined;
    expect(dome).toBeDefined();
    expect(dome!.material).toBeInstanceOf(THREE.ShaderMaterial);
    const rig = fg.getObjectByName('m2mPhysicalSkyRig');
    expect(rig).toBeDefined();
    expect(rig!.children).toHaveLength(3);
    expect(rig!.children.map((c) => c.name)).toEqual(['studio_rig_0', 'studio_rig_1', 'studio_rig_2']);

    // Idempotent: a second call must not stack domes or lights.
    syncPhysicalSkyScenes({ background: bg, foreground: fg }, true, getBounds);
    expect(bg.children.filter((c) => c.name === 'm2mPhysicalSkyDome')).toHaveLength(1);
    expect(fg.children.filter((c) => c.name === 'm2mPhysicalSkyRig')).toHaveLength(1);
    expect(fg.getObjectByName('m2mPhysicalSkyRig')!.children).toHaveLength(3);

    // Deactivation removes both nodes.
    syncPhysicalSkyScenes({ background: bg, foreground: fg }, false, getBounds);
    expect(bg.getObjectByName('m2mPhysicalSkyDome')).toBeUndefined();
    expect(fg.getObjectByName('m2mPhysicalSkyRig')).toBeUndefined();

    // Empty bounds must not throw — falls back to a safe fallback box.
    expect(() =>
      syncPhysicalSkyScenes({ background: bg, foreground: fg }, true, () => new THREE.Box3())
    ).not.toThrow();
    expect(bg.getObjectByName('m2mPhysicalSkyDome')).toBeDefined();
    syncPhysicalSkyScenes({ background: bg, foreground: fg }, false, getBounds);
  });

  it('Stage preview and MP4 Export wire the same shared physical-sky helpers', () => {
    for (const rel of ['src/stage/three/ThreeVolumetricStage.tsx', 'src/export/videoExportEngine.ts']) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(src, `${rel} must install the shared dome/rig helper`).toContain('syncPhysicalSkyScenes(');
      expect(src, `${rel} must track the effective physical-sky flag`).toContain('physicalSkyNeeded');
      expect(src, `${rel} must gate the background pass on the sky`).toContain('skyOn');
      expect(src, `${rel} must keep the shared per-layer env-map apply`).toContain('applyEnvironmentToGroup(');
    }
    // materials3d owns the env-map branch (no silent studio fall-through).
    const materials3d = fs.readFileSync(path.join(ROOT, 'src/stage/three/materials3d.ts'), 'utf8');
    expect(materials3d).toContain("preset === 'physicalSky'");
  });
});
