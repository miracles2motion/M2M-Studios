/**
 * Scene presets (systems/nature specs, Phase G): desert.noon, alpine.dusk, ocean.calm, space.nebula.
 * Each reuses the shared terrain, sky and scatter code from forest.ts. Water and starfield have no textures.
 * Budgets are counted from the geometry actually built, so they cannot drift from the real output.
 */
import * as THREE from 'three';
import { z } from 'zod';
import { num } from '../clamp';
import { scatterPlacements, placementMatrices } from '../scatter';
import { terrainHeight, type TerrainShape } from '../noise';
import { buildPineGeometry } from '../gen/pine';
import { buildTerrain, buildSky, type SkyStyle } from './forest';
import { createStudio3DMaterial } from '../../stage/three/materials3d';
import type { Budget, Lint, Tier } from '../types';
import type { SceneBuild } from './forest';

const AREA = 5.6;

/** Per-tier counts and terrain resolution. Same tiers as the forest (Nature spec section 8). */
export const PRESET_LIMITS: Record<Tier, { props: number; terrain: number; stars: number; waterRes: number }> = {
  low: { props: 40, terrain: 96, stars: 800, waterRes: 48 },
  mid: { props: 120, terrain: 128, stars: 1600, waterRes: 64 },
  high: { props: 240, terrain: 192, stars: 3000, waterRes: 96 },
};

export const presetSchema = z.object({
  seed: num(0, 999999, 1),
  density: num(0, 1, 0.6),
});
export type PresetParams = z.infer<typeof presetSchema>;

/** Sum of real triangles and instances across the built object. Points and lines count as zero triangles. */
export function countBudget(root: THREE.Object3D): Budget {
  let tris = 0, instances = 0, drawCalls = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh & THREE.InstancedMesh;
    if (!m.isMesh && !(o as THREE.Points).isPoints) return;
    drawCalls += 1;
    if ((o as THREE.Points).isPoints) { instances += ((o as THREE.Points).geometry.attributes.position?.count ?? 0); return; }
    const geo = m.geometry;
    const per = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
    if (m.isInstancedMesh) { tris += per * m.count; instances += m.count; } else tris += per;
  });
  return { tris: Math.round(tris), instances, drawCalls };
}

function propCount(p: PresetParams, tier: Tier): number {
  return Math.round(PRESET_LIMITS[tier].props * p.density);
}

function finish(name: string, root: THREE.Group, lints: Lint[], update: (t: number) => void): SceneBuild {
  root.name = name;
  return { object: root, budget: countBudget(root), lints, update };
}

/* ---------- desert.noon: low dunes, blue noon sky, cacti and rocks ---------- */

const DESERT_SKY: SkyStyle = { horizon: '#DDF0FF', zenith: '#2F86D6', sunDir: [0.2, 0.9, -0.3], sunColour: '#FFF1D0' };

function desertColour(h: number, slope: number): THREE.Color {
  if (slope > 0.5) return new THREE.Color('#C9A46A');
  if (h < -0.05) return new THREE.Color('#E8C98E');
  return new THREE.Color('#F2D7A0');
}

export function buildDesertNoon(input: PresetParams, tier: Tier): SceneBuild {
  const lints: Lint[] = [];
  const shape: TerrainShape = { seed: input.seed, amp: 0.35, scale: 0.3 };
  const root = new THREE.Group();
  root.add(buildSky(DESERT_SKY));
  root.add(buildTerrain(PRESET_LIMITS[tier].terrain, shape, desertColour, AREA));
  const count = propCount(input, tier);
  const cactus = new THREE.CapsuleGeometry(0.05, 0.22, 4, 8);
  const cacti = scatterPlacements({ seed: input.seed + 303, count: Math.round(count * 0.6), area: AREA * 0.9, clump: 0.2, terrain: shape, clumpSeed: input.seed + 11 });
  const cactiMesh = new THREE.InstancedMesh(cactus, createStudio3DMaterial({ preset: 'pixarSoftClay', colorHex: '#4F8F4A' }), Math.max(1, cacti.length));
  cactiMesh.count = cacti.length;
  const cm = placementMatrices(cacti, 0.9);
  for (let i = 0; i < cacti.length; i++) cactiMesh.setMatrixAt(i, new THREE.Matrix4().fromArray(cm, i * 16));
  cactiMesh.instanceMatrix.needsUpdate = true;
  root.add(cactiMesh);
  const rocks = scatterPlacements({ seed: input.seed + 404, count: Math.round(count * 0.4), area: AREA * 0.9, clump: 0.1, terrain: shape, clumpSeed: input.seed + 13 });
  const rockMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.2, 0), createStudio3DMaterial({ preset: 'mattePaperCraft', colorHex: '#A8927A' }), Math.max(1, rocks.length));
  rockMesh.count = rocks.length;
  const rm = placementMatrices(rocks, 0.5);
  for (let i = 0; i < rocks.length; i++) rockMesh.setMatrixAt(i, new THREE.Matrix4().fromArray(rm, i * 16));
  rockMesh.instanceMatrix.needsUpdate = true;
  root.add(rockMesh);
  return finish('desert-noon', root, lints, () => {});
}

