import * as THREE from 'three';

/**
 * Blueprint R2 / Pillar 3: screen-space ambient occlusion for the 3D foreground.
 *
 * Both Stage and export call `renderForegroundPass` in place of a bare `renderer.render(fgScene, fgCamera)`.
 * With strength 0 it is exactly that call. Above 0 it adds two steps:
 *   1. a depth-only pass of the foreground into a render target (MeshDepthMaterial override);
 *   2. a fullscreen occlusion quad that darkens crevices by comparing linearised depth in a disk kernel.
 *
 * Limit: this is a single-scale approximation without normal reconstruction, and it adds one extra
 * foreground draw plus the shadow pass. The pure helpers below are unit-tested; the shader needs a
 * WebGL context, so its visual output is NOT verified in this sandbox.
 */
export interface SsaoPlan {
  radiusUv: number;
  rangeWorld: number;
  bias: number;
  intensity: number;
  sampleCount: number;
  /** v0.15.0 (B.5): 0..1 attenuation of occlusion on directly key-lit faces (indirect-only crevice AO). */
  keyAttenuation: number;
}

/** v0.15.0 (B.5): pure mirror of the shader math \u2014 occlusion survives in ambient crevices but attenuates where the surface faces the key light, so bright dielectric faces never grey out. */
export function indirectOnlyOcclusion(occlusion: number, keyFacing: number, attenuation: number): number {
  const occ = Math.min(1, Math.max(0, occlusion));
  const facing = Math.min(1, Math.max(0, keyFacing));
  const att = Math.min(1, Math.max(0, attenuation));
  return occ * (1 - att * facing);
}

export const SSAO_MAX_SAMPLES = 16;

/**
 * Wave 3A §1.4 (W3-G2): the world-space AO range scales with the hero
 * bounding radius — `0.03 * heroRadius .. 0.08 * heroRadius` (midpoint
 * `0.05 * r`). The default radius of 24 reproduces the legacy `1.2` exactly,
 * so callers that do not know the hero keep the old look.
 */
export const SSAO_HERO_RADIUS_DEFAULT = 24;

export function ssaoPlan(strength: number, heroRadius?: number): SsaoPlan | null {
  if (!Number.isFinite(strength) || strength <= 0) return null;
  const s = Math.min(1, strength);
  const r = typeof heroRadius === 'number' && Number.isFinite(heroRadius) && heroRadius > 0
    ? heroRadius
    : SSAO_HERO_RADIUS_DEFAULT;
  const rangeWorld = Math.min(0.08 * r, Math.max(0.03 * r, 0.05 * r));
  return {
    radiusUv: 0.008 + 0.018 * s,
    rangeWorld,
    bias: 0.012,
    intensity: 0.35 + 0.5 * s,
    sampleCount: 12,
    keyAttenuation: 0.45,
  };
}

export interface WebGlBloomPlan {
  threshold: number;
  intensity: number;
}

/** Wave 3A §1.3 (W3-G1): HDR bloom — threshold reads LINEAR radiance > 1. */
export const BLOOM_THRESHOLD_DEFAULT = 1.25;
export const BLOOM_THRESHOLD_MIN = 0.5;
export const BLOOM_THRESHOLD_MAX = 3;

export function clampBloomThreshold(threshold: number | undefined): number {
  if (typeof threshold !== 'number' || !Number.isFinite(threshold)) return BLOOM_THRESHOLD_DEFAULT;
  return Math.min(BLOOM_THRESHOLD_MAX, Math.max(BLOOM_THRESHOLD_MIN, threshold));
}

export function webglBloomPlan(strength: number, threshold?: number): WebGlBloomPlan | null {
  if (!Number.isFinite(strength) || strength <= 0) return null;
  const s = Math.min(1, strength);
  return {
    // Default 1.25 (range 0.5..3.0): only radiance ABOVE 1.0 — i.e. genuine
    // HDR highlights, not midtones — enters the glow. The legacy
    // `0.78 - 0.22*s` cut into midtones and produced a grey haze.
    threshold: clampBloomThreshold(threshold),
    // Spec band: strength 0.15..0.35, default 0.25 at the midpoint of 0..1.
    intensity: 0.15 + 0.2 * s,
  };
}

