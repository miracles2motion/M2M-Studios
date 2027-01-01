import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

/**
 * Showcase templates for the next-gen work: auto-layout containers, nested components with override slots,
 * `==highlight==` rich text, bloom, global layers, musical timing, layer shadows, audio-reactive scale,
 * the sphere3D duplicator, cursor and connector primitives (2D), and the massive swarm, spiral and lissajous
 * formations, SSAO and the splat background (3D).
 *
 * Owner-facing fixtures for testing and export, not finished films. The 3D template id keeps the
 * `alien-3d-` prefix, because the model3d guard in the registry tests exempts only that prefix.
 * Every template is parsed through motionDocSchema when this module loads, and is checked for lint and
 * lint results by `nextGenShowcase.test.ts`.
 */
export interface ShowcaseTemplate {
  id: string;
  label: string;
  tagline: string;
  doc: MotionDoc;
}

const CARD = 'show-card';

const flat2d = (id: string, title: string, beats: unknown[], extra: Record<string, unknown> = {}): MotionDoc => motionDocSchema.parse({
  title,
  templateId: id,
  renderMode: '2dMinimal',
  format: { aspectRatio: '16:9', resolutionTier: '1080p', fps: 30, posterizeFps: 0, seamlessLoop: false },
  audio: { soundPack: 'cleanGlass', sfxEnabled: true, musicBed: 'electricChill', musicEnabled: true, musicVolume: 0.25, bpm: 120 },
  brandKit: { name: title, accent: '#7CFFB2', secondary: '#6A8CFF' },
  background: {
    family: 'grid',
    preset: 'swissHairlineGrid',
    stageMood: 'obsidianInk',
    lightingRig: 'flatCatalog',
    postFx: { vignette: 0.2, grain: 0.04, bloom: 0.35 },
    textZoneClearMask: true,
  },
  typography: { archetype: 'precisionGrotesk', entranceMode: 'wordBlurRise' },
  componentDefinitions: [
    {
      id: 'status-pill',
      name: 'Status pill',
      updatedAt: 0,
      layers: [
        { id: 'pill-bg', kind: 'shape', name: 'Pill', shapeKind: 'highlightBlock', x: 0, y: 0, widthPct: 30, heightScale: 0.5, fillMode: 'solid', colorTone: 'accent', customColor: '#14231B' },
        { id: 'pill-text', kind: 'text', name: 'Pill text', text: 'Status', x: 0, y: 0, widthPct: 26, align: 'center', fontSizeMu: 2.2, fontWeight: 700, colorTone: 'primary' },
      ],
      slots: [
        { id: 'pillText', layerId: 'pill-text', field: 'text' },
        { id: 'pillColor', layerId: 'pill-text', field: 'customColor' },
      ],
    },
  ],
  beats,
  ...extra,
});

const title = (id: string, text: string, y: number, extra: Record<string, unknown> = {}) => ({
  id, kind: 'text', name: 'Title', text, textRole: 'hero', x: 50, y, z: 20, widthPct: 80, align: 'center', fontSizeMu: 4.6, fontWeight: 800, colorTone: 'primary', entrance: 'editorialMaskSlide', ...extra,
});

const footer = (id: string, text: string) => ({ id, kind: 'text', name: 'Footer', text, textRole: 'monoLabel', x: 50, y: 84, z: 18, widthPct: 74, align: 'center', fontSizeMu: 1.7, fontWeight: 500, colorTone: 'secondary' });

