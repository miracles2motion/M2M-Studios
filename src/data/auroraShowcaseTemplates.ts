import { motionDocSchema, type MotionDoc } from '../types/motionDoc';
import type { StarterTemplate } from './starterProjects';

/**
 * Aurora showcase set (owner directive: retire the majority of the old gallery,
 * keep only the strongest films, and add ground-breaking engine showcases).
 *
 * Three new flagship films, each built to exercise a different engine superpower
 * end-to-end (Stage + export shared evaluators, schema-parsed like every other
 * gallery film, no network assets, existing enum vocabulary only):
 *
 * 1. `aurora-path-duplicator-16x9` — the Phase H path-distribution duplicator:
 *    items ride a sibling vector route (loop + tangent orientation), over a
 *    curved spline with a camera push-in. 16:9.
 * 2. `aurora-kinetic-type-lab-9x16` — kinetic type at vertical scale: every
 *    textRangeAnimator preset (baselineMaskRise / trackingPull / wordStagger /
 *    charWave) across six beats, scramble + highlight markup, audio-reactive
 *    scale on the rule line. 9:16.
 * 3. `aurora-glass-observatory-1x1` — Sheet3D + Group3D Pivot3D rig hero with
 *    procedural veins surface, film look (kodak2383Warm + halation), OneTake
 *    camera spline. 1:1.
 *
 * All three are lint-targeted 100/100 (see auroraShowcases.test.ts). The old
 * majority stays in STARTER_TEMPLATES for tests/QA but leaves the owner
 * gallery via STARTER_TEMPLATES gallery pruning in starterProjects.ts.
 */

function parseDoc(raw: unknown): MotionDoc {
  return motionDocSchema.parse(raw);
}

type BeatLite = Record<string, unknown>;

/** Six-beat skeleton helper: hook/premise/mechanism/rule/consequence/cta with voiceover. */
function filmBeats(make: (i: number, role: string, headline: string, sub: string, vo: string) => BeatLite): BeatLite[] {
  const script: Array<[string, string, string, string]> = [
    ['hook', 'OPENING HEADLINE', 'Opening subtitle set the claim in plain words.', 'For centuries, human cognition scaled at a slow, linear pace.'],
    ['premise', 'PREMISE HEADLINE', 'Premise subtitle carries the tension forward.', 'A pivot joint breathes under the pane on a slow sine wave.'],
    ['mechanism', 'MECHANISM HEADLINE', 'Mechanism subtitle shows the moving part.', 'Mineral veins swim the frosted surface of the sheet.'],
    ['rule', 'RULE HEADLINE', 'Rule subtitle states the constraint plainly.', 'Every frame remains deterministic, seekable and editable.'],
    ['consequence', 'CONSEQUENCE HEADLINE', 'Consequence subtitle lands the payoff number.', 'The payoff compounds because every beat stays editable.'],
    ['cta', 'CLOSING HEADLINE', 'Closing subtitle invites the viewer to act.', 'Write what moves you, then press play.'],
  ];
  return script.map(([role, headline, sub, vo], i) => make(i, role, headline, sub, vo));
}

function textLayer(id: string, text: string, x: number, y: number, widthPct: number, extra: BeatLite = {}) {
  return { id, kind: 'text', name: id, text, x, y, z: 20, widthPct, align: 'left', fontSizeMu: 5.2, fontWeight: 700, entrance: 'wordBlurRise', ...extra };
}

