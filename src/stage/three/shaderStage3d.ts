import * as THREE from 'three';
import type { StageLayer } from '../../types/motionDoc';

export type ShaderPreset3D =
  | 'liquidChrome'
  | 'liquidGlass'
  | 'volumetricAurora'
  | 'flutedGlass'
  | 'causticsField'
  | 'sdfMetaballs'
  | 'particleRibbon'
  | 'custom';

const BASE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  uniform float uTime;
  uniform float uAudio;
  uniform float uIntensity;
  uniform float uDisplaceAmp;

  void main() {
    vUv = uv;
    vec3 pos = position;
    if (uDisplaceAmp > 0.0001) {
      float wave = sin(pos.x * 3.1 + uTime * 1.4) * cos(pos.y * 2.7 - uTime * 1.1)
                 + 0.5 * sin(pos.z * 4.3 + uTime * 1.9);
      float amp = uDisplaceAmp * uIntensity * (1.0 + uAudio * 0.85);
      pos += normal * wave * amp;
    }
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    vViewPos = -mvPos.xyz;
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const LIQUID_CHROME_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  uniform float uTime;
  uniform float uAudio;
  uniform float uIntensity;
  uniform vec3 uAccent;
  uniform vec3 uSecondary;

  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vViewPos);
    float fresnel = pow(1.0 - max(dot(n, v), 0.0), 2.4);
    float band = 0.5 + 0.5 * sin(n.x * 5.0 + n.y * 4.0 + uTime * 1.2 + uAudio * 2.0);
    vec3 irid = mix(uAccent, uSecondary, band);
    vec3 base = mix(vec3(0.06, 0.08, 0.14), irid, 0.35 + 0.65 * fresnel);
    vec3 lightDir = normalize(vec3(0.6, 0.8, 0.7));
    float spec = pow(max(dot(reflect(-lightDir, n), v), 0.0), 36.0);
    vec3 col = base + spec * mix(vec3(1.0), irid, 0.35) * (0.9 + 0.4 * uIntensity);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const VOLUMETRIC_AURORA_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uAudio;
  uniform float uIntensity;
  uniform vec3 uAccent;
  uniform vec3 uSecondary;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r1 = sin(p.x * 3.4 + uTime * 0.9 + sin(p.y * 2.5 - uTime * 0.6));
    float r2 = cos(p.x * 2.1 - uTime * 0.7 + p.y * 3.2);
    float ribbon = exp(-abs(p.y - 0.32 * r1) * 5.5) + 0.75 * exp(-abs(p.y + 0.28 * r2) * 6.5);
    float edgeFade = smoothstep(1.0, 0.15, length(p * vec2(0.85, 1.05)));
    float glow = clamp(ribbon * edgeFade * (0.7 + 0.5 * uIntensity + uAudio * 0.45), 0.0, 1.0);
    vec3 col = mix(uAccent, uSecondary, 0.5 + 0.5 * r2) * (0.85 + 0.7 * glow);
    gl_FragColor = vec4(col, glow);
  }
`;

const FLUTED_GLASS_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uAudio;
  uniform float uIntensity;
  uniform vec3 uAccent;
  uniform vec3 uSecondary;

  void main() {
    float flutes = sin(vUv.x * 68.0);
    float refractOffset = flutes * 0.045 * uIntensity;
    float sweep = smoothstep(0.18, 0.0, abs(fract(vUv.x * 0.65 - uTime * 0.22 + refractOffset) - 0.5));
    float grad = smoothstep(0.0, 1.0, vUv.y + refractOffset * 2.0);
    vec3 base = mix(uAccent * 0.38, uSecondary * 0.46, grad);
    vec3 spec = vec3(1.0) * sweep * (0.45 + 0.35 * max(flutes, 0.0) + uAudio * 0.25);
    float alpha = 0.58 + 0.28 * sweep + 0.1 * abs(flutes);
    gl_FragColor = vec4(base + spec, clamp(alpha, 0.0, 0.96));
  }
`;

const CAUSTICS_FIELD_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uAudio;
  uniform float uIntensity;
  uniform vec3 uAccent;
  uniform vec3 uSecondary;

  void main() {
    vec2 uv = vUv * 4.2;
    float t = uTime * 0.85;
    float v = 0.0;
    for (int i = 0; i < 4; i++) {
      float fi = float(i) + 1.0;
      uv += vec2(sin(uv.y * fi + t), cos(uv.x * fi - t)) * 0.45;
      v += abs(sin(uv.x + uv.y));
    }
    float caustic = pow(clamp(1.0 - v * 0.22, 0.0, 1.0), 3.0) * (1.0 + uAudio * 0.6) * uIntensity;
    vec3 col = mix(uSecondary * 0.18, uAccent, clamp(caustic, 0.0, 1.0)) + vec3(caustic * 0.6);
    gl_FragColor = vec4(col, clamp(0.25 + caustic * 0.85, 0.0, 1.0));
  }
