import { describe, expect, it } from 'vitest';
import { draftCreativeBrief } from '../ai/creativeBrief';
import { formatDealtGuidance } from '../ai/designDealers';
import { healLayout, healMusicBed, validValuesLine, LAYOUT_VALUES, MUSIC_BED_VALUES } from '../ai/valueAliases';
import { compileOpenUILangToDoc } from '../openui/motionStageLibrary';
import { motionDocSchema } from '../types/motionDoc';

// The six patches from the project export (untitled-motion-film (16).json), reduced to their failing fields.
const base = () => motionDocSchema.parse({ title: 'Untitled Motion Film', beats: [{ id: 'beat-1', role: 'hook', durationSec: 3, layers: [] }] });
const stmt = (id: string, operation: string, targets: unknown, options: unknown) =>
  `${id} = StudioEdit(${JSON.stringify(operation)}, ${JSON.stringify(targets)}, ${JSON.stringify(JSON.stringify(options))})`;

const DEALER_SHELLS = [
  'title-top/art-center/caption-bottom',
  'art-left/title-right',
  'art-right/text-stack-left',
  'split-duo',
  'oversize-type/art-anchor',
  'diagram-center/labels-bound',
  'three-step-band',
  'art-center/cta-band',
];

describe('layout values: shells and invented layouts map to a valid layout', () => {
  it('every dealt design shell maps to a valid layout, and never the shell itself', () => {
    for (const shell of DEALER_SHELLS) {
      const healed = healLayout(shell);
      expect(LAYOUT_VALUES).toContain(healed.value);
      expect(healed.known).toBe(false);
    }
  });

  it('the failing value from the export (title-top/art-center/caption-bottom) becomes stack', () => {
    expect(healLayout('title-top/art-center/caption-bottom').value).toBe('stack');
  });

  it('valid layouts are unchanged and known', () => {
    for (const layout of LAYOUT_VALUES) expect(healLayout(layout)).toEqual({ value: layout, known: true });
  });

  it('an unknown layout falls back by keyword, never to an invalid value', () => {
    expect(healLayout('hero-solo-big').value).toBe('solo');
    expect(healLayout('something unrelated').value).toBe('autoReflow');
  });
});

describe('music bed: invented names map to a valid bed', () => {
  it('the failing value from the export (ambientPulse) becomes warmPulse', () => {
    expect(healMusicBed('ambientPulse')).toEqual({ value: 'warmPulse', known: false });
  });

  it('other near-misses map by keyword; a valid bed is unchanged', () => {
    expect(healMusicBed('ambientDrone').value).toBe('editorialDrone');
    expect(healMusicBed('Silent').value).toBe('none');
    expect(healMusicBed('pianoLoop').value).toBe('pianoChord');
    expect(healMusicBed('electricChill')).toEqual({ value: 'electricChill', known: true });
  });

  it('a value with no keyword falls back to the schema default, warmPulse', () => {
    expect(healMusicBed('zzqq').value).toBe('warmPulse');
  });
});

describe('the failing patches compile after mapping, and each mapping is reported', () => {
  it('a createFilm with a shell layout and ambientPulse compiles, and reports both mappings', () => {
    const code = [
      stmt('e1', 'createFilm', [], {
        project: { title: 'Prize film', format: { aspectRatio: '1:1' }, audio: { musicBed: 'ambientPulse' } },
        beats: [{ id: 'beat-1', role: 'hook', durationSec: 4, layout: 'title-top/art-center/caption-bottom', layers: [] }],
      }),
      'root = EditBatch([e1], 1)',
    ].join('\n');
    const compiled = compileOpenUILangToDoc({ rawModelOutput: code, baseDoc: base(), isPatch: true });
    expect(compiled.ok, compiled.telemetry.rejectedOps.join('; ')).toBe(true);
    expect(compiled.doc?.beats[0].layout).toBe('stack');
    expect(compiled.doc?.audio.musicBed).toBe('warmPulse');
    const notes = compiled.telemetry.autoHealed.join('\n');
    expect(notes).toContain('layout "title-top/art-center/caption-bottom"');
    expect(notes).toContain('audio.musicBed "ambientPulse"');
  });

  it('a valid patch reports no mappings', () => {
    const code = [
      stmt('e1', 'createFilm', [], {
        project: { title: 'Clean', format: { aspectRatio: '1:1' }, audio: { musicBed: 'pianoChord' } },
        beats: [{ id: 'beat-1', role: 'hook', durationSec: 4, layout: 'split', layers: [] }],
      }),
      'root = EditBatch([e1], 1)',
    ].join('\n');
    const compiled = compileOpenUILangToDoc({ rawModelOutput: code, baseDoc: base(), isPatch: true });
    expect(compiled.ok).toBe(true);
    expect(compiled.telemetry.autoHealed.filter((line) => /layout|musicBed/.test(line))).toEqual([]);
  });
});

describe('the prompt states the exact values and the shell mapping', () => {
  it('the valid-values line lists every layout and every music bed', () => {
    const line = validValuesLine();
    for (const value of [...LAYOUT_VALUES, ...MUSIC_BED_VALUES]) expect(line).toContain(value);
    expect(line).toContain('Shell names describe composition, not values.');
  });

  it('the dealt guidance names the layout to write for each shell', () => {
    const brief = draftCreativeBrief(base(), 'community clinic');
    const doc = motionDocSchema.parse({ title: 'x', beats: [
      { id: 'beat-1', role: 'hook', durationSec: 3, layers: [] },
      { id: 'beat-2', role: 'premise', durationSec: 3, layers: [] },
    ] });
    const guidance = formatDealtGuidance(brief, doc);
    expect(guidance).toMatch(/\(write layout (stack|split|solo|cta|autoReflow)\)/);
  });
});