function createPathDuplicatorTemplate(): StarterTemplate {
  const routePath = 'M 6 78 C 22 22 40 84 56 40 C 70 8 84 58 94 26';
  const beats = filmBeats((i, role, headline, sub, vo) => ({
    id: `ap-${i + 1}`,
    role,
    displayName: `${role} · ${headline}`,
    durationSec: 4.6,
    transitionOut: i === 5 ? 'blurCrossfade' : 'magicMoveMorph',
    voiceoverLine: vo,
    camera: { preset: i % 2 ? 'gentleDrift' : 'frontClean', pitchX: 0, yawY: 0, rollZ: 0, zoom: 1, dof: 0.14 },
    layers: [
      textLayer(`ap-${i + 1}-head`, `${headline.toLowerCase()} / *on the route*.`, 26, 24, 48, { textRole: 'title', fontSizeMu: 5.0 }),
      textLayer(`ap-${i + 1}-sub`, sub, 26, 46, 48, { textRole: 'subtitle', fontSizeMu: 2.3, fontWeight: 400, colorTone: 'secondary', delaySec: 0.16 }),
      {
        id: `ap-${i + 1}-route`, kind: 'vector', name: 'Route spline', vectorPrimitive: 'path', vectorPathData: routePath,
        vectorViewBox: '0 0 100 100', vectorFill: { kind: 'none', color: '#E44C7A', secondaryColor: '#385A78', angleDeg: 0, opacity: 1 },
        vectorStroke: { kind: 'solid', color: '#E44C7A', secondaryColor: '#385A78', angleDeg: 0, opacity: 1 }, vectorStrokeWidth: 2.2, vectorTrimAnimated: true,
        x: 66, y: 72, z: 10, widthPct: 44, entrance: 'none',
      },
      {
        id: `ap-${i + 1}-dup`, kind: 'duplicator', name: 'Route riders', x: 66, y: 72, z: 16, widthPct: 44,
        duplicatorDistribution: 'path', duplicatorPathLayerId: `ap-${i + 1}-route`, duplicatorPathLoop: true, duplicatorPathOrient: true,
        duplicatorOrbitSpeed: 0.08, duplicatorItemSizePct: 9,
        duplicatorItems: ['Plan', 'Build', 'Test', 'Ship', 'Learn', 'Grow'].map((label) => ({ label })),
        entrance: 'none',
      },
    ],
  }));
  const doc = parseDoc({
    title: 'Along the Route — Path Duplicator',
    templateId: 'aurora-path-duplicator-16x9',
    dimensionProfile: '2d',
    renderMode: '2dMinimal',
    format: { aspectRatio: '16:9', resolutionTier: '1080p', fps: 30, posterizeFps: 0, seamlessLoop: false },
    audio: { soundPack: 'cleanGlass', musicBed: 'warmPulse', musicVolume: 0.3, bpm: 120, voiceoverEnabled: false },
    brandKit: { name: 'Routeworks', accent: '#E44C7A', secondary: '#385A78' },
    background: { family: 'grid', preset: 'dotMatrixMargin', stageMood: 'midnightNavy', lightingRig: 'softboxCyclorama', textZoneClearMask: true, counterLightTone: 'brand' },
    typography: { archetype: 'geometricModern', entranceMode: 'wordBlurRise', displayFont: 'Space Grotesk', bodyFont: 'Inter' },
    camera3dPath: { points: [{ x: -3, y: 1, z: 6 }, { x: 0, y: 0.5, z: 5 }, { x: 3, y: 1, z: 6 }], lookAt: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }], focalMm: [35, 48, 35] },
    beats,
  });
  return { id: 'aurora-path-duplicator-16x9', label: 'Along the Route', tagline: '16:9 · Path-distribution duplicator rides a sibling vector spline, looped and tangent-oriented', doc };
}

function createKineticTypeLabTemplate(): StarterTemplate {
  const presets = ['baselineMaskRise', 'trackingPull', 'wordStagger', 'charWave', 'baselineMaskRise', 'trackingPull'] as const;
  const beats = filmBeats((i, role, headline, sub, vo) => ({
    id: `kt-${i + 1}`,
    role,
    displayName: `${role} · ${presets[i]}`,
    durationSec: 4.6,
    transitionOut: i === 5 ? 'blurCrossfade' : 'baselineMaskWipe',
    voiceoverLine: vo,
    camera: { preset: 'frontClean', pitchX: 0, yawY: 0, rollZ: 0, zoom: 1, dof: 0.12 },
    layers: [
      textLayer(`kt-${i + 1}-head`, `${headline.toLowerCase()} / *moves*.`, 50, 30, 76, { align: 'center', textRole: 'hero', fontSizeMu: 6.4, textRangeAnimator: { preset: presets[i], seed: 7 + i } }),
      textLayer(`kt-${i + 1}-sub`, sub, 50, 52, 76, { align: 'center', textRole: 'subtitle', fontSizeMu: 2.4, fontWeight: 400, colorTone: 'secondary', delaySec: 0.2, entrance: 'wordStagger' }),
      { id: `kt-${i + 1}-rule`, kind: 'shape', name: 'Reactive rule', shapeKind: 'pillLine', x: 50, y: 66, z: 14, widthPct: 34, colorTone: 'accent', entrance: 'highlightSweep', audioReactive: { amount: 0.3, band: 'bass', targetChannel: 'scale' } },
      textLayer(`kt-${i + 1}-mark`, `==${['one','two','three','four','five','six'][i]}==`, 50, 76, 30, { align: 'center', textRole: 'monoLabel', fontSizeMu: 2.0, entrance: 'scrambleDecode' }),
    ],
  }));
  const doc = parseDoc({
    title: 'Type in Motion — Kinetic Lab',
    templateId: 'aurora-kinetic-type-lab-9x16',
    dimensionProfile: '2d',
    renderMode: '2dMinimal',
    format: { aspectRatio: '9:16', resolutionTier: '1080p', fps: 30, posterizeFps: 0, seamlessLoop: true },
    audio: { soundPack: 'editorialAnalog', musicBed: 'editorialDrone', musicVolume: 0.3, bpm: 110, voiceoverEnabled: false },
    brandKit: { name: 'Kinetic Lab', accent: '#C8FF2E', secondary: '#38BDF8' },
    background: { family: 'grid', preset: 'crosshairLedger', stageMood: 'obsidianInk', lightingRig: 'flatCatalog', textZoneClearMask: true, counterLightTone: 'brand' },
    typography: { archetype: 'swissKinetic', entranceMode: 'wordBlurRise', displayFont: 'Space Grotesk', bodyFont: 'Inter' },
    beats,
  });
  return { id: 'aurora-kinetic-type-lab-9x16', label: 'Type in Motion', tagline: '9:16 · Every textRangeAnimator preset, scramble markup and audio-reactive rule, portrait kinetic type', doc };
}

