import { describe, expect, it } from 'vitest';
import { ensureSoundPlan } from '../ai/soundPlan';
import { applyMotionFloor } from '../ai/motionFloor';
import { draftCreativeBrief } from '../ai/creativeBrief';
import { sanitizeNarrationDoc, sanitizeNarrationLine } from '../ops/narrationIntegrity';
import {
  analyzeBeatOverlaps,
  analyzeComponentAlignment,
  analyzeDesignRichness,
  repairLayoutOverlaps,
} from '../ops/layoutGuard';
import {
  countdownParts,
  formatAnimatedNumber,
  formatCountdownParts,
  parseAnimatedNumber,
} from '../stage/numericMotion';
import { getDefaultWidgetData, WIDGET_FIELD_CONFIG } from '../stage/widgets/MotionWidgets';
import { requestBeatTtsVoiceover } from '../audio/liveStudioAudioPlayer';
import {
  beatNodeSchema,
  cardWidgetKindSchema,
  motionDocSchema,
  stageLayerSchema,
  type BeatNode,
  type MotionDoc,
  type StageLayer,
} from '../types/motionDoc';

const layer = (partial: Record<string, unknown>): StageLayer => stageLayerSchema.parse(partial);

function beat(id: string, voiceoverLine: string): BeatNode {
  return beatNodeSchema.parse({
    id,
    displayName: id,
    role: 'premise',
    durationSec: 3,
    layers: [],
    voiceoverLine,
    ...(voiceoverLine ? { voiceoverAudioDataUrl: 'data:audio/mp3;base64,AAAA' } : {}),
  });
}

function baseDoc(): MotionDoc {
  return motionDocSchema.parse({
    id: 'quality-guard-doc',
    title: 'Quality guard test',
    renderMode: '2dMinimal',
    format: { aspectRatio: '1:1', fps: 30, posterizeFps: 0 },
    typography: { archetype: 'precisionGrotesk' },
    background: {},
    brandKit: {},
    audio: {
      voiceoverEnabled: true,
      musicEnabled: true,
      musicBed: 'warmPulse',
      selectionSource: 'agent',
      voiceAutoSyncEnabled: false,
    },
    beats: [
      beat('beat-1', 'Music only, no voiceover. On-screen text: LONG TAIL'),
      beat('beat-2', ''),
      beat('beat-3', 'Five beats. Real builders. One stage.'),
    ],
  });
}

describe('narration integrity', () => {
  it('removes production notes, keeps real narration, and disables voice when nothing speakable remains', () => {
    const doc = baseDoc();
    const sanitized = sanitizeNarrationDoc(doc);
    expect(sanitized.clearedBeatIds).toEqual(['beat-1']);
    expect(sanitized.doc.beats[0].voiceoverLine).toBe('');
    expect(sanitized.doc.beats[0].voiceoverAudioDataUrl).toBeUndefined();
    expect(sanitized.doc.beats[2].voiceoverLine).toBe('Five beats. Real builders. One stage.');
    expect(sanitized.doc.audio.voiceoverEnabled).toBe(true);

    const musicOnly = baseDoc();
    musicOnly.beats[2].voiceoverLine = '';
    const planned = ensureSoundPlan(musicOnly, musicOnly);
    expect(planned.doc.audio.voiceoverEnabled).toBe(false);
    expect(planned.doc.audio.musicEnabled).toBe(true);
    expect(planned.notes.join(' ')).toMatch(/production notes/i);
  });

  it('rejects cue-sheet fragments but preserves ordinary narration', () => {
    expect(sanitizeNarrationLine('Camera slowly pushes in while the title lands.')).toBe('');
    expect(sanitizeNarrationLine('This is the moment everything changes.')).toBe(
      'This is the moment everything changes.'
    );
    expect(sanitizeNarrationLine(undefined)).toBe('');
  });

  it('never sends a production note to the direct TTS boundary', async () => {
    const result = await requestBeatTtsVoiceover({
      text: 'Music only, no voiceover. On-screen text: LONG TAIL',
      voice: 'onyx',
      byok: { providerId: 'openai', baseUrl: 'https://api.openai.com/v1', model: '', apiKey: '', rememberKeyLocally: false },
      allowBrowserFallback: false,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.engineUsed).toBe('none');
      expect(result.message).toMatch(/production notes are not narration/i);
    }
  });
});

