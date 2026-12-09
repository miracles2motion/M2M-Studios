import { stageLayerSchema, type CameraRig, type StageLayer } from '../types/motionDoc';

/**
 * Milestone B (Phase 5 item 4): Shot Recipe Presets — 1-click choreographed
 * demo sequences (frame + cursor choreography + labels) stamped onto a beat.
 * Recipes build ordinary grouped layers (`groupId: 'shot'`), so every
 * existing tool (patchLayer, keyframes, guard, export) works on them and
 * re-stamping the same beat replaces the previous recipe. All layers are
 * validated through `stageLayerSchema.parse`, so stamping always yields a
 * schema-valid beat.
 */

export const SHOT_GROUP_ID = 'shot';

export type ShotRecipeId = 'hookReveal' | 'bentoProof' | 'uiZoomTour' | 'logoResolve' | 'clickthroughTour';

export interface ShotRecipeStamp {
  layers: StageLayer[];
  cameraPatch?: Partial<CameraRig>;
  summary: string;
}

type RecipeBuilder = (beatId: string, durationSec: number) => ShotRecipeStamp;

export interface ShotRecipe {
  id: ShotRecipeId;
  title: string;
  description: string;
  build: RecipeBuilder;
}

/** Clamp waypoint times into the beat so recipes never author out-of-range choreography. */
function fitWaypoints<T extends { tSec: number }>(waypoints: readonly T[], durationSec: number): T[] {
  const cap = Math.max(0.4, durationSec - 0.15);
  return waypoints.map((wp) => ({ ...wp, tSec: Math.min(Math.max(0, wp.tSec), cap) }));
}

function shotTextLayer(
  beatId: string,
  suffix: string,
  name: string,
  text: string,
  x: number,
  y: number,
  widthPct: number,
  fontSizeMu: number,
  delaySec: number
): StageLayer {
  return stageLayerSchema.parse({
    id: `${beatId}-shot-${suffix}`,
    kind: 'text',
    name,
    text,
    textRole: 'subtitle',
    x,
    y,
    z: 30,
    widthPct,
    align: 'center',
    fontSizeMu,
    fontWeight: 700,
    colorTone: 'primary',
    entrance: 'wordBlurRise',
    delaySec,
    groupId: SHOT_GROUP_ID,
  });
}

function shotFrameLayer(
  beatId: string,
  suffix: string,
  name: string,
  widgetKind: 'BrowserFrame' | 'DeviceFrameCard',
  x: number,
  y: number,
  widthPct: number,
  widgetTitle: string,
  widgetData: Record<string, unknown>,
  delaySec: number
): StageLayer {
  return stageLayerSchema.parse({
    id: `${beatId}-shot-${suffix}`,
    kind: 'widget',
    name,
    widgetKind,
    widgetTitle,
    widgetData,
    x,
    y,
    z: 26,
    widthPct,
    entrance: 'slideUp',
    delaySec,
    groupId: SHOT_GROUP_ID,
  });
}

function shotCursorLayer(
  beatId: string,
  startX: number,
  startY: number,
  waypoints: Array<{ tSec: number; xPct: number; yPct: number; click?: boolean; label?: string; keys?: string; zoom?: boolean }>,
  durationSec: number,
  autoZoom: boolean
): StageLayer {
  return stageLayerSchema.parse({
    id: `${beatId}-shot-cursor`,
    kind: 'cursor',
    name: 'Demo Cursor',
    x: startX,
    y: startY,
    z: 60,
    widthPct: 8,
    entrance: 'none',
    cursorChoreography: {
      waypoints: fitWaypoints(waypoints, durationSec),
      style: 'arrow',
      autoZoom,
      labelVisible: true,
    },
    groupId: SHOT_GROUP_ID,
  });
}

const hookReveal: RecipeBuilder = (beatId, durationSec) => ({
  layers: [
    shotTextLayer(beatId, 'title', 'Hook Caption', 'Tap the live demo', 50, 16, 74, 3.6, 0),
    shotFrameLayer(beatId, 'frame', 'Hook Browser Frame', 'BrowserFrame', 50, 54, 62, 'Live product tour', {
      primaryText: 'app.m2m.studio',
      secondaryText: 'Live',
      items: ['Hook in 3 seconds', 'Proof on screen'],
    }, 0.1),
    shotCursorLayer(beatId, 18, 82, [
      { tSec: 0.2, xPct: 30, yPct: 70 },
      { tSec: 0.9, xPct: 50, yPct: 54, click: true, label: 'Open the demo' },
      { tSec: 1.7, xPct: 62, yPct: 44 },
      { tSec: 2.3, xPct: 50, yPct: 54, click: true, keys: 'Enter', label: 'Reveal the proof' },
    ], durationSec, false),
  ],
  summary: 'hookReveal: caption + live browser frame + 2-click cursor choreography with Enter keystroke HUD.',
});

const bentoProof: RecipeBuilder = (beatId, durationSec) => ({
  layers: [
    shotTextLayer(beatId, 'title', 'Proof Caption', 'Results worth quoting', 50, 16, 74, 3.6, 0),
    shotFrameLayer(beatId, 'frame', 'Proof Device Frame', 'DeviceFrameCard', 50, 54, 58, 'Customer proof', {
      primaryText: 'Results your CFO can quote',
      secondaryText: 'app.yourdomain.com',
      items: ['+38% activation', '4.9 rating'],
    }, 0.1),
    shotCursorLayer(beatId, 24, 78, [
      { tSec: 0.25, xPct: 36, yPct: 62 },
      { tSec: 1.0, xPct: 46, yPct: 56, click: true, label: 'Proof point one' },
      { tSec: 1.9, xPct: 58, yPct: 50, click: true, label: 'Proof point two' },
    ], durationSec, false),
  ],
  summary: 'bentoProof: caption + device proof frame + 2-click cursor tour of the proof points.',
});

