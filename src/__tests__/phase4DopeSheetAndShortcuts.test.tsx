import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createStarterProjectRecord } from '../data/starterProjects';
import { StudioEditor } from '../shell/StudioEditor';
import { useStudioStore } from '../store/studioStore';
import { TimelineDock } from '../timeline/TimelineDock';
import { stageLayerSchema } from '../types/motionDoc';

function seedDopeSheetProject() {
  const proj = createStarterProjectRecord('kinetic-product-launch');
  const firstBeat = proj.doc.beats[0];
  const primaryLayer = firstBeat.layers[0];
  const updatedDoc = {
    ...proj.doc,
    audio: {
      ...proj.doc.audio,
      bpm: 120 as const,
    },
    globalLayers: [
      {
        ...stageLayerSchema.parse({
          id: 'global_watermark_bar',
          kind: 'text',
          name: 'Brand Bug',
          text: 'M2M STUDIO',
          x: 10,
          y: 8,
          widthPct: 24,
        }),
        beatRange: [1, Math.min(2, proj.doc.beats.length)] as [number, number],
        placement: 'aboveBeat' as const,
      },
    ],
    beats: proj.doc.beats.map((b, idx) =>
      idx !== 0
        ? b
        : {
            ...b,
            durationSec: 4,
            layers: b.layers.map((l) =>
              l.id !== primaryLayer.id
                ? l
                : {
                    ...l,
                    inSec: 0.4,
                    outSec: 3.2,
                    wordTimingsSec: [0.2, 0.9, 1.8, 2.5],
                    motionKeyframes: [
                      { id: 'kf_pos_1', timeSec: 0.5, channel: 'x' as const, value: 40, easing: 'linear' as const },
                      { id: 'kf_scale_1', timeSec: 1.5, channel: 'scale' as const, value: 1.2, easing: 'linear' as const },
                      { id: 'kf_rot_1', timeSec: 2.0, channel: 'rotationDeg' as const, value: 15, easing: 'easeIn' as const },
                      { id: 'kf_opac_1', timeSec: 2.5, channel: 'opacity' as const, value: 0.8, easing: 'linear' as const },
                    ],
                  }
            ),
          }
    ),
  };

  const seeded = { ...proj, doc: updatedDoc };
  useStudioStore.setState({
    activeProject: seeded,
    selectedBeatId: firstBeat.id,
    selectedLayerId: primaryLayer.id,
    selectedLayerIds: [primaryLayer.id],
    currentTimeSec: 1.6,
    isPlaying: false,
    editingLayerId: null,
    undoStack: [],
    redoStack: [],
  });
  return { proj: seeded, beatId: firstBeat.id, layerId: primaryLayer.id };
}

function dispatchPointer(target: Window | Document | Node | Element, type: 'pointerdown' | 'pointermove' | 'pointerup', clientX: number) {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX });
  fireEvent(target, ev);
}

