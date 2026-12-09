import { describe, expect, it } from 'vitest';
import {
  motionDocSchema,
  normalizeMotionDoc,
  stageLayerSchema,
  type MotionDoc,
  type StageLayer,
} from '../types/motionDoc';
import { evaluateMotionLayer } from '../stage/motionEvaluator';
import {
  CURSOR_CLICK_RIPPLE_SEC,
  cursorChoreographyClicks,
  cursorChoreographyPoseAt,
  cursorClickCueForIndex,
  cursorClickProgress,
  cursorPoseAt,
} from '../stage/primitives';
import {
  combineCameraFrames,
  evaluateCursorFollowZoom,
} from '../stage/cameraEvaluator';
import { resolveFrameAsset } from '../stage/frameAssets';
import { compileMotionEvents } from '../audio/eventsBus';
import { applyStudioEdits } from '../ai/studioEdits';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { SHOT_RECIPES } from '../ai/shotRecipes';

const layer = (overrides: Record<string, unknown> = {}): StageLayer =>
  stageLayerSchema.parse({ id: 'l1', kind: 'text', text: 'Hello', ...overrides });

const docWith = (beats: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}): MotionDoc =>
  motionDocSchema.parse({
    title: 'Choreography test',
    format: { aspectRatio: '16:9' },
    beats: beats.map((beat, i) => ({ id: `b${i + 1}`, role: 'mechanism', durationSec: 3.2, layers: [], ...beat })),
    ...extra,
  });

const choreoCursor = (overrides: Record<string, unknown> = {}) =>
  layer({
    id: 'cur',
    kind: 'cursor',
    x: 10,
    y: 80,
    cursorChoreography: {
      waypoints: [
        { tSec: 0.2, xPct: 20, yPct: 70 },
        { tSec: 1.0, xPct: 50, yPct: 50, click: true, label: 'Open the demo' },
        { tSec: 2.0, xPct: 70, yPct: 40, click: true, keys: 'Enter', label: 'Reveal' },
      ],
    },
    ...overrides,
  });

describe('demo choreography schema backward compatibility (Milestone B Slice B2)', () => {
  it('parses legacy docs without the new fields and keeps static mock frames identical', () => {
    const doc = docWith([
      {
        layers: [
          { id: 'old-cur', kind: 'cursor', x: 10, y: 10, cursorTargetLayerId: 'btn', cursorArriveSec: 0.5 },
          { id: 'btn', kind: 'text', text: 'Tap me', x: 70, y: 30 },
          { id: 'frame', kind: 'widget', widgetKind: 'BrowserFrame' },
        ],
      },
    ]);
    const normalized = normalizeMotionDoc(doc);
    const cur = normalized.beats[0].layers.find((l) => l.id === 'old-cur')!;
    expect(cur.cursorChoreography).toBeUndefined();
    expect(cur.cursorTargetLayerId).toBe('btn');
    const frame = normalized.beats[0].layers.find((l) => l.id === 'frame')!;
    expect(frame.widgetData).toBeUndefined();
    expect(resolveFrameAsset(frame.widgetData, normalized.beats[0].layers)).toBeUndefined();
    // Legacy single-glide behavior is unchanged.
    expect(cursorPoseAt(cur, normalized.beats[0].layers, 1).x).toBeCloseTo(70, 6);
  });

  it('applies safe defaults to the new optional fields', () => {
    const cur = choreoCursor();
    expect(cur.cursorChoreography?.style).toBe('arrow');
    expect(cur.cursorChoreography?.autoZoom).toBe(false);
    expect(cur.cursorChoreography?.labelVisible).toBe(true);
    const wp = cur.cursorChoreography!.waypoints[1];
    expect(wp.click).toBe(true);
    const doc = docWith([{ layers: [cur] }]);
    expect(doc.beats[0].camera.cursorFollowZoom).toBeUndefined();
  });

  it('rejects frame asset references to layers outside the beat', () => {
    expect(() =>
      docWith([
        {
          layers: [
            {
              id: 'frame',
              kind: 'widget',
              widgetKind: 'BrowserFrame',
              widgetData: { frameAssetLayerId: 'ghost' },
            },
          ],
        },
      ])
    ).toThrow(/frameAssetLayerId/);
  });
});