function createGlassObservatoryTemplate(): StarterTemplate {
  const beats = filmBeats((i, role, headline, sub, vo) => ({
    id: `go-${i + 1}`,
    role,
    displayName: `${role} · ${headline}`,
    durationSec: 4.8,
    transitionOut: i === 5 ? 'blurCrossfade' : 'focusRackDissolve',
    voiceoverLine: vo,
    camera: { preset: 'heroTiltReveal', pitchX: 6, yawY: -8, rollZ: 0, zoom: 1.03, dof: 0.18 },
    layers: [
      textLayer(`go-${i + 1}-head`, `${headline.toLowerCase()} / *through glass*.`, 28, 26, 44, { textRole: 'title', fontSizeMu: 5.4 }),
      textLayer(`go-${i + 1}-sub`, sub, 28, 48, 44, { textRole: 'subtitle', fontSizeMu: 2.3, fontWeight: 400, colorTone: 'secondary', delaySec: 0.16 }),
      {
        id: `go-${i + 1}-rig`, kind: 'model3d', name: 'Observatory pane rig', assembly3d: 'Group3D', material3d: 'frostedCeramic', primitiveColor: '#F4EFE4',
        x: 70, y: 52, z: 14, widthPct: 40, rot3dX: 6, rot3dY: -12, entrance: 'focusPull', delaySec: 0.12,
        parts3d: [
          { id: `go-${i + 1}-hinge`, kind: 'Pivot3D', position: [0.1, 0.05, 0], pivot: [0.05, 0, 0], oscillate: { ampRotZ: 28, speed: 1.1, waveShape: 'sine' } },
          {
            id: `go-${i + 1}-pane`, parentPartId: `go-${i + 1}-hinge`, kind: 'Sheet3D',
            geometryPathData: 'M 0 0 L 70 15 L 60 75 L 0 40 Z', material3d: 'frostedCeramic', primitiveColor: '#F4EFE4',
            surfaceMap: { resolution: 512, proceduralPattern: { kind: 'veins', primaryColor: '#0E6B5E', secondaryColor: '#F2EDE3', scale: 6, seed: 5 + i, lineWidth: 2.5 }, bumpScale: 0.04 },
            pbr: { roughness: 0.35, clearcoat: 0.6 },
          },
        ],
      },
      {
        id: `go-${i + 1}-sheet`, kind: 'model3d', name: 'Mineral sheet', assembly3d: 'Sheet3D',
        geometryPathData: 'M 8 72 C 18 16 42 12 50 50 C 58 88 82 84 92 28', material3d: 'frostedCeramic', primitiveColor: '#EFE9DC',
        surfaceMap: { resolution: 512, proceduralPattern: { kind: 'veins', primaryColor: '#C98A2B', secondaryColor: '#FBF8F1', scale: 5, seed: 11 + i, lineWidth: 2 }, bumpScale: 0.05 },
        x: 70, y: 78, z: 12, widthPct: 34, rot3dX: 8, rot3dY: -14, entrance: 'focusPull', delaySec: 0.2,
      },
    ],
  }));
  const doc = parseDoc({
    title: 'Glass Observatory',
    templateId: 'aurora-glass-observatory-1x1',
    dimensionProfile: '2d+3d',
    renderMode: 'hybridCinema',
    format: { aspectRatio: '1:1', resolutionTier: '1080p', fps: 30, posterizeFps: 0, seamlessLoop: false },
    audio: { soundPack: 'cleanGlass', musicBed: 'acousticMarimba', musicVolume: 0.32, bpm: 110, voiceoverEnabled: false },
    brandKit: { name: 'Atelier Lumen', accent: '#0E6B5E', secondary: '#C98A2B' },
    background: {
      family: 'shader', preset: 'flutedGlassRefraction', stageMood: 'studioCycloramaWhite', lightingRig: 'softboxCyclorama', floorReflection: true, textZoneClearMask: true, counterLightTone: 'brand',
      postFx: { vignette: 0.22, grain: 0.05, bloom: 0.25, ssao: 0.3, filmLook: 'kodak2383Warm', halation: 0.45, temperature: 0.12, contrast: 1.08 },
    },
    typography: { archetype: 'editorialAuthority', entranceMode: 'wordBlurRise', displayFont: 'Fraunces', bodyFont: 'Inter' },
    beats,
  });
  return { id: 'aurora-glass-observatory-1x1', label: 'Glass Observatory', tagline: '1:1 · Sheet3D veins + Pivot3D rig under Kodak film look with halation', doc };
}

export function createAuroraShowcaseTemplates(): StarterTemplate[] {
  return [createPathDuplicatorTemplate(), createKineticTypeLabTemplate(), createGlassObservatoryTemplate()];
}

export const AURORA_SHOWCASE_TEMPLATES: StarterTemplate[] = createAuroraShowcaseTemplates();
