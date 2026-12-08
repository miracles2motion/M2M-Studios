import 'fake-indexeddb/auto';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createStarterProjectRecord } from '../data/starterProjects';
import { AudioStudioSection } from '../inspector/AudioStudioSection';
import {
  ScriptTranscriptEditor,
  mergeBeatTranscriptUp,
  splitBeatTranscriptAtOffset,
  updateBeatTranscriptLine,
} from '../inspector/ScriptTranscriptEditor';
import { evaluateMotionLayer } from '../stage/motionEvaluator';
import {
  evaluateLayerTimeRemap,
  evaluateMotionExpression,
  evaluateRovingPosition,
  evaluateValueTracker,
} from '../stage/motionExpressions';
import { useStudioStore } from '../store/studioStore';
import { beatNodeSchema, stageLayerSchema, type MotionKeyframe } from '../types/motionDoc';

describe('Milestone B / Slice B1-2: Zero-eval Deterministic Motion Expressions', () => {
  it('evaluates wiggle() deterministically for identical time+seed and varies across time', () => {
    const ctxA = { timeSec: 1.25, baseValue: 50, channel: 'x', seed: 42 };
    const v1 = evaluateMotionExpression('wiggle(2, 8)', ctxA);
    const v2 = evaluateMotionExpression('wiggle(2, 8)', ctxA);
    const vExplicitSeed = evaluateMotionExpression('wiggle(2, 8, 42)', {
      timeSec: 1.25,
      baseValue: 50,
      channel: 'x',
    });
    const vOtherTime = evaluateMotionExpression('wiggle(2, 8, 42)', {
      timeSec: 1.9,
      baseValue: 50,
      channel: 'x',
    });

    expect(v1).toBe(v2);
    expect(v1).toBe(vExplicitSeed);
    expect(v1).not.toBe(vOtherTime);
    expect(Math.abs(v1 - 50)).toBeLessThanOrEqual(8);

    // Supports scalar arithmetic offsets
    const offsetVal = evaluateMotionExpression('wiggle(2, 8, 42) + 10', ctxA);
    expect(offsetVal).toBeCloseTo(v1 + 10, 6);
  });

  it('evaluates loopOut("cycle") and loopOut("pingpong") seamlessly after the last keyframe', () => {
    const keyframes = [
      { timeSec: 0, value: 10 },
      { timeSec: 1, value: 50 },
    ];

    // cycle: at t=1.25 -> wraps to t=0.25 -> value = 20
    const cycleVal = evaluateMotionExpression("loopOut('cycle')", {
      timeSec: 1.25,
      baseValue: 50,
      channel: 'x',
      keyframes,
    });
    expect(cycleVal).toBeCloseTo(20, 5);

    // pingpong: at t=1.25 -> bounces backward from 1.0 to 0.75 -> value = 40
    const pingpongBack = evaluateMotionExpression("loopOut('pingpong')", {
      timeSec: 1.25,
      baseValue: 50,
      channel: 'x',
      keyframes,
    });
    expect(pingpongBack).toBeCloseTo(40, 5);

    // pingpong second leg: at t=2.25 -> forward from 0.0 to 0.25 -> value = 20
    const pingpongForward = evaluateMotionExpression("loopOut('pingpong')", {
      timeSec: 2.25,
      baseValue: 50,
      channel: 'x',
      keyframes,
    });
    expect(pingpongForward).toBeCloseTo(20, 5);
  });

  it('evaluates inertiaOvershoot() with damped sinusoidal settling after the last keyframe', () => {
    const keyframes = [
      { timeSec: 0, value: 0 },
      { timeSec: 1, value: 100 },
    ];

    const atEnd = evaluateMotionExpression('inertiaOvershoot(0.1, 2.5, 4)', {
      timeSec: 1.0,
      baseValue: 100,
      channel: 'x',
      keyframes,
    });
    const peakOvershoot = evaluateMotionExpression('inertiaOvershoot(0.1, 2.5, 4)', {
      timeSec: 1.1, // quarter cycle of 2.5Hz -> sin(pi/2) = 1
      baseValue: 100,
      channel: 'x',
      keyframes,
    });
    const settled = evaluateMotionExpression('inertiaOvershoot(0.1, 2.5, 4)', {
      timeSec: 4.0,
      baseValue: 100,
      channel: 'x',
      keyframes,
    });

    expect(atEnd).toBeCloseTo(100, 6);
    expect(peakOvershoot).toBeGreaterThan(100);
    expect(Math.abs(settled - 100)).toBeLessThan(0.01);
  });

  it('evaluates follow("hero", "x", 0.2) via sibling resolver and inside evaluateMotionLayer', () => {
    const hero = stageLayerSchema.parse({
      id: 'hero',
      kind: 'shape',
      x: 10,
      y: 50,
      motionKeyframes: [
        { id: 'h1', timeSec: 0, channel: 'x', value: 10, easing: 'linear' },
        { id: 'h2', timeSec: 1, channel: 'x', value: 60, easing: 'linear' },
      ],
    });
    const follower = stageLayerSchema.parse({
      id: 'follower',
      kind: 'shape',
      x: 0,
      y: 50,
      expressions: [
        { id: 'ex1', channel: 'x', expression: "follow('hero', 'x', 0.2)", enabled: true },
      ],
    });

    // At t=0.6, hero at t=0.4 has x = 10 + 0.4 * 50 = 30
    const evaluated = evaluateMotionLayer(follower, 0.6, [hero, follower]);
    expect(evaluated.x).toBeCloseTo(30, 4);
  });

  it('evaluates Manim-style ValueTracker signals directly and via tracker("progress") expression', () => {
    const linearTracker = {
      id: 'progress',
      from: 0,
      to: 100,
      startSec: 1,
      endSec: 3,
      easing: 'linear' as const,
    };
    expect(evaluateValueTracker(linearTracker, 0.5)).toBe(0);
    expect(evaluateValueTracker(linearTracker, 2.0)).toBeCloseTo(50, 5);
    expect(evaluateValueTracker(linearTracker, 3.5)).toBe(100);

    const springTracker = {
      id: 'springProg',
      from: 0,
      to: 1,
      startSec: 0,
      endSec: 1,
      easing: 'springSnappy',
    };
    expect(evaluateValueTracker(springTracker, 0.5)).toBeGreaterThan(0.5);

    const beat = beatNodeSchema.parse({
      id: 'b_tracker',
      role: 'mechanism',
      durationSec: 4,
      valueTrackers: [
        { id: 'progress', from: 20, to: 80, startSec: 0, endSec: 2, easing: 'linear' },
      ],
      layers: [
        stageLayerSchema.parse({
          id: 'bar',
          kind: 'shape',
          x: 10,
          y: 50,
          expressions: [{ id: 'tr1', channel: 'x', expression: "tracker('progress')", enabled: true }],
        }),
      ],
    });

    const evalBar = evaluateMotionLayer(beat.layers[0], 1.0, beat.layers, new Set(), 16 / 9, 0, beat);
    expect(evalBar.x).toBeCloseTo(50, 4);
  });

  it('computes constant-velocity roving spatial positions via evaluateRovingPosition and evaluateMotionLayer', () => {
    // Unevenly timed path: (0,0) -> (10,0) in 0.2s, then (10,0) -> (100,0) in 1.8s
    // Total arc length = 100 over [0, 2.0] => constant velocity = 50 units/sec
    const keyframes: MotionKeyframe[] = [
      { id: 'x0', timeSec: 0, channel: 'x', value: 0, easing: 'linear' },
      { id: 'x1', timeSec: 0.2, channel: 'x', value: 10, easing: 'linear' },
      { id: 'x2', timeSec: 2.0, channel: 'x', value: 100, easing: 'linear' },
      { id: 'y0', timeSec: 0, channel: 'y', value: 50, easing: 'linear' },
      { id: 'y1', timeSec: 0.2, channel: 'y', value: 50, easing: 'linear' },
      { id: 'y2', timeSec: 2.0, channel: 'y', value: 50, easing: 'linear' },
    ];

    const pHalf = evaluateRovingPosition(keyframes, 1.0);
    expect(pHalf?.x).toBeCloseTo(50, 5);
    expect(pHalf?.y).toBeCloseTo(50, 5);

    const pQuarter = evaluateRovingPosition(keyframes, 0.5);
    expect(pQuarter?.x).toBeCloseTo(25, 5);

    const layer = stageLayerSchema.parse({
      id: 'rover',
      kind: 'shape',
      x: 0,
      y: 50,
      rovingKeyframes: true,
      motionKeyframes: keyframes,
    });
    const evalRover = evaluateMotionLayer(layer, 1.0, [layer]);
    expect(evalRover.x).toBeCloseTo(50, 4);
  });

  it('applies timeRemap (speed, freezeAtSec, posterizeFps) directly and in evaluateMotionLayer', () => {
    expect(evaluateLayerTimeRemap(1.0, { speed: 2 })).toBeCloseTo(2.0, 6);
    expect(evaluateLayerTimeRemap(3.7, { speed: 1, freezeAtSec: 1.25 })).toBeCloseTo(1.25, 6);
    // At 12 fps: 1.05s -> floor(1.05 * 12) / 12 = 12 / 12 = 1.0
    expect(evaluateLayerTimeRemap(1.05, { speed: 1, posterizeFps: 12 })).toBeCloseTo(1.0, 6);

    const remappedLayer = stageLayerSchema.parse({
      id: 'fast',
      kind: 'shape',
      x: 0,
      y: 50,
      timeRemap: { speed: 2 },
      motionKeyframes: [
        { id: 'k1', timeSec: 0, channel: 'x', value: 0, easing: 'linear' },
        { id: 'k2', timeSec: 2, channel: 'x', value: 100, easing: 'linear' },
      ],
    });
    // At t=0.5s with speed=2 -> remapped t=1.0s -> x=50
    expect(evaluateMotionLayer(remappedLayer, 0.5, [remappedLayer]).x).toBeCloseTo(50, 4);
  });

  it('never throws on malformed expressions and safely returns baseValue', () => {
    const ctx = { timeSec: 1, baseValue: 42, channel: 'x' };
    expect(evaluateMotionExpression('wiggle(2, ', ctx)).toBe(42);
    expect(evaluateMotionExpression('unknownFn(1, 2)', ctx)).toBe(42);
    expect(evaluateMotionExpression('1 / 0', ctx)).toBe(42);
    expect(evaluateMotionExpression(')(+*', ctx)).toBe(42);
  });
});

