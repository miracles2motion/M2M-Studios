import { resolvePixelDimensions, type BeatNode, type MotionDoc } from '../types/motionDoc';

export interface QACheckItem {
  id: string;
  severity: 'pass' | 'warn' | 'error';
  category: 'readTime' | 'camera' | 'format' | 'harmony' | 'cta';
  message: string;
  beatId?: string;
}

export interface QAReport {
  score: number;
  totalDurationSec: number;
  checks: QACheckItem[];
}

export function countCleanWords(markup: string): number {
  const stripped = markup
    .replace(/[*~/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!stripped) return 0;
  return stripped.split(' ').length;
}

export function computeBeatReadTimeFloorSec(beat: BeatNode): number {
  const words = countCleanWords(beat.headline);
  const pillWords = beat.calloutPill ? countCleanWords(beat.calloutPill) : 0;
  const hasCard = beat.cardWidget !== 'none';
  const floor = 0.55 + words * 0.2 + pillWords * 0.1 + (hasCard ? 0.45 : 0);
  return Number(Math.max(1.8, floor).toFixed(2));
}

export function lintMotionDoc(doc: MotionDoc): QAReport {
  const checks: QACheckItem[] = [];
  let penalty = 0;

  const { width, height } = resolvePixelDimensions(doc.format.aspectRatio, doc.format.resolutionTier);
  if (width % 2 !== 0 || height % 2 !== 0) {
    checks.push({
      id: 'even-pixels',
      severity: 'error',
      category: 'format',
      message: `Export dimensions ${width}x${height} must be even integers for H.264 yuv420p.`,
    });
    penalty += 25;
  } else {
    checks.push({
      id: 'even-pixels',
      severity: 'pass',
      category: 'format',
      message: `${width}×${height} (${doc.format.aspectRatio} · ${doc.format.fps}fps) H.264 even-pixel verified.`,
    });
  }

  if (doc.format.posterizeFps > 0 && doc.format.fps !== 24) {
    checks.push({
      id: 'posterize-fps',
      severity: 'warn',
      category: 'format',
      message: `Posterized ${doc.format.posterizeFps} poses/s holds evenly at 24fps (currently ${doc.format.fps}fps).`,
    });
    penalty += 8;
  }

  // Taste-Skill One-Loud-Thing Harmony Law
  if (
    (doc.renderMode === '3dTactileClay' || doc.renderMode === 'hybridCinema') &&
    (doc.background.family === 'shader' || doc.background.family === 'threeWorld')
  ) {
    checks.push({
      id: 'one-loud-thing',
      severity: 'warn',
      category: 'harmony',
      message:
        'One-Loud-Thing Rule: Pairing dense 3D foregrounds with calm material/cyclorama grounds improves clarity.',
    });
    penalty += 8;
  } else {
    checks.push({
      id: 'one-loud-thing',
      severity: 'pass',
      category: 'harmony',
      message: `Ground '${doc.background.preset}' + '${doc.renderMode}' passes One-Loud-Thing visual hierarchy.`,
    });
  }

  if (!doc.background.textZoneClearMask) {
    checks.push({
      id: 'text-zone-mask',
      severity: 'warn',
      category: 'harmony',
      message: 'Text-Zone Auto-Clearance Mask is off; busy ground marks may intersect letters.',
    });
    penalty += 5;
  }

  let totalDurationSec = 0;
  doc.beats.forEach((beat, idx) => {
    totalDurationSec += beat.durationSec;
    const floor = computeBeatReadTimeFloorSec(beat);
    if (beat.durationSec + 0.05 < floor) {
      checks.push({
        id: `read-${beat.id}`,
        severity: 'warn',
        category: 'readTime',
        beatId: beat.id,
        message: `Beat ${idx + 1} (${beat.durationSec.toFixed(1)}s) is faster than its ${floor.toFixed(1)}s read-time floor.`,
      });
      penalty += 7;
    }

    if (Math.abs(beat.camera.pitchX) > 28 || Math.abs(beat.camera.yawY) > 28 || Math.abs(beat.camera.rollZ) > 5) {
      checks.push({
        id: `cam-${beat.id}`,
        severity: 'warn',
        category: 'camera',
        beatId: beat.id,
        message: `Beat ${idx + 1} camera exceeds readability clamp (±28° pitch/yaw, ±5° roll).`,
      });
      penalty += 8;
    }

    const isLast = idx === doc.beats.length - 1;
    if (isLast && beat.role === 'cta' && beat.camera.preset !== 'frontClean') {
      checks.push({
        id: `cta-lock-${beat.id}`,
        severity: 'warn',
        category: 'cta',
        beatId: beat.id,
        message: 'End-card CTA works best with frontClean (zero camera drift) so the M2 mark stays dead-center.',
      });
      penalty += 5;
    }
  });

  if (checks.every((c) => c.severity === 'pass')) {
    checks.push({
      id: 'read-all-ok',
      severity: 'pass',
      category: 'readTime',
      message: `All ${doc.beats.length} beats meet read-time, camera readability, and CTA centering laws.`,
    });
  }

  return {
    score: Math.max(0, Math.min(100, 100 - penalty)),
    totalDurationSec: Number(totalDurationSec.toFixed(2)),
    checks,
  };
}
