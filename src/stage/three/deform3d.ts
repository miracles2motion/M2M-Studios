/**
 * World engine Phase H: bounded deform for plane panels (flags, banners). Motion is a function of film time and
 * local position only, so Stage and Export match. The GLSL patch and the TypeScript reference `deformDeltaZ`
 * implement the same formula; tests check the reference and the patched shader source.
 *
 * Limits (also in the plan document): the deform is applied to a plane's local z, the normal is approximated by a
 * finite difference, and the shape is stylised sine and quadratic falloff, not a cloth solver.
 */
import * as THREE from 'three';
import type { Deform3D } from '../../types/motionDoc';

/** 24 by 16 quads: enough vertices for a smooth bend, measured against the triangle budget in the tests. */
export const DEFORM_PANEL_SEGMENTS = { x: 24, y: 16 } as const;
export const DEFORM_PANEL_TRIS = DEFORM_PANEL_SEGMENTS.x * DEFORM_PANEL_SEGMENTS.y * 2;
export const DEFORM_TRI_BUDGET = 1000;

export interface DeformBox {
  min: [number, number, number];
  size: [number, number, number];
}

export interface DeformHandle {
  uniforms: Record<string, THREE.IUniform>;
  update: (timeSec: number) => void;
}

const ANCHOR_INDEX = { bottom: 0, top: 1, left: 2, right: 3 } as const;

export function isDeformActive(d: Deform3D | undefined): boolean {
  return !!d && (d.bend > 0 || d.cup > 0 || d.twist > 0 || d.windStrength > 0 || (d.radialPulse ?? 0) > 0 || (d.travelingWave ?? 0) > 0);
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Reference formula (mirrors `dfDz` in the GLSL). `h` is 0 at the anchored edge and 1 at the free edge; `s` runs
 * from -0.5 to 0.5 across the panel. A pinned edge (h = 0) gets no offset, so it stays still.
 */
export function deformDeltaZ(x: number, y: number, box: DeformBox, d: Deform3D, timeSec: number): number {
  const W = Math.max(box.size[0], 1e-6);
  const H = Math.max(box.size[1], 1e-6);
  const A = Math.max(W, H);
  const qx = x - box.min[0];
  const qy = y - box.min[1];
  const idx = ANCHOR_INDEX[d.anchor];
  const h = clamp01(idx === 0 ? qy / H : idx === 1 ? (H - qy) / H : idx === 2 ? qx / W : (W - qx) / W);
  const s = (idx < 2 ? qx / W : qy / H) - 0.5;
  const h2 = h * h;
  const phase = d.phaseOffset ?? 0;
  return d.bend * A * 0.45 * h2
    + d.cup * A * 0.35 * s * s * h
    + d.twist * A * 0.35 * s * h
    + d.windStrength * A * 0.12 * h2 * Math.sin(timeSec * d.windSpeed * 2 + phase + h * 3 + s * 2);
}

/**
 * Full 3D displacement vector (matching `dfDz` + `dfRadialOffset` in GLSL) for attaching
 * Group3D child parts onto a parent mesh's live deformed boundary.
 */
export function deformDisplacementAt(
  p: readonly [number, number, number],
  box: DeformBox,
  d: Deform3D,
  timeSec: number,
): [number, number, number] {
  const dzBase = deformDeltaZ(p[0], p[1], box, d, timeSec);
  const radial = d.radialPulse ?? 0;
  const travel = d.travelingWave ?? 0;
  if (radial <= 0.0001 && travel <= 0.0001) {
    return [0, 0, dzBase];
  }
  const W = Math.max(box.size[0], 1e-6);
  const H = Math.max(box.size[1], 1e-6);
  const A = Math.max(W, H);
  const qx = p[0] - box.min[0];
  const qy = p[1] - box.min[1];
  const idx = ANCHOR_INDEX[d.anchor];
  const hv = clamp01(idx === 0 ? qy / H : idx === 1 ? (H - qy) / H : idx === 2 ? qx / W : (W - qx) / W);
  const phase = d.phaseOffset ?? 0;
  let dx = 0;
  let dy = 0;
  let dzRad = 0;
  if (radial > 0.0001) {
    const rPhase = timeSec * d.windSpeed * 2.4 + phase - hv * 1.4;
    const rWave = Math.sin(rPhase) + 0.35 * Math.sin(2.0 * rPhase - 0.5);
    const rScale = -radial * 0.24 * Math.pow(hv, 1.35) * rWave;
    const cx = box.min[0] + W * 0.5;
    const cz = box.min[2] + box.size[2] * 0.5;
    dx += (p[0] - cx) * rScale;
    dzRad += (p[2] - cz) * rScale;
    dy += radial * A * (0.08 * (1 - hv) - 0.10 * Math.pow(hv, 1.6)) * rWave;
  }
  if (travel > 0.0001) {
    const tPhase = timeSec * d.windSpeed * 2.4 + phase - hv * 3.4;
    const amp = travel * A * 0.16 * hv * (0.35 + 0.65 * hv);
    dx += amp * Math.sin(tPhase);
    dzRad += amp * 0.65 * Math.cos(tPhase * 0.9 + 0.6);
  }
  return [dx, dy, dzBase + dzRad];
}

const DEFORM_GLSL = `
uniform float uDfBend;
uniform float uDfCup;
uniform float uDfTwist;
uniform float uDfWind;
uniform float uDfSpeed;
uniform float uDfRadial;
uniform float uDfTravel;
uniform float uDfPhase;
uniform float uDfAnchor;
uniform float uDfTime;
uniform vec3 uDfMin;
uniform vec3 uDfSize;
float dfDz(vec3 p) {
  vec3 q = p - uDfMin;
  float W = max(uDfSize.x, 1e-6);
  float H = max(uDfSize.y, 1e-6);
  float A = max(W, H);
  float hv;
  if (uDfAnchor < 0.5) hv = q.y / H;
  else if (uDfAnchor < 1.5) hv = (H - q.y) / H;
  else if (uDfAnchor < 2.5) hv = q.x / W;
  else hv = (W - q.x) / W;
  hv = clamp(hv, 0.0, 1.0);
  float s = (uDfAnchor < 1.5 ? q.x / W : q.y / H) - 0.5;
  float h2 = hv * hv;
  return uDfBend * A * 0.45 * h2
    + uDfCup * A * 0.35 * s * s * hv
    + uDfTwist * A * 0.35 * s * hv
    + uDfWind * A * 0.12 * h2 * sin(uDfTime * uDfSpeed * 2.0 + uDfPhase + hv * 3.0 + s * 2.0);
}
vec3 dfRadialOffset(vec3 p) {
  if (uDfRadial <= 0.0001 && uDfTravel <= 0.0001) return vec3(0.0);
  vec3 q = p - uDfMin;
  float W = max(uDfSize.x, 1e-6);
  float H = max(uDfSize.y, 1e-6);
  float A = max(W, H);
  float hv = uDfAnchor < 0.5 ? q.y / H : (uDfAnchor < 1.5 ? (H - q.y) / H : (uDfAnchor < 2.5 ? q.x / W : (W - q.x) / W));
  hv = clamp(hv, 0.0, 1.0);
  float dx = 0.0;
  float dy = 0.0;
  float dzRad = 0.0;
  if (uDfRadial > 0.0001) {
    float rPhase = uDfTime * uDfSpeed * 2.4 + uDfPhase - hv * 1.4;
    float rWave = sin(rPhase) + 0.35 * sin(2.0 * rPhase - 0.5);
    float rScale = -uDfRadial * 0.24 * pow(hv, 1.35) * rWave;
    float cx = uDfMin.x + W * 0.5;
    float cz = uDfMin.z + uDfSize.z * 0.5;
    dx += (p.x - cx) * rScale;
    dzRad += (p.z - cz) * rScale;
    dy += uDfRadial * A * (0.08 * (1.0 - hv) - 0.10 * pow(hv, 1.6)) * rWave;
  }
  if (uDfTravel > 0.0001) {
    float tPhase = uDfTime * uDfSpeed * 2.4 + uDfPhase - hv * 3.4;
    float amp = uDfTravel * A * 0.16 * hv * (0.35 + 0.65 * hv);
    dx += amp * sin(tPhase);
    dzRad += amp * 0.65 * cos(tPhase * 0.9 + 0.6);
  }
  return vec3(dx, dy, dzRad);
}
vec3 dfNormal(vec3 p, vec3 n) {
  float e = max(uDfSize.x, uDfSize.y) * 0.01;
  float d0 = dfDz(p);
  float gx = (dfDz(p + vec3(e, 0.0, 0.0)) - d0) / e;
  float gy = (dfDz(p + vec3(0.0, e, 0.0)) - d0) / e;
  return normalize(n - vec3(gx * n.z, gy * n.z, 0.0));
}
`;

/** Patches a vertex shader. Throws if a chunk is missing, so a three.js upgrade fails loudly in tests. */
export function patchDeformVertex(src: string): string {
  const need = ['#include <common>', '#include <beginnormal_vertex>', '#include <begin_vertex>'];
  for (const chunk of need) if (!src.includes(chunk)) throw new Error(`deform3d: shader chunk ${chunk} not found`);
  return src
    .replace('#include <common>', `#include <common>\n${DEFORM_GLSL}`)
    .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  objectNormal = dfNormal(position, objectNormal);')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed.z += dfDz(position);\n  transformed += dfRadialOffset(position);');
}

