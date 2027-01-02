import React, { useMemo, useState } from 'react';
import {
  beatNodeSchema,
  cameraMovePresetSchema,
  cameraStopListIssue,
  edgeStyleModeSchema,
  envPresetSchema,
  motionDocSchema,
  shadingModeSchema,
  stageLayerSchema,
  type BeatNode,
  type CameraStop,
  type CameraTargetRef,
  type MotionDoc,
  type StageLayer,
} from '../types/motionDoc';
import { readGlbMetadata } from '../ai/glbMetadata';
import { parsePackAssetRef } from '../types/packSchema';
import { requestEditAsset } from '../packs/editAssetEvents';
import { useInstalledPackRegistry } from '../packs/packStore';
import { Lighting2dDrawer } from './Lighting2dDrawer';

/**
 * v0.12.12 Part 3 (Tier 1 + Tier 2) — Advanced Engine accordions.
 *
 * Every tab (Style / Camera / Props / Beats & Layers) gains:
 *  - a live override-pill row showing which document/beat engine systems are
 *    active (renderMode, dimensionProfile, backgroundOverride, camera moves,
 *    camera2dPath, cursorFollowZoom, floorMode/postFx, globals, definitions);
 *  - schema-driven field editors (paths declared in `ADVANCED_FIELDS` and
 *    validated against the real Zod schemas by the parity test — never
 *    hard-coded to one document shape);
 *  - the camera2dPath editor (2..8 authored stops);
 *  - the scoped Raw JSON Inspector (Document / Beat / Layer) validated through
 *    the same canonical Zod schemas, applied through `mutateDoc` so Undo,
 *    Redo and Revert keep working exactly like every other edit.
 *
 * Mobile-safe: every row wraps at <=520px (see `.m2m-adv-*` rules in
 * shell.css) — no fixed widths above the viewport.
 */

export type AdvancedTab = 'properties' | 'look' | 'camera' | 'format';

export interface AdvancedFieldSpec {
  scope: 'doc' | 'beat' | 'layer';
  /** Property path inside the scoped object. */
  path: string[];
  label: string;
  type: 'select' | 'number' | 'checkbox' | 'text';
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
  /** Optional gating: only show when this predicate over the scope passes. */
  showIf?: (scopeValue: Record<string, unknown>) => boolean;
}

/** Complete layer-easing enum (validated against layerEasingSchema in tests). */
const EASING_OPTIONS = [
  'auto', 'expoOut', 'expoInOut', 'quintOut', 'quintInOut', 'linear',
  'easeIn', 'easeOut', 'easeInOut', 'springGentle', 'springBouncy', 'overshootSnap', 'elasticBounce', 'step', 'stepEnd',
];

/**
 * Declarative, schema-driven field lists per tab. Paths are walked by
 * `getPath`/`setPath`; the parity test patches a fixture document at each
 * path and re-parses it through the canonical schema, so a stale path or
 * out-of-enum option fails CI instead of silently editing nothing.
 */