`;

const SDF_METABALLS_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uAudio;
  uniform float uIntensity;
  uniform vec3 uAccent;
  uniform vec3 uSecondary;

  float smin(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
    return mix(b, a, h) - k * h * (1.0 - h);
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float t = uTime;
    float rBoost = 1.0 + uAudio * 0.22;
    vec2 c1 = vec2(sin(t * 1.1) * 0.36, cos(t * 0.8) * 0.24);
    vec2 c2 = vec2(cos(t * 0.9) * -0.34, sin(t * 1.3) * 0.28);
    vec2 c3 = vec2(sin(t * 0.6 + 1.4) * 0.2, cos(t * 1.2 + 0.7) * -0.3);
    float d = smin(length(p - c1) - 0.28 * rBoost, length(p - c2) - 0.25 * rBoost, 0.28);
    d = smin(d, length(p - c3) - 0.22 * rBoost, 0.28);
    float edge = smoothstep(0.03, -0.02, d);
    float rim = smoothstep(-0.18, 0.0, d) * edge;
    vec3 col = mix(uAccent, uSecondary, 0.5 + 0.5 * p.x) * (0.7 + 0.65 * rim * uIntensity);
    gl_FragColor = vec4(col, edge);
  }
`;

const PARTICLE_RIBBON_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  uniform float uTime;
  uniform float uAudio;
  uniform float uIntensity;
  uniform vec3 uAccent;
  uniform vec3 uSecondary;

  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vViewPos);
    float fresnel = pow(1.0 - max(dot(n, v), 0.0), 1.8);
    float pulse = pow(0.5 + 0.5 * sin(vUv.x * 26.0 - uTime * 4.0), 4.0);
    vec3 col = mix(uAccent, uSecondary, vUv.x) * (0.45 + 0.85 * pulse * uIntensity + uAudio * 0.4) + vec3(fresnel * 0.4);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const LIQUID_GLASS_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  uniform float uTime;
  uniform float uAudio;
  uniform float uIntensity;
  uniform vec3 uAccent;
  uniform vec3 uSecondary;

  float sdRoundedBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
  }

  vec3 sampleGlassField(vec2 uv) {
    float w1 = sin(uv.x * 5.2 + uTime * 0.75) * cos(uv.y * 4.4 - uTime * 0.55);
    float w2 = sin((uv.x + uv.y) * 6.8 - uTime * 0.9 + uAudio * 1.4);
    float mixFactor = clamp(0.5 + 0.35 * w1 + 0.25 * w2, 0.0, 1.0);
    return mix(uAccent * 0.65, uSecondary * 0.82, mixFactor);
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float d = sdRoundedBox(p, vec2(0.86, 0.86), 0.28);
    float mask = smoothstep(0.03, -0.02, d);
    if (mask < 0.01) discard;

    // Curved lens bevel normal from SDF distance
    float bevel = smoothstep(-0.32, 0.0, d);
    vec2 gradDir = normalize(p + vec2(0.0001));
    vec3 n = normalize(mix(normalize(vNormal), vec3(gradDir * bevel * 1.25, 0.78), 0.72));
    vec3 v = normalize(vViewPos);

    // Snell-inspired refraction + RGB chromatic dispersion along the lens rim
    vec2 refractVec = n.xy * (0.095 + 0.065 * uIntensity) * (0.35 + 0.65 * bevel);
    float r = sampleGlassField(vUv - refractVec * 1.18).r;
    float g = sampleGlassField(vUv - refractVec * 1.00).g;
    float b = sampleGlassField(vUv - refractVec * 0.82).b;
    vec3 refracted = vec3(r, g, b);

    // Fresnel specular rim + animated diagonal caustic sheen
    float fresnel = pow(1.0 - max(dot(n, v), 0.0), 2.6);
    float sheen = smoothstep(0.22, 0.0, abs(fract((vUv.x * 0.75 + vUv.y * 0.45) - uTime * 0.18) - 0.5));
    float rim = smoothstep(-0.11, -0.01, d) * mask;
    vec3 col = refracted * 0.78
             + vec3(1.0) * (fresnel * (0.68 + 0.3 * uIntensity) + sheen * 0.36 + rim * 0.42)
             + mix(uAccent, uSecondary, 0.5) * (0.18 * uAudio);
    float alpha = clamp((0.46 + 0.44 * fresnel + 0.22 * rim) * mask, 0.0, 0.96);
    gl_FragColor = vec4(col, alpha);
  }