/**
 * Attaches the deform to a material. Chains any existing onBeforeCompile (the toon ramp sets one), and keys the
 * program cache by material type so the patch is compiled once per material type, not per layer.
 */
export function attachDeform(material: THREE.Material, box: DeformBox, d: Deform3D): DeformHandle {
  const uniforms: Record<string, THREE.IUniform> = {
    uDfBend: { value: d.bend },
    uDfCup: { value: d.cup },
    uDfTwist: { value: d.twist },
    uDfWind: { value: d.windStrength },
    uDfSpeed: { value: d.windSpeed },
    uDfRadial: { value: d.radialPulse ?? 0 },
    uDfTravel: { value: d.travelingWave ?? 0 },
    uDfPhase: { value: d.phaseOffset ?? 0 },
    uDfAnchor: { value: ANCHOR_INDEX[d.anchor] },
    uDfTime: { value: 0 },
    uDfMin: { value: new THREE.Vector3(...box.min) },
    uDfSize: { value: new THREE.Vector3(...box.size) },
  };
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = patchDeformVertex(shader.vertexShader);
  };
  const prevCacheKey =
    material.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey
      ? material.customProgramCacheKey
      : null;
  material.customProgramCacheKey = () => {
    const base = prevCacheKey ? prevCacheKey.call(material) : '';
    return base ? `${base}+deform3d-${material.type}` : `deform3d-${material.type}`;
  };
  return { uniforms, update: (timeSec: number) => { uniforms.uDfTime.value = timeSec; } };
}

/** Box of a geometry in its local space, the frame the shader works in. */
export function geometryBox(geometry: THREE.BufferGeometry): DeformBox {
  geometry.computeBoundingBox();
  const b = geometry.boundingBox ?? new THREE.Box3();
  const size = new THREE.Vector3();
  b.getSize(size);
  return { min: [b.min.x, b.min.y, b.min.z], size: [size.x, size.y, size.z] };
}
