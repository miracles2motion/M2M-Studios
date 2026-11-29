import { resolveAccessibleStagePalette } from '../stage/stageContrast';
import {
  normalizeMotionDoc,
  resolvePixelDimensions,
  type BeatNode,
  type MotionDoc,
} from '../types/motionDoc';

export interface QACheckItem {
  id: string;
  severity: 'pass' | 'warn' | 'error';
  category: 'readTime' | 'camera' | 'format' | 'harmony' | 'contrast' | 'spatial';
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
  let words = 0;
  let hasWidget = false;

  if (beat.layers.length > 0) {
    for (const layer of beat.layers) {
      if (layer.kind === 'text' && layer.text) {
        words += countCleanWords(layer.text);
      } else if (layer.kind === 'metric') {
        words += countCleanWords(`${layer.metricValue ?? ''} ${layer.metricLabel ?? ''}`);
      } else if (layer.kind === 'widget' && layer.widgetKind && layer.widgetKind !== 'none') {
        hasWidget = true;
      }
    }
  } else {
    words = countCleanWords(beat.headline);
    hasWidget = beat.cardWidget !== 'none';
  }

  if (words === 0 && !hasWidget) return 1.5; // Blank canvas beat
  const floor = 0.55 + words * 0.2 + (hasWidget ? 0.45 : 0);
  return Number(Math.max(1.8, floor).toFixed(2));
}

export function lintMotionDoc(rawDoc: MotionDoc): QAReport {
  const doc = normalizeMotionDoc(rawDoc);
  const checks: QACheckItem[] = [];
  let penalty = 0;

  // 1. Even-pixel H.264 format verification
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

  // 2. WCAG AA Stage Contrast Verification
  const stagePalette = resolveAccessibleStagePalette(doc);
  if (stagePalette.primaryContrast < 4.5 || stagePalette.accentContrast < 4.5) {
    checks.push({
      id: 'stage-wcag',
      severity: 'warn',
      category: 'contrast',
      message: `Stage contrast below WCAG AA (${stagePalette.primaryContrast}:1 primary, ${stagePalette.accentContrast}:1 accent).`,
    });
    penalty += 10;
  } else {
    checks.push({
      id: 'stage-wcag',
      severity: 'pass',
      category: 'contrast',
      message: `Stage WCAG AA verified (${stagePalette.primaryContrast}:1 primary · ${stagePalette.accentContrast}:1 accent).`,
    });
  }

  // 3. Posterized FPS alignment
  if (doc.format.posterizeFps > 0 && doc.format.fps !== 24) {
    checks.push({
      id: 'posterize-fps',
      severity: 'warn',
      category: 'format',
      message: `Posterized ${doc.format.posterizeFps} poses/s holds evenly at 24fps (currently ${doc.format.fps}fps).`,
    });
    penalty += 8;
  }

  // 4. One-Loud-Thing Harmony Law
  if (
    (doc.renderMode === '3dTactileClay' || doc.renderMode === 'hybridCinema') &&
    (doc.background.family === 'shader' || doc.background.family === 'threeWorld')
  ) {
    checks.push({
      id: 'one-loud-thing',
      severity: 'warn',
      category: 'harmony',
      message: 'One-Loud-Thing Rule: Pair dense 3D foregrounds with calm material or cyclorama grounds.',
    });
    penalty += 8;
  }

  // 5. Per-Beat Read-Time, Camera Clamps & Spatial Clipping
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

    for (const layer of beat.layers) {
      if (layer.x < 4 || layer.x > 96 || layer.y < 4 || layer.y > 96) {
        checks.push({
          id: `clip-${layer.id}`,
          severity: 'warn',
          category: 'spatial',
          beatId: beat.id,
          message: `Beat ${idx + 1} layer "${layer.name}" (${Math.round(layer.x)}%, ${Math.round(layer.y)}%) is near frame bleed edge.`,
        });
        penalty += 4;
      }
    }
  });

  if (checks.every((c) => c.severity === 'pass')) {
    checks.push({
      id: 'read-all-ok',
      severity: 'pass',
      category: 'readTime',
      message: `All ${doc.beats.length} beats pass read-time, spatial bounds & WCAG contrast laws.`,
    });
  }

  return {
    score: Math.max(0, Math.min(100, 100 - penalty)),
    totalDurationSec: Number(totalDurationSec.toFixed(2)),
    checks,
  };
}
