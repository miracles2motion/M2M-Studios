import { describe, expect, it } from 'vitest';
import { containerBoxPx, containerChildRenderLayer, containerParent, containerStagePosition } from '../stage/containerGeometry';
import { globalChromeRole, globalLayersForBeat } from '../stage/globalLayers';
import { contrastRatio, resolveAccessibleStagePalette, resolveLayerBackingFill, resolveLayerTextInk, watermarkInk } from '../stage/stageContrast';
import { guardAgentBeatGeometry } from '../ops/layoutGuard';
import { healTypography, metricLabelMeasurement, textBoxMeasurement, typographyDiagnostics } from '../ops/typographyQa';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { measureLayerBox } from '../ops/layerBounds';
import { autoFixLowContrastText, pruneDuplicateSkillChrome } from '../ops/hydrateSkillComponents';
import { layoutItemsInBox, type LayoutOptions } from '../types/layoutContainers';
import { motionDocSchema, normalizeMotionDoc, stageLayerSchema, type MotionDoc } from '../types/motionDoc';
import { evaluateTextRange, groupRangeTokensByWord, splitTextRangeUnits } from '../text/textRangeAnimator';

const layer = (over: Record<string, unknown>) => stageLayerSchema.parse({ id: 'layer', kind: 'text', text: 'Ready', x: 50, y: 50, widthPct: 40, entrance: 'none', ...over });
const doc = (layers: unknown[] = [], extra: Record<string, unknown> = {}) => motionDocSchema.parse({ title: 'Layout QA', format: { aspectRatio: '16:9', fps: 30 }, renderMode: '2dMinimal', background: { family: 'solid', preset: 'solidColor', customBgColor: '#090A0D' }, beats: [{ id: 'beat-1', role: 'hook', durationSec: 8, layers }], ...extra });
const opts = (extra: Partial<LayoutOptions> = {}): LayoutOptions => ({ mode: 'row', gapPct: 2, paddingPct: 0, justify: 'start', align: 'center', columns: 2, fillWidth: false, ...extra });
const box = { x: 50, y: 50, widthPct: 80, heightPct: 40 };

