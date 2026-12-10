import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

/**
 * Alien-3D test templates. Each one exercises a 3D capability shipped in code: parametric geometry,
 * CSG, the Rapier settle bake, object splines, the film-wide camera, lighting rigs, post effects and
 * materialGraph pulses. They are fixtures for owner testing and export, not finished films.
 *
 * Only `Primitive3D`, `VoxelSwarm3D`, `Extrude3D`, `Lathe3D`, `Tube3D` and `CSG3D` appear here.
 * `CustomGlb` is never used, because it needs a human-uploaded model.
 */
export interface Alien3DTemplate {
  id: string;
  label: string;
  tagline: string;
  doc: MotionDoc;
}

type Role = 'hook' | 'premise' | 'mechanism' | 'rule' | 'consequence' | 'cta';
const ROLES: Role[] = ['hook', 'premise', 'mechanism', 'rule', 'consequence', 'cta'];

interface BeatSpec {
  title: string;
  voiceover: string;
  label: string;
  model: Record<string, unknown>;
  /** Object rides this curve (splinePath3dPoints on the hero layer). */
  objectPath?: Array<{ x: number; y: number; z: number }>;
  /** Beat camera follows this curve (camera.splinePoints). */
  cameraPath?: Array<{ x: number; y: number; z: number }>;
}

interface TemplateSpec {
  id: string;
  label: string;
  tagline: string;
  aspectRatio: '16:9' | '9:16' | '1:1';
  accent: string;
  secondary: string;
  rig: 'softboxCyclorama' | 'neonEdge' | 'flatCatalog' | 'macroKeyLight';
  postFx: { vignette: number; grain: number };
  modelWidthPct: number;
  modelY: number;
  camera3dPath?: Array<{ x: number; y: number; z: number }>;
  beats: BeatSpec[];
}

function titleLayer(id: string, text: string, y: number, widthPct: number, x = 50, align: 'left' | 'center' | 'right' = 'center'): Record<string, unknown> {
  return { id, kind: 'text', name: 'Title', text, textRole: 'hero', x, y, z: 24, widthPct, align, fontSizeMu: 5.2, fontWeight: 800, colorTone: 'primary', entrance: 'editorialMaskSlide' };
}

function labelLayer(id: string, text: string, y: number, x = 50, widthPct = 74, align: 'left' | 'center' | 'right' = 'center'): Record<string, unknown> {
  return { id, kind: 'text', name: 'Label', text, textRole: 'monoLabel', x, y, z: 20, widthPct, align, fontSizeMu: 1.75, fontWeight: 500, colorTone: 'secondary', entrance: 'typewriter', delaySec: 0.2 };
}

/**
 * 16:9 editorial rhythm for the reading block: the hero 3D object stays centered
 * on every beat, but the title/caption block rotates left → center → right so the
 * film's text composition varies beat to beat (hook states left, rule states right,
 * CTA resolves center). Portrait and square templates keep centered text: their
 * narrow canvas has no room for side blocks.
 */
const WIDE_READING_SLOTS = [
  { x: 29, titleW: 44, labelW: 44, align: 'left' as const, titleY: 18 },
  { x: 50, titleW: 80, labelW: 74, align: 'center' as const, titleY: 16 },
  { x: 71, titleW: 44, labelW: 44, align: 'right' as const, titleY: 18 },
  { x: 29, titleW: 44, labelW: 44, align: 'left' as const, titleY: 18 },
  { x: 71, titleW: 44, labelW: 44, align: 'right' as const, titleY: 18 },
  { x: 50, titleW: 80, labelW: 74, align: 'center' as const, titleY: 16 },
];

