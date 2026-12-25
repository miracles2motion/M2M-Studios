import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { InkShortProfile } from '../../types/motionDoc';

/**
 * Toon look (world-engine Phase C). Cel shading uses a tiny in-memory gradient ramp (4 bytes, not a file).
 * Outlines are an inverted hull whose offset scales with view distance, so the ink width stays steady on screen.
 * Every function here is pure with respect to its inputs: Stage and Export call the same code.
 */

const rampCache = new Map<number, THREE.DataTexture>();

/** Cel ramp with `steps` bands. Cached per step count, so repeated builds reuse one texture. */
export function toonRamp(steps = 4): THREE.DataTexture {
  const n = Math.min(6, Math.max(2, Math.round(steps)));
  const cached = rampCache.get(n);
  if (cached) return cached;
  const data = new Uint8Array(n);
  for (let i = 0; i < n; i++) data[i] = Math.round(255 * (0.25 + 0.75 * (i / (n - 1))));
  const tex = new THREE.DataTexture(data, n, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  rampCache.set(n, tex);
  return tex;
}

/** Rim light: a soft edge glow added after lighting. Strength and colour are uniforms. */
function patchRim(material: THREE.MeshToonMaterial, rimColor: THREE.Color, strength: number): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimColor };
    shader.uniforms.uRimStrength = { value: strength };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;\nuniform float uRimStrength;')
      .replace(
        '#include <opaque_fragment>',
        [
          'float rimFacing = 1.0 - saturate(dot(normalize(vViewPosition), normal));',
          'outgoingLight += uRimColor * smoothstep(0.55, 0.65, pow(rimFacing, 3.0)) * uRimStrength;',
          '#include <opaque_fragment>',
        ].join('\n')
      );
  };
  // Distinct programme key so rim and plain toon materials never share a compiled shader.
  material.customProgramCacheKey = () => `toon-rim-${strength}`;
}

export function createToonMaterial(colorHex: string, opts: { rim?: boolean; rimStrength?: number; rimColor?: string } = {}): THREE.MeshToonMaterial {
  const material = new THREE.MeshToonMaterial({ color: new THREE.Color(colorHex), gradientMap: toonRamp(4) });
  if (opts.rim) patchRim(material, new THREE.Color(opts.rimColor ?? '#FFFFFF'), opts.rimStrength ?? 0.6);
  return material;
}

/** Perceived (gamma-space) luminance of a hex colour; unparseable inputs read as 1. */
function perceivedLuminance(colorHex: string): number {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(colorHex.trim());
  if (!m) return 1;
  let hex = m[1];
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

interface StyledRimParams {
  color: THREE.Color;
  strength: number;
  power: number;
  edgeLow: number;
  edgeHigh: number;
}

/**
 * Tight Fresnel grazing band (spec §4.6): rim weight =
 * `smoothstep(edgeLow, edgeHigh, pow(1 − saturate(dot(n̂, normal)), rimPower))`.
 * The cache key encodes every uniform that changes the programme, so styled
 * materials never collide with plain toon or differently-tuned rimtoons.
 */
function patchStyledRim(material: THREE.MeshToonMaterial, params: StyledRimParams): void {
  const { strength, power, edgeLow, edgeHigh } = params;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: params.color };
    shader.uniforms.uRimStrength = { value: strength };
    shader.uniforms.uRimPower = { value: power };
    shader.uniforms.uRimEdgeLow = { value: edgeLow };
    shader.uniforms.uRimEdgeHigh = { value: edgeHigh };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;\nuniform float uRimStrength;\nuniform float uRimPower;\nuniform float uRimEdgeLow;\nuniform float uRimEdgeHigh;')
      .replace(
        '#include <opaque_fragment>',
        [
          'float rimFacing = pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), uRimPower);',
          'outgoingLight += uRimColor * smoothstep(uRimEdgeLow, uRimEdgeHigh, rimFacing) * uRimStrength;',
          '#include <opaque_fragment>',
        ].join('\n')
      );
  };
  material.customProgramCacheKey = () =>
    `toon-rim-${strength.toFixed(3)}-${power.toFixed(2)}-${edgeLow.toFixed(2)}-${edgeHigh.toFixed(2)}`;
}

