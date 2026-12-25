/**
 * Layer 2 (v0.14.21) — `docs/examples/ink-short-sh02.json` proof: the
 * DARK_RIFT + char3dRig + face3d + atmosphere hybrid short imports cleanly
 * through the real project import path, carries native stroked captions,
 * and its parametric hero builds/poses deterministically (identical
 * transforms across two handles at the same t — the frame-hash contract).
 * Zero external asset URLs by construction.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { importProjectJson } from '../export/projectJson';
import { createChar3dRig3d } from '../stage/three/char3d';
import { hasInkAtmosphere } from '../stage/three/inkAtmosphere3d';
import { resolveBeatCameraStops } from '../stage/three/cameraStops3d';
import { motionDocSchema } from '../types/motionDoc';

const EXAMPLE_PATH = resolve(__dirname, '../../docs/examples/ink-short-sh02.json');
const readText = () => readFileSync(EXAMPLE_PATH, 'utf8');

describe('ink-short-sh02 example project', () => {
  it('imports through the real project import path and validates', () => {
    const record = importProjectJson(readText());
    const doc = record.doc;

    expect(doc.title).toBe('The Gate Turns Blue — Hybrid 3D Short');
    expect(doc.format.aspectRatio).toBe('9:16');
    expect(doc.format.fps).toBe(24);
    expect(doc.inkShortProfile?.palette).toBe('DARK_RIFT');
    expect(doc.inkShortProfile?.rimStrength).toBe(0.85);
    expect(doc.inkShortProfile?.preserveFlatColor).toBe(false);
    expect(hasInkAtmosphere(doc.inkShortProfile)).toBe(true);
    // Schema-strict re-parse of the raw JSON (extra atmosphere authoring
    // fields are stripped, never fatal).
    expect(motionDocSchema.safeParse(JSON.parse(readText())).success).toBe(true);

    expect(doc.beats).toHaveLength(2);
    expect(doc.beats.map((b) => b.camera?.movePreset)).toEqual(['LOW_HERO_SYMMETRIC', 'FACE_PUSH_TO_EXTREME']);

    const hero1 = doc.beats[0].layers.find((l) => l.id === 'b1-hero3d');
    expect(hero1?.kind).toBe('rig_anchor');
    expect(hero1?.char3dRig?.seed).toBe(77);
    expect(hero1?.char3dRig?.hair.style).toBe('spikyAnime');
    expect(hero1?.char3dRig?.outfit.style).toBe('trenchCoat');
    expect(hero1?.char3dRig?.outfit.coatTails).toBe(true);
    expect(hero1?.faceRig?.style).toBe('animeSharp');
    expect(hero1?.faceRig?.defaultExpression).toBe('focused');
    expect(hero1?.char3dRig?.locomotion?.endPos).toEqual([-1.4, 0, 0]);

    const hero2 = doc.beats[1].layers.find((l) => l.id === 'b2-hero3d');
    expect(hero2?.faceRig?.defaultExpression).toBe('glow');
    expect(hero2?.char3dRig?.locomotion?.speedMps).toBe(0);

    // Native captions: ordinary text layers, stroked, zero external URLs.
    const captions = doc.beats.flatMap((b) => b.layers).filter((l) => l.kind === 'text');
    expect(captions).toHaveLength(2);
    for (const cap of captions) {
      expect(cap.textRole).toBe('caption');
      expect(cap.textStrokeHex).toBeTruthy();
      expect((cap.textStrokePx ?? 0) > 0).toBe(true);
    }
    expect(readText()).not.toMatch(/https?:\/\//);
  });

  it('compiles actor-relative camera stops for both beats', () => {
    const doc = importProjectJson(readText()).doc;
    const aspect = 9 / 16;
    const stops1 = resolveBeatCameraStops(doc.beats[0], aspect)!;
    expect(stops1.length).toBeGreaterThanOrEqual(2);
    const stops2 = resolveBeatCameraStops(doc.beats[1], aspect)!;
    expect(stops2.length).toBeGreaterThanOrEqual(2);
    // Beat 1 hero starts walked-back at x=-4.8: the travelling anchor must
    // shift early stops toward the hero, not the origin.
    expect(stops1[0].position.x).toBeLessThan(-2);
  });

  it('builds the example hero twice with identical poses (frame-hash contract)', () => {
    const doc = importProjectJson(readText()).doc;
    const heroLayer = doc.beats[0].layers.find((l) => l.id === 'b1-hero3d');
    expect(heroLayer?.char3dRig).toBeTruthy();
    const snap = (t: number) => {
      const h = createChar3dRig3d(heroLayer!.char3dRig!, {
        faceRig: heroLayer!.faceRig,
        inkShortProfile: doc.inkShortProfile,
      });
      h.update(t, { mouthShape: 'open', blink: false });
      h.group.updateMatrixWorld(true);
      const pelvis = new THREE.Vector3();
      h.bones.pelvis?.getWorldPosition(pelvis);
      const hip = h.bones.leftHip as THREE.Group;
      const out = [pelvis.x, pelvis.y, pelvis.z, hip.rotation.z];
      h.dispose();
      return out;
    };
    expect(snap(1.37)).toEqual(snap(1.37));
    // Mid-walk the pelvis has travelled from the -4.8 start toward -1.4.
    const mid = snap(2.0);
    expect(mid[0]).toBeGreaterThan(-4.8);
    expect(mid[0]).toBeLessThan(-1.4);
  });
});
