/**
 * v0.14.15 — shader-compilation safety net (source level).
 *
 * A procedural-PBR fragment shader that references an undeclared uniform does
 * not throw: three logs `THREE.WebGLProgram: Shader Error … VALIDATE_STATUS
 * false`, the program never links, and the mesh draws NOTHING. That is how
 * Caliber 02 lost `case_barrel`, both straps, the lugs, both bridges and the
 * mainplate while `MeshPhysicalMaterial` siblings in the same group rendered
 * normally — and it is invisible to jsdom, because no GL context ever runs
 * here. This gate checks the assembled GLSL itself instead.
 *
 * Regression: `uPbrSeed` was passed to `pbrBrushStreak` for a whole release
 * without ever being declared in `PBR_UNIFORMS_GLSL`.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  attachProceduralPbr,
  pbrUndeclaredUniforms,
  BRUSH_IDS,
  PATTERN_IDS,
  PROCEDURAL_PBR_PRESETS,
  type ProceduralPreset,
} from '../stage/three/proceduralPbr3d';
import type { PbrOverrides } from '../types/motionDoc';

/** Every `uPbr*` / `vPbr*` identifier the assembled source READS must be declared there. */
function undeclaredTokens(src: string): string[] {
  const declared = new Set<string>();
  // `uniform float uPbrSeed;`, `varying vec3 vPbrObjPos;` and the plain
  // globals appended at injection (`float vPbrRoughDelta; …`) all count.
  for (const m of src.matchAll(/(?:uniform\s+|varying\s+)?\w+\s+(uPbr\w+|vPbr\w+)\s*;/g)) declared.add(m[1]);
  const used = new Set<string>();
  for (const m of src.matchAll(/\b(?:uPbr|vPbr)[A-Za-z0-9_]*\b/g)) used.add(m[0]);
  return [...used].filter((t) => !declared.has(t)).sort();
}

interface FakeShader {
  uniforms: Record<string, THREE.IUniform>;
  vertexShader: string;
  fragmentShader: string;
}

function makeFakeShader(): FakeShader {
  return {
    uniforms: {},
    // Stands in for the MeshPhysicalMaterial chunks the injection targets.
    vertexShader: '#include <common>\n#include <begin_vertex>\n#include <project_vertex>\n',
    fragmentShader: [
      '#include <common>',
      '#include <color_fragment>',
      '#include <roughnessmap_fragment>',
      '#include <metalnessmap_fragment>',
      '#include <normal_fragment_maps>',
      '#include <emissivemap_fragment>',
    ].join('\n'),
  };
}

function buildShader(pbr: PbrOverrides, preset?: ProceduralPreset): FakeShader {
  const material = new THREE.MeshPhysicalMaterial({ metalness: 1, roughness: 0.35 });
  attachProceduralPbr(material, pbr, preset);
  const injected = material.onBeforeCompile as unknown as ((s: FakeShader, r: null) => void) | undefined;
  if (typeof injected !== 'function') throw new Error('material must carry the injected onBeforeCompile');
  const shader = makeFakeShader();
  injected(shader, null);
  return shader;
}

const ALL_PATTERNS = Object.keys(PATTERN_IDS) as NonNullable<PbrOverrides['pattern']>[];
const ALL_BRUSHES = Object.keys(BRUSH_IDS) as NonNullable<PbrOverrides['brush']>[];
const PRESET_NAMES = Object.keys(PROCEDURAL_PBR_PRESETS);

describe('v0.14.15 procedural-PBR GLSL compiles (source-level shader gate)', () => {
  it('declares every uPbr*/vPbr* identifier the injected chunks read', () => {
    expect(pbrUndeclaredUniforms()).toEqual([]);
  });

  it.each(PRESET_NAMES)('preset "%s" injects a fully-declared fragment shader', (name) => {
    const shader = buildShader({}, PROCEDURAL_PBR_PRESETS[name]);
    expect(undeclaredTokens(shader.fragmentShader)).toEqual([]);
    expect(undeclaredTokens(shader.vertexShader)).toEqual([]);
  });

  it.each(ALL_BRUSHES.flatMap((brush) => ALL_PATTERNS.map((pattern) => [brush, pattern] as const)))(
    'brush=%s pattern=%s injects a fully-declared fragment shader',
    (brush, pattern) => {
      const shader = buildShader({ brush, pattern });
      expect(undeclaredTokens(shader.fragmentShader)).toEqual([]);
      expect(shader.fragmentShader, 'injected body present').toContain('float vPbrRoughDelta;');
    },
  );

  it('supplies a finite uPbrSeed for every brush/pattern combination', () => {
    for (const brush of ALL_BRUSHES) {
      for (const pattern of ALL_PATTERNS) {
        const shader = buildShader({ brush, pattern }, PROCEDURAL_PBR_PRESETS.brushed_steel);
        const seed = shader.uniforms.uPbrSeed?.value as unknown;
        expect(typeof seed, `brush=${brush} pattern=${pattern} uPbrSeed`).toBe('number');
        expect(Number.isFinite(seed as number)).toBe(true);
        expect(seed as number).toBeGreaterThanOrEqual(0);
        expect(seed as number).toBeLessThan(1);
      }
    }
  });

  it('the uPbrSeed used by PBR_APPLY_COLOR is the one the uniform declares', () => {
    const shader = buildShader({ brush: 'straight', pattern: 'stripes' });
    expect(shader.fragmentShader).toContain('pbrBrushStreak(pPbr, uPbrSeed, uPbrBrushAmt)');
    expect(shader.fragmentShader).toContain('uniform float uPbrSeed;');
    expect(undeclaredTokens(shader.fragmentShader)).toEqual([]);
  });
});
