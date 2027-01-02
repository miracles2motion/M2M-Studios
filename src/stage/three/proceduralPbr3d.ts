/**
 * Zero-UV Procedural PBR + Physical Sky (Wave 2 / spec §2.4, G7).
 *
 * Port of Bob's compact shader library (Materials/BSDF/Lights) to Three.js
 * GLSL via `onBeforeCompile`: 12 patterns evaluated in local bbox-centered
 * space `q = (p - bboxCenter) * scale + 1.234e-4` with finite-difference
 * bump gradients, the wear/roughVar/brush/dirt realism stack, 21 measured
 * presets (Gulbrandsen 2014 conductor edge tints, Turquin 2019 note),
 * Beer's-law `depth` absorption for glass/water, Rayleigh+Mie physical
 * sky with Kasten-Young air mass, and the auto-scaled 3-point studio_rig.
 *
 * Zero texture downloads, zero UV unwrapping: everything is analytic in
 * object space, so Stage and Storyboard/MP4 export (which share this
 * module through materials3d) match byte-for-byte by construction.
 *
 * Hash note: bob's integer hash3 (73856093/19349663/83492791 + xorshift
 * finalizer) needs 32-bit integers; GLSL ES 1.00 (three's onBeforeCompile
 * surface) has none, so we use the standard single-precision Hoskins
 * mixer — same role in value-noise/voronoi, deterministic per GPU.
 */
import * as THREE from 'three';
import type { PbrOverrides } from '../../types/motionDoc';

// ---------------------------------------------------------------- presets

export interface ProceduralPreset {
  /** Bob shader kind (0 none, else the 12-pattern id). */
  pattern: number;
  metallic: number;
  roughness: number;
  color: [number, number, number];
  color2?: [number, number, number];
  /** Gulbrandsen 2014 normal reflectivity r (per channel F0 hint). */
  reflectivity?: [number, number, number];
  /** Gulbrandsen 2014 grazing tint g -> specularF90. */
  edgeTint?: [number, number, number];
  clearcoat?: number;
  sheen?: number;
  transmission?: number;
  ior?: number;
  /** Beer's law absorption depth (metres) for glass/water. */
  depth?: number;
  emissive?: [number, number, number];
  emissionStrength?: number;
  anisotropy?: number;
  scale?: number;
  bump?: number;
}

export const PROCEDURAL_PATTERNS = [
  'checker',
  'noise',
  'marble',
  'wood',
  'gradient',
  'brick',
  'voronoi',
  'wave',
  'stripes',
  'alpine',
  'windows',
  'ripple',
] as const;
export type ProceduralPatternName = (typeof PROCEDURAL_PATTERNS)[number];

/** Bob's shader-kind ids (pack §1.11: 1 checker … 12 ripple). */
export const PATTERN_IDS: Record<ProceduralPatternName, number> = {
  checker: 1,
  noise: 2,
  marble: 3,
  wood: 4,
  gradient: 5,
  brick: 6,
  voronoi: 7,
  wave: 8,
  stripes: 9,
  alpine: 10,
  windows: 11,
  ripple: 12,
};

/** §2.4 preset table (pack §1.11) — 21 named materials. */
export const PROCEDURAL_PBR_PRESETS: Record<string, ProceduralPreset> = {
  steel: { pattern: 0, metallic: 1, roughness: 0.2, color: [0.577, 0.54, 0.579], edgeTint: [0.577, 0.54, 0.579] },
  brushed_steel: { pattern: 0, metallic: 1, roughness: 0.35, color: [0.577, 0.54, 0.579], edgeTint: [0.577, 0.54, 0.579], anisotropy: 0.8 },
  chrome: { pattern: 0, metallic: 1, roughness: 0.05, color: [0.571, 0.556, 0.688], edgeTint: [0.571, 0.556, 0.688] },
  aluminum: { pattern: 0, metallic: 1, roughness: 0.2, color: [0.97, 0.979, 0.988], edgeTint: [0.97, 0.979, 0.988] },
  gold: { pattern: 0, metallic: 1, roughness: 0.2, color: [1, 0.78, 0.34], edgeTint: [0.998, 0.981, 0.751] },
  brass: { pattern: 0, metallic: 1, roughness: 0.2, color: [0.89, 0.72, 0.42], edgeTint: [0.988, 0.976, 0.843] },
  copper: { pattern: 0, metallic: 1, roughness: 0.25, color: [0.95, 0.64, 0.54], edgeTint: [0.996, 0.957, 0.823] },
  glass: { pattern: 0, metallic: 0, roughness: 0, color: [0.98, 0.99, 1], transmission: 1, ior: 1.5 },
  water: { pattern: 8, metallic: 0, roughness: 0, color: [0.45, 0.8, 0.85], transmission: 1, ior: 1.33, depth: 1 },
  plastic: { pattern: 0, metallic: 0, roughness: 0.35, color: [0.8, 0.8, 0.8], clearcoat: 0.3 },
  rubber: { pattern: 0, metallic: 0, roughness: 0.9, color: [0.05, 0.05, 0.05] },
  ceramic: { pattern: 0, metallic: 0, roughness: 0.15, color: [0.9, 0.9, 0.9], clearcoat: 0.8 },
  wood: { pattern: 4, metallic: 0, roughness: 0.55, color: [0.62, 0.43, 0.25], color2: [0.372, 0.258, 0.15], scale: 6 },
  oak: { pattern: 4, metallic: 0, roughness: 0.55, color: [0.66, 0.5, 0.3], color2: [0.396, 0.3, 0.18], scale: 6 },
  walnut: { pattern: 4, metallic: 0, roughness: 0.55, color: [0.33, 0.2, 0.12], color2: [0.198, 0.12, 0.072], scale: 6 },
  marble: { pattern: 3, metallic: 0, roughness: 0.12, color: [0.93, 0.92, 0.9], color2: [0.35, 0.36, 0.4], clearcoat: 0.6 },
  concrete: { pattern: 2, metallic: 0, roughness: 0.85, color: [0.55, 0.54, 0.52], color2: [0.42, 0.41, 0.4], bump: 0.3 },
  fabric: { pattern: 0, metallic: 0, roughness: 0.95, color: [0.8, 0.8, 0.8], sheen: 1 },
  alpine: { pattern: 10, metallic: 0, roughness: 0.9, color: [0.14, 0.19, 0.07], color2: [0.34, 0.31, 0.28], bump: 0.4, scale: 0.5 },
  windows: { pattern: 11, metallic: 0, roughness: 0.8, color: [0.42, 0.41, 0.4], color2: [0.1, 0.13, 0.17], scale: 0.3, emissive: [1, 0.85, 0.62], emissionStrength: 2.5 },
  neon: { pattern: 0, metallic: 0, roughness: 0.5, color: [1, 1, 1], emissive: [1, 1, 1], emissionStrength: 5 },
  // Wave 3A §1.4 (W3-G2): faceted-gem optical model — high IOR (1.77, the
  // corundum/ruby value), full clearcoat, near-total transmission and a very
  // short Beer's-law attenuation depth so the body colour reads as absorption
  // rather than a flat tint. Colours are LINEAR sRGB.
  gemstone: {
    pattern: 0, metallic: 0, roughness: 0.02,
    color: [0.85, 0.93, 0.96], clearcoat: 1, transmission: 0.9, ior: 1.77, depth: 0.02,
  },
  ruby: {
    pattern: 0, metallic: 0, roughness: 0.02,
    color: [0.271, 0.0079, 0.0152], clearcoat: 1, transmission: 0.9, ior: 1.77, depth: 0.02,
  },
  sapphire: {
    pattern: 0, metallic: 0, roughness: 0.02,
    color: [0.0048, 0.0478, 0.2624], clearcoat: 1, transmission: 0.9, ior: 1.77, depth: 0.02,
  },
};

