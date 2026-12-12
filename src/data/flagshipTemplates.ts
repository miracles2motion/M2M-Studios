import { motionDocSchema, type MotionDoc } from '../types/motionDoc';
import type { StarterTemplate } from './starterProjects';

/**
 * FLAGSHIP GALLERY — six handcrafted films, six different engine superpowers.
 *
 * Built after the owner retired every previous example template ("terrible"
 * is the polite word). Each film below is a distinct narrative in a distinct
 * visual system, hand-authored beat by beat — no shared beat factory, no
 * templated filler copy:
 *
 * 1. `flagship-stroke-and-stone` (16:9, Swiss) — editorial manifesto done as
 *    a hand-drawn stroke film: meta-kicker folio, masked baseline risers,
 *    selection paint, a metric + ink trend widget. Pure 2D type power.
 * 2. `flagship-click-to-climax` (16:9, SaaS) — live UI demo film: real
 *    BrowserFrame/DeviceFrame widgets over replaceable media slots, cursor
 *    choreography with clicks/keys/labels, cursor-follow zoom camera.
 * 3. `flagship-glass-observatory` (16:9, Daylight Glass) — Sheet3D + Pivot3D
 *    Group3D rig hero, procedural vein surfaces, Kodak halation film look.
 *    The 3D-cinema film.
 * 4. `flagship-route-of-light` (9:16, Obsidian) — portrait journey film:
 *    items ride a sibling vector spline via the Phase H path duplicator
 *    (loop + tangent orientation), connector + cursor story, VoxelSwarm.
 * 5. `flagship-data-in-orbit` (1:1, Editorial Data) — numbers film: donut,
 *    bars, candlesticks, odometer and a sphere duplicator over a dotted
 *    globe world. Pure data-instrument power.
 * 6. `flagship-neon-cartoon` (9:16, Anime) — cel-poster film: stepped
 *    kinetic type, particle bursts, highlight sweeps, countdown widget,
 *    matte-masked hero word. Pure loud-pop power.
 *
 * Every film: 6 beats (hook/premise/mechanism/rule/consequence/cta),
 * voiceover on every beat, lint 100/100 (see flagshipTemplates.test.ts).
 * Layout discipline (shared by all six): headline block left/center anchored
 * at a skill-consistent x, evidence layer right/below — primary text never
 * overlaps evidence (lint overlap gate), entrances stay inside one or two
 * families per beat (motion-salad gate), banned copy avoided.
 */

function parseDoc(raw: unknown): MotionDoc {
  return motionDocSchema.parse(raw);
}

interface BeatSpec {
  id: string;
  role: string;
  name: string;
  vo: string;
  durationSec: number;
  transitionOut: string;
  camera: Record<string, unknown>;
  layers: Array<Record<string, unknown>>;
}

function film(
  meta: { id: string; label: string; tagline: string },
  docFields: Record<string, unknown>,
  beats: BeatSpec[],
): StarterTemplate {
  const mapped = beats.map((b) => ({ id: b.id, role: b.role, displayName: b.name, durationSec: b.durationSec, transitionOut: b.transitionOut, voiceoverLine: b.vo, camera: b.camera, layers: b.layers }));
  const doc = parseDoc({ ...docFields, templateId: meta.id, beats: mapped });
  return { id: meta.id, label: meta.label, tagline: meta.tagline, doc };
}

/** Standard left-anchored reading column used by the wide films. */
function readingColumn(prefix: string, head: string, sub: string, opts?: { headSize?: number; headEntrance?: string; subEntrance?: string; headY?: number; x?: number; width?: number }) {
  const x = opts?.x ?? 27;
  const hy = opts?.headY ?? 40;
  return [
    {
      id: `${prefix}-head`, kind: 'text', name: 'Headline', text: head, textRole: 'title',
      x, y: hy, z: 22, widthPct: opts?.width ?? 40, align: 'left',
      fontSizeMu: opts?.headSize ?? 6.6, fontWeight: 800, entrance: opts?.headEntrance ?? 'editorialMaskSlide', delaySec: 0.08,
    },
    {
      id: `${prefix}-sub`, kind: 'text', name: 'Dek', text: sub, textRole: 'subtitle',
      x, y: hy + 26, z: 14, widthPct: opts?.width ?? 40, align: 'left',
      fontSizeMu: 4.2, fontWeight: 400, entrance: opts?.subEntrance ?? 'slideUp', delaySec: 0.18,
    },
  ];
}

// ---------------------------------------------------------------------------
// 1. STROKE & STONE — Swiss editorial manifesto (pure 2D type power)
// ---------------------------------------------------------------------------

function riser(extra: Record<string, unknown> = {}) {
  return { textRangeAnimator: { preset: 'baselineMaskRise', unit: 'word', origin: 'leading', shape: 'rampUp' }, ...extra };
}