/** Vogel disk: deterministic, evenly spread, inside the unit disk. Pure. */
export function ssaoDiskSamples(count: number): Array<[number, number]> {
  const n = Math.max(1, Math.min(SSAO_MAX_SAMPLES, Math.floor(count)));
  const golden = Math.PI * (3 - Math.sqrt(5));
  const out: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((i + 0.5) / n);
    const a = i * golden;
    out.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return out;
}

const QUAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const SSAO_FRAG = /* glsl */ `
  uniform sampler2D tDepth;
  uniform float uRadiusUv;
  uniform float uRangeWorld;
  uniform float uBias;
  uniform float uIntensity;
  uniform float uNear;
  uniform float uFar;
  uniform vec2 uTexel;
  uniform int uCount;
  uniform vec2 uSamples[${SSAO_MAX_SAMPLES}];
  uniform float uKeyAttenuation;
  uniform vec3 uKeyDirView;
  uniform float uTanHalfFov;
  uniform float uAspect;
  varying vec2 vUv;
  // v0.15.0 (B.5): indirect-only AO \u2014 reconstruct the view-space surface
  // point/normal from depth so key-facing faces attenuate occlusion while
  // ambient crevices (normal away from key) keep full occlusion.
  vec3 viewPosAt(vec2 uv) {
    float z = linearDepth(texture2D(tDepth, uv).r);
    vec2 ndc = uv * 2.0 - 1.0;
    return vec3(ndc.x * z * uTanHalfFov * uAspect, ndc.y * z * uTanHalfFov, -z);
  }
  float keyFacingAt(vec2 uv) {
    vec3 p0 = viewPosAt(uv);
    vec3 px = viewPosAt(uv + vec2(uTexel.x, 0.0));
    vec3 py = viewPosAt(uv + vec2(0.0, uTexel.y));
    vec3 n = cross(px - p0, py - p0);
    float len = length(n);
    if (len < 1e-7) return 0.0;
    return clamp(dot(n / len, normalize(uKeyDirView)), 0.0, 1.0);
  }
  float linearDepth(float d) {
    return uNear * uFar / (uFar - d * (uFar - uNear));
  }
  float sampleOcc(vec2 uv) {
    float d0 = texture2D(tDepth, uv).r;
    if (d0 >= 0.99999) return 0.0;
    float z0 = linearDepth(d0);
    // Approximate view-space normal gradient via central depth differences to reject grazing acne.
    float zx = linearDepth(texture2D(tDepth, uv + vec2(uTexel.x, 0.0)).r) - z0;
    float zy = linearDepth(texture2D(tDepth, uv + vec2(0.0, uTexel.y)).r) - z0;
    float slopeBias = uBias + min(0.04, (abs(zx) + abs(zy)) * 0.5);
    float occ = 0.0;
    for (int i = 0; i < ${SSAO_MAX_SAMPLES}; i++) {
      if (i >= uCount) break;
      float d = texture2D(tDepth, uv + uSamples[i] * uRadiusUv).r;
      float diff = z0 - linearDepth(d);
      if (d < 0.99999 && diff > slopeBias) {
        occ += 1.0 - min(diff / uRangeWorld, 1.0);
      }
    }
    return clamp(occ / float(uCount) * uIntensity, 0.0, 1.0);
  }
  void main() {
    // 5-tap edge-aware soft blur filter to remove high-frequency kernel stipple.
    float c = sampleOcc(vUv) * 0.4;
    c += sampleOcc(vUv + vec2(uTexel.x * 1.5, 0.0)) * 0.15;
    c += sampleOcc(vUv - vec2(uTexel.x * 1.5, 0.0)) * 0.15;
    c += sampleOcc(vUv + vec2(0.0, uTexel.y * 1.5)) * 0.15;
    c += sampleOcc(vUv - vec2(0.0, uTexel.y * 1.5)) * 0.15;
    float centerDepth = texture2D(tDepth, vUv).r;
    if (centerDepth < 0.99999 && uKeyAttenuation > 0.001) {
      c *= 1.0 - uKeyAttenuation * keyFacingAt(vUv);
    }
    gl_FragColor = vec4(0.0, 0.0, 0.0, clamp(c, 0.0, 1.0));
  }
`;

