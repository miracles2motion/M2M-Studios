/**
 * Multi-aspect campaign packages (Phase D / R6.8).
 *
 * One master film, several deliverables. A campaign needs a 16:9 master, a 9:16
 * cut for stories, a 1:1 for feed and a 4:5 for portrait — and today each one
 * is a hand-reframed duplicate that drifts from the master.
 *
 * This module does not re-author the film. It produces a *plan*: which aspect
 * ratios to render, at which tier, with which safe-zone and caption rules, and
 * what each profile will cost. The renderer then runs the same document through
 * each profile, so the master stays the single source of truth.
 */
import type { AspectRatio, MotionDoc, ResolutionTier } from '../types/motionDoc';
import { resolvePixelDimensions } from '../types/motionDoc';

export type CampaignProfileId = 'master' | 'stories' | 'feed' | 'portrait' | 'landscape';

export interface CampaignProfile {
  id: CampaignProfileId;
  label: string;
  aspectRatio: AspectRatio;
  /** Where the deliverable is used, so the plan is readable without a legend. */
  usage: string;
  /** Safe-zone inset as a percentage of the short edge. */
  safeZonePct: number;
  /** Caption placement for this ratio. */
  captionPlacement: 'bottom' | 'top' | 'center';
  /** True when the profile is a crop of the master rather than a reflow. */
  derivedFromMaster: boolean;
}

export const CAMPAIGN_PROFILES: readonly CampaignProfile[] = [
  { id: 'master', label: 'Master 16:9', aspectRatio: '16:9', usage: 'YouTube, web hero, presentation', safeZonePct: 5, captionPlacement: 'bottom', derivedFromMaster: false },
  { id: 'stories', label: 'Stories 9:16', aspectRatio: '9:16', usage: 'Reels, TikTok, Stories', safeZonePct: 12, captionPlacement: 'center', derivedFromMaster: true },
  { id: 'feed', label: 'Feed 1:1', aspectRatio: '1:1', usage: 'Instagram feed, carousel', safeZonePct: 8, captionPlacement: 'bottom', derivedFromMaster: true },
  { id: 'portrait', label: 'Portrait 4:5', aspectRatio: '4:5', usage: 'Instagram portrait, Pinterest', safeZonePct: 8, captionPlacement: 'bottom', derivedFromMaster: true },
  { id: 'landscape', label: 'Landscape 4:3', aspectRatio: '4:3', usage: 'Broadcast, older displays', safeZonePct: 5, captionPlacement: 'bottom', derivedFromMaster: true },
];

export interface CampaignDeliverable {
  profile: CampaignProfile;
  width: number;
  height: number;
  /** True when the master's own ratio already matches this profile. */
  matchesMaster: boolean;
  /** How much of the master's frame this profile keeps, 0..1. */
  frameCoverage: number;
  /** True when the profile crops more than a third of the master away. */
  heavyCrop: boolean;
}

export interface CampaignPlan {
  title: string;
  tier: ResolutionTier;
  masterAspect: AspectRatio;
  deliverables: CampaignDeliverable[];
  /** Profiles that crop so much of the master that the composition needs review. */
  reviewRequired: CampaignProfileId[];
}

/**
 * Build the deliverable plan for a film.
 *
 * `frameCoverage` is the honest number: a 9:16 crop of a 16:9 master keeps only
 * about a third of the frame, which is exactly why those cuts need a human
 * look rather than a silent export.
 */
export function planCampaignPackage(
  doc: MotionDoc,
  options: { tier?: ResolutionTier; profiles?: readonly CampaignProfile[] } = {}
): CampaignPlan {
  const tier = options.tier ?? doc.format.resolutionTier;
  const profiles = options.profiles ?? CAMPAIGN_PROFILES;
  const masterAspect = doc.format.aspectRatio;
  const master = resolvePixelDimensions(masterAspect, tier);
  const masterRatio = master.width / master.height;

  const deliverables = profiles.map((profile) => {
    const { width, height } = resolvePixelDimensions(profile.aspectRatio, tier);
    const ratio = width / height;
    // Coverage: the fraction of the master's area that survives a centre crop
    // into this ratio. A wider target keeps full height; a taller one keeps
    // full width.
    const frameCoverage =
      Math.abs(ratio - masterRatio) < 1e-6
        ? 1
        : ratio > masterRatio
          ? masterRatio / ratio
          : ratio / masterRatio;
    return {
      profile,
      width,
      height,
      matchesMaster: Math.abs(ratio - masterRatio) < 1e-6,
      frameCoverage: Math.round(frameCoverage * 1000) / 1000,
      heavyCrop: frameCoverage < 0.66,
    };
  });

  return {
    title: doc.title,
    tier,
    masterAspect,
    deliverables,
    reviewRequired: deliverables.filter((d) => d.heavyCrop).map((d) => d.profile.id),
  };
}