const NEXT_GEN_2D = flat2d(
  'm2-next-gen-showcase-16x9',
  'Next-gen showcase',
  [
    {
      id: 'ng-b1', role: 'hook', durationSec: 5.4, transitionOut: 'baselineMaskWipe', displayName: 'Hook · layout and bloom', voiceoverLine: '',
      camera: { preset: 'gentleDrift', pitchX: 0, yawY: 0, rollZ: 0, zoom: 1, dof: 0.1 },
      layers: [
        title('ng-b1-t', 'Layout, ==highlights== and glow', 22, { widthPct: 84 }),
        { id: CARD, kind: 'shape', name: 'Auto-layout card', shapeKind: 'highlightBlock', x: 50, y: 58, z: 8, widthPct: 56, heightScale: 1.4, colorTone: 'accent', shadow: 'elevated', autoLayout: { mode: 'column', gapPct: 3, paddingPct: 3, align: 'start' } },
        { id: 'ng-b1-c1', kind: 'text', name: 'Card line 1', text: 'Children derive their position', layoutParentId: CARD, x: 0, y: 0, z: 9, widthPct: 48, fontSizeMu: 2.4, fontWeight: 600, colorTone: 'primary', align: 'left' },
        { id: 'ng-b1-c2', kind: 'text', name: 'Card line 2', text: 'from the card, not from guessed x and y', layoutParentId: CARD, x: 0, y: 0, z: 9, widthPct: 48, fontSizeMu: 1.9, fontWeight: 500, colorTone: 'secondary', align: 'left' },
        footer('ng-b1-f', 'Auto-layout · ==highlight== pills · bloom'),
      ],
    },
    {
      id: 'ng-b2', role: 'mechanism', durationSec: 4, transitionOut: 'magicMoveMorph', displayName: 'Components · override slots', voiceoverLine: '',
      camera: { preset: 'gentleDrift', pitchX: 0, yawY: 0, rollZ: 0, zoom: 1, dof: 0.1 },
      layers: [
        title('ng-b2-t', 'One component, many instances', 22, { widthPct: 84, audioReactive: { amount: 0.12 } }),
        footer('ng-b2-f', 'Instances fill slots · text and colour overrides'),
      ],
      componentInstances: [
        { id: 'ng-b2-i1', componentId: 'status-pill', x: 30, y: 52, scale: 1.2, overrides: { pillText: { text: 'Booked ✓' }, pillColor: { customColor: '#FFFFFF' } } },
        { id: 'ng-b2-i2', componentId: 'status-pill', x: 70, y: 52, scale: 1.2, overrides: { pillText: { text: 'Approved' }, pillColor: { customColor: '#7CFFB2' } } },
      ],
    },
    {
      id: 'ng-b3', role: 'rule', durationSec: 4, transitionOut: 'baselineMaskWipe', displayName: 'Primitives · sphere3D, cursor, connector', voiceoverLine: '',
      camera: { preset: 'gentleDrift', pitchX: 0, yawY: 0, rollZ: 0, zoom: 1, dof: 0.1 },
      layers: [
        title('ng-b3-t', 'Duplicators, cursors, connectors', 22, { widthPct: 84 }),
        { id: 'ng-b3-dup', kind: 'duplicator', name: 'Sphere duplicator', x: 50, y: 56, z: 8, widthPct: 56, duplicatorDistribution: 'sphere3D', duplicatorRadiusPct: 20, duplicatorItemSizePct: 16, duplicatorOrbitSpeed: 0.4, duplicatorItems: ['Plan', 'Build', 'Test', 'Ship', 'Learn', 'Grow'].map((label) => ({ label })) },
        { id: 'ng-b3-box', kind: 'shape', name: 'Target', shapeKind: 'circleOrb', x: 26, y: 70, z: 9, widthPct: 12, colorTone: 'accent' },
        { id: 'ng-b3-end', kind: 'shape', name: 'Destination', shapeKind: 'circleOrb', x: 74, y: 40, z: 9, widthPct: 12, colorTone: 'secondary' },
        { id: 'ng-b3-conn', kind: 'connector', name: 'Connector', x: 50, y: 55, z: 10, widthPct: 40, connectorFromLayerId: 'ng-b3-box', connectorToLayerId: 'ng-b3-end' },
        { id: 'ng-b3-cursor', kind: 'cursor', name: 'Cursor', x: 26, y: 70, z: 11, widthPct: 4, cursorTargetLayerId: 'ng-b3-end' },
        footer('ng-b3-f', 'sphere3D duplicator · cursor · connector'),
      ],
    },
    {
      id: 'ng-b4', role: 'cta', durationSec: 5.5, transitionOut: 'blurCrossfade', displayName: 'Closing · musical timing', voiceoverLine: '',
      durationBeats: 11,
      camera: { preset: 'frontClean', pitchX: 0, yawY: 0, rollZ: 0, zoom: 1, dof: 0.1 },
      layers: [
        title('ng-b4-t', 'Timed in beats, glowing in place', 34, { widthPct: 84 }),
        { id: 'ng-b4-rule', kind: 'shape', name: 'Divider', shapeKind: 'pillLine', x: 50, y: 50, z: 8, widthPct: 24, colorTone: 'accent', delayBeats: 1 },
        { id: 'ng-b4-sub', kind: 'text', name: 'Subline', text: 'Eleven beats at 120 bpm · ==one== source of truth', x: 50, y: 60, z: 9, widthPct: 70, align: 'center', fontSizeMu: 2.2, fontWeight: 500, colorTone: 'secondary', delayBeats: 2 },
        footer('ng-b4-f', 'Stage and export read the same layers'),
      ],
    },
  ],
  {
    globalLayers: [
      { id: 'ng-global-counter', kind: 'text', name: 'Beat counter', text: '{{beat.index}} / {{beat.total}}', textRole: 'monoLabel', x: 92, y: 6, z: 40, widthPct: 14, align: 'right', fontSizeMu: 1.4, fontWeight: 500, colorTone: 'secondary', placement: 'aboveBeat' },
    ],
  },
);

