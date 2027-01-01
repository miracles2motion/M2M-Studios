import * as THREE from 'three';
import type { Cutaway3d } from '../../types/motionDoc';

/**
 * v0.17.02 Pillar 5A — deterministic animated cutaway (schema landed PR1).
 * A clipping plane sweeps along `normal` from `offsetStartM` to `offsetEndM`
 * across [startPct, endPct] of the beat, or a fragment-space box travels
 * `boxPath`. Source geometry is never mutated; Stage and Export evaluate the
 * identical pure functions of (cutaway, beatProgress), so scrub is exact.
 *
 * Plane semantics: the kept half-space is `normal·p >= offset` (THREE.Plane
 * signed-distance >= 0). `capColorHex`, when authored, tints back-face
 * fragments so a clipped solid reads capped instead of hollow (the honest
 * flat-cap illusion; a stencil-true cap deferred).
 */

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** True when the cutaway is present and enabled. */
export function cutawayEnabled(cut: Cutaway3d | undefined | null): boolean {
  return Boolean(cut && cut.enabled !== false);
}

/** Whether this cutaway targets a Group3D part (`targetPartIds` absent = whole layer). */
export function cutawayTargetsPart(cut: Cutaway3d | undefined | null, partId: string): boolean {
  if (!cutawayEnabled(cut)) return false;
  const ids = cut!.targetPartIds;
  if (!ids || ids.length === 0) return true;
  return ids.includes(partId);
}

/** Swept plane offset (metres along the normalised normal) at beat progress. */
export function evaluateCutawayOffset(cut: Cutaway3d, progress01: number): number {
  const start = cut.startPct ?? 0;
  const end = cut.endPct ?? 1;
  const span = Math.max(1e-6, end - start);
  const u = clamp01((clamp01(progress01) - start) / span);
  const a = cut.offsetStartM ?? 2;
  const b = cut.offsetEndM ?? 0;
  return a + (b - a) * u;
}

/** Evaluate the clipping plane into `out` (allocated when omitted). */
export function evaluateCutawayPlane(
  cut: Cutaway3d,
  progress01: number,
  out: THREE.Plane = new THREE.Plane(),
): THREE.Plane {
  const raw = cut.normal ?? [0, 0, 1];
  const n = new THREE.Vector3(raw[0] ?? 0, raw[1] ?? 0, raw[2] ?? 1);
  if (n.lengthSq() < 1e-8) n.set(0, 0, 1);
  n.normalize();
  out.normal.copy(n);
  out.constant = -evaluateCutawayOffset(cut, progress01);
  return out;
}

/**
 * Box-carve centre at beat progress: piecewise-linear travel along
 * `boxPath` (single point or absent path = static at that point / origin).
 * Segment parameterisation is by waypoint index fraction — pure in progress.
 */
export function evaluateCutawayBoxCenter(
  cut: Cutaway3d,
  progress01: number,
  out: THREE.Vector3 = new THREE.Vector3(),
): THREE.Vector3 {
  const path = cut.boxPath;
  if (!path || path.length === 0) return out.set(0, 0, 0);
  if (path.length === 1) return out.set(path[0][0] ?? 0, path[0][1] ?? 0, path[0][2] ?? 0);
  const scaled = clamp01(progress01) * (path.length - 1);
  const i = Math.min(path.length - 2, Math.floor(scaled));
  const u = scaled - i;
  const a = path[i];
  const b = path[i + 1];
  return out.set(
    (a[0] ?? 0) + ((b[0] ?? 0) - (a[0] ?? 0)) * u,
    (a[1] ?? 0) + ((b[1] ?? 0) - (a[1] ?? 0)) * u,
    (a[2] ?? 0) + ((b[2] ?? 0) - (a[2] ?? 0)) * u,
  );
}

export interface CutawayBinding {
  /** Live plane for plane mode (already registered on the material). */
  plane: THREE.Plane | null;
  /** Advance the cutaway to beat progress 0..1. Pure function of progress. */
  setProgress(progress01: number): void;
  /** Detach planes/patch and restore prior clipping state. */
  dispose(): void;
}

/**
 * Bind a cutaway to one material. Plane mode registers a THREE.Plane in
 * `material.clippingPlanes` (composing with any pre-existing planes; the
 * host renderer must have `localClippingEnabled`). Box-carve mode installs
 * a fragment discard patch (chained after any existing onBeforeCompile,
 * distinct program cache key) — the box lives in world space, so materials
 * shared across differently-placed instances (BatchedMesh) must stay
 * private; the funnel guarantees that.
 */