/**
 * Profile-driven styled toon material (Layer 2): cel ramp from
 * `inkProfile.toonSteps`, a luminance-clamped Fresnel silhouette rim, and
 * flat-colour preservation when the profile asks for it. Sits alongside
 * `createToonMaterial` — every pre-existing caller keeps its exact shader.
 * `opts.rim === false` (or an effective strength of 0) yields the plain ramp.
 */
export function createStyledToonMaterial(
  colorHex: string,
  inkProfile?: InkShortProfile | null,
  opts: { rim?: boolean; rimStrength?: number; rimColor?: string } = {},
): THREE.MeshToonMaterial {
  const steps = Math.min(5, Math.max(2, Math.round(inkProfile?.toonSteps ?? 3)));
  const material = new THREE.MeshToonMaterial({ color: new THREE.Color(colorHex), gradientMap: toonRamp(steps) });
  const lum = perceivedLuminance(colorHex);
  const darkScale = inkProfile?.darkScale ?? 0.68;
  const lumFactor = lum < 0.06 ? darkScale : lum < 0.15 ? 0.84 : 1;
  const baseStrength = opts.rimStrength ?? inkProfile?.rimStrength ?? 0.35;
  const strength = Math.max(0, baseStrength) * lumFactor;
  if (opts.rim !== false && strength > 0) {
    const edgeLow = inkProfile?.edgeLow ?? 0.68;
    const rawHigh = inkProfile?.edgeHigh ?? 0.84;
    patchStyledRim(material, {
      color: new THREE.Color(opts.rimColor ?? inkProfile?.rimColorHex ?? '#FFFFFF'),
      strength,
      power: inkProfile?.rimPower ?? 3.8,
      edgeLow,
      edgeHigh: rawHigh > edgeLow ? rawHigh : edgeLow + 0.01,
    });
  }
  if (inkProfile?.preserveFlatColor === true) material.toneMapped = false;
  return material;
}

export const OUTLINE_INK = '#1B1530';

/**
 * Inverted-hull outline. The hull uses a smoothed copy of the geometry so hard cube edges do not split the
 * normals. The offset is applied in view space and scaled by distance, so the width is steady on screen.
 */
export function createOutlineHull(source: THREE.BufferGeometry, thickness: number, ink: string, keepNormals = false): THREE.Mesh {
  let welded: THREE.BufferGeometry;
  if (keepNormals && source.getAttribute('normal')) {
    // SDF meshes already carry field-gradient normals, which are smooth. Recomputing would only add noise.
    welded = source.clone();
    welded.deleteAttribute('uv');
  } else {
    const smooth = source.clone();
    smooth.deleteAttribute('normal');
    smooth.deleteAttribute('uv');
    welded = mergeVertices(smooth);
    welded.computeVertexNormals();
  }
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { uThick: { value: thickness }, uColor: { value: new THREE.Color(ink) }, uOpacity: { value: 1 } },
    vertexShader: `
      uniform float uThick;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        mv.xyz += n * uThick * (-mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOpacity; void main() { gl_FragColor = vec4(uColor, uOpacity); }`,
  });
  const hull = new THREE.Mesh(welded, material);
  hull.name = 'toon-outline';
  return hull;
}

/**
 * Adds an outline hull to every toon-shaded mesh under `root`. Instanced
 * meshes, flat decals, and anything flagged `userData.skipOutline = true`
 * (face3d shells, atmosphere planes — Layer 2) are skipped.
 */
export function addToonOutlines(root: THREE.Object3D, thickness = 0.006, ink = OUTLINE_INK): number {
  const targets: THREE.Mesh[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
    if (mesh.name === 'toon-outline') return;
    if (mesh.userData.skipOutline === true) return;
    if (mesh.material instanceof THREE.MeshToonMaterial) targets.push(mesh);
  });
  for (const mesh of targets) mesh.add(createOutlineHull(mesh.geometry, thickness, ink, mesh.userData.sdfNormals === true));
  return targets.length;
}