const ALIEN_NEXT_GEN_BEATS = [
  { title: 'A swarm that spirals up', formation: 'spiral', count: 20000, label: 'Spiral · 20,000 instanced particles' },
  { title: 'Lissajous drift', formation: 'lissajous', count: 12000, label: 'Lissajous · massive tier' },
  { title: 'Gathered into a sphere', formation: 'sphere', count: 4000, label: 'Sphere · massive tier' },
] as const;

const ALIEN_NEXT_GEN_SWARM = motionDocSchema.parse({
  title: 'Next-gen swarm',
  templateId: 'alien-3d-next-gen-swarm-16x9',
  renderMode: 'hybridCinema',
  format: { aspectRatio: '16:9', resolutionTier: '1080p', fps: 30, posterizeFps: 0, seamlessLoop: false },
  audio: { soundPack: 'cleanGlass', sfxEnabled: true, musicBed: 'electricChill', musicEnabled: true, musicVolume: 0.3, bpm: 120 },
  brandKit: { name: 'Next-gen swarm', accent: '#7CFFB2', secondary: '#6A8CFF' },
  background: {
    family: 'grid',
    preset: 'perspectiveHorizonGrid',
    stageMood: 'obsidianInk',
    lightingRig: 'neonEdge',
    postFx: { vignette: 0.25, grain: 0.04, bloom: 0.4, ssao: 0.4 },
    splatBackground: { count: 6000, seed: 7, spread: 6, opacity: 0.5 },
    textZoneClearMask: true,
  },
  typography: { archetype: 'precisionGrotesk', entranceMode: 'wordBlurRise' },
  beats: ALIEN_NEXT_GEN_BEATS.map((beat, i) => ({
    id: `alien-ng-b${i + 1}`,
    role: (['hook', 'mechanism', 'cta'] as const)[i],
    durationSec: 4.2,
    transitionOut: i % 2 ? 'magicMoveMorph' : 'baselineMaskWipe',
    voiceoverLine: '',
    camera: { preset: 'gentleDrift', pitchX: 0, yawY: 0, rollZ: 0, zoom: 1, dof: 0.1 },
    layers: [
      {
        id: `alien-ng-m${i + 1}`,
        kind: 'model3d',
        name: 'Swarm',
        assembly3d: 'VoxelSwarm3D',
        x: 50,
        y: 46,
        z: 12,
        widthPct: 70,
        particleCount: beat.count,
        particleTier: 'massive',
        particleShape3d: 'sphere',
        particlePalette: ['#7CFFB2', '#6A8CFF', '#FFB347'],
        swarmFormation: beat.formation,
        material3d: 'glossyVinylToy',
        entrance: 'focusPull',
        ...(i === 0 ? { audioReactive: { amount: 0.2 } } : {}),
      },
      {
        id: `alien-ng-t${i + 1}`,
        kind: 'text',
        name: 'Title',
        text: beat.title,
        textRole: 'hero',
        x: 50,
        y: 16,
        z: 24,
        widthPct: 80,
        align: 'center',
        fontSizeMu: 5.2,
        fontWeight: 800,
        colorTone: 'primary',
        entrance: 'editorialMaskSlide',
      },
      {
        id: `alien-ng-l${i + 1}`,
        kind: 'text',
        name: 'Label',
        text: beat.label,
        textRole: 'monoLabel',
        x: 50,
        y: 84,
        z: 20,
        widthPct: 74,
        align: 'center',
        fontSizeMu: 1.75,
        fontWeight: 500,
        colorTone: 'secondary',
        entrance: 'typewriter',
        delaySec: 0.2,
      },
    ],
  })),
});