// ------------------------------------------------------------------ GLSL

const PBR_UNIFORMS_GLSL = /* glsl */ `
uniform int uPbrPattern;
uniform float uPbrScale;
uniform float uPbrHalfH;
uniform vec3 uPbrBBoxCenter;
uniform vec3 uPbrBBoxSize;
uniform vec3 uPbrColor;
uniform vec3 uPbrColor2;
uniform float uPbrWear;
uniform float uPbrDirt;
uniform float uPbrRoughVar;
uniform int uPbrBrush;
// v0.14.13: 'uPbrBrush' was declared and populated but never read by any
// chunk, so the brush knob did nothing. These two gate/strength uniforms let
// PBR_APPLY_COLOR read it (only brushed/anisotropic finishes opt in).
uniform float uPbrBrushOn;
uniform float uPbrBrushAmt;
// v0.14.15: PBR_APPLY_COLOR passes uPbrSeed into pbrBrushStreak as the fbm
// phase offset, but the uniform was never DECLARED — every procedural-PBR
// fragment shader failed to compile with "'uPbrSeed' : undeclared identifier",
// three reported VALIDATE_STATUS false / "Fragment shader is not compiled",
// and the mesh then drew nothing at all (case_barrel, the lugs, both straps,
// every bridge and the mainplate were invisible on WebGL2 while plain
// MeshPhysicalMaterial siblings in the same group rendered fine).
uniform float uPbrSeed;
uniform float uPbrPlank;
uniform float uPbrBump;
varying vec3 vPbrObjPos;
varying vec3 vPbrObjNormal;
`;