export const ADVANCED_FIELDS: Record<'look' | 'camera' | 'props', AdvancedFieldSpec[]> = {
  look: [
    { scope: 'doc', path: ['renderMode'], label: 'Render mode', type: 'select', options: ['2dMinimal', '2.5dSpatial', '3dTactileClay', 'hybridCinema'] },
    { scope: 'doc', path: ['dimensionProfile'], label: 'Dimension profile', type: 'select', options: ['2d', '2d+3d', '3d'] },
    { scope: 'doc', path: ['background', 'family'], label: 'Background family', type: 'select', options: ['solid', 'grid', 'materialStock', 'shader', 'threeWorld', 'morphIllustration', 'photo'] },
    { scope: 'doc', path: ['background', 'floorMode'], label: 'Floor mode', type: 'select', options: ['auto', 'none', 'shadowCatcher', 'reflectiveStudio'] },
    { scope: 'doc', path: ['background', 'envPreset'], label: 'Environment preset', type: 'select', options: [...envPresetSchema.options] },
    { scope: 'doc', path: ['background', 'lightingRig'], label: 'Lighting rig', type: 'select', options: ['softboxCyclorama', 'macroKeyLight', 'neonEdge', 'flatCatalog'] },
    { scope: 'doc', path: ['background', 'postFx', 'ssao'], label: 'Post FX · SSAO', type: 'number', min: 0, max: 1, step: 0.05 },
    { scope: 'doc', path: ['background', 'postFx', 'bloom'], label: 'Post FX · Bloom', type: 'number', min: 0, max: 1, step: 0.05 },
    { scope: 'doc', path: ['foregroundSplitZ'], label: 'Foreground split Z', type: 'number', min: -240, max: 240, step: 1 },
    { scope: 'doc', path: ['motionBlur', 'enabled'], label: 'Motion blur', type: 'checkbox' },
    { scope: 'doc', path: ['motionBlur', 'shutterAngleDeg'], label: 'Shutter angle', type: 'number', min: 0, max: 360, step: 5, showIf: (d) => Boolean((d.motionBlur as { enabled?: boolean } | undefined)?.enabled) },
    { scope: 'doc', path: ['motionSignature', 'easing'], label: 'Signature easing', type: 'select', options: EASING_OPTIONS },
    { scope: 'doc', path: ['motionSignature', 'staggerSec'], label: 'Signature stagger (s)', type: 'number', min: 0, max: 1.5, step: 0.01 },
    // v0.17 (PR5): beat-rung shading + persistent-stage inheritance.
    { scope: 'beat', path: ['shadingMode'], label: 'Beat shading mode (cascade rung)', type: 'select', options: [...shadingModeSchema.options] },
    { scope: 'beat', path: ['inheritStage'], label: 'Inherit stage composition', type: 'select', options: ['none', 'previous'] },
  ],
  camera: [
    { scope: 'beat', path: ['camera', 'move'], label: 'Camera move', type: 'select', options: ['static', 'pushIn', 'pullOut', 'panLeft', 'panRight', 'tiltUp', 'tiltDown', 'orbitLeft', 'orbitRight', 'handheld', 'dollyZoom'] },
    { scope: 'beat', path: ['camera', 'movePreset'], label: 'Ink camera move preset (splineStops win)', type: 'select', options: [...cameraMovePresetSchema.options] },
    { scope: 'beat', path: ['camera', 'moveAmount'], label: 'Move amount', type: 'number', min: 0, max: 1, step: 0.05 },
    { scope: 'beat', path: ['camera', 'focalLengthMm'], label: 'Focal length (mm)', type: 'number', min: 16, max: 200, step: 1 },
    { scope: 'beat', path: ['camera', 'zoom'], label: 'Lens zoom', type: 'number', min: 0.5, max: 3, step: 0.01 },
    { scope: 'beat', path: ['camera', 'pitchX'], label: 'Pitch X (deg)', type: 'number', min: -45, max: 45, step: 0.5 },
    { scope: 'beat', path: ['camera', 'yawY'], label: 'Yaw Y (deg)', type: 'number', min: -60, max: 60, step: 0.5 },
    { scope: 'beat', path: ['camera', 'rollZ'], label: 'Roll Z (deg)', type: 'number', min: -30, max: 30, step: 0.5 },
    { scope: 'beat', path: ['camera', 'nearPlane'], label: 'Near clip (macro shots auto-tighten)', type: 'number', min: 0.002, max: 1, step: 0.002 },
    { scope: 'beat', path: ['camera', 'farPlane'], label: 'Far clip (5..500)', type: 'number', min: 5, max: 500, step: 5 },
    { scope: 'beat', path: ['camera', 'spaceLayerId'], label: 'Path / space layer', type: 'select', options: ['__pick_layer__'], showIf: (b) => (b.camera as { cameraSpace?: string } | undefined)?.cameraSpace === 'localToLayer' },
    { scope: 'beat', path: ['camera', 'cursorFollowZoom', 'enabled'], label: 'Cursor-follow zoom', type: 'checkbox' },
    { scope: 'beat', path: ['camera', 'cursorFollowZoom', 'amount'], label: 'Cursor zoom amount', type: 'number', min: 0, max: 0.6, step: 0.01, showIf: (b) => Boolean((b.camera as { cursorFollowZoom?: { enabled?: boolean } } | undefined)?.cursorFollowZoom?.enabled) },
    // v0.16.0 Living 2.5D: Z-coupled depth parallax + thin-lens 2.5D DOF.
    { scope: 'beat', path: ['camera', 'camera2dParallax', 'enabled'], label: '2.5D depth parallax', type: 'checkbox' },
    { scope: 'beat', path: ['camera', 'camera2dParallax', 'focusZ'], label: 'Parallax focus Z', type: 'number', min: -240, max: 240, step: 1, showIf: (b) => Boolean((b.camera as { camera2dParallax?: { enabled?: boolean } } | undefined)?.camera2dParallax?.enabled) },
    { scope: 'beat', path: ['camera', 'camera2dParallax', 'depthStrength'], label: 'Parallax depth strength', type: 'number', min: 0, max: 4, step: 0.05, showIf: (b) => Boolean((b.camera as { camera2dParallax?: { enabled?: boolean } } | undefined)?.camera2dParallax?.enabled) },
    { scope: 'beat', path: ['camera', 'camera2dParallax', 'focalLengthMm'], label: 'Parallax focal length (mm)', type: 'number', min: 18, max: 200, step: 1, showIf: (b) => Boolean((b.camera as { camera2dParallax?: { enabled?: boolean } } | undefined)?.camera2dParallax?.enabled) },
    { scope: 'beat', path: ['camera', 'camera2dParallax', 'preserveRestFraming'], label: 'Preserve framing at rest', type: 'checkbox', showIf: (b) => Boolean((b.camera as { camera2dParallax?: { enabled?: boolean } } | undefined)?.camera2dParallax?.enabled) },
    { scope: 'beat', path: ['camera', 'camera2dParallax', 'tiltParallaxGain'], label: 'Tilt parallax gain', type: 'number', min: 0, max: 2, step: 0.05, showIf: (b) => Boolean((b.camera as { camera2dParallax?: { enabled?: boolean } } | undefined)?.camera2dParallax?.enabled) },
    { scope: 'beat', path: ['camera', 'dof2d', 'enabled'], label: '2.5D depth of field', type: 'checkbox' },
    { scope: 'beat', path: ['camera', 'dof2d', 'focusZ'], label: 'DOF focus Z', type: 'number', min: -240, max: 240, step: 1, showIf: (b) => Boolean((b.camera as { dof2d?: { enabled?: boolean } } | undefined)?.dof2d?.enabled) },
    { scope: 'beat', path: ['camera', 'dof2d', 'aperture'], label: 'DOF aperture (f-stop)', type: 'number', min: 1.2, max: 22, step: 0.1, showIf: (b) => Boolean((b.camera as { dof2d?: { enabled?: boolean } } | undefined)?.dof2d?.enabled) },
    { scope: 'beat', path: ['camera', 'dof2d', 'maxBlurPx'], label: 'DOF max blur (px)', type: 'number', min: 0, max: 48, step: 1, showIf: (b) => Boolean((b.camera as { dof2d?: { enabled?: boolean } } | undefined)?.dof2d?.enabled) },
    { scope: 'beat', path: ['camera', 'dof2d', 'nearBlurScale'], label: 'DOF near blur scale', type: 'number', min: 0, max: 2, step: 0.05, showIf: (b) => Boolean((b.camera as { dof2d?: { enabled?: boolean } } | undefined)?.dof2d?.enabled) },
    { scope: 'beat', path: ['camera', 'dof2d', 'farBlurScale'], label: 'DOF far blur scale', type: 'number', min: 0, max: 2, step: 0.05, showIf: (b) => Boolean((b.camera as { dof2d?: { enabled?: boolean } } | undefined)?.dof2d?.enabled) },
    { scope: 'beat', path: ['backgroundOverride', 'enabled'], label: 'Beat background override', type: 'checkbox' },
    { scope: 'beat', path: ['backgroundOverride', 'family'], label: 'Override family', type: 'select', options: ['solid', 'grid', 'materialStock', 'shader', 'threeWorld', 'morphIllustration', 'photo'], showIf: (b) => Boolean((b.backgroundOverride as { enabled?: boolean } | undefined)?.enabled) },
  ],
  props: [
    { scope: 'layer', path: ['blendMode'], label: 'Blend mode', type: 'select', options: ['normal', 'multiply', 'screen', 'overlay', 'add'] },
    { scope: 'layer', path: ['loopMotion'], label: 'Loop motion', type: 'select', options: ['none', 'floatIdle', 'pulseBreath', 'pendulumSway', 'marqueeLeft', 'marqueeRight'] },
    { scope: 'layer', path: ['blurPx'], label: 'Blur (px)', type: 'number', min: 0, max: 60, step: 0.5 },
    { scope: 'layer', path: ['opacity'], label: 'Opacity', type: 'number', min: 0, max: 1, step: 0.05 },
    { scope: 'layer', path: ['heightScale'], label: 'Height scale', type: 'number', min: 0.1, max: 3, step: 0.05 },
    // v0.16.0 Living 2.5D: custom pivot anchor + per-layer camera overrides.
    { scope: 'layer', path: ['anchorX'], label: 'Anchor X (-1..2, 0.5=centre)', type: 'number', min: -1, max: 2, step: 0.05 },
    { scope: 'layer', path: ['anchorY'], label: 'Anchor Y (-1..2, 0.5=centre)', type: 'number', min: -1, max: 2, step: 0.05 },
    { scope: 'layer', path: ['parallaxWeight'], label: 'Parallax weight (0=pinned HUD)', type: 'number', min: 0, max: 3, step: 0.05 },
    { scope: 'layer', path: ['dofExempt'], label: 'Keep sharp under DOF', type: 'checkbox' },
    // Ink-Story-Shorts (v0.14.17/18): cut-out billboard rig + face track fields.
    // Shown only when authored on the layer/document — zero clutter otherwise.
    { scope: 'layer', path: ['cutoutRig', 'height'], label: 'Cutout height', type: 'number', min: 0.2, max: 10, step: 0.05, showIf: (l) => Boolean(l.cutoutRig) },
    { scope: 'layer', path: ['cutoutRig', 'overheadSwapDeg'], label: 'Cutout overhead swap (deg)', type: 'number', min: 30, max: 85, step: 1, showIf: (l) => Boolean(l.cutoutRig) },
    { scope: 'layer', path: ['cutoutRig', 'tiltStartDeg'], label: 'Cutout tilt start (deg)', type: 'number', min: 10, max: 70, step: 1, showIf: (l) => Boolean(l.cutoutRig) },
    { scope: 'layer', path: ['cutoutRig', 'svgRasterSizePx'], label: 'Cutout SVG raster px', type: 'number', min: 128, max: 1024, step: 16, showIf: (l) => Boolean(l.cutoutRig) },
    { scope: 'layer', path: ['cutoutRig', 'proceduralFallback'], label: 'Cutout procedural fallback', type: 'checkbox', showIf: (l) => Boolean(l.cutoutRig) },
    { scope: 'layer', path: ['cutoutRig', 'shadowColorHex'], label: 'Cutout shadow colour', type: 'text', showIf: (l) => Boolean(l.cutoutRig) },
    { scope: 'layer', path: ['cutoutRig', 'manifestUrl'], label: 'Cutout manifest URL', type: 'text', showIf: (l) => Boolean(l.cutoutRig) },
    { scope: 'layer', path: ['faceRig', 'visemeMode'], label: 'Face viseme mode', type: 'select', options: ['amplitude', 'wordTimed'], showIf: (l) => Boolean(l.faceRig) },
    { scope: 'layer', path: ['faceRig', 'blinkIntervalSec'], label: 'Blink interval (s)', type: 'number', min: 1, max: 10, step: 0.1, showIf: (l) => Boolean(l.faceRig) },
    { scope: 'layer', path: ['faceRig', 'blinkSeed'], label: 'Blink seed', type: 'number', min: 0, max: 999998, step: 1, showIf: (l) => Boolean(l.faceRig) },
    { scope: 'doc', path: ['inkShortProfile', 'palette'], label: 'Ink-short palette', type: 'select', options: ['GOLDEN_SUN', 'BLUE_MOON', 'DARK_RIFT', 'CUSTOM'], showIf: (d) => Boolean(d.inkShortProfile) },
    { scope: 'doc', path: ['inkShortProfile', 'preserveFlatColor'], label: 'Ink flat colour (no tone-map wash)', type: 'checkbox', showIf: (d) => Boolean(d.inkShortProfile) },
    { scope: 'doc', path: ['inkShortProfile', 'targetLufs'], label: 'Ink target loudness (LUFS)', type: 'number', min: -24, max: -10, step: 0.5, showIf: (d) => Boolean(d.inkShortProfile) },
    // v0.14.21 Layer 2: Fresnel rim + seeded atmosphere toggles (§6.5).
    { scope: 'doc', path: ['inkShortProfile', 'rimStrength'], label: 'Ink rim strength (Fresnel)', type: 'number', min: 0, max: 2, step: 0.05, showIf: (d) => Boolean(d.inkShortProfile) },
    { scope: 'doc', path: ['inkShortProfile', 'rimPower'], label: 'Ink rim power', type: 'number', min: 0.5, max: 8, step: 0.1, showIf: (d) => Boolean(d.inkShortProfile) },
    { scope: 'doc', path: ['inkShortProfile', 'edgeLow'], label: 'Ink Fresnel edge low', type: 'number', min: 0, max: 1, step: 0.01, showIf: (d) => Boolean(d.inkShortProfile) },
    { scope: 'doc', path: ['inkShortProfile', 'edgeHigh'], label: 'Ink Fresnel edge high', type: 'number', min: 0, max: 1, step: 0.01, showIf: (d) => Boolean(d.inkShortProfile) },
    { scope: 'doc', path: ['inkShortProfile', 'darkScale'], label: 'Ink dark-side scale', type: 'number', min: 0.1, max: 1, step: 0.01, showIf: (d) => Boolean(d.inkShortProfile) },
    { scope: 'doc', path: ['inkShortProfile', 'toonSteps'], label: 'Ink toon steps', type: 'number', min: 2, max: 4, step: 1, showIf: (d) => Boolean(d.inkShortProfile) },
    { scope: 'doc', path: ['inkShortProfile', 'atmosphere', 'rain', 'enabled'], label: 'Ink atmosphere · rain', type: 'checkbox', showIf: (d) => Boolean((d.inkShortProfile as { atmosphere?: unknown } | undefined)?.atmosphere) },
    { scope: 'doc', path: ['inkShortProfile', 'atmosphere', 'motes', 'enabled'], label: 'Ink atmosphere · motes', type: 'checkbox', showIf: (d) => Boolean((d.inkShortProfile as { atmosphere?: unknown } | undefined)?.atmosphere) },
    { scope: 'doc', path: ['inkShortProfile', 'atmosphere', 'lightShafts', 'enabled'], label: 'Ink atmosphere · light shafts', type: 'checkbox', showIf: (d) => Boolean((d.inkShortProfile as { atmosphere?: unknown } | undefined)?.atmosphere) },
    { scope: 'doc', path: ['inkShortProfile', 'atmosphere', 'portalDisc', 'enabled'], label: 'Ink atmosphere · portal disc', type: 'checkbox', showIf: (d) => Boolean((d.inkShortProfile as { atmosphere?: unknown } | undefined)?.atmosphere) },
    { scope: 'doc', path: ['inkShortProfile', 'atmosphere', 'puddles', 'enabled'], label: 'Ink atmosphere · puddles', type: 'checkbox', showIf: (d) => Boolean((d.inkShortProfile as { atmosphere?: unknown } | undefined)?.atmosphere) },
    // v0.14.21 Layer 2: parametric 3D character + face style (§6.5).
    { scope: 'layer', path: ['char3dRig', 'seed'], label: 'Char3D seed', type: 'number', min: 0, max: 9998, step: 1, showIf: (l) => Boolean(l.char3dRig) },
    { scope: 'layer', path: ['char3dRig', 'proportions', 'height'], label: 'Char3D height (m)', type: 'number', min: 0.6, max: 3.5, step: 0.01, showIf: (l) => Boolean(l.char3dRig) },
    { scope: 'layer', path: ['char3dRig', 'hair', 'style'], label: 'Char3D hair style', type: 'select', options: ['spikyAnime', 'brimmedCap', 'bob', 'shortCrop', 'bald'], showIf: (l) => Boolean(l.char3dRig) },
    { scope: 'layer', path: ['char3dRig', 'outfit', 'style'], label: 'Char3D outfit style', type: 'select', options: ['trenchCoat', 'apronShirt', 'jacket', 'tunic'], showIf: (l) => Boolean(l.char3dRig) },
    { scope: 'layer', path: ['faceRig', 'style'], label: 'Face 3D style', type: 'select', options: ['animeSharp', 'ligneClaire'], showIf: (l) => Boolean(l.faceRig) },
    { scope: 'layer', path: ['faceRig', 'defaultExpression'], label: 'Face default expression', type: 'select', options: ['neutral', 'smirk', 'focused', 'glow'], showIf: (l) => Boolean(l.faceRig) },
    // v0.14.21 Layer 2: CustomGlb hero binding controls (§6.5).
    { scope: 'layer', path: ['gltfHeroRig', 'overrideMaterialWithToon'], label: 'GLB hero · toon material override', type: 'checkbox', showIf: (l) => Boolean(l.gltfHeroRig) },
    { scope: 'layer', path: ['gltfHeroRig', 'attachFace3d'], label: 'GLB hero · attach Face3D', type: 'checkbox', showIf: (l) => Boolean(l.gltfHeroRig) },
    { scope: 'layer', path: ['gltfHeroRig', 'facingOffsetRad'], label: 'GLB hero · facing offset (rad)', type: 'number', min: -3.14, max: 3.14, step: 0.05, showIf: (l) => Boolean(l.gltfHeroRig) },
    // v0.17 (PR5): layer-rung shading cascade + cel + edge + cutaway sweep.
    // (Anchors/pins/planes/sequences are summarized in the v0.17 accordion
    // below — their nested objects carry required fields a lone scalar row
    // cannot author safely.)
    { scope: 'layer', path: ['visible'], label: 'Visible', type: 'checkbox' },
    { scope: 'layer', path: ['shadingMode'], label: 'Shading mode (layer rung)', type: 'select', options: [...shadingModeSchema.options] },
    { scope: 'layer', path: ['edgeStyle', 'mode'], label: 'Edge style mode', type: 'select', options: [...edgeStyleModeSchema.options] },
    { scope: 'layer', path: ['celConfig', 'bands'], label: 'Cel quantize bands', type: 'number', min: 2, max: 5, step: 1, showIf: (l) => l.shadingMode === 'celQuantized' },
    { scope: 'layer', path: ['celConfig', 'rimStrength'], label: 'Cel rim strength', type: 'number', min: 0, max: 1, step: 0.05, showIf: (l) => l.shadingMode === 'celQuantized' },
    { scope: 'layer', path: ['cutaway3d', 'enabled'], label: 'Cutaway enabled', type: 'checkbox' },
    { scope: 'layer', path: ['cutaway3d', 'mode'], label: 'Cutaway mode', type: 'select', options: ['plane', 'boxCarve'] },
    { scope: 'layer', path: ['cutaway3d', 'startPct'], label: 'Cutaway sweep start', type: 'number', min: 0, max: 1, step: 0.01, showIf: (l) => Boolean(l.cutaway3d) },
    { scope: 'layer', path: ['cutaway3d', 'endPct'], label: 'Cutaway sweep end', type: 'number', min: 0, max: 1, step: 0.01, showIf: (l) => Boolean(l.cutaway3d) },
    { scope: 'layer', path: ['cutaway3d', 'offsetStartM'], label: 'Cutaway offset start (m)', type: 'number', min: -100, max: 100, step: 0.05, showIf: (l) => Boolean(l.cutaway3d) },
    { scope: 'layer', path: ['cutaway3d', 'offsetEndM'], label: 'Cutaway offset end (m)', type: 'number', min: -100, max: 100, step: 0.05, showIf: (l) => Boolean(l.cutaway3d) },
  ],
};

