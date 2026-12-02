import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  buildFailureDigest, buildHandoverPacket, extractOwnerDecision, guardFinishedBeats,
  isContinueRequest, isRetryableProviderError, resolveFailoverCandidate, resumeTarget, summarizeRailHistory,
} from '../ai/continuity';
import { buildCoDirectorSystemPrompt, formatRecentRailHistory } from '../ai/coDirectorBrain';
import { createStarterProjectRecord } from '../data/starterProjects';
import { saveProject } from '../persist/db';
import { useStudioStore } from '../store/studioStore';
import { buildProjectJsonExport, importProjectJson } from '../export/projectJson';
import { ensureIntentLedger, projectRecordSchema, type AIFlightEntry, type ProjectRecord, type RailEntry } from '../types/motionDoc';

const lab = () => createStarterProjectRecord('phase55-continuity-lab');
const railEntry = (role: RailEntry['role'], text: string, at = 0): RailEntry => ({ id: `r${at}_${Math.random()}`, at, role, text });
const flight = (status: string, message: string): AIFlightEntry => ({
  turnId: `t${Math.random()}`, at: Date.now(), phase: 'build', provider: 'p', model: 'm', httpStatus: 200,
  timing: { ttftMs: 1, totalMs: 2, streamChunks: 1 },
  execution: { status: status as AIFlightEntry['execution'] extends { status: infer S } ? S : never, message },
} as unknown as AIFlightEntry);

describe('Phase 5.5 — Intent & Progress Ledger', () => {
  it('seeds the Continuity Lab ledger and round-trips through the project schema (cross-session durability)', () => {
    const record = lab();
    expect(record.intentLedger.beats.find((b) => b.beatId === 'c-beat-1')?.status).toBe('owner-approved');
    const restored = projectRecordSchema.parse(JSON.parse(JSON.stringify(record)));
    expect(restored.intentLedger.decisions[0].rejected).toContain('Light paper');
    expect(ensureIntentLedger(undefined).beats).toEqual([]);
  });

  it('export/import carries the ledger (provider-agnostic project record)', () => {
    const record = lab();
    const exported = buildProjectJsonExport({ project: record, includeDiagnostics: false, uiInteractionLog: [], renderDiagnostics: [] });
    const imported = importProjectJson(JSON.stringify(exported));
    expect(imported.intentLedger?.goal).toContain('durable continuity');
    expect(imported.intentLedger?.beats.find((b) => b.beatId === 'c-beat-3')?.status).toBe('in-progress');
  });
});

describe('Phase 5.5 — Pre-ledger backfill (owner export diagnosis, v0.07.92)', () => {
  it('reopening a pre-ledger project reconstructs honest beat progress from the op log', async () => {
    const record = lab();
    const legacy: ProjectRecord = { ...record, intentLedger: { goal: '', beats: [], decisions: [], openQuestions: [], updatedAt: 0 }, opLog: [{ id: 'op1', at: 1, source: 'agent', action: 'agent_explicit_edit', summary: 'built', qaScoreAfter: 90 }] };
    await saveProject(legacy);
    const ok = await useStudioStore.getState().openProject(legacy.id);
    expect(ok).toBe(true);
    const ledger = useStudioStore.getState().activeProject?.intentLedger;
    expect(ledger?.beats.length).toBe(record.doc.beats.length);
    expect(ledger?.beats[0].status).toBe('done');
    expect(ledger?.beats[0].note).toContain('Backfilled on open');
  });
});

describe('Phase 5.5 — Resume protocol & finished-beat guard', () => {
  it('"continue" names the in-progress beat; finished beats report nothing to resume', () => {
    const record = lab();
    expect(isContinueRequest('continue')).toBe(true);
    expect(isContinueRequest('continue building the mechanism beat with more detail please')).toBe(false);
    expect(resumeTarget(record.intentLedger, record.doc)?.beatId).toBe('c-beat-3');
    const allDone: ProjectRecord = { ...record, intentLedger: { ...record.intentLedger, beats: record.intentLedger.beats.map((b) => ({ ...b, status: 'done' as const })) } };
    expect(resumeTarget(allDone.intentLedger, allDone.doc)).toBeNull();
  });

  it('return-and-continue: wholesale rebuild of an owner-approved beat is blocked; scoped edits pass; override words unblock', () => {
    const record = lab();
    const doc = structuredClone(record.doc);
    const wholesale = structuredClone(doc);
    wholesale.beats[0].layers = wholesale.beats[0].layers.filter((layer) => layer.id === 'c-t-1').map((layer) => ({ ...layer, x: 20 }));
    wholesale.beats[0].layers.push({ ...structuredClone(doc.beats[1].layers[1]), id: 'intruder' });
    const blocked = guardFinishedBeats(doc, wholesale, record.intentLedger, 'make beat 1 different');
    expect(blocked.blockedBeatIds).toContain('c-beat-1');

    const scoped = structuredClone(doc);
    scoped.beats[0].layers = scoped.beats[0].layers.map((layer) => (layer.id === 'c-s-1' ? { ...layer, x: 54 } : layer));
    expect(guardFinishedBeats(doc, scoped, record.intentLedger, 'nudge the mark right').blockedBeatIds).toEqual([]);
    expect(guardFinishedBeats(doc, wholesale, record.intentLedger, 'rebuild beat 1 from scratch').blockedBeatIds).toEqual([]);
    // untouched finished beats produce zero diff and are never blocked
    expect(guardFinishedBeats(doc, structuredClone(doc), record.intentLedger, 'continue').blockedBeatIds).toEqual([]);
  });

  it('no false continuity: the resume prompt refuses to invent progress when everything is done', () => {
    const record = lab();
    const allDone: ProjectRecord = { ...record, intentLedger: { ...record.intentLedger, beats: record.intentLedger.beats.map((b) => ({ ...b, status: 'owner-approved' as const })) } };
    const prompt = buildCoDirectorSystemPrompt({ project: allDone, selectedBeatId: null, selectedLayerId: null, userPrompt: 'continue' });
    expect(prompt).toContain('every beat is done or owner-approved');
    expect(prompt).toContain('Do not rebuild anything');
    const mid = buildCoDirectorSystemPrompt({ project: record, selectedBeatId: null, selectedLayerId: null, userPrompt: 'continue' });
    expect(mid).toContain('Resume Here');
    expect(mid).toContain('c-beat-3');
  });
});

