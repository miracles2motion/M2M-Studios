import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isCompletePlanRequest, reconcilePlanWithDoc } from '../ai/implementationPlan';
import { planFromStoryboardCode } from '../ai/planParser';

import { plainCommitMessage } from '../ai/changeReceipt';
import { buildProjectJsonExport, serializeProjectJson, importProjectJson } from '../export/projectJson';
import { createBlankProjectRecord } from '../data/starterProjects';
import { compileOpenUILangToDoc } from '../openui/motionStageLibrary';
import { buildSceneAwarenessSnapshot } from '../ai/coDirectorBrain';
import { motionDocSchema, type ImplementationPlan, type MotionDoc } from '../types/motionDoc';

/**
 * Owner worklist regression suite (v0.08.13):
 *  1. The plan ticks against the canvas (reconcile) — including the
 *     "Complete all beats" external-commit case and wedge recovery.
 *  2. "Complete all beats" reads as finish-the-plan intent.
 *  3. Chat commit wording is plain (no jargon, no internals).
 *  4. The plan + build mode survive export/import.
 *  5. Orientation is finalized in Plan and locks at handover: the Plan
 *     setter reflows pre-handover, and the agent compiler can never
 *     switch it, and the exported CameraShot line carries the camera move
 *     so rebuilds stop resetting moves to static.
 */

const PLAN_CODE = [
  's1 = BeatRow(1, "hook", 4, "The Question", "What is an API?", "Draw a door.", "")',
  's2 = BeatRow(2, "mechanism", 5, "The Messenger", "A waiter takes the order.", "Draw a menu.", "")',
  'root = StoryboardBlueprint("API Explained", "9:16", "2.5dSpatial", 9, [s1, s2])',
].join('\n');

function doc(): MotionDoc {
  return motionDocSchema.parse({
    title: 'API Explained',
    brandKit: { name: 'API Explained', accent: '#C8102E', secondary: '#0F4C81' },
    format: { aspectRatio: '9:16' },
    beats: [{ id: 'beat-1', role: 'hook', durationSec: 4, layers: [] }],
  });
}

function buildingPlan(): ImplementationPlan {
  const plan = planFromStoryboardCode(PLAN_CODE, { sourcePrompt: 'Explain APIs', source: 'agent' })!;
  return { ...plan, status: 'building', beats: plan.beats.map((b, i) => (i === 0 ? { ...b, status: 'done' as const } : b)) };
}

function filledDoc(): MotionDoc {
  return motionDocSchema.parse({
    title: 'API Explained',
    brandKit: { name: 'API Explained', accent: '#C8102E', secondary: '#0F4C81' },
    format: { aspectRatio: '9:16' },
    beats: [
      { id: 'beat-1', role: 'hook', durationSec: 4, layers: [{ id: 'l-a', kind: 'text', text: 'What is an API?', x: 50, y: 20, widthPct: 60 }] },
      { id: 'beat-2', role: 'cta', durationSec: 5, layers: [{ id: 'l-b', kind: 'text', text: 'A waiter takes the order.', x: 50, y: 20, widthPct: 60 }] },
    ],
  });
}