export function attachCutawayToMaterial(material: THREE.Material, cut: Cutaway3d): CutawayBinding {
  const mode = cut.mode ?? 'plane';
  if (mode === 'plane') {
    const plane = evaluateCutawayPlane(cut, 0);
    const prior = material.clippingPlanes;
    material.clippingPlanes = prior ? [...prior, plane] : [plane];
    // Clipped volumes must not keep casting their removed half's shadow.
    const priorClipShadows = material.clipShadows;
    material.clipShadows = true;
    // Cap tint: back faces inside the cut read as the authored cap colour
    // instead of hollow interior (flat-cap illusion, both modes share it).
    const capColor = cut.capColorHex ? new THREE.Color(cut.capColorHex) : null;
    const prevChain = material.onBeforeCompile;
    const prevKey = (material as THREE.Material & { customProgramCacheKey?: () => string }).customProgramCacheKey;
    if (capColor) {
      const capUniforms: Record<string, THREE.IUniform> = { uCutCapColor: { value: capColor } };
      material.onBeforeCompile = (shader, renderer) => {
        prevChain?.call(material, shader, renderer);
        Object.assign(shader.uniforms, capUniforms);
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            '#include <common>\nuniform vec3 uCutCapColor;',
          )
          .replace(
            '#include <opaque_fragment>',
            'if (!gl_FrontFacing) { outgoingLight = uCutCapColor; }\n#include <opaque_fragment>',
          );
      };
      material.customProgramCacheKey = () =>
        `${prevKey && prevKey !== (material as THREE.Material).customProgramCacheKey ? prevKey.call(material) : ''}|cutcap`;
    }
    return {
      plane,
      setProgress(progress01: number): void {
        evaluateCutawayPlane(cut, progress01, plane);
      },
      dispose(): void {
        if (prior) material.clippingPlanes = prior;
        else material.clippingPlanes = null;
        material.clipShadows = priorClipShadows;
        if (capColor) material.onBeforeCompile = prevChain;
      },
    };
  }

  // boxCarve: world-space fragment discard + optional back-face cap tint.
  const center = evaluateCutawayBoxCenter(cut, 0);
  const size = cut.boxSizeM ?? [1, 1, 1];
  const half = new THREE.Vector3(
    Math.abs(size[0] ?? 1) / 2,
    Math.abs(size[1] ?? 1) / 2,
    Math.abs(size[2] ?? 1) / 2,
  );
  const capColor = cut.capColorHex ? new THREE.Color(cut.capColorHex) : new THREE.Color('#000000');
  const capEnabled = cut.capColorHex ? 1 : 0;
  const uniforms: Record<string, THREE.IUniform> = {
    uCutBoxCenter: { value: center },
    uCutBoxHalf: { value: half },
    uCutCapColor: { value: capColor },
    uCutCapEnabled: { value: capEnabled },
  };
  const prevChain = material.onBeforeCompile;
  const prevKey = (material as THREE.Material & { customProgramCacheKey?: () => string }).customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    prevChain?.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCutWorldPos;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvCutWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vCutWorldPos;\nuniform vec3 uCutBoxCenter;\nuniform vec3 uCutBoxHalf;\nuniform vec3 uCutCapColor;\nuniform float uCutCapEnabled;',
      )
      .replace(
        '#include <clipping_planes_fragment>',
        [
          'vec3 cutRel = abs(vCutWorldPos - uCutBoxCenter);',
          'if (all(lessThan(cutRel, uCutBoxHalf))) discard;',
          '#include <clipping_planes_fragment>',
        ].join('\n'),
      );
    if (capEnabled) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        'if (!gl_FrontFacing) { outgoingLight = uCutCapColor; }\n#include <opaque_fragment>',
      );
    }
  };
  material.customProgramCacheKey = () =>
    `${prevKey && prevKey !== (material as THREE.Material).customProgramCacheKey ? prevKey.call(material) : ''}|cutbox`;
  return {
    plane: null,
    setProgress(progress01: number): void {
      evaluateCutawayBoxCenter(cut, progress01, center);
    },
    dispose(): void {
      material.onBeforeCompile = prevChain;
    },
  };
}

/** Enable per-material clipping planes on a renderer (both hosts call once). */
export function ensureLocalClipping(renderer: THREE.WebGLRenderer): void {
  renderer.localClippingEnabled = true;
}
