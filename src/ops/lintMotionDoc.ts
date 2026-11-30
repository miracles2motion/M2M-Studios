import { resolveAccessibleStagePalette } from '../stage/stageContrast';
import {
  isDarkStageMood,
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

  // 4. One-Loud-Thing Harmony Law (prevent competing 3D worlds or noisy dither behind 3D foregrounds)
  const noisyGroundBehind3D =
    doc.background.family === 'threeWorld' ||
    doc.background.preset === 'bayerOrderedDither' ||
    doc.background.preset === 'halftoneScreen';
  if ((doc.renderMode === '3dTactileClay' || doc.renderMode === 'hybridCinema') && noisyGroundBehind3D) {
    checks.push({
      id: 'one-loud-thing',
      severity: 'warn',
      category: 'harmony',
      message: 'One-Loud-Thing Rule: Avoid competing 3D worlds or heavy dither behind 3D foregrounds.',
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

export function normalizeSmartTypography(raw: string): { text: string; changed: boolean } {
  const next = raw
    .replace(/\s--\s/g, ' — ')
    .replace(/--/g, '—')
    .replace(/(^|[\s([{/])"([^"]+)"/g, '$1“$2”')
    .replace(/(\w)'(\w)/g, '$1’$2');
  return { text: next, changed: next !== raw };
}

export interface AIHealResult {
  doc: MotionDoc;
  qa: QAReport;
  autoHealed: string[];
  rejectedOps: string[];
}

/**
 * Deterministic Anti-Slop, Read-Time, Camera Frustum, Harmony & Lock Guardrail Engine
 * Runs on every AI-compiled MotionDoc before committing to the 50-step Undo/Redo store.
 */
export function healAndLintAIDoc(candidateRaw: MotionDoc, baseDoc?: MotionDoc): AIHealResult {
  let doc: MotionDoc = JSON.parse(JSON.stringify(normalizeMotionDoc(candidateRaw)));
  const autoHealed: string[] = [];
  const rejectedOps: string[] = [];

  // 1. Honor explicit document-level locks from baseDoc
  if (baseDoc) {
    if (baseDoc.locks['format.aspectRatio'] && doc.format.aspectRatio !== baseDoc.format.aspectRatio) {
      doc.format.aspectRatio = baseDoc.format.aspectRatio;
      rejectedOps.push(`Preserved locked aspectRatio (${baseDoc.format.aspectRatio})`);
    }
    if (baseDoc.locks['brandKit']) {
      doc.brandKit = JSON.parse(JSON.stringify(baseDoc.brandKit));
      rejectedOps.push('Preserved locked BrandKit');
    }
    // Never overwrite user's existing BrandKit colors/logos unless explicitly modified
    doc.brandKit = {
      ...baseDoc.brandKit,
      ...doc.brandKit,
      accent: doc.brandKit.accent || baseDoc.brandKit.accent,
      secondary: doc.brandKit.secondary || baseDoc.brandKit.secondary,
      customLogoDataUrl: doc.brandKit.customLogoDataUrl || baseDoc.brandKit.customLogoDataUrl,
      customBgPhotoDataUrl: doc.brandKit.customBgPhotoDataUrl || baseDoc.brandKit.customBgPhotoDataUrl,
    };
  }

  // 2. One-Loud-Thing Harmony & Topic-Driven Atmosphere Diversifier
  const has3DForeground =
    doc.renderMode === '3dTactileClay' ||
    doc.beats.some((b) => b.layers.some((l) => l.kind === 'model3d'));

  const isCompeting3DGround =
    doc.background.family === 'threeWorld' ||
    doc.background.preset === 'bayerOrderedDither' ||
    doc.background.preset === 'halftoneScreen';

  if (has3DForeground && isCompeting3DGround) {
    const prevPreset = doc.background.preset;
    const isDarkMood = isDarkStageMood(doc.background.stageMood);
    const seed = doc.title.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
    const calmDarkShaders = ['auroraCurtains', 'flutedGlassRefraction', 'volumetricGodRays', 'silkFolds'] as const;
    const calmLightStocks = ['cottonRagWatercolor', 'japaneseWashiBacklit', 'warmPaperClassic'] as const;
    doc.background.family = isDarkMood ? 'shader' : 'materialStock';
    doc.background.preset = isDarkMood
      ? calmDarkShaders[seed % calmDarkShaders.length]
      : calmLightStocks[seed % calmLightStocks.length];
    autoHealed.push(
      `One-Loud-Thing Harmony: calmed competing ground "${prevPreset}" -> "${doc.background.preset}" behind 3D foreground`
    );
  } else if (
    doc.background.preset === 'obsidianAnodized' &&
    (!baseDoc || baseDoc.background.preset !== 'obsidianAnodized')
  ) {
    // Elevate generic repetitive `obsidianAnodized` scanlines into domain-tailored studio art direction!
    const topicCorpus = `${doc.title} ${doc.beats
      .map((b) => `${b.voiceoverLine ?? ''} ${b.layers.map((l) => l.text ?? '').join(' ')}`)
      .join(' ')}`.toLowerCase();

    if (/\b(web3|crypto|wallet|blockchain|key|vault|security|zero-knowledge|protocol|ai|agent)\b/.test(topicCorpus)) {
      doc.background.stageMood = 'mineralSlate';
      doc.background.family = 'grid';
      doc.background.preset = 'isometricBlueprint';
      doc.background.counterLightTone = 'sky';
      autoHealed.push('Taste Diversifier: tailored generic scanlines -> Mineral Slate + Isometric Blueprint');
    } else if (/\b(war|history|empire|ancient|century|treaty|archive|kingdom|dynasty)\b/.test(topicCorpus)) {
      doc.background.stageMood = 'espressoVelvet';
      doc.background.family = 'shader';
      doc.background.preset = 'lineEngraving';
      doc.background.counterLightTone = 'sand';
      autoHealed.push('Taste Diversifier: tailored generic scanlines -> Espresso Velvet + Guilloché Line Engraving');
    } else if (/\b(beauty|lip|gloss|fashion|cosmetic|luxury|perfume|glow|skin)\b/.test(topicCorpus)) {
      doc.background.stageMood = 'crimsonNoir';
      doc.background.family = 'shader';
      doc.background.preset = 'waterCaustics';
      autoHealed.push('Taste Diversifier: tailored generic scanlines -> Crimson Noir + Water Caustics');
    } else if (/\b(essay|story|creator|writing|book|pacing|philosophy|journal|calm|editorial)\b/.test(topicCorpus)) {
      doc.background.stageMood = 'editorialIvory';
      doc.background.family = 'shader';
      doc.background.preset = 'topographicSeismic';
      autoHealed.push('Taste Diversifier: tailored generic scanlines -> Editorial Ivory + Topographic Isolines');
    } else if (/\b(habit|craft|clay|play|product|tactile|routine|morning)\b/.test(topicCorpus)) {
      doc.background.stageMood = 'studioCyclorama';
      doc.background.family = 'materialStock';
      doc.background.preset = 'cottonRagWatercolor';
      autoHealed.push('Taste Diversifier: tailored generic scanlines -> Studio Cyclorama + Cotton Rag');
    } else {
      doc.background.stageMood = 'midnightNavy';
      doc.background.family = 'grid';
      doc.background.preset = 'gridPulseBeams';
      doc.background.floorReflection = true;
      doc.background.counterLightTone = 'sky';
      autoHealed.push('Taste Diversifier: elevated generic scanlines -> Midnight Navy + Grid Pulse Beams');
    }
  }

  // Align base frame rate to 24fps whenever stop-motion posterization (8 or 12 poses/s) is active
  if (doc.format.posterizeFps > 0 && doc.format.fps !== 24 && !baseDoc?.locks['format.fps']) {
    doc.format = { ...doc.format, fps: 24 };
    autoHealed.push(
      `Aligned project fps to 24fps so ${doc.format.posterizeFps} poses/s holds even frame cadence`
    );
  }

  const isWideFormat =
    doc.format.aspectRatio === '16:9' ||
    doc.format.aspectRatio === '4:3' ||
    doc.format.aspectRatio === '5:4';

  // 3. Per-beat Locks, Anti-Slop Copy, Anti-Grey-Ball CTA, Widescreen Split, Golden 3D Font Law & Clamps
  doc.beats = doc.beats.map((beat, idx) => {
    const priorBeat = baseDoc?.beats.find((b) => b.id === beat.id) ?? baseDoc?.beats[idx];

    if (priorBeat?.locked) {
      rejectedOps.push(`Blocked AI edit on locked Beat ${idx + 1} ("${priorBeat.id}")`);
      return JSON.parse(JSON.stringify(priorBeat)) as BeatNode;
    }

    const nextBeat: BeatNode = { ...beat };
    const isFinalCta = idx === doc.beats.length - 1 && nextBeat.role === 'cta';

    if (nextBeat.calloutPill) {
      nextBeat.calloutPill = undefined;
      autoHealed.push(`Beat ${idx + 1}: stripped forbidden eyebrow calloutPill`);
    }

    // Honor camera lock if set
    if (priorBeat?.camera.locked) {
      const changedCam =
        priorBeat.camera.pitchX !== nextBeat.camera.pitchX ||
        priorBeat.camera.yawY !== nextBeat.camera.yawY ||
        priorBeat.camera.preset !== nextBeat.camera.preset;
      if (changedCam) {
        rejectedOps.push(`Blocked AI camera change on Beat ${idx + 1} (camera locked)`);
      }
      nextBeat.camera = { ...priorBeat.camera };
    } else {
      if (isFinalCta && (Math.abs(nextBeat.camera.pitchX) > 2 || Math.abs(nextBeat.camera.yawY) > 2)) {
        nextBeat.camera = {
          ...nextBeat.camera,
          preset: 'frontClean',
          pitchX: 0,
          yawY: 0,
          rollZ: 0,
        };
        autoHealed.push(`Beat ${idx + 1} (CTA): locked end-card camera to clean 0° front view`);
      } else {
        const clampedPitch = Math.max(-28, Math.min(28, nextBeat.camera.pitchX));
        const clampedYaw = Math.max(-28, Math.min(28, nextBeat.camera.yawY));
        const clampedRoll = Math.max(-5, Math.min(5, nextBeat.camera.rollZ));
        const clampedZoom = Math.max(0.75, Math.min(1.85, nextBeat.camera.zoom));
        if (
          clampedPitch !== nextBeat.camera.pitchX ||
          clampedYaw !== nextBeat.camera.yawY ||
          clampedRoll !== nextBeat.camera.rollZ
        ) {
          autoHealed.push(
            `Beat ${idx + 1}: clamped camera (${nextBeat.camera.pitchX}°, ${nextBeat.camera.yawY}°) -> (${clampedPitch}°, ${clampedYaw}°) for legibility`
          );
          nextBeat.camera = {
            ...nextBeat.camera,
            pitchX: clampedPitch,
            yawY: clampedYaw,
            rollZ: clampedRoll,
            zoom: clampedZoom,
          };
        }
      }
    }

    const hasTextLayer = nextBeat.layers.some((l) => l.kind === 'text');

    // Layer-level typography, Anti-Grey-Orb, Golden 3D Font Law, and safe spatial bounds
    nextBeat.layers = nextBeat.layers.map((lyr) => {
      const patched = { ...lyr };

      const ctaTextLayers = nextBeat.layers.filter((l) => l.kind === 'text');

      // Convert random floating `circleOrb` filler balls under text into crisp architectural `pillLine` accent rules!
      if (patched.kind === 'shape' && patched.shapeKind === 'circleOrb' && hasTextLayer) {
        patched.shapeKind = 'pillLine';
        patched.colorTone = 'accent';
        patched.fillMode = 'solid';
        patched.widthPct = 28;
        patched.x = 50;
        patched.y = isFinalCta
          ? ctaTextLayers.length >= 2
            ? 77
            : 64
          : Math.min(82, Math.max(58, patched.y));
        autoHealed.push(
          `Beat ${idx + 1}: replaced generic floating circleOrb filler with crisp brand pillLine accent rule`
        );
      }

      // Ensure CTA text sits cleanly centered — stacking Hero + Subtitle when 2+ text layers exist!
      if (
        isFinalCta &&
        patched.kind === 'text' &&
        nextBeat.layers.every((l) => l.kind === 'text' || l.shapeKind === 'pillLine')
      ) {
        patched.x = 50;
        patched.align = 'center';
        if (ctaTextLayers.length === 1) {
          patched.y = 48;
          patched.fontSizeMu = Math.max(6.8, patched.fontSizeMu);
        } else {
          const textSlot = ctaTextLayers.findIndex((t) => t.id === lyr.id);
          if (textSlot <= 0 && patched.textRole !== 'subtitle') {
            patched.y = 41;
            patched.fontSizeMu = Math.max(6.2, patched.fontSizeMu);
          } else {
            const rank = Math.max(1, textSlot);
            patched.y = Math.min(82, 41 + rank * 22);
          }
        }
      }

      // Clamp spatial bleed
      const safeX = Math.max(10, Math.min(90, patched.x));
      const safeY = Math.max(10, Math.min(90, patched.y));
      if (safeX !== patched.x || safeY !== patched.y) {
        autoHealed.push(
          `Beat ${idx + 1}: clamped layer "${patched.name}" (${Math.round(patched.x)}%, ${Math.round(
            patched.y
          )}%) inside safe viewport [10%..90%]`
        );
        patched.x = safeX;
        patched.y = safeY;
      }

      // Smart typography normalization
      if (patched.kind === 'text' && patched.text) {
        const norm = normalizeSmartTypography(patched.text);
        if (norm.changed) {
          patched.text = norm.text;
          autoHealed.push(`Beat ${idx + 1}: normalized smart curly quotes / em-dashes`);
        }
      }

      // Golden 3D Font Law: never extrude >3-word sentences into thick 3D WordArt blocks
      if (
        patched.kind === 'model3d' &&
        patched.assembly3d === 'ExtrudedText3D' &&
        patched.text3dContent &&
        countCleanWords(patched.text3dContent) > 3
      ) {
        const shortTokens = patched.text3dContent
          .replace(/[*~/]/g, ' ')
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .join(' ')
          .toUpperCase();
        autoHealed.push(
          `Beat ${idx + 1}: trimmed >3-word Text3D "${patched.text3dContent}" -> "${shortTokens}" (Golden 3D Font Law)`
        );
        patched.text3dContent = shortTokens;
      }

      return patched;
    });

    // Widescreen ("Zero-Friction Edge Deploys") Split Auto-Reflow if 2 layers were stacked vertically at x=50
    if (
      isWideFormat &&
      !isFinalCta &&
      nextBeat.layers.length === 2 &&
      nextBeat.layers[0].kind === 'text' &&
      nextBeat.layers[1].kind !== 'text' &&
      nextBeat.layers[1].kind !== 'shape' &&
      Math.abs(nextBeat.layers[0].x - 50) <= 6 &&
      Math.abs(nextBeat.layers[1].x - 50) <= 6 &&
      nextBeat.layers[0].y < 38 &&
      nextBeat.layers[1].y > 56
    ) {
      nextBeat.layers[0] = {
        ...nextBeat.layers[0],
        x: 30,
        y: 48,
        widthPct: 44,
        align: 'left',
      };
      nextBeat.layers[1] = {
        ...nextBeat.layers[1],
        x: 74,
        y: 50,
        widthPct: Math.min(42, nextBeat.layers[1].widthPct),
      };
      autoHealed.push(
        `Beat ${idx + 1}: reflowed vertical stack into widescreen split layout (left copy x=30, right visual x=74)`
      );
    }

    // Read-time floor auto-extension
    const floor = computeBeatReadTimeFloorSec(nextBeat);
    if (nextBeat.durationSec + 0.04 < floor) {
      const prevDur = nextBeat.durationSec;
      nextBeat.durationSec = floor;
      autoHealed.push(
        `Beat ${idx + 1}: extended hold ${prevDur.toFixed(1)}s -> ${floor.toFixed(1)}s to meet read-time floor`
      );
    }

    return nextBeat;
  });

  const qa = lintMotionDoc(doc);
  return { doc, qa, autoHealed, rejectedOps };
}