function createStrokeAndStone(): StarterTemplate {
  const head = (p: string, text: string) => ({
    id: `${p}-head`, kind: 'text', name: 'Headline', text, textRole: 'title',
    x: 27, y: 38, z: 22, widthPct: 40, align: 'left', fontSizeMu: 6.6, fontWeight: 800,
    entrance: 'editorialMaskSlide', delaySec: 0.08, ...riser(),
  });
  const kick = (p: string, text: string) => ({
    id: `${p}-kick`, kind: 'text', name: 'Folio', text, textRole: 'monoLabel',
    x: 27, y: 22, z: 20, widthPct: 40, align: 'left', fontSizeMu: 2.8, fontWeight: 600, entrance: 'editorialMaskSlide',
  });
  const dek = (p: string, text: string, y = 64) => ({
    id: `${p}-dek`, kind: 'text', name: 'Dek', text, textRole: 'subtitle',
    x: 27, y, z: 14, widthPct: 40, align: 'left', fontSizeMu: 4.2, fontWeight: 400, entrance: 'slideUp', delaySec: 0.18,
  });
  const cam = { preset: 'frontClean', move: 'static', moveAmount: 0, pitchX: 0, yawY: 0, rollZ: 0, zoom: 1, dof: 0.1 };
  const beats: BeatSpec[] = [
    {
      id: 'ss-1', role: 'hook', name: 'Hook · Stone First', vo: 'Stone first. The grid is cut before a single word is set.', durationSec: 4.6, transitionOut: 'splitColumnShutter', camera: cam,
      layers: [
        kick('ss-1', 'Nº 01 · STONE'),
        { ...head('ss-1', 'Stone first, / then the *word*.'), fontSizeMu: 10.5, textRole: 'hero' },
        dek('ss-1', 'The grid is cut before a single word is set.', 68),
      ],
    },
    {
      id: 'ss-2', role: 'premise', name: 'Premise · Twelve Columns', vo: 'Twelve columns carry it. Vermilion marks the one focal punch per beat.', durationSec: 4.4, transitionOut: 'baselineMaskWipe', camera: cam,
      layers: [
        kick('ss-2', 'Nº 02 · COLUMNS'),
        head('ss-2', 'Twelve columns. / One *verdict*.'),
        { id: 'ss-2-rule', kind: 'shape', name: 'Hairline', shapeKind: 'pillLine', x: 27, y: 56, z: 10, widthPct: 24, colorTone: 'accent', entrance: 'slideRight', delaySec: 0.16 },
        dek('ss-2', 'Vermilion marks the single focal punch.', 66),
      ],
    },
    {
      id: 'ss-3', role: 'mechanism', name: 'Mechanism · Selection Paint', vo: 'Drag across the headline and the selection paints itself, live and in export.', durationSec: 4.6, transitionOut: 'verticalEditorialPush', camera: cam,
      layers: [
        kick('ss-3', 'Nº 03 · SELECTION'),
        { ...head('ss-3', 'Drag [[Space Grotesk]] / across the stone.'), textRangeAnimator: { preset: 'baselineMaskRise', unit: 'character', origin: 'leading', shape: 'rampUp', seed: 7 } },
        dek('ss-3', 'Native selection paint renders in Stage and export.'),
      ],
    },
    {
      id: 'ss-4', role: 'rule', name: 'Rule · Four Sizes', vo: 'Four sizes rule it: posters at ten point five, folios at two point eight.', durationSec: 4.4, transitionOut: 'splitColumnShutter', camera: cam,
      layers: [
        kick('ss-4', 'Nº 04 · TYPE SCALE'),
        head('ss-4', 'Four sizes rule / every *headline*.'),
        dek('ss-4', 'Posters 10.5 · titles 6.6 · body 4.2 · folios 2.8.'),
      ],
    },
    {
      id: 'ss-5', role: 'consequence', name: 'Consequence · Measured Holds', vo: 'Restraint doubles completion. Measured holds retire viewer fatigue.', durationSec: 4.6, transitionOut: 'baselineMaskWipe', camera: cam,
      layers: [
        kick('ss-5', 'Nº 05 · PROOF'),
        head('ss-5', 'Restraint *doubles* / completion.'),
        dek('ss-5', 'Full three-second holds retire viewer fatigue.', 64),
        {
          id: 'ss-5-chart', kind: 'widget', name: 'Watch-through trend', widgetKind: 'SparklineTrend', widgetTitle: 'Measured watch-through lift',
          widgetData: { primaryText: '2.4x completion', secondaryText: 'full-film rate', values: [34, 41, 52, 63, 74, 82] },
          soundCue: 'counterTicks', x: 74, y: 48, z: 26, widthPct: 38, entrance: 'slideRight', delaySec: 0.16, widgetCornerRadius: 0, cardChrome: 'none',
        },
      ],
    },
    {
      id: 'ss-6', role: 'cta', name: 'Closing · Ship the Poster', vo: 'Set it on the grid. Ship the poster.', durationSec: 5.6, transitionOut: 'splitColumnShutter', camera: cam,
      layers: [
        kick('ss-6', 'Nº 06 · SHIP'),
        { ...head('ss-6', 'Set it on the grid. / *Ship* the poster.'), y: 36 },
        dek('ss-6', 'Stone, ink, and one vermilion punch. Done.', 62),
        {
          id: 'ss-6-cta', kind: 'text', name: 'Action tag', text: 'M2M_STUDIO · GRID', textRole: 'monoLabel',
          x: 27, y: 76, z: 20, widthPct: 40, align: 'left', fontSizeMu: 2.8, fontWeight: 700, colorTone: 'accent', entrance: 'editorialMaskSlide', delaySec: 0.24,
        },
      ],
    },
  ];
  return film(
    { id: 'flagship-stroke-and-stone', label: 'Stroke & Stone', tagline: '16:9 · Swiss editorial manifesto · masked risers, selection paint, ink trend' },
    {
      title: 'Stroke & Stone',
      tasteSkillId: 'swiss-brutalist-grid',
      dimensionProfile: '2d',
      motionSignature: { entrance: 'editorialMaskSlide', easing: 'easeOut', transitionOut: 'splitColumnShutter', staggerSec: 0.06 },
      renderMode: '2dMinimal',
      format: { aspectRatio: '16:9', resolutionTier: '1080p', fps: 30, posterizeFps: 0, seamlessLoop: false },
      audio: { soundPack: 'editorialAnalog', sfxVolume: 0.8, musicBed: 'editorialDrone', musicVolume: 0.3, musicFadeInSec: 1.0, musicFadeOutSec: 1.8, bpm: 120, voiceoverEnabled: false },
      brandKit: { name: 'Swiss Brutalist Grid', accent: '#E12D1E', secondary: '#1D4ED8', origin: 'template' },
      background: { family: 'grid', preset: 'swissHairlineGrid', stageMood: 'warmPaper', lightingRig: 'flatCatalog', textZoneClearMask: true, counterLightTone: 'brand' },
      typography: { archetype: 'swissKinetic', entranceMode: 'editorialMaskSlide', displayFont: 'Space Grotesk', bodyFont: 'Inter' },
      camera3dPath: { points: [{ x: -4, y: 1, z: 6 }, { x: -1, y: 2, z: 5 }, { x: 2, y: 0.5, z: 7 }, { x: 4, y: -1, z: 6 }], lookAt: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0.5, z: 0 }, { x: -1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }], focalMm: [35, 42, 50, 35] },
    },
    beats,
  );
}

// ---------------------------------------------------------------------------
// 2. CLICK TO CLIMAX — SaaS live-demo film (cursor choreography power)
// ---------------------------------------------------------------------------

function mediaFrame(prefix: string, label: string, kind: string, urlText?: string) {
  return [
    {
      id: `${prefix}-screen`, kind: 'media', name: `${label} capture`, mediaKind: 'placeholder',
      placeholderLabel: `${label} capture`, description: `Drop in the ${label} recording.`,
      isReplaceableSlot: true, mediaShape: 'rounded', mediaAspectRatio: '16:9',
      x: 72, y: 54, z: 10, widthPct: 40, entrance: 'none', groupId: 'shot',
    },
    {
      id: `${prefix}-frame`, kind: 'widget', name: `${label} frame`, widgetKind: kind, widgetTitle: label,
      widgetData: kind === 'DeviceFrameCard'
        ? { primaryText: label, secondaryText: urlText ?? 'app.flowline.io' }
        : { primaryText: urlText ?? 'flowline.app', secondaryText: '● Live', items: [label, 'Proof on screen'], frameAssetLayerId: `${prefix}-screen` },
      x: 72, y: 54, z: 26, widthPct: 40, entrance: 'slideUp', delaySec: 0.1, groupId: 'shot',
      ...(kind === 'DeviceFrameCard' ? { widgetCornerRadius: 12 } : {}),
    },
  ];
}

function cursor(prefix: string, points: Array<Record<string, unknown>>) {
  return {
    id: `${prefix}-cursor`, kind: 'cursor', name: 'Demo cursor', x: 18, y: 78, z: 60, widthPct: 8,
    entrance: 'none', groupId: 'shot',
    cursorChoreography: { waypoints: points, style: 'arrow', autoZoom: false, labelVisible: true },
  };
}

function caption(prefix: string, text: string, align: 'left' | 'right') {
  return {
    id: `${prefix}-cap`, kind: 'text', name: 'Caption', text, textRole: 'subtitle',
    x: align === 'left' ? 28 : 72, y: 14, z: 30, widthPct: 44, align,
    fontSizeMu: 3.6, fontWeight: 700, colorTone: 'primary', entrance: 'wordBlurRise', groupId: 'shot',
  };
}

