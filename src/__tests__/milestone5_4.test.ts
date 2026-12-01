import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { resolveCuratedCc0MusicLoop } from '../audio/openverseAudioClient';
import { renderBpmMusicStem } from '../audio/musicAndMixEngine';
import { buildSceneAwarenessSnapshot } from '../ai/coDirectorBrain';
import { compileOpenUILangToDoc, docToOpenUILang } from '../openui/motionStageLibrary';
import { estimateLayerBoxPct } from '../ops/lintMotionDoc';
import { ChatMarkdown } from '../rail/ChatMarkdown';
import {
  captureBeatStageVisionSnapshot,
  isVisionCapableModel,
  markEndpointTextOnly,
} from '../stage/captureStageSnapshot';
import { evaluateLayerEasingCurve } from '../stage/physics';
import { motionDocSchema, musicBedSchema, stageMoodSchema, type MotionDoc } from '../types/motionDoc';

function makeBlankDoc(title = 'Milestone 5.4 Test'): MotionDoc {
  return motionDocSchema.parse({
    title,
    beats: [{ id: 'b1', role: 'hook', durationSec: 3.0, layers: [] }],
  });
}

describe('Milestone 5.4 — Audio Independence & Transitions, Universal Motion + Marquee, Chat Tables, Vision & Anti-Crowding', () => {
  it('1. decouples musicBed from stageMood and maps all 8 music presets to 8 distinct CC0 URLs', () => {
    const presetOptions = musicBedSchema.options.filter((p) => p !== 'none');
    expect(presetOptions.length).toBe(8);

    const urls = presetOptions.map((preset) => {
      const hit = resolveCuratedCc0MusicLoop(preset);
      expect(hit).not.toBeNull();
      return hit!.url;
    });
    expect(new Set(urls).size).toBe(8);

    // Changing stageMood across all 12 moods NEVER switches the warmPulse audio URL
    const baselineUrl = resolveCuratedCc0MusicLoop('warmPulse')!.url;
    for (const mood of stageMoodSchema.options) {
      expect(resolveCuratedCc0MusicLoop('warmPulse', mood)!.url).toBe(baselineUrl);
    }
  });

  it('2. applies configurable musicFadeInSec, musicFadeOutSec, fadeCurve, and beatTransitionStyle envelopes', () => {
    const base = makeBlankDoc('Music Transitions Test');
    const doc: MotionDoc = {
      ...base,
      audio: {
        ...base.audio,
        musicBed: 'warmPulse',
        musicVolume: 0.8,
        musicFadeInSec: 1.2,
        musicFadeOutSec: 1.5,
        musicFadeCurve: 'sCurve',
        beatTransitionStyle: 'subtleDip',
      },
      beats: [
        { ...base.beats[0], id: 'b1', durationSec: 3.0 },
        { ...base.beats[0], id: 'b2', durationSec: 3.0 },
      ],
    };

    const sr = 8000;
    const totalSamples = 6 * sr;
    const voEnv = new Float32Array(totalSamples);
    const fakeLoop = new Float32Array(sr * 2).fill(0.5);
    const { left: stem } = renderBpmMusicStem(doc, totalSamples, sr, voEnv, fakeLoop, fakeLoop, sr);

    // Starts silent at sample 0 and fades smoothly in over 1.2s
    expect(Math.abs(stem[0])).toBeLessThan(0.001);
    const midFadeIn = Math.abs(stem[Math.floor(0.6 * sr)]);
    const steadyMidBeat1 = Math.abs(stem[Math.floor(2.0 * sr)]);
    expect(midFadeIn).toBeGreaterThan(0.02);
    expect(steadyMidBeat1).toBeGreaterThan(midFadeIn * 1.4);

    // Subtle transition dip around beat cut t=3.0s compared to steady mid-beat
    const atCut = Math.abs(stem[Math.floor(3.0 * sr)]);
    expect(atCut).toBeLessThan(steadyMidBeat1 * 0.9);

    // Ends near zero at t=6.0s from 1.5s fade-out
    expect(Math.abs(stem[stem.length - 1])).toBeLessThan(0.005);
  });

  it('3. compiles OpenUI AudioMix search/fade directives while preserving custom Openverse tracks on background-only edits', () => {
    const base = makeBlankDoc('Audio OpenUI');
    const withCustomTrack: MotionDoc = {
      ...base,
      audio: {
        ...base.audio,
        soundPack: 'warmTactile',
        musicBed: 'warmPulse',
        openverseMusicUrl: 'https://cdn.freesound.org/previews/999/custom_user_pick.mp3',
        openverseMusicTitle: 'Custom User Synth',
      },
    };

    // Background-only StageConfig patch must NOT wipe openverseMusicUrl or switch musicBed!
    const bgOnlyPatch = compileOpenUILangToDoc({
      rawModelOutput: `cfg = StageConfig("9:16", "hybridCinema", "alabasterGrid", "grid", "dotMatrixMargin", "swissKinetic", "warmTactile", 110, false, "softboxCyclorama", "brand", true, "warmPulse", 0)`,
      baseDoc: withCustomTrack,
      isPatch: true,
    });
    expect(bgOnlyPatch.ok).toBe(true);
    expect(bgOnlyPatch.doc!.background.stageMood).toBe('alabasterGrid');
    expect(bgOnlyPatch.doc!.audio.musicBed).toBe('warmPulse');
    expect(bgOnlyPatch.doc!.audio.openverseMusicUrl).toBe(
      'https://cdn.freesound.org/previews/999/custom_user_pick.mp3'
    );

    // Explicit AudioMix patch updates fade settings + live CC0 search query!
    const audioPatch = compileOpenUILangToDoc({
      rawModelOutput: `audio = AudioMix("cleanGlass", "electricChill", "ambient synth pad", "soft air whoosh", 1.4, 2.2, "cinematicSwell", "riserSwell")`,
      baseDoc: withCustomTrack,
      isPatch: true,
    });
    expect(audioPatch.ok).toBe(true);
    expect(audioPatch.doc!.audio.soundPack).toBe('cleanGlass');
    expect(audioPatch.doc!.audio.musicBed).toBe('electricChill');
    expect(audioPatch.doc!.audio.musicSearchQuery).toBe('ambient synth pad');
    expect(audioPatch.doc!.audio.sfxSearchQuery).toBe('soft air whoosh');
    expect(audioPatch.doc!.audio.musicFadeInSec).toBeCloseTo(1.4, 2);
    expect(audioPatch.doc!.audio.musicFadeOutSec).toBeCloseTo(2.2, 2);
    expect(audioPatch.doc!.audio.musicFadeCurve).toBe('cinematicSwell');
    expect(audioPatch.doc!.audio.beatTransitionStyle).toBe('riserSwell');
  });

  it('4. evaluates all 9 studio easing/bounce curves and round-trips per-layer motion + Marquee ticker in OpenUI', () => {
    expect(evaluateLayerEasingCurve('linear', 0.275, 0.55)).toBeCloseTo(0.5, 3);
    expect(evaluateLayerEasingCurve('easeIn', 0.275, 0.55)).toBeLessThan(0.25);
    expect(evaluateLayerEasingCurve('easeOut', 0.275, 0.55)).toBeGreaterThan(0.75);
    expect(evaluateLayerEasingCurve('springBouncy', 0.24, 0.55)).toBeGreaterThan(1.0);
    expect(evaluateLayerEasingCurve('overshootSnap', 0.36, 0.55)).toBeGreaterThan(1.0);
    expect(evaluateLayerEasingCurve('elasticBounce', 0.09, 0.55)).toBeGreaterThan(1.0);

    const base = makeBlankDoc('Marquee Test');
    const marqueeCompile = compileOpenUILangToDoc({
      rawModelOutput: [
        `l1_1 = TextLayer("BREAKING STUDIO MOTION ENGINE · ZERO LATENCY · 60FPS", "monoLabel", 50, 86, 88, "center", 3.2, "accent", "marqueeScroll", 0, 700, "", "springBouncy", "marqueeLeft", "blurDissolveOut", 0.75, 1.4)`,
        `b1 = Beat("hook", 3.5, [l1_1], "blurCrossfade", c1, "")`,
      ].join('\n'),
      baseDoc: base,
      isPatch: true,
    });

    expect(marqueeCompile.ok).toBe(true);
    const lyr = marqueeCompile.doc!.beats[0].layers[0];
    expect(lyr.entrance).toBe('marqueeScroll');
    expect(lyr.easing).toBe('springBouncy');
    expect(lyr.loopMotion).toBe('marqueeLeft');
    expect(lyr.exitAnimation).toBe('blurDissolveOut');
    expect(lyr.entranceDurationSec).toBeCloseTo(0.75, 2);
    expect(lyr.loopSpeed).toBeCloseTo(1.4, 2);

    const serialized = docToOpenUILang(marqueeCompile.doc!);
    expect(serialized).toContain('marqueeScroll');
    expect(serialized).toContain('marqueeLeft');
    expect(serialized).toContain('blurDissolveOut');
    expect(compileOpenUILangToDoc({ rawModelOutput: serialized, baseDoc: marqueeCompile.doc! }).doc!.beats[0].layers[0]).toEqual(lyr);
  });

  it('5. renders Markdown pipe tables cleanly in ChatMarkdown with column alignment and inline bold/code', () => {
    const md = [
      'Here is a breakdown of your scene:',
      '',
      '| Track | Mode | Peak Level |',
      '| :--- | :---: | ---: |',
      '| **Voiceover** | `Active` | -3.0 dB |',
      '| Music Bed | Ducked | -11.0 dB |',
    ].join('\n');

    const { container } = render(React.createElement(ChatMarkdown, { text: md }));
    const table = container.querySelector('table');
    expect(table).not.toBeNull();

    const headers = Array.from(container.querySelectorAll('th'));
    expect(headers.map((h) => h.textContent)).toEqual(['Track', 'Mode', 'Peak Level']);
    expect((headers[0] as HTMLElement).style.textAlign).toBe('left');
    expect((headers[1] as HTMLElement).style.textAlign).toBe('center');
    expect((headers[2] as HTMLElement).style.textAlign).toBe('right');

    const cells = Array.from(container.querySelectorAll('td'));
    expect(cells.length).toBe(6);
    expect(container.querySelector('td strong')?.textContent).toBe('Voiceover');
    expect(container.querySelector('td code')?.textContent).toBe('Active');
    expect(container.textContent).not.toContain(':---');
  });

  it('6. detects/overrides visual capability and reports 9:16 crowding without rewriting artwork', async () => {
    expect(isVisionCapableModel('openai', 'gpt-4o')).toBe(true);
    expect(isVisionCapableModel('anthropic', 'claude-sonnet-4-20250514')).toBe(true);
    expect(isVisionCapableModel('gemini', 'gemini-2.5-pro')).toBe(true);
    expect(isVisionCapableModel('moonshot', 'kimi-k2.5')).toBe(true);
    expect(isVisionCapableModel('deepseek', 'deepseek-reasoner')).toBe(false);
    expect(isVisionCapableModel('nvidia', 'nvidia/llama-3.3-nemotron-super-49b-v1')).toBe(false);

    markEndpointTextOnly('openrouter', 'custom/mock-vl');
    expect(isVisionCapableModel('openrouter', 'custom/mock-vl')).toBe(false);

    // Crowded 9:16 4-layer beat (Headline 6.6mu + Subtitle 3.6mu + 3D scale 1.18 + Widget)
    const base = makeBlankDoc('Crowded 9:16');
    const crowdedCompile = compileOpenUILangToDoc({
      rawModelOutput: [
        `cfg = StageConfig("9:16", "hybridCinema", "obsidianInk", "shader", "volumetricGodRays", "geometricModern", "silent", 110, false)`,
        `c1 = CameraShot("frontClean", 0, 0, 0, 1, 0)`,
        `l1_1 = TextLayer("AI Co-Director *Motion Engine*", "hero", 50, 22, 86, "center", 6.6, "primary", "wordBlurRise")`,
        `l1_2 = TextLayer("Build, choreograph, and ship cinema-grade motion reels in seconds with live 3D physics.", "subtitle", 50, 32, 84, "center", 3.6, "secondary", "wordBlurRise")`,
        `l1_3 = VectorLayer("circle", "", 50, 48, 62, "#23B5D3", "", "#FFFFFF", 2)`,
        `l1_4 = WidgetLayer("ProcessFlow", "Pipeline", "3 Stages", "Live", ["Prompt", "Choreograph", "Export"], [33, 66, 100], 50, 68, 84, "slideUp")`,
        `b1 = Beat("mechanism", 3.8, [l1_1, l1_2, l1_3, l1_4], "blurCrossfade", c1, "")`,
        `root = MotionVideo("Crowded Test", cfg, [b1])`,
      ].join('\n'),
      baseDoc: base,
      isPatch: false,
    });

    expect(crowdedCompile.ok).toBe(true);
    const healedBeat = crowdedCompile.doc!.beats[0];
    // A technical advisory does not claim to fix an intentional artistic layout.
    const subLayer = healedBeat.layers.find((l) => l.textRole === 'subtitle')!;
    expect(subLayer.fontSizeMu).toBe(3.6);
    expect(healedBeat.layers.find((l) => l.kind === 'vector')!.y).toBe(48);
    expect(crowdedCompile.qa!.checks.some((check) => check.id.startsWith('overlap-'))).toBe(true);
    expect(estimateLayerBoxPct(subLayer, '9:16').widthPct).toBeGreaterThan(0);

    // Scene awareness snapshot exposes exact [x:..%, y:..%] boxes to the AI
    const snapshot = buildSceneAwarenessSnapshot(crowdedCompile.doc!, healedBeat.id, null);
    expect(JSON.parse(snapshot).beats[0].layers[0].bounds).toBeTruthy();
    expect(JSON.parse(snapshot).project.audio).toBeTruthy();

    // Vision snapshot helper safely runs in jsdom without throwing
    await expect(captureBeatStageVisionSnapshot(crowdedCompile.doc!, healedBeat.id)).resolves.toBeNull();
  });
});
