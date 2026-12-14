import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  createPointCloudDotMaterial,
  isEarthLandMask,
  sampleAnalyticalLattice,
  sampleEarthContinents,
  sampleObjectSurface,
  sampleSphericalCloud,
  allocateGroupPointCounts,
  sampleGroupSurface,
  updatePointCloudObjectDepthUniforms,
} from '../pointCloud3d';

describe('Phase B: Point-Cloud Surface Sampling & Object-Local Depth/Fresnel', () => {
  it('samples exact counts with unit normals across poisson, lattice, and random modes', () => {
    const geo = new THREE.SphereGeometry(0.8, 24, 16);
    for (const mode of ['poisson', 'lattice', 'random'] as const) {
      const a = sampleObjectSurface(geo, 180, 42, mode);
      const b = sampleObjectSurface(geo, 180, 42, mode);
      expect(a.positions.length).toBe(180 * 3);
      expect(a.normals.length).toBe(180 * 3);
      expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
      for (let i = 0; i < 180; i++) {
        const o = i * 3;
        const len = Math.hypot(a.normals[o], a.normals[o + 1], a.normals[o + 2]);
        expect(len).toBeCloseTo(1, 3);
      }
    }
    geo.dispose();
  });

  it('produces structured analytical lattices for primitives', () => {
    const cube = sampleAnalyticalLattice('roundedCube', 96, 1);
    const torus = sampleAnalyticalLattice('torus', 120, 1);
    expect(cube.positions.length).toBe(96 * 3);
    expect(torus.positions.length).toBe(120 * 3);
  });

  it('keeps earthContinents strictly on land by default and adds low-alpha silhouette dots when requested', () => {
    const landOnly = sampleEarthContinents(1500, 3);
    expect(landOnly.positions.length).toBe(1500 * 3);
    let oceanCount = 0;
    for (let i = 0; i < 1500; i++) {
      const o = i * 3;
      const nx = landOnly.normals[o];
      const ny = landOnly.normals[o + 1];
      const nz = landOnly.normals[o + 2];
      const latDeg = Math.asin(Math.max(-1, Math.min(1, ny))) * (180 / Math.PI);
      const lonDeg = Math.atan2(nz, nx) * (180 / Math.PI);
      if (!isEarthLandMask(latDeg, lonDeg)) oceanCount++;
    }
    expect(oceanCount).toBe(0);

    const withSil = sampleEarthContinents(200, 3, { silhouetteDots: true });
    expect(withSil.alphaScales).toBeDefined();
    expect(Array.from(withSil.alphaScales!).some((v) => v < 0.5)).toBe(true);
    expect(Array.from(withSil.alphaScales!).some((v) => v === 1)).toBe(true);
  });

  it('balances all modes across the full spherical domain and never leaks masked points', () => {
    for (const mode of ['auto', 'lattice', 'poisson', 'random'] as const) {
      const sphere = sampleSphericalCloud(800, 17, mode, 0.88);
      const bands = [0, 0, 0, 0];
      for (let i = 0; i < 800; i++) {
        const o = i * 3;
        const y = sphere.normals[o + 1];
        bands[Math.min(3, Math.floor((y + 1) * 2))]++;
        expect(Math.hypot(sphere.positions[o], sphere.positions[o + 1], sphere.positions[o + 2])).toBeCloseTo(0.88, 4);
      }
      for (const n of bands) expect(n).toBeGreaterThan(150);
      const globe = sampleEarthContinents(1200, 17, { mode });
      expect(Array.from(globe.positions)).toEqual(Array.from(sampleEarthContinents(1200, 17, { mode }).positions));
      for (let i = 0; i < 1200; i++) {
        const o = i * 3;
        const lat = THREE.MathUtils.radToDeg(Math.asin(globe.normals[o + 1]));
        const lon = THREE.MathUtils.radToDeg(Math.atan2(globe.normals[o + 2], globe.normals[o]));
        expect(isEarthLandMask(lat, lon)).toBe(true);
      }
      const shell = sampleEarthContinents(1200, 17, { mode, silhouetteDots: true });
      expect(Array.from(shell.positions.slice(0, 1020 * 3))).toEqual(Array.from(sampleEarthContinents(1020, 17, { mode }).positions));
      expect(Array.from(shell.alphaScales!.slice(1020)).every((v) => Math.abs(v - 0.22) < 1e-6)).toBe(true);
      expect(Array.from(shell.positions.slice(1020 * 3))).toEqual(Array.from(sampleSphericalCloud(180, (17 + 0x9e3779b1) | 0, mode, 0.88).positions));
    }
  });

  it('allocates all Group3D geometry kinds in a shared frame with clamped floors', () => {
    expect(allocateGroupPointCounts([100, 1], 100, [0, 0.25])).toEqual([74, 26]);
    expect(allocateGroupPointCounts([1, 1, 1], 9, [1, 1, 1])).toEqual([3, 3, 3]);
    expect(allocateGroupPointCounts([100, 1, 0], 3, [0, 0, 1])).toEqual([2, 1, 0]);
    const group = new THREE.Group();
    const a = new THREE.Mesh(new THREE.SphereGeometry(0.8, 16, 12)); a.position.x = -2; a.userData.groupPartId = 'large'; group.add(a);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.02)); b.position.x = 2; b.userData.groupPartId = 'slender'; b.userData.pointWeight = 0.3; group.add(b);
    const cloud = sampleGroupSurface(group, 100, 2, 'random');
    let slender = 0; for (let i = 0; i < 100; i++) if (cloud.positions[i * 3] > 1.9) slender++;
    expect(slender).toBe(30);
    expect(Array.from(cloud.positions)).toEqual(Array.from(sampleGroupSurface(group, 100, 2, 'random').positions));
  });

  it('allocates crease and boundary samples only when edgeEmphasis is enabled', () => {
    const box = new THREE.BoxGeometry(1, 1, 1);
    for (const mode of ['auto', 'lattice', 'poisson', 'random'] as const) {
      const cloud = sampleObjectSurface(box, 120, 7, mode, 1);
      expect(cloud.positions.length).toBe(360);
      for (let i = 0; i < 120; i++) {
        const o = i * 3;
        const axes = [cloud.positions[o], cloud.positions[o + 1], cloud.positions[o + 2]].filter((v) => Math.abs(Math.abs(v) - 0.5) < 1e-5);
        expect(axes.length).toBeGreaterThanOrEqual(2);
      }
    }
    const half = sampleObjectSurface(box, 100, 7, 'random', 0.5);
    let edges = 0; for (let i = 0; i < 100; i++) { const o = i * 3; if ([half.positions[o], half.positions[o + 1], half.positions[o + 2]].filter((v) => Math.abs(Math.abs(v) - 0.5) < 1e-5).length >= 2) edges++; }
    expect(edges).toBe(50);
    box.dispose();
  });

  it('computes object-local view-space depth bounds and exposes pointOpacity/fresnel uniforms', () => {
    const geo = new THREE.SphereGeometry(0.5, 8, 8);
    const mat = createPointCloudDotMaterial({
      particleSize: 0.03,
      opacity: 0.9,
      pointOpacity: 0.75,
      depthFade: 0.8,
      backfaceOpacity: 0.2,
      fresnelBoost: 0.6,
    });
    expect(mat.uniforms.uPointOpacity.value).toBeCloseTo(0.75, 5);
    expect(mat.uniforms.uFresnelBoost.value).toBeCloseTo(0.6, 5);

    const points = new THREE.Points(geo, mat);
    points.position.set(0, 0, 2);
    points.updateMatrixWorld(true);

    const cam = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 100);
    cam.position.set(0, 0, 14);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld(true);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();

    updatePointCloudObjectDepthUniforms(points, cam);
    expect(mat.uniforms.uObjectViewNear.value).toBeCloseTo(11.5, 1);
    expect(mat.uniforms.uObjectViewFar.value).toBeCloseTo(12.5, 1);
    geo.dispose();
    mat.dispose();
  });
});