const PBR_FUNCS_GLSL = /* glsl */ `
// single-precision hash (role of bob hash3, see header)
float pbrHash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
vec3 pbrHash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}
// cubic (smoothstep) trilinear value noise — bob 5.3
float pbrValueNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n000 = pbrHash13(i);
  float n100 = pbrHash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = pbrHash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = pbrHash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = pbrHash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = pbrHash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = pbrHash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = pbrHash13(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);
  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}
// fbm: amplitudes 0.5^i, domain q = q*2.03 + (1.7, 9.2, 3.1) — bob 5.3
float pbrFbm(vec3 p, int octaves) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= octaves) break;
    sum += amp * pbrValueNoise(p);
    norm += amp;
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    amp *= 0.5;
  }
  return sum / max(norm, 1e-5);
}

// ---------------------------------------------------------------------------
// v0.14.13 mobile-WebGL2 hardening. Three sources of the reported black/white
// pixel static are handled here: (1) hard 0/1 band patterns aliasing below one
// pixel, (2) 'pow' with a negative base, and (3) 'normalize'/'inversesqrt' of a
// zero-length vector, which is undefined on tiled (Adreno/Mali) drivers.
// ---------------------------------------------------------------------------

// NaN/Inf test that works in GLSL ES 1.00 ('x != x' is the NaN test).
float pbrFinite(float v) {
  return (v == v && v < 1e20 && v > -1e20) ? 1.0 : 0.0;
}
vec3 pbrFinite3(vec3 v) {
  return vec3(pbrFinite(v.x), pbrFinite(v.y), pbrFinite(v.z));
}

// 'pow(x, e)' is undefined for x < 0 on many mobile drivers.
float pbrPow(float x, float e) {
  return pow(clamp(x, 0.0, 1.0), e);
}

// Guarded normalize: a zero-length argument must not reach the Fresnel terms.
vec3 pbrSafeNormalize(vec3 v) {
  float l2 = dot(v, v);
  return l2 > 1e-10 ? v * inversesqrt(l2) : vec3(0.0, 1.0, 0.0);
}

// Analytic anti-aliasing for hard 0/1 band patterns. 'stripes' and 'checker'
// emit one step per world unit; at patternScale 24 on a phone that is a
// sub-pixel square wave, which aliased into harsh black/white static. Once a
// pixel's footprint spans a whole band the value collapses to the pattern mean
// (0.5) instead of flickering between 0 and 1.
float pbrAABinary1(float polarity, float x) {
  float fw = max(fwidth(x), 1e-6);
  float b = fract(x);
  float d = min(b, 1.0 - b);
  return mix(0.5, polarity, clamp(d / fw, 0.0, 1.0));
}
float pbrAABinary3(float polarity, vec3 c) {
  float fw = max(fwidth(c.x) + fwidth(c.y) + fwidth(c.z), 1e-6);
  vec3 b = fract(c);
  vec3 d = min(b, 1.0 - b);
  float dm = min(d.x, min(d.y, d.z));
  return mix(0.5, polarity, clamp(dm / fw, 0.0, 1.0));
}

// The brushed satin grain behind the 'brush' knob. 'straight' lays a linear
// grain, 'spun' lays concentric rings about the part's Y axis and 'sunburst'
// lays radial spokes (written as cos(theta) so no 'atan' is needed). Returns a
// signed value scaled by 'amt'; callers fold it into roughness and albedo.
float pbrBrushStreak(vec3 p, float seed, float amt) {
  if (uPbrBrushOn < 0.5 || amt <= 0.0) return 0.0;
  float coord;
  if (uPbrBrush == 1) {
    coord = length(vec2(p.x, p.z)) * 60.0;
  } else if (uPbrBrush == 2) {
    float r = max(length(vec2(p.x, p.z)), 1e-4);
    coord = (p.x / r) * 40.0;
  } else {
    coord = p.x * 60.0;
  }
  float g = pbrFbm(vec3(coord, coord * 0.13 + seed * 7.0, seed), 3);
  return (clamp(g, 0.0, 1.0) - 0.5) * amt;
}

// 12 zero-UV patterns (bob pack 4.4/5.3 formulas)
float pbrPattern(vec3 q, vec3 p, float halfH) {
  int k = uPbrPattern;
  if (k == 1) {
    // v0.14.13: analytic AA — a hard 0/1 checker below one pixel per cell
    // aliased into black/white static on mobile WebGL2.
    return pbrAABinary3(mod(floor(q.x) + floor(q.y) + floor(q.z), 2.0), q);
  } else if (k == 2) {
    return clamp((pbrFbm(q, 5) - 0.2) / 0.6, 0.0, 1.0);
  } else if (k == 3) {
    float t = 0.6 * q.x + 0.4 * q.z + 6.0 * pbrFbm(q * 0.8, 6);
    float v = pbrPow(1.0 - abs(sin(t)), 6.0);
    return v * 0.85 + 0.15 * pbrFbm(q * 3.0, 3);
  } else if (k == 4) {
    float r = sqrt((q.y + 3.7) * (q.y + 3.7) + (1.6 * q.z + 2.3) * (1.6 * q.z + 2.3))
      + 0.5 * pbrFbm(vec3(0.15, 0.8, 0.8) * q, 4)
      + 0.1 * pbrFbm(q * 0.6, 2);
    float ring = fract(3.0 * r);
    float late = clamp(1.0 - abs(ring - 0.82) / 0.1, 0.0, 1.0);
    float streak = pbrFbm(vec3(0.4, 12.0, 12.0) * q, 3);
    float s = 0.75 * late * late + 0.25 * streak;
    if (uPbrPlank > 0.0) {
      // staggered floorboards: boards plank wide along x, L = 7*plank long
      float w = uPbrPlank;
      float row = floor(q.z / max(w, 1e-4));
      float h = pbrHash13(vec3(row, 3.0, 7.0));
      float off = 40.0 * h;
      float board = fract((q.x + off) / max(7.0 * w, 1e-4));
      float edgeDist = min(board, 1.0 - board) * max(7.0 * w, 1e-4);
      float gap = 1.0 - smoothstep(0.0008, 0.0008 + 0.04 * w, edgeDist);
      float tone = 0.8 + 0.35 * h;
      float joint = gap;
      s = s * tone * (1.0 - 0.8 * joint);
    }
    return clamp(s, 0.0, 1.0);
  } else if (k == 5) {
    return clamp(0.5 + 0.5 * p.z / max(halfH, 1e-4), 0.0, 1.0);
  } else if (k == 6) {
    float row = floor(q.z);
    float off = 0.5 * mod(row, 2.0);
    bool mortar = fract(q.x * 0.5 + off) < 0.06
      || fract(q.z) < 0.12
      || (fract(q.y * 0.5 + off) < 0.06 && abs(q.y) > 1e-9);
    if (mortar) return 1.0;
    return 0.15 * pbrFbm(q * 3.0, 3) + 0.425;
  } else if (k == 7) {
    vec3 ip = floor(q);
    float f1 = 8.0;
    for (int x = -1; x <= 1; x++) {
      for (int y = -1; y <= 1; y++) {
        for (int z = -1; z <= 1; z++) {
          vec3 cell = ip + vec3(float(x), float(y), float(z));
          vec3 feat = cell + pbrHash33(cell.yzx + vec3(7.0, 13.0, 5.0));
          f1 = min(f1, length(q - feat));
        }
      }
    }
    return clamp(f1, 0.0, 1.0);
  } else if (k == 8) {
    return 0.5 + 0.5 * sin(2.0 * q.x + 2.0 * pbrFbm(q * 0.5, 3));
  } else if (k == 9) {
    // v0.14.13: analytic AA — 'stripes' at patternScale 24 is a sub-pixel
    // square wave on a phone; fade to the pattern mean instead of flickering.
    return pbrAABinary1(mod(floor(q.z), 2.0), q.z);
  } else if (k == 10) {
    return clamp((pbrFbm(q, 5) - 0.2) / 0.6, 0.0, 1.0);
  } else if (k == 11) {
    // footprint-LOD facade: bays along the dominant wall axis, lit runs
    float bayU = fract(q.x);
    float bayV = fract(q.y);
    vec3 cell = floor(vec3(q.x, q.y, q.z));
    float run = pbrHash13(cell);
    float lit = step(0.45, pbrHash13(cell + vec3(11.0, 5.0, 2.0)));
    float pane = step(0.1, bayU) * step(bayU, 0.9) * step(0.3, bayV);
    float bright = 0.15 + 0.85 * pbrPow(pbrHash13(cell + vec3(3.0, 7.0, 1.0)), 3.0);
    float s = mix(0.0, bright, pane * lit);
    s = mix(0.55, s, pane);
    return clamp(s + 0.05 * run, 0.0, 1.0);
  } else if (k == 12) {
    return 0.5; // ripple: colour-neutral, bump-only (fbm height below)
  }
  return 0.5;
}
// pattern height for screen-space bump (ripple uses view-aligned fbm)
float pbrHeight(vec3 q, vec3 p, float halfH) {
  if (uPbrPattern == 12) {
    return pbrFbm(vec3(q.x, q.y * 0.25, q.z), 4);
  }
  if (uPbrPattern == 1 || uPbrPattern == 9) {
    // hard-edged patterns: bump from the pattern value itself
    return pbrPattern(q, p, halfH);
  }
  return pbrPattern(q, p, halfH);
}
`;

