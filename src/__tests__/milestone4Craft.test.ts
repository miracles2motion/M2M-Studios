import { describe, expect, it } from 'vitest';
import { computeAudioBandEnvelopes, sampleAudioEnvelope } from '../audio/audioEnvelope';
import { registerDecodedAudioMix, resolveAudioLevelForLayer } from '../audio/audioReactiveLevels';
import { createBlankProjectRecord } from '../data/starterProjects';
import { evaluateMotionLayer } from '../stage/motionEvaluator';
import {
  autoLayoutShrinkReport,
  motionDocSchema,
  resolveAutoLayoutDoc,
  stageLayerSchema,
  type StageLayer,
} from '../types/motionDoc';
import { useStudioStore } from '../store/studioStore';

describe('Milestone 4 — Audio Reactivity, Timeline, Auto-Layout & Store Craft', () => {
  it('computes 3-band envelopes (full, bass, transient) and resolves per-layer band levels', () => {
    const sampleRate = 48000;
    const totalSamples = sampleRate * 2;
    const lowBassSignal = new Float32Array(totalSamples);
    // 0.0-1.0s: 80 Hz sub-bass sine; 1.0-2.0s: sharp 4 kHz transient burst at 1.2s
    for (let i = 0; i < sampleRate; i++) {
      lowBassSignal[i] = 0.6 * Math.sin((2 * Math.PI * 80 * i) / sampleRate);
    }
    for (let i = Math.floor(1.2 * sampleRate); i < Math.floor(1.25 * sampleRate); i++) {
      lowBassSignal[i] = 0.9 * Math.sin((2 * Math.PI * 4000 * i) / sampleRate);
    }

    const bands = computeAudioBandEnvelopes(lowBassSignal, sampleRate);
    const bassAtHalf = sampleAudioEnvelope(bands.bass, 0.5);
    const bassAtBurst = sampleAudioEnvelope(bands.bass, 1.22);
    const transientAtBurst = sampleAudioEnvelope(bands.transient, 1.22);

    expect(bassAtHalf).toBeGreaterThan(bassAtBurst);
    expect(transientAtBurst).toBeGreaterThan(0.15);

    const bassLayer = stageLayerSchema.parse({
      id: 'lyr-bass',
      kind: 'shape',
      name: 'Bass',
      audioReactive: { amount: 0.5, band: 'bass', targetChannel: 'scale' },
    });
    const transientLayer = stageLayerSchema.parse({
      id: 'lyr-trans',
      kind: 'shape',
      name: 'Transient',
      audioReactive: { amount: 0.5, band: 'transient', targetChannel: 'opacity' },
    });
    const doc = motionDocSchema.parse({
      title: 'M4 Audio Band Test',
      beats: [{ id: 'b1', layers: [bassLayer, transientLayer] }],
    });

    registerDecodedAudioMix(doc, lowBassSignal, lowBassSignal, sampleRate);
    expect(resolveAudioLevelForLayer(doc, 0.5, bassLayer)).toBeGreaterThan(0.1);
    expect(resolveAudioLevelForLayer(doc, 1.22, transientLayer)).toBeGreaterThan(0.1);
  });

  it('evaluates all 5 audioReactive targetChannels (scale, y, opacity, rotationDeg, vectorStrokeWidth)', () => {
    const channels = ['scale', 'y', 'opacity', 'rotationDeg', 'vectorStrokeWidth'] as const;
    const baseCommon = {
      id: 'lyr-ch',
      kind: 'vector' as const,
      name: 'Vector',
      x: 50,
      y: 50,
      scale: 1,
      opacity: 0.5,
      rotationDeg: 0,
      vectorStrokeWidth: 2,
      vectorPathData: 'M 10 10 L 90 90',
    };

    for (const targetChannel of channels) {
      const layer = stageLayerSchema.parse({
        ...baseCommon,
        audioReactive: { amount: 0.5, band: 'full', targetChannel },
      });
      const quiet = evaluateMotionLayer(layer, 0.5, [layer], new Set(), 16 / 9, 0.1);
      const loud = evaluateMotionLayer(layer, 0.5, [layer], new Set(), 16 / 9, 0.9);

      if (targetChannel === 'scale') expect(loud.scale).toBeGreaterThan(quiet.scale);
      if (targetChannel === 'y') expect(loud.y).toBeLessThan(quiet.y);
      if (targetChannel === 'opacity') expect(loud.opacity).toBeGreaterThan(quiet.opacity);
      if (targetChannel === 'rotationDeg') expect(loud.rotationDeg).toBeGreaterThan(quiet.rotationDeg);
      if (targetChannel === 'vectorStrokeWidth') {
        expect(loud.vectorStrokeWidth ?? 2).toBeGreaterThan(quiet.vectorStrokeWidth ?? 2);
      }
    }
  });

  it('scales child heightScale proportionally in resolveAutoLayoutDoc and clears stale layoutShrunk on empty containers', () => {
    const container = stageLayerSchema.parse({
      id: 'box',
      kind: 'shape',
      name: 'Card',
      x: 50,
      y: 50,
      widthPct: 30,
      heightScale: 1,
      autoLayout: { mode: 'column', gapPct: 2, paddingPct: 4, align: 'center', wrap: false },
      layoutShrunk: true,
    });
    const childA = stageLayerSchema.parse({
      id: 'c1',
      kind: 'shape',
      name: 'Child A',
      layoutParentId: 'box',
      widthPct: 20,
      heightScale: 1,
    });
    const childB = stageLayerSchema.parse({
      id: 'c2',
      kind: 'shape',
      name: 'Child B',
      layoutParentId: 'box',
      widthPct: 20,
      heightScale: 1,
    });
    const childC = stageLayerSchema.parse({
      id: 'c3',
      kind: 'shape',
      name: 'Child C',
      layoutParentId: 'box',
      widthPct: 20,
      heightScale: 1,
    });

    const doc = motionDocSchema.parse({
      title: 'M4 AutoLayout',
      beats: [{ id: 'b1', layers: [container, childA, childB, childC] }],
    });

    const laidOut = resolveAutoLayoutDoc(doc);
    const laidOutChildren = laidOut.beats[0].layers.filter((l: StageLayer) => l.layoutParentId === 'box');
    expect(laidOutChildren.every((c: StageLayer) => (c.heightScale ?? 1) <= 1)).toBe(true);

    // Removing children should clear stale layoutShrunk
    const emptyDoc = motionDocSchema.parse({
      title: 'M4 AutoLayout Empty',
      beats: [{ id: 'b1', layers: [laidOut.beats[0].layers[0]] }],
    });
    const cleared = resolveAutoLayoutDoc(emptyDoc);
    expect(cleared.beats[0].layers[0].layoutShrunk).toBe(false);
    expect(autoLayoutShrinkReport(cleared)).toEqual([]);
  });

  it('prunes stale selection IDs on undo/redo in studioStore', () => {
    const record = createBlankProjectRecord();
    useStudioStore.setState({
      activeProject: record,
      selectedBeatId: record.doc.beats[0].id,
      selectedLayerId: null,
      selectedLayerIds: [],
      undoStack: [],
      redoStack: [],
    });

    const store = useStudioStore.getState();
    store.addLayerToSelectedBeat({ kind: 'text', name: 'Ephemeral Headline', text: 'Hi' });
    const addedLayerId = useStudioStore.getState().selectedLayerId!;
    expect(addedLayerId).toBeTruthy();

    useStudioStore.getState().undo();
    const afterUndo = useStudioStore.getState();
    const layerStillExists = afterUndo.activeProject!.doc.beats[0].layers.some((l) => l.id === addedLayerId);
    expect(layerStillExists).toBe(false);
    expect(afterUndo.selectedLayerId).not.toBe(addedLayerId);
    expect(afterUndo.selectedLayerIds).not.toContain(addedLayerId);
  });
});
