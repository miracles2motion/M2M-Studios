import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importProjectJson } from '../export/projectJson';

const filmWith = (layers: Array<Record<string, unknown>>) =>
  JSON.stringify({
    title: 'Healing Test',
    beats: [{ id: 'beat-1', role: 'hook', durationSec: 4, layers }],
  });

describe('import healing for AI-authored files', () => {
  it('clamps a 112% bleed background and 6% dots instead of rejecting the film', () => {
    const doc = importProjectJson(
      filmWith([
        { id: 'b1-curve', kind: 'vector', vectorPrimitive: 'path', vectorPathData: 'M 0 50 L 100 50', layerRole: 'background', widthPct: 112, x: 50, y: 50 },
        { id: 'b1-dot', kind: 'vector', vectorPrimitive: 'circle', widthPct: 6, x: 20, y: 20 },
        { id: 'b1-hero', kind: 'text', text: 'Hello.', textRole: 'hero', widthPct: 80 },
      ])
    ).doc;
    const [curve, dot] = doc.beats[0].layers;
    expect(curve.widthPct).toBe(96);
    expect(dot.widthPct).toBe(8);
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
      expect(() => importProjectJson(prop), preset).toThrow(/retired built-in 3D props/);
    }

    for (const widgetKind of ['ClayDominoChain', 'ExpressiveClayOrb', 'Text3DMonument']) {
      expect(() => importProjectJson(filmWith([{ id: 'old-widget', kind: 'widget', widgetKind }])), widgetKind).toThrow(/retired built-in 3D props/);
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