// These tests exercise the shared geometry rather than a screenshot-only approximation.
describe('v0.12.04 weighted containers and recursive global/Stage geometry', () => {
  it('weights remaining row space after fixed sizes, gaps, asymmetric padding and margins', () => {
    const result = layoutItemsInBox(box, opts({ padding: { left: 10, right: 5 }, gapPct: 2 }), [
      { id: 'fixed', widthPct: 12, heightPct: 5, margin: { left: 2, right: 2 } },
      { id: 'one', widthPct: 5, heightPct: 5, layoutWeight: 1 },
      { id: 'two', widthPct: 5, heightPct: 5, layoutWeight: 2 },
    ]);
    expect(result.placements.fixed.widthPct).toBe(12);
    expect(result.placements.fixed.x - 6).toBeCloseTo(19.6, 5);
    expect(result.placements.one.widthPct).toBeCloseTo((68 - 4 - 12 - 3.2) / 3, 5);
    expect(result.placements.two.widthPct / result.placements.one.widthPct).toBeCloseTo(2, 5);
    expect(result.placements.two.x + result.placements.two.widthPct / 2).toBeCloseTo(86, 5);
    expect(result.shrunk).toBe(false);
  });

  it('weights columns, respects alignment/stretch, and reports real fixed overflow', () => {
    const column = layoutItemsInBox(box, opts({ mode: 'column', padding: { top: 10, bottom: 5 }, align: 'start', gapPct: 2 }), [
      { id: 'fixed', widthPct: 10, heightPct: 6, alignSelf: 'end' },
      { id: 'one', widthPct: 10, heightPct: 4, layoutWeight: 1, alignSelf: 'stretch', margin: { left: 5, right: 5 } },
      { id: 'two', widthPct: 10, heightPct: 4, layoutWeight: 2 },
    ]);
    expect(column.placements.one.heightPct).toBeCloseTo((34 - 4 - 6) / 3, 5);
    expect(column.placements.two.heightPct).toBeCloseTo(column.placements.one.heightPct * 2, 5);
    expect(column.placements.one.widthPct).toBeCloseTo(72, 5);
    expect(column.placements.fixed.x).toBe(85);
    const overflow = layoutItemsInBox(box, opts({ mode: 'column', gapPct: 0 }), [{ id: 'a', widthPct: 10, heightPct: 30 }, { id: 'b', widthPct: 10, heightPct: 30 }]);
    expect(overflow.shrunk).toBe(true);
    expect(overflow.placements.a.heightPct + overflow.placements.b.heightPct).toBeCloseTo(40, 5);
  });

  it('normalizes stack weights relative to the maximum and supports mu padding', () => {
    const stack = layoutItemsInBox(box, opts({ mode: 'stack', padding: { left: 2, right: 2, unit: 'mu' }, muXPct: 0.5, muYPct: 1 }), [
      { id: 'full', widthPct: 20, heightPct: 10, layoutWeight: 4 },
      { id: 'half', widthPct: 20, heightPct: 10, layoutWeight: 2 },
      { id: 'stretch', widthPct: 10, heightPct: 5, alignSelf: 'stretch' },
    ]);
    expect(stack.placements.full.widthPct).toBe(20);
    expect(stack.placements.half.widthPct).toBe(10);
    expect(stack.placements.half.heightPct).toBe(5);
    expect(stack.placements.stretch.widthPct).toBe(78);
    expect(stack.placements.stretch.heightPct).toBe(40);
    const normalized = normalizeMotionDoc(doc([
      { id: 'frame', kind: 'vector', vectorPrimitive: 'rectangle', x: 50, y: 50, widthPct: 70, autoLayout: { mode: 'row', padding: { left: 2, unit: 'mu' } } },
      { id: 'leaf', kind: 'text', text: 'Leaf', parentLayerId: 'frame', layoutParentId: 'frame', containerCoordinates: 'local', x: 50, y: 50, widthPct: 20 },
    ]));
    expect(normalized.beats[0].layers[0].autoLayout?.padding?.unit).toBe('mu');
    expect(normalized.beats[0].layers[1].containerCoordinates).toBe('local');
  });

  it('recurses nested parent/auto-layout geometry without double-applying global prefixes or beat refs', () => {
    const frame = layer({ id: 'frame', kind: 'vector', vectorPrimitive: 'rectangle', widthPct: 60, x: 50, y: 50, vectorViewBox: '0 0 200 100', autoLayout: { mode: 'row', padding: { left: 10, right: 20 } } });
    const inner = layer({ id: 'inner', kind: 'vector', vectorPrimitive: 'rectangle', parentLayerId: 'frame', layoutParentId: 'frame', containerCoordinates: 'local', x: 50, y: 50, widthPct: 50, vectorViewBox: '0 0 100 100', autoLayout: { mode: 'column', padding: { top: 10, bottom: 20 } } });
    const leaf = layer({ id: 'leaf', parentLayerId: 'inner', containerCoordinates: 'local', x: 50, y: 50, widthPct: 60, motionKeyframes: [{ id: 'move', channel: 'x', timeSec: 1, value: 75 }] });
    const layers = [frame, inner, leaf];
    const position = containerStagePosition(leaf, layers, 1920, 1080);
    expect(position.width).toBeCloseTo(1152 * 0.7 * 0.5 * 0.6, 5);
    expect(position.x).toBeCloseTo(960 - 576 + 115.2 + 806.4 * 0.5, 5);
    expect(containerParent(leaf, layers)?.id).toBe('inner');
    expect(containerBoxPx(inner, 1920, 1080, undefined, containerStagePosition(inner, layers, 1920, 1080).width).height).toBeCloseTo(403.2, 5);
    const rendered = containerChildRenderLayer(leaf, inner, layers, 1920, 1080);
    expect(rendered.motionKeyframes[0].value).toBeGreaterThan(rendered.x);
    const globalDoc = doc([], { globalLayers: [
      { ...frame, id: 'global:frame', placement: 'belowBeat' },
      { ...inner, id: 'inner', parentLayerId: 'global:frame', layoutParentId: 'global:frame', placement: 'aboveBeat' },
      { ...leaf, id: 'leaf', parentLayerId: 'inner', placement: 'aboveBeat' },
      { ...layer({ id: 'beat-ref', parentLayerId: 'beat-owned' }), placement: 'aboveBeat' },
    ] });
    const overlays = globalLayersForBeat(globalDoc, 0);
    expect(overlays.below.map((item) => item.id)).toEqual(['global:frame', 'global:inner', 'global:leaf']);
    expect(overlays.below[1].parentLayerId).toBe('global:frame');
    expect(overlays.below[2].parentLayerId).toBe('global:inner');
    expect(overlays.above.find((item) => item.id === 'global:beat-ref')?.parentLayerId).toBeUndefined();
  });

  it('classifies a folio with beat tokens as a counter, not as both global chrome roles', () => {
    const folio = layer({ id: 'swiss-chrome-folio', name: 'Running Folio', text: '{{beat.index}} · {{beat.total}}' });
    expect(globalChromeRole(folio)).toBe('counter');
    expect(globalChromeRole(layer({ id: 'gl-brand-folio', name: 'Brand Folio', text: 'STUDIO' }))).toBe('brand');
    const local = layer({ id: 'local-folio', componentRef: 'swiss-folio-tag', text: 'TAG' });
    const onlyCounter = doc([local], { globalLayers: [{ ...folio, placement: 'aboveBeat' }] });
    expect(pruneDuplicateSkillChrome(onlyCounter).beats[0].layers).toEqual([local]);
    const withBrand = { ...onlyCounter, globalLayers: [...onlyCounter.globalLayers, { ...layer({ id: 'gl-brand', name: 'Brand', text: 'STUDIO' }), placement: 'aboveBeat' as const }] };
    expect(pruneDuplicateSkillChrome(withBrand).beats[0].layers).toEqual([]);
  });

  it('namespaces global matte references and rejects beat-owned matte sources', () => {
    const film = doc([], { globalLayers: [
      { ...layer({ id: 'source', hideMatteSource: true }), placement: 'belowBeat' },
      { ...layer({ id: 'content', trackMatte: { sourceLayerId: 'source', mode: 'alpha' } }), placement: 'aboveBeat' },
      { ...layer({ id: 'bad', trackMatte: { sourceLayerId: 'beat-owned', mode: 'alpha' } }), placement: 'aboveBeat' },
    ] });
    const overlays = globalLayersForBeat(film, 0);
    expect(overlays.below[0].id).toBe('global:source');
    expect(overlays.above[0].trackMatte?.sourceLayerId).toBe('global:source');
    expect(overlays.above[1].trackMatte).toBeUndefined();
  });

  it('moves a legacy stage-global parent and child together without double-clamping the child', () => {
    const parent = layer({ id: 'frame', kind: 'vector', vectorPrimitive: 'rectangle', x: 2, y: 50, widthPct: 12, groupId: 'frame-group', entrance: 'none' });
    const child = layer({ id: 'label', kind: 'text', text: 'Label', parentLayerId: 'frame', x: 3, y: 50, widthPct: 8, groupId: 'frame-group', entrance: 'none' });
    const film = doc([parent, child]);
    const guarded = guardAgentBeatGeometry(film).doc.beats[0].layers;
    expect(guarded[0].x).toBeGreaterThan(parent.x);
    expect(guarded[1].x - child.x).toBeCloseTo(guarded[0].x - parent.x, 3);
  });

  it('excludes global cycles and unavailable parent ranges without losing unrelated overlays', () => {
    const cyclic = doc([], { globalLayers: [
      { ...layer({ id: 'a', parentLayerId: 'b' }), placement: 'aboveBeat' },
      { ...layer({ id: 'b', parentLayerId: 'a' }), placement: 'aboveBeat' },
      { ...layer({ id: 'root' }), placement: 'belowBeat', beatRange: [2, 2] },
      { ...layer({ id: 'child', parentLayerId: 'root' }), placement: 'aboveBeat' },
      { ...layer({ id: 'ok' }), placement: 'aboveBeat' },
    ] });
    expect(globalLayersForBeat(cyclic, 0)).toMatchObject({ below: [], above: [expect.objectContaining({ id: 'global:ok' })] });
  });
});