const PBR_APPLY_COLOR = /* glsl */ `
{
  vec3 pPbr = vPbrObjPos - uPbrBBoxCenter;
  vec3 qPbr = pPbr * uPbrScale + 1.234e-4;
  float sPbr = pbrPattern(qPbr, pPbr, uPbrBBoxSize.y * 0.5);
  // alpine: slope rock + elevation snowline (bob 4.4)
  if (uPbrPattern == 10) {
    vec3 nPbrObj = pbrSafeNormalize(vPbrObjNormal);
    float grain = sPbr;
    float rock = smoothstep(0.8, 0.62, nPbrObj.z + (grain - 0.5) * 0.3);
    float lineZ = uPbrBBoxCenter.z + 0.35 * uPbrBBoxSize.y * 0.5;
    float snow = smoothstep(-0.03, 0.03, (pPbr.z + uPbrBBoxCenter.z - lineZ) / max(uPbrBBoxSize.y * 0.5, 1e-4) + (grain - 0.5) * 0.2)
      * smoothstep(0.45, 0.65, nPbrObj.z + (grain - 0.5) * 0.2);
    vec3 grass = uPbrColor * (0.7 + 0.6 * grain);
    vec3 rockC = uPbrColor2 * (0.6 + 0.8 * grain);
    vec3 snowC = vec3(0.9, 0.92, 0.96);
    vec3 alpine = mix(grass, rockC, rock);
    alpine = mix(alpine, snowC, snow);
    diffuseColor.rgb = alpine;
    vPbrRoughDelta = -0.45 * snow;
  } else if (uPbrPattern == 11) {
    // windows: slab/glass mix, glass drops roughness + bumps metallic
    diffuseColor.rgb = mix(uPbrColor, uPbrColor2, sPbr);
    vPbrRoughDelta = -0.75 * step(0.5, sPbr);
    vPbrMetalDelta = 0.6 * step(0.5, sPbr);
    vPbrEmissive = vec3(1.0, 0.85, 0.62) * 2.5 * max(sPbr - 0.5, 0.0) * 2.0;
  } else if (uPbrPattern > 0) {
    diffuseColor.rgb = mix(uPbrColor, uPbrColor2, sPbr);
    if (uPbrPattern == 3 || uPbrPattern == 4) {
      vPbrRoughDelta = clamp((sPbr - 0.5) * 0.1, -0.48, 0.48);
    }
    if (uPbrPattern == 6) {
      // mortar is lighter + rougher
      vPbrRoughDelta = 0.25 * smoothstep(0.7, 1.0, sPbr);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.7, 0.67), smoothstep(0.75, 1.0, sPbr));
    }
    if (uPbrPattern == 7) {
      diffuseColor.rgb = mix(uPbrColor * 0.55, uPbrColor, sPbr);
    }
  }
  // Realism stack (spec 2.4): wear, roughVar, dirt
  if (uPbrWear > 0.0) {
    float sm = pbrFbm(pPbr * 25.0 + vec3(3.1, 7.7, 1.3), 4);
    diffuseColor.rgb *= 1.0 - 0.12 * uPbrWear * sm;
    vPbrRoughDelta += uPbrWear * 0.25 * smoothstep(0.4, 0.8, sm);
  }
  if (uPbrRoughVar > 0.0) {
    float streak = pbrFbm(pPbr * 8.0 + vec3(11.3, 4.1, 9.7), 3);
    vPbrRoughDelta += 0.3 * uPbrRoughVar * smoothstep(0.3, 0.7, streak);
  }
  if (uPbrDirt > 0.0) {
    // cavity/crevice approximation: low-frequency grime biased to crevices
    float grime = uPbrDirt * (1.0 - smoothstep(0.15, 0.55, pbrFbm(pPbr * 12.0, 3)));
    diffuseColor.rgb *= 1.0 - 0.7 * grime;
    vPbrRoughDelta += 0.4 * grime;
  }
  // v0.14.13: the brushed satin grain. 'uPbrBrush' used to be a dead uniform
  // (declared, populated, never read), so every brushed_steel finish rendered
  // as a flat conductor with no directional streak at all. The grain modulates
  // roughness and a little albedo along the authored brush direction.
  float brPbr = pbrBrushStreak(pPbr, uPbrSeed, uPbrBrushAmt);
  vPbrRoughDelta = clamp(vPbrRoughDelta + brPbr * 0.35, -1.0, 1.0);
  diffuseColor.rgb *= 1.0 + brPbr * 0.10;
  // v0.14.13: a NaN/Inf albedo or roughness reaches the GGX/Fresnel terms and
  // renders the whole part as 1-bit black/white static on mobile WebGL2.
  diffuseColor.rgb = clamp(mix(vec3(1.0), diffuseColor.rgb, pbrFinite3(diffuseColor.rgb)), 0.0, 1.0);
  vPbrRoughDelta = clamp(vPbrRoughDelta, -0.6, 0.9);
}
`;