const uiZoomTour: RecipeBuilder = (beatId, durationSec) => ({
  layers: [
    shotTextLayer(beatId, 'title', 'Tour Caption', 'Tour the UI up close', 50, 15, 74, 3.6, 0),
    shotFrameLayer(beatId, 'frame', 'Tour Browser Frame', 'BrowserFrame', 50, 53, 66, 'Guided UI tour', {
      primaryText: 'app.m2m.studio',
      secondaryText: 'Tour',
      items: ['Dashboards', 'Automations', 'Reports'],
    }, 0.1),
    shotCursorLayer(beatId, 22, 76, [
      { tSec: 0.2, xPct: 34, yPct: 62 },
      { tSec: 0.9, xPct: 44, yPct: 54, click: true, label: 'Dashboards' },
      { tSec: 1.6, xPct: 56, yPct: 50, click: true, label: 'Automations' },
      { tSec: 2.3, xPct: 64, yPct: 58, click: true, keys: 'Tab', label: 'Reports' },
    ], durationSec, true),
  ],
  cameraPatch: { cursorFollowZoom: { enabled: true, amount: 0.18, focusRadiusPct: 14 } },
  summary: 'uiZoomTour: caption + browser frame + auto-zoom cursor tour with beat cursorFollowZoom enabled.',
});

const logoResolve: RecipeBuilder = (beatId, durationSec) => ({
  layers: [
    shotTextLayer(beatId, 'wordmark', 'Brand Wordmark', 'Acme', 50, 34, 60, 7.2, 0.15),
    shotFrameLayer(beatId, 'frame', 'Resolve Device Frame', 'DeviceFrameCard', 50, 66, 52, 'Brand resolve', {
      primaryText: 'The mark resolves here',
      secondaryText: 'acme.co',
      items: ['Identity locked'],
    }, 0.2),
    shotCursorLayer(beatId, 20, 80, [
      { tSec: 0.3, xPct: 36, yPct: 52 },
      { tSec: 1.1, xPct: 50, yPct: 36, click: true, label: 'Logo resolves' },
      { tSec: 2.0, xPct: 50, yPct: 64, click: true, keys: 'Enter', label: 'Lock the sign-off' },
    ], durationSec, false),
  ],
  cameraPatch: { move: 'pushIn', moveAmount: 0.4 },
  summary: 'logoResolve: wordmark + device frame + resolving click choreography with a gentle push-in.',
});

const clickthroughTour: RecipeBuilder = (beatId, durationSec) => ({
  layers: [
    shotTextLayer(beatId, 'title', 'Checkout Caption', 'Three taps to checkout', 50, 15, 76, 3.6, 0),
    shotFrameLayer(beatId, 'frame', 'Checkout Browser Frame', 'BrowserFrame', 50, 50, 64, 'Checkout flow', {
      primaryText: 'shop.acme.co',
      secondaryText: 'Cart (2)',
      items: ['Overview', 'Pricing', 'Checkout'],
    }, 0.1),
    shotCursorLayer(beatId, 26, 78, [
      { tSec: 0.3, xPct: 38, yPct: 54 },
      { tSec: 0.9, xPct: 38, yPct: 54, click: true, label: 'Overview' },
      { tSec: 1.6, xPct: 50, yPct: 54, click: true, keys: 'Tab', label: 'Pricing' },
      { tSec: 2.3, xPct: 62, yPct: 54, click: true, keys: 'Enter', label: 'Checkout' },
    ], durationSec, false),
  ],
  summary: 'clickthroughTour: checkout frame + 3-tap Tab/Enter cursor choreography across the flow.',
});

export const SHOT_RECIPES: ShotRecipe[] = [
  { id: 'hookReveal', title: 'Hook Reveal', description: 'Browser frame + 2-click cursor reveal with keystroke HUD. Best for hook beats.', build: hookReveal },
  { id: 'bentoProof', title: 'Bento Proof', description: 'Device proof frame + cursor tour of two proof points. Best for consequence beats.', build: bentoProof },
  { id: 'uiZoomTour', title: '2.5D UI Zoom Tour', description: 'Browser frame + auto-zoom cursor tour with beat follow-zoom. Best for mechanism beats.', build: uiZoomTour },
  { id: 'logoResolve', title: 'Logo Resolve', description: 'Wordmark + device frame + resolving clicks with a gentle push-in. Best for CTA beats.', build: logoResolve },
  { id: 'clickthroughTour', title: 'Clickthrough Tour', description: 'Checkout frame + 3-tap Tab/Enter flow tour. Best for rule beats.', build: clickthroughTour },
];

export function getShotRecipe(id: string): ShotRecipe {
  const recipe = SHOT_RECIPES.find((r) => r.id === id);
  if (!recipe) throw new Error(`Unknown Shot Recipe "${id}". Choose ${SHOT_RECIPES.map((r) => r.id).join('|')}.`);
  return recipe;
}