function createClickToClimax(): StarterTemplate {
  const beats: BeatSpec[] = [
    {
      id: 'cc-1', role: 'hook', name: 'Hook · Tap the Live Demo', vo: 'Tap the live demo. Two clicks open the proof with an Enter keystroke.', durationSec: 4.8, transitionOut: 'magicMoveMorph',
      camera: { preset: 'macroCursorZoom', move: 'pushIn', moveAmount: 0.4, pitchX: 4, yawY: -4, rollZ: 0, zoom: 1.02, dof: 0.14, cursorFollowZoom: { enabled: true, amount: 0.18, focusRadiusPct: 14 } },
      layers: [
        caption('cc-1', 'Tap the live demo', 'left'),
        ...mediaFrame('cc-1', 'Live product tour', 'BrowserFrame'),
        cursor('cc-1', [
          { tSec: 0.2, xPct: 30, yPct: 72 }, { tSec: 0.9, xPct: 52, yPct: 56, click: true, label: 'Open the demo' },
          { tSec: 1.7, xPct: 62, yPct: 46 }, { tSec: 2.3, xPct: 52, yPct: 56, click: true, keys: 'Enter', label: 'Reveal the proof' },
        ]),
        { id: 'cc-1-note', kind: 'text', name: 'Hook note', text: 'Live demo, no recording. The frame is the product.', textRole: 'caption', x: 28, y: 34, z: 30, widthPct: 44, align: 'left', fontSizeMu: 2.6, fontWeight: 500, colorTone: 'secondary', entrance: 'wordBlurRise', delaySec: 0.3, groupId: 'shot' },
      ],
    },
    {
      id: 'cc-2', role: 'premise', name: 'Premise · Results Worth Quoting', vo: 'Results worth quoting. The cursor tours two proof points on the device.', durationSec: 4.6, transitionOut: 'softScaleThrough',
      camera: { preset: 'gentleDrift', move: 'panRight', moveAmount: 0.3, pitchX: 3, yawY: -4, rollZ: 0, zoom: 1.02, dof: 0.14 },
      layers: [
        caption('cc-2', 'Results worth quoting', 'left'),
        ...mediaFrame('cc-2', 'Results on device', 'DeviceFrameCard', 'app.flowline.io'),
        cursor('cc-2', [
          { tSec: 0.3, xPct: 44, yPct: 62 }, { tSec: 1.1, xPct: 58, yPct: 48, click: true, label: 'First proof point' },
          { tSec: 1.9, xPct: 68, yPct: 60 }, { tSec: 2.6, xPct: 60, yPct: 44, click: true, label: 'Second proof point' },
        ]),
        { id: 'cc-2-note', kind: 'text', name: 'Proof note', text: 'Two proof points, one continuous tour.', textRole: 'caption', x: 28, y: 34, z: 30, widthPct: 44, align: 'left', fontSizeMu: 2.6, fontWeight: 500, colorTone: 'secondary', entrance: 'wordBlurRise', delaySec: 0.3, groupId: 'shot' },
      ],
    },
    {
      id: 'cc-3', role: 'mechanism', name: 'Mechanism · Tour Up Close', vo: 'Tour the interface up close. A slow follow-zoom keeps the cursor honest.', durationSec: 4.8, transitionOut: 'blurCrossfade',
      camera: { preset: 'macroCursorZoom', move: 'pushIn', moveAmount: 0.5, pitchX: 4, yawY: 5, rollZ: 0, zoom: 1.03, dof: 0.16, cursorFollowZoom: { enabled: true, amount: 0.22, focusRadiusPct: 12 } },
      layers: [
        caption('cc-3', 'Tour the interface up close', 'left'),
        ...mediaFrame('cc-3', 'Interface tour', 'BrowserFrame'),
        cursor('cc-3', [
          { tSec: 0.2, xPct: 48, yPct: 66 }, { tSec: 1.2, xPct: 64, yPct: 50, click: true, label: 'Zoom to the chart' },
          { tSec: 2.1, xPct: 56, yPct: 58 }, { tSec: 2.9, xPct: 66, yPct: 46, keys: 'Tab', label: 'Next control' },
        ]),
        { id: 'cc-3-note', kind: 'text', name: 'Tour note', text: 'Follow-zoom rides every waypoint.', textRole: 'caption', x: 28, y: 34, z: 30, widthPct: 44, align: 'left', fontSizeMu: 2.6, fontWeight: 500, colorTone: 'secondary', entrance: 'wordBlurRise', delaySec: 0.3, groupId: 'shot' },
      ],
    },
    {
      id: 'cc-4', role: 'rule', name: 'Rule · Ask, Then Ship', vo: 'Ask in plain words. The composer expands and the thread answers itself.', durationSec: 4.6, transitionOut: 'magicMoveMorph',
      camera: { preset: 'gentleDrift', move: 'panLeft', moveAmount: 0.3, pitchX: 3, yawY: 6, rollZ: 0, zoom: 1.02, dof: 0.14 },
      layers: [
        caption('cc-4', 'Ask, then ship it', 'left'),
        {
          id: 'cc-4-composer', kind: 'widget', name: 'Prompt composer', widgetKind: 'ComposerPromptCard', widgetTitle: 'Composer',
          widgetData: { primaryText: 'Build a launch cut with the proof first', secondaryText: 'Send', items: ['You: Build a launch cut with the proof first', 'Assistant: Drafted. Three beats, proof at beat two.'] },
          x: 72, y: 54, z: 26, widthPct: 44, entrance: 'slideUp', delaySec: 0.1, groupId: 'shot',
        },
        cursor('cc-4', [
          { tSec: 0.2, xPct: 40, yPct: 70 }, { tSec: 1.0, xPct: 60, yPct: 52, click: true, keys: 'Return', label: 'Ask' },
          { tSec: 1.9, xPct: 70, yPct: 60 }, { tSec: 2.6, xPct: 62, yPct: 50, click: true, label: 'Ship it' },
        ]),
        { id: 'cc-4-note', kind: 'text', name: 'Composer note', text: 'Attachment slot, typed prompt, thread, send.', textRole: 'caption', x: 28, y: 34, z: 30, widthPct: 44, align: 'left', fontSizeMu: 2.6, fontWeight: 500, colorTone: 'secondary', entrance: 'wordBlurRise', delaySec: 0.3, groupId: 'shot' },
      ],
    },
    {
      id: 'cc-5', role: 'consequence', name: 'Consequence · Three Taps', vo: 'Three taps to checkout. The same tour carries a buyer to the sale.', durationSec: 4.8, transitionOut: 'softScaleThrough',
      camera: { preset: 'macroCursorZoom', move: 'tiltUp', moveAmount: 0.3, pitchX: 4, yawY: -5, rollZ: 0, zoom: 1.02, dof: 0.14 },
      layers: [
        caption('cc-5', 'Three taps to checkout', 'left'),
        ...mediaFrame('cc-5', 'Checkout flow', 'BrowserFrame'),
        cursor('cc-5', [
          { tSec: 0.2, xPct: 46, yPct: 64 }, { tSec: 0.9, xPct: 58, yPct: 52, click: true, label: 'Tap one' },
          { tSec: 1.7, xPct: 66, yPct: 56, click: true, label: 'Tap two' },
          { tSec: 2.5, xPct: 60, yPct: 48, click: true, keys: 'Enter', label: 'Tap three — done' },
        ]),
        { id: 'cc-5-note', kind: 'text', name: 'Checkout note', text: 'One tour, hook to purchase.', textRole: 'caption', x: 28, y: 34, z: 30, widthPct: 44, align: 'left', fontSizeMu: 2.6, fontWeight: 500, colorTone: 'secondary', entrance: 'wordBlurRise', delaySec: 0.3, groupId: 'shot' },
      ],
    },
    {
      id: 'cc-6', role: 'cta', name: 'Closing · Ship the Tour', vo: 'Ship the tour your buyers remember. Every click gets a close-up.', durationSec: 5.2, transitionOut: 'blurCrossfade',
      camera: { preset: 'frontClean', move: 'pullOut', moveAmount: 0.3, pitchX: 0, yawY: 0, rollZ: 0, zoom: 1, dof: 0.1 },
      layers: [
        { id: 'cc-6-hero', kind: 'text', name: 'Closing headline', text: 'Ship the tour / your buyers *remember*.', textRole: 'hero', x: 28, y: 34, z: 28, widthPct: 46, align: 'left', fontSizeMu: 6.6, fontWeight: 800, entrance: 'editorialMaskSlide' },
        { id: 'cc-6-sub', kind: 'text', name: 'Closing dek', text: 'Every click gets a close-up. Your demo, directed.', textRole: 'subtitle', x: 28, y: 56, z: 14, widthPct: 46, align: 'left', fontSizeMu: 4.2, fontWeight: 400, entrance: 'slideUp', delaySec: 0.16 },
        ...mediaFrame('cc-6', 'Final cover', 'BrowserFrame'),
      ],
    },
  ];
  return film(
    { id: 'flagship-click-to-climax', label: 'Click to Climax', tagline: '16:9 · SaaS live-demo film · cursor choreography, follow-zoom, live device frames' },
    {
      title: 'Click to Climax',
      tasteSkillId: 'tactile-saas-cursor-demo',
      dimensionProfile: '2d',
      renderMode: '2.5dSpatial',
      format: { aspectRatio: '16:9', resolutionTier: '1080p', fps: 60, posterizeFps: 0, seamlessLoop: false },
      audio: { soundPack: 'cleanGlass', sfxVolume: 0.82, musicBed: 'minimalPluck', musicVolume: 0.35, bpm: 120, voiceoverEnabled: false },
      brandKit: { name: 'Flowline Relay', accent: '#38B8F8', secondary: '#818CFF', origin: 'template' },
      background: { family: 'shader', preset: 'silkFolds', stageMood: 'obsidianInk', textZoneClearMask: true, counterLightTone: 'sky', floorReflection: true },
      typography: { archetype: 'precisionGrotesk', entranceMode: 'scaleSnapLock', displayFont: 'Space Grotesk', bodyFont: 'Inter' },
    },
    beats,
  );
}