describe('plan vs canvas reconciliation (never disagree again)', () => {
  it('ticks a pending beat only when THIS commit built into it', () => {
    const plan = buildingPlan();
    const changed = new Set(['l-b']); // the second beat's new layer
    const rec = reconcilePlanWithDoc(plan, filledDoc(), changed);
    expect(rec.changed).toBe(1);
    expect(rec.plan.beats[1].status).toBe('done'); // visible ✓, not ▶/○ forever
  });

  it('never auto-ticks from layers an unrelated commit did not touch', () => {
    const rec = reconcilePlanWithDoc(buildingPlan(), filledDoc(), new Set(['someone-else']));
    expect(rec.changed).toBe(0);
    expect(rec.plan.beats[1].status).toBe('pending');
  });

  it('does not tick a pending beat whose doc beat is still empty', () => {
    const rec = reconcilePlanWithDoc(buildingPlan(), doc(), new Set(['l-a']));
    expect(rec.changed).toBe(0);
  });

  it('un-wedges an interrupted building beat to done (Auto-only)', () => {
    const wedged: ImplementationPlan = { ...buildingPlan(), beats: buildingPlan().beats.map((b, i) => (i === 1 ? { ...b, status: 'building' as const } : b)) };
    expect(reconcilePlanWithDoc(wedged, filledDoc()).plan.beats[1].status).toBe('done');
  });

  it('completes the plan status when every beat reconciles to done', () => {
    const plan: ImplementationPlan = { ...buildingPlan(), status: 'paused' };
    const rec = reconcilePlanWithDoc(plan, filledDoc(), new Set(['l-b']));
    expect(rec.plan.status).toBe('complete');
  });

  it('never touches a draft or the owner-awaiting beat', () => {
    const draft: ImplementationPlan = { ...buildingPlan(), status: 'draft' };
    expect(reconcilePlanWithDoc(draft, filledDoc(), new Set(['l-a', 'l-b'])).changed).toBe(0);
    const awaiting: ImplementationPlan = { ...buildingPlan(), beats: buildingPlan().beats.map((b, i) => (i === 1 ? { ...b, status: 'awaiting-owner' as const } : b)) };
    expect(reconcilePlanWithDoc(awaiting, doc()).plan.beats[1].status).toBe('awaiting-owner');
  });
});

describe('"Complete all beats" is finish-the-plan intent', () => {
  it('matches completion phrasings', () => {
    for (const t of ['Complete all beats', 'complete all beats', 'finish the rest', 'build everything', 'do them all', 'Complete all beats please']) expect(isCompletePlanRequest(t)).toBe(true);
  });
  it('matches the owner phrasings from the Wisp session that used to fall through to wholesale off-plan builds', () => {
    for (const t of [
      'Complete the project',
      'Complete',
      'complete the project one beat at a time',
      "Can you complete the project one beat at a time you are in auto mode for god's sake",
      'please build it beat by beat',
      'finish the film',
    ]) expect(isCompletePlanRequest(t)).toBe(true);
  });
  it('does not match continue, edits, or plan revision talk', () => {
    for (const t of ['next', 'continue', 'change beat 2', 'make the title bigger', 'complete the title text', '', 'make beat 2 one beat at a time slower']) expect(isCompletePlanRequest(t)).toBe(false);
  });
});

describe('chat commit wording is plain (owner purged the jargon)', () => {
  it('reads like a human note, not an engineering receipt', () => {
    const text = plainCommitMessage({ status: 'committed', message: 'Applied 31 layer change(s). Updated beats, brandKit.', changedLayerIds: ['a', 'b'], removedLayerIds: [], removedBeatIds: [], changedFields: ['beats', 'brandKit'] });
    expect(text).not.toMatch(/layer change|brandKit/);
    expect(text).toMatch(/Done/);
    expect(text).toContain('brand');
  });
  it('held previews are explained without the word substitute', () => {
    expect(plainCommitMessage({ status: 'pending-confirmation', message: 'substitute', changedLayerIds: [], removedLayerIds: [], removedBeatIds: [], changedFields: [] })).not.toMatch(/substitute|procedural/i);
  });
});

describe('plan survives export/import (deprecated buildMode is dropped)', () => {
  it('round-trips the app-held plan', () => {
    const project = createBlankProjectRecord();
    const plan = buildingPlan();
    const payload = buildProjectJsonExport({
      project: { ...project, doc: doc(), implementationPlan: plan, buildMode: 'auto' },
      includeDiagnostics: false,
      uiInteractionLog: [],
      renderDiagnostics: [],
    });
    const restored = importProjectJson(serializeProjectJson({
      project: { ...project, doc: doc(), implementationPlan: plan, buildMode: 'auto' },
      includeDiagnostics: false,
      uiInteractionLog: [],
      renderDiagnostics: [],
    }));
    expect(restored.implementationPlan?.beats).toHaveLength(2);
    expect(restored.implementationPlan?.beats[0].status).toBe('done');
    // Auto-only: buildMode is a deprecated parse-tolerant schema field with
    // zero production reads — exports omit it and imports drop it.
    expect(restored.buildMode).toBeUndefined();
    expect(payload.buildMode).toBeUndefined();
  });
});