describe('v0.12.04 typography, metric geometry and local contrast', () => {
  it('reports mid-word overflow and short-pill wraps and heals without splitting words', () => {
    const film = doc([
      { id: 'long', kind: 'text', text: 'Supercalifragilistic', widthPct: 8, fontSizeMu: 14, x: 50, y: 30 },
      { id: 'pill', kind: 'text', text: 'API REQUEST', widthPct: 12, fontSizeMu: 5, x: 50, y: 65, boxStyle: { radiusPx: 999, fill: '#FFFFFF' } },
    ]);
    const diagnostics = typographyDiagnostics(film);
    expect(diagnostics.some((item) => item.layerId === 'long' && item.code === 'mid_word_break')).toBe(true);
    expect(diagnostics.some((item) => item.layerId === 'pill' && item.code === 'short_pill_wrap')).toBe(true);
    const healed = healTypography(film);
    const long = healed.doc.beats[0].layers.find((item) => item.id === 'long')!;
    const pill = healed.doc.beats[0].layers.find((item) => item.id === 'pill')!;
    expect(long.widthPct).toBeGreaterThan(8);
    expect(long.text).toBe('Supercalifragilistic');
    expect(textBoxMeasurement(long, healed.doc).midWordBreak).toBe(false);
    expect(pill.widthPct).toBeGreaterThanOrEqual(44);
    expect(pill.align).toBe('center');
    expect(textBoxMeasurement(pill, healed.doc).lineCount).toBe(1);
  });

  it('repairs a literal split word in a short pill and leaves intentional slash labels alone', () => {
    const broken = layer({ id: 'pill', text: 'EVERYWHE / RE', boxStyle: { radiusPx: 999, fill: '#090A0D', paddingXMu: 1.8 } });
    const intentional = layer({ id: 'intentional', text: 'API / REST', boxStyle: { radiusPx: 999, fill: '#090A0D' } });
    const empty = layer({ id: 'empty', text: '', boxStyle: { radiusPx: 999, fill: '#090A0D' } });
    const film = doc([broken, intentional, empty]);
    expect(typographyDiagnostics(film).some((item) => item.layerId === 'pill' && item.code === 'short_pill_wrap')).toBe(true);
    expect(lintMotionDoc(film).checks.some((check) => check.id === 'short_pill_wrap-beat-1-pill' && check.severity === 'error')).toBe(true);
    const healed = healTypography(film);
    expect(healed.doc.beats[0].layers[0].text).toBe('EVERYWHERE');
    expect(healed.doc.beats[0].layers[1].text).toBe('API / REST');
    expect(healed.doc.beats[0].layers[2].text).toBe('');
    expect(healed.diagnostics.some((item) => item.layerId === 'empty')).toBe(false);
  });

  it('repairs eligible overflow without moving locked groups or decorative siblings', () => {
    const vector = (id: string, x: number) => layer({ id, kind: 'vector', vectorPrimitive: 'rectangle', vectorFill: { kind: 'solid', color: '#FF4D24' }, vectorStroke: { kind: 'none' }, x, y: 50, widthPct: 40, groupId: 'overflow' });
    const decoration = layer({ id: 'decoration', kind: 'vector', vectorPrimitive: 'circle', layerRole: 'decoration', x: 50, y: 50, widthPct: 10, groupId: 'overflow' });
    const metric = layer({ id: 'metric', kind: 'metric', metricValue: '3', metricLabel: 'READ', x: 96, y: 50, widthPct: 30 });
    const film = doc([vector('left', 5), vector('right', 95), decoration, metric], { format: { aspectRatio: '9:16', fps: 30 } });
    const guarded = guardAgentBeatGeometry(film).doc.beats[0].layers;
    const left = guarded.find((item) => item.id === 'left')!, right = guarded.find((item) => item.id === 'right')!;
    expect(left.x).toBeGreaterThan(5); expect(right.x).toBeLessThan(95);
    expect(left.widthPct).toBeLessThan(40); expect(right.widthPct).toBeCloseTo(left.widthPct, 3);
    expect(measureLayerBox(left, '9:16').left).toBeGreaterThanOrEqual(5.99);
    expect(measureLayerBox(right, '9:16').right).toBeLessThanOrEqual(94.01);
    expect(guarded.find((item) => item.id === 'decoration')).toEqual(decoration);
    expect(guarded.find((item) => item.id === 'metric')!.x + guarded.find((item) => item.id === 'metric')!.widthPct / 2).toBeLessThanOrEqual(95.01);
  });

  it('repairs independently overflowing unlocked siblings while keeping a locked group untouched', () => {
    const locked = layer({ id: 'locked', kind: 'vector', vectorPrimitive: 'rectangle', x: 2, y: 50, widthPct: 40, groupId: 'fixed', locked: true });
    const grouped = layer({ id: 'grouped', x: 10, y: 60, widthPct: 35, groupId: 'fixed', text: 'Grouped' });
    const independent = layer({ id: 'independent', x: 95, y: 50, widthPct: 35, text: 'Independent' });
    const film = doc([locked, grouped, independent], { format: { aspectRatio: '9:16', fps: 30 } });
    const guarded = guardAgentBeatGeometry(film).doc.beats[0].layers;
    expect(guarded[0]).toEqual(locked); expect(guarded[1]).toEqual(grouped);
    expect(guarded[2].x).toBeLessThan(independent.x);
    expect(measureLayerBox(guarded[2], '9:16').right).toBeLessThanOrEqual(94.01);
  });

  it('guards a local reading child inside a safe parent without moving the parent', () => {
    const parent = layer({ id: 'frame', kind: 'vector', vectorPrimitive: 'rectangle', x: 50, y: 50, widthPct: 60, vectorViewBox: '0 0 100 100', autoLayout: { mode: 'row', padding: { left: 10, right: 10 } } });
    const child = layer({ id: 'child', parentLayerId: 'frame', layoutParentId: 'frame', containerCoordinates: 'local', x: 120, y: 50, widthPct: 80, text: 'Readable' });
    const film = doc([parent, child], { format: { aspectRatio: '9:16', fps: 30 } });
    const guarded = guardAgentBeatGeometry(film).doc.beats[0].layers;
    expect(guarded[0]).toEqual(parent);
    expect(guarded[1].x).toBeLessThan(child.x);
    const point = containerStagePosition(guarded[1], guarded, 1080, 1920);
    expect(point.x / 1080 * 100 + point.width / 1080 * 50).toBeLessThanOrEqual(94.01);
  });

  it('keeps character range tokens and styled fragments in indivisible words', () => {
    const groups = groupRangeTokensByWord(splitTextRangeUnits('API request', 'character'));
    expect(groups.map((group) => group.map((token) => token.text).join(''))).toEqual(['API', ' ', 'request']);
    const line = groupRangeTokensByWord(splitTextRangeUnits('API request', 'line'));
    expect(line.map((group) => group.map((token) => token.text).join(''))).toEqual(['API', ' ', 'request']);
    const evaluation = evaluateTextRange('API request', { unit: 'character', origin: 'leading', shape: 'rampUp', startPct: 0, endPct: 1, offsetPct: 0, letterSpacingEm: 0, seed: 1 }, 1, 1);
    expect(groupRangeTokensByWord(evaluation.tokens)[0].map((token) => token.text).join('')).toBe('API');
  });

  it('measures metric labels and clamps the metric right edge without shrinking readable explicit ink', () => {
    const metric = layer({ id: 'metric', kind: 'metric', metricValue: '3', metricLabel: 'SERVICES REUSED · ONE CONTRACT', x: 92, y: 50, widthPct: 28, fontSizeMu: 9, colorTone: 'custom', customColor: '#FFFFFF' });
    const film = doc([metric]);
    expect(metricLabelMeasurement(metric, film).lineCount).toBeGreaterThan(1);
    const guarded = guardAgentBeatGeometry(film).doc.beats[0].layers[0];
    expect(guarded.x + guarded.widthPct / 2).toBeLessThanOrEqual(95.001);
    expect(guarded.customColor).toBe('#FFFFFF');
    const wide = guardAgentBeatGeometry(doc([{ ...metric, x: 95, widthPct: 96 }])).doc.beats[0].layers[0];
    expect(wide.widthPct).toBeLessThanOrEqual(87);
    expect(wide.x + wide.widthPct / 2).toBeLessThanOrEqual(95.001);
  });

  it('preserves explicit white ink on a dark parent card when a legacy above2d model bounds overlap the label', () => {
    const card = layer({ id: 'card', kind: 'vector', vectorPrimitive: 'path', vectorPathData: 'M 0 0 H 100 V 150 H 0 Z', vectorViewBox: '0 0 100 150', vectorFill: { kind: 'solid', color: '#3B5BFF' }, x: 69, y: 53, widthPct: 23, z: 4 });
    const label = layer({ id: 'label', parentLayerId: 'card', text: 'Presets', x: 69, y: 33, widthPct: 19, z: 6, colorTone: 'custom', customColor: '#FFFFFF' });
    const model = layer({ id: 'model', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'torusKnot', x: 69, y: 33, widthPct: 48, scale: 1.45, z: 30, renderPlane: 'above2d' });
    const lime = layer({ id: 'lime', kind: 'vector', vectorPrimitive: 'rectangle', vectorFill: { kind: 'solid', color: '#B8FF57' }, x: 75, y: 53, widthPct: 35, z: 5 });
    const film = doc([card, lime, label, model], { background: { family: 'solid', preset: 'solidColor', customBgColor: '#FAFAFA' } });
    const palette = resolveAccessibleStagePalette(film, film.beats[0]);
    expect(resolveLayerBackingFill(label, film.beats[0].layers, palette.bgBaseHex, film, film.beats[0])).toBe('#3B5BFF');
    expect(resolveLayerTextInk(label, palette, film.beats[0].layers, film)).toBe('#FFFFFF');
    expect(resolveLayerTextInk({ ...label, parentLayerId: undefined }, palette, film.beats[0].layers, film)).toBe('#FFFFFF');
    const groupCard = { ...card, groupId: 'card-group' }, groupLabel = { ...label, parentLayerId: undefined, groupId: 'card-group' };
    expect(resolveLayerBackingFill(groupLabel, [groupCard, lime, groupLabel, model], palette.bgBaseHex, film, film.beats[0])).toBe('#3B5BFF');
    const native = { ...label, parentLayerId: undefined, boxStyle: { fill: '#3B5BFF' } };
    expect(resolveLayerBackingFill(native, [native, model], palette.bgBaseHex, film, film.beats[0])).toBe('#3B5BFF');
    const explicit = { ...film, foregroundSplitZ: 10 };
    expect(resolveLayerBackingFill(label, film.beats[0].layers, palette.bgBaseHex, explicit)).toBe('#FAFAFA');
    const beatOverride = { ...explicit, beats: [{ ...film.beats[0], foregroundSplitZ: 5 }] };
    expect(resolveLayerBackingFill(label, film.beats[0].layers, palette.bgBaseHex, beatOverride)).toBe('#3B5BFF');
    expect(autoFixLowContrastText(film).fixedCount).toBe(0);
    const ungrouped = { ...label, parentLayerId: undefined };
    expect(resolveLayerBackingFill(ungrouped, [card, ungrouped, model], palette.bgBaseHex, film, film.beats[0])).toBe('#FAFAFA');
  });

  it('does not sample hidden matte sources as local text backing', () => {
    const source = layer({ id: 'source', kind: 'shape', shapeKind: 'highlightBlock', widthPct: 70, x: 50, y: 50, z: 1, colorTone: 'accent', hideMatteSource: true });
    const content = layer({ id: 'content', z: 2, trackMatte: { sourceLayerId: 'source', mode: 'alpha' } });
    const film = doc([source, content]); const palette = resolveAccessibleStagePalette(film, film.beats[0]);
    expect(resolveLayerBackingFill(content, film.beats[0].layers, palette.bgBaseHex, film, film.beats[0])).toBe(palette.bgBaseHex);
    const visible = { ...film, beats: [{ ...film.beats[0], layers: [{ ...source, hideMatteSource: false }, content] }] };
    expect(resolveLayerBackingFill(content, visible.beats[0].layers, palette.bgBaseHex, visible, visible.beats[0])).not.toBe(palette.bgBaseHex);
  });

  it('hard-flips unreadable local ink, preserves safe explicit ink and adapts global chrome/watermark', () => {
    const backing = layer({ id: 'back', kind: 'vector', vectorPrimitive: 'rectangle', vectorFill: { kind: 'solid', color: '#090A0D' }, widthPct: 70, z: 1, x: 50, y: 50 });
    const unreadable = layer({ id: 'unreadable', text: 'Dark', x: 50, y: 50, z: 5, colorTone: 'custom', customColor: '#111111' });
    const safe = layer({ id: 'safe', text: 'Safe', x: 50, y: 50, z: 6, colorTone: 'custom', customColor: '#FFFFFF' });
    const film = doc([backing, unreadable, safe]);
    const palette = resolveAccessibleStagePalette(film, film.beats[0]);
    expect(resolveLayerBackingFill(unreadable, film.beats[0].layers, palette.bgBaseHex, film, film.beats[0])).toBe('#090A0D');
    expect(resolveLayerTextInk(unreadable, palette, film.beats[0].layers, film)).toBe('#F4F1EA');
    const fixed = autoFixLowContrastText(film);
    expect(fixed.fixedCount).toBe(1);
    expect(fixed.doc.beats[0].layers.find((item) => item.id === 'safe')?.customColor).toBe('#FFFFFF');
    const locked = autoFixLowContrastText({ ...film, beats: [{ ...film.beats[0], layers: [backing, { ...unreadable, locked: true }] }] });
    expect(locked.fixedCount).toBe(0);
    const global = doc([], { globalLayers: [{ ...layer({ id: 'gl-folio', name: 'Folio', text: 'STUDIO', colorTone: 'custom', customColor: '#7A8294' }), placement: 'aboveBeat' }] });
    expect(globalLayersForBeat(global, 0).above[0].customColor).toBe('#7A8294');
    const light = { ...global, beats: [{ ...global.beats[0], backgroundOverride: { enabled: true, family: 'solid' as const, preset: 'solidColor' as const, stageMood: 'warmPaper' as const, customBgColor: '#F4F1EA' } }] } as MotionDoc;
    const adaptive = globalLayersForBeat(light, 0).above[0];
    expect(adaptive.customColor).toBe('#090A0D');
    expect(contrastRatio(adaptive.customColor!, '#F4F1EA')).toBeGreaterThanOrEqual(4.5);
    expect(watermarkInk(global, global.beats[0]).logo).toBe('white');
    expect(watermarkInk(light, light.beats[0]).logo).toBe('black');
  });
});
