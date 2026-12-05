/**
 * World engine V3.6: Deterministic Point-Cloud & Stipple 3D renderer.
 *
 * Samples surface points + normals from any procedural 3D geometry (Extrude3D, Lathe3D, Tube3D,
 * CSG3D, Group3D, or earthContinents) and renders crisp circular-SDF micro-dots via THREE.Points
 * with continuous 3D spatial/normal gradients and view-depth + backface misting.
 */
import * as THREE from 'three';
import type { SwarmColorGradient } from '../../types/motionDoc';

export interface SampledSurfaceCloud {
  positions: Float32Array;
  normals: Float32Array;
}

function hashUnit(seed: number, index: number, salt: number): number {
  let x = (Math.imul(seed | 0, 374761393) + Math.imul(index | 0, 668265263) + Math.imul(salt | 0, 2147483647)) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  x = x ^ (x >>> 16);
  return (x >>> 0) / 4294967296;
}

interface TriRecord {
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  cx: number; cy: number; cz: number;
  nx: number; ny: number; nz: number;
  cumArea: number;
}

/**
 * Deterministic triangle-area-weighted surface sampler across any BufferGeometry or Object3D hierarchy.
 * Uses stratified sampling + seeded barycentric jitter so Stage and MP4 Export match identically.
 */
export function sampleObjectSurface(source: THREE.BufferGeometry | THREE.Object3D, count: number, seed = 1): SampledSurfaceCloud {
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const tris: TriRecord[] = [];
  let totalArea = 0;

  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const cross = new THREE.Vector3();

  const pushGeometry = (geo: THREE.BufferGeometry, mat?: THREE.Matrix4) => {
    const pos = geo.getAttribute('position');
    if (!pos || pos.count < 3) return;
    const index = geo.getIndex();
    const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
    for (let t = 0; t < triCount; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      va.fromBufferAttribute(pos, i0);
      vb.fromBufferAttribute(pos, i1);
      vc.fromBufferAttribute(pos, i2);
      if (mat) {
        va.applyMatrix4(mat);
        vb.applyMatrix4(mat);
        vc.applyMatrix4(mat);
      }
      ab.subVectors(vb, va);
      ac.subVectors(vc, va);
      cross.crossVectors(ab, ac);
      const area = 0.5 * cross.length();
      if (!(area > 1e-8)) continue;
      cross.normalize();
      totalArea += area;
      tris.push({
        ax: va.x, ay: va.y, az: va.z,
        bx: vb.x, by: vb.y, bz: vb.z,
        cx: vc.x, cy: vc.y, cz: vc.z,
        nx: cross.x, ny: cross.y, nz: cross.z,
        cumArea: totalArea,
      });
    }
  };

  if (source instanceof THREE.BufferGeometry) {
    pushGeometry(source);
  } else {
    source.updateMatrixWorld(true);
    source.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry) {
        pushGeometry(obj.geometry, obj.matrixWorld);
      }
    });
  }

  if (tris.length === 0 || totalArea <= 0) {
    return sampleFibonacciSphere(count, 0.85);
  }

  for (let i = 0; i < count; i++) {
    const u = ((i + hashUnit(seed, i, 1)) / Math.max(1, count)) * totalArea;
    let lo = 0;
    let hi = tris.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tris[mid].cumArea < u) lo = mid + 1;
      else hi = mid;
    }
    const tri = tris[lo];
    const s1 = Math.sqrt(hashUnit(seed, i, 2));
    const r2 = hashUnit(seed, i, 3);
    const w0 = 1 - s1;
    const w1 = s1 * (1 - r2);
    const w2 = s1 * r2;
    const o = i * 3;
    positions[o] = tri.ax * w0 + tri.bx * w1 + tri.cx * w2;
    positions[o + 1] = tri.ay * w0 + tri.by * w1 + tri.cy * w2;
    positions[o + 2] = tri.az * w0 + tri.bz * w1 + tri.cz * w2;
    normals[o] = tri.nx;
    normals[o + 1] = tri.ny;
    normals[o + 2] = tri.nz;
  }
  return { positions, normals };
}