function buildTemplate(spec: TemplateSpec): Alien3DTemplate {
  const labelY = spec.aspectRatio === '9:16' ? 80 : 84;
  const beats = spec.beats.map((beat, i) => {
    const role = ROLES[i];
    const final = role === 'cta';
    const wideSlot = spec.aspectRatio === '16:9' ? WIDE_READING_SLOTS[i] ?? WIDE_READING_SLOTS[1] : null;
    const titleY = wideSlot?.titleY ?? 16;
    const titleX = wideSlot?.x ?? 50;
    const titleW = wideSlot?.titleW ?? (spec.aspectRatio === '9:16' ? 84 : 80);
    const titleAlign = wideSlot?.align ?? 'center';
    const labelX = wideSlot?.x ?? 50;
    const labelW = wideSlot?.labelW ?? 74;
    const modelLayer: Record<string, unknown> = {
      id: `${spec.id}-m${i + 1}`,
      kind: 'model3d',
      name: 'Hero Object',
      x: 50,
      y: spec.modelY,
      z: 12,
      widthPct: spec.modelWidthPct,
      material3d: 'glossyVinylToy',
      primitiveColor: spec.accent,
      entrance: 'focusPull',
      rotationDeg: 0,
      ...beat.model,
    };
    if (beat.objectPath) modelLayer.splinePath3dPoints = beat.objectPath;
    return {
      id: `${spec.id}-b${i + 1}`,
      role,
      durationSec: final ? 4.4 : 4,
      transitionOut: final ? 'blurCrossfade' : i % 2 ? 'magicMoveMorph' : 'baselineMaskWipe',
      voiceoverLine: beat.voiceover,
      camera: {
        preset: final ? 'frontClean' : 'gentleDrift',
        pitchX: 0,
        yawY: 0,
        rollZ: 0,
        zoom: 1,
        dof: 0.1,
        ...(beat.cameraPath ? { splinePoints: beat.cameraPath } : {}),
      },
      layers: [
        modelLayer,
        titleLayer(`${spec.id}-t${i + 1}`, beat.title, titleY, titleW, titleX, titleAlign),
        labelLayer(`${spec.id}-l${i + 1}`, beat.label, labelY, labelX, labelW, titleAlign),
      ],
    };
  });

  return {
    doc: motionDocSchema.parse({
      title: spec.label,
      templateId: spec.id,
      renderMode: 'hybridCinema',
      format: { aspectRatio: spec.aspectRatio, resolutionTier: '1080p', fps: 30, posterizeFps: 0, seamlessLoop: false },
      audio: { soundPack: 'cleanGlass', sfxEnabled: true, musicBed: 'electricChill', musicEnabled: true, musicVolume: 0.3, bpm: 120 },
      brandKit: { name: spec.label, accent: spec.accent, secondary: spec.secondary },
      background: {
        family: 'grid',
        preset: 'perspectiveHorizonGrid',
        stageMood: 'obsidianInk',
        lightingRig: spec.rig,
        postFx: spec.postFx,
        textZoneClearMask: true,
      },
      typography: { archetype: 'precisionGrotesk', entranceMode: 'wordBlurRise' },
      ...(spec.camera3dPath ? { camera3dPath: { points: spec.camera3dPath } } : {}),
      beats,
    }),
    id: spec.id,
    label: spec.label,
    tagline: spec.tagline,
  };
}

const TURNED_FORM_PROFILE = [
  { r: 0.3, y: -0.9 },
  { r: 0.55, y: -0.5 },
  { r: 0.25, y: -0.1 },
  { r: 0.42, y: 0.35 },
  { r: 0.2, y: 0.85 },
];
const TURNED_FORM_GLOW = { materialGraph: { emissive: { color: '#7CFFB2', peak: 0.6, rate: 'bar' } } };
const TURNED_FORM_HELIX = [
  { x: -0.8, y: -0.6, z: 0 },
  { x: -0.3, y: -0.2, z: 0.5 },
  { x: 0.3, y: 0.2, z: -0.5 },
  { x: 0.8, y: 0.6, z: 0 },
];