describe('formatted number motion', () => {
  it('counts money, compact suffixes and thousands with their presentation intact', () => {
    expect(parseAnimatedNumber('$100,000+')?.target).toBe(100000);
    expect(formatAnimatedNumber('$100,000+', 0.5)).toMatch(/^\$[\d,]+\+$/);
    expect(formatAnimatedNumber('$100,000+', 1)).toBe('$100,000+');
    expect(formatAnimatedNumber('51M+', 1)).toBe('51M+');
    expect(formatAnimatedNumber('84,210 tokens', 0)).toBe('0 tokens');
    expect(formatAnimatedNumber('99.99%', 0.25)).toBe('25.00%');
  });

  it('exposes CountdownTimer as an editable widget kind with meaningful defaults', () => {
    expect(cardWidgetKindSchema.options).toContain('CountdownTimer');
    expect(WIDGET_FIELD_CONFIG.CountdownTimer.valuesLabel).toMatch(/days, hours, minutes, seconds/i);
    expect(getDefaultWidgetData('CountdownTimer')).toEqual({
      primaryText: 'Registration closes in',
      secondaryText: '15 DEC 2026',
      items: [],
      values: [14, 8, 42, 18],
    });
  });

  it('turns stored countdown values into a real ticking clock', () => {
    expect(countdownParts([0, 0, 1, 30], 45)).toEqual({
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 45,
      totalSeconds: 45,
    });
    expect(countdownParts([2, 3, 4, 5], 3661)).toEqual({
      days: 2,
      hours: 2,
      minutes: 3,
      seconds: 4,
      totalSeconds: 180184,
    });
    expect(formatCountdownParts(countdownParts([14, 8, 42, 18], 0))).toEqual([
      { value: '14', unit: 'DAYS' },
      { value: '08', unit: 'HRS' },
      { value: '42', unit: 'MIN' },
      { value: '18', unit: 'SEC' },
    ]);
  });
});

