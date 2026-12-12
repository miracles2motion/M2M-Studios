/**
 * Accessibility audit (Phase D / R7.4).
 *
 * A motion studio has accessibility problems a static site does not: flashing,
 * large-area movement and tiny type are all things a viewer can be made sick
 * by, and none of them are caught by a contrast checker.
 *
 * This module audits the *document* — what the film will do — rather than the
 * DOM, so the same audit runs in the editor, in CI and in the CLI. It reports
 * findings with a locatable beat and layer, never a score, because a score
 * tells a designer nothing they can act on.
 */
import type { MotionDoc } from '../types/motionDoc';

export type AccessibilitySeverity = 'error' | 'warning';

export interface AccessibilityFinding {
  rule: 'flash-rate' | 'large-area-motion' | 'minimum-type-size' | 'caption-duration' | 'contrast-risk';
  severity: AccessibilitySeverity;
  beatId: string;
  layerId?: string;
  message: string;
  /** What to do about it, in one line. */
  fix: string;
}

/** WCAG 2.3.1: no more than three flashes in any one second. */
const MAX_FLASHES_PER_SEC = 3;

/** Type below this size is unreadable on a phone at arm's length. */
const MIN_TYPE_MU = 2.2;

/** A layer covering more than this fraction of the frame counts as large-area motion. */
const LARGE_AREA_PCT = 60;

/** Captions shorter than this are gone before they can be read. */
const MIN_CAPTION_SEC = 1.2;

/**
 * Audit a document for motion-accessibility problems.
 *
 * Pure and deterministic: the same document always produces the same findings,
 * in the same order, so a CI diff is meaningful.
 */
export function auditAccessibility(doc: MotionDoc): AccessibilityFinding[] {
  const findings: AccessibilityFinding[] = [];

  for (const beat of doc.beats) {
    // Flash rate: a beat whose background or a full-frame layer changes tone
    // faster than the WCAG limit is a seizure risk, not a style choice.
    const flashesPerSec = estimateFlashRate(beat);
    if (flashesPerSec > MAX_FLASHES_PER_SEC) {
      findings.push({
        rule: 'flash-rate',
        severity: 'error',
        beatId: beat.id,
        message: `This beat flashes about ${flashesPerSec.toFixed(1)} times per second.`,
        fix: `Slow the flash to ${MAX_FLASHES_PER_SEC} per second or fewer, or remove it.`,
      });
    }

    for (const layer of beat.layers) {
      // Minimum type size: a caption nobody can read is not a caption.
      if (layer.kind === 'text' && (layer.textRole === 'caption' || layer.textRole === 'subtitle')) {
        if (layer.fontSizeMu < MIN_TYPE_MU) {
          findings.push({
            rule: 'minimum-type-size',
            severity: 'warning',
            beatId: beat.id,
            layerId: layer.id,
            message: `"${layer.name}" is ${layer.fontSizeMu.toFixed(1)}mu, below the ${MIN_TYPE_MU}mu readable floor.`,
            fix: `Raise the size to at least ${MIN_TYPE_MU}mu.`,
          });
        }
      }

      // Large-area motion: a full-frame element that moves fast is a vestibular
      // trigger. Only flagged when the layer is both large and actually moving.
      const isLarge = (layer.widthPct ?? 0) >= LARGE_AREA_PCT;
      const isMoving =
        (layer.motionKeyframes?.length ?? 0) > 0 ||
        (layer.states?.length ?? 0) > 0 ||
        layer.entrance === 'slideUp' ||
        layer.entrance === 'slideDown' ||
        layer.loopMotion === 'marqueeLeft' ||
        layer.loopMotion === 'marqueeRight';
      if (isLarge && isMoving) {
        findings.push({
          rule: 'large-area-motion',
          severity: 'warning',
          beatId: beat.id,
          layerId: layer.id,
          message: `"${layer.name}" covers ${Math.round(layer.widthPct)}% of the frame and moves.`,
          fix: 'Reduce the travel distance, or keep the motion inside a smaller area.',
        });
      }

      // Caption duration: a caption that leaves before it can be read is a
      // failure even if it is perfectly legible while it is there.
      if (layer.kind === 'text' && layer.textRole === 'caption') {
        const visibleSec = (layer.outSec ?? beat.durationSec) - (layer.inSec ?? 0);
        if (visibleSec < MIN_CAPTION_SEC) {
          findings.push({
            rule: 'caption-duration',
            severity: 'warning',
            beatId: beat.id,
            layerId: layer.id,
            message: `"${layer.name}" is on screen for ${visibleSec.toFixed(2)}s.`,
            fix: `Hold the caption for at least ${MIN_CAPTION_SEC}s.`,
          });
        }
      }
    }
  }

  return findings;
}

/**
 * Rough flash-rate estimate for a beat.
 *
 * Counts the tone changes a viewer would actually perceive: background
 * overrides and full-frame layers that switch colour. Deliberately
 * conservative — it under-reports rather than crying wolf.
 */
function estimateFlashRate(beat: MotionDoc['beats'][number]): number {
  const duration = Math.max(0.1, beat.durationSec);
  let changes = 0;
  if (beat.backgroundOverride?.enabled) changes += 1;
  for (const layer of beat.layers) {
    if ((layer.widthPct ?? 0) < LARGE_AREA_PCT) continue;
    const colourKeys = (layer.motionKeyframes ?? []).filter((key) => key.channel === 'opacity').length;
    changes += colourKeys;
  }
  return changes / duration;
}

/** True when the document has at least one error-level finding. */
export function hasBlockingAccessibilityIssue(findings: AccessibilityFinding[]): boolean {
  return findings.some((finding) => finding.severity === 'error');
}