// ---------------------------------------------------------------------------
// 3. GLASS OBSERVATORY — Sheet3D + Pivot3D cinema (the 3D film)
// ---------------------------------------------------------------------------

function veins(primary: string, secondary: string, scale: number, seed: number) {
  return {
    resolution: 512,
    proceduralPattern: { kind: 'veins', primaryColor: primary, secondaryColor: secondary, scale, seed, lineWidth: 2.5 },
    bumpScale: 0.04,
  };
}

function glassSheet(id: string, x: number, y: number, seed: number, extra: Record<string, unknown> = {}) {
  return {
    id, kind: 'model3d', name: 'Glass sheet', assembly3d: 'Sheet3D',
    geometryPathData: 'M 4 60 C 20 20 40 84 58 44 C 72 12 88 60 96 32',
    material3d: 'frostedCeramic', primitiveColor: '#EFE9DC',
    surfaceMap: veins('#0E6B5E', '#F2EDE3', 6, seed),
    x, y, z: 14, widthPct: 38, rot3dX: 8, rot3dY: -14, entrance: 'focusPull', delaySec: 0.12, ...extra,
  };
}

function glassRig(id: string, x: number, y: number, seed: number, amp = 28, speed = 1.1) {
  return {
    id, kind: 'model3d', name: 'Pane rig', assembly3d: 'Group3D', material3d: 'frostedCeramic', primitiveColor: '#F4EFE4',
    x, y, z: 14, widthPct: 38, rot3dX: 6, rot3dY: -12, entrance: 'focusPull', delaySec: 0.12,
    parts3d: [
      { id: `${id}-hinge`, kind: 'Pivot3D', position: [0.1, 0.05, 0], pivot: [0.05, 0, 0], oscillate: { ampRotZ: amp, speed, waveShape: 'sine' } },
      {
        id: `${id}-pane`, parentPartId: `${id}-hinge`, kind: 'Sheet3D',
        geometryPathData: 'M 0 0 L 70 15 L 60 75 L 0 40 Z', material3d: 'frostedCeramic', primitiveColor: '#F4EFE4',
        surfaceMap: veins('#0E6B5E', '#F2EDE3', 6, seed), pbr: { roughness: 0.35, clearcoat: 0.6 },
      },
    ],
  };
}

