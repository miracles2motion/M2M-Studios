import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeEffectivePlaybackDurationSec } from '../audio/eventsBus';
import { importProjectJson } from '../export/projectJson';

const filmWith = (layers: Array<Record<string, unknown>>) =>
  JSON.stringify({
    title: 'Healing Test',
    beats: [{ id: 'beat-1', role: 'hook', durationSec: 4, layers }],
  });

describe('import healing for AI-authored files', () => {
  it('clamps a 112% bleed background while preserving small authored dots', () => {
    const doc = importProjectJson(
      filmWith([
        { id: 'b1-curve', kind: 'vector', vectorPrimitive: 'path', vectorPathData: 'M 0 50 L 100 50', layerRole: 'background', widthPct: 112, x: 50, y: 50 },
        { id: 'b1-dot', kind: 'vector', vectorPrimitive: 'circle', widthPct: 6, x: 20, y: 20 },
        { id: 'b1-hero', kind: 'text', text: 'Hello.', textRole: 'hero', widthPct: 80 },
      ])
    ).doc;
    const [curve, dot] = doc.beats[0].layers;
    expect(curve.widthPct).toBe(96);
    expect(dot.widthPct).toBe(6);
    expect(doc.beats[0].layers).toHaveLength(3);
  });

  it('clamps beat durations into 1..30', () => {
    const text = JSON.stringify({ title: 'T', beats: [{ id: 'b1', durationSec: 45, layers: [] }] });
    expect(importProjectJson(text).doc.beats[0].durationSec).toBe(30);
  });

  it('rejects every retired built-in foreground assembly, 3D widget, and text-3D hero on import', () => {
    for (const preset of [
      'ExtrudedText3D', 'CoinStack3D', 'SdfMetaballSculpture', 'Vault3DSafe',
      'SdfHardwarePod', 'FloatingIslandPedestal', 'FocusCoreDome',
    ]) {
      const prop = filmWith([{ id: 'retired-prop', kind: 'model3d', assembly3d: preset }]);
      expect(() => importProjectJson(prop), preset).toThrow(/unsupported retired presets/);
    }

    for (const widgetKind of ['ClayDominoChain', 'ExpressiveClayOrb', 'Text3DMonument']) {
      expect(() => importProjectJson(filmWith([{ id: 'old-widget', kind: 'widget', widgetKind }])), widgetKind).toThrow(/unsupported retired presets/);
    }

    const hero = JSON.stringify({
      title: 'Legacy 3D hero',
      typography: { enableText3DHero: true },
      beats: [{ id: 'beat-1', role: 'hook', durationSec: 4, layers: [] }],
    });
    expect(() => importProjectJson(hero)).toThrow(/typography.enableText3DHero/);
  });

  it('keeps the separate threeWorld background importable without foreground props', () => {
    const backgroundOnly = JSON.stringify({
      title: '3D Background World',
      background: { family: 'threeWorld', preset: 'kineticMonoliths3D' },
      beats: [{ id: 'beat-1', role: 'hook', durationSec: 4, layers: [] }],
    });
    const imported = importProjectJson(backgroundOnly).doc;
    expect(imported.background.family).toBe('threeWorld');
    expect(imported.background.preset).toBe('kineticMonoliths3D');
  });

  it('imports the fixed Wisp sample as a 32-second 16:9 MotionDoc without auto-extending its authored timing', () => {
    const rawText = readFileSync(resolve(process.cwd(), 'src/__tests__/fixtures/wisp-pocket-agent-replica-fixed.json'), 'utf8');
    const doc = importProjectJson(rawText).doc;
    expect(doc.title).toBe('Wisp — Your Pocket Agent');
    expect(doc.format.aspectRatio).toBe('16:9');
    expect(doc.beats).toHaveLength(12);
    expect(doc.beats.reduce((sum, beat) => sum + beat.durationSec, 0)).toBeCloseTo(32, 5);
    expect(doc.audio.voiceAutoSyncEnabled).toBe(false);
    expect(computeEffectivePlaybackDurationSec(doc)).toBeCloseTo(32, 5);
    expect(doc.beats.some((beat) => beat.layers.some((layer) => layer.kind === 'rig_anchor'))).toBe(true);
    expect(doc.beats.every((beat) => beat.layers.every((layer) => layer.widthPct >= 0.5 && layer.heightScale >= 0.1))).toBe(true);
  });

  it('imports the revised Long Tail film as raw MotionDoc while preserving campaign layers and its 3D world background', () => {
    const rawText = readFileSync(resolve(process.cwd(), 'long-tail-solana-hackathon-retired.json'), 'utf8');
    const raw = JSON.parse(rawText);
    expect(raw.doc).toBeUndefined();
    const doc = importProjectJson(rawText).doc;
    expect(doc.beats).toHaveLength(11);
    expect(doc.background.family).toBe('threeWorld');
    expect(doc.background.preset).toBe('kineticMonoliths3D');
    expect(doc.beats.every((beat) => beat.layers.every((layer) => layer.kind !== 'model3d'))).toBe(true);
    expect(doc.beats.reduce((count, beat) => count + beat.layers.filter((layer) => layer.kind === 'text').length, 0)).toBe(39);
    expect(doc.beats.reduce((count, beat) => count + beat.layers.filter((layer) => layer.kind === 'vector').length, 0)).toBe(25);
    expect(doc.beats.reduce((count, beat) => count + beat.layers.filter((layer) => layer.kind === 'metric').length, 0)).toBe(7);
    expect(doc.beats.reduce((count, beat) => count + beat.layers.filter((layer) => layer.kind === 'shape').length, 0)).toBe(3);
  });

  it('imports validated procedural primitives and voxel swarms without treating them as retired catalog assets', () => {
    const doc = importProjectJson(filmWith([
      { id: 'hero-cube', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'roundedCube', primitiveColor: '#6C4CF1', faceDecals: { front: { kind: 'text', text: 'WISP', color: '#FFFFFF', scale: 0.55 } } },
      { id: 'swarm', kind: 'model3d', assembly3d: 'VoxelSwarm3D', swarmFormation: 'coalesceToTarget', particleCount: 180, particleShape3d: 'cube', particlePalette: ['#84CC16', '#8B5CF6'], swarmTargetShape: 'coin', formationProgress: 0.4 },
    ])).doc;
    expect(doc.beats[0].layers[0].assembly3d).toBe('Primitive3D');
    expect(doc.beats[0].layers[0].faceDecals?.front?.text).toBe('WISP');
    expect(doc.beats[0].layers[1].assembly3d).toBe('VoxelSwarm3D');
    expect(doc.beats[0].layers[1].particleCount).toBe(180);
    expect(doc.beats[0].layers[1].formationProgress).toBe(0.4);
  });

  it('rejects invalid, empty and over-capacity face decals at the schema boundary', () => {
    const base = { id: 'cube', kind: 'model3d', assembly3d: 'Primitive3D' };
    expect(() => importProjectJson(filmWith([{ ...base, faceDecals: { front: { kind: 'text', text: '   ' } } }]))).toThrow(/non-empty text/);
    expect(() => importProjectJson(filmWith([{ ...base, faceDecals: { front: { kind: 'icon', iconSlug: 'brand:invented' } } }]))).toThrow(/faceDecals\.front\.iconSlug.*Invalid enum value/);
    expect(() => importProjectJson(filmWith([{ ...base, faceDecals: { front: { kind: 'path', pathData: 'not a path' } } }]))).toThrow(/Invalid SVG path|Invalid SVG decal path/);
    const sixFaces = Object.fromEntries(['front', 'back', 'left', 'right', 'top', 'bottom', 'extra'].map((face) => [face, { kind: 'text', text: face }]));
    expect(() => importProjectJson(filmWith([{ ...base, faceDecals: sixFaces }]))).toThrow(/faceDecals\.extra.*Invalid enum value/);
  });

  it('still accepts the CustomGlb layer marker used for human uploads', () => {
    const doc = importProjectJson(filmWith([
      { id: 'owner-glb', kind: 'model3d', assembly3d: 'CustomGlb', glbDataUrl: 'data:model/gltf-binary;base64,AAAA' },
    ])).doc;
    expect(doc.beats[0].layers[0].assembly3d).toBe('CustomGlb');
  });

  it('still rejects invalid enums with a friendly, path-named error', () => {
    const text = filmWith([{ id: 'x', kind: 'text', entrance: 'teleportIn' }]);
    expect(() => importProjectJson(text)).toThrow(/does not match the M2M project format/);
    expect(() => importProjectJson(text)).toThrow(/entrance/);
  });

  it('rejects non-JSON with a plain-language message', () => {
    expect(() => importProjectJson('here is your film! {')).toThrow(/not valid JSON/);
  });
});
