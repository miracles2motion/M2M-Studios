import { createEmptyIntentLedger, motionDocSchema, type ProjectRecord } from '../types/motionDoc';
import { M2M_BUILD_ISO, M2M_ENGINE_VERSION, M2M_GIT_SHA } from '../version';

/**
 * v0.14.0 (G1): blank-project creation lives in its own three/template-free
 * leaf so the store (and therefore the /projects entry graph) never imports
 * the heavy starterProjects template registry. `starterProjects.ts`
 * re-exports this function for backwards compatibility.
 */
export function createBlankProjectRecord(): ProjectRecord {
  const now = Date.now();
  const id = `proj_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const blankDoc = motionDocSchema.parse({
    title: 'Untitled Motion Film',
    templateId: 'blank',
    brandKit: { name: 'M2 Studio', accent: '#7C5CFF', secondary: '#23B5D3', origin: 'applicationDefault' },
    audio: { soundPack: 'silent', musicBed: 'none', sfxEnabled: false, musicEnabled: false, selectionSource: 'unset' },
    renderMode: '2.5dSpatial',
    format: { aspectRatio: '9:16', resolutionTier: '1080p', fps: 30, posterizeFps: 0, seamlessLoop: false },
    background: {
      family: 'grid',
      preset: 'swissHairlineGrid',
      stageMood: 'warmPaper',
      textZoneClearMask: true,
      counterLightTone: 'brand',
    },
    typography: { archetype: 'geometricModern', entranceMode: 'wordBlurRise' },
    beats: [
      {
        id: 'beat-1',
        role: 'hook',
        durationSec: 3.0,
        transitionOut: 'blurCrossfade',
        camera: { preset: 'frontClean', pitchX: 0, yawY: 0, rollZ: 0, zoom: 1.0, dof: 0.1 },
        layers: [],
      },
    ],
  });

  return {
    id,
    projectOrigin: 'created',
    createdAt: now,
    updatedAt: now,
    doc: blankDoc,
    rail: [
      {
        id: `rail_${now}`,
        at: now,
        role: 'system',
        text: 'Blank canvas ready. Double-tap the stage to place text, open "+ Add" to drop components, or ask the AI Co-Director.',
      },
    ],
    opLog: [
      {
        id: `op_${now}`,
        at: now,
        source: 'user',
        action: 'create_blank_project',
        summary: 'Created blank 1-beat motion canvas',
        qaScoreAfter: 100,
      },
    ],
    aiFlightLog: [],
    intentLedger: createEmptyIntentLedger(),
    createdWith: { appVersion: M2M_ENGINE_VERSION, gitSha: M2M_GIT_SHA, buildIso: M2M_BUILD_ISO },
  };
}