const BLOOM_FRAG = /* glsl */ `
  uniform sampler2D tColor;
  uniform float uThreshold;
  uniform float uIntensity;
  uniform vec2 uTexel;
  varying vec2 vUv;
  vec3 brightPass(vec2 uv) {
    vec4 col = texture2D(tColor, uv);
    float lum = dot(col.rgb, vec3(0.2126, 0.7152, 0.0722));
    float w = smoothstep(uThreshold, uThreshold + 0.3, lum);
    return col.rgb * w * col.a;
  }
  void main() {
    vec3 sum = brightPass(vUv) * 0.24;
    vec2 r1 = uTexel * 2.5;
    vec2 r2 = uTexel * 5.0;
    sum += brightPass(vUv + vec2(r1.x, 0.0)) * 0.12;
    sum += brightPass(vUv - vec2(r1.x, 0.0)) * 0.12;
    sum += brightPass(vUv + vec2(0.0, r1.y)) * 0.12;
    sum += brightPass(vUv - vec2(0.0, r1.y)) * 0.12;
    sum += brightPass(vUv + vec2(r2.x, r2.y)) * 0.07;
    sum += brightPass(vUv - vec2(r2.x, r2.y)) * 0.07;
    sum += brightPass(vUv + vec2(r2.x, -r2.y)) * 0.07;
    sum += brightPass(vUv - vec2(r2.x, -r2.y)) * 0.07;
    vec3 glow = sum * uIntensity;
    float alpha = clamp(max(glow.r, max(glow.g, glow.b)), 0.0, 1.0);
    gl_FragColor = vec4(glow, alpha);
  }
`;

const EDGE_FRAG = /* glsl */ `
  uniform sampler2D tColor;
  uniform vec3 uEdgeColor;
  uniform float uOpacity;
  uniform float uThreshold;
  uniform float uStep;
  uniform vec2 uTexel;
  varying vec2 vUv;
  float lumAt(vec2 uv) {
    vec3 c = texture2D(tColor, uv).rgb;
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }
  void main() {
    vec2 s = uTexel * uStep;
    float tl = lumAt(vUv + vec2(-s.x, -s.y));
    float tc = lumAt(vUv + vec2(0.0, -s.y));
    float tr = lumAt(vUv + vec2(s.x, -s.y));
    float ml = lumAt(vUv + vec2(-s.x, 0.0));
    float mr = lumAt(vUv + vec2(s.x, 0.0));
    float bl = lumAt(vUv + vec2(-s.x, s.y));
    float bc = lumAt(vUv + vec2(0.0, s.y));
    float brc = lumAt(vUv + vec2(s.x, s.y));
    float gx = (tr + 2.0 * mr + brc) - (tl + 2.0 * ml + bl);
    float gy = (bl + 2.0 * bc + brc) - (tl + 2.0 * tc + tr);
    float g = min(1.0, (abs(gx) + abs(gy)) * 0.35);
    float m = smoothstep(uThreshold, min(1.0, uThreshold + 0.18), g);
    gl_FragColor = vec4(uEdgeColor, m * uOpacity);
  }
`;

/** v0.17 PR2 (Pillar 2): authored screen-space edge request (scene post). */
export interface ScreenEdgePlan {
  colorHex: string;
  lineWidthPx: number;
  opacity: number;
  threshold: number;
}

/** Pure gate: a plan exists only for a positive-opacity authored request. */
export function screenEdgePlanFor(plan: ScreenEdgePlan | null | undefined): ScreenEdgePlan | null {
  if (!plan || !(plan.opacity > 0)) return null;
  return {
    colorHex: plan.colorHex,
    lineWidthPx: Math.min(8, Math.max(0.5, plan.lineWidthPx)),
    opacity: Math.min(1, Math.max(0, plan.opacity)),
    threshold: Math.min(0.6, Math.max(0.02, plan.threshold)),
  };
}

interface SsaoState {
  target: THREE.WebGLRenderTarget;
  bloomTarget: THREE.WebGLRenderTarget;
  edgeTarget: THREE.WebGLRenderTarget;
  edgeMaterial: THREE.ShaderMaterial;
  edgeColor: THREE.Color;
  depthMaterial: THREE.MeshDepthMaterial;
  quad: THREE.Mesh;
  quadScene: THREE.Scene;
  quadCamera: THREE.OrthographicCamera;
  material: THREE.ShaderMaterial;
  bloomMaterial: THREE.ShaderMaterial;
  width: number;
  height: number;
}