describe('Phase 5.5 — Failure memory & when-stuck playbook', () => {
  it('distills rejected constructions from the flight recorder and injects them into the prompt', () => {
    const log = [flight('rejected', 'Layer lamp-9 does not exist.'), flight('rejected', 'Layer lamp-9 does not exist.'), flight('committed', 'Applied 2 layer change(s).')];
    const digest = buildFailureDigest(log);
    expect(digest).toContain('FAILURE MEMORY');
    expect(digest).toContain('when stuck');
    expect(digest).toContain('×2');
    const record = { ...lab(), aiFlightLog: log };
    expect(buildCoDirectorSystemPrompt({ project: record, selectedBeatId: null, selectedLayerId: null, userPrompt: 'fix it' })).toContain('FAILURE MEMORY');
  });
});

describe('Phase 5.5 — Structured compaction (no raw truncation, no silent drops)', () => {
  it('a turn-3 decision and approvals survive to turn 25; recent turns stay verbatim', () => {
    const rail: RailEntry[] = [railEntry('user', 'Decision: use the teal accent, never orange', 1), railEntry('agent', 'Applied 1 layer change(s).', 2)];
    for (let i = 3; i <= 28; i++) rail.push(railEntry(i % 2 ? 'user' : 'agent', `Turn ${i} discussion about spacing and timing details that rambles on for a while to consume budget ${'x'.repeat(120)}`, i));
    rail.push(railEntry('user', 'That looks good, approved', 29));
    const summary = summarizeRailHistory(rail, 3000);
    expect(summary.text).toContain('teal accent');
    expect(summary.text).toContain('approved');
    expect(summary.compactedTurns).toBeGreaterThan(0);
    expect(summary.text.length).toBeLessThanOrEqual(3400);
    expect(formatRecentRailHistory({ ...lab(), rail })).toContain('CONVERSATION DIGEST');
  });

  it('captures only explicitly-marked owner decisions', () => {
    expect(extractOwnerDecision('Decision: keep the serif titles')).toBe('keep the serif titles');
    expect(extractOwnerDecision('Remember: no orange anywhere')).toBe('no orange anywhere');
    expect(extractOwnerDecision('make it pop more')).toBeNull();
  });
});

describe('Phase 5.5 — Provider handover & failover', () => {
  it('429/timeout/5xx are retryable; 400/auth are not', () => {
    expect(isRetryableProviderError({ ok: false, httpStatus: 429 })).toBe(true);
    expect(isRetryableProviderError({ ok: false, httpStatus: 503 })).toBe(true);
    expect(isRetryableProviderError({ ok: false, httpStatus: null, error: { code: 'provider_rate_limited' } })).toBe(true);
    expect(isRetryableProviderError({ ok: false, httpStatus: 400 })).toBe(false);
    expect(isRetryableProviderError({ ok: true, httpStatus: 200 })).toBe(false);
  });

  it('failover picks the next configured provider with key + model, skipping the failed one', () => {
    const profiles = {
      a: { providerId: 'a', apiKey: 'k', model: 'm1' },
      b: { providerId: 'b', apiKey: '', model: 'm2' },
      c: { providerId: 'c', apiKey: 'k2', model: 'm3' },
    };
    expect(resolveFailoverCandidate(profiles, 'a', ['a', 'b', 'c'])).toEqual({ providerId: 'c', model: 'm3' });
    expect(resolveFailoverCandidate(profiles, 'a', ['a', 'b'])).toBeNull();
  });

  it('the handover packet carries goal, per-beat status, decisions and resume protocol for any provider', () => {
    const packet = buildHandoverPacket(lab());
    expect(packet).toContain('M2M CONTINUITY HANDOVER');
    expect(packet).toContain('owner-approved');
    expect(packet).toContain('rejected alternative: Light paper background');
    expect(packet).toContain('Resume protocol');
    expect(packet).toContain('c-beat-3');
  });
});