const PBR_APPLY_BUMP = /* glsl */ `
{
  vec3 pPbr = vPbrObjPos - uPbrBBoxCenter;
  vec3 qPbr = pPbr * uPbrScale + 1.234e-4;
  float halfPbrH = uPbrBBoxSize.y * 0.5;
  // v0.14.12 (Addendum 1): the old step was 0.5 / max(scale, 1e-3) * 0.05,
  // which underflows to 1e-6 at high patternScale. The gradient is a
  // difference DIVIDED by that step, so it exploded past the mediump range
  // (+/-16384, ~10 mantissa bits) on mobile WebGL2 and brushed/anisotropic
  // finishes collapsed into 1-bit black-and-white static. Clamp the step into
  // a range where the quotient stays finite in highp and mediump alike.
  float ePbr = clamp(0.5 / max(uPbrScale, 1e-3) * 0.05, 1e-3, 0.25);
  float hC = pbrHeight(qPbr, pPbr, halfPbrH);
  float hX = pbrHeight(qPbr + vec3(ePbr, 0.0, 0.0), pPbr, halfPbrH);
  float hY = pbrHeight(qPbr + vec3(0.0, ePbr, 0.0), pPbr, halfPbrH);
  float hZ = pbrHeight(qPbr + vec3(0.0, 0.0, ePbr), pPbr, halfPbrH);
  vec3 gPbr = (vec3(hX, hY, hZ) - hC) / ePbr;
  // wear micro-grain (distance-faded by screen derivative length)
  if (uPbrWear > 0.0) {
    float grain = pbrValueNoise(pPbr * 700.0);
    gPbr += (grain - 0.5) * min(1.0, 0.25 * uPbrWear) * 40.0;
  }
  // v0.14.12 (Addendum 1): an unbounded analytic gradient is the other half
  // of the mobile static - clamp before it meets the screen derivatives.
  gPbr = clamp(gPbr, vec3(-64.0), vec3(64.0));
  // Mikkelsen screen-space surface gradient against the view-space normal
  vec3 dpdx = dFdx(-vViewPosition);
  vec3 dpdy = dFdy(-vViewPosition);
  float dhx = dFdx(hC);
  float dhy = dFdy(hC);
  // fold the analytic gradient into screen space via chain rule
  dhx += dot(gPbr, dFdx(vPbrObjPos));
  dhy += dot(gPbr, dFdy(vPbrObjPos));
  // v0.14.12 (Addendum 1): screen derivatives of a 700x-frequency brush
  // pattern are huge on tiled mobile GPUs; clamp so the gradient cannot
  // overflow mediump.
  dhx = clamp(dhx, -256.0, 256.0);
  dhy = clamp(dhy, -256.0, 256.0);
  vec3 r1 = cross(dpdy, normal);
  vec3 r2 = cross(normal, dpdx);
  float det = dot(dpdx, r1);
  // v0.14.12 (Addendum 1): a degenerate footprint makes the gradient infinite
  // and normalize(0) returns NaN, which then poisons the Fresnel term and
  // renders the whole part black. Skip the perturbation instead.
  float bumpAmt = clamp(uPbrBump * 0.02 * uPbrScale, 0.0, 0.5);
  vec3 bumped = normal;
  if (abs(det) > 1e-8) {
    vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
    // v0.14.13: 'normalize' of a zero-length vector is undefined on tiled
    // mobile drivers and was a second source of the 1-bit static. Guard the
    // length explicitly and keep the unmodified normal as the fallback.
    vec3 cand = abs(det) * normal - grad * bumpAmt;
    float lcand = dot(cand, cand);
    if (lcand > 1e-10) bumped = cand * inversesqrt(lcand);
  }
  // Final NaN/Inf guard: (x != x) is the GLSL NaN test, and a zero-length
  // normal would also divide by zero in the Fresnel term below.
  if (!(bumped.x == bumped.x && bumped.y == bumped.y && bumped.z == bumped.z) ||
      dot(bumped, bumped) < 1e-8) {
    bumped = normal;
  }
  normal = bumped;
}
`;

const PBR_APPLY_EMISSIVE = /* glsl */ `
  totalEmissiveRadiance += vPbrEmissive;
`;

// ------------------------------------------------------------- attachment

export interface ProceduralPbrBounds {
  center: THREE.Vector3;
  size: THREE.Vector3;
}

export const BRUSH_IDS: Record<string, number> = { straight: 0, spun: 1, sunburst: 2 };

/** v0.14.9 (Fix 2): shared program cache keys — ONE compiled shader per class. */
export const PBR_PROGRAM_KEY_OPAQUE = 'm2m-procedural-pbr-opaque-v1';
export const PBR_PROGRAM_KEY_GLASS = 'm2m-procedural-pbr-glass-v1';

/**
 * v0.14.15 — shader-compilation safety net (source level).
 *
 * Returns every `uPbr*` uniform the injected GLSL READS but never DECLARES.
 * A hit here is a guaranteed `'uPbrSeed' : undeclared identifier`-class
 * failure: three logs `THREE.WebGLProgram: Shader Error … VALIDATE_STATUS
 * false`, the program never links, and the mesh draws NOTHING — a silent
 * invisible-mesh regression that jsdom tests cannot see because no GL ever
 * runs. The gate in `v01415ShaderSafety.test.ts` asserts this is empty for
 * every knob combination.
 */
