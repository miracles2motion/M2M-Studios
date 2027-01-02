/**
 * Regression for the compact core guide (public/docs/m2m-core-guide.txt, Phase G §1).
 * Each vocabulary claim in the guide is checked against the real schema, so the guide cannot drift from it.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  aspectRatioSchema, backgroundFamilySchema, beatNodeObjectSchema, beatRoleSchema, cameraMoveSchema,
  cardWidgetKindSchema, fpsSchema, layerEntranceSchema, layerKindSchema, lightingRigSchema,
  primitive3dShapeSchema, renderModeSchema, stageLayerSchema, textRoleSchema,
} from '../types/motionDoc';
import { SCENES } from '../engine3d/buildScene';
import { CAMERA_ROTATION } from '../ops/autoRepair';

const guide = fs.readFileSync(path.resolve(__dirname, '../../public/docs/m2m-core-guide.txt'), 'utf8');
const small = fs.readFileSync(path.resolve(__dirname, '../../public/docs/m2m-small-model-guide.txt'), 'utf8');

/**
 * The words listed after `start`, up to `end` (a regex; default: a dot followed by whitespace, so names like
 * forest.dawn are not cut). Lists in the guide wrap across lines, so this reads the whole guide text.
 */
function listAfter(start: string, end: RegExp = /\.(\s|$)/): string[] {
  const i = guide.indexOf(start);
  expect(i, start).toBeGreaterThan(-1);
  const rest = guide.slice(i + start.length);
  const j = rest.search(end);
  expect(j, `end of ${start}`).toBeGreaterThan(-1);
  return rest.slice(0, j).split(',').map((s) => s.trim().split(/\s+/)[0]).filter(Boolean);
}

const sortEq = (a: readonly unknown[], b: readonly unknown[]) => expect([...a].map(String).sort()).toEqual([...b].map(String).sort());

describe('core guide is compact', () => {
  it('stays under 1,650 tokens (chars/4 estimate)', () => {
    // v0.17 PR5: +~150 tok for the spec-§15 contract line (the <1,500-token
    // promise in llms.txt belongs to the separate small-model guide).
    expect(guide.length / 4).toBeLessThan(1650);
  });

  it('keeps the needles the pack test and fetchers rely on', () => {
    for (const needle of ['MotionDoc', 'CountdownTimer', 'voiceoverLine', 'groupId', 'SELF-CHECK', `Guide version: v${(JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')).version as string).split('.').map((p, i) => (i === 0 ? p : p.padStart(2, '0'))).join('.')}`, 'END OF CORE GUIDE']) {
      expect(guide, needle).toContain(needle);
    }
  });

  it('keeps no claims that were removed as wrong (celebration clause, rigDefinitions, unverified heightScale formula)', () => {
    for (const bad of ['celebration', 'rigDefinitions', 'multiplies the kind', 'native height']) {
      expect(guide, bad).not.toContain(bad);
    }
  });
});