function createGlassObservatory(): StarterTemplate {
  const cam = (preset: string, move: string) => ({ preset, move, moveAmount: 0.35, pitchX: 6, yawY: -8, rollZ: 0, zoom: 1.03, dof: 0.18 });
  const beats: BeatSpec[] = [
    {
      id: 'go-1', role: 'hook', name: 'Hook · Daylight Bent', vo: 'Daylight, bent through glass. An organic sheet catches the morning grid.', durationSec: 4.8, transitionOut: 'focusRackDissolve',
      camera: cam('heroTiltReveal', 'pushIn'),
      layers: [
        ...readingColumn('go-1', 'Daylight, bent / through *glass*.', 'An organic sheet catches the morning grid.', { headSize: 5.8, headEntrance: 'editorialMaskSlide', subEntrance: 'wordBlurRise', headY: 34 }),
        glassSheet('go-1-sheet', 72, 54, 3),
      ],
    },
    {
      id: 'go-2', role: 'premise', name: 'Premise · A Pivot Breathes', vo: 'A pivot joint breathes under the pane on a slow sine wave.', durationSec: 4.6, transitionOut: 'focusRackDissolve',
      camera: cam('isometricLeft', 'orbitLeft'),
      layers: [
        ...readingColumn('go-2', 'A pivot *breathes* / under the pane.', 'One hinge carries the whole sheet on a slow wave.', { headSize: 5.5, headY: 34 }),
        glassRig('go-2-rig', 72, 52, 5),
        { id: 'go-2-tag', kind: 'text', name: 'Rig tag', text: 'PIVOT3D · SINE 1.1 HZ', textRole: 'monoLabel', x: 72, y: 82, z: 20, widthPct: 38, align: 'center', fontSizeMu: 1.7, fontWeight: 500, colorTone: 'secondary', entrance: 'typewriter', delaySec: 0.24 },
      ],
    },
    {
      id: 'go-3', role: 'mechanism', name: 'Mechanism · Veins Swim', vo: 'Mineral veins swim the frosted surface. The pattern is procedural and seeded.', durationSec: 4.6, transitionOut: 'softScaleThrough',
      camera: cam('isometricRight', 'orbitRight'),
      layers: [
        ...readingColumn('go-3', 'Veins of glaze / *swim* the surface.', 'Procedural ceramic, seeded once, identical in export.', { headSize: 5.5, headY: 34 }),
        { ...glassSheet('go-3-sheet', 28, 54, 11), x: 72, surfaceMap: veins('#C98A2B', '#FBF8F1', 5, 11) },
        { id: 'go-3-tag', kind: 'text', name: 'Vein tag', text: 'SURFACEMAP · VEINS SEED 11', textRole: 'monoLabel', x: 72, y: 82, z: 20, widthPct: 38, align: 'center', fontSizeMu: 1.7, fontWeight: 500, colorTone: 'secondary', entrance: 'typewriter', delaySec: 0.24 },
      ],
    },
    {
      id: 'go-4', role: 'rule', name: 'Rule · One Material', vo: 'One material carries every pane. Frosted ceramic unifies daylight and glare.', durationSec: 4.4, transitionOut: 'focusRackDissolve',
      camera: cam('gentleDrift', 'panRight'),
      layers: [
        ...readingColumn('go-4', 'One material / carries *every* pane.', 'Frosted ceramic unifies daylight, shadow, and glare.', { headSize: 5.5, headY: 34 }),
        glassSheet('go-4-sheet', 72, 54, 17),
      ],
    },
    {
      id: 'go-5', role: 'consequence', name: 'Consequence · The Sheet Lifts', vo: 'The sheet lifts and catches halation. Kodak warmth blooms along every rim.', durationSec: 4.6, transitionOut: 'softScaleThrough',
      camera: cam('heroTiltReveal', 'tiltUp'),
      layers: [
        ...readingColumn('go-5', 'The sheet *lifts*, / catching halation.', 'Kodak warmth blooms along every lifted rim.', { headSize: 5.5, headY: 34 }),
        glassRig('go-5-rig', 72, 52, 23, 34, 0.9),
      ],
    },
    {
      id: 'go-6', role: 'cta', name: 'Closing · Living Glass', vo: 'Pour light over living glass. An editorial daylight study, rendered live.', durationSec: 5.0, transitionOut: 'blurCrossfade',
      camera: cam('frontClean', 'pullOut'),
      layers: [
        { id: 'go-6-hero', kind: 'text', name: 'Closing headline', text: 'Pour light over / *living* glass.', textRole: 'hero', x: 28, y: 34, z: 22, widthPct: 44, align: 'left', fontSizeMu: 5.8, fontWeight: 700, entrance: 'editorialMaskSlide' },
        { id: 'go-6-sub', kind: 'text', name: 'Closing dek', text: 'Atelier Lumen · an editorial daylight study.', textRole: 'subtitle', x: 28, y: 58, z: 14, widthPct: 44, align: 'left', fontSizeMu: 2.4, fontWeight: 400, colorTone: 'secondary', entrance: 'wordBlurRise', delaySec: 0.16 },
        glassSheet('go-6-sheet', 72, 54, 29),
      ],
    },
  ];
  return film(
    { id: 'flagship-glass-observatory', label: 'Glass Observatory', tagline: '16:9 · Sheet3D + Pivot3D rig cinema · procedural veins, Kodak halation look' },
    {
      title: 'Glass Observatory',
      tasteSkillId: 'editorial-daylight-glass',
      dimensionProfile: '2d+3d',
      renderMode: 'hybridCinema',
      format: { aspectRatio: '16:9', resolutionTier: '1080p', fps: 30, posterizeFps: 0, seamlessLoop: false },
      audio: { soundPack: 'cleanGlass', sfxVolume: 0.78, musicBed: 'acousticMarimba', musicVolume: 0.32, bpm: 110, voiceoverEnabled: false },
      brandKit: { name: 'Atelier Lumen', accent: '#0E6B5E', secondary: '#C98A2B', origin: 'template' },
      background: {
        family: 'shader', preset: 'flutedGlassRefraction', stageMood: 'studioCycloramaWhite', lightingRig: 'softboxCyclorama', floorReflection: true, textZoneClearMask: true, counterLightTone: 'brand',
        postFx: { vignette: 0.22, grain: 0.05, bloom: 0.25, ssao: 0.3, filmLook: 'kodak2383Warm', halation: 0.45, temperature: 0.12, contrast: 1.08 },
      },
      typography: { archetype: 'editorialAuthority', entranceMode: 'wordBlurRise', displayFont: 'Fraunces', bodyFont: 'Inter' },
    },
    beats,
  );
}

// ---------------------------------------------------------------------------
// 4. ROUTE OF LIGHT — portrait path journey (Phase H duplicator film)
// ---------------------------------------------------------------------------