`;

const FRAG_BY_PRESET: Record<Exclude<ShaderPreset3D, 'custom'>, { frag: string; transparent: boolean; displaceAmp: number }> = {
  liquidChrome: { frag: LIQUID_CHROME_FRAG, transparent: false, displaceAmp: 0.14 },
  liquidGlass: { frag: LIQUID_GLASS_FRAG, transparent: true, displaceAmp: 0.04 },
  volumetricAurora: { frag: VOLUMETRIC_AURORA_FRAG, transparent: true, displaceAmp: 0.08 },
  flutedGlass: { frag: FLUTED_GLASS_FRAG, transparent: true, displaceAmp: 0.0 },
  causticsField: { frag: CAUSTICS_FIELD_FRAG, transparent: true, displaceAmp: 0.03 },
  sdfMetaballs: { frag: SDF_METABALLS_FRAG, transparent: true, displaceAmp: 0.0 },
  particleRibbon: { frag: PARTICLE_RIBBON_FRAG, transparent: false, displaceAmp: 0.0 },
};

const CUSTOM_SHADER_HEADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  uniform float uTime;
  uniform float uAudio;
  uniform float uIntensity;
  uniform vec3 uAccent;
  uniform vec3 uSecondary;
`;

export function sanitizeCustomFragmentShader(rawGlsl?: string): string {
  const src = (rawGlsl ?? '').trim().slice(0, 4000);
  if (!src || !/\bvoid\s+main\s*\(/.test(src) || /#version\b|#extension\b/i.test(src)) {
    return VOLUMETRIC_AURORA_FRAG;
  }
  const hasUniforms = /\buTime\b/.test(src) && /\bvarying\s+vec2\s+vUv\b/.test(src);
  return hasUniforms ? src : `${CUSTOM_SHADER_HEADER}\n${src}`;
}

export function buildShaderStageGroup3d(layer: StageLayer, isLowTier = false): THREE.Group {
  const preset = ((layer as { shaderPreset?: ShaderPreset3D }).shaderPreset ?? 'liquidChrome') as ShaderPreset3D;
  const spec =
    preset === 'custom'
      ? {
          frag: sanitizeCustomFragmentShader((layer as { customFragmentShader?: string }).customFragmentShader),
          transparent: true,
          displaceAmp: 0.0,
        }
      : FRAG_BY_PRESET[preset] ?? FRAG_BY_PRESET.liquidChrome;
  const accent = new THREE.Color(layer.primitiveColor || '#00F5D4');
  const secondary = new THREE.Color(layer.emissiveColor || '#FF4D8D');

  let geometry: THREE.BufferGeometry;
  if (preset === 'liquidChrome') {
    geometry = new THREE.IcosahedronGeometry(1.12, isLowTier ? 3 : 5);
  } else if (preset === 'particleRibbon') {
    geometry = new THREE.TorusKnotGeometry(0.88, 0.22, isLowTier ? 64 : 128, isLowTier ? 12 : 24);
  } else {
    geometry = new THREE.PlaneGeometry(3.4, 2.2, isLowTier ? 16 : 40, isLowTier ? 12 : 28);
  }

  const material = new THREE.ShaderMaterial({
    vertexShader: BASE_VERTEX,
    fragmentShader: spec.frag,
    transparent: spec.transparent,
    depthWrite: !spec.transparent,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uAudio: { value: 0 },
      uIntensity: { value: (layer as { shaderIntensity?: number }).shaderIntensity ?? 1.0 },
      uDisplaceAmp: { value: spec.displaceAmp },
      uAccent: { value: accent },
      uSecondary: { value: secondary },
    },
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'shader-stage-mesh';
  const group = new THREE.Group();
  group.add(mesh);
  group.userData.shaderMaterial = material;
  group.userData.shaderSpeed = (layer as { shaderSpeed?: number }).shaderSpeed ?? 1.0;
  return group;
}

export function updateShaderStageGroup3d(group: THREE.Group, localTimeSec: number, audioLevel = 0): void {
  const mesh = group.getObjectByName('shader-stage-mesh') as THREE.Mesh | undefined;
  const mat = (mesh?.material as THREE.ShaderMaterial | undefined)
    ?? (group.userData.shaderMaterial as THREE.ShaderMaterial | undefined);
  if (!mat) return;
  const speed = (mesh?.parent?.userData.shaderSpeed as number | undefined)
    ?? (group.userData.shaderSpeed as number | undefined)
    ?? 1.0;
  mat.uniforms.uTime.value = localTimeSec * speed;
  mat.uniforms.uAudio.value = Math.max(0, Math.min(1.5, audioLevel));
}
