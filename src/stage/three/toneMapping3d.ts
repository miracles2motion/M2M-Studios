/**
 * Wave 3A §1.1 — the studio colour engine (gate W3-G1).
 *
 * `toneMapping` / `exposure` live on `background` and are resolved here so the
 * Stage preview and the MP4 export renderer share ONE mapping:
 *
 *   agx     — default. Blender AgX: soft, filmic highlight roll-off. ACES was
 *             crushing saturation into neon cyan/magenta on gold + sky.
 *   aces    — legacy. Only when a doc explicitly authored it.
 *   neutral — Khronos PBR Neutral, colour-pipeline-safe.
 *   none    — raw linear (off).
 *
 * `exposure` maps straight onto `renderer.toneMappingExposure` (0.2..3.0).
 * The per-layer `exposure3d` override keeps precedence in the renderers.
 */
import * as THREE from 'three';
import type { MotionDoc } from '../../types/motionDoc';

export type ToneMappingChoice = NonNullable<MotionDoc['background']['toneMapping']>;

export const DEFAULT_TONE_MAPPING: ToneMappingChoice = 'agx';
export const DEFAULT_TONE_MAPPING_EXPOSURE = 1;

export interface ResolvedToneMapping {
  choice: ToneMappingChoice;
  /** THREE constant to assign to `renderer.toneMapping`. */
  toneMapping: THREE.ToneMapping;
  /** Assign to `renderer.toneMappingExposure`. */
  exposure: number;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function toneMappingConstant(choice: ToneMappingChoice): THREE.ToneMapping {
  switch (choice) {
    case 'aces':
      return THREE.ACESFilmicToneMapping;
    case 'neutral':
      return THREE.NeutralToneMapping;
    case 'none':
      return THREE.NoToneMapping;
    case 'agx':
    default:
      return THREE.AgXToneMapping;
  }
}

/** Pure resolver — never touches a renderer, so both renderers can call it. */
export function resolveToneMapping(
  background: Pick<MotionDoc['background'], 'toneMapping' | 'exposure'> | undefined | null
): ResolvedToneMapping {
  const choice = background?.toneMapping ?? DEFAULT_TONE_MAPPING;
  const raw = background?.exposure ?? DEFAULT_TONE_MAPPING_EXPOSURE;
  const exposure = Number.isFinite(raw) ? clamp(raw, 0.2, 3) : DEFAULT_TONE_MAPPING_EXPOSURE;
  return { choice, toneMapping: toneMappingConstant(choice), exposure };
}

/**
 * Applies the resolved pair to a renderer. `layerExposure3d` (per-layer
 * `exposure3d`) wins when present — that override is preserved from v0.13.5.
 */
export function applyToneMapping(
  renderer: THREE.WebGLRenderer,
  background: Pick<MotionDoc['background'], 'toneMapping' | 'exposure'> | undefined | null,
  layerExposure3d?: number
): ResolvedToneMapping {
  const resolved = resolveToneMapping(background);
  renderer.toneMapping = resolved.toneMapping;
  renderer.toneMappingExposure =
    typeof layerExposure3d === 'number' && Number.isFinite(layerExposure3d)
      ? clamp(layerExposure3d, 0.4, 2.2)
      : resolved.exposure;
  return resolved;
}