const stateByRenderer = new WeakMap<THREE.WebGLRenderer, SsaoState>();
const sharedViewportSize = new THREE.Vector2();

function ensureState(renderer: THREE.WebGLRenderer, width: number, height: number): SsaoState {
  let state = stateByRenderer.get(renderer);
  if (!state) {
    const depthTexture = new THREE.DepthTexture(width, height);
    const target = new THREE.WebGLRenderTarget(width, height, { depthTexture });
    const bloomTarget = new THREE.WebGLRenderTarget(Math.max(1, Math.round(width * 0.5)), Math.max(1, Math.round(height * 0.5)));
    const edgeTarget = new THREE.WebGLRenderTarget(width, height);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: depthTexture },
        uRadiusUv: { value: 0 },
        uRangeWorld: { value: 1 },
        uBias: { value: 0 },
        uIntensity: { value: 0 },
        uNear: { value: 0.1 },
        uFar: { value: 60 },
        uTexel: { value: new THREE.Vector2(1 / width, 1 / height) },
        uKeyAttenuation: { value: 0 },
        uKeyDirView: { value: new THREE.Vector3(0.3, 0.8, 0.5) },
        uTanHalfFov: { value: 0.5 },
        uAspect: { value: 1 },
        uCount: { value: 0 },
        uSamples: { value: Array.from({ length: SSAO_MAX_SAMPLES }, () => new THREE.Vector2()) },
      },
      vertexShader: QUAD_VERT,
      fragmentShader: SSAO_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const bloomMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: bloomTarget.texture },
        uThreshold: { value: 0.72 },
        uIntensity: { value: 0.5 },
        uTexel: { value: new THREE.Vector2(2 / width, 2 / height) },
      },
      vertexShader: QUAD_VERT,
      fragmentShader: BLOOM_FRAG,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const edgeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: edgeTarget.texture },
        uEdgeColor: { value: new THREE.Color('#111318') },
        uOpacity: { value: 1 },
        uThreshold: { value: 0.25 },
        uStep: { value: 1 },
        uTexel: { value: new THREE.Vector2(1 / width, 1 / height) },
      },
      vertexShader: QUAD_VERT,
      fragmentShader: EDGE_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const quadScene = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    quadScene.add(quad);
    state = {
      target,
      bloomTarget,
      edgeTarget,
      edgeMaterial,
      edgeColor: new THREE.Color('#111318'),
      depthMaterial: new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking }),
      quad,
      quadScene,
      quadCamera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
      material,
      bloomMaterial,
      width,
      height,
    };
    stateByRenderer.set(renderer, state);
  }
  if (state.width !== width || state.height !== height) {
    state.target.setSize(width, height);
    state.bloomTarget.setSize(Math.max(1, Math.round(width * 0.5)), Math.max(1, Math.round(height * 0.5)));
    state.edgeTarget.setSize(width, height);
    state.edgeMaterial.uniforms.uTexel.value.set(1 / width, 1 / height);
    state.material.uniforms.uTexel.value.set(1 / width, 1 / height);
    state.bloomMaterial.uniforms.uTexel.value.set(2 / width, 2 / height);
    state.width = width;
    state.height = height;
  }
  return state;
}

/**
 * Renders the foreground with normal-aware blurred SSAO and optional luminance-threshold HDR WebGL bloom.
 * With both strengths 0 this is exactly `renderer.render(fgScene, fgCamera)`.
 */