function createRouteOfLight(): StarterTemplate {
  const routePath = 'M 6 78 C 22 22 40 84 56 40 C 70 8 84 58 94 26';
  const riders: Array<[string, string, string, string]> = [
    ['hook', 'A journey, / drawn in *light*.', 'Plan', 'A route is drawn first. The riders follow it.'],
    ['premise', 'Every stop / *earns* its place.', 'Build', 'Each rider carries one honest stop on the route.'],
    ['mechanism', 'The path / *drives* the motion.', 'Test', 'Arc-length spacing sets the rhythm. No guesswork.'],
    ['rule', 'Loop it, / and it *never* ends.', 'Ship', 'The loop wraps last to first. The journey restarts itself.'],
    ['consequence', 'Orient every step / to the *road*.', 'Learn', 'Tangent orientation turns riders into travellers.'],
    ['cta', 'Draw yours. / *Ride* it.', 'Grow', 'Draw a route. Your items already know the way.'],
  ];
  const demos: Array<Record<string, unknown>> = [
    {},
    { id: 'rl-2-conn', kind: 'connector', name: 'Route connector', x: 50, y: 62, z: 20, widthPct: 44, connectorFromLayerId: 'rl-2-route', connectorToLayerId: 'rl-2-dup', connectorPulse: true, connectorWidthPx: 3, entrance: 'none' },
    { id: 'rl-3-swarm', kind: 'model3d', name: 'Waypoint swarm', assembly3d: 'VoxelSwarm3D', swarmFormation: 'vortex', particleCount: 120, particleShape3d: 'cube', particlePalette: ['#7CFFB2', '#6A8CFF'], swarmTargetShape: 'roundedCube', formationProgress: 0, x: 90, y: 10, z: 12, widthPct: 14, heightScale: 1, spinSpeed: 0.12, entrance: 'none' },
    {},
    { id: 'rl-5-icon', kind: 'icon', name: 'Waypoint marker', iconSlug: 'lucide:compass', x: 8, y: 10, z: 24, widthPct: 10, entrance: 'popSpring' },
    {},
  ];
  const beats: BeatSpec[] = riders.map(([role, headText, label, vo], i) => {
    const p = `rl-${i + 1}`;
    const layers: Array<Record<string, unknown>> = [
      {
        id: `${p}-head`, kind: 'text', name: 'Headline', text: headText, textRole: 'hero',
        x: 50, y: 24, z: 22, widthPct: 76, align: 'center', fontSizeMu: 6.4, fontWeight: 800, entrance: 'scaleSnapLock',
      },
      {
        id: `${p}-route`, kind: 'vector', name: 'Route spline', vectorPrimitive: 'path', vectorPathData: routePath, vectorViewBox: '0 0 100 100',
        vectorFill: { kind: 'none', color: '#E44C7A', secondaryColor: '#385A78', angleDeg: 0, opacity: 1 },
        vectorStroke: { kind: 'solid', color: '#E44C7A', secondaryColor: '#385A78', angleDeg: 0, opacity: 1 },
        vectorStrokeWidth: 2.2, vectorTrimAnimated: true,
        x: 50, y: 62, z: 10, widthPct: 78, entrance: 'none',
      },
      {
        id: `${p}-dup`, kind: 'duplicator', name: 'Route riders', x: 50, y: 62, z: 16, widthPct: 78,
        duplicatorDistribution: 'path', duplicatorPathLayerId: `${p}-route`,
        duplicatorPathLoop: true, duplicatorPathOrient: true, duplicatorOrbitSpeed: 0.06,
        duplicatorItemSizePct: 10,
        duplicatorItems: ['Plan', 'Build', 'Test', 'Ship', 'Learn', 'Grow'].map((l) => ({ label: l })),
        entrance: 'none',
      },
      {
        id: `${p}-cap`, kind: 'text', name: 'Route caption', text: vo, textRole: 'subtitle',
        x: 50, y: 86, z: 20, widthPct: 76, align: 'center', fontSizeMu: 2.4, fontWeight: 500, colorTone: 'secondary', entrance: 'editorialMaskSlide', delaySec: 0.2,
      },
      {
        id: `${p}-tag`, kind: 'text', name: 'Waypoint tag', text: `STOP ${String(i + 1).padStart(2, '0')} · ${label.toUpperCase()}`, textRole: 'monoLabel',
        x: 50, y: 8, z: 24, widthPct: 60, align: 'center', fontSizeMu: 2.0, fontWeight: 700, colorTone: 'accent', entrance: 'scaleSnapLock', delaySec: 0.08,
      },
    ];
    if (demos[i].id) layers.push(demos[i]);
    return {
      id: p, role, name: `${role} · ${label}`, vo, durationSec: 4.6,
      transitionOut: i === 5 ? 'zPortalFlyThrough' : 'softScaleThrough',
      camera: { preset: 'frontClean', move: ['pushIn', 'panRight', 'tiltUp', 'orbitRight', 'dollyZoom', 'pullOut'][i], moveAmount: 0.35, pitchX: 0, yawY: 0, rollZ: 0, zoom: 1, dof: 0.14 },
      layers,
    };
  });
  return film(
    { id: 'flagship-route-of-light', label: 'Route of Light', tagline: '9:16 · portrait journey · path-distribution duplicator rides a vector spline, looped and oriented' },
    {
      title: 'Route of Light',
      tasteSkillId: 'obsidian-macro-hardware',
      dimensionProfile: '2d',
      renderMode: '2.5dSpatial',
      format: { aspectRatio: '9:16', resolutionTier: '1080p', fps: 30, posterizeFps: 0, seamlessLoop: true },
      audio: { soundPack: 'cleanGlass', musicBed: 'warmPulse', musicVolume: 0.3, bpm: 120, voiceoverEnabled: false },
      brandKit: { name: 'Routeworks', accent: '#E44C7A', secondary: '#385A78', origin: 'template' },
      background: { family: 'grid', preset: 'dotMatrixMargin', stageMood: 'midnightNavy', lightingRig: 'softboxCyclorama', textZoneClearMask: true, counterLightTone: 'brand' },
      typography: { archetype: 'geometricModern', entranceMode: 'wordBlurRise', displayFont: 'Space Grotesk', bodyFont: 'Inter' },
      camera3dPath: { points: [{ x: -3, y: 1, z: 6 }, { x: 0, y: 0.5, z: 5 }, { x: 3, y: 1, z: 6 }], lookAt: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }], focalMm: [35, 48, 35] },
    },
    beats,
  );
}

// ---------------------------------------------------------------------------
// 5. DATA IN ORBIT — numbers film (data-instrument power)
// ---------------------------------------------------------------------------