/* ---------- alpine.dusk: high ridges with snow, violet dusk, pines in the valleys ---------- */

const ALPINE_SKY: SkyStyle = { horizon: '#FBCFE8', zenith: '#5B4BC4', sunDir: [-0.5, 0.15, -0.8], sunColour: '#FFC8A2' };

function alpineColour(h: number, slope: number): THREE.Color {
  if (h > 0.55) return new THREE.Color('#F4F7FB');
  if (slope > 0.45) return new THREE.Color('#7C8794');
  if (h < 0.1) return new THREE.Color('#3E6B4A');
  return new THREE.Color('#4F7D55');
}

export function buildAlpineDusk(input: PresetParams, tier: Tier): SceneBuild {
  const lints: Lint[] = [];
  const shape: TerrainShape = { seed: input.seed, amp: 1.5, scale: 0.7 };
  const root = new THREE.Group();
  root.add(buildSky(ALPINE_SKY));
  root.add(buildTerrain(PRESET_LIMITS[tier].terrain, shape, alpineColour, AREA));
  const count = propCount(input, tier);
  const placements = scatterPlacements({ seed: input.seed + 505, count, area: AREA * 0.9, clump: 0.6, terrain: shape, clumpSeed: input.seed + 17 });
  const segs = tier === 'low' ? 8 : 12;
  const pines = new THREE.InstancedMesh(buildPineGeometry(segs), createStudio3DMaterial({ preset: 'pixarSoftClay', colorHex: '#2E4A5A' }), Math.max(1, placements.length));
  pines.count = placements.length;
  const pm = placementMatrices(placements, 0.5);
  for (let i = 0; i < placements.length; i++) pines.setMatrixAt(i, new THREE.Matrix4().fromArray(pm, i * 16));
  pines.instanceMatrix.needsUpdate = true;
  root.add(pines);
  return finish('alpine-dusk', root, lints, () => {});
}

/* ---------- ocean.calm: a gentle sea, film-time waves, buoys ---------- */

const OCEAN_SKY: SkyStyle = { horizon: '#CFEFFB', zenith: '#2F8FD8', sunDir: [0.4, 0.35, -0.85], sunColour: '#FFF4D6' };

/** Wave height at (x, z, t). Sum of two travelling sines, amplitude 0.04 world units. */
export function waveHeight(x: number, z: number, t: number): number {
  return 0.025 * Math.sin(1.7 * x + 0.9 * t) + 0.015 * Math.sin(1.1 * z - 0.7 * t + 0.6 * x);
}

