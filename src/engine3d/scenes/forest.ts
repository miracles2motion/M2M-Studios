import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { z } from 'zod';
import { num, oneOf } from '../clamp';
import { buildPineGeometry, PINE_TRIS_PER_SEGMENT } from '../gen/pine';
import { SEASON_PALETTE } from '../gen/tree';
import { scatterPlacements, placementMatrices } from '../scatter';
import { terrainHeight, type TerrainShape } from '../noise';
import { applyWind, createWindUniforms, type WindUniforms } from '../wind';
import { createStudio3DMaterial } from '../../stage/three/materials3d';
import type { Budget, Lint, Tier } from '../types';

/** Scene limits from the Nature spec section 8. Counts are clamped per tier. */
export const FOREST_LIMITS: Record<Tier, { pines: number; bushes: number; terrain: number }> = {
  low: { pines: 150, bushes: 40, terrain: 96 },
  // Worst case at mid (400 pines, 80 bushes) is about 142k triangles, under the 150k limit.
  mid: { pines: 400, bushes: 80, terrain: 128 },
  high: { pines: 600, bushes: 200, terrain: 192 },
};

const AREA = 5.6;
const SKY_RADIUS = 20;
const SKY_SEGMENTS = { w: 32, h: 16 };
const TERRAIN: TerrainShape = { seed: 0, amp: 1.0, scale: 0.45 };
const PINE_COLOURS: Record<string, string> = { spring: '#4D9A52', summer: '#2F6B3A', autumn: '#7A6A2A', winter: '#5B7A6E' };

export const forestSchema = z.object({
  seed: num(0, 999999, 1),
  pines: num(1, 600, 350),
  bushes: num(0, 200, 80),
  wind: num(0, 1, 0.4),
  season: oneOf(['spring', 'summer', 'autumn', 'winter'] as const, 'summer'),
});
export type ForestParams = z.infer<typeof forestSchema>;

/** Bush: three merged icosphere blobs, one geometry, instanced. */
function buildBushGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const offsets: [number, number, number, number][] = [[0, 0.12, 0, 0.16], [0.12, 0.08, 0.06, 0.12], [-0.1, 0.07, -0.05, 0.11]];
  for (const [x, y, z, r] of offsets) {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.translate(x, y, z);
    parts.push(g);
  }
  const merged = mergeGeometries(parts)!;
  for (const g of parts) if (g !== merged) g.dispose();
  return merged;
}

/** Biome colour per vertex from height and slope (Nature spec section 4). No textures. */
export function biomeColour(h: number, slope: number): THREE.Color {
  if (slope > 0.55) return new THREE.Color('#7B7B7B');
  if (h > 0.9) return new THREE.Color('#F1F5F9');
  if (h < -0.25) return new THREE.Color('#C2B280');
  if (h < 0.1) return new THREE.Color('#4C9A2A');
  return new THREE.Color('#2F6B2F');
}

export function buildTerrain(res: number, shape: TerrainShape, colourFor: (h: number, slope: number) => THREE.Color = biomeColour, area = AREA): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(area, area, res, res);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colours = new Float32Array(pos.count * 3);
  const heights = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    heights[i] = terrainHeight(x, z, shape);
    pos.setY(i, heights[i]);
  }
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const dx = terrainHeight(x + 0.02, z, shape) - terrainHeight(x - 0.02, z, shape);
    const dz = terrainHeight(x, z + 0.02, shape) - terrainHeight(x, z - 0.02, shape);
    const slope = Math.min(1, Math.hypot(dx, dz) / 0.04 * 0.5);
    const c = colourFor(heights[i], slope);
    colours.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geo.computeVertexNormals();
  const mat = createStudio3DMaterial({ preset: 'mattePaperCraft', colorHex: '#ffffff' });
  (mat as THREE.Material & { vertexColors?: boolean }).vertexColors = true;
  return new THREE.Mesh(geo, mat);
}

/**
 * Gradient sky dome. Horizon and zenith must share one hue family: a warm horizon mixed straight into a teal zenith
 * passes through grey (measured: mid-sky saturation 0.11 to 0.16 with the old peach/teal pair). Presets pass their own.
 */
export interface SkyStyle { horizon: string; zenith: string; sunDir?: [number, number, number]; sunColour?: string }
export const FOREST_SKY: SkyStyle = { horizon: '#CFF1EA', zenith: '#2A9DB0', sunColour: '#FFE2B8' };