export const ALIEN_3D_TEMPLATES: Alien3DTemplate[] = [
  buildTemplate({
    id: 'alien-3d-turned-form-16x9',
    label: 'Turned Form',
    tagline: '16:9 · 3D Lathe + Tube · neonEdge rig · materialGraph pulse · 6 Beats',
    aspectRatio: '16:9',
    accent: '#1F2A44',
    secondary: '#7CFFB2',
    rig: 'neonEdge',
    postFx: { vignette: 0.15, grain: 0.08 },
    modelWidthPct: 42,
    modelY: 54,
    beats: [
      { title: 'Every ==vessel== starts as one line.', label: 'LATHE3D · PROFILE · 1/6', voiceover: 'Every vessel starts as a single line, drawn from the bottom up.', model: { assembly3d: 'Lathe3D', latheProfile: TURNED_FORM_PROFILE, geometrySegments: 48, spinSpeed: 0.6, ...TURNED_FORM_GLOW } },
      { title: 'Draw the profile, the lathe does the rest.', label: 'LATHE3D · REVOLVE · 2/6', voiceover: 'Draw the profile once, and the lathe turns it into a solid form.', model: { assembly3d: 'Lathe3D', latheProfile: TURNED_FORM_PROFILE, geometrySegments: 48, spinSpeed: 1.2, materialGraph: { roughness: { base: 0.3, depth: 0.25, rate: 'beat' } } } },
      { title: 'A tube follows a *smooth* curve.', label: 'TUBE3D · CATMULL-ROM · 3/6', voiceover: 'A tube follows a smooth curve through its control points.', model: { assembly3d: 'Tube3D', tubePoints: TURNED_FORM_HELIX, tubeRadius: 0.05, geometrySegments: 64, spinSpeed: 0.3 }, cameraPath: [{ x: -2, y: 0.5, z: 6 }, { x: 0, y: 1, z: 5 }, { x: 2, y: 0.4, z: 6 }] },
      { title: 'Keep the radius between zero and one.', label: 'RULE · RADIUS 0–1', voiceover: 'Keep every radius between zero and one, so the silhouette stays clean.', model: { assembly3d: 'Lathe3D', latheProfile: TURNED_FORM_PROFILE, geometrySegments: 48, spinSpeed: 0.4 } },
      { title: 'Light sits on the rim, so the edge reads.', label: 'NEONEDGE · RIM LIGHT · 5/6', voiceover: 'The neon edge rig puts light on the rim, so the outline stays readable.', model: { assembly3d: 'Lathe3D', latheProfile: TURNED_FORM_PROFILE, geometrySegments: 48, spinSpeed: 0.5, ...TURNED_FORM_GLOW } },
      { title: 'Change one number, and the whole ==form== moves.', label: 'EDIT THE PROFILE · 6/6', voiceover: 'Change one number in the profile, and the whole form moves with it.', model: { assembly3d: 'Lathe3D', latheProfile: TURNED_FORM_PROFILE, geometrySegments: 48, spinSpeed: 0.8, ...TURNED_FORM_GLOW } },
    ],
  }),
  buildTemplate({
    id: 'alien-3d-cut-stack-9x16',
    label: 'Cut and Stack',
    tagline: '9:16 · CSG3D subtract, union, intersect · splinePath3D coin · flatCatalog rig · 6 Beats',
    aspectRatio: '9:16',
    accent: '#FFB347',
    secondary: '#6A8CFF',
    rig: 'flatCatalog',
    postFx: { vignette: 0.1, grain: 0 },
    modelWidthPct: 76,
    modelY: 50,
    beats: [
      { title: 'Cut one ==shape== out of another.', label: 'CSG3D · BOX MINUS SPHERE', voiceover: 'Cut one shape out of another, and the tool leaves a clean hollow behind.', model: { assembly3d: 'CSG3D', csgOperation: 'subtract', csgBaseShape: 'box', csgToolShape: 'sphere', csgToolOffset: [0.35, 0.2, 0], csgToolScale: 0.8 } },
      { title: 'Subtraction removes what the tool covers.', label: 'CSG3D · SUBTRACT', voiceover: 'Subtraction removes whatever the tool covers, and keeps everything else.', model: { assembly3d: 'CSG3D', csgOperation: 'subtract', csgBaseShape: 'cylinder', csgToolShape: 'torus', csgToolOffset: [0, 0.15, 0], csgToolScale: 0.9 } },
      { title: 'Union joins two solids into *one* body.', label: 'CSG3D · UNION', voiceover: 'Union joins two solids into one body, with no seam between them.', model: { assembly3d: 'CSG3D', csgOperation: 'union', csgBaseShape: 'box', csgToolShape: 'torus', csgToolOffset: [0.2, 0, 0], csgToolScale: 0.9 } },
      { title: 'Intersect keeps only the ==overlap==.', label: 'CSG3D · INTERSECT', voiceover: 'Intersect keeps only the part where both shapes overlap.', model: { assembly3d: 'CSG3D', csgOperation: 'intersect', csgBaseShape: 'sphere', csgToolShape: 'box', csgToolOffset: [0, 0, 0], csgToolScale: 1 } },
      { title: 'A coin rides a smooth path through space.', label: 'SPLINEPATH3D · OBJECT', voiceover: 'A coin rides a smooth path through space, turning as it travels.', model: { assembly3d: 'Primitive3D', primitiveShape: 'coin', material3d: 'brushedMetal', primitiveColor: '#FFB347', spinSpeed: 1 }, objectPath: [{ x: -1.2, y: -0.4, z: 0 }, { x: -0.4, y: 0.6, z: 0.4 }, { x: 0.4, y: -0.6, z: -0.4 }, { x: 1.2, y: 0.4, z: 0 }] },
      { title: 'Pick the operation, then the shape follows.', label: 'CHOOSE A BOOLEAN', voiceover: 'Pick the operation first, and the shape follows from it.', model: { assembly3d: 'CSG3D', csgOperation: 'union', csgBaseShape: 'box', csgToolShape: 'sphere', csgToolOffset: [0.3, 0.3, 0], csgToolScale: 0.7 } },
    ],
  }),
  buildTemplate({
    id: 'alien-3d-settle-1x1',
    label: 'Particles Settle',
    tagline: '1:1 · 120-particle physicsSettle swarm · film-wide camera path · grain · 6 Beats',
    aspectRatio: '1:1',
    accent: '#7CFFB2',
    secondary: '#6A8CFF',
    rig: 'softboxCyclorama',
    postFx: { vignette: 0.2, grain: 0.1 },
    modelWidthPct: 60,
    modelY: 54,
    camera3dPath: [{ x: -2, y: 0.5, z: 6 }, { x: 0, y: 1, z: 5 }, { x: 2, y: 0.4, z: 6 }],
    beats: [
      { title: 'Loose particles fall, then ==settle==.', label: 'PHYSICSSETTLE · RAPIER BAKE', voiceover: 'Loose particles fall under gravity, then come to rest on the floor.', model: { assembly3d: 'VoxelSwarm3D', particleCount: 120, particleShape3d: 'cube', particlePalette: ['#7CFFB2', '#6A8CFF', '#FFB347'], swarmFormation: 'physicsSettle' } },
      { title: 'The settle is baked once, then replayed.', label: 'CACHED · DETERMINISTIC', voiceover: 'The settle is simulated once, cached, and replayed the same way every time.', model: { assembly3d: 'VoxelSwarm3D', particleCount: 120, particleShape3d: 'cube', particlePalette: ['#7CFFB2', '#6A8CFF', '#FFB347'], swarmFormation: 'physicsSettle' } },
      { title: 'A *wave* moves the same particles.', label: 'SWARM · WAVE', voiceover: 'A wave formation moves the same particles, without any physics.', model: { assembly3d: 'VoxelSwarm3D', particleCount: 120, particleShape3d: 'sphere', particlePalette: ['#7CFFB2', '#6A8CFF'], swarmFormation: 'wave' } },
      { title: 'The camera moves through the whole film.', label: 'CAMERA3DPATH · FILM-WIDE', voiceover: 'One camera path now runs across the whole film, not just a single beat.', model: { assembly3d: 'VoxelSwarm3D', particleCount: 120, particleShape3d: 'cube', particlePalette: ['#7CFFB2', '#6A8CFF', '#FFB347'], swarmFormation: 'physicsSettle' } },
      { title: 'Grain sits on top of the ==frame==.', label: 'POSTFX · GRAIN', voiceover: 'Film grain sits over the finished frame, the same in preview and export.', model: { assembly3d: 'VoxelSwarm3D', particleCount: 120, particleShape3d: 'coin', particlePalette: ['#FFB347', '#7CFFB2'], swarmFormation: 'physicsSettle' } },
      { title: 'Settle, then ==hold==.', label: 'EDIT THE FORMATION', voiceover: 'Choose the formation for each beat, then hold the result on screen.', model: { assembly3d: 'VoxelSwarm3D', particleCount: 120, particleShape3d: 'cube', particlePalette: ['#7CFFB2', '#6A8CFF', '#FFB347'], swarmFormation: 'physicsSettle' } },
    ],
  }),
  buildTemplate({
    id: 'alien-3d-path-of-light-16x9',
    label: 'Path of Light',
    tagline: '16:9 · Extrude3D from an SVG path · roughness and emissive pulse · macroKeyLight · 6 Beats',
    aspectRatio: '16:9',
    accent: '#E44C7A',
    secondary: '#56D9E8',
    rig: 'macroKeyLight',
    postFx: { vignette: 0.12, grain: 0.05 },
    modelWidthPct: 40,
    modelY: 54,
    beats: [
      { title: 'Extrude a closed ==path== into a solid.', label: 'EXTRUDE3D · SVG PATH', voiceover: 'Extrude a closed path into a solid, so a flat drawing gains depth.', model: { assembly3d: 'Extrude3D', geometryPathData: 'M 50 5 C 75 5 95 30 95 55 C 95 80 75 95 50 95 C 25 95 5 80 5 55 C 5 30 25 5 50 5 Z', extrudeDepth: 0.2, geometrySegments: 32, spinSpeed: 0.5 } },
      { title: 'Depth is a single number.', label: 'EXTRUDEDEPTH · 0.02–1', voiceover: 'Depth is one number, between zero point zero two and one.', model: { assembly3d: 'Extrude3D', geometryPathData: 'M 50 5 C 75 5 95 30 95 55 C 95 80 75 95 50 95 C 25 95 5 80 5 55 C 5 30 25 5 50 5 Z', extrudeDepth: 0.5, geometrySegments: 32, spinSpeed: 0.5 } },
      { title: 'The object can travel through *space*.', label: 'SPLINEPATH3D · OBJECT', voiceover: 'The object can travel along a smooth curve through space.', model: { assembly3d: 'Extrude3D', geometryPathData: 'M 50 5 C 75 5 95 30 95 55 C 95 80 75 95 50 95 C 25 95 5 80 5 55 C 5 30 25 5 50 5 Z', extrudeDepth: 0.2, geometrySegments: 32, spinSpeed: 0.8 }, objectPath: [{ x: -1.4, y: -0.5, z: 0 }, { x: -0.5, y: 0.6, z: 0.5 }, { x: 0.5, y: -0.6, z: -0.5 }, { x: 1.4, y: 0.5, z: 0 }] },
      { title: 'Emissive pulses lock to the ==bar==.', label: 'MATERIALGRAPH · EMISSIVE', voiceover: 'The glow pulses on the bar, so it stays locked to the score.', model: { assembly3d: 'Extrude3D', geometryPathData: 'M 50 5 C 75 5 95 30 95 55 C 95 80 75 95 50 95 C 25 95 5 80 5 55 C 5 30 25 5 50 5 Z', extrudeDepth: 0.2, geometrySegments: 32, spinSpeed: 0.5, materialGraph: { emissive: { color: '#E44C7A', peak: 0.8, rate: 'bar' } } } },
      { title: 'Roughness breathes on the ==beat==.', label: 'MATERIALGRAPH · ROUGHNESS', voiceover: 'Roughness swings around its base on every beat, so the surface seems to breathe.', model: { assembly3d: 'Extrude3D', geometryPathData: 'M 50 5 C 75 5 95 30 95 55 C 95 80 75 95 50 95 C 25 95 5 80 5 55 C 5 30 25 5 50 5 Z', extrudeDepth: 0.2, geometrySegments: 32, spinSpeed: 0.5, materialGraph: { roughness: { base: 0.4, depth: 0.3, rate: 'beat' } } } },
      { title: 'Light the ==edge==, then stop.', label: 'CTA · PATH OF LIGHT', voiceover: 'Shape the path, set the depth, then let the light do the rest.', model: { assembly3d: 'Extrude3D', geometryPathData: 'M 50 5 C 75 5 95 30 95 55 C 95 80 75 95 50 95 C 25 95 5 80 5 55 C 5 30 25 5 50 5 Z', extrudeDepth: 0.3, geometrySegments: 32, spinSpeed: 0.4 } },
    ],
  }),
];