/* ------------------------------------------------------------------ */
/* Path helpers (pure — unit-tested directly)                          */
/* ------------------------------------------------------------------ */

export function getPath(target: unknown, path: readonly string[]): unknown {
  let cursor: unknown = target;
  for (const key of path) {
    if (cursor === null || cursor === undefined || typeof cursor !== 'object') return undefined;
    cursor = (cursor as Record<string, unknown>)[key];
  }
  return cursor;
}

/** Immutably sets a nested path; intermediate objects are created on demand. */
export function setPath<T>(target: T, path: readonly string[], value: unknown): T {
  if (path.length === 0) return value as T;
  const [head, ...rest] = path;
  const base = (target && typeof target === 'object' && !Array.isArray(target) ? target : {}) as Record<string, unknown>;
  const current = base[head];
  return {
    ...base,
    [head]: rest.length === 0 ? value : setPath(current && typeof current === 'object' ? current : {}, rest, value),
  } as T;
}

/* ------------------------------------------------------------------ */
/* Override pills                                                      */
/* ------------------------------------------------------------------ */

export function collectOverridePills(doc: MotionDoc, beat?: BeatNode | null): string[] {
  const pills: string[] = [doc.renderMode];
  if (doc.dimensionProfile) pills.push(`profile ${doc.dimensionProfile}`);
  if (doc.background.floorMode && doc.background.floorMode !== 'auto') pills.push(`floor ${doc.background.floorMode}`);
  if (doc.background.postFx && (doc.background.postFx.ssao > 0 || doc.background.postFx.bloom > 0)) pills.push('postFx on');
  if (doc.background.splatBackground) pills.push('splat cloud');
  if (doc.foregroundSplitZ !== undefined) pills.push(`splitZ ${doc.foregroundSplitZ}`);
  if (beat?.backgroundOverride?.enabled) pills.push(`bgOverride ${beat.backgroundOverride.family}`);
  if (beat) {
    if (beat.camera.move !== 'static') pills.push(beat.camera.move);
    if ((beat.camera.camera2dPath?.length ?? 0) >= 2) pills.push(`2dPath ${beat.camera.camera2dPath!.length}`);
    if (beat.camera.cursorFollowZoom?.enabled) pills.push('cursorZoom');
  }
  const globals = doc.globalLayers?.length ?? 0;
  if (globals > 0) pills.push(`globals ${globals}`);
  const defs = (doc.componentDefinitions?.length ?? 0) + (doc.thingDefinitions?.length ?? 0) + (doc.rigDefinitions?.length ?? 0);
  if (defs > 0) pills.push(`defs ${defs}`);
  return pills;
}