export function pbrUndeclaredUniforms(): string[] {
  const declared = new Set(
    [...PBR_UNIFORMS_GLSL.matchAll(/uniform\s+\w+\s+(uPbr\w+)\s*;/g)].map((m) => m[1]),
  );
  const used = new Set<string>();
  for (const chunk of [PBR_FUNCS_GLSL, PBR_APPLY_COLOR, PBR_APPLY_BUMP, PBR_APPLY_EMISSIVE]) {
    for (const m of chunk.matchAll(/\buPbr[A-Za-z0-9_]*\b/g)) used.add(m[0]);
  }
  return [...used].filter((u) => !declared.has(u)).sort();
}

/**
 * Stable 0..1 phase for the brush-streak fbm (`pbrBrushStreak(seed, …)`).
 * Derived from the finish rather than a constant so two authored brush
 * directions on neighbouring parts never share the same grain.
 */
function pbrSeedFor(pbr: PbrOverrides, preset?: ProceduralPreset): number {
  const key = `${pbr.brush ?? ''}|${pbr.pattern ?? ''}|${preset?.pattern ?? 0}|${
    (preset?.color ?? []).join(',')
  }|${pbr.patternScale ?? ''}`;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 65536) / 65536;
}

function makeUniforms(pbr: PbrOverrides, preset?: ProceduralPreset): Record<string, THREE.IUniform> {
  const patternId = pbr.pattern ? PATTERN_IDS[pbr.pattern] : (preset?.pattern ?? 0);
  const color = preset?.color ?? [1, 1, 1];
  const color2 = preset?.color2 ?? [0.5, 0.5, 0.5];
  return {
    uPbrPattern: { value: patternId },
    uPbrScale: { value: (pbr.patternScale ?? preset?.scale ?? 4.0) },
    uPbrHalfH: { value: 0.5 },
    uPbrBBoxCenter: { value: new THREE.Vector3(0, 0, 0) },
    uPbrBBoxSize: { value: new THREE.Vector3(1, 1, 1) },
    uPbrColor: { value: new THREE.Vector3(color[0], color[1], color[2]) },
    uPbrColor2: { value: new THREE.Vector3(color2[0], color2[1], color2[2]) },
    uPbrWear: { value: pbr.wear ?? 0 },
    uPbrDirt: { value: pbr.dirt ?? 0 },
    uPbrRoughVar: { value: pbr.roughVar ?? 0 },
    uPbrBrush: { value: BRUSH_IDS[pbr.brush ?? 'straight'] ?? 0 },
    // v0.14.13: the brush only runs when it was authored or the preset is an
    // anisotropic (satin) conductor — `brushed_steel` is the only such preset.
    uPbrBrushOn: {
      value: pbr.brush !== undefined || preset?.anisotropy !== undefined ? 1 : 0,
    },
    uPbrBrushAmt: {
      value:
        pbr.anisotropy ??
        preset?.anisotropy ??
        (pbr.brush !== undefined || preset?.anisotropy !== undefined ? 0.45 : 0),
    },
    // v0.14.15: declared alongside its use (see PBR_UNIFORMS_GLSL). Stable
    // per finish so two authored brush directions never share grain phase.
    uPbrSeed: { value: pbrSeedFor(pbr, preset) },
    uPbrPlank: { value: pbr.plank ?? 0 },
    uPbrBump: { value: pbr.bump ?? preset?.bump ?? 0.25 },
  };
}

/** Apply a named preset (metals, glass/water Beer's law, …) to a physical material. */
export function applyProceduralPreset(
  mat: THREE.MeshPhysicalMaterial,
  presetName: string
): ProceduralPreset | undefined {
  const preset = PROCEDURAL_PBR_PRESETS[presetName];
  if (!preset) return undefined;
  mat.color.setRGB(preset.color[0], preset.color[1], preset.color[2]);
  mat.metalness = preset.metallic;
  mat.roughness = preset.roughness;
  if (preset.clearcoat !== undefined) {
    mat.clearcoat = preset.clearcoat;
    mat.clearcoatRoughness = 0.05; // spec 2.4 fixed coat roughness
  }
  if (preset.sheen !== undefined) {
    mat.sheen = preset.sheen;
    mat.sheenRoughness = 0.5; // spec 2.4
  }
  if (preset.transmission !== undefined) {
    // v0.14.13: `glass`/`water` must stay transmissive by default even when an
    // override omits `pbr.transmission`. Below the hero-glass threshold the
    // crystal falls back to a plain alpha blend and renders as a solid disc
    // that hides the dial/movement behind it.
    const glassFloor = presetName === 'glass' || presetName === 'water' ? 0.92 : 0;
    const wantTransmission = Math.max(preset.transmission, glassFloor);
    if (mat.transmission !== wantTransmission) {
      mat.transmission = wantTransmission;
      // three only re-evaluates program parameters when `version` bumps, so a
      // transmission change without this left the material on the program it
      // was first compiled with (an OPAQUE one) and the crystal stayed solid.
      mat.needsUpdate = true;
    }
    if (wantTransmission > 0 && !mat.transparent) {
      mat.transparent = true;
      mat.needsUpdate = true;
    }
    mat.ior = preset.ior ?? 1.5;
    if (preset.depth !== undefined) {
      // Beer's law: sigma = -ln(color)/depth -> three's attenuation pair
      const depth = Math.max(preset.depth, 1e-4);
      mat.attenuationDistance = depth;
      mat.attenuationColor.setRGB(preset.color[0], preset.color[1], preset.color[2]);
      mat.thickness = depth;
    }
  }
  if (preset.emissive) {
    mat.emissive.setRGB(
      preset.emissive[0] * (preset.emissionStrength ?? 1),
      preset.emissive[1] * (preset.emissionStrength ?? 1),
      preset.emissive[2] * (preset.emissionStrength ?? 1)
    );
  }
  if (preset.anisotropy !== undefined) {
    mat.anisotropy = preset.anisotropy; // Turquin 2019 rough-metal compensation rides on anisotropy+MS
  }
  // Gulbrandsen 2014: normal reflectivity -> specularColor, grazing tint -> specularF90
  if (preset.edgeTint) {
    // Gulbrandsen grazing tint g rides on specularColor (F0 = r via the
    // base colour); the g pair is kept for the exporter / Turquin note.
    mat.specularColor.setRGB(preset.color[0], preset.color[1], preset.color[2]);
    mat.userData.gulbrandsenEdge = preset.edgeTint;
    mat.userData.gulbrandsenReflectivity = preset.reflectivity ?? preset.color;
  }
  return preset;
}

