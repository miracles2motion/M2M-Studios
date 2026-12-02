import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { runKeylessCoDirectorTurn } from '../ai/coDirectorBrain';
import {
  compileMotionEvents,
  ensureActiveDocAudio,
  userPromptRequestsAudioSilence,
} from '../audio/eventsBus';
import { SND_KIT_SPRITEMAPS } from '../audio/foleySynth';
import { renderMasterMixBuffer } from '../audio/musicAndMixEngine';
import type { DecodedStereoClip } from '../audio/openverseAudioClient';
import { STARTER_TEMPLATES, createStarterProjectRecord } from '../data/starterProjects';
import { renderMotionDocSubframeToCtx } from '../export/videoExportEngine';
import { saveProject } from '../persist/db';
import { useStudioStore } from '../store/studioStore';
import {
  cardWidgetKindSchema,
  motionDocSchema,
  normalizeMotionDoc,
  stageLayerSchema,
} from '../types/motionDoc';

function buildMockSprite(sampleRate = 12000): DecodedStereoClip {
  const n = 20 * sampleRate;
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  for (const [, [s0, s1]] of Object.entries(SND_KIT_SPRITEMAPS['01'])) {
    const a = Math.floor(s0 * sampleRate);
    const b = Math.min(n, Math.ceil(s1 * sampleRate));
    for (let i = a; i < b; i++) {
      left[i] = 0.45;
      right[i] = 0.42;
    }
  }
  return { left, right, sampleRate, byteLength: n * 4 };
}

function createRecordingCanvasCtx() {
  const texts: string[] = [];
  const fonts: string[] = [];
  let strokeCalls = 0;
  let arcCalls = 0;

  const ctx = {
    font: '16px sans-serif',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'round',
    lineJoin: 'round',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    letterSpacing: '0px',
    save: () => {},
    restore: () => {},
    clearRect: () => {},
    fillRect: () => {},
    strokeRect: () => {
      strokeCalls += 1;
    },
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    bezierCurveTo: () => {},
    arc: () => {
      arcCalls += 1;
    },
    ellipse: () => {},
    rect: () => {},
    roundRect: () => {},
    clip: () => {},
    setLineDash: () => {},
    fill: () => {},
    stroke: () => {
      strokeCalls += 1;
    },
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    drawImage: () => {},
    fillText: (t: string) => {
      texts.push(String(t));
      fonts.push(ctx.font);
    },
    measureText: (t: string) => ({ width: String(t).length * 7.2 }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
  };

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    texts,
    fonts,
    getStrokeCalls: () => strokeCalls,
    getArcCalls: () => arcCalls,
  };
}

