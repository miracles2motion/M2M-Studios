import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assembly3dSchema, type BeatNode, type MotionDoc } from '../types/motionDoc';
import { importProjectJson } from '../export/projectJson';
import {
  hasVolumetric3dBeat,
  isProceduralForegroundAssembly as editorAssemblyGate,
  wantsThreePassCanvas,
} from '../stage/three/renderPlanes3d';
import { isProceduralForegroundAssembly as rendererAssemblyGate } from '../stage/three/proceduralForeground3d';

/**
 * v0.14.6 — the live bug: `renderPlanes3d.isProceduralForegroundAssembly`
 * (the editor/mount gate) lagged the renderer list and omitted
 * ParametricScript3D, so parametric beats never mounted the WebGL stage,
 * every parametric layer fell into the "UPLOAD A GLB MODEL" placeholder and
 * telemetry/dome rendering never fired. These gates pin the fix.
 */

const FIXTURE = resolve(process.cwd(), 'src/__tests__/fixtures/m2m-v01404-wave2-showcase-9x16.json');

function fixtureDoc(): MotionDoc {
  // Exact Projects → Import JSON entrypoint — heals legacy camera stops etc.
  return importProjectJson(readFileSync(FIXTURE, 'utf8')).doc;
}

function beatById(doc: MotionDoc, id: string): BeatNode {
  const beat = doc.beats.find((b) => b.id === id);
  if (!beat) throw new Error(`fixture beat ${id} not found`);
  return beat;
}

/** Same shape the app uses: beat backgroundOverride merged over doc.background. */
function effectiveDoc(doc: MotionDoc, beat: BeatNode): MotionDoc {
  return beat.backgroundOverride?.enabled
    ? { ...doc, background: { ...doc.background, ...beat.backgroundOverride } }
    : doc;
}

describe('v0.14.6 · ParametricScript3D mount gates', () => {
  it('editor and renderer assembly lists derive from assembly3dSchema with zero drift', () => {
    for (const assembly of assembly3dSchema.options) {
      const renderer = rendererAssemblyGate(assembly);
      const editor = editorAssemblyGate(assembly);
      expect(editor, `parity for ${assembly}`).toBe(renderer);
      if (assembly === 'CustomGlb') {
        // Uploaded GLB is the human path — never the procedural renderer.
        expect(editor, assembly).toBe(false);
      } else {
        expect(editor, `${assembly} must mount the procedural stage`).toBe(true);
      }
    }
  });

  it('every showcase beat (all ParametricScript3D) opens the volumetric gate', () => {
    const doc = fixtureDoc();
    for (const id of [
      'beat-1-parametric-gears',
      'beat-2-pbr-vault',
      'beat-3-physical-sky',
      'beat-4-preflight-trap',
    ]) {
      const beat = beatById(doc, id);
      expect(hasVolumetric3dBeat(doc, doc, beat), `${id} volumetric`).toBe(true);
      expect(wantsThreePassCanvas(doc, doc, beat), `${id} three pass`).toBe(true);
    }
  });

  it('physicalSky mounts the Three pass on a pure-2D beat WITHOUT closing the strict volumetric gate', () => {
    const doc = fixtureDoc();
    const beat = beatById(doc, 'beat-3-physical-sky');
    const pure2d: BeatNode = { ...beat, layers: beat.layers.filter((l) => l.kind !== 'model3d') };
    const eff = effectiveDoc(doc, beat);
    expect(eff.background.envPreset).toBe('physicalSky');
    // Strict per-beat gate stays shut (v01212/v01213 pin: envPreset never
    // marks a beat volumetric) — the camera plane must not close.
    expect(hasVolumetric3dBeat(eff, eff, pure2d)).toBe(false);
    // ...but the mount gate opens so the dome/IBL renders.
    expect(wantsThreePassCanvas(eff, eff, pure2d)).toBe(true);
  });

  it('a pure-2D beat with a non-physicalSky env stays fully 2D', () => {
    const doc = fixtureDoc();
    const beat = beatById(doc, 'beat-1-parametric-gears'); // no backgroundOverride
    const pure2d: BeatNode = { ...beat, layers: beat.layers.filter((l) => l.kind !== 'model3d') };
    const eff = effectiveDoc(doc, beat);
    expect(eff.background.envPreset).not.toBe('physicalSky');
    expect(hasVolumetric3dBeat(eff, eff, pure2d)).toBe(false);
    expect(wantsThreePassCanvas(eff, eff, pure2d)).toBe(false);
  });
});