export function buildOceanCalm(input: PresetParams, tier: Tier): SceneBuild {
  const lints: Lint[] = [];
  const root = new THREE.Group();
  root.add(buildSky(OCEAN_SKY));
  const res = PRESET_LIMITS[tier].waterRes;
  const geo = new THREE.PlaneGeometry(AREA * 1.6, AREA * 1.6, res, res);
  geo.rotateX(-Math.PI / 2);
  const waterMat =
    tier === 'low'
      ? createStudio3DMaterial({ preset: 'glossyVinylToy', colorHex: '#2A8FC7' })
      : new THREE.MeshPhysicalMaterial({
          color: '#2A8FC7',
          roughness: 0.14,
          metalness: 0.08,
          clearcoat: 1.0,
          clearcoatRoughness: 0.08,
          ior: 1.333,
          reflectivity: 0.9,
        });
  const water = new THREE.Mesh(geo, waterMat);
  water.name = 'ocean-water';
  root.add(water);
  const base = Float32Array.from(geo.attributes.position.array as Float32Array);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  let lastT = -1;
  const update = (t: number) => {
    if (tier === 'low' && lastT >= 0) return;
    if (Math.abs(t - lastT) < 0.001 && lastT >= 0) return;
    lastT = t;
    for (let i = 0; i < pos.count; i++) pos.setY(i, waveHeight(base[i * 3], base[i * 3 + 2], t));
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  };
  update(0);
  const buoyCount = Math.round(12 * input.density);
  const buoys = scatterPlacements({ seed: input.seed + 606, count: buoyCount, area: AREA * 0.9, clump: 0, terrain: { seed: 0, amp: 0, scale: 1 }, clumpSeed: input.seed + 19 });
  const buoyMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 10), createStudio3DMaterial({ preset: 'glossyVinylToy', colorHex: '#E4572E' }), Math.max(1, buoys.length));
  buoyMesh.count = buoys.length;
  const bm = placementMatrices(buoys, 0.6);
  const buoyMat = new THREE.Matrix4();
  const buoyPos = new THREE.Vector3();
  const buoyQuat = new THREE.Quaternion();
  const buoyEuler = new THREE.Euler();
  const buoyScale = new THREE.Vector3();
  const updateOcean = (t: number) => {
    update(t);
    for (let i = 0; i < buoys.length; i++) {
      buoyMat.fromArray(bm, i * 16);
      buoyMat.decompose(buoyPos, buoyQuat, buoyScale);
      const wy = waveHeight(buoyPos.x, buoyPos.z, t);
      const slopeX = (waveHeight(buoyPos.x + 0.05, buoyPos.z, t) - wy) * 6;
      const slopeZ = (waveHeight(buoyPos.x, buoyPos.z + 0.05, t) - wy) * 6;
      buoyEuler.set(slopeZ, 0, -slopeX);
      buoyQuat.setFromEuler(buoyEuler);
      buoyPos.y = wy + 0.025;
      buoyMat.compose(buoyPos, buoyQuat, buoyScale);
      buoyMesh.setMatrixAt(i, buoyMat);
    }
    buoyMesh.instanceMatrix.needsUpdate = true;
  };
  updateOcean(0);
  root.add(buoyMesh);
  return finish('ocean-calm', root, lints, updateOcean);
}

/* ---------- space.nebula: a starfield and a noise nebula on the sky dome ---------- */

const NEBULA_VERT = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const NEBULA_FRAG = `
  uniform float uTime;
  varying vec3 vDir;
  float h(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7))) * 43758.5453); }
  float n(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
    float a=h(i), b=h(i+vec3(1,0,0)), c=h(i+vec3(0,1,0)), d=h(i+vec3(1,1,0));
    float e=h(i+vec3(0,0,1)), g=h(i+vec3(1,0,1)), k=h(i+vec3(0,1,1)), m=h(i+vec3(1,1,1));
    return mix(mix(mix(a,b,f.x),mix(c,d,f.x),f.y), mix(mix(e,g,f.x),mix(k,m,f.x),f.y), f.z); }
  float fbm(vec3 p){ float s=0.0, a=0.5; for(int i=0;i<4;i++){ s+=a*n(p); p*=2.03; a*=0.5; } return s; }
  void main(){
    float d = fbm(vDir * 2.4 + vec3(0.0, 0.0, uTime * 0.02));
    vec3 deep = vec3(0.04, 0.05, 0.14);
    vec3 violet = vec3(0.42, 0.18, 0.62);
    vec3 teal = vec3(0.10, 0.62, 0.66);
    vec3 col = mix(deep, violet, smoothstep(0.35, 0.7, d));
    col = mix(col, teal, smoothstep(0.55, 0.85, d) * 0.7);
    gl_FragColor = vec4(col, 1.0);
  }`;

export function buildSpaceNebula(input: PresetParams, tier: Tier): SceneBuild {
  const lints: Lint[] = [];
  const root = new THREE.Group();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: NEBULA_VERT, fragmentShader: NEBULA_FRAG,
  }));
  root.add(sky);
  const count = Math.round(PRESET_LIMITS[tier].stars * (0.5 + input.density * 0.5));
  const rng = mulberry(input.seed + 707);
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = rng() * 2 - 1, th = rng() * Math.PI * 2, r = 9 + rng() * 2;
    const s = Math.sqrt(1 - u * u);
    positions[i * 3] = r * s * Math.cos(th); positions[i * 3 + 1] = r * u; positions[i * 3 + 2] = r * s * Math.sin(th);
  }
  const stars = new THREE.BufferGeometry();
  stars.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(stars, new THREE.PointsMaterial({ color: '#E8F0FF', size: 0.035, sizeAttenuation: true }));
  root.add(points);
  const update = (t: number) => {
    (sky.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
    points.rotation.y = t * 0.01; // slow drift on film time
  };
  return finish('space-nebula', root, lints, update);
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export const PRESET_BUILDERS: Record<string, (p: PresetParams, tier: Tier) => SceneBuild> = {
  'desert.noon': buildDesertNoon,
  'alpine.dusk': buildAlpineDusk,
  'ocean.calm': buildOceanCalm,
  'space.nebula': buildSpaceNebula,
};
export { terrainHeight };