export function renderForegroundPass(
  renderer: THREE.WebGLRenderer,
  fgScene: THREE.Scene,
  fgCamera: THREE.PerspectiveCamera,
  strength: number,
  bloomStrength = 0,
  bloomThreshold?: number,
  heroRadius?: number,
  screenEdge?: ScreenEdgePlan | null,
): void {
  renderer.render(fgScene, fgCamera);
  const plan = ssaoPlan(strength, heroRadius);
  const bloom = webglBloomPlan(bloomStrength, bloomThreshold);
  const edge = screenEdgePlanFor(screenEdge);
  if ((!plan && !bloom && !edge) || fgScene.children.length === 0) return;

  const size = typeof renderer.getDrawingBufferSize === 'function'
    ? renderer.getDrawingBufferSize(sharedViewportSize)
    : renderer.getSize(sharedViewportSize);
  const state = ensureState(renderer, Math.max(1, Math.round(size.x)), Math.max(1, Math.round(size.y)));
  const prevTarget = renderer.getRenderTarget();
  const prevAutoClear = renderer.autoClear;

  if (plan) {
    const u = state.material.uniforms;
    u.uKeyAttenuation.value = plan.keyAttenuation;
    u.uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(fgCamera.fov) / 2);
    u.uAspect.value = size.x / Math.max(1, size.y);
    // Key direction: the shadow-casting directional light, travelled toward
    // the light in world space, rotated into view space for the shader.
    {
      const keyHolder: { dir: THREE.Vector3 | null } = { dir: null };
      fgScene.traverse((obj) => {
        if (keyHolder.dir) return;
        const light = obj as THREE.DirectionalLight;
        if (light.isDirectionalLight && light.castShadow) {
          const to = light.target ? light.target.position : new THREE.Vector3();
          keyHolder.dir = light.position.clone().sub(to).normalize();
        }
      });
      if (keyHolder.dir) {
        const viewDir = keyHolder.dir.applyQuaternion(fgCamera.quaternion.clone().invert());
        (u.uKeyDirView.value as THREE.Vector3).copy(viewDir);
      }
    }
    u.uRadiusUv.value = plan.radiusUv;
    u.uRangeWorld.value = plan.rangeWorld;
    u.uBias.value = plan.bias;
    u.uIntensity.value = plan.intensity;
    u.uNear.value = fgCamera.near;
    u.uFar.value = fgCamera.far;
    const samples = ssaoDiskSamples(plan.sampleCount);
    u.uCount.value = samples.length;
    (u.uSamples.value as THREE.Vector2[]).forEach((v, i) => {
      const s = samples[i];
      if (s) v.set(s[0], s[1]);
    });

    renderer.setRenderTarget(state.target);
    renderer.clear(true, true, true);
    fgScene.overrideMaterial = state.depthMaterial;
    renderer.render(fgScene, fgCamera);
    fgScene.overrideMaterial = null;

    state.quad.material = state.material;
    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = false;
    renderer.render(state.quadScene, state.quadCamera);
    renderer.autoClear = prevAutoClear;
  }

  if (bloom) {
    state.bloomMaterial.uniforms.uThreshold.value = bloom.threshold;
    state.bloomMaterial.uniforms.uIntensity.value = bloom.intensity;
    renderer.setRenderTarget(state.bloomTarget);
    renderer.clear(true, true, true);
    // Wave 3A §1.3: the bright pass must see LINEAR HDR radiance. Tone mapping
    // is off for this one source render only, so values above 1.0 (specular
    // kicks, emissives, sky) survive into `smoothstep(threshold, +0.3, lum)`.
    const prevToneMapping = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.render(fgScene, fgCamera);
    renderer.toneMapping = prevToneMapping;

    state.quad.material = state.bloomMaterial;
    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = false;
    renderer.render(state.quadScene, state.quadCamera);
    renderer.autoClear = prevAutoClear;
  }

  if (edge) {
    // v0.17 PR2: screen-edge post — re-render the foreground into the edge
    // target, Sobel the luminance, and blend the authored edge colour over
    // the already-rendered frame (NormalBlending, alpha = gradient mask).
    const eu = state.edgeMaterial.uniforms;
    (eu.uEdgeColor.value as THREE.Color).copy(state.edgeColor.set(edge.colorHex));
    eu.uOpacity.value = edge.opacity;
    eu.uThreshold.value = edge.threshold;
    eu.uStep.value = Math.max(1, edge.lineWidthPx);
    renderer.setRenderTarget(state.edgeTarget);
    renderer.clear(true, true, true);
    renderer.render(fgScene, fgCamera);
    state.quad.material = state.edgeMaterial;
    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = false;
    renderer.render(state.quadScene, state.quadCamera);
    renderer.autoClear = prevAutoClear;
  }
}

export function disposeSsao(renderer: THREE.WebGLRenderer): void {
  const state = stateByRenderer.get(renderer);
  if (!state) return;
  state.target.dispose();
  state.bloomTarget.dispose();
  state.depthMaterial.dispose();
  state.material.dispose();
  state.bloomMaterial.dispose();
  state.edgeTarget.dispose();
  state.edgeMaterial.dispose();
  state.quad.geometry.dispose();
  stateByRenderer.delete(renderer);
}