function sampleFibonacciSphere(count: number, radius: number): SampledSurfaceCloud {
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = count <= 1 ? 0 : 1 - (i / (count - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    const nx = Math.cos(theta) * r;
    const nz = Math.sin(theta) * r;
    const o = i * 3;
    positions[o] = nx * radius;
    positions[o + 1] = y * radius;
    positions[o + 2] = nz * radius;
    normals[o] = nx;
    normals[o + 1] = y;
    normals[o + 2] = nz;
  }
  return { positions, normals };
}

/** Compact deterministic continent mask in (lat, lon) degrees for stylized dotted globes. */
function isLandMask(latDeg: number, lonDeg: number): boolean {
  const blobs: Array<[number, number, number, number]> = [
    // [lat, lon, rLat, rLon]
    [48, -102, 22, 26],   // North America
    [22, -98, 11, 10],    // Central America
    [-14, -60, 22, 16],   // South America
    [72, -40, 10, 18],    // Greenland
    [51, 15, 14, 22],     // Europe
    [9, 20, 25, 22],      // Africa West/Central
    [-16, 26, 16, 12],    // Southern Africa
    [54, 78, 20, 52],     // Eurasia / Siberia
    [28, 95, 18, 28],     // East & South Asia
    [22, 46, 10, 12],     // Arabian Peninsula
    [-24, 134, 12, 18],   // Australia
    [-78, 0, 10, 180],    // Antarctica
  ];
  for (const [cLat, cLon, rLat, rLon] of blobs) {
    const dLat = (latDeg - cLat) / rLat;
    let dLon = lonDeg - cLon;
    if (dLon > 180) dLon -= 360;
    if (dLon < -180) dLon += 360;
    dLon /= rLon;
    const wobble = 0.14 * Math.sin(latDeg * 0.25 + lonDeg * 0.17) + 0.08 * Math.cos(lonDeg * 0.31);
    if (dLat * dLat + dLon * dLon < 1 + wobble) return true;
  }
  return false;
}

/** Samples `count` points on a sphere (`r = 0.88`) filtered onto stylized Earth continents. */
export function sampleEarthContinents(count: number, seed = 1): SampledSurfaceCloud {
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const radius = 0.88;
  const maxAttempts = Math.max(count * 12, 2000);
  let filled = 0;
  const golden = Math.PI * (3 - Math.sqrt(5));

  for (let attempt = 0; attempt < maxAttempts && filled < count; attempt++) {
    const t = (attempt + 0.5) / maxAttempts;
    const y = 1 - t * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * attempt + seed * 0.37;
    const nx = Math.cos(theta) * r;
    const nz = Math.sin(theta) * r;
    const latDeg = Math.asin(Math.max(-1, Math.min(1, y))) * (180 / Math.PI);
    const lonDeg = Math.atan2(nz, nx) * (180 / Math.PI);
    if (!isLandMask(latDeg, lonDeg)) continue;
    const o = filled * 3;
    positions[o] = nx * radius;
    positions[o + 1] = y * radius;
    positions[o + 2] = nz * radius;
    normals[o] = nx;
    normals[o + 1] = y;
    normals[o + 2] = nz;
    filled++;
  }
  if (filled < count) {
    const fallback = sampleFibonacciSphere(count - filled, radius);
    for (let i = 0; i < count - filled; i++) {
      const dst = (filled + i) * 3;
      const src = i * 3;
      positions[dst] = fallback.positions[src];
      positions[dst + 1] = fallback.positions[src + 1];
      positions[dst + 2] = fallback.positions[src + 2];
      normals[dst] = fallback.normals[src];
      normals[dst + 1] = fallback.normals[src + 1];
      normals[dst + 2] = fallback.normals[src + 2];
    }
  }
  return { positions, normals };
}

/** Computes smooth per-dot RGB colors from `colorGradient` or discrete `palette`. */
export function computePointCloudColors(
  positions: Float32Array,
  normals: Float32Array,
  count: number,
  gradient?: SwarmColorGradient,
  palette: readonly string[] = ['#6366F1', '#EC4899'],
): Float32Array {
  const colors = new Float32Array(count * 3);
  if (!gradient || gradient.stops.length < 2) {
    const parsed = (palette.length ? palette : ['#6366F1']).map((hex) => new THREE.Color(hex));
    for (let i = 0; i < count; i++) {
      const c = parsed[i % parsed.length];
      const o = i * 3;
      colors[o] = c.r;
      colors[o + 1] = c.g;
      colors[o + 2] = c.b;
    }
    return colors;
  }

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < count; i++) {
    const o = i * 3;
    const x = positions[o], y = positions[o + 1], z = positions[o + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const spanX = Math.max(1e-5, maxX - minX);
  const spanY = Math.max(1e-5, maxY - minY);
  const spanZ = Math.max(1e-5, maxZ - minZ);
  const stops = gradient.stops.map((hex) => new THREE.Color(hex));
  const tmp = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const o = i * 3;
    let t = 0.5;
    if (gradient.axis === 'x') t = (positions[o] - minX) / spanX;
    else if (gradient.axis === 'y') t = (positions[o + 1] - minY) / spanY;
    else if (gradient.axis === 'z') t = (positions[o + 2] - minZ) / spanZ;
    else if (gradient.axis === 'normal') t = 0.5 + 0.5 * normals[o + 1];
    else t = 0.45 * ((positions[o] - minX) / spanX) + 0.55 * ((positions[o + 1] - minY) / spanY);

    t = Math.max(0, Math.min(1, t));
    const scaled = t * (stops.length - 1);
    const idx = Math.min(stops.length - 2, Math.floor(scaled));
    const frac = scaled - idx;
    tmp.copy(stops[idx]).lerp(stops[idx + 1], frac);
    colors[o] = tmp.r;
    colors[o + 1] = tmp.g;
    colors[o + 2] = tmp.b;
  }
  return colors;
}

const DOT_VERTEX_SHADER = `
uniform float uPointSize;
attribute vec3 aColor;
varying vec3 vColor;
varying float vViewZ;
varying float vViewDot;
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(uPointSize / max(0.5, -mvPosition.z), 1.5, 56.0);
  vColor = aColor;
  vViewZ = -mvPosition.z;
  vec3 viewNormal = normalize(normalMatrix * normal);
  vec3 viewDir = normalize(-mvPosition.xyz);
  vViewDot = dot(viewNormal, viewDir);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const DOT_FRAGMENT_SHADER = `
uniform float uOpacity;
uniform float uDepthFade;
uniform float uBackfaceOpacity;
varying vec3 vColor;
varying float vViewZ;
varying float vViewDot;
void main() {
  float d = length(gl_PointCoord - vec2(0.5));
  float softness = mix(0.38, 0.18, uDepthFade * clamp((vViewZ - 7.8) * 0.35, 0.0, 1.0));
  float circle = 1.0 - smoothstep(softness, 0.5, d);
  if (circle < 0.01) discard;
  float depthAlpha = 1.0 - uDepthFade * smoothstep(7.8, 10.2, vViewZ) * 0.72;
  float backAlpha = vViewDot < 0.0 ? mix(uBackfaceOpacity, 1.0, smoothstep(-0.35, 0.0, vViewDot)) : 1.0;
  gl_FragColor = vec4(vColor, uOpacity * circle * depthAlpha * backAlpha);
}
`;

export function createPointCloudDotMaterial(opts: {
  particleSize: number;
  opacity: number;
  depthFade: number;
  backfaceOpacity: number;
}): THREE.ShaderMaterial {
  const pixelRatio = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
  return new THREE.ShaderMaterial({
    uniforms: {
      uPointSize: { value: opts.particleSize * 900 * pixelRatio },
      uOpacity: { value: opts.opacity },
      uDepthFade: { value: opts.depthFade },
      uBackfaceOpacity: { value: opts.backfaceOpacity },
    },
    vertexShader: DOT_VERTEX_SHADER,
    fragmentShader: DOT_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
  });
}
