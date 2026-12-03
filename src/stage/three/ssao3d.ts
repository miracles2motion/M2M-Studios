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
}

export const SSAO_MAX_SAMPLES = 16;

export function ssaoPlan(strength: number): SsaoPlan | null {
  if (!Number.isFinite(strength) || strength <= 0) return null;
  const s = Math.min(1, strength);
  return {
    radiusUv: 0.008 + 0.018 * s,
    rangeWorld: 1.2,
    bias: 0.012,
    intensity: 0.35 + 0.5 * s,
    sampleCount: 12,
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
  uniform int uCount;
  uniform vec2 uSamples[${SSAO_MAX_SAMPLES}];
  varying vec2 vUv;
  float linearDepth(float d) {
    return uNear * uFar / (uFar - d * (uFar - uNear));
  }
  void main() {
    float d0 = texture2D(tDepth, vUv).r;
    if (d0 >= 0.99999) { gl_FragColor = vec4(0.0); return; }
    float z0 = linearDepth(d0);
    float occ = 0.0;
    for (int i = 0; i < ${SSAO_MAX_SAMPLES}; i++) {
      if (i >= uCount) break;
      float d = texture2D(tDepth, vUv + uSamples[i] * uRadiusUv).r;
      float diff = z0 - linearDepth(d);
      if (d < 0.99999 && diff > uBias) {
        occ += 1.0 - min(diff / uRangeWorld, 1.0);
      }
    }
    float ao = clamp(occ / float(uCount) * uIntensity, 0.0, 1.0);
    gl_FragColor = vec4(0.0, 0.0, 0.0, ao);
  }
`;

interface SsaoState {
  target: THREE.WebGLRenderTarget;
  depthMaterial: THREE.MeshDepthMaterial;
  quad: THREE.Mesh;
  quadScene: THREE.Scene;
  quadCamera: THREE.OrthographicCamera;
  material: THREE.ShaderMaterial;
  width: number;
  height: number;
}

const stateByRenderer = new WeakMap<THREE.WebGLRenderer, SsaoState>();

function ensureState(renderer: THREE.WebGLRenderer, width: number, height: number): SsaoState {
  let state = stateByRenderer.get(renderer);
  if (!state) {
    const depthTexture = new THREE.DepthTexture(width, height);
    const target = new THREE.WebGLRenderTarget(width, height, { depthTexture });
    const material = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: depthTexture },
        uRadiusUv: { value: 0 },
        uRangeWorld: { value: 1 },
        uBias: { value: 0 },
        uIntensity: { value: 0 },
        uNear: { value: 0.1 },
        uFar: { value: 60 },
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
    const quadScene = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    quadScene.add(quad);
    state = {
      target,
      depthMaterial: new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking }),
      quad,
      quadScene,
      quadCamera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
      material,
      width,
      height,
    };
    stateByRenderer.set(renderer, state);
  }
  if (state.width !== width || state.height !== height) {
    state.target.setSize(width, height);
    state.width = width;
    state.height = height;
  }
  return state;
}

/**
 * Renders the foreground. With strength 0 this is exactly `renderer.render(fgScene, fgCamera)`.
 * Stage and export both call this, so they use the same passes and the same plan.
 */
export function renderForegroundPass(
  renderer: THREE.WebGLRenderer,
  fgScene: THREE.Scene,
  fgCamera: THREE.PerspectiveCamera,
  strength: number,
): void {
  renderer.render(fgScene, fgCamera);
  const plan = ssaoPlan(strength);
  if (!plan || fgScene.children.length === 0) return;

  const size = renderer.getSize(new THREE.Vector2());
  const state = ensureState(renderer, Math.max(1, Math.round(size.x)), Math.max(1, Math.round(size.y)));
  const u = state.material.uniforms;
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

  // 1. Depth-only pass.
  const prevTarget = renderer.getRenderTarget();
  const prevAutoClear = renderer.autoClear;
  renderer.setRenderTarget(state.target);
  renderer.clear(true, true, true);
  fgScene.overrideMaterial = state.depthMaterial;
  renderer.render(fgScene, fgCamera);
  fgScene.overrideMaterial = null;
  // 2. Occlusion quad over the already rendered frame.
  renderer.setRenderTarget(prevTarget);
  renderer.autoClear = false;
  renderer.render(state.quadScene, state.quadCamera);
  renderer.autoClear = prevAutoClear;
}

export function disposeSsao(renderer: THREE.WebGLRenderer): void {
  const state = stateByRenderer.get(renderer);
  if (!state) return;
  state.target.dispose();
  state.depthMaterial.dispose();
  state.material.dispose();
  (state.quad.geometry as THREE.BufferGeometry).dispose();
  stateByRenderer.delete(renderer);
}
