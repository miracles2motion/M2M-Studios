import { describe, expect, it } from 'vitest';
import { resolveOpenStudioMode } from '../shell/StudioModeSwitch';

describe('resolveOpenStudioMode', () => {
  const make = (overrides: Record<string, unknown> = {}): any => ({
    id: 'proj_test',
    createdAt: 1,
    updatedAt: 1,
    doc: {
      title: 'Test',
      templateId: 'blank',
      beats: [{ id: 'b1', layers: [] }],
      format: { aspectRatio: '9:16', resolutionTier: '1080p', fps: 30, posterizeFps: 0, seamlessLoop: false },
      brandKit: { name: 'M2', accent: '#7C5CFF', secondary: '#23B5D3', origin: 'applicationDefault' },
      audio: { soundPack: 'silent', musicBed: 'none', sfxEnabled: false, musicEnabled: false, selectionSource: 'unset' },
      renderMode: '2.5dSpatial',
      background: { family: 'grid', preset: 'swissHairlineGrid', stageMood: 'warmPaper', textZoneClearMask: true, counterLightTone: 'brand' },
      typography: { archetype: 'geometricModern', entranceMode: 'wordBlurRise' },
    },
    implementationPlan: null,
    studioMode: 'plan',
    projectOrigin: undefined,
    ...overrides,
  });

  it('imported origin → editor regardless of persisted studioMode', () => {
    expect(resolveOpenStudioMode(make({ projectOrigin: 'imported', studioMode: 'build' }))).toBe('editor');
  });

  it('template origin → plan', () => {
    expect(resolveOpenStudioMode(make({ projectOrigin: 'template', studioMode: 'build' }))).toBe('plan');
  });

  it('created/legacy (undefined origin) with built beats → build', () => {
    expect(resolveOpenStudioMode(make({ projectOrigin: 'created', doc: { ...make().doc, beats: [{ id: 'b1', layers: [{}] }] } }))).toBe('build');
  });

  it('created/legacy (undefined origin) with no beats and no plan → plan', () => {
    expect(resolveOpenStudioMode(make({ projectOrigin: 'created' }))).toBe('plan');
  });

  it('created/legacy (undefined origin) with complete plan → build', () => {
    expect(resolveOpenStudioMode(make({
      projectOrigin: 'created',
      implementationPlan: { status: 'complete', beats: [], source: 'agent', title: 'test', id: 'plan_1', promise: '' },
    }))).toBe('build');
  });

  it('created/legacy (undefined origin) with paused plan → build (pause does not force Plan)', () => {
    expect(resolveOpenStudioMode(make({
      projectOrigin: 'created',
      implementationPlan: { status: 'paused', beats: [], source: 'agent', title: 'test', id: 'plan_1', promise: '', handoverSnapshot: null },
    }))).toBe('build');
  });

  it('legacy project (undefined origin) with beats but no plan → build (watchable film)', () => {
    expect(resolveOpenStudioMode(make({
      projectOrigin: undefined,
      doc: { ...make().doc, beats: [{ id: 'b1', layers: [{}] }] },
    }))).toBe('build');
  });
});