function createDataInOrbit(): StarterTemplate {
  const cam = { preset: 'frontClean', move: 'static', moveAmount: 0, pitchX: 0, yawY: 0, rollZ: 0, zoom: 1, dof: 0.12 };
  const beats: BeatSpec[] = [
    {
      id: 'do-1', role: 'hook', name: 'Hook · A Number Is Not Data', vo: 'A number is only the beginning. Values become coordinates here.', durationSec: 4.6, transitionOut: 'verticalEditorialPush', camera: cam,
      layers: [
        textLayer('do-1', 'A number is only / the *beginning*.', 27, 32, 40),
        { id: 'do-1-donut', kind: 'widget', name: 'Segment ring', widgetKind: 'DonutRingChart', widgetTitle: 'Where the hours go', widgetData: { primaryText: '72%', secondaryText: 'of output lands in week one', items: ['Build', 'Review', 'Ship'], values: [52, 28, 20] }, x: 74, y: 50, z: 24, widthPct: 38, entrance: 'editorialMaskSlide', delaySec: 0.12, widgetCornerRadius: 0, cardChrome: 'none' },
        { id: 'do-1-sub', kind: 'text', name: 'Hook dek', text: 'Values become coordinates. Coordinates become a line.', textRole: 'subtitle', x: 27, y: 66, z: 14, widthPct: 40, align: 'left', fontSizeMu: 4.2, fontWeight: 400, entrance: 'slideUp', delaySec: 0.2 },
      ],
    },
    {
      id: 'do-2', role: 'premise', name: 'Premise · Bars Grow Themselves', vo: 'The line becomes an area. Bars grow themselves, one honest quarter at a time.', durationSec: 4.4, transitionOut: 'baselineMaskWipe', camera: cam,
      layers: [
        textLayer('do-2', 'Each quarter / *earns* its bar.', 27, 32, 40),
        { id: 'do-2-bars', kind: 'widget', name: 'Quarter bars', widgetKind: 'BarGrowth', widgetTitle: 'Output by quarter', widgetData: { primaryText: 'Output by quarter', values: [38, 56, 48, 78, 96] }, x: 74, y: 50, z: 24, widthPct: 38, entrance: 'editorialMaskSlide', delaySec: 0.12, widgetCornerRadius: 0, cardChrome: 'none' },
        { id: 'do-2-sub', kind: 'text', name: 'Premise dek', text: 'One honest quarter at a time. Nothing smoothed over.', textRole: 'subtitle', x: 27, y: 56, z: 14, widthPct: 40, align: 'left', fontSizeMu: 4.2, fontWeight: 400, entrance: 'slideUp', delaySec: 0.2 },
      ],
    },
    {
      id: 'do-3', role: 'mechanism', name: 'Mechanism · Candles Tell the Truth', vo: 'Candles tell the truth. Open, high, low, close — the market cannot hide.', durationSec: 4.6, transitionOut: 'blurCrossfade', camera: cam,
      layers: [
        textLayer('do-3', 'Candles tell / the *truth*.', 27, 32, 40),
        { id: 'do-3-candles', kind: 'widget', name: 'Candlesticks', widgetKind: 'CandlestickChart', widgetTitle: 'Weekly closes', widgetData: { primaryText: 'BUY', secondaryText: 'closes held the week', values: [42, 58, 50, 54, 55, 72, 63, 68, 66, 84, 76, 82] }, x: 74, y: 50, z: 24, widthPct: 38, entrance: 'editorialMaskSlide', delaySec: 0.12, widgetCornerRadius: 0, cardChrome: 'none' },
        { id: 'do-3-sub', kind: 'text', name: 'Mechanism dek', text: 'Open, high, low, close. Nothing is averaged away.', textRole: 'subtitle', x: 27, y: 56, z: 14, widthPct: 40, align: 'left', fontSizeMu: 4.2, fontWeight: 400, entrance: 'slideUp', delaySec: 0.2 },
      ],
    },
    {
      id: 'do-4', role: 'rule', name: 'Rule · Counted, Not Claimed', vo: 'Counted, not claimed. The odometer rolls to the real number and stops there.', durationSec: 4.4, transitionOut: 'verticalEditorialPush', camera: cam,
      layers: [
        textLayer('do-4', 'Counted, / not *claimed*.', 27, 32, 40),
        { id: 'do-4-odo', kind: 'widget', name: 'Odometer', widgetKind: 'OdometerStat', widgetTitle: 'Verified outputs', widgetData: { primaryText: '128,400', secondaryText: 'verified outputs shipped' }, x: 74, y: 50, z: 24, widthPct: 38, entrance: 'editorialMaskSlide', delaySec: 0.12, widgetCornerRadius: 0, cardChrome: 'none', soundCue: 'counterTicks' },
        { id: 'do-4-sub', kind: 'text', name: 'Rule dek', text: 'The odometer rolls to the real number and stops.', textRole: 'subtitle', x: 27, y: 56, z: 14, widthPct: 40, align: 'left', fontSizeMu: 4.2, fontWeight: 400, entrance: 'slideUp', delaySec: 0.2 },
      ],
    },
    {
      id: 'do-5', role: 'consequence', name: 'Consequence · Everything Orbits', vo: 'Everything orbits. The sphere holds every value in one rotating field.', durationSec: 4.6, transitionOut: 'baselineMaskWipe', camera: cam,
      layers: [
        textLayer('do-5', 'Everything / *orbits*.', 27, 32, 40),
        { id: 'do-5-line', kind: 'widget', name: 'Sparkline', widgetKind: 'SparklineTrend', widgetTitle: 'Signal over time', widgetData: { primaryText: 'Signal', secondaryText: 'index 100', values: [22, 35, 31, 48, 44, 61, 58, 74, 82, 91] }, x: 74, y: 36, z: 24, widthPct: 38, entrance: 'editorialMaskSlide', delaySec: 0.12, widgetCornerRadius: 0, cardChrome: 'none' },
        { id: 'do-5-orb', kind: 'duplicator', name: 'Value orbit', x: 74, y: 66, z: 18, widthPct: 40, duplicatorDistribution: 'sphere3D', duplicatorRadiusPct: 18, duplicatorItemSizePct: 12, duplicatorOrbitSpeed: 0.25, duplicatorItems: [{ label: 'Q1' }, { label: 'Q2' }, { label: 'Q3' }, { label: 'Q4' }], entrance: 'editorialMaskSlide', delaySec: 0.2 },
        { id: 'do-5-sub', kind: 'text', name: 'Consequence dek', text: 'One rotating field holds every value at once.', textRole: 'subtitle', x: 27, y: 56, z: 14, widthPct: 40, align: 'left', fontSizeMu: 4.2, fontWeight: 400, entrance: 'slideUp', delaySec: 0.2 },
      ],
    },
    {
      id: 'do-6', role: 'cta', name: 'Closing · Turn Data to Motion', vo: 'Turn information into motion. Every frame remains deterministic and editable.', durationSec: 5.2, transitionOut: 'blurCrossfade', camera: cam,
      layers: [
        textLayer('do-6', 'Turn information / into *motion*.', 27, 34, 40),
        { id: 'do-6-sub', kind: 'text', name: 'Closing dek', text: 'Deterministic, seekable, and editable in Properties.', textRole: 'subtitle', x: 27, y: 58, z: 14, widthPct: 40, align: 'left', fontSizeMu: 4.2, fontWeight: 400, entrance: 'slideUp', delaySec: 0.2 },
        { id: 'do-6-count', kind: 'metric', name: 'Finale counter', metricValue: '100%', metricLabel: 'deterministic frames', fontSizeMu: 8, x: 74, y: 52, z: 24, widthPct: 38, align: 'center', entrance: 'editorialMaskSlide', delaySec: 0.16, soundCue: 'counterTicks' },
      ],
    },
  ];
  return film(
    { id: 'flagship-data-in-orbit', label: 'Data in Orbit', tagline: '1:1 · numbers film · donut, bars, candlesticks, odometer and a sphere field' },
    {
      title: 'Data in Orbit',
      tasteSkillId: 'editorial-data-storytelling',
      dimensionProfile: '2d',
      renderMode: '2dMinimal',
      format: { aspectRatio: '1:1', resolutionTier: '1080p', fps: 30, posterizeFps: 0, seamlessLoop: false },
      audio: { soundPack: 'cleanGlass', musicBed: 'minimalPluck', musicVolume: 0.3, bpm: 120, voiceoverEnabled: false },
      brandKit: { name: 'Orbital Metrics', accent: '#E85D3F', secondary: '#1D4ED8', origin: 'template' },
      background: { family: 'threeWorld', preset: 'dottedGlobe3D', stageMood: 'mineralSlate', lightingRig: 'softboxCyclorama', textZoneClearMask: true, counterLightTone: 'brand' },
      typography: { archetype: 'systemsMono', entranceMode: 'editorialMaskSlide', displayFont: 'Space Grotesk', bodyFont: 'Inter' },
    },
    beats,
  );
}

function textLayer(prefix: string, text: string, x: number, y: number, widthPct: number) {
  return {
    id: `${prefix}-head`, kind: 'text', name: 'Headline', text, textRole: 'title',
    x, y, z: 22, widthPct, align: 'left', fontSizeMu: 6.6, fontWeight: 800, entrance: 'editorialMaskSlide', delaySec: 0.08,
  };
}

// ---------------------------------------------------------------------------
// 6. NEON CARTOON — cel poster film (pure loud-pop power)
// ---------------------------------------------------------------------------