/**
 * Attach the zero-UV procedural pattern/realism stack to a physical
 * material (idempotent — one injection per material).
 */
export function attachProceduralPbr(
  mat: THREE.MeshPhysicalMaterial,
  pbr: PbrOverrides,
  preset?: ProceduralPreset
): void {
  if (mat.userData.m2mProceduralPbr) return;
  const uniforms = makeUniforms(pbr, preset);
  mat.userData.m2mProceduralPbr = uniforms;
  mat.userData.m2mPbrPattern = uniforms.uPbrPattern.value;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vPbrObjPos;\nvarying vec3 vPbrObjNormal;'
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n\tvPbrObjPos = position;\n\tvPbrObjNormal = normal;'
      );
    // v0.14.12 (Addendum 1): the noise/hash core and every derivative below
    // are meaningless at mediump. Force highp for everything the procedural
    // patch declares; where a mobile driver still downgrades, the clamps in
    // PBR_APPLY_BUMP keep the result finite.
    shader.fragmentShader =
      'precision highp float;\n' +
      shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n${PBR_UNIFORMS_GLSL}\n${PBR_FUNCS_GLSL}\nfloat vPbrRoughDelta;float vPbrMetalDelta;vec3 vPbrEmissive;`
      )
      .replace('#include <color_fragment>', `#include <color_fragment>\n${PBR_APPLY_COLOR}`)
      .replace(
        '#include <roughnessmap_fragment>',
        // v0.14.12 (Addendum 1): the 0.02 floor keeps the GGX denominator
        // (`4 NoL NoV + a2`) and the anisotropic tangent terms off zero.
        '#include <roughnessmap_fragment>\n\troughnessFactor = clamp(roughnessFactor + vPbrRoughDelta, 0.02, 1.0);'
      )
      // v0.14.6: metalnessFactor is declared inside <metalnessmap_fragment>,
      // which three places AFTER <roughnessmap_fragment> — injecting the metal
      // delta next to the roughness delta referenced it before declaration and
      // failed real WebGL shader compilation ("undeclared identifier").
      .replace(
        '#include <metalnessmap_fragment>',
        '#include <metalnessmap_fragment>\n\tmetalnessFactor = clamp(metalnessFactor + vPbrMetalDelta, 0.0, 1.0);'
      )
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${PBR_APPLY_BUMP}`)
      .replace('#include <emissivemap_fragment>', `${PBR_APPLY_EMISSIVE}\n#include <emissivemap_fragment>`);
  };
  // v0.14.9 (Fix 2): every pattern/wear/dirt/roughVar/brush knob is already a
  // UNIFORM, so keying the program on them recompiled one monolithic fragment
  // shader per preset (7 on mobile for concrete/gold/brushed_steel/marble/
  // walnut/copper). One key per shader CLASS is enough: opaque procedural PBR
  // vs. transmissive glass PBR (three's own defines separate the rest).
  mat.customProgramCacheKey = () =>
    mat.transmission > 0 ? PBR_PROGRAM_KEY_GLASS : PBR_PROGRAM_KEY_OPAQUE;
  mat.needsUpdate = true;
}

/** Push the geometry bbox into the pattern uniforms (call once per mesh). */
export function updateProceduralPbrBounds(
  mat: THREE.MeshPhysicalMaterial,
  geometry: THREE.BufferGeometry
): void {
  const uniforms = mat.userData.m2mProceduralPbr as Record<string, THREE.IUniform> | undefined;
  if (!uniforms) return;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bb = geometry.boundingBox;
  if (!bb) return;
  const center = bb.getCenter(new THREE.Vector3());
  const size = bb.getSize(new THREE.Vector3());
  (uniforms.uPbrBBoxCenter.value as THREE.Vector3).copy(center);
  (uniforms.uPbrBBoxSize.value as THREE.Vector3).copy(size);
  uniforms.uPbrHalfH.value = Math.max(size.y * 0.5, 1e-4);
}

/** One-shot helper used by materials3d: preset + pattern + bounds hook. */
export function applyZeroUvProceduralPbr(
  mat: THREE.MeshPhysicalMaterial,
  pbr: PbrOverrides
): void {
  const preset = pbr.preset ? applyProceduralPreset(mat, pbr.preset) : undefined;
  // v0.14.13: a preset-only pbr stopped at `applyProceduralPreset` unless it
  // carried an explicit `pattern`, so `brushed_steel` (`pattern: 0`) never
  // received the procedural program — `uPbrBrush`, wear, dirt and roughVar
  // were all dead on it. Attach for patterns, authored brushes, anisotropic
  // satin presets and explicit wear knobs alike.
  const needsPbr =
    Boolean(pbr.pattern) ||
    Boolean(preset?.pattern) ||
    pbr.brush !== undefined ||
    Boolean(preset?.anisotropy) ||
    Boolean(pbr.wear) ||
    Boolean(pbr.dirt) ||
    Boolean(pbr.roughVar) ||
    Boolean(pbr.bump);
  if (needsPbr) attachProceduralPbr(mat, pbr, preset);
  // Beer's law depth without a preset (author-specified absorption)
  if (pbr.depth !== undefined && pbr.depth > 0) {
    mat.transmission = mat.transmission > 0 ? mat.transmission : 1;
    mat.attenuationDistance = Math.max(pbr.depth, 1e-4);
    const c = mat.color;
    mat.attenuationColor.setRGB(c.r, c.g, c.b);
    mat.thickness = Math.max(pbr.depth, 1e-4);
  }
}

