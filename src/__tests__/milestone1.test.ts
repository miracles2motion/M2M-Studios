import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createStarterProjectRecord, STARTER_TEMPLATES } from '../data/starterProjects';
import { importProjectJson, serializeProjectJson } from '../export/projectJson';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { getProject, listProjects, saveProject } from '../persist/db';
import { redactSecrets } from '../persist/redactSecrets';
import { useStudioStore } from '../store/studioStore';
import {
  AI_PROVIDER_PRESETS,
  PIXEL_MATRIX,
  m2mProjectExportSchema,
  motionDocSchema,
} from '../types/motionDoc';

describe('Milestone 1 — Core MotionDoc, Persistence, Undo/Redo & Flight-Recorder Export', () => {
  it('validates all starter templates and guarantees even-pixel H.264 dimensions across 24 aspect×resolution cells', () => {
    for (const tpl of STARTER_TEMPLATES) {
      const parsed = motionDocSchema.parse(tpl.doc);
      const qa = lintMotionDoc(parsed);
      expect(qa.score).toBeGreaterThanOrEqual(90);
    }

    for (const aspect of Object.keys(PIXEL_MATRIX) as Array<keyof typeof PIXEL_MATRIX>) {
      for (const tier of Object.keys(PIXEL_MATRIX[aspect]) as Array<keyof (typeof PIXEL_MATRIX)[typeof aspect]>) {
        const { width, height } = PIXEL_MATRIX[aspect][tier];
        expect(width % 2).toBe(0);
        expect(height % 2).toBe(0);
      }
    }
  });

  it('includes first-class Meta AI (api.meta.ai) and Meta Llama Official API presets in uncapped BYOK catalog', () => {
    const metaAi = AI_PROVIDER_PRESETS.find((p) => p.id === 'meta-ai');
    const metaLlama = AI_PROVIDER_PRESETS.find((p) => p.id === 'meta-llama');

    expect(metaAi).toBeDefined();
    expect(metaAi?.baseUrl).toBe('https://api.meta.ai/v1');
    expect(metaAi?.defaultModels).toContain('muse-spark-1.3');

    expect(metaLlama).toBeDefined();
    expect(metaLlama?.baseUrl).toBe('https://api.llama.com/compat/v1');
    expect(metaLlama?.defaultModels).toContain('Llama-4-Maverick-17B-128E-Instruct-FP8');
  });

  it('persists and recovers projects cleanly through IndexedDB', async () => {
    const rec = createStarterProjectRecord('saas-launch-16x9');
    await saveProject(rec);
    const loaded = await getProject(rec.id);
    expect(loaded).not.toBeNull();
    expect(loaded?.doc.title).toBe('Zero-Friction Release Pipeline');

    const all = await listProjects();
    expect(all.some((p) => p.id === rec.id)).toBe(true);
  });

  it('supports 50-step transactional Undo/Redo without mutating historical snapshots', async () => {
    const store = useStudioStore.getState();
    const created = await store.createNewProject('editorial-explainer-9x16');
    expect(created.doc.beats.length).toBe(6);

    for (let i = 1; i <= 55; i++) {
      useStudioStore.getState().mutateDoc('step_title', `Rename ${i}`, (d) => ({
        ...d,
        title: `Film Version ${i}`,
      }));
    }

    expect(useStudioStore.getState().undoStack.length).toBe(50);
    expect(useStudioStore.getState().activeProject?.doc.title).toBe('Film Version 55');

    useStudioStore.getState().undo();
    expect(useStudioStore.getState().activeProject?.doc.title).toBe('Film Version 54');

    useStudioStore.getState().redo();
    expect(useStudioStore.getState().activeProject?.doc.title).toBe('Film Version 55');
  });

  it('round-trips project.json with Flight-Recorder telemetry and hard-redacts all API keys & PATs', () => {
    const rec = createStarterProjectRecord('tactile-clay-1x1');
    const fakeAnthropic = ['sk-ant', 'testfixture1234567890'].join('-');
    const fakeLlama = ['LLM', '9876543210abcdef'].join('|');
    const fakePat = ['github_pat', '1234567890abcdef'].join('_');
    const fakeOpenAi = ['sk', '1234567890abcdef'].join('-');

    rec.aiFlightLog.push({
      turnId: 'turn_test_1',
      at: Date.now(),
      phase: 'patch',
      provider: 'meta-llama',
      model: 'Llama-4-Maverick-17B-128E-Instruct-FP8',
      httpStatus: 401,
      timing: { ttftMs: null, totalMs: 142, streamChunks: 0, aborted: false },
      promptDigest: { aspectRatio: '1:1', renderMode: '3dTactileClay', beatCount: 4, lockedPaths: [] },
      rawModelOutput: '',
      openUiParse: { validStatements: 0, recoveredStatements: 0, syntaxWarnings: [], unknownComponents: [] },
      linterReactions: { autoHealed: [], rejectedOps: [], autoRetryTriggered: false },
      error: {
        code: '401_UNAUTHORIZED',
        message: `Invalid header Bearer ${fakeAnthropic} or ${fakeLlama} or ${fakePat}`,
      },
    });

    const json = serializeProjectJson({
      project: rec,
      includeDiagnostics: true,
      uiInteractionLog: [{ at: Date.now(), route: '/studio/test', event: 'click_export', detail: { apiKey: fakeOpenAi } }],
      renderDiagnostics: [],
    });

    expect(json).not.toContain(fakeAnthropic);
    expect(json).not.toContain(fakeLlama);
    expect(json).not.toContain(fakePat);
    expect(json).not.toContain(fakeOpenAi);
    expect(json).toContain('[REDACTED]');

    const validated = m2mProjectExportSchema.parse(JSON.parse(json));
    expect(validated.format).toBe('m2m-studio/1');
    expect(validated.diagnostics?.aiFlightLog.length).toBe(1);

    const reimported = importProjectJson(json);
    expect(reimported.doc.title).toBe('Tactile Ideas That Stick');
    expect(reimported.aiFlightLog.length).toBe(1);

    const directRedaction = redactSecrets({
      authorization: 'Bearer secret_token_value_12345',
      nested: 'Key AIzaSyD1234567890abcdefghijk leaked',
    });
    expect(directRedaction.authorization).toBe('[REDACTED]');
    expect(directRedaction.nested).toContain('[REDACTED]');
  });
});
