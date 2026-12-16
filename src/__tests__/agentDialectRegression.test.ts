import { describe, expect, it } from 'vitest';
import { applyStudioEdits } from '../ai/studioEdits';
import { compileOpenUILangToDoc, buildMotionStageSystemPrompt } from '../openui/motionStageLibrary';
import { motionDocSchema } from '../types/motionDoc';

/**
 * Regression coverage for the v0.07.83 agent outage recorded in the owner-supplied
 * project exports (meta-ai/muse-ember-1.0, "titanium desk lamp" brief): every provider
 * transaction was rejected with "Supply a property patch object." or raw Zod issues
 * because real models emit a different dialect than the executor required.
 */
const base = () => motionDocSchema.parse({ title: 'Untitled Motion Film', beats: [{ id: 'beat-1', role: 'hook', durationSec: 3, layers: [] }] });
const stmt = (id: string, operation: string, targets: unknown, options: unknown) => `${id} = StudioEdit(${JSON.stringify(operation)}, ${JSON.stringify(targets)}, ${JSON.stringify(JSON.stringify(options))})`;

describe('Agent dialect regression (flight-log replay)', () => {
  it('applies the second lamp attempt: bare patches, aliased beat roles, string paints, full-bleed background', () => {
    const code = [
      stmt('e01', 'patchProject', [], { format: { aspectRatio: '9:16', resolutionTier: '1080p', fps: 30 }, background: { family: 'materialStock', preset: 'warmPaperClassic', stageMood: 'editorialIvory' }, audio: { sfxEnabled: true, soundPack: 'cleanGlass', bpm: 92, musicEnabled: true, musicBed: 'minimalPluck' } }),
      stmt('e02', 'patchBeat', ['beat-1'], { durationSec: 6, role: 'hook', name: 'Hook - Title' }),
      stmt('e03', 'createBeat', [], { beat: { id: 'beat-2', role: 'material', durationSec: 6, name: 'Material' }, afterId: 'beat-1' }),
      stmt('e04', 'createBeat', [], { beat: { id: 'beat-3', role: 'close', durationSec: 6, name: 'Close' }, afterId: 'beat-2' }),
      stmt('e05', 'createLayer', ['beat-1'], { layer: { id: 'b1-bg', kind: 'vector', name: 'Warm paper background', x: 0, y: 0, widthPct: 100, heightPct: 100, layerRole: 'background', vectorPrimitive: 'rectangle', vectorViewBox: '0 0 100 100', vectorFill: '#F4EEE3', vectorStroke: '#F4EEE3', soundCue: 'none' } }),
      stmt('e06', 'createLayer', ['beat-1'], { layer: { id: 'b1-title', kind: 'text', name: 'Close title', x: 8, y: 12, widthPct: 84, heightPct: 12, text: 'Light, held lightly.', fontSize: 44, fontWeight: 700, color: '#2B2620', textAlign: 'center', soundCue: 'glassSelect', entrance: 'springCard' } }),
      'root = EditBatch([e01, e02, e03, e04, e05, e06], 3)',
    ].join('\n');
    const compiled = compileOpenUILangToDoc({ rawModelOutput: code, baseDoc: base(), isPatch: true });
    expect(compiled.ok, compiled.telemetry.syntaxWarnings.join('; ')).toBe(true);
    const doc = compiled.doc!;
    expect(doc.format.aspectRatio).toBe('9:16');
    expect(doc.audio.bpm).toBe(97);
    expect(doc.beats).toHaveLength(3);
    expect(doc.beats[0].displayName).toBe('Hook - Title');
    expect(doc.beats[1].role).toBe('mechanism');
    expect(doc.beats[2].role).toBe('cta');
    const bg = doc.beats[0].layers.find((layer) => layer.id === 'b1-bg')!;
    expect(bg.vectorFill).toMatchObject({ kind: 'solid', color: '#F4EEE3' });
    expect(bg.vectorStroke).toMatchObject({ kind: 'solid', color: '#F4EEE3' });
    expect(bg.widthPct).toBe(100);
    expect(bg.x).toBe(50); expect(bg.y).toBe(50);
    const title = doc.beats[0].layers.find((layer) => layer.id === 'b1-title')!;
    expect(title.customColor).toBe('#2B2620');
    expect(title.colorTone).toBe('custom');
    expect(title.align).toBe('center');
    expect(title.fontSizeMu).toBeCloseTo(8.8);
    expect(title.entrance).toBe('popSpring');
  });

  it('applies the first lamp attempt shape: patchBeat carrying its full layer list', () => {
    const next = applyStudioEdits(base(), [
      { operation: 'patchProject', targetIds: [], options: { title: 'LUMEN Ti - Titanium Desk Lamp', format: { aspectRatio: '9:16' } } },
      { operation: 'patchBeat', targetIds: ['beat-1'], options: { name: 'Hook - Title Reveal', role: 'hook', durationSec: 4, layers: [
        { id: 'b1-glow', kind: 'vector', name: 'Warm Glow', x: 28, y: 16, widthPct: 44, heightPct: 30, vectorPrimitive: 'circle', vectorViewBox: '0 0 100 100', vectorFill: '#E9C07A', opacity: 0.55, layerRole: 'component', groupId: 'lamp-b1', soundCue: 'none' },
        { id: 'b1-eyebrow', kind: 'text', name: 'Eyebrow', x: 22, y: 10, widthPct: 56, text: 'TITANIUM DESK LAMP', fontSize: 13, color: '#8A6A3B', soundCue: 'none' },
      ] } },
    ]);
    expect(next.title).toContain('LUMEN Ti');
    expect(next.beats[0].displayName).toBe('Hook - Title Reveal');
    expect(next.beats[0].layers.map((layer) => layer.id)).toEqual(['b1-glow', 'b1-eyebrow']);
    expect(next.beats[0].layers[0].vectorFill).toMatchObject({ kind: 'solid', color: '#E9C07A' });
  });

  it('applies the createFilm shape used after a plain greeting (full-bleed painted backgrounds)', () => {
    const code = [
      stmt('only', 'createFilm', [], { project: { title: 'Titanium Desk Lamp - Product Reveal', format: { aspectRatio: '9:16' } }, beats: [{ id: 'beat-1', role: 'hook', durationSec: 6, layers: [{ id: 'b1-bg', kind: 'vector', name: 'Warm Paper Background', x: 0, y: 0, widthPct: 100, heightPct: 100, vectorPrimitive: 'rectangle', vectorFill: '#F3EAD9', layerRole: 'background' }] }] }),
      'root = EditBatch([only], 1)',
    ].join('\n');
    const compiled = compileOpenUILangToDoc({ rawModelOutput: code, baseDoc: base(), isPatch: true });
    expect(compiled.ok, compiled.telemetry.syntaxWarnings.join('; ')).toBe(true);
    expect(compiled.doc!.beats[0].layers[0].vectorFill).toMatchObject({ kind: 'solid', color: '#F3EAD9' });
  });

  it('translates camera move/intensity dialect inside beat patches (Camera 2.0: a real move, not a deleted field + invented zoom)', () => {
    const next = applyStudioEdits(base(), [{ operation: 'patchBeat', targetIds: ['beat-1'], options: { camera: { move: 'slowPushIn', intensity: 0.35 } } }]);
    expect(next.beats[0].camera.preset).toBe('gentleDrift');
    expect(next.beats[0].camera.move).toBe('pushIn');
    expect(next.beats[0].camera.moveAmount).toBeCloseTo(0.35);
    expect(next.beats[0].camera.zoom).toBe(1);
    // Canonical moves pass through untouched.
    const with3d = base();
    with3d.beats[0].layers = [{ ...with3d.beats[0].layers[0], id: 'hero', kind: 'model3d', assembly3d: 'Primitive3D', primitiveShape: 'torus' } as never];
    const canonical = applyStudioEdits(with3d, [{ operation: 'patchBeat', targetIds: ['beat-1'], options: { camera: { move: 'orbitLeft', moveAmount: 0.7 } } }]);
    expect(canonical.beats[0].camera.move).toBe('orbitLeft');
    expect(canonical.beats[0].camera.moveAmount).toBeCloseTo(0.7);
    const empty = applyStudioEdits(base(), [{ operation: 'patchBeat', targetIds: ['beat-1'], options: { camera: { move: 'orbitLeft', moveAmount: 0.7 } } }]);
    expect(empty.beats[0].camera.move).toBe('static');
  });

  it('keeps the canonical wrapped {"patch": ...} shape working', () => {
    const next = applyStudioEdits(base(), [{ operation: 'patchProject', targetIds: [], options: { patch: { title: 'Wrapped still works' } } }]);
    expect(next.title).toBe('Wrapped still works');
  });

  it('rejects prototype keys, and reports (never silently drops) unknown property names', () => {
    expect(() => applyStudioEdits(base(), [{ operation: 'patchProject', targetIds: [], options: JSON.parse('{"__proto__":{"x":1}}') }])).toThrow(/Unsupported property: __proto__/);
    const notes: string[] = [];
    const next = applyStudioEdits(base(), [{ operation: 'patchProject', targetIds: [], options: { imaginarySetting: true, patch: { title: 'Kept' } } }], undefined, notes);
    expect(next.title).toBe('Kept');
    expect(notes.join(' ')).toMatch(/imaginarySetting.*was ignored/);
    expect(() => applyStudioEdits(base(), [{ operation: 'patchBeat', targetIds: ['missing-beat'], options: { durationSec: 5 } }])).toThrow(/does not exist\. Use createBeat/);
  });

  it('reports invalid layers with readable field names, not a raw Zod dump', () => {
    expect(() => applyStudioEdits(base(), [{ operation: 'createLayer', targetIds: ['beat-1'], options: { layer: { id: 'bad', kind: 'vector', vectorFill: { kind: 'solid', color: 'url(https://example.com/x.png)' } } } }])).toThrow(/Invalid layer bad: vectorFill\.color/);
  });

  it('unwraps object-wrapped text colors ({color:"#hex"} / {colorTone,color}) from the v0.07.84 exports', () => {
    const next = applyStudioEdits(base(), [
      { operation: 'createLayer', targetIds: ['beat-1'], options: { layer: { id: 'kicker', kind: 'text', name: 'Kicker', x: 50, y: 20, widthPct: 60, text: 'NEWBIE EXPLAINER', fontSizeMu: 2, customColor: { color: '#0E7C7B' }, colorTone: 'custom', align: 'center' } } },
      { operation: 'createLayer', targetIds: ['beat-1'], options: { layer: { id: 'title', kind: 'text', name: 'Title', x: 50, y: 24, widthPct: 60, text: 'API', fontSizeMu: 14, customColor: { colorTone: 'custom', color: '#1A2332' }, align: 'center' } } },
    ]);
    const layers = next.beats[0].layers;
    expect(layers.find((l) => l.id === 'kicker')!.customColor).toBe('#0E7C7B');
    expect(layers.find((l) => l.id === 'title')!.customColor).toBe('#1A2332');
    expect(layers.find((l) => l.id === 'title')!.colorTone).toBe('custom');
  });

  it('accepts JSON-string patches and wrapped patch strings without the patch-object rejection', () => {
    const next = applyStudioEdits(base(), [{ operation: 'patchProject', targetIds: [], options: { patch: JSON.stringify({ title: 'String patch' }) } as never }]);
    expect(next.title).toBe('String patch');
  });

  it('heals invented vector primitives and layer roles instead of discarding the film (API flights)', () => {
    const next = applyStudioEdits(base(), [
      { operation: 'createLayer', targetIds: ['beat-1'], options: { layer: { id: 'b3-art', kind: 'vector', x: 50, y: 42, widthPct: 36, vectorPrimitive: 'hexagon', layerRole: 'component', vectorFill: { kind: 'solid', color: '#6A3FD0' } } } },
      { operation: 'createLayer', targetIds: ['beat-1'], options: { layer: { id: 'b1-art', kind: 'vector', x: 50, y: 42, widthPct: 36, vectorPrimitive: 'restaurant', layerRole: 'readingArea', vectorFill: { kind: 'solid', color: '#2BB8E6' } } } },
    ]);
    const layers = next.beats[0].layers;
    expect(layers.find((l) => l.id === 'b3-art')!.vectorPrimitive).toBe('polygon');
    expect(layers.find((l) => l.id === 'b1-art')!.vectorPrimitive).toBe('roundedRectangle');
    expect(layers.find((l) => l.id === 'b1-art')!.layerRole).toBe('content');
  });

  it('compiles an EditBatch whose options string dropped a backslash before a JSON quote (API flights)', () => {
    const good = stmt('e1', 'createLayer', ['beat-1'], { layer: { id: 'b4-title', kind: 'text', x: 50, y: 72, widthPct: 80, text: 'HIDDEN COMPLEXITY', colorTone: 'custom', customColor: '#F6F5F0' } });
    const malformed = good.replace(String.raw`\"colorTone\":\"custom\"`, String.raw`\"colorTone":"custom\"`);
    expect(malformed).not.toBe(good);
    const compiled = compileOpenUILangToDoc({ rawModelOutput: [malformed, 'root = EditBatch([e1], 1)'].join('\n'), baseDoc: base(), isPatch: true });
    expect(compiled.ok, compiled.telemetry.syntaxWarnings.join('; ')).toBe(true);
    expect(compiled.doc!.beats[0].layers.find((l) => l.id === 'b4-title')!.text).toBe('HIDDEN COMPLEXITY');
    expect(compiled.telemetry.autoHealed.join(' ')).toMatch(/string escapes/i);
  });

  it('tells the model the exact patch and paint shapes in the system prompt', () => {
    const prompt = buildMotionStageSystemPrompt({ editMode: true, currentOpenUiProgram: '{}', lockedSummary: [] });
    expect(prompt).toContain('"patch"');
    expect(prompt).toContain('vectorFill');
    expect(prompt).toContain('hook|premise|mechanism|rule|consequence|cta');
  });
});