/* v0.16 Living 2.5D showcase: a meshRig2d baroque portrait (head-turn
   warp, cel blink swaps, physics hair/earring sway, word-timed faceRig)
   under a cel-lighting pass, then a mesh-gradient still life with tapered
   pressure strokes and a seeded charcoal brush. Camera runs 2.5D
   parallax + thin-lens DOF on both beats. */
const warpGrid = (dx: number, dy: number): number[] => [
  30 + dx, 20 + dy, 100 + dx, 20 + dy, 170 + dx, 20 + dy,
  30 + dx, 110 + dy, 100 + dx, 110 + dy, 170 + dx, 110 + dy,
  30 + dx, 200 + dy, 100 + dx, 200 + dy, 170 + dx, 200 + dy,
];
const solid = (color: string) => ({ kind: 'solid' as const, color });
const partLayer = (pathData: string, color: string) => ({ pathData, fill: solid(color) });

const LIVING25D_SHOWCASE = motionDocSchema.parse({
  title: 'Living 2.5D portrait',
  templateId: 'living-25d-showcase-16x9',
  renderMode: '2dMinimal',
  format: { aspectRatio: '16:9', resolutionTier: '1080p', fps: 30, posterizeFps: 0, seamlessLoop: false },
  audio: { soundPack: 'cleanGlass', sfxEnabled: true, musicBed: 'electricChill', musicEnabled: true, musicVolume: 0.2, bpm: 120 },
  brandKit: { name: 'Living 2.5D portrait', accent: '#E8B34B', secondary: '#7BC5D8' },
  background: {
    family: 'grid',
    preset: 'swissHairlineGrid',
    stageMood: 'obsidianInk',
    lightingRig: 'flatCatalog',
    postFx: { vignette: 0.35, grain: 0.05, bloom: 0.3 },
    textZoneClearMask: true,
  },
  typography: { archetype: 'precisionGrotesk', entranceMode: 'wordBlurRise' },
  beats: [
    {
      id: 'living-b1',
      role: 'hook',
      durationSec: 5,
      transitionOut: 'magicMoveMorph',
      displayName: 'Portrait · mesh skin + cel light',
      voiceoverLine: '',
      camera: {
        preset: 'gentleDrift', pitchX: 0, yawY: 0, rollZ: 0, zoom: 1, dof: 0.1,
        camera2dParallax: { enabled: true, focusZ: 20, depthStrength: 1, focalLengthMm: 50, preserveRestFraming: true, tiltParallaxGain: 0.6 },
        dof2d: { enabled: true, focusZ: 15, aperture: 2.8, maxBlurPx: 12 },
      },
      lighting2d: [
        {
          id: 'window-light',
          enabled: true,
          targetLayerIds: ['portrait-halo', 'baroque-sitter'],
          compositeZ: 30,
          ambientShadow: { color: '#2D1E4A', opacity: 0.45, blendMode: 'multiply' },
          keyLights: [
            { id: 'window-beam', kind: 'windowBeam', angleDeg: -38, positionPct: [64, 52], widthPct: 38, featherPx: 4, color: '#FFE8DC', intensity: 1.1, shadowPunch: 0.95, blendMode: 'screen', parallaxDepth: 0.25 },
          ],
          rimLight: { enabled: true, angleDeg: -40, widthPx: 3, blurPx: 1.5, color: '#FFF0E6', opacity: 0.75, blendMode: 'screen' },
          innerOcclusion: { enabled: true, radiusPx: 8, color: '#140B26', opacity: 0.32 },
          excludeDarkInkLuma: 0.06,
        },
      ],
      layers: [
        {
          id: 'portrait-halo', kind: 'vector', name: 'Halo backdrop', vectorPrimitive: 'path',
          vectorPathData: 'M 100 8 a 92 92 0 1 0 0.01 0 Z',
          vectorViewBox: '0 0 200 240',
          vectorFill: {
            kind: 'meshGradient', color: '#3B2A5E',
            meshGradient: {
              cols: 3, rows: 3, colorSpace: 'oklab', interpolation: 'bicubic',
              nodes: [
                { u: 0, v: 0, color: '#241842' }, { u: 0.5, v: 0, color: '#3B2A5E' }, { u: 1, v: 0, color: '#56397A' },
                { u: 0, v: 0.5, color: '#30204C' }, { u: 0.5, v: 0.5, color: '#4A3470' }, { u: 1, v: 0.5, color: '#6B4A8F' },
                { u: 0, v: 1, color: '#1B1233' }, { u: 0.5, v: 1, color: '#2D1E4A' }, { u: 1, v: 1, color: '#3D2960' },
              ],
            },
          },
          vectorStrokeWidth: 0,
          x: 50, y: 46, z: 5, widthPct: 30, parallaxWeight: 0.25,
        },
        {
          id: 'baroque-sitter', kind: 'rig2d', name: 'Baroque sitter (mesh rig)',
          x: 50, y: 46, z: 15, widthPct: 26, anchorX: 0.5, anchorY: 0.65,
          rig2dParamValues: { angleY: 0.12 },
          rig2dParamModifiers: [
            { id: 'breathing', kind: 'oscillate', paramId: 'angleY', amplitude: 0.08, frequencyHz: 0.2, phaseDeg: 0, seed: 3 },
          ],
          rig2dParamKeyframes: [
            { id: 'gaze-turn', timeSec: 0.6, paramId: 'angleX', value: 0.55, easing: 'easeInOut' },
            { id: 'gaze-return', timeSec: 3.2, paramId: 'angleX', value: 0, easing: 'easeInOut' },
          ],
          meshRig2d: {
            viewBox: [200, 240],
            params: [
              { id: 'angleX', label: 'Head turn X', min: -1, defaultValue: 0, max: 1 },
              { id: 'angleY', label: 'Head turn Y', min: -1, defaultValue: 0, max: 1 },
              { id: 'eyeBlinkL', label: 'Blink L', min: 0, defaultValue: 0, max: 1 },
              { id: 'eyeBlinkR', label: 'Blink R', min: 0, defaultValue: 0, max: 1 },
              { id: 'mouthOpen', label: 'Mouth open', min: 0, defaultValue: 0.2, max: 1 },
              { id: 'hairSway', label: 'Hair sway', min: -1, defaultValue: 0, max: 1 },
            ],
            warpDeformers: [
              {
                id: 'headTurn', cols: 3, rows: 3, bounds: [30, 20, 140, 180], paramIds: ['angleX', 'angleY'],
                keyforms: [
                  { paramValues: { angleX: 0, angleY: 0 }, controlPoints: warpGrid(0, 0) },
                  { paramValues: { angleX: -1, angleY: 0 }, controlPoints: warpGrid(-10, 0) },
                  { paramValues: { angleX: 1, angleY: 0 }, controlPoints: warpGrid(10, 0) },
                  { paramValues: { angleX: 0, angleY: -1 }, controlPoints: warpGrid(0, -8) },
                  { paramValues: { angleX: 0, angleY: 1 }, controlPoints: warpGrid(0, 8) },
                ],
              },
            ],
            rotationDeformers: [
              {
                id: 'hairPivot', pivot: [100, 28], paramIds: ['hairSway'],
                keyforms: [
                  { paramValues: { hairSway: -1 }, angleDeg: -10 },
                  { paramValues: { hairSway: 0 }, angleDeg: 0 },
                  { paramValues: { hairSway: 1 }, angleDeg: 10 },
                ],
              },
            ],
            physics2d: [
              {
                id: 'hairChain', preRollSec: 0.6,
                inputs: [
                  { paramId: 'angleX', weight: 1, kind: 'position' },
                  { paramId: 'angleY', weight: 0.6, kind: 'position' },
                ],
                pendulums: [{ length: 1.4, stiffness: 36, damping: 0.84, mass: 1, maxAngleDeg: 24 }],
                wind: { amplitude: 0.3, frequencyHz: 0.4, gustSeed: 7 },
                outputs: [{ pendulumIndex: 0, targetParamId: 'hairSway', scale: 1 }],
              },
            ],
            faceRig: { paramMap: { mouthOpen: 'mouthOpen', blinkL: 'eyeBlinkL', blinkR: 'eyeBlinkR' }, blinkIntervalSec: 2.8, blinkSeed: 7 },
            posePresets: [
              { id: 'gaze-left', label: 'Gaze left', values: { angleX: -0.6, angleY: -0.15 } },
              { id: 'gaze-right', label: 'Gaze right', values: { angleX: 0.6, angleY: 0.1 } },
            ],
            parts: [
              { id: 'shoulders', sourceKind: 'vectorPaths', vectorLayers: [partLayer('M 45 200 C 45 165 75 152 100 152 C 125 152 155 165 155 200 Z', '#5B2A3C')], bounds: [45, 152, 110, 48], drawOrder: 10, deformerId: 'headTurn' },
              { id: 'face', sourceKind: 'vectorPaths', vectorLayers: [partLayer('M 100 38 C 132 38 150 66 148 104 C 146 138 126 158 100 158 C 74 158 54 138 52 104 C 50 66 68 38 100 38 Z', '#F2C9A0')], bounds: [52, 38, 96, 120], drawOrder: 20, deformerId: 'headTurn' },
              { id: 'eyeWhiteL', sourceKind: 'vectorPaths', vectorLayers: [partLayer('M 64 96 a 12 7 0 1 0 24 0 a 12 7 0 1 0 -24 0 Z', '#F7EFE2')], bounds: [64, 89, 24, 14], drawOrder: 30, deformerId: 'headTurn', visibilityRanges: [{ paramId: 'eyeBlinkL', max: 0.82, maxInclusive: false }] },
              { id: 'irisL', sourceKind: 'vectorPaths', vectorLayers: [partLayer('M 76 96 a 7 6 0 1 0 14 0 a 7 6 0 1 0 -14 0 Z', '#3A5A7C')], bounds: [69, 90, 14, 12], drawOrder: 31, deformerId: 'headTurn', clipMaskPartIds: ['eyeWhiteL'], visibilityRanges: [{ paramId: 'eyeBlinkL', max: 0.82, maxInclusive: false }] },
              { id: 'lashL', sourceKind: 'vectorPaths', vectorLayers: [partLayer('M 64 98 C 72 104 80 104 88 98', '#241426')], bounds: [64, 96, 24, 8], drawOrder: 32, deformerId: 'headTurn', visibilityRanges: [{ paramId: 'eyeBlinkL', min: 0.82 }] },
              { id: 'eyeWhiteR', sourceKind: 'vectorPaths', vectorLayers: [partLayer('M 112 96 a 12 7 0 1 0 24 0 a 12 7 0 1 0 -24 0 Z', '#F7EFE2')], bounds: [112, 89, 24, 14], drawOrder: 30, deformerId: 'headTurn', visibilityRanges: [{ paramId: 'eyeBlinkR', max: 0.82, maxInclusive: false }] },
              { id: 'irisR', sourceKind: 'vectorPaths', vectorLayers: [partLayer('M 124 96 a 7 6 0 1 0 14 0 a 7 6 0 1 0 -14 0 Z', '#3A5A7C')], bounds: [117, 90, 14, 12], drawOrder: 31, deformerId: 'headTurn', clipMaskPartIds: ['eyeWhiteR'], visibilityRanges: [{ paramId: 'eyeBlinkR', max: 0.82, maxInclusive: false }] },
              { id: 'lashR', sourceKind: 'vectorPaths', vectorLayers: [partLayer('M 112 98 C 120 104 128 104 136 98', '#241426')], bounds: [112, 96, 24, 8], drawOrder: 32, deformerId: 'headTurn', visibilityRanges: [{ paramId: 'eyeBlinkR', min: 0.82 }] },
              { id: 'mouthClosed', sourceKind: 'vectorPaths', vectorLayers: [partLayer('M 86 134 C 94 138 106 138 114 134', '#8A4A3A')], bounds: [86, 132, 28, 8], drawOrder: 40, deformerId: 'headTurn', visibilityRanges: [{ paramId: 'mouthOpen', max: 0.35, maxInclusive: false }] },
              { id: 'mouthOpen', sourceKind: 'vectorPaths', vectorLayers: [partLayer('M 88 132 C 94 146 106 146 112 132 C 104 136 96 136 88 132 Z', '#6E2F33')], bounds: [88, 132, 24, 16], drawOrder: 41, deformerId: 'headTurn', visibilityRanges: [{ paramId: 'mouthOpen', min: 0.35 }] },
              { id: 'earringL', sourceKind: 'vectorPaths', vectorLayers: [partLayer('M 50 118 a 6 10 0 1 0 12 0 a 6 10 0 1 0 -12 0 Z', '#E8B34B')], bounds: [50, 108, 12, 20], drawOrder: 45, deformerId: 'headTurn' },
              { id: 'earringR', sourceKind: 'vectorPaths', vectorLayers: [partLayer('M 138 118 a 6 10 0 1 0 12 0 a 6 10 0 1 0 -12 0 Z', '#E8B34B')], bounds: [138, 108, 12, 20], drawOrder: 45, deformerId: 'headTurn' },
              { id: 'hairFront', sourceKind: 'vectorPaths', vectorLayers: [partLayer('M 48 84 C 44 40 70 16 100 16 C 130 16 156 40 152 84 C 140 58 128 44 100 44 C 72 44 60 58 48 84 Z', '#2E1B33')], bounds: [44, 16, 112, 68], drawOrder: 50, deformerId: 'hairPivot' },
            ],
          },
        },
        { ...title('living-b1-t', 'A portrait that turns to look at you', 8), z: 35 },
        { ...footer('living-b1-f', 'Mesh skin · cel blink · physics hair · window light'), z: 35 },
      ],
    },
    {
      id: 'living-b2',
      role: 'mechanism',
      durationSec: 4.5,
      transitionOut: 'baselineMaskWipe',
      displayName: 'Still life · mesh paint, tapered ink, charcoal grain',
      voiceoverLine: '',
      camera: {
        preset: 'gentleDrift', pitchX: 0, yawY: 0, rollZ: 0, zoom: 1, dof: 0.1,
        camera2dParallax: { enabled: true, focusZ: 20, depthStrength: 1.2, focalLengthMm: 85, preserveRestFraming: true, tiltParallaxGain: 0.4 },
        dof2d: { enabled: true, focusZ: 12, aperture: 2.0, maxBlurPx: 16 },
      },
      layers: [
        {
          id: 'pear-body', kind: 'vector', name: 'Mesh-gradient pear', vectorPrimitive: 'path',
          vectorPathData: 'M 100 52 C 84 66 66 84 66 116 C 66 152 84 176 100 176 C 116 176 134 152 134 116 C 134 84 116 66 100 52 Z',
          vectorViewBox: '0 0 200 200',
          vectorFill: {
            kind: 'meshGradient', color: '#9DBB4E',
            meshGradient: {
              cols: 3, rows: 3, colorSpace: 'oklab', interpolation: 'bicubic',
              nodes: [
                { u: 0, v: 0, color: '#7A9B3A' }, { u: 0.5, v: 0, color: '#A9C75E' }, { u: 1, v: 0, color: '#8AA844' },
                { u: 0, v: 0.5, color: '#6E8F33' }, { u: 0.5, v: 0.5, color: '#BCD97A' }, { u: 1, v: 0.5, color: '#7A9B3A' },
                { u: 0, v: 1, color: '#5F7F2E' }, { u: 0.5, v: 1, color: '#93B04C' }, { u: 1, v: 1, color: '#6E8F33' },
              ],
            },
          },
          vectorStroke: solid('#2E3B1E'),
          vectorStrokeWidth: 3,
          vectorStrokeProfile: { kind: 'taperBoth', minWidthRatio: 0.12 },
          vectorBrush: { kind: 'dryCharcoal', grainAmount: 0.4, grainScale: 2.5, grainSeed: 11 },
          x: 42, y: 54, z: 12, widthPct: 26,
        },
        {
          id: 'pear-stem', kind: 'vector', name: 'Charcoal stem', vectorPrimitive: 'path',
          vectorPathData: 'M 100 56 C 100 40 106 30 116 24',
          vectorViewBox: '0 0 200 200',
          vectorFill: { kind: 'none' },
          vectorStroke: solid('#4A3520'),
          vectorStrokeWidth: 5,
          vectorStrokeProfile: { kind: 'pressureCurve', pressureStops: [{ t: 0, widthRatio: 0.25 }, { t: 0.4, widthRatio: 1 }, { t: 1, widthRatio: 0.45 }] },
          vectorBrush: { kind: 'dryCharcoal', grainSeed: 5 },
          x: 42, y: 54, z: 13, widthPct: 26, dofExempt: true,
        },
        {
          id: 'pear-table', kind: 'shape', name: 'Table line', shapeKind: 'pillLine',
          x: 42, y: 79, z: 8, widthPct: 38, heightScale: 0.12, colorTone: 'secondary', parallaxWeight: 0,
        },
        { ...title('living-b2-t', 'Painted with a mesh, inked with pressure', 10), z: 35 },
        { ...footer('living-b2-f', 'Coons mesh gradients · tapered strokes · seeded brush grain'), z: 35 },
      ],
    },
  ],
});

/** The showcase set, registered with the owner gallery through STARTER_TEMPLATES. */
export const NEXT_GEN_SHOWCASE_TEMPLATES: ShowcaseTemplate[] = [
  { id: 'm2-next-gen-showcase-16x9', label: 'Next-gen showcase', tagline: 'Auto-layout, components with slots, rich-text highlights, bloom, global counter, musical timing, duplicators and connectors.', doc: NEXT_GEN_2D },
  { id: 'alien-3d-next-gen-swarm-16x9', label: 'Next-gen swarm (3D)', tagline: 'Massive 3D swarms in spiral, lissajous and sphere formations over a seeded splat background, with SSAO and bloom.', doc: ALIEN_NEXT_GEN_SWARM },
  { id: 'living-25d-showcase-16x9', label: 'Living 2.5D portrait', tagline: 'A meshRig2d portrait that turns its head, blinks in cel swaps and sways under physics hair, lit by a window-beam lighting2d pass with 2.5D parallax + DOF — then a mesh-gradient still life with tapered pressure ink and charcoal grain.', doc: LIVING25D_SHOWCASE },
];
