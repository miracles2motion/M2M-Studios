/**
 * Ink-Story-Shorts ligne-claire scene recipes (Phase 4).
 *
 * Declarative palette recipes for the flat 2D-in-3D look: a GOLDEN_SUN day
 * recipe, a BLUE_MOON night counterpart, a DARK_RIFT cinematic recipe
 * (v0.14.19, Layer 2), and CUSTOM, which starts from GOLDEN_SUN and lets the
 * document's optional `inkShortProfile` override the sky / shadow / accent
 * hexes. This module is pure data plus one opt-in outline helper, and
 * nothing here changes how a pre-existing project renders: palettes only
 * take effect where a caller explicitly resolves them (the cut-out
 * billboard rig's procedural parts and ground shadow, the hosts' shadow
 * floor tint, and — from Layer 2 — the char3d rig's styled toon materials).
 *
 * Outline policy (spec Phase 4): ink outlines belong on 3D architecture and
 * props only. Flat ground planes, cast-shadow decals and cut-out billboard
 * cards are explicitly skipped by `addInkOutlines`.
 */
import * as THREE from 'three';
import type { InkShortPalette, InkShortProfile } from '../../types/motionDoc';
import { createOutlineHull } from './toon3d';

/** Resolved ligne-claire palette: every hex the cut-out rig and ink helpers need. */
export interface InkLookPalette {
  palette: InkShortPalette;
  /** Sky gradient stops, top → horizon. */
  skyHexes: [string, string, string];
  /** Flat cobalt cast-shadow colour. */
  shadowHex: string;
  /** Deeper shadow tone for shaded sides / trousers. */
  deepShadowHex: string;
  /** Graphic accent (sun disc, stripes, caption gold). */
  accentHex: string;
  /** Warm cream highlight. */
  creamHex: string;
  /** Rim-light tint for lit edges. */
  rimHex: string;
  /** Outline ink. */
  inkHex: string;
  outlineThickness: number;
  /** Graphic sky disc to draw, if the recipe carries one. */
  disc: 'sun' | 'moon' | 'none';
  /** Keep flat hex colours un-washed by tone mapping (`toneMapped: false`). */
  preserveFlatColor: boolean;
}

export const GOLDEN_SUN_LOOK: InkLookPalette = {
  palette: 'GOLDEN_SUN',
  skyHexes: ['#F5D0B5', '#F2B59A', '#E99F84'],
  shadowHex: '#263A7A',
  deepShadowHex: '#1D2C5E',
  accentHex: '#DCA906',
  creamHex: '#F7E9CF',
  rimHex: '#F5D0B5',
  inkHex: '#0B0B0B',
  outlineThickness: 0.006,
  disc: 'sun',
  preserveFlatColor: true,
};

export const BLUE_MOON_LOOK: InkLookPalette = {
  palette: 'BLUE_MOON',
  skyHexes: ['#0D1430', '#18235C', '#2A3A75'],
  shadowHex: '#2E3B63',
  deepShadowHex: '#101736',
  accentHex: '#BFE3F2',
  creamHex: '#EAF2FF',
  rimHex: '#CFE8FF',
  inkHex: '#0B0B0B',
  outlineThickness: 0.006,
  disc: 'moon',
  preserveFlatColor: true,
};

/**
 * DARK_RIFT (v0.14.19 · Layer 2): near-black cinematic recipe — obsidian sky,
 * cyan rim/accent energy against deep blue-black shadow. Flat colours are
 * tone-mapped (cinematic, not paper-flat) unless the profile opts back in.
 */
export const DARK_RIFT_LOOK: InkLookPalette = {
  palette: 'DARK_RIFT',
  skyHexes: ['#05070D', '#0B1120', '#16224A'],
  shadowHex: '#0B1120',
  deepShadowHex: '#070B16',
  accentHex: '#22D3EE',
  creamHex: '#E0F2FE',
  rimHex: '#22D3EE',
  inkHex: '#05070D',
  outlineThickness: 0.005,
  disc: 'none',
  preserveFlatColor: false,
};

/**
 * Resolves the active ligne-claire palette from the optional document profile.
 * Absent profile → GOLDEN_SUN defaults (the schema defaults for
 * `inkShortProfile` itself). CUSTOM starts from GOLDEN_SUN and applies any
 * authored `skyHex` / `shadowHex` / `accentHex` overrides on top.
 */
export function resolveInkLookPalette(profile?: InkShortProfile | null): InkLookPalette {
  const base =
    profile?.palette === 'BLUE_MOON' ? BLUE_MOON_LOOK
    : profile?.palette === 'DARK_RIFT' ? DARK_RIFT_LOOK
    : GOLDEN_SUN_LOOK;
  const palette: InkLookPalette = { ...base, skyHexes: [...base.skyHexes] as [string, string, string] };
  if (!profile) return palette;
  if (profile.palette) palette.palette = profile.palette;
  if (profile.skyHex) palette.skyHexes = [profile.skyHex, profile.skyHex, profile.skyHex];
  if (profile.shadowHex) palette.shadowHex = profile.shadowHex;
  if (profile.accentHex) palette.accentHex = profile.accentHex;
  if (profile.outlineInkHex) palette.inkHex = profile.outlineInkHex;
  if (typeof profile.outlineThickness === 'number' && Number.isFinite(profile.outlineThickness)) {
    palette.outlineThickness = profile.outlineThickness;
  }
  if (typeof profile.preserveFlatColor === 'boolean') palette.preserveFlatColor = profile.preserveFlatColor;
  return palette;
}

/**
 * Outline skip policy: flat ground planes, shadow decals/catchers and cut-out
 * billboard cards never receive ink hulls (their edges come from the artwork
 * itself). Authors can flag any other mesh with `userData.skipInkOutline = true`
 * or `userData.flatDecal = true`.
 */
export function isInkOutlineSkipped(object: THREE.Object3D): boolean {
  const name = object.name ?? '';
  if (name.startsWith('cutout-') || name === 'toon-outline') return true;
  if (name === 'groundShadow' || name === 'shadowFloor' || name === 'shadowCatcher') return true;
  // v0.14.19+: `skipOutline` is the unified Layer-2 flag (face3d shells,
  // atmosphere planes) — honoured by BOTH outline passes.
  const ud = object.userData as { skipInkOutline?: unknown; flatDecal?: unknown; skipOutline?: unknown };
  return ud.skipInkOutline === true || ud.flatDecal === true || ud.skipOutline === true;
}

/**
 * Adds inverted-hull ink outlines to every toon-shaded mesh under `root`,
 * honouring the skip policy above. Returns the number of hulls added.
 * Pure with respect to its inputs in the same way `addToonOutlines` is:
 * Stage and Export calling this on the same group produce the same result.
 */
export function addInkOutlines(root: THREE.Object3D, profile?: InkShortProfile | InkLookPalette | null): number {
  const palette: InkLookPalette =
    profile && 'skyHexes' in profile ? (profile as InkLookPalette) : resolveInkLookPalette(profile as InkShortProfile | null);
  const targets: THREE.Mesh[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
    if (isInkOutlineSkipped(mesh)) return;
    if (mesh.material instanceof THREE.MeshToonMaterial) targets.push(mesh);
  });
  for (const mesh of targets) {
    mesh.add(createOutlineHull(mesh.geometry, palette.outlineThickness, palette.inkHex, mesh.userData.sdfNormals === true));
  }
  return targets.length;
}
