import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

/**
 * Phase 5.5 Continuity Lab: a 4-beat project mid-build. The seeded intent
 * ledger (see starterProjects) marks beat 1 owner-approved, beat 2 done,
 * beat 3 in-progress, beat 4 planned — so "continue" resumes beat 3,
 * finished beats are guarded, and the Handover packet has real content.
 */

const title = (id: string, value: string) => ({
  id, kind: 'text', name: value, text: value, x: 50, y: 16, z: 20, widthPct: 76,
  fontSizeMu: 4.6, fontWeight: 700, colorTone: 'primary', align: 'center', entrance: 'none',
});

const caption = (id: string, value: string) => ({
  id, kind: 'text', name: value, text: value, x: 50, y: 76, z: 20, widthPct: 78,
  fontSizeMu: 2.4, fontWeight: 500, colorTone: 'secondary', align: 'center', entrance: 'none',
});

const shape = (id: string, name: string, primitive: 'circle' | 'star' | 'arc' | 'wave', color: string) => ({
  id, kind: 'vector', name, vectorPrimitive: primitive, x: 50, y: 46, z: 4, widthPct: 30, entrance: 'none',
  vectorFill: { kind: 'solid', color }, vectorStroke: { kind: 'none', color: 'none' }, vectorStrokeWidth: 0,
});

const beat = (id: string, role: MotionDoc['beats'][number]['role'], displayName: string, voiceoverLine: string, layers: unknown[]) => ({
  id, role, displayName, durationSec: 5, voiceoverLine, layers,
});

export const CONTINUITY_LAB_DOC: MotionDoc = motionDocSchema.parse({
  title: 'Continuity Lab',
  format: { aspectRatio: '16:9', resolutionTier: '1080p', fps: 30 },
  renderMode: '2dMinimal',
  beats: [
    beat('c-beat-1', 'hook', 'Approved Hook', 'This beat is finished and approved. The continuity guard protects it from accidental rebuilds.', [
      title('c-t-1', 'Continuity Lab'), shape('c-s-1', 'Sealed Mark', 'circle', '#38BDF8'),
      caption('c-c-1', 'BEAT 1 · OWNER-APPROVED — GUARDED'),
    ]),
    beat('c-beat-2', 'premise', 'Finished Promise', 'Finished work stays finished. Small scoped edits are fine; wholesale rebuilds need confirmation.', [
      title('c-t-2', 'Work That Survives'), shape('c-s-2', 'Kept Promise', 'star', '#A78BFA'),
      caption('c-c-2', 'BEAT 2 · DONE — REBUILD NEEDS CONFIRMATION'),
    ]),
    beat('c-beat-3', 'mechanism', 'Resume Here', 'Say continue, and the agent resumes this exact beat by name instead of starting over.', [
      title('c-t-3', 'Say "Continue"'), shape('c-s-3', 'Resume Signal', 'arc', '#FBBF24'),
      caption('c-c-3', 'BEAT 3 · IN PROGRESS — RESUME TARGET'),
    ]),
    beat('c-beat-4', 'rule', 'Failure Memory', 'Mistakes are remembered. The agent reads its own failure history before retrying a construction.', [
      title('c-t-4', 'Failures Are Remembered'), shape('c-s-4', 'Memory Ring', 'arc', '#F472B6'),
      caption('c-c-4', 'BEAT 4 · PLANNED — FAILURE DIGEST LIVES IN CONTEXT'),
    ]),
    beat('c-beat-5', 'consequence', 'Handover Middle', 'Any provider can finish this project from the handover packet — no chat archaeology required.', [
      title('c-t-5', 'Any Provider Can Finish'), shape('c-s-5', 'Handover Wave', 'wave', '#34D399'),
      caption('c-c-5', 'BEAT 5 · PLANNED — TRY HANDOVER (AI RAIL)'),
    ]),
    beat('c-beat-6', 'cta', 'Continuity Ending', 'End anywhere. The ledger, the snapshot and the digest carry the story to whoever builds next.', [
      title('c-t-6', 'Continuity Is The Product'), shape('c-s-6', 'Closing Mark', 'circle', '#38BDF8'),
      caption('c-c-6', 'BEAT 6 · PLANNED — THE STORY SURVIVES THE SESSION'),
    ]),
  ],
});

export const CONTINUITY_LAB_LEDGER = {
  goal: 'Demonstrate durable continuity: finished beats stay finished, "continue" resumes the right beat, and any provider can pick up from the handover packet.',
  beats: [
    { beatId: 'c-beat-1', status: 'owner-approved' as const, note: 'Owner approved the hook design; do not rebuild.' },
    { beatId: 'c-beat-2', status: 'done' as const, note: 'Premise beat complete.' },
    { beatId: 'c-beat-3', status: 'in-progress' as const, note: 'Resume target: finish the resume-signal choreography.' },
    { beatId: 'c-beat-4', status: 'planned' as const, note: 'Failure-memory beat not started.' },
    { beatId: 'c-beat-5', status: 'planned' as const, note: 'Handover beat not started.' },
    { beatId: 'c-beat-6', status: 'planned' as const, note: 'Ending not started.' },
  ],
  decisions: [
    { id: 'dec_lab_1', summary: 'Dark stage with bright single-accent shapes per beat', rejected: 'Light paper background (owner rejected)', at: 1 },
  ],
  openQuestions: ['Should the ending reuse the hook mark or introduce a new wave motif?'],
  updatedAt: 1,
};