// ------------------------------------------------- physical sky + rig

export interface PhysicalSkyOptions {
  /** haze 1..10 (bob `physical`); mie = 0.021 * haze. */
  haze?: number;
  /** Sun direction (unit vector, z-up world). */
  sunDir?: [number, number, number];
  strength?: number;
}

/**
 * §2.4 physical sky dome material: Rayleigh (0.046, 0.108, 0.265) +
 * Mie (g = 0.76, 0.021·haze) with Kasten-Young air mass — the closed
 * form from bob pack 5.7. BackSide sphere, zero textures.
 */
export function createPhysicalSkyMaterial(opts: PhysicalSkyOptions = {}): THREE.ShaderMaterial {
  const haze = Math.min(10, Math.max(1, opts.haze ?? 3));
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uHaze: { value: haze },
      uMie: { value: 0.021 * haze },
      uRayleigh: { value: new THREE.Vector3(0.046, 0.108, 0.265) },
      uMieG: { value: 0.76 },
      uSunDir: { value: new THREE.Vector3(...(opts.sunDir ?? [0.4, 0.2, 0.85])) },
      // v0.17 PR4: world-light-clock sky ramp (mix 0 = legacy Rayleigh sky).
      uClockTop: { value: new THREE.Color('#87A8D8') },
      uClockHorizon: { value: new THREE.Color('#D8C8A8') },
      uClockMix: { value: 0 },
      uStrength: { value: opts.strength ?? 1 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uHaze;
      uniform float uMie;
      uniform vec3 uRayleigh;
      uniform float uMieG;
      uniform vec3 uSunDir;
      uniform vec3 uClockTop;
      uniform vec3 uClockHorizon;
      uniform float uClockMix;
      uniform float uStrength;
      varying vec3 vDir;
      // Kasten-Young air mass: am = sqrt(elev^2 + 1601) - elev, elev = max(z,0)*800
      vec3 skyTr(float z, float k) {
        float elev = max(z, 0.0) * 800.0;
        float am = sqrt(elev * elev + 1601.0) - elev;
        vec3 scatter = uRayleigh + 0.023 * uHaze * k;
        return exp(-am * (scatter * k - vec3(0.03, 0.035, 0.002)));
      }
      void main() {
        vec3 d = normalize(vDir);
        float cg = dot(d, normalize(uSunDir));
        // Henyey-Greenstein g = 0.76 (bob: hg = 1.5776 - 1.52*cos)
        float hg = 1.5776 - 1.52 * cg;
        float pm = uMie * 0.0337 / (hg * sqrt(max(hg, 1e-4)));
        vec3 scatter = uRayleigh * 0.0597 * (1.0 + cg * cg) + pm;
        vec3 extinction = uRayleigh + uMie * 1.1;
        vec3 tv = skyTr(d.z, 1.0);
        float sunZ = normalize(uSunDir).z;
        float k2 = pow(1.0 - clamp(sunZ, 0.0, 1.0), 4.0);
        vec3 ts = skyTr(sunZ, k2) + 0.2 * skyTr(sunZ, 0.15);
        vec3 c = (scatter / extinction) * (1.0 - tv) * ts * 4.0 * uStrength
          * smoothstep(-0.12, 0.0, sunZ);
        vec3 bottom = uRayleigh * 0.4;
        // v0.14.9 (Fix 5): the ground fade must follow the VERTICAL axis.
        // Blending on -d.z collapsed the entire forward hemisphere (exactly
        // what the camera looks at) into near-black bottom*lum, so a
        // physicalSky beat behind a solid backgroundOverride rendered pitch
        // black. Only the true lower hemisphere (d.y < 0) darkens now.
        vec3 col = mix(c, bottom * dot(c, vec3(0.2126, 0.7152, 0.0722)), sqrt(max(-d.y, 0.0)));
        vec3 clockRamp = mix(uClockHorizon, uClockTop, pow(clamp(d.z, 0.0, 1.0), 0.55));
        col = mix(col, clockRamp * uStrength, uClockMix);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

export interface StudioRigLight {
  position: [number, number, number];
  power: number;
  size: number;
  color: [number, number, number];
}

/**
 * §2.4 / pack 5.9 auto-scaled 3-point studio_rig: r = boundingRadius,
 * s = r^2, exact bob offsets/powers/colours. Returns light descriptors
 * plus THREE lights ready to add to a scene.
 */
export function createStudioRig(boundingBox: THREE.Box3): {
  radius: number;
  rig: StudioRigLight[];
  lights: THREE.Light[];
} {
  const size = boundingBox.getSize(new THREE.Vector3());
  const center = boundingBox.getCenter(new THREE.Vector3());
  const r = Math.max(Math.max(size.x, size.y, size.z) / 2, 0.1);
  const s = r * r;
  const rig: StudioRigLight[] = [
    { position: [-2.2 * r, -2.6 * r, 2.8 * r], power: 100 * s, size: 1.6 * r, color: [1, 0.96, 0.9] },
    { position: [3.0 * r, -1.6 * r, 1.2 * r], power: 25 * s, size: 2.0 * r, color: [0.85, 0.9, 1] },
    { position: [0.6 * r, 3.0 * r, 2.4 * r], power: 60 * s, size: 1.2 * r, color: [1, 1, 1] },
  ];
  const lights: THREE.Light[] = rig.map((spec, i) => {
    const light = new THREE.PointLight(
      new THREE.Color(spec.color[0], spec.color[1], spec.color[2]),
      spec.power,
      0,
      2
    );
    light.name = `studio_rig_${i}`;
    light.position.set(
      center.x + spec.position[0],
      center.y + spec.position[1],
      center.z + spec.position[2]
    );
    return light;
  });
  return { radius: r, rig, lights };
}