function createNeonCartoon(): StarterTemplate {
  const pop = (p: string, text: string, y: number, size: number, accent = false) => ({
    id: `${p}-head`, kind: 'text', name: 'Poster headline', text, textRole: 'hero',
    x: 50, y, z: 24, widthPct: 82, align: 'center', fontSizeMu: size, fontWeight: 900,
    ...(accent ? { colorTone: 'accent' as const } : {}),
    entrance: 'scaleSnapLock', delaySec: 0.08,
  });
  const burst = (p: string, x: number, y: number, preset = 'sparkRing') => ({
    id: `${p}-burst`, kind: 'shape', name: 'Burst', shapeKind: 'particleBurst', x, y, z: 18,
    widthPct: 22, colorTone: 'accent', entrance: 'popSpring', delaySec: 0.3,
    particleConfig: { preset, count: 28, seed: 11, spread: 1.2, triggerAtPct: 0.08, gravity: 0.2 },
  });
  const cam = (move: string, preset = 'frontClean') => ({ preset, move, moveAmount: 0.35, pitchX: 0, yawY: 0, rollZ: 0, zoom: 1.02, dof: 0.1 });
  const beats: BeatSpec[] = [
    {
      id: 'nc-1', role: 'hook', name: 'Hook · Loud From Frame One', vo: 'Loud from frame one. A poster hits harder than a paragraph ever could.', durationSec: 4.4, transitionOut: 'whipPanDirectional', camera: cam('pushIn'),
      layers: [
        pop('nc-1', 'LOUD FROM / FRAME *ONE*.', 38, 9.5, true),
        burst('nc-1', 22, 24),
        { id: 'nc-1-sub', kind: 'text', name: 'Hook dek', text: 'A poster hits harder than a paragraph could.', textRole: 'subtitle', x: 50, y: 62, z: 14, widthPct: 74, align: 'center', fontSizeMu: 3.4, fontWeight: 600, entrance: 'elasticPop', delaySec: 0.24 },
      ],
    },
    {
      id: 'nc-2', role: 'premise', name: 'Premise · Ink First, Color Second', vo: 'Ink first, color second. Halftone dots carry the speed lines home.', durationSec: 4.4, transitionOut: 'splitColumnShutter', camera: cam('panRight'),
      layers: [
        pop('nc-2', 'Ink first. / Color *second*.', 40, 8.4),
        burst('nc-2', 78, 68, 'confettiPop'),
        { id: 'nc-2-sub', kind: 'text', name: 'Premise dek', text: 'Halftone dots carry the speed lines home.', textRole: 'subtitle', x: 50, y: 64, z: 14, widthPct: 74, align: 'center', fontSizeMu: 3.4, fontWeight: 600, entrance: 'elasticPop', delaySec: 0.24 },
      ],
    },
    {
      id: 'nc-3', role: 'mechanism', name: 'Mechanism · The Word Breaks Cover', vo: 'The hero word steps through the matte. Step once, and the frame follows.', durationSec: 4.6, transitionOut: 'softScaleThrough', camera: cam('handheld'),
      layers: [
        { id: 'nc-3-matte', kind: 'shape', name: 'Matte word', shapeKind: 'highlightBlock', x: 50, y: 30, z: 8, widthPct: 64, heightScale: 1.6, colorTone: 'accent', entrance: 'none' },
        { id: 'nc-3-hero', kind: 'text', name: 'Matte hero', text: '==BREAKTHROUGH==', textRole: 'hero', x: 50, y: 34, z: 24, widthPct: 80, align: 'center', fontSizeMu: 8.8, fontWeight: 900, trackMatte: { sourceLayerId: 'nc-3-matte', mode: 'alpha' }, hideMatteSource: true, entrance: 'scaleSnapLock', delaySec: 0.1 },
        { id: 'nc-3-sub', kind: 'text', name: 'Mechanism dek', text: 'Hidden matte, visible word. One stepped pop.', textRole: 'subtitle', x: 50, y: 62, z: 14, widthPct: 74, align: 'center', fontSizeMu: 3.4, fontWeight: 600, entrance: 'elasticPop', delaySec: 0.3 },
        burst('nc-3', 80, 24),
      ],
    },
    {
      id: 'nc-4', role: 'rule', name: 'Rule · Countdown to Impact', vo: 'Countdown to impact. Every pop lands on the beat, never before it.', durationSec: 4.6, transitionOut: 'whipPanDirectional', camera: cam('tiltDown'),
      layers: [
        pop('nc-4', 'Countdown to / *impact*.', 32, 8.4),
        { id: 'nc-4-count', kind: 'widget', name: 'Countdown', widgetKind: 'CountdownTimer', widgetTitle: 'Countdown to impact', widgetData: { primaryText: 'Impact in', secondaryText: '12 DEC 2026', values: [0, 0, 45, 0] }, x: 50, y: 56, z: 22, widthPct: 52, entrance: 'elasticPop', delaySec: 0.2, widgetCornerRadius: 4, cardChrome: 'none' },
        burst('nc-4', 16, 66, 'dustPuff'),
      ],
    },
    {
      id: 'nc-5', role: 'consequence', name: 'Consequence · The Poster Remembers', vo: 'The poster remembers. One burst, one word, and the room is already yours.', durationSec: 4.6, transitionOut: 'splitColumnShutter', camera: cam('orbitLeft'),
      layers: [
        pop('nc-5', 'The poster / *remembers*.', 42, 8.8, true),
        burst('nc-5', 50, 66, 'sparkRing'),
        { id: 'nc-5-sub', kind: 'text', name: 'Consequence dek', text: 'One burst. One word. The room is already yours.', textRole: 'subtitle', x: 50, y: 78, z: 14, widthPct: 74, align: 'center', fontSizeMu: 3.4, fontWeight: 600, entrance: 'elasticPop', delaySec: 0.24 },
      ],
    },
    {
      id: 'nc-6', role: 'cta', name: 'Closing · Make It Loud', vo: 'Make it loud. Step once, pop hard, and ship the poster tonight.', durationSec: 5.0, transitionOut: 'softScaleThrough', camera: cam('pullOut'),
      layers: [
        pop('nc-6', 'Make it *loud*.', 42, 10.5, true),
        burst('nc-6', 50, 64),
        { id: 'nc-6-sub', kind: 'text', name: 'Closing dek', text: 'Step once. Pop hard. Ship the poster tonight.', textRole: 'subtitle', x: 50, y: 78, z: 14, widthPct: 74, align: 'center', fontSizeMu: 3.4, fontWeight: 600, entrance: 'elasticPop', delaySec: 0.24 },
      ],
    },
  ];
  return film(
    { id: 'flagship-neon-cartoon', label: 'Neon Cartoon', tagline: '9:16 · cel poster film · stepped pops, particle bursts, matte-masked hero word' },
    {
      title: 'Neon Cartoon',
      tasteSkillId: 'anime-cel-motion-poster',
      dimensionProfile: '2d',
      renderMode: '2dMinimal',
      format: { aspectRatio: '9:16', resolutionTier: '1080p', fps: 30, posterizeFps: 0, seamlessLoop: false },
      audio: { soundPack: 'warmTactile', musicBed: 'analogGroove', musicVolume: 0.35, bpm: 128, voiceoverEnabled: false },
      brandKit: { name: 'Neon Press', accent: '#FF2E88', secondary: '#22D3EE', origin: 'template' },
      background: { family: 'shader', preset: 'halftoneScreen', stageMood: 'crimsonNoir', lightingRig: 'flatCatalog', textZoneClearMask: true, counterLightTone: 'brand' },
      typography: { archetype: 'swissKinetic', entranceMode: 'scaleSnapLock', displayFont: 'Space Grotesk', bodyFont: 'Inter' },
    },
    beats,
  );
}

export function createFlagshipTemplates(): StarterTemplate[] {
  return [
    createStrokeAndStone(),
    createClickToClimax(),
    createGlassObservatory(),
    createRouteOfLight(),
    createDataInOrbit(),
    createNeonCartoon(),
  ];
}

/** The six-film flagship gallery set, registered through STARTER_TEMPLATES. */
export const FLAGSHIP_TEMPLATES: StarterTemplate[] = createFlagshipTemplates();