describe('Milestone B / Slice B1-1: Interactive Dope Sheet & Pro AE Keyboard Shortcuts', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders 1x–8x zoom controls, BPM/word ticks, global overlays lane, and filters keyframes on channel events', () => {
    const { layerId } = seedDopeSheetProject();
    const { container } = render(<TimelineDock />);

    // Open Dope Sheet via Tracks button
    fireEvent.click(screen.getByRole('button', { name: /Tracks \(/i }));
    expect(screen.getByTestId('timeline-dope-sheet')).toBeTruthy();

    // 1x -> 2x zoom progression
    const zoomIndicator = screen.getByTestId('dope-zoom-indicator');
    expect(zoomIndicator.textContent).toBe('1×');
    fireEvent.click(screen.getByRole('button', { name: /Zoom in dope sheet/i }));
    expect(zoomIndicator.textContent).toBe('2×');
    fireEvent.click(screen.getByRole('button', { name: /Zoom out dope sheet/i }));
    expect(zoomIndicator.textContent).toBe('1×');

    // Interactive trim/slip handles exist for the primary layer
    expect(screen.getByTestId(`layer-bar-${layerId}`)).toBeTruthy();
    expect(screen.getByTestId(`layer-trim-in-${layerId}`)).toBeTruthy();
    expect(screen.getByTestId(`layer-trim-out-${layerId}`)).toBeTruthy();

    // BPM beat grid ticks & voiceover word-boundary ticks render in the dope sheet ruler
    const ruler = screen.getByTestId('dope-sheet-ruler');
    expect(ruler.querySelectorAll('[data-grid-tick="bpm"]').length).toBeGreaterThanOrEqual(5);
    expect(ruler.querySelectorAll('[data-grid-tick="word"]').length).toBe(4);

    // Dedicated Global Overlays lane renders beatRange span bar
    expect(screen.getByTestId('timeline-global-overlays')).toBeTruthy();
    expect(screen.getByTestId('global-layer-bar-global_watermark_bar').textContent).toContain('B1–B');

    // All 4 keyframe diamonds are visible initially (channelFilter = 'all')
    expect(container.querySelectorAll('[data-kf-channel]').length).toBe(4);

    // Dispatching channel filter CustomEvents filters keyframe diamonds (P/S/R/T/U)
    act(() => {
      window.dispatchEvent(new CustomEvent('m2m:timeline-channel-filter', { detail: { channel: 'position' } }));
    });
    expect(screen.getByTestId('timeline-dope-sheet').getAttribute('data-channel-filter')).toBe('position');
    expect(container.querySelectorAll('[data-kf-channel="x"]').length).toBe(1);
    expect(container.querySelectorAll('[data-kf-channel="scale"]').length).toBe(0);

    act(() => {
      window.dispatchEvent(new CustomEvent('m2m:timeline-channel-filter', { detail: { channel: 'scale' } }));
    });
    expect(container.querySelectorAll('[data-kf-channel="scale"]').length).toBe(1);
    expect(container.querySelectorAll('[data-kf-channel="x"]').length).toBe(0);

    act(() => {
      window.dispatchEvent(new CustomEvent('m2m:timeline-channel-filter', { detail: { channel: 'rotation' } }));
    });
    expect(container.querySelectorAll('[data-kf-channel="rotationDeg"]').length).toBe(1);

    act(() => {
      window.dispatchEvent(new CustomEvent('m2m:timeline-channel-filter', { detail: { channel: 'opacity' } }));
    });
    expect(container.querySelectorAll('[data-kf-channel="opacity"]').length).toBe(1);

    act(() => {
      window.dispatchEvent(new CustomEvent('m2m:timeline-channel-filter', { detail: { channel: 'all' } }));
    });
    expect(container.querySelectorAll('[data-kf-channel]').length).toBe(4);
  });

  it('supports transactional pointer drag for layer trim-in, trim-out, slip, keyframe retime, and playhead scrub', () => {
    const { beatId, layerId } = seedDopeSheetProject();
    render(<TimelineDock />);
    fireEvent.click(screen.getByRole('button', { name: /Tracks \(/i }));

    const lane = screen.getByTestId(`layer-lane-${layerId}`);
    vi.spyOn(lane, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 400,
      bottom: 18,
      width: 400,
      height: 18,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // 1. Drag left handle +40px on a 400px / 4s lane (+0.4s -> inSec: 0.4 -> 0.8)
    const trimIn = screen.getByTestId(`layer-trim-in-${layerId}`);
    dispatchPointer(trimIn, 'pointerdown', 40);
    dispatchPointer(window, 'pointermove', 80);
    dispatchPointer(window, 'pointerup', 80);

    let layer = useStudioStore.getState().activeProject!.doc.beats.find((b) => b.id === beatId)!.layers.find((l) => l.id === layerId)!;
    expect(layer.inSec).toBeCloseTo(0.8, 2);
    expect(useStudioStore.getState().undoStack.length).toBe(1);

    // 2. Drag right handle -40px (-0.4s -> outSec: 3.2 -> 2.8)
    const trimOut = screen.getByTestId(`layer-trim-out-${layerId}`);
    dispatchPointer(trimOut, 'pointerdown', 320);
    dispatchPointer(window, 'pointermove', 280);
    dispatchPointer(window, 'pointerup', 280);

    layer = useStudioStore.getState().activeProject!.doc.beats.find((b) => b.id === beatId)!.layers.find((l) => l.id === layerId)!;
    expect(layer.outSec).toBeCloseTo(2.8, 2);
    expect(useStudioStore.getState().undoStack.length).toBe(2);

    // 3. Drag bar body +50px (+0.5s -> slip 0.8..2.8 -> 1.3..3.3, preserving 2.0s span)
    const bar = screen.getByTestId(`layer-bar-${layerId}`);
    dispatchPointer(bar, 'pointerdown', 150);
    dispatchPointer(window, 'pointermove', 200);
    dispatchPointer(window, 'pointerup', 200);

    layer = useStudioStore.getState().activeProject!.doc.beats.find((b) => b.id === beatId)!.layers.find((l) => l.id === layerId)!;
    expect(layer.inSec).toBeCloseTo(1.3, 2);
    expect(layer.outSec).toBeCloseTo(3.3, 2);
    expect(useStudioStore.getState().undoStack.length).toBe(3);

    // 4. Drag keyframe diamond +50px (+0.5s -> kf_pos_1: 0.5 -> 1.0)
    const kfDiamond = screen.getByTestId('kf-diamond-kf_pos_1');
    dispatchPointer(kfDiamond, 'pointerdown', 50);
    dispatchPointer(window, 'pointermove', 100);
    dispatchPointer(window, 'pointerup', 100);

    layer = useStudioStore.getState().activeProject!.doc.beats.find((b) => b.id === beatId)!.layers.find((l) => l.id === layerId)!;
    const movedKf = layer.motionKeyframes?.find((k) => k.id === 'kf_pos_1');
    expect(movedKf?.timeSec).toBeCloseTo(1.0, 2);
    expect(useStudioStore.getState().undoStack.length).toBe(4);

    // 5. Pointer-drag playhead scrub on the main scrubber
    const scrubber = screen.getByTestId('timeline-main-scrubber');
    vi.spyOn(scrubber, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 200,
      bottom: 28,
      width: 200,
      height: 28,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    dispatchPointer(scrubber, 'pointerdown', 50);
    dispatchPointer(window, 'pointermove', 100);
    dispatchPointer(window, 'pointerup', 100);
    expect(useStudioStore.getState().currentTimeSec).toBeGreaterThan(0);
  });

  it('handles [, ], F9, and P/S/R/T/U shortcuts in StudioEditor and ignores them while typing in an input', () => {
    const { proj, beatId, layerId } = seedDopeSheetProject();
    // Prevent StudioEditor's mount effect from overwriting our seeded in-memory project
    const originalOpen = useStudioStore.getState().openProject;
    useStudioStore.setState({ openProject: vi.fn().mockResolvedValue(true) });

    try {
      const channelEvents: string[] = [];
      const onChannel = (ev: Event) => {
        const ch = (ev as CustomEvent<{ channel?: string }>).detail?.channel;
        if (ch) channelEvents.push(ch);
      };
      window.addEventListener('m2m:timeline-channel-filter', onChannel);

      render(
        <MemoryRouter initialEntries={[`/studio/${proj.id}`]}>
          <Routes>
            <Route path="/studio/:id" element={<StudioEditor />} />
          </Routes>
        </MemoryRouter>
      );

      // P / S / R / T / U dispatch channel filter events
      fireEvent.keyDown(window, { key: 'p' });
      fireEvent.keyDown(window, { key: 's' });
      fireEvent.keyDown(window, { key: 'r' });
      fireEvent.keyDown(window, { key: 't' });
      fireEvent.keyDown(window, { key: 'u' });
      expect(channelEvents).toEqual(['position', 'scale', 'rotation', 'opacity', 'all']);

      // `[` trims selected layer's inSec to current beat-local playhead (1.6s)
      fireEvent.keyDown(window, { key: '[' });
      let layer = useStudioStore.getState().activeProject!.doc.beats.find((b) => b.id === beatId)!.layers.find((l) => l.id === layerId)!;
      expect(layer.inSec).toBeCloseTo(1.6, 2);

      // Move playhead to 2.5s and press `]` to trim outSec to 2.5s
      act(() => {
        useStudioStore.setState({ currentTimeSec: 2.5 });
      });
      fireEvent.keyDown(window, { key: ']' });
      layer = useStudioStore.getState().activeProject!.doc.beats.find((b) => b.id === beatId)!.layers.find((l) => l.id === layerId)!;
      expect(layer.outSec).toBeCloseTo(2.5, 2);

      // `F9` easy-eases all keyframes on selected layer to 'easeInOut'
      fireEvent.keyDown(window, { key: 'F9' });
      layer = useStudioStore.getState().activeProject!.doc.beats.find((b) => b.id === beatId)!.layers.find((l) => l.id === layerId)!;
      expect(layer.motionKeyframes?.every((kf) => kf.easing === 'easeInOut')).toBe(true);

      // Typing inside an <input> must NOT fire [, ], F9, or channel shortcuts
      const input = document.createElement('input');
      document.body.appendChild(input);
      input.focus();
      act(() => {
        useStudioStore.setState({ currentTimeSec: 0.2 });
      });
      const countBefore = channelEvents.length;
      fireEvent.keyDown(input, { key: '[' });
      fireEvent.keyDown(input, { key: 'p' });
      fireEvent.keyDown(input, { key: 'F9' });

      layer = useStudioStore.getState().activeProject!.doc.beats.find((b) => b.id === beatId)!.layers.find((l) => l.id === layerId)!;
      expect(layer.inSec).toBeCloseTo(1.6, 2);
      expect(channelEvents.length).toBe(countBefore);

      document.body.removeChild(input);
      window.removeEventListener('m2m:timeline-channel-filter', onChannel);
    } finally {
      useStudioStore.setState({ openProject: originalOpen });
    }
  });
});