describe('cursor choreography evaluator (deterministic)', () => {
  it('holds the first/last waypoint outside the range and glides between them', () => {
    const cur = choreoCursor();
    const before = cursorChoreographyPoseAt(cur, 0)!;
    expect(before.x).toBeCloseTo(20, 9);
    expect(before.y).toBeCloseTo(70, 9);
    const after = cursorChoreographyPoseAt(cur, 9)!;
    expect(after.x).toBeCloseTo(70, 9);
    expect(after.y).toBeCloseTo(40, 9);
    expect(after.arrived).toBe(true);
    const mid = cursorChoreographyPoseAt(cur, 0.6)!;
    expect(mid.x).toBeGreaterThan(20);
    expect(mid.x).toBeLessThan(50);
  });

  it('emits click ripples only inside the ripple window after each click waypoint', () => {
    const cur = choreoCursor();
    expect(cursorClickProgress(cur, 0.5)).toBe(0);
    const atClick = cursorChoreographyPoseAt(cur, 1.0 + CURSOR_CLICK_RIPPLE_SEC * 0.5)!;
    expect(atClick.clickProgress).toBeGreaterThan(0);
    expect(atClick.clickProgress).toBeLessThanOrEqual(1);
    expect(atClick.clickIndex).toBe(1);
    const settled = cursorChoreographyPoseAt(cur, 1.0 + CURSOR_CLICK_RIPPLE_SEC + 0.01)!;
    expect(settled.clickProgress).toBe(0);
    expect(cursorChoreographyClicks(cur)).toEqual([1.0, 2.0]);
  });

  it('is a pure function of time: same input, same pose, every call', () => {
    const cur = choreoCursor();
    for (const t of [0, 0.37, 1.0, 1.19, 2.5]) {
      const a = cursorChoreographyPoseAt(cur, t)!;
      const b = cursorChoreographyPoseAt(cur, t)!;
      expect(a).toEqual(b);
    }
  });

  it('shows waypoint labels with hold windows and keystroke hints', () => {
    const cur = choreoCursor();
    const labelled = cursorChoreographyPoseAt(cur, 1.2)!;
    expect(labelled.label).toBe('Open the demo');
    const keyed = cursorChoreographyPoseAt(cur, 2.1)!;
    expect(keyed.label).toBe('Reveal');
    expect(keyed.keys).toBe('Enter');
    const cleared = cursorChoreographyPoseAt(cur, 0.1)!;
    expect(cleared.label).toBeUndefined();
  });

  it('alternates click foley between tactileTap and mechanicalClick', () => {
    expect(cursorClickCueForIndex(0)).toBe('tactileTap');
    expect(cursorClickCueForIndex(1)).toBe('mechanicalClick');
    expect(cursorClickCueForIndex(2)).toBe('tactileTap');
  });

  it('schedules one ui.click foley event per click waypoint through the existing pipeline', () => {
    const doc = docWith([{ layers: [choreoCursor()] }]);
    const clicks = compileMotionEvents(doc).filter(
      (e) => e.name === 'ui.click' && e.layerId === 'cur'
    );
    expect(clicks.map((e) => e.t)).toEqual([1.0, 2.0]);
    expect(clicks[0].spriteSlice).toMatch(/tap_0/);
    expect(clicks[1].spriteSlice).toMatch(/toggle_on|button/);
  });

  it('stays silent when the cursor soundCue is none', () => {
    const doc = docWith([{ layers: [choreoCursor({ soundCue: 'none' })] }]);
    expect(
      compileMotionEvents(doc).filter((e) => e.name === 'ui.click' && e.layerId === 'cur')
    ).toHaveLength(0);
  });
});

describe('shot recipe presets', () => {
  it('ships the required curated set', () => {
    const ids = SHOT_RECIPES.map((r) => r.id);
    for (const required of ['hookReveal', 'bentoProof', 'uiZoomTour', 'logoResolve']) {
      expect(ids).toContain(required);
    }
    expect(SHOT_RECIPES.length).toBeGreaterThanOrEqual(4);
  });

  it('stamps a valid, lint-clean beat through the studioEdits operation', () => {
    for (const recipe of SHOT_RECIPES) {
      const base = docWith([{ id: 'demo', layers: [{ id: 'keep', kind: 'text', text: 'Keep me' }] }]);
      const next = applyStudioEdits(
        base,
        [{ operation: 'stampShotRecipe', targetIds: ['demo'], options: { recipeId: recipe.id } }],
        undefined,
        []
      );
      const beat = next.beats[0];
      expect(beat.layers.some((l) => l.kind === 'cursor' && l.cursorChoreography)).toBe(true);
      expect(beat.layers.some((l) => l.kind === 'widget')).toBe(true);
      expect(beat.layers.some((l) => l.id === 'keep')).toBe(true);
      const parsed = motionDocSchema.parse(JSON.parse(JSON.stringify(next)));
      const report = lintMotionDoc(parsed);
      const errors = report.checks.filter((c) => c.severity === 'error');
      expect(errors.map((c) => `${c.id}: ${c.message}`).join(' | ')).toBe('');
    }
  });

  it('re-stamping replaces the previous recipe instead of duplicating layers', () => {
    const base = docWith([{ id: 'demo', layers: [] }]);
    const once = applyStudioEdits(
      base,
      [{ operation: 'stampShotRecipe', targetIds: ['demo'], options: { recipeId: 'hookReveal' } }]
    );
    const firstCount = once.beats[0].layers.length;
    const twice = applyStudioEdits(once, [
      { operation: 'stampShotRecipe', targetIds: ['demo'], options: { recipeId: 'bentoProof' } },
    ]);
    expect(twice.beats[0].layers.length).toBe(firstCount);
    expect(twice.beats[0].layers.some((l) => l.id.includes('bento') || l.name.includes('Proof'))).toBe(true);
  });

  it('rejects unknown recipe ids', () => {
    const base = docWith([{ id: 'demo', layers: [] }]);
    expect(() =>
      applyStudioEdits(base, [
        { operation: 'stampShotRecipe', targetIds: ['demo'], options: { recipeId: 'nope' } },
      ])
    ).toThrow(/Unknown Shot Recipe/);
  });
});

