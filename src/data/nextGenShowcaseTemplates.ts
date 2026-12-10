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
 * safe-zone results by `nextGenShowcase.test.ts`.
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

/** The showcase set, registered with the owner gallery through STARTER_TEMPLATES. */
export const NEXT_GEN_SHOWCASE_TEMPLATES: ShowcaseTemplate[] = [
  { id: 'm2-next-gen-showcase-16x9', label: 'Next-gen showcase', tagline: 'Auto-layout, components with slots, rich-text highlights, bloom, global counter, musical timing, duplicators and connectors.', doc: NEXT_GEN_2D },
  { id: 'alien-3d-next-gen-swarm-16x9', label: 'Next-gen swarm (3D)', tagline: 'Massive 3D swarms in spiral, lissajous and sphere formations over a seeded splat background, with SSAO and bloom.', doc: ALIEN_NEXT_GEN_SWARM },
];