describe('Active Studio Audio Across Templates/Projects/Agent & 1:1 Stage-to-Export Parity', () => {
  it('1. enables mood-tailored soundPack + musicBed across all 6 STARTER_TEMPLATES with audible master mix output', () => {
    expect(STARTER_TEMPLATES.length).toBeGreaterThanOrEqual(9);
    const sprite = buildMockSprite(12000);

    for (const tpl of STARTER_TEMPLATES) {
      expect(tpl.doc.audio.soundPack).not.toBe('silent');
      expect(tpl.doc.audio.musicBed).not.toBe('none');
      expect(tpl.doc.audio.sfxVolume).toBeGreaterThan(0.5);
      expect(tpl.doc.audio.musicVolume).toBeGreaterThan(0.15);

      const events = compileMotionEvents(tpl.doc);
      expect(events.length).toBeGreaterThan(0);

      const mix = renderMasterMixBuffer(tpl.doc, {
        sampleRate: 12000,
        spriteClip: sprite,
      });
      expect(mix.peakLinear).toBeGreaterThan(0.05);
    }
  });

  it('2. preserves deliberate silence on blank, reopened and agent-inspected projects', async () => {
    // A blank project has no mandatory score or SFX pack.
    const blank = await useStudioStore.getState().createBlankProject({ title: 'Audio Ready Project' });
    expect(blank.doc.audio.soundPack).toBe('silent');
    expect(blank.doc.audio.musicBed).toBe('none');

    // Legacy untouched silent project in IndexedDB auto-upgrades on openProject
    const legacySilent = createStarterProjectRecord('editorial-pacing-9x16');
    legacySilent.id = 'legacy-silent-editorial';
    legacySilent.doc = {
      ...legacySilent.doc,
      audio: { ...legacySilent.doc.audio, soundPack: 'silent', musicBed: 'none' },
    };
    legacySilent.opLog = [];
    await saveProject(legacySilent);

    await useStudioStore.getState().openProject('legacy-silent-editorial');
    const upgraded = useStudioStore.getState().activeProject!;
    expect(upgraded.doc.audio.soundPack).toBe('silent');
    expect(upgraded.doc.audio.musicBed).toBe('none');

    // Explicit user mute in opLog is strictly respected on reopen
    useStudioStore.getState().mutateDoc(
      'change_sound_pack',
      'Muted soundPack to silent',
      (d) => ({
        ...d,
        audio: { ...d.audio, soundPack: 'silent', musicBed: 'none' },
      }),
      'user'
    );
    await new Promise((r) => setTimeout(r, 20));
    await useStudioStore.getState().createBlankProject({ title: 'Temp Switch' });
    await useStudioStore.getState().openProject('legacy-silent-editorial');
    expect(useStudioStore.getState().activeProject!.doc.audio.soundPack).toBe('silent');

    // Agent working on a silent project automatically activates sound unless prompt asks for silence
    const transactionId = useStudioStore.getState().beginAgentStageStream()!;
    const liveStreamedDoc = useStudioStore.getState().activeProject!.doc;
    expect(liveStreamedDoc.audio.soundPack).toBe('silent');
    expect(liveStreamedDoc.audio.musicBed).toBe('none');
    const receipt = useStudioStore
      .getState()
      .commitAgentStageStream('openui_patch_stage', 'No creative changes', liveStreamedDoc, transactionId);
    expect(receipt.status).toBe('no-op');

    expect(userPromptRequestsAudioSilence('Make a dramatic 6-beat launch trailer')).toBe(false);
    expect(userPromptRequestsAudioSilence('Please mute the audio and keep no sound')).toBe(true);

    const silentInput = {
      ...legacySilent.doc,
      audio: { ...legacySilent.doc.audio, soundPack: 'silent' as const, musicBed: 'none' as const },
    };
    const coDirActive = runKeylessCoDirectorTurn({
      userPrompt: 'Add a 3D balance scale onto this beat',
      doc: silentInput,
      selectedBeatId: silentInput.beats[0].id,
      hasKey: false,
    });
    expect(coDirActive.actionKind).toBe('none');
    expect(coDirActive.mutatedDoc).toBeUndefined();

    const coDirSilent = ensureActiveDocAudio(silentInput, 'Keep silent audio with no music');
    expect(coDirSilent.audio.soundPack).toBe('silent');
    expect(coDirSilent.audio.musicBed).toBe('none');
  });

  it('3. renders Longest War beats in export engine with 1:1 stage titles, typography, lineEngraving & zero tech placeholders', () => {
    const longestWar = STARTER_TEMPLATES.find((t) => t.id === 'longest-war-335-years')!.doc;

    // Beat 1: OdometerStat + lineEngraving background + mixed-case widgetTitle
    const b1 = createRecordingCanvasCtx();
    renderMotionDocSubframeToCtx({
      ctx: b1.ctx,
      doc: longestWar,
      timeSec: 3.5,
      width: 1920,
      height: 1080,
    });
    expect(b1.texts).toContain('1651 – 1986 Chronicle');
    expect(b1.texts).not.toContain('1651 – 1986 CHRONICLE');
    expect(b1.texts.some((t) => t.includes('335'))).toBe(true);
    expect(b1.texts).toContain('0 combat casualties');
    expect(
      b1.fonts.some((f) => f.includes('Instrument Serif') || f.includes('Inter Variable'))
    ).toBe(true);
    expect(b1.getStrokeCalls()).toBeGreaterThan(25); // 28 wavy lineEngraving strokes + card border

    // Beat 2: ProcessFlow with circular numbered badges (1, 2, 3) + header
    const b2Start = longestWar.beats[0].durationSec + 3.2;
    const b2 = createRecordingCanvasCtx();
    renderMotionDocSubframeToCtx({
      ctx: b2.ctx,
      doc: longestWar,
      timeSec: b2Start,
      width: 1920,
      height: 1080,
    });
    expect(b2.texts).toContain('Western Approaches');
    expect(b2.texts).toContain('March 1651');
    expect(b2.texts).toContain('1');
    expect(b2.texts).toContain('2');
    expect(b2.texts).toContain('3');
    expect(b2.texts.join(' ')).toContain('Royalist');

    // Beat 3: FocusSpotlight with gold callout + 3 naval chips
    const b3Start = longestWar.beats.slice(0, 2).reduce((a, b) => a + b.durationSec, 0) + 3.0;
    const b3 = createRecordingCanvasCtx();
    renderMotionDocSubframeToCtx({
      ctx: b3.ctx,
      doc: longestWar,
      timeSec: b3Start,
      width: 1920,
      height: 1080,
    });
    expect(b3.texts.join(' ')).toContain('March 30, 1651');
    expect(b3.texts).toContain('12 Dutch Warships');
    expect(b3.texts).toContain('Target: Scilly Only');

    // Beat 7: ChatSequence renders real 1985 Diplomatic Correspondence (ZERO leaked tech placeholder!)
    const b7Start = longestWar.beats.slice(0, 6).reduce((a, b) => a + b.durationSec, 0) + 3.5;
    const b7 = createRecordingCanvasCtx();
    renderMotionDocSubframeToCtx({
      ctx: b7.ctx,
      doc: longestWar,
      timeSec: b7Start,
      width: 1920,
      height: 1080,
    });
    const joinedB7 = b7.texts.join(' ');
    expect(joinedB7).toContain('Roy Duncan:');
    expect(joinedB7).toContain('Dutch Embassy:');
    expect(joinedB7).not.toContain('Does this ship with real physics?');
    expect(joinedB7).not.toContain('cubic solver');

    // Beat 8: DeviceFrameCard renders archive URL pill + treaty chips
    const b8Start = longestWar.beats.slice(0, 7).reduce((a, b) => a + b.durationSec, 0) + 3.2;
    const b8 = createRecordingCanvasCtx();
    renderMotionDocSubframeToCtx({
      ctx: b8.ctx,
      doc: longestWar,
      timeSec: b8Start,
      width: 1920,
      height: 1080,
    });
    expect(b8.texts).toContain('archive.scilly-hague.1986');
    expect(b8.texts.join(' ')).toContain('Peace Restored');
    expect(b8.texts).toContain('Signed & Sealed');

    // Beat 5: TimelineKeyframes renders year badges 1651, 1815, 1945, 1985 + footer
    const b5Start = longestWar.beats.slice(0, 4).reduce((a, b) => a + b.durationSec, 0) + 3.2;
    const b5 = createRecordingCanvasCtx();
    renderMotionDocSubframeToCtx({
      ctx: b5.ctx,
      doc: longestWar,
      timeSec: b5Start,
      width: 1920,
      height: 1080,
    });
    expect(b5.texts).toContain('1651');
    expect(b5.texts).toContain('1815');
    expect(b5.texts).toContain('1985');
    expect(b5.texts).toContain('13 Generations');
  });

  it('4. migrates legacy ChatSequence primaryText/secondaryText and rasterizes all 20 CardWidgetKinds cleanly', () => {
    const legacyDoc = normalizeMotionDoc(
      motionDocSchema.parse({
        title: 'Legacy Chat Doc',
        beats: [
          {
            id: 'b-chat',
            role: 'mechanism',
            durationSec: 4,
            layers: [
              {
                id: 'l-chat',
                kind: 'widget',
                name: 'Chat',
                widgetKind: 'ChatSequence',
                widgetData: {
                  primaryText: 'Historian: Are we still formally at war?',
                  secondaryText: 'Embassy: Confirmed in the royal archives.',
                  items: [],
                  values: [],
                },
              },
            ],
          },
        ],
      })
    );
    expect(legacyDoc.beats[0].layers[0].widgetData?.items).toEqual([
      'Historian: Are we still formally at war?',
      'Embassy: Confirmed in the royal archives.',
    ]);

    for (const wk of cardWidgetKindSchema.options) {
      if (wk === 'none') continue;
      const doc = motionDocSchema.parse({
        title: `Widget Test ${wk}`,
        beats: [
          {
            id: `b-${wk}`,
            role: 'mechanism',
            durationSec: 4,
            layers: [
              {
                id: `l-${wk}`,
                kind: 'widget',
                name: wk,
                widgetKind: wk,
                widgetTitle: `${wk} Card`,
                x: 50,
                y: 50,
                widthPct: 68,
              },
            ],
          },
        ],
      });
      const rec = createRecordingCanvasCtx();
      renderMotionDocSubframeToCtx({
        ctx: rec.ctx,
        doc,
        timeSec: 2.5,
        width: 1280,
        height: 720,
      });
      expect(rec.texts).toContain(`${wk} Card`);
    }
  });

  it('5. export paints a CountdownTimer that borrows across time units', () => {
    const doc = motionDocSchema.parse({
      id: 'countdown-export-doc',
      title: 'Countdown export',
      renderMode: '2dMinimal',
      format: { aspectRatio: '1:1' },
      typography: {},
      background: {},
      brandKit: {},
      audio: {},
      beats: [{
        id: 'deadline',
        role: 'cta',
        durationSec: 5,
        displayName: 'Deadline',
        layers: [
          stageLayerSchema.parse({
            id: 'countdown',
            kind: 'widget',
            name: 'CountdownTimer',
            widgetKind: 'CountdownTimer',
            widgetData: {
              primaryText: 'Registration closes in',
              secondaryText: '15 DEC 2026',
              items: [],
              values: [0, 0, 1, 30],
            },
            x: 50,
            y: 50,
            widthPct: 80,
          }),
        ],
      }],
    });
    const rec = createRecordingCanvasCtx();
    renderMotionDocSubframeToCtx({ ctx: rec.ctx, doc, timeSec: 2, width: 1080, height: 1080 });
    expect(rec.texts).toContain('Registration closes in');
    expect(rec.texts).toContain('15 DEC 2026');
    expect(rec.texts).toContain('01');
    expect(rec.texts).toContain('28');
    expect(rec.texts).toContain('MIN');
    expect(rec.texts).toContain('SEC');
  });
});