export const OverridePills: React.FC<{ doc: MotionDoc; beat?: BeatNode | null }> = ({ doc, beat }) => {
  const pills = useMemo(() => collectOverridePills(doc, beat), [doc, beat]);
  return (
    <div className="m2m-adv-pills" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '8px' }}>
      {pills.map((pill) => (
        <span key={pill} className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>
          {pill}
        </span>
      ))}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Accordion wrapper                                                   */
/* ------------------------------------------------------------------ */

export const AdvancedAccordion: React.FC<{ title: string; defaultOpen?: boolean; children: React.ReactNode }> = ({
  title,
  defaultOpen = false,
  children,
}) => (
  <details className="m2m-adv-accordion" open={defaultOpen} style={{ border: '1px solid var(--m2m-border-subtle)', borderRadius: '8px', padding: '0 8px 8px', marginBottom: '8px', maxWidth: '100%' }}>
    <summary style={{ cursor: 'pointer', fontSize: '11px', fontWeight: 700, letterSpacing: '0.06em', padding: '8px 0', color: 'var(--m2m-text-secondary, inherit)' }}>
      {title}
    </summary>
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>{children}</div>
  </details>
);

/* ------------------------------------------------------------------ */
/* Generic schema-driven field row                                     */
/* ------------------------------------------------------------------ */

