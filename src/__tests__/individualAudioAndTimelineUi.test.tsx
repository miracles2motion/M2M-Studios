import 'fake-indexeddb/auto';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { compileMotionEvents } from '../audio/eventsBus';
import { SND_KIT_SPRITEMAPS } from '../audio/foleySynth';
import { renderMasterMixBuffer } from '../audio/musicAndMixEngine';
import type { DecodedStereoClip } from '../audio/openverseAudioClient';
import { createStarterProjectRecord } from '../data/starterProjects';
import { InspectorPanel } from '../inspector/InspectorPanel';
import { useStudioStore } from '../store/studioStore';
import { TimelineDock } from '../timeline/TimelineDock';

function buildMockDecodedSndSprite(sampleRate = 24000): DecodedStereoClip {
  const totalSec = 62;
  const n = totalSec * sampleRate;
  const left = new Float32Array(n);
  const right = new Float32Array(n);

  for (const [, [s0, s1]] of Object.entries(SND_KIT_SPRITEMAPS['01'])) {
    const startIdx = Math.floor(s0 * sampleRate);
    const endIdx = Math.min(n, Math.ceil(s1 * sampleRate));
    const span = Math.max(8, endIdx - startIdx);
    const peakCenter = startIdx + Math.floor(span * 0.35);
    for (let i = startIdx; i < endIdx; i++) {
      const dist = Math.abs(i - peakCenter) / Math.max(1, span * 0.25);
      const val = Math.max(0, 1 - dist) * 0.65;
      left[i] = val;
      right[i] = val * 0.95;
    }
  }

  return {
    left,
    right,
    sampleRate,
    byteLength: 101376,
  };
}

describe('Individual Per-Widget / Per-Layer Sound FX, Audio Tab Rename & Timeline Card Spacing', () => {
  it('mutes individual layers set to soundCue="none" and plays ONLY opted-in widgets when global soundPack="silent"', () => {
    const proj = createStarterProjectRecord('kinetic-product-launch');
    const mockSprite = buildMockDecodedSndSprite(24000);

    // 1. Explicitly muted doc (with all layers on 'auto') -> 0 audible peak energy
    const explicitlySilentDoc = {
      ...proj.doc,
      audio: {
        ...proj.doc.audio,
        soundPack: 'silent' as const,
        musicBed: 'none' as const,
      },
      beats: proj.doc.beats.map((b) => ({
        ...b,
        layers: b.layers.map((l) => ({ ...l, soundCue: 'auto' as const })),
      })),
    };
    const silentMix = renderMasterMixBuffer(explicitlySilentDoc, {
      sampleRate: 24000,
      spriteClip: mockSprite,
    });
    expect(silentMix.peakLinear).toBe(0);

    // 2. Give ONE widget on Beat 1 an explicit cue ('successChime') while keeping global soundPack === 'silent' & musicBed === 'none'
    const targetLayerId = explicitlySilentDoc.beats[0].layers[0].id;
    const singleElementAudioDoc = {
      ...explicitlySilentDoc,
      audio: {
        ...explicitlySilentDoc.audio,
        soundPack: 'silent' as const,
        musicBed: 'none' as const,
      },
      beats: explicitlySilentDoc.beats.map((b, bIdx) =>
        bIdx !== 0
          ? b
          : {
              ...b,
              layers: b.layers.map((l) =>
                l.id === targetLayerId
                  ? { ...l, soundCue: 'successChime' as const, soundVolume: 1.25, soundPitch: 1.15 }
                  : l
              ),
            }
      ),
    };

    const compiledExplicit = compileMotionEvents(singleElementAudioDoc);
    const explicitEvts = compiledExplicit.filter((e) => e.explicitLayerCue);
    expect(explicitEvts).toHaveLength(1);
    expect(explicitEvts[0].layerId).toBe(targetLayerId);
    expect(explicitEvts[0].spriteSlice).toBe('celebration');
    expect(explicitEvts[0].pitch).toBeCloseTo(1.15, 2);

    const singleWidgetMix = renderMasterMixBuffer(singleElementAudioDoc, {
      sampleRate: 24000,
      spriteClip: mockSprite,
    });
    expect(singleWidgetMix.peakLinear).toBeGreaterThan(0.05);

    // 3. Muting a layer with soundCue="none" omits all audio events for that layer even when global soundPack is ON
    const mutedLayerDoc = {
      ...proj.doc,
      audio: {
        ...proj.doc.audio,
        soundPack: 'warmTactile' as const,
      },
      beats: proj.doc.beats.map((b, bIdx) =>
        bIdx !== 0
          ? b
          : {
              ...b,
              layers: b.layers.map((l) =>
                l.id === targetLayerId ? { ...l, soundCue: 'none' as const } : l
              ),
            }
      ),
    };
    const mutedEvents = compileMotionEvents(mutedLayerDoc);
    expect(mutedEvents.some((e) => e.layerId === targetLayerId)).toBe(false);
  });

  it('renames the 4th Inspector tab to Audio and exposes per-element sound FX controls inside Props', () => {
    const proj = createStarterProjectRecord('kinetic-product-launch');
    const firstBeat = proj.doc.beats[0];
    const firstLayer = firstBeat.layers[0];

    useStudioStore.setState({
      activeProject: proj,
      selectedBeatId: firstBeat.id,
      selectedLayerId: firstLayer.id,
      selectedLayerIds: [firstLayer.id],
      inspectorTab: 'properties',
    });

    render(<InspectorPanel />);

    // 4th tab is labeled "Audio", not "Format"
    const audioTabBtn = screen.getByRole('button', { name: /^Audio$/i });
    expect(audioTabBtn).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Format$/i })).toBeNull();

    // Selected layer in Props displays ELEMENT SOUND FX (INDIVIDUAL AUDIO)
    expect(screen.getByText(/ELEMENT SOUND FX \(INDIVIDUAL AUDIO\)/i)).toBeTruthy();

    // Changing the element sound cue updates the layer in the store
    const selects = screen.getAllByRole('combobox') as HTMLSelectElement[];
    const cueSelect = selects.find((el) =>
      Array.from(el.options).some((o) => o.value === 'mechanicalClick')
    );
    expect(cueSelect).toBeTruthy();

    fireEvent.change(cueSelect!, { target: { value: 'mechanicalClick' } });
    const updatedLayer = useStudioStore
      .getState()
      .activeProject?.doc.beats[0].layers.find((l) => l.id === firstLayer.id);
    expect(updatedLayer?.soundCue).toBe('mechanicalClick');

    // Clicking Audio tab opens AudioStudioSection at the top
    fireEvent.click(audioTabBtn);
    expect(useStudioStore.getState().inspectorTab).toBe('format');
  });

  it('gives TimelineDock beat cards generous minHeight and non-wrapping layer counts next to long transition names', () => {
    const proj = createStarterProjectRecord('kinetic-product-launch');
    proj.doc.beats = proj.doc.beats.map((b) => ({
      ...b,
      transitionOut: 'verticalEditorialPush',
    }));

    useStudioStore.setState({
      activeProject: proj,
      selectedBeatId: proj.doc.beats[0].id,
    });

    render(<TimelineDock compact={false} />);

    const layerSpans = screen.getAllByText(/layers?$/i);
    expect(layerSpans.length).toBeGreaterThan(0);
    expect((layerSpans[0] as HTMLElement).style.whiteSpace).toBe('nowrap');

    const beatCardBtn = layerSpans[0].closest('button') as HTMLButtonElement | null;
    expect(beatCardBtn).toBeTruthy();
    expect(beatCardBtn!.style.minHeight).toBe('98px');
  });
});