describe('Milestone B / Slice B1-2: Script-First Transcript Storyboard Editor', () => {
  it('splits a beat transcript at cursor offset and recalculates wordTimingsSec on both beats', () => {
    const proj = createStarterProjectRecord('kinetic-product-launch');
    const doc = updateBeatTranscriptLine(
      proj.doc,
      0,
      'Motion design starts with clarity and ends with craft.'
    );
    const initialCount = doc.beats.length;
    const splitOffset = 'Motion design starts with clarity'.length;

    const splitDoc = splitBeatTranscriptAtOffset(doc, 0, splitOffset);
    expect(splitDoc.beats.length).toBe(initialCount + 1);
    expect(splitDoc.beats[0].voiceoverLine).toBe('Motion design starts with clarity');
    expect(splitDoc.beats[1].voiceoverLine).toBe('and ends with craft.');

    const b1Text = splitDoc.beats[0].layers.find((l) => l.kind === 'text');
    const b2Text = splitDoc.beats[1].layers.find((l) => l.kind === 'text');
    expect(b1Text?.wordTimingsSec?.length).toBe(5);
    expect(b2Text?.wordTimingsSec?.length).toBe(4);
  });

  it('merges a beat transcript up into the previous beat and removes the merged beat', () => {
    const proj = createStarterProjectRecord('kinetic-product-launch');
    let doc = updateBeatTranscriptLine(proj.doc, 0, 'First part of narration.');
    doc = updateBeatTranscriptLine(doc, 1, 'Second part continues seamlessly.');
    const beforeCount = doc.beats.length;

    const merged = mergeBeatTranscriptUp(doc, 1);
    expect(merged.beats.length).toBe(beforeCount - 1);
    expect(merged.beats[0].voiceoverLine).toBe(
      'First part of narration. Second part continues seamlessly.'
    );
  });

  it('renders <ScriptTranscriptEditor /> and toggles inside <AudioStudioSection />', () => {
    const proj = createStarterProjectRecord('kinetic-product-launch');
    const seededDoc = updateBeatTranscriptLine(
      proj.doc,
      0,
      'Design every frame with deterministic precision.'
    );
    useStudioStore.setState({
      activeProject: { ...proj, doc: seededDoc },
      selectedBeatId: seededDoc.beats[0].id,
    });

    const { unmount } = render(<ScriptTranscriptEditor />);
    expect(screen.getByTestId('script-transcript-editor')).toBeTruthy();
    expect(screen.getByLabelText('Beat 1 narration script')).toBeTruthy();
    expect(screen.getAllByText(/Split Beat/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Merge Up/i).length).toBeGreaterThan(0);

    // Editing a narration line updates the store doc
    const textarea = screen.getByLabelText('Beat 1 narration script') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'New script line for beat one.' } });
    expect(useStudioStore.getState().activeProject?.doc.beats[0].voiceoverLine).toBe(
      'New script line for beat one.'
    );
    unmount();

    // Toggling Script Editor inside AudioStudioSection
    render(<AudioStudioSection />);
    const toggleBtn = screen.getByRole('button', { name: /Script Editor/i });
    fireEvent.click(toggleBtn);
    expect(screen.getByTestId('script-transcript-editor')).toBeTruthy();
  });
});