describe('live-asset frame resolution', () => {
  it('resolves sibling media layers, logo layers, and direct upload URLs', () => {
    const media = layer({ id: 'shot', kind: 'media', mediaKind: 'image', mediaUrl: 'data:image/png;base64,AAA' });
    const logo = layer({ id: 'mark', kind: 'logo', logoDataUrl: 'data:image/png;base64,BBB' });
    const viaMedia = layer({
      id: 'f1',
      kind: 'widget',
      widgetKind: 'BrowserFrame',
      widgetData: { frameAssetLayerId: 'shot', frameMediaFit: 'contain' },
    });
    expect(resolveFrameAsset(viaMedia.widgetData, [media, logo, viaMedia])).toEqual({
      url: 'data:image/png;base64,AAA',
      kind: 'image',
      fit: 'contain',
    });
    const viaLogo = layer({
      id: 'f2',
      kind: 'widget',
      widgetKind: 'DeviceFrameCard',
      widgetData: { frameAssetLayerId: 'mark' },
    });
    expect(resolveFrameAsset(viaLogo.widgetData, [media, logo, viaLogo])?.url).toBe(
      'data:image/png;base64,BBB'
    );
    const direct = layer({
      id: 'f3',
      kind: 'widget',
      widgetKind: 'BrowserFrame',
      widgetData: { frameMediaUrl: 'https://example.com/app.mp4', frameMediaKind: 'video' },
    });
    expect(resolveFrameAsset(direct.widgetData, [])).toEqual({
      url: 'https://example.com/app.mp4',
      kind: 'video',
      fit: 'cover',
    });
  });
});

describe('preview/export parity at the evaluator level', () => {
  it('evaluateMotionLayer applies the exact choreography pose Stage and export share', () => {
    const siblings = [choreoCursor(), layer({ id: 'other', kind: 'text', text: 'x' })];
    const cur = siblings[0];
    for (const t of [0.1, 0.6, 1.17, 2.4]) {
      const evaluated = evaluateMotionLayer(cur, t, siblings, new Set(), 16 / 9, 0);
      const pose = cursorChoreographyPoseAt(cur, t)!;
      expect(evaluated.x).toBeCloseTo(pose.x, 9);
      expect(evaluated.y).toBeCloseTo(pose.y, 9);
    }
  });

  it('cursor follow-zoom is deterministic, bounded, subtle, and off by default', () => {
    const zooming = choreoCursor({ cursorChoreography: { ...(choreoCursor().cursorChoreography!), autoZoom: true } });
    const beat = docWith([{ layers: [zooming] }]).beats[0];
    expect(evaluateCursorFollowZoom(beat, 0.5)).toEqual(evaluateCursorFollowZoom(beat, 0.5));
    // Off by default: legacy beat without any zoom flag stays identity.
    const plain = docWith([{ layers: [choreoCursor()] }]).beats[0];
    const idle = evaluateCursorFollowZoom(plain, 1.1);
    expect(idle.scaleMul).toBe(1);
    expect(idle.txPct).toBe(0);
    // Enabled: bounded bump near the click, relaxed elsewhere.
    const near = evaluateCursorFollowZoom(beat, 1.0 + 0.45 * 0.9);
    expect(near.scaleMul).toBeGreaterThan(1);
    expect(near.scaleMul).toBeLessThanOrEqual(1.35);
    expect(Math.abs(near.txPct)).toBeLessThanOrEqual(4);
    expect(Math.abs(near.tyPct)).toBeLessThanOrEqual(4);
    const far = evaluateCursorFollowZoom(beat, 0.05);
    expect(far.scaleMul).toBe(1);
    const combined = combineCameraFrames(
      { scaleMul: 1.1, txPct: 2, tyPct: 1, rotYAddDeg: 3, focalMul: 1 },
      near
    );
    expect(combined.scaleMul).toBeCloseTo(1.1 * near.scaleMul, 9);
    expect(combined.txPct).toBeCloseTo(2 + near.txPct, 9);
  });

  it('honours per-waypoint zoom overrides over choreography and beat flags', () => {
    const cursor = layer({
      id: 'cur',
      kind: 'cursor',
      cursorChoreography: {
        waypoints: [
          { tSec: 1.0, xPct: 50, yPct: 50, click: true, zoom: false },
          { tSec: 2.0, xPct: 60, yPct: 50, click: true },
        ],
        autoZoom: true,
      },
    });
    const beat = docWith([{ layers: [cursor] }]).beats[0];
    // First click disabled per-waypoint; second click zooms via choreography autoZoom.
    expect(evaluateCursorFollowZoom(beat, 1.2).scaleMul).toBe(1);
    expect(evaluateCursorFollowZoom(beat, 2.2).scaleMul).toBeGreaterThan(1);
  });
});