export function buildSky(style: SkyStyle = FOREST_SKY): THREE.Mesh {
  const geo = new THREE.SphereGeometry(SKY_RADIUS, SKY_SEGMENTS.w, SKY_SEGMENTS.h);
  const sun = style.sunDir ?? [0.6, 0.25, -0.75];
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uHorizon: { value: new THREE.Color(style.horizon) },
      uZenith: { value: new THREE.Color(style.zenith) },
      uSunDir: { value: new THREE.Vector3(sun[0], sun[1], sun[2]).normalize() },
      uSunColor: { value: new THREE.Color(style.sunColour ?? '#FFE2B8') },
    },
    vertexShader: `varying vec3 vWorld; void main(){ vWorld = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 uHorizon; uniform vec3 uZenith; uniform vec3 uSunDir; uniform vec3 uSunColor;
      varying vec3 vWorld;
      void main(){
        vec3 dir = normalize(vWorld);
        float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 col = mix(uHorizon, uZenith, pow(h, 0.6));
        float s = dot(dir, normalize(uSunDir));
        col += uSunColor * smoothstep(0.985, 0.995, s) * 0.8;
        col += uSunColor * pow(max(s, 0.0), 24.0) * 0.25;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  return new THREE.Mesh(geo, mat);
}

/** Budget from the same numbers the build uses. Upper bound: counts are the clamped params. */
export function forestBudget(p: ForestParams, tier: Tier): Budget {
  const res = FOREST_LIMITS[tier].terrain;
  const pines = Math.min(p.pines, FOREST_LIMITS[tier].pines);
  const bushes = Math.min(p.bushes, FOREST_LIMITS[tier].bushes);
  const pineSegments = tier === 'low' ? 8 : 16;
  const bushTris = 3 * 80; // three IcosahedronGeometry detail 1 (80 tris each)
  return {
    // PlaneGeometry(res segments) has res*res*2 triangles. SphereGeometry(w, h) has w*(h-2)*2 + 2w.
    tris: res * res * 2 + (SKY_SEGMENTS.w * (SKY_SEGMENTS.h - 2) * 2 + 2 * SKY_SEGMENTS.w) + pines * pineSegments * PINE_TRIS_PER_SEGMENT + bushes * bushTris,
    instances: pines + bushes,
    drawCalls: 4, // terrain, sky, pines, bushes
  };
}

export interface SceneBuild {
  object: THREE.Object3D;
  budget: Budget;
  lints: Lint[];
  update: (tSec: number) => void;
}

export function buildForestDawn(p: ForestParams, tier: Tier): SceneBuild {
  const lints: Lint[] = [];
  const lim = FOREST_LIMITS[tier];
  const pineCount = Math.min(p.pines, lim.pines);
  const bushCount = Math.min(p.bushes, lim.bushes);
  if (pineCount !== p.pines) lints.push({ level: 'warn', path: 'params.pines', msg: `Clamped to ${pineCount} for tier ${tier}.` });
  if (bushCount !== p.bushes) lints.push({ level: 'warn', path: 'params.bushes', msg: `Clamped to ${bushCount} for tier ${tier}.` });

  const shape: TerrainShape = { ...TERRAIN, seed: p.seed };
  const root = new THREE.Group();
  root.name = 'forest-dawn';

  root.add(buildSky());
  root.add(buildTerrain(lim.terrain, shape));

  const wind: WindUniforms = createWindUniforms(p.wind);

  const pinePlacements = scatterPlacements({ seed: p.seed + 101, count: pineCount, area: AREA * 0.92, clump: 0.6, terrain: shape, clumpSeed: p.seed + 7 });
  const pineSegments = tier === 'low' ? 8 : 16;
  const pineMat = applyWind(createStudio3DMaterial({ preset: 'pixarSoftClay', colorHex: '#ffffff' }), wind);
  const pines = new THREE.InstancedMesh(buildPineGeometry(pineSegments), pineMat, Math.max(1, pinePlacements.length));
  pines.count = pinePlacements.length;
  const pm = placementMatrices(pinePlacements, 0.5);
  for (let i = 0; i < pinePlacements.length; i++) pines.setMatrixAt(i, new THREE.Matrix4().fromArray(pm, i * 16));
  const tint = new THREE.Color(PINE_COLOURS[p.season]);
  for (let i = 0; i < pinePlacements.length; i++) {
    const shade = 0.85 + ((Math.imul(i, 2654435761) >>> 0) / 4294967296) * 0.3; // deterministic per index
    pines.setColorAt(i, tint.clone().multiplyScalar(shade));
  }
  pines.instanceMatrix.needsUpdate = true;
  if (pines.instanceColor) pines.instanceColor.needsUpdate = true;
  root.add(pines);

  const bushPlacements = scatterPlacements({ seed: p.seed + 202, count: bushCount, area: AREA * 0.92, clump: 0.3, terrain: shape, clumpSeed: p.seed + 9 });
  const bushMat = applyWind(createStudio3DMaterial({ preset: 'pixarSoftClay', colorHex: '#ffffff' }), wind);
  const bushes = new THREE.InstancedMesh(buildBushGeometry(), bushMat, Math.max(1, bushPlacements.length));
  bushes.count = bushPlacements.length;
  const bm = placementMatrices(bushPlacements, 0.45);
  for (let i = 0; i < bushPlacements.length; i++) bushes.setMatrixAt(i, new THREE.Matrix4().fromArray(bm, i * 16));
  const bushPalette = SEASON_PALETTE[p.season];
  for (let i = 0; i < bushPlacements.length; i++) bushes.setColorAt(i, new THREE.Color(bushPalette[i % bushPalette.length]));
  bushes.instanceMatrix.needsUpdate = true;
  if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
  root.add(bushes);

  root.userData.update = (tSec: number) => { wind.uTime.value = tSec; };
  const budget = forestBudget({ ...p, pines: pinePlacements.length, bushes: bushPlacements.length }, tier);
  return { object: root, budget, lints, update: (t) => { wind.uTime.value = t; } };
}