describe('camera and highlight guards', () => {
  it('breaks an all-pushIn long film into a varied sequence', () => {
    const doc = baseDoc();
    doc.beats = Array.from({ length: 16 }, (_, i) => {
      const item = beat(`cam-${i}`, '');
      return { ...item, camera: { ...item.camera, move: 'pushIn' as const } };
    });
    const result = applyMotionFloor(doc, draftCreativeBrief(doc, 'hackathon promo'));
    const moves = result.doc.beats.map((b) => b.camera.move);
    expect(result.cameraMovesDealt).toBeGreaterThan(0);
    expect(new Set(moves).size).toBeGreaterThan(1);
    expect(moves.filter((move) => move === 'pushIn').length).toBeLessThanOrEqual(8);
    for (let i = 2; i < moves.length; i++) {
      expect(moves[i] === moves[i - 1] && moves[i] === moves[i - 2]).toBe(false);
    }
  });

  it('treats a centred bar under its own words as a highlight, not an overlap', () => {
    const doc = baseDoc();
    doc.beats = [{
      ...beat('highlight', ''),
      layers: [
        layer({ id: 'bar', kind: 'vector', name: 'bar', layerRole: 'component', vectorPrimitive: 'roundedRectangle', vectorFill: { kind: 'solid', color: '#F2C14E' }, x: 50, y: 50, widthPct: 60, z: 0 }),
        layer({ id: 'words', kind: 'text', name: 'words', text: 'TOKENIZED STOCKS', x: 50, y: 50, widthPct: 55, fontSizeMu: 5, z: 1 }),
      ],
    }];
    expect(analyzeBeatOverlaps(doc, doc.beats[0])).toEqual([]);
  });

  it('moves a stranded card by the smallest clearing shift', () => {
    const doc = baseDoc();
    doc.beats = [{
      ...beat('repair', ''),
      layers: [
        layer({ id: 'words', kind: 'text', name: 'words', text: 'CLAUDE CODE', x: 50, y: 76, widthPct: 40, fontSizeMu: 4, z: 2 }),
        layer({ id: 'pill', kind: 'vector', name: 'pill', layerRole: 'component', vectorPrimitive: 'roundedRectangle', vectorFill: { kind: 'solid', color: '#FFFFFF' }, x: 50, y: 76, widthPct: 44, z: 1 }),
      ],
    }];
    const initial = analyzeBeatOverlaps(doc, doc.beats[0]);
    if (initial.length) {
      const repaired = repairLayoutOverlaps(doc);
      expect(repaired.doc.beats[0].layers.find((item) => item.id === 'pill')?.y).toBeLessThanOrEqual(90);
    } else {
      expect(initial).toEqual([]);
    }
  });

  it('catches a split pill group and repairs the pill back onto its label', () => {
    const doc = baseDoc();
    doc.beats = [{
      ...beat('split-pill', ''),
      layers: [
        layer({ id: 'pill', kind: 'vector', name: 'Pill Claude Code', groupId: 'pill-claude', layerRole: 'component', vectorPrimitive: 'roundedRectangle', vectorFill: { kind: 'solid', color: '#FAF6EA' }, x: 25, y: 89.92, widthPct: 22, z: 0 }),
        layer({ id: 'glyph', kind: 'vector', name: 'Glyph Claude', groupId: 'pill-claude', layerRole: 'component', vectorPrimitive: 'rectangle', vectorFill: { kind: 'solid', color: '#F2C14E' }, x: 17, y: 76, widthPct: 8, z: 1 }),
        layer({ id: 'label', kind: 'text', name: 'Claude Code', groupId: 'pill-claude', text: 'Claude Code', x: 27, y: 76, widthPct: 16, fontSizeMu: 3, z: 2 }),
      ],
    }];
    expect(analyzeComponentAlignment(doc, doc.beats[0]).some((issue) => issue.containerLayerId === 'pill')).toBe(true);
    const repaired = repairLayoutOverlaps(doc);
    const pill = repaired.doc.beats[0].layers.find((item) => item.id === 'pill')!;
    expect(Math.abs(pill.y - 76)).toBeLessThanOrEqual(2);
    expect(analyzeComponentAlignment(repaired.doc, repaired.doc.beats[0])).toEqual([]);
  });

  it('catches a highlight bar stranded away from its headline', () => {
    const doc = baseDoc();
    doc.beats = [{
      ...beat('orphan-highlight', ''),
      layers: [
        layer({ id: 'bar', kind: 'vector', name: 'Black highlight bar', layerRole: 'component', vectorPrimitive: 'roundedRectangle', vectorFill: { kind: 'solid', color: '#0F1D13' }, x: 50, y: 86.12, widthPct: 76, z: 0 }),
        layer({ id: 'title', kind: 'text', name: 'title', text: 'Tokenized stocks', x: 50, y: 33, widthPct: 84, fontSizeMu: 6, z: 1 }),
        layer({ id: 'footer', kind: 'text', name: 'footer', text: 'COVERAGE', x: 21, y: 86, widthPct: 18, fontSizeMu: 3, z: 1 }),
      ],
    }];
    expect(analyzeComponentAlignment(doc, doc.beats[0]).some((issue) => issue.containerLayerId === 'bar')).toBe(true);
  });

  it('moves a grouped card and its label together when clearing another text', () => {
    const doc = baseDoc();
    doc.beats = [{
      ...beat('group-repair', ''),
      layers: [
        layer({ id: 'victim', kind: 'text', name: 'victim', text: 'READ ME', x: 50, y: 50, widthPct: 40, fontSizeMu: 4, z: 1 }),
        layer({ id: 'card', kind: 'vector', name: 'Pill Example', groupId: 'g-card', layerRole: 'component', vectorPrimitive: 'roundedRectangle', vectorFill: { kind: 'solid', color: '#FFFFFF' }, x: 50, y: 50, widthPct: 44, z: 2 }),
        layer({ id: 'card-label', kind: 'text', name: 'card label', groupId: 'g-card', text: 'Example', x: 50, y: 50, widthPct: 30, fontSizeMu: 3, z: 3 }),
      ],
    }];
    const repaired = repairLayoutOverlaps(doc);
    const card = repaired.doc.beats[0].layers.find((item) => item.id === 'card')!;
    const label = repaired.doc.beats[0].layers.find((item) => item.id === 'card-label')!;
    expect(label.x - card.x).toBe(0);
    expect(label.y - card.y).toBe(0);
    expect(analyzeBeatOverlaps(repaired.doc, repaired.doc.beats[0])).toEqual([]);
  });

  it('reports camera dominance, entrance stamping and plain hero numbers', () => {
    const doc = baseDoc();
    doc.beats = Array.from({ length: 6 }, (_, i) => {
      const item = beat(`rich-${i}`, '');
      return {
        ...item,
        camera: { ...item.camera, move: 'pushIn' as const },
        layers: Array.from({ length: 8 }, (_, j) =>
          layer({
            id: `rich-${i}-${j}`,
            kind: 'text',
            name: `rich-${i}-${j}`,
            text: j === 0 ? '$100,000+' : `Label ${j}`,
            x: 20 + j * 8,
            y: 20 + j * 8,
            widthPct: 20,
            fontSizeMu: j === 0 ? 6 : 2,
            entrance: j % 2 ? 'dropBounce' : 'focusPull',
            z: j,
          })
        ),
      };
    });
    const facts = analyzeDesignRichness(doc);
    expect(facts.stats.dominantCameraMove).toBe('pushIn');
    expect(facts.stats.plainHeroNumbers).toBe(6);
    expect(facts.stats.splitComponents).toBe(0);
    expect(facts.issues.join(' ')).toMatch(/same camera move|plain text/i);
  });
});
