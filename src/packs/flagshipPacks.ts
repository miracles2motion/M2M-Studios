/**
 * Pack v1 Phase 3 (v0.14.26): flagship starter packs — four built-in
 * `.pack.md` exemplars shipped in `public/packs/` demonstrating every
 * asset kind (group3d, char3d, prop3d, vector, component, cutout,
 * environment, rig2d). The files are the source of truth (also served over MCP
 * as `m2m://packs/...`); this metadata only drives the Marketplace
 * "Flagship starter packs" cards and is drift-guarded against the files
 * by `flagshipPacks.test.ts`. Engine code stays 100% object-agnostic —
 * flagships are pure data.
 */
import type { AssetKind } from '../types/packSchema';

export interface FlagshipPackMeta {
  id: string;
  name: string;
  /** Filename under `public/packs/` (served at `/packs/<file>`). */
  file: string;
  blurb: string;
  kinds: AssetKind[];
}

export const FLAGSHIP_PACKS: FlagshipPackMeta[] = [
  {
    id: 'deskbot-studio',
    name: 'Deskbot Studio',
    file: 'deskbot-studio.pack.md',
    blurb: 'The reference group3d universe: surface-variant faces, accessory toggles, pose presets and pinned-vs-token colour slots, plus a parametric coffee mug and an animatable vector logo.',
    kinds: ['group3d', 'prop3d', 'vector'],
  },
  {
    id: 'sunlit-oasis-adventure',
    name: 'Sunlit Oasis Adventure',
    file: 'sunlit-oasis-adventure.pack.md',
    blurb: 'Warm expedition universe: a group3d fox courier, a parametric char3d guide with locomotion, a cutout palm companion, a quest HUD component and a GOLDEN_SUN courtyard environment.',
    kinds: ['group3d', 'char3d', 'cutout', 'component', 'environment'],
  },
  {
    id: 'nocturne-baroque-25d',
    name: 'Nocturne Baroque 2.5D',
    file: 'nocturne-baroque-25d.pack.md',
    blurb: 'Living 2.5D flagship (Pack v1.1): a deformable baroque portrait rig2d with XY head-turn warp, cel blink swaps, physics hair/earring sway and faceRig lip-sync, a squash-and-stretch pear rig, and a crescent vector medallion.',
    kinds: ['rig2d', 'vector'],
  },
  {
    id: 'paper-moon-theatre',
    name: 'Paper Moon Theatre',
    file: 'paper-moon-theatre.pack.md',
    blurb: 'Midnight paper theatre: an animatable moon-phase vector diagram, a marquee title component, a brushed-metal parametric telescope and a BLUE_MOON portal-disc stage.',
    kinds: ['vector', 'component', 'prop3d', 'environment'],
  },
];

export const flagshipPackUrl = (meta: FlagshipPackMeta): string => `/packs/${meta.file}`;