describe('core guide vocabulary matches the schema', () => {
  it('camera moves: the guide lists exactly the schema moves, and every auto-repair rotation move', () => {
    const moves = listAfter('camera.move:');
    sortEq(moves, cameraMoveSchema.options);
    for (const m of CAMERA_ROTATION) expect(moves).toContain(m);
  });

  it('beat roles', () => {
    sortEq(listAfter('role (', /\)/), beatRoleSchema.options);
  });

  it('text roles', () => {
    sortEq(listAfter('textRole (', /\)/), textRoleSchema.options);
  });

  it('aspect ratios and fps', () => {
    sortEq(listAfter('aspectRatio: '), aspectRatioSchema.options);
    const fps = listAfter('fps: ').map(Number);
    sortEq(fps, [24, 30, 60]);
    for (const v of [24, 30, 60]) expect(fpsSchema.safeParse(v).success).toBe(true);
  });

  it('background families and lighting rigs', () => {
    sortEq(listAfter('background.family: '), backgroundFamilySchema.options);
    sortEq(listAfter('background.lightingRig: '), lightingRigSchema.options);
  });

  it('render mode the example uses is valid', () => {
    expect(renderModeSchema.safeParse('2.5dSpatial').success).toBe(true);
  });

  it('layer kinds the guide names are real kinds', () => {
    // The guide names the common kinds; every name it gives must be a real kind (it does not list all of them).
    for (const k of listAfter('Kinds: ')) expect(layerKindSchema.options, k).toContain(k);
  });

  it('primitive shapes', () => {
    sortEq(listAfter('primitiveShape (', /\)/), primitive3dShapeSchema.options);
  });

  it('entrance example and widget kinds named in the guide exist', () => {
    expect(layerEntranceSchema.options).toContain('wordStagger');
    for (const w of ['CountdownTimer', 'OdometerStat']) expect(cardWidgetKindSchema.options).toContain(w);
  });

  it('the scene list the guide prints equals the engine scene list', () => {
    sortEq(listAfter('Scene3D with scene: ', /\. /), SCENES);
  });

  it('the 3D assembly names the guide mentions exist in the schema', () => {
    const assemblies = stageLayerSchema.shape.assembly3d.unwrap().options as string[];
    for (const a of ['Scene3D', 'Primitive3D', 'VoxelSwarm3D', 'Extrude3D', 'Lathe3D', 'Tube3D', 'CSG3D', 'CustomGlb']) {
      expect(assemblies, a).toContain(a);
      expect(guide, a).toContain(a);
    }
  });

  it('the layer and beat fields the guide names exist', () => {
    const layerFields = ['groupId', 'layoutParentId', 'autoLayout', 'customColor', 'countUp', 'widgetTitle', 'metricLabel',
      'params', 'inSec', 'outSec', 'textRole', 'fontSizeMu', 'fontWeight', 'align',
      'colorTone', 'heightScale', 'widthPct', 'z', 'x', 'y'];
    for (const f of layerFields) expect(stageLayerSchema.shape, f).toHaveProperty(f);
    // rig_anchor fields are defined in the rig schema, not on the layer.
    const src = fs.readFileSync(path.resolve(__dirname, '../types/motionDoc.ts'), 'utf8');
    for (const f of ['rigId', 'poseId', 'clipId', 'jointAngles']) expect(src, f).toContain(`${f}:`);
    const beatFields = ['role', 'durationSec', 'layers', 'voiceoverLine', 'camera', 'transitionOut'];
    for (const f of beatFields) expect(beatNodeObjectSchema.shape, f).toHaveProperty(f);
  });

  it('numeric ranges the guide states match the schema', () => {
    const ok = (schema: { safeParse: (v: unknown) => { success: boolean } }, v: number) => schema.safeParse(v).success;
    expect(ok(stageLayerSchema.shape.widthPct, 0.5)).toBe(true);
    expect(ok(stageLayerSchema.shape.widthPct, 96)).toBe(true);
    expect(ok(stageLayerSchema.shape.widthPct, 500)).toBe(true);
    expect(ok(stageLayerSchema.shape.widthPct, 500.5)).toBe(false);
    expect(ok(stageLayerSchema.shape.heightScale, 0.1)).toBe(true);
    expect(ok(stageLayerSchema.shape.heightScale, 3)).toBe(true);
    expect(ok(stageLayerSchema.shape.heightScale, 3.1)).toBe(false);
    expect(ok(beatNodeObjectSchema.shape.durationSec, 1)).toBe(true);
    expect(ok(beatNodeObjectSchema.shape.durationSec, 30)).toBe(true);
    expect(ok(beatNodeObjectSchema.shape.durationSec, 0.5)).toBe(false);
    expect(ok(beatNodeObjectSchema.shape.durationSec, 31)).toBe(false);
  });

  it('camera moveAmount and voice defaults the guide relies on', () => {
    expect(guide).toContain('camera.moveAmount 0 to 1');
    expect(guide).toContain('voiceoverEnabled false');
    expect(guide).toContain('voiceAutoSyncEnabled false');
  });

  it('the decal cap the guide states (six) is enforced by the schema', () => {
    expect(stageLayerSchema.shape).toHaveProperty('faceDecals');
    const src = fs.readFileSync(path.resolve(__dirname, '../types/motionDoc.ts'), 'utf8');
    expect(src).toContain('At most six face decals are supported.');
    expect(guide).toContain('Up to six decals.');
  });
});

describe('small-model guide vocabulary matches the schema', () => {
  it('its camera moves are all schema moves, and it names the rotation moves the repair uses', () => {
    const line = small.split('\n').find((l) => l.includes('Moves: '));
    expect(line).toBeTruthy();
    const moves = line!.slice(line!.indexOf('Moves: ') + 7).split('.')[0].split(',').map((m) => m.trim().split(/\s+/)[0]);
    for (const m of moves) expect(cameraMoveSchema.options, m).toContain(m);
    for (const m of CAMERA_ROTATION) expect(moves, m).toContain(m);
  });

  it('its beat roles, text roles and aspect ratios are schema values', () => {
    for (const r of ['hook', 'premise', 'mechanism', 'rule', 'consequence', 'cta']) expect(beatRoleSchema.options, r).toContain(r);
    expect(small).toContain('textRole: hero, title, subtitle, caption, monoLabel.');
    for (const a of ['9:16', '4:5', '1:1', '5:4', '4:3', '16:9']) expect(aspectRatioSchema.options, a).toContain(a);
  });

  it('its scene list is the engine scene list, and each shipped scene is named', () => {
    const line = small.split(/\r?\n/).find((l) => l.startsWith('SHIPPED SCENES')) ?? '';
    const lines = small.split(/\r?\n/);
    const next = lines[lines.indexOf(line) + 1] ?? '';
    expect(next.trim().split(/\s+/).sort()).toEqual([...SCENES].sort());
  });

  it('its safe band is at least as strict as the core guide (x 10-90, y 14-78)', () => {
    expect(small).toContain('x 10 to 90');
    expect(small).toContain('y 14 to 78');
    expect(guide).toContain('x 10-90 and y 14-78');
  });
});