export const AdvancedFieldRow: React.FC<{
  spec: AdvancedFieldSpec;
  value: unknown;
  onChange: (value: unknown) => void;
}> = ({ spec, value, onChange }) => {
  const id = `adv-${spec.scope}-${spec.path.join('-')}`;
  return (
    <div className="m2m-adv-row" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', maxWidth: '100%' }}>
      <label htmlFor={id} style={{ flex: '1 1 140px', minWidth: '120px', fontSize: '11px', color: 'var(--m2m-text-secondary, inherit)' }}>
        {spec.label}
      </label>
      {spec.type === 'checkbox' ? (
        <input id={id} type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
      ) : spec.type === 'select' ? (
        <select id={id} className="m2m-select" style={{ flex: '1 1 150px', minWidth: '110px', maxWidth: '240px' }} value={String(value ?? '')} onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}>
          <option value="">(none)</option>
          {(spec.options ?? []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : spec.type === 'number' ? (
        <input
          id={id}
          type="number"
          className="m2m-input"
          style={{ flex: '1 1 110px', minWidth: '90px', maxWidth: '160px' }}
          value={typeof value === 'number' && Number.isFinite(value) ? value : ''}
          min={spec.min}
          max={spec.max}
          step={spec.step ?? 'any'}
          onChange={(e) => {
            const next = e.target.value === '' ? undefined : Number(e.target.value);
            if (next === undefined || Number.isFinite(next)) onChange(next);
          }}
        />
      ) : (
        <input id={id} type="text" className="m2m-input" style={{ flex: '1 1 160px', minWidth: '110px', maxWidth: '280px' }} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* camera2dPath editor (2..8 stops)                                    */
/* ------------------------------------------------------------------ */

interface Camera2dStop {
  atPct: number;
  zoom: number;
  panXPct: number;
  panYPct: number;
  rotYDeg: number;
  easing: string;
}

export const defaultCamera2dStop = (atPct: number): Camera2dStop => ({
  atPct,
  zoom: 1,
  panXPct: 0,
  panYPct: 0,
  rotYDeg: 0,
  easing: 'easeInOut',
});

export const CameraPathEditor: React.FC<{
  stops: Camera2dStop[] | undefined;
  onChange: (stops: Camera2dStop[] | undefined) => void;
}> = ({ stops, onChange }) => {
  const list = stops ?? [];
  const update = (index: number, patch: Partial<Camera2dStop>) => {
    const next = list.map((stop, i) => (i === index ? { ...stop, ...patch } : stop));
    onChange(next);
  };
  return (
    <div className="m2m-adv-camerapath" style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxWidth: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <span className="m2m-label" style={{ marginBottom: 0 }}>
          CAMERA 2D PATH ({list.length}/8 stops)
        </span>
        <span style={{ display: 'flex', gap: '4px' }}>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            disabled={list.length >= 8}
            onClick={() => {
              const atPct = list.length === 0 ? 0 : Math.min(1, Math.round((list.length / (list.length + 1)) * 100) / 100);
              onChange([...list, defaultCamera2dStop(atPct)]);
            }}
          >
            + Stop
          </button>
          <button type="button" className="m2m-btn m2m-btn-ghost" disabled={list.length === 0} onClick={() => onChange(undefined)}>
            Clear
          </button>
        </span>
      </div>
      {list.map((stop, index) => (
        <div key={`${index}-${stop.atPct}`} className="m2m-adv-stop" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', border: '1px dashed var(--m2m-border-subtle)', borderRadius: '6px', padding: '6px', maxWidth: '100%' }}>
          <span className="m2m-mono" style={{ fontSize: '10px', minWidth: '44px' }}>
            #{index + 1}
          </span>
          <label style={{ fontSize: '10px' }}>
            at
            <input type="number" min={0} max={1} step={0.05} value={stop.atPct} onChange={(e) => update(index, { atPct: Math.max(0, Math.min(1, Number(e.target.value))) })} style={{ width: '64px', marginLeft: '4px' }} />
          </label>
          <label style={{ fontSize: '10px' }}>
            zoom
            <input type="number" min={0.6} max={3.2} step={0.05} value={stop.zoom} onChange={(e) => update(index, { zoom: Number(e.target.value) })} style={{ width: '64px', marginLeft: '4px' }} />
          </label>
          <label style={{ fontSize: '10px' }}>
            panX
            <input type="number" min={-60} max={60} step={1} value={stop.panXPct} onChange={(e) => update(index, { panXPct: Number(e.target.value) })} style={{ width: '64px', marginLeft: '4px' }} />
          </label>
          <label style={{ fontSize: '10px' }}>
            panY
            <input type="number" min={-60} max={60} step={1} value={stop.panYPct} onChange={(e) => update(index, { panYPct: Number(e.target.value) })} style={{ width: '64px', marginLeft: '4px' }} />
          </label>
          <label style={{ fontSize: '10px' }}>
            rotY
            <input type="number" min={-24} max={24} step={0.5} value={stop.rotYDeg} onChange={(e) => update(index, { rotYDeg: Number(e.target.value) })} style={{ width: '64px', marginLeft: '4px' }} />
          </label>
          <select className="m2m-select" value={stop.easing} onChange={(e) => update(index, { easing: e.target.value as CameraStop['easing'] })} style={{ maxWidth: '150px' }}>
            {EASING_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            onClick={() => onChange(list.filter((_, i) => i !== index))}
            aria-label={`Remove camera stop ${index + 1}`}
          >
            ✕
          </button>
        </div>
      ))}
      {list.length === 0 && (
        <span style={{ fontSize: '10px', opacity: 0.7 }}>No authored path — move/static presets drive the camera.</span>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Scoped Raw JSON Inspector (Tier 2)                                  */
/* ------------------------------------------------------------------ */

export type RawJsonScope = 'document' | 'beat' | 'layer';

export interface RawJsonValidation {
  ok: boolean;
  value?: MotionDoc | BeatNode | StageLayer;
  error?: string;
}

/**
 * Validates scoped JSON text through the SAME canonical Zod schemas the app
 * uses (motionDocSchema / beatNodeSchema / stageLayerSchema) — never a
 * hand-rolled validator.
 */
export function validateScopedJson(scope: RawJsonScope, text: string): RawJsonValidation {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Scoped JSON must be an object.' };
  }
  if (scope === 'document') {
    const result = motionDocSchema.safeParse(parsed);
    return result.success ? { ok: true, value: result.data } : { ok: false, error: zodIssueSummary(result.error.issues) };
  }
  if (scope === 'beat') {
    const result = beatNodeSchema.safeParse(parsed);
    return result.success ? { ok: true, value: result.data } : { ok: false, error: zodIssueSummary(result.error.issues) };
  }
  const result = stageLayerSchema.safeParse(parsed);
  return result.success ? { ok: true, value: result.data } : { ok: false, error: zodIssueSummary(result.error.issues) };
}

function zodIssueSummary(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): string {
  return issues
    .slice(0, 4)
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ');
}

export const RawJsonInspector: React.FC<{
  scope: RawJsonScope;
  scopedValue: unknown;
  onApply: (value: unknown) => void;
}> = ({ scope, scopedValue, onApply }) => {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; message: string } | null>(null);

  const syncFromDoc = () => {
    setText(JSON.stringify(scopedValue ?? null, null, 2));
    setStatus(null);
  };
  const apply = () => {
    const validation = validateScopedJson(scope, text);
    if (!validation.ok) {
      setStatus({ tone: 'error', message: validation.error ?? 'Validation failed.' });
      return;
    }
    onApply(validation.value);
    setStatus({ tone: 'ok', message: `Applied valid ${scope} JSON (undoable).` });
  };
  return (
    <div className="m2m-adv-rawjson" style={{ maxWidth: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <button type="button" className="m2m-btn m2m-btn-ghost" onClick={() => { setOpen((v) => !v); if (!open) syncFromDoc(); }}>
          {open ? 'Close Raw JSON Inspector' : `Inspect / Edit ${scope} JSON`}
        </button>
        {open && (
          <button type="button" className="m2m-btn m2m-btn-ghost" onClick={syncFromDoc}>
            Revert
          </button>
        )}
      </div>
      {open && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px' }}>
          <textarea
            aria-label={`Raw ${scope} JSON`}
            className="m2m-mono"
            spellCheck={false}
            value={text}
            onChange={(e) => { setText(e.target.value); setStatus(null); }}
            style={{ width: '100%', maxWidth: '100%', minHeight: '180px', resize: 'vertical', fontSize: '11px', borderRadius: '6px', border: '1px solid var(--m2m-border-subtle)', background: 'var(--m2m-surface, transparent)', color: 'inherit', padding: '8px', boxSizing: 'border-box' }}
          />
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              onClick={() => {
                const validation = validateScopedJson(scope, text);
                setStatus(validation.ok ? { tone: 'ok', message: `Valid ${scope} JSON.` } : { tone: 'error', message: validation.error ?? 'Invalid.' });
              }}
            >
              Validate
            </button>
            <button type="button" className="m2m-btn" onClick={apply}>
              Apply (Undoable)
            </button>
          </div>
          {status && (
            <span role="status" style={{ fontSize: '10px', color: status.tone === 'ok' ? 'var(--m2m-success-text)' : 'var(--m2m-danger-text)' }}>
              {status.message}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Macro camera (v0.13.7): camera space, live targets, spline stops    */
/* ------------------------------------------------------------------ */

const clampNum = (value: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, value));

/** Parsed GLB node-name cache keyed by data URL (avoids re-parsing on re-render). */
const glbNodeCache = new Map<string, string[]>();
const glbNodesFor = (layer: StageLayer): string[] => {
  const url = layer.glbDataUrl;
  if (!url) return [];
  const hit = glbNodeCache.get(url);
  if (hit) return hit;
  const names = readGlbMetadata(url)?.nodeNames ?? [];
  if (glbNodeCache.size > 40) glbNodeCache.clear();
  glbNodeCache.set(url, names);
  return names;
};

/** Default macro spline stop — proposal camera pose [0, 1.5, 6] look [0, 1, 0]. */
export const defaultSplineStop = (atPct: number): CameraStop => ({
  atPct,
  position: { x: 0, y: 1.5, z: 6 },
  lookAt: { x: 0, y: 1, z: 0 },
  focalLengthMm: 50,
  easing: 'easeInOut',
});

const STOP_EASING_OPTIONS = EASING_OPTIONS.filter((option) => option !== 'auto');

const SplineStopsEditor: React.FC<{
  stops: CameraStop[] | undefined;
  onChange: (stops: CameraStop[] | undefined) => void;
}> = ({ stops, onChange }) => {
  const list = stops ?? [];
  const commit = (next: CameraStop[]): void => {
    if (cameraStopListIssue(next)) return; // never hand mutateDoc an invalid ordering
    onChange(next);
  };
  const update = (index: number, patch: Partial<CameraStop>): void => {
    commit(list.map((stop, i) => (i === index ? { ...stop, ...patch } : stop)));
  };
  const setVec = (index: number, key: 'position' | 'lookAt', axis: 'x' | 'y' | 'z', raw: string): void => {
    const value = Number(raw);
    if (!Number.isFinite(value)) return;
    const base = list[index][key] ?? { x: 0, y: 1, z: 0 };
    update(index, { [key]: { ...base, [axis]: clampNum(value, -12, 12) } } as Partial<CameraStop>);
  };
  const setAtPct = (index: number, raw: string): void => {
    const value = Number(raw);
    if (!Number.isFinite(value)) return;
    const lo = index > 0 ? list[index - 1].atPct + 0.01 : 0;
    const hi = index < list.length - 1 ? list[index + 1].atPct - 0.01 : 1;
    if (hi < lo) return;
    update(index, { atPct: clampNum(Math.round(value * 100) / 100, lo, hi) });
  };
  const move = (index: number, dir: -1 | 1): void => {
    const target = index + dir;
    if (target < 0 || target >= list.length) return;
    const next = [...list];
    const swap = next[index];
    next[index] = next[target];
    next[target] = swap;
    commit(next);
  };
  const num = (value: number | undefined, fallback: string | number = ''): string | number => (value === undefined ? fallback : value);
  const setNum = (index: number, key: 'focalLengthMm' | 'rollDeg' | 'aperture' | 'dof' | 'focusDistance', raw: string, lo: number, hi: number): void => {
    const value = Number(raw);
    if (!Number.isFinite(value)) return;
    update(index, { [key]: clampNum(value, lo, hi) } as Partial<CameraStop>);
  };
  return (
    <div className="m2m-adv-macro-stops" style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxWidth: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <span className="m2m-label" style={{ marginBottom: 0 }}>
          MACRO SPLINE STOPS ({list.length}/16)
        </span>
        <span style={{ display: 'flex', gap: '4px' }}>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            disabled={list.length >= 16 || (list.length > 0 && list[list.length - 1].atPct >= 0.99)}
            onClick={() => {
              const atPct = list.length === 0 ? 0 : Math.min(1, Math.round((list[list.length - 1].atPct + 0.15) * 100) / 100);
              onChange([...list, defaultSplineStop(atPct)]);
            }}
          >
            + Stop
          </button>
          <button type="button" className="m2m-btn m2m-btn-ghost" disabled={list.length === 0} onClick={() => onChange(undefined)}>
            Clear
          </button>
        </span>
      </div>
      {list.map((stop, index) => (
        <div
          key={`${index}-${stop.atPct}`}
          className="m2m-adv-stop"
          style={{ display: 'flex', flexDirection: 'column', gap: '5px', border: '1px dashed var(--m2m-border-subtle)', borderRadius: '6px', padding: '6px', maxWidth: '100%' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <span className="m2m-mono" style={{ fontSize: '10px', minWidth: '44px' }}>
              #{index + 1}
            </span>
            <label style={{ fontSize: '10px' }}>
              at
              <input type="number" min={0} max={1} step={0.01} value={stop.atPct} onChange={(e) => setAtPct(index, e.target.value)} style={{ width: '64px', marginLeft: '4px' }} />
            </label>
            <button type="button" className="m2m-btn m2m-btn-ghost" disabled={index === 0} onClick={() => move(index, -1)} title="Move stop earlier">
              ↑
            </button>
            <button type="button" className="m2m-btn m2m-btn-ghost" disabled={index === list.length - 1} onClick={() => move(index, 1)} title="Move stop later">
              ↓
            </button>
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              disabled={list.length <= 2}
              onClick={() => commit(list.filter((_, i) => i !== index))}
              title="Remove stop (minimum 2)"
            >
              ×
            </button>
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
            {(['x', 'y', 'z'] as const).map((axis) => (
              <label key={`pos-${axis}`} style={{ fontSize: '10px' }}>
                pos {axis}
                <input type="number" min={-12} max={12} step={0.1} value={stop.position[axis]} onChange={(e) => setVec(index, 'position', axis, e.target.value)} style={{ width: '64px', marginLeft: '4px' }} />
              </label>
            ))}
            {(['x', 'y', 'z'] as const).map((axis) => (
              <label key={`look-${axis}`} style={{ fontSize: '10px' }}>
                look {axis}
                <input type="number" min={-12} max={12} step={0.1} value={stop.lookAt?.[axis] ?? ''} placeholder="—" onChange={(e) => setVec(index, 'lookAt', axis, e.target.value)} style={{ width: '64px', marginLeft: '4px' }} />
              </label>
            ))}
            {stop.lookAt && (
              <button type="button" className="m2m-btn m2m-btn-ghost" onClick={() => update(index, { lookAt: undefined })} title="Clear look-at (aims at focus target or scene center)">
                clear look
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
            <label style={{ fontSize: '10px' }}>
              lens mm
              <input type="number" min={16} max={200} step={1} value={num(stop.focalLengthMm, 50)} onChange={(e) => setNum(index, 'focalLengthMm', e.target.value, 16, 200)} style={{ width: '64px', marginLeft: '4px' }} />
            </label>
            <label style={{ fontSize: '10px' }}>
              roll°
              <input type="number" min={-45} max={45} step={1} value={num(stop.rollDeg, 0)} onChange={(e) => setNum(index, 'rollDeg', e.target.value, -45, 45)} style={{ width: '64px', marginLeft: '4px' }} />
            </label>
            <label style={{ fontSize: '10px' }}>
              aperture
              <input type="number" min={1.2} max={16} step={0.1} value={num(stop.aperture, 2.8)} onChange={(e) => setNum(index, 'aperture', e.target.value, 1.2, 16)} style={{ width: '64px', marginLeft: '4px' }} />
            </label>
            <label style={{ fontSize: '10px' }}>
              dof
              <input type="number" min={0} max={1} step={0.05} value={num(stop.dof, 0)} onChange={(e) => setNum(index, 'dof', e.target.value, 0, 1)} style={{ width: '64px', marginLeft: '4px' }} />
            </label>
            <label style={{ fontSize: '10px' }}>
              focus
              <input type="number" min={0} max={1} step={0.05} value={num(stop.focusDistance, 0.5)} onChange={(e) => setNum(index, 'focusDistance', e.target.value, 0, 1)} style={{ width: '64px', marginLeft: '4px' }} />
            </label>
            <label style={{ fontSize: '10px' }}>
              easing
              <select className="m2m-select" value={stop.easing ?? 'easeInOut'} onChange={(e) => update(index, { easing: e.target.value as CameraStop['easing'] })} style={{ width: '110px', marginLeft: '4px' }}>
                {STOP_EASING_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      ))}
      {list.length > 0 && cameraStopListIssue(list) && (
        <span style={{ fontSize: '10px', color: 'var(--m2m-danger-text)' }}>{cameraStopListIssue(list)}</span>
      )}
    </div>
  );
};

const CameraTargetPicker: React.FC<{
  label: string;
  value: (CameraTargetRef & { lagSec?: number }) | undefined;
  onChange: (next: (CameraTargetRef & { lagSec?: number }) | undefined) => void;
  model3dLayers: { id: string; label: string; layer: StageLayer }[];
}> = ({ label, value, onChange, model3dLayers }) => {
  const mode = !value ? 'none' : value.partId ? 'part' : 'layer';
  const selected = model3dLayers.find((entry) => entry.id === value?.layerId);
  let partOptions: string[] = [];
  if (selected) {
    if (selected.layer.assembly3d === 'Group3D') partOptions = (selected.layer.parts3d ?? []).map((part) => part.id);
    else if (selected.layer.assembly3d === 'CustomGlb') partOptions = glbNodesFor(selected.layer);
  }
  const disabled = model3dLayers.length === 0;
  return (
    <div className="m2m-adv-target" style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxWidth: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
        <span className="m2m-label" style={{ marginBottom: 0, minWidth: '150px' }}>
          {label}
        </span>
        <select
          className="m2m-select"
          value={mode}
          disabled={disabled}
          onChange={(e) => {
            const nextMode = e.target.value;
            if (nextMode === 'none') onChange(undefined);
            else if (nextMode === 'layer') onChange({ layerId: value?.layerId ?? model3dLayers[0]?.id ?? '', lagSec: value?.lagSec });
            else if (partOptions.length > 0) onChange({ layerId: value?.layerId ?? model3dLayers[0]?.id ?? '', partId: partOptions[0], lagSec: value?.lagSec });
          }}
          style={{ width: '120px' }}
        >
          <option value="none">None (scene)</option>
          <option value="layer" disabled={disabled}>
            Layer frame
          </option>
          <option value="part" disabled={disabled || partOptions.length === 0}>
            Part / node
          </option>
        </select>
        {value && (
          <>
            <select
              className="m2m-select"
              value={value.layerId}
              onChange={(e) => onChange({ layerId: e.target.value, partId: undefined, lagSec: value.lagSec })}
              style={{ minWidth: '140px', maxWidth: '220px' }}
            >
              {model3dLayers.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.label}
                </option>
              ))}
            </select>
            {mode === 'part' && (
              <select className="m2m-select" value={value.partId ?? ''} onChange={(e) => onChange({ ...value, partId: e.target.value || undefined })} style={{ minWidth: '140px', maxWidth: '220px' }}>
                {partOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
                {value.partId && !partOptions.includes(value.partId) && <option value={value.partId}>{value.partId}</option>}
              </select>
            )}
            <label style={{ fontSize: '10px' }}>
              lag s
              <input
                type="number"
                min={0}
                max={0.5}
                step={0.05}
                value={value.lagSec ?? 0}
                onChange={(e) => {
                  const lag = Number(e.target.value);
                  if (!Number.isFinite(lag)) return;
                  onChange({ ...value, lagSec: clampNum(lag, 0, 0.5) });
                }}
                style={{ width: '60px', marginLeft: '4px' }}
              />
            </label>
            <button type="button" className="m2m-btn m2m-btn-ghost" onClick={() => onChange(undefined)}>
              Clear
            </button>
          </>
        )}
      </div>
      <span style={{ fontSize: '10px', opacity: 0.72 }}>
        {value
          ? mode === 'part'
            ? `Tracking ${value.partId} on ${value.layerId}`
            : `Tracking frame of ${value.layerId}`
          : 'Scene-space aim (no tracked object)'}
      </span>
    </div>
  );
};

export const MacroCameraSection: React.FC<{
  doc: MotionDoc;
  beat: BeatNode | null;
  mutateDoc: (actionName: string, summary: string, updater: (draft: MotionDoc) => MotionDoc, source?: 'user' | 'agent' | 'system') => void;
}> = ({ doc, beat, mutateDoc }) => {
  if (!beat) return null;
  const camera = beat.camera;
  const allLayers = [...doc.beats.flatMap((item) => item.layers), ...(doc.globalLayers ?? [])];
  const model3dLayers = allLayers
    .filter((layer) => layer.kind === 'model3d')
    .map((layer) => ({ id: layer.id, label: `${layer.id} · ${layer.assembly3d ?? 'model3d'}`, layer }));
  const setCamera = (summary: string, patch: Partial<BeatNode['camera']>): void => {
    mutateDoc('advanced_engine', summary, (draft) => ({
      ...draft,
      beats: draft.beats.map((item) => (item.id === beat.id ? { ...item, camera: { ...item.camera, ...patch } } : item)),
    }));
  };
  const space = camera.cameraSpace ?? 'world';
  return (
    <div className="m2m-adv-macro" style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxWidth: '100%', marginTop: '4px' }}>
      <span className="m2m-label" style={{ marginBottom: 0 }}>
        MACRO LENS — CAMERA SPACE
      </span>
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
        {(['world', 'localToLayer'] as const).map((spaceOption) => (
          <button
            key={spaceOption}
            type="button"
            className={`m2m-btn ${space === spaceOption ? '' : 'm2m-btn-ghost'}`}
            disabled={spaceOption === 'localToLayer' && model3dLayers.length === 0}
            title={spaceOption === 'localToLayer' && model3dLayers.length === 0 ? 'Add a model3d layer first' : undefined}
            onClick={() => {
              if (spaceOption === 'localToLayer') {
                const spaceLayerId = camera.spaceLayerId && allLayers.some((layer) => layer.id === camera.spaceLayerId)
                  ? camera.spaceLayerId
                  : model3dLayers[0]?.id;
                if (!spaceLayerId) return;
                setCamera('Camera space set to local layer', { cameraSpace: 'localToLayer', spaceLayerId, spaceInheritRotation: camera.spaceInheritRotation ?? true });
              } else {
                setCamera('Camera space set to world', { cameraSpace: 'world' });
              }
            }}
          >
            {spaceOption === 'world' ? 'World' : 'Local to layer'}
          </button>
        ))}
        <label style={{ fontSize: '10px', display: 'flex', alignItems: 'center', gap: '4px' }}>
          <input
            type="checkbox"
            checked={space === 'localToLayer' && camera.spaceInheritRotation !== false}
            disabled={space !== 'localToLayer'}
            onChange={(e) => setCamera('Space layer rotation inherit toggled', { spaceInheritRotation: e.target.checked })}
          />
          inherit layer rotation
        </label>
      </div>
      {space === 'localToLayer' && (
        <select
          className="m2m-select"
          value={camera.spaceLayerId ?? ''}
          onChange={(e) => {
            if (!e.target.value) return;
            setCamera('Space layer changed', { spaceLayerId: e.target.value });
          }}
        >
          {model3dLayers.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>
      )}
      <CameraTargetPicker
        label="LOOK AT TARGET"
        value={camera.lookAtTarget}
        model3dLayers={model3dLayers}
        onChange={(next) => setCamera(next ? 'Look-at target updated' : 'Look-at target cleared', { lookAtTarget: next })}
      />
      <CameraTargetPicker
        label="FOCUS TARGET (world → DOF)"
        value={camera.focusTarget}
        model3dLayers={model3dLayers}
        onChange={(next) => setCamera(next ? 'Focus target updated' : 'Focus target cleared', { focusTarget: next })}
      />
      <SplineStopsEditor
        stops={camera.splineStops}
        onChange={(stops) => setCamera(stops ? `Macro spline stops (${stops.length})` : 'Macro spline stops cleared', { splineStops: stops && stops.length >= 2 ? stops : undefined })}
      />
    </div>
  );
};

/** Pack v1 (v0.14.24): an `assetRef` layer can be opened in the visual Edit Asset Canvas. */
const PackAssetEditRow: React.FC<{ assetRef: string }> = ({ assetRef }) => {
  const registry = useInstalledPackRegistry();
  const parsed = parsePackAssetRef(assetRef);
  const installed = parsed ? registry.has(parsed.packId) : false;
  return (
    <div data-testid="inspector-pack-asset-row" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
      <span className="m2m-mono" style={{ fontSize: '10px', color: 'var(--m2m-text-muted)' }}>{assetRef}</span>
      <button
        type="button"
        className="m2m-btn"
        data-testid="inspector-edit-asset"
        style={{ fontSize: '11px', height: '26px', padding: '0 9px' }}
        disabled={!installed}
        title={installed ? 'Open this asset in the visual Edit Asset Canvas' : `Pack "${parsed?.packId ?? ''}" is not installed — import it from Marketplace → + Import Skill / Pack`}
        onClick={() => requestEditAsset(assetRef)}
      >
        Edit Asset in Pack
      </button>
      {!installed && <span style={{ fontSize: '10px', color: 'var(--m2m-text-muted)' }}>pack not installed (placeholder shown on Stage)</span>}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Section                                                             */
/* ------------------------------------------------------------------ */

/* v0.17 (PR5): read-only stage-composition summary. Scalar controls live in
   ADVANCED_FIELDS above; array/object payloads (anchors, pins, planes,
   action sequences, clips, emitters, decals, clocks) are authored via
   JSON/import and summarized here so the Inspector always shows what the
   stage will render. */
const V017StageSummaryRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div style={{ display: 'flex', gap: '8px', fontSize: '11px', alignItems: 'baseline' }}>
    <span style={{ flex: '1 1 140px', minWidth: '120px', color: 'var(--m2m-text-secondary, inherit)' }}>{label}</span>
    <span style={{ flex: '1 1 150px', minWidth: '110px', fontFamily: 'var(--m2m-font-mono, monospace)', overflowWrap: 'anywhere' }}>{value}</span>
  </div>
);

const V017StageSummary: React.FC<{ doc: MotionDoc; beat: BeatNode | null; layer: StageLayer | null }> = ({ doc, beat, layer }) => {
  const entities = doc.stageEntities ?? [];
  const clockStops = beat?.worldLightClock?.length ?? 0;
  const pin = layer?.pinTo3d;
  const plane = layer?.worldPlane3d;
  const anchor = layer?.spatialAnchor;
  const steps = layer?.actionSequence ?? [];
  const emitters = layer?.fxEmitters3d ?? [];
  const decals = layer?.surfaceDecals3d ?? [];
  return (
    <AdvancedAccordion title="v0.17 — STAGE, PINS, ACTIONS & ATMOSPHERE" defaultOpen={false}>
      <V017StageSummaryRow label="Persistent stage entities" value={entities.length ? entities.map((e) => e.id).join(', ') : '(none — beats are self-contained)'} />
      <V017StageSummaryRow label="Beat inheritStage" value={beat?.inheritStage ?? 'none'} />
      <V017StageSummaryRow label="Beat worldLightClock" value={clockStops ? `${clockStops} stop(s)` : '(no clock)'} />
      {layer && (
        <>
          <V017StageSummaryRow label="Layer spatial anchor" value={anchor ? `${anchor.align} → ${anchor.targetId}${anchor.targetPartId ? `/${anchor.targetPartId}` : ''}` : '(none)'} />
          <V017StageSummaryRow label="Layer pinTo3d" value={pin ? `${pin.targetId}${pin.partId ? `/${pin.partId}` : ''}` : '(none)'} />
          <V017StageSummaryRow label="Layer worldPlane3d" value={plane ? plane.facing : '(none)'} />
          <V017StageSummaryRow label="Layer actionSequence" value={steps.length ? steps.map((s) => s.kind).join(' → ') : '(none)'} />
          <V017StageSummaryRow label="Layer actionClips" value={String(layer.actionClips?.length ?? 0)} />
          <V017StageSummaryRow label="Layer walk gait" value={layer.walkDriver3d?.joints?.gait ?? '(none)'} />
          <V017StageSummaryRow label="Layer fxEmitters3d" value={emitters.length ? emitters.map((e) => e.id).join(', ') : '(none)'} />
          <V017StageSummaryRow label="Layer surfaceDecals3d" value={decals.length ? decals.map((d) => d.id).join(', ') : '(none)'} />
        </>
      )}
    </AdvancedAccordion>
  );
};

export const AdvancedEngineSection: React.FC<{
  tab: AdvancedTab;
  doc: MotionDoc;
  beat: BeatNode | null;
  layer: StageLayer | null;
  mutateDoc: (actionName: string, summary: string, updater: (draft: MotionDoc) => MotionDoc, source?: 'user' | 'agent' | 'system') => void;
}> = ({ tab, doc, beat, layer, mutateDoc }) => {
  const scopeValue = (scope: AdvancedFieldSpec['scope']): Record<string, unknown> =>
    (scope === 'doc' ? doc : scope === 'beat' ? beat : layer) as unknown as Record<string, unknown>;

  const applyField = (spec: AdvancedFieldSpec, value: unknown) => {
    mutateDoc('advanced_engine', `Advanced ${spec.label}`, (draft) => {
      if (spec.scope === 'doc') return setPath(draft, spec.path, value);
      if (spec.scope === 'beat') {
        if (!beat) return draft;
        return { ...draft, beats: draft.beats.map((b) => (b.id === beat.id ? (setPath(b, spec.path, value) as BeatNode) : b)) };
      }
      if (!layer || !beat) return draft;
      return {
        ...draft,
        beats: draft.beats.map((b) =>
          b.id === beat.id ? { ...b, layers: b.layers.map((l) => (l.id === layer.id ? (setPath(l, spec.path, value) as StageLayer) : l)) } : b
        ),
      };
    });
  };

  const applyRaw = (scope: RawJsonScope, value: unknown) => {
    mutateDoc('raw_json_inspect', `Applied raw ${scope} JSON`, (draft) => {
      if (scope === 'document') return value as MotionDoc;
      if (scope === 'beat') {
        const next = value as BeatNode;
        return { ...draft, beats: draft.beats.map((b) => (b.id === next.id ? next : b)) };
      }
      const next = value as StageLayer;
      return {
        ...draft,
        beats: draft.beats.map((b) =>
          b.id === beat?.id ? { ...b, layers: b.layers.map((l) => (l.id === next.id ? next : l)) } : b
        ),
      };
    });
  };

  const fields = tab === 'properties' ? ADVANCED_FIELDS.props : tab === 'look' || tab === 'camera' ? ADVANCED_FIELDS[tab] : [];
  const visibleFields = fields.filter((spec) => !spec.showIf || spec.showIf(scopeValue(spec.scope)));

  return (
    <div className="m2m-adv-engine" style={{ maxWidth: '100%' }}>
      <AdvancedAccordion title="ADVANCED ENGINE — OVERRIDES" defaultOpen={false}>
        <OverridePills doc={doc} beat={beat} />
        {tab === 'camera' && <span className="m2m-label" style={{ marginBottom: 0 }}>CAMERA 2.5D — PARALLAX &amp; DOF DRAWER</span>}
        {layer?.assetRef && <PackAssetEditRow assetRef={layer.assetRef} />}
        {visibleFields.map((spec) => (
          <AdvancedFieldRow key={`${spec.scope}-${spec.path.join('.')}`} spec={spec} value={getPath(scopeValue(spec.scope), spec.path)} onChange={(value) => applyField(spec, value)} />
        ))}
        <V017StageSummary doc={doc} beat={beat} layer={layer} />
        {tab === 'camera' && (
          <CameraPathEditor
            stops={beat?.camera.camera2dPath}
            onChange={(stops) => {
              if (!beat) return;
              mutateDoc('advanced_engine', stops ? `Camera 2D path with ${stops.length} stops` : 'Cleared camera 2D path', (draft) => ({
                ...draft,
                beats: draft.beats.map((b) =>
                  b.id === beat.id
                    ? { ...b, camera: { ...b.camera, camera2dPath: stops && stops.length >= 2 ? (stops as BeatNode['camera']['camera2dPath']) : undefined } }
                    : b
                ),
              }));
            }}
          />
        )}
        {tab === 'camera' && <MacroCameraSection doc={doc} beat={beat} mutateDoc={mutateDoc} />}
        {beat && (tab === 'look' || tab === 'camera' || tab === 'properties') && <Lighting2dDrawer beat={beat} mutateDoc={mutateDoc} />}
        {(tab === 'properties' || tab === 'camera' || tab === 'look') && (
          <div className="m2m-adv-rawjson-block" style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
            <RawJsonInspector scope="document" scopedValue={doc} onApply={(value) => applyRaw('document', value)} />
            {beat && <RawJsonInspector scope="beat" scopedValue={beat} onApply={(value) => applyRaw('beat', value)} />}
            {layer && <RawJsonInspector scope="layer" scopedValue={layer} onApply={(value) => applyRaw('layer', value)} />}
          </div>
        )}
      </AdvancedAccordion>

      {tab === 'properties' && !layer && (
        <AdvancedAccordion title="BEATS & LAYERS — GLOBALS / DEFINITIONS">
          <div style={{ fontSize: '11px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span className="m2m-label" style={{ marginBottom: 0 }}>
              GLOBAL LAYERS ({doc.globalLayers?.length ?? 0})
            </span>
            {(doc.globalLayers ?? []).map((globalLayer) => (
              <span key={globalLayer.id} className="m2m-mono" style={{ fontSize: '10px' }}>
                {globalLayer.id} · {globalLayer.kind} · {globalLayer.placement ?? 'frame'}
              </span>
            ))}
            {(doc.globalLayers?.length ?? 0) === 0 && <span style={{ opacity: 0.7 }}>No global layers.</span>}
            <span className="m2m-label" style={{ margin: '6px 0 0' }}>
              DEFINITIONS
            </span>
            <span className="m2m-mono" style={{ fontSize: '10px' }}>
              components {doc.componentDefinitions?.length ?? 0} · things {doc.thingDefinitions?.length ?? 0} · rigs {doc.rigDefinitions?.length ?? 0}
            </span>
          </div>
        </AdvancedAccordion>
      )}
    </div>
  );
};

export default AdvancedEngineSection;