describe('orientation is finalized in Plan and locks at handover', () => {
  it('no editor surface renders an orientation switcher; the only store switch is the Plan setter + template creation', () => {
    const root = join(__dirname, '..');
    for (const rel of ['shell/StudioEditor.tsx', 'stage/StageViewport.tsx', 'inspector/InspectorPanel.tsx', 'shell/CommandPaletteModal.tsx']) {
      const src = readFileSync(join(root, rel), 'utf8');
      expect(src, rel).not.toMatch(/aria-label="[^"]*Aspect Ratio/);
    }
    const storeSrc = readFileSync(join(root, 'store/studioStore.ts'), 'utf8');
    const engineCalls = storeSrc.split('\n').filter((line) => line.includes('transformDocAspectRatio(') && !line.includes('NOTE') && !line.trim().startsWith('//'));
    expect(engineCalls).toHaveLength(2);
    expect(engineCalls[0]).toContain('transformDocAspectRatio(baseDocWithBrand, targetAspect)');
    expect(engineCalls[1]).toContain('transformDocAspectRatio(doc, aspect)');
    // The Plan surface (Agreements drawer) owns the segmented control; the rail applies it.
    const railSrc = readFileSync(join(root, 'rail/AgentRailPanel.tsx'), 'utf8');
    expect(railSrc).toContain('applyOrientation');
    const drawerSrc = readFileSync(join(root, 'rail/AgreementsDrawer.tsx'), 'utf8');
    expect(drawerSrc).toContain('Vertical Reels');
  });
});

describe('orientation lock at handover (compiler side)', () => {
  const cameraProgram = (aspect: string) => [
    `cfg = StageConfig("${aspect}", "2.5dSpatial", "brandWash", "shader", "auroraCurtains", "geometricModern", "silent", 110, false)`,
    'c1 = CameraShot("orbitSweep", 0, 0, 0, 1, 0, 50, "orbitLeft", 0.85, 0.5, 8)',
    'l1 = TextLayer("What is an API?", "hero", 50, 22, 80, "center", 6, "primary", "wordBlurRise")',
    'b1 = Beat("hook", 5, [l1], "blurCrossfade", c1, "An API takes the order.")',
    'root = MotionVideo("Locked film", cfg, [b1])',
  ].join('\n');

  it('the compiler never honours a StageConfig aspect switch', () => {
    const vertical = doc(); // 9:16 project
    const compiled = compileOpenUILangToDoc({ rawModelOutput: cameraProgram('16:9'), baseDoc: vertical, isPatch: true });
    expect(compiled.ok).toBe(true);
    expect(compiled.doc!.format.aspectRatio).toBe('9:16');
  });

  it('CameraShot args carry the full rig (move survives — no more silent static reset)', () => {
    const d = doc();
    const withMove: MotionDoc = { ...d, beats: d.beats.map((b, i) => (i === 0 ? { ...b, camera: { ...b.camera, preset: 'orbitSweep', move: 'orbitLeft' as const, moveAmount: 0.85, focalLengthMm: 50 } } : b)) };
    // The scene snapshot shown to the model now contains the move itself.
    const summary = buildSceneAwarenessSnapshot(withMove, null, null, 'camera please');
    expect(summary).toContain('orbitLeft');
    expect(summary).toContain('0.85');
    const compiled = compileOpenUILangToDoc({ rawModelOutput: cameraProgram(withMove.format.aspectRatio), baseDoc: withMove, isPatch: true });
    expect(compiled.ok).toBe(true);
    expect(compiled.doc!.beats[0].camera.move).toBe('orbitLeft');
    expect(compiled.doc!.beats[0].camera.moveAmount).toBeCloseTo(0.85);
    expect(compiled.doc!.beats[0].camera.focalLengthMm).toBe(50);
  });
});
