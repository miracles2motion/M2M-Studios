import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createBlankProjectRecord } from '../data/starterProjects';
import { compileOpenUILangToDoc } from '../openui/motionStageLibrary';
import { resolveAccessibleStagePalette, resolveBeatEffectiveDoc } from '../stage/stageContrast';
import { transformDocAspectRatio } from '../ops/aspectTransform';
import { useStudioStore } from '../store/studioStore';
import { layerEntranceSchema, layerExitSchema } from '../types/motionDoc';

describe('Milestone 5.5 — Reopen Audio Fix, Live Motion Preview, Kinetic Text, Beat Props, 16:9 Adaptive Reflow & Stagger', () => {
  it('1. preserves AI-enabled soundPack ("cleanGlass" via openui_patch_stage) across leaving and reopening a project', async () => {
    const store = useStudioStore.getState();
    const proj = await store.createBlankProject({ title: 'API Keys Security Reel' });

    // Simulate AI Co-Director enabling soundPack via openui_patch_stage (no manual sound_pack opLog entry!)
    store.mutateDoc(
      'openui_patch_stage',
      'Enabled cleanGlass sound effects via AI Co-Director',
      (d) => ({
        ...d,
        audio: {
          ...d.audio,
          soundPack: 'cleanGlass',
          musicBed: 'warmPulse',
        },
      }),
      'agent'
    );

    expect(useStudioStore.getState().activeProject?.doc.audio.soundPack).toBe('cleanGlass');

    // Leave to another project, then reopen the original project
    const second = await useStudioStore.getState().createBlankProject({ title: 'Second Studio Project' });
    expect(second.doc.audio.soundPack).toBe('silent');

    const reopened = await useStudioStore.getState().openProject(proj.id);
    expect(reopened).toBe(true);
    expect(useStudioStore.getState().activeProject?.doc.audio.soundPack).toBe('cleanGlass');
    expect(useStudioStore.getState().activeProject?.doc.audio.musicBed).toBe('warmPulse');
  });

  it('2. triggers live real-time motionPreview automatically when editing layer animation or exit props', async () => {
    await useStudioStore.getState().createNewProject('editorial-pacing-9x16');
    const store = useStudioStore.getState();
    const beat0 = store.activeProject!.doc.beats[0];
    const layer0 = beat0.layers[0];

    store.selectBeat(beat0.id);
    store.selectLayer(layer0.id);
    store.seekTo(1.4);

    // Changing entrance to slideRight triggers an entrance preview window starting at beat start
    useStudioStore.getState().updateSelectedLayer('Changed entrance to slideRight', {
      entrance: 'slideRight',
    });
    const previewIn = useStudioStore.getState().motionPreview;
    expect(previewIn).not.toBeNull();
    expect(previewIn!.startSec).toBe(0);
    expect(previewIn!.endSec).toBeGreaterThan(previewIn!.startSec);
    const expectedReturnSec = previewIn!.returnSec;

    // Clearing preview restores the beat's resting pose timestamp
    useStudioStore.getState().clearMotionPreview();
    expect(useStudioStore.getState().motionPreview).toBeNull();
    expect(useStudioStore.getState().currentTimeSec).toBe(expectedReturnSec);

    // Changing exitAnimation triggers an exit preview window near the end of the beat
    useStudioStore.getState().updateSelectedLayer('Changed exit to zoomPopOut', {
      exitAnimation: 'zoomPopOut',
    });
    const previewOut = useStudioStore.getState().motionPreview;
    expect(previewOut).not.toBeNull();
    expect(previewOut!.startSec).toBeGreaterThan(0.5);
  });

  it('3. supports 5 kinetic text entrances (typewriter, wordStagger, letterWave, scrambleDecode, highlightSweep) & zoomPopOut exit', () => {
    for (const ent of [
      'typewriter',
      'wordStagger',
      'letterWave',
      'scrambleDecode',
      'highlightSweep',
    ] as const) {
      expect(layerEntranceSchema.options).toContain(ent);
    }
    expect(layerExitSchema.options).toContain('zoomPopOut');

    const baseDoc = createBlankProjectRecord().doc;
    const compiled = compileOpenUILangToDoc({
      baseDoc,
      isPatch: false,
      rawModelOutput: [
        'cfg = StageConfig("9:16", "2.5dSpatial", "obsidianInk", "grid", "swissHairlineGrid", "swissKinetic", "silent", 110, false)',
        'c1 = CameraShot("frontClean", 0, 0, 0, 1.0, 0.14)',
        'l1 = TextLayer("API Keys *Secured*", "hero", 50, 24, 84, "center", 5.8, "primary", "typewriter", 0, 800, "", "auto", "none", "zoomPopOut", 0.75, 1)',
        'l2 = TextLayer("Zero secrets leaked in browser bundles", "subtitle", 50, 44, 80, "center", 2.4, "secondary", "wordStagger")',
        'b1 = Beat("hook", 3.4, [l1, l2], "magicMoveMorph", c1, "", "key-card", "staggerCascade", "blurDissolveOut", "editorialIvory")',
        'root = MotionVideo("Kinetic Test", cfg, [b1])',
      ].join('\n'),
    });

    expect(compiled.ok).toBe(true);
    const beat = compiled.doc!.beats[0];
    expect(beat.layers[0].entrance).toBe('typewriter');
    expect(beat.layers[0].exitAnimation).toBe('zoomPopOut');
    expect(beat.layers[1].entrance).toBe('wordStagger');
    expect(beat.morphId).toBe('key-card');
    expect(beat.childExit).toBe('blurDissolveOut');
    expect(beat.backgroundOverride?.enabled).toBe(true);
    expect(beat.backgroundOverride?.stageMood).toBe('editorialIvory');
  });

  it('4. keeps Beat Properties selected (selectedLayerId === null) during beat edits and resolves per-beat background contrast', async () => {
    await useStudioStore.getState().createNewProject('editorial-pacing-9x16');
    const beat0 = useStudioStore.getState().activeProject!.doc.beats[0];

    // Selecting a beat opens Beat Properties (selectedLayerId === null, inspectorTab === 'properties')
    useStudioStore.getState().selectBeat(beat0.id);
    expect(useStudioStore.getState().selectedLayerId).toBeNull();
    expect(useStudioStore.getState().inspectorTab).toBe('properties');

    // Editing beat-level properties via mutateDoc must NOT kick the user out into layer[0]!
    useStudioStore.getState().mutateDoc('update_beat', 'Set custom beat background', (draft) => ({
      ...draft,
      beats: draft.beats.map((b) =>
        b.id === beat0.id
          ? {
              ...b,
              childExit: 'fadeOut',
              backgroundOverride: {
                enabled: true,
                stageMood: 'obsidianInk',
                family: 'shader',
                preset: 'volumetricGodRays',
              },
            }
          : b
      ),
    }));
    expect(useStudioStore.getState().selectedLayerId).toBeNull();

    const updatedDoc = useStudioStore.getState().activeProject!.doc;
    const updatedBeat0 = updatedDoc.beats[0];
    const updatedBeat1 = updatedDoc.beats[1];

    const effective0 = resolveBeatEffectiveDoc(updatedDoc, updatedBeat0);
    expect(effective0.background.stageMood).toBe('obsidianInk');
    expect(effective0.background.preset).toBe('volumetricGodRays');

    const pal0 = resolveAccessibleStagePalette(updatedDoc, updatedBeat0);
    const pal1 = resolveAccessibleStagePalette(updatedDoc, updatedBeat1);
    expect(pal0.isDarkStage).toBe(true);
    expect(pal0.bgBaseHex).not.toBe(pal1.bgBaseHex);
  });

  it('5. reflows 3-layer & 4-layer vertical 9:16 beats cleanly to 16:9 widescreen (2-col split & 2-up cards) and back', async () => {
    const baseDoc = createBlankProjectRecord().doc;
    const compiled = compileOpenUILangToDoc({
      baseDoc,
      isPatch: false,
      rawModelOutput: [
        'cfg = StageConfig("9:16", "2.5dSpatial", "obsidianInk", "grid", "swissHairlineGrid", "swissKinetic", "cleanGlass", 110, false)',
        'c1 = CameraShot("frontClean", 0, 0, 0, 1.0, 0.14)',
        'l1_1 = TextLayer("Get Your *API Key*", "hero", 50, 20, 84, "center", 5.4, "primary", "wordBlurRise")',
        'l1_2 = TextLayer("Generate a Gemini key in Google AI Studio in seconds.", "subtitle", 50, 36, 82, "center", 2.4, "secondary", "wordBlurRise")',
        'l1_3 = WidgetLayer("ProcessFlow", "Setup", "3 Quick Steps", "60 sec", ["Open AI Studio", "Create Key", "Paste & Save"], [1, 2, 3], 50, 68, 82, "slideUp")',
        'b1 = Beat("hook", 3.4, [l1_1, l1_2, l1_3], "blurCrossfade", c1, "")',
        'l2_1 = TextLayer("Zero *Server* Leaks", "title", 50, 16, 84, "center", 5.0, "primary", "wordBlurRise")',
        'l2_2 = TextLayer("Keys stay local in browser storage with direct HTTPS streaming.", "subtitle", 50, 30, 82, "center", 2.35, "secondary", "wordBlurRise")',
        'l2_3 = WidgetLayer("LockSecurity", "Vault", "Local AES Vault", "Encrypted", ["Browser Only", "Zero DB"], [100, 100], 50, 54, 82, "popSpring")',
        'l2_4 = WidgetLayer("SparklineTrend", "Latency", "Direct Stream", "42ms", ["TTFT", "60fps"], [22, 48, 76, 94], 50, 80, 82, "slideUp")',
        'b2 = Beat("mechanism", 3.6, [l2_1, l2_2, l2_3, l2_4], "blurCrossfade", c1, "")',
        'root = MotionVideo("API Security", cfg, [b1, b2])',
      ].join('\n'),
    });

    expect(compiled.ok).toBe(true);
    // Progressive multi-widget stagger delays (not identical 0.16s!)
    const rawB2 = compiled.doc!.beats[1];
    expect(rawB2.layers[3].delaySec).toBeGreaterThan(rawB2.layers[2].delaySec);

    const proj = await useStudioStore.getState().createBlankProject({ title: 'Reflow Test' });
    useStudioStore.getState().mutateDoc('load', 'Load 2-beat doc', () => compiled.doc!);
    expect(proj.id).toBeTruthy();

    // Creation reflow engine 9:16 -> 16:9 (exercised directly: orientation is
    // stamped at creation and the editor exposes no switch action).
    useStudioStore.getState().mutateDoc('test_creation_reflow', 'Creation reflow to 16:9', (d) => transformDocAspectRatio(d, '16:9'));
    const wideDoc = useStudioStore.getState().activeProject!.doc;

    // Beat 1 (2 text + 1 widget) -> Left copy column (x=28) + Right widget column (x=74)
    expect(wideDoc.beats[0].layers[0].x).toBeLessThan(35);
    expect(wideDoc.beats[0].layers[1].x).toBeLessThan(35);
    expect(wideDoc.beats[0].layers[2].x).toBeGreaterThan(68);

    // Beat 2 (2 text + 2 widgets) -> Top header + side-by-side 2-up cards (x=27 & x=73)
    expect(wideDoc.beats[1].layers[2].x).toBe(27);
    expect(wideDoc.beats[1].layers[3].x).toBe(73);
    expect(wideDoc.beats[1].layers[2].y).toBe(wideDoc.beats[1].layers[3].y);

    // Reflow back 16:9 -> 9:16 -> clean centered vertical stack
    useStudioStore.getState().mutateDoc('test_creation_reflow', 'Creation reflow to 9:16', (d) => transformDocAspectRatio(d, '9:16'));
    const tallDoc = useStudioStore.getState().activeProject!.doc;
    expect(tallDoc.beats[0].layers[2].x).toBe(50);
    expect(tallDoc.beats[1].layers[2].x).toBe(50);
    expect(tallDoc.beats[1].layers[3].x).toBe(50);
    expect(tallDoc.beats[1].layers[3].y).toBeGreaterThan(tallDoc.beats[1].layers[2].y);
  });

  it('6. toggles Beat Choreography Timing cleanly between All at Once (0s) and One at a Time (cascading delays)', async () => {
    await useStudioStore.getState().createNewProject('editorial-pacing-9x16');
    const store = useStudioStore.getState();
    store.selectBeat(store.activeProject!.doc.beats[1].id);

    // Add a 3rd layer so we verify 3-element sequencing
    store.addLayerToSelectedBeat({
      kind: 'widget',
      widgetKind: 'LockSecurity',
      name: 'Vault Card',
    });

    // All at Once -> every layer delaySec === 0
    useStudioStore.getState().applyBeatChoreographyStagger('simultaneous');
    const simBeat = useStudioStore.getState().activeProject!.doc.beats[1];
    expect(simBeat.staggerMode).toBe('simultaneous');
    expect(simBeat.layers.every((l) => l.delaySec === 0)).toBe(true);

    // One at a Time (0.25s step) -> [0, 0.25, 0.5]
    useStudioStore.getState().applyBeatChoreographyStagger('staggerCascade', 0.25);
    const casBeat = useStudioStore.getState().activeProject!.doc.beats[1];
    expect(casBeat.staggerMode).toBe('staggerCascade');
    expect(casBeat.layers.map((l) => l.delaySec)).toEqual([0, 0.25, 0.5]);
  });
});
