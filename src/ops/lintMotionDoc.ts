import { resolveAccessibleStagePalette } from '../stage/stageContrast';
import {
  isDarkStageMood,
  normalizeMotionDoc,
  resolvePixelDimensions,
  type AspectRatio,
  type BeatNode,
  type MotionDoc,
  type StageLayer,
} from '../types/motionDoc';

export function estimateLayerBoxPct(
  layer: StageLayer,
  aspectRatio: AspectRatio
): { left: number; right: number; top: number; bottom: number; widthPct: number; heightPct: number } {
  const { width: W, height: H } = resolvePixelDimensions(aspectRatio, '1080p');
  const mu = Math.min(W, H) / 100;
  const effScale = Math.min(1.5, Math.max(0.4, layer.scale || 1));
  const wPct = Math.min(94, Math.max(8, (layer.widthPct || 40) * (layer.kind === 'model3d' ? 1 : 1)));

  let hPct = 14;
  if (layer.kind === 'text') {
    const fontPx = (layer.fontSizeMu || 4.5) * mu;
    const boxWidthPx = Math.max(120, (wPct / 100) * W);
    const charsPerLine = Math.max(7, boxWidthPx / Math.max(6, fontPx * 0.51));
    const segments = (layer.text || '')
      .replace(/[*~]/g, '')
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    const estLines =
      segments.length === 0
        ? 1
        : segments.reduce((sum, seg) => sum + Math.max(1, Math.ceil(seg.length / charsPerLine)), 0);
    const lineH = layer.textRole === 'subtitle' || layer.textRole === 'caption' ? 1.38 : 1.18;
    const heightPx = estLines * fontPx * lineH * Math.max(0.8, layer.heightScale || 1);
    hPct = (heightPx / H) * 100;
  } else if (layer.kind === 'metric') {
    const fontPx = (layer.fontSizeMu || 8) * mu;
    hPct = ((fontPx * 1.48) / H) * 100;
  } else if (layer.kind === 'widget') {
    const itemCount = layer.widgetData?.items?.length ?? 0;
    const basePx = 220 + Math.min(5, itemCount) * 30;
    hPct = ((basePx * Math.max(0.75, layer.heightScale || 1)) / H) * 100;
  } else if (layer.kind === 'model3d') {
    hPct = ((310 * effScale) / H) * 100;
  } else if (layer.kind === 'shape') {
    hPct = layer.shapeKind === 'pillLine' ? 2.2 : ((150 * (layer.heightScale || 1)) / H) * 100;
  }

  const halfW = wPct / 2;
  const halfH = hPct / 2;
  return {
    left: layer.x - halfW,
    right: layer.x + halfW,
    top: layer.y - halfH,
    bottom: layer.y + halfH,
    widthPct: wPct,
    heightPct: hPct,
  };
}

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
  let primaryWords = 0;
  let secondaryWords = 0;
  let hasWidget = false;

  if (beat.layers.length > 0) {
    for (const layer of beat.layers) {
      if (layer.kind === 'text' && layer.text) {
        const w = countCleanWords(layer.text);
        if (layer.textRole === 'subtitle' || layer.textRole === 'caption') {
          secondaryWords += w;
        } else {
          primaryWords += w;
        }
      } else if (layer.kind === 'metric') {
        primaryWords += countCleanWords(`${layer.metricValue ?? ''} ${layer.metricLabel ?? ''}`);
      } else if (layer.kind === 'widget' && layer.widgetKind && layer.widgetKind !== 'none') {
        hasWidget = true;
      }
    }
  } else {
    primaryWords = countCleanWords(beat.headline);
    hasWidget = beat.cardWidget !== 'none';
  }

  if (primaryWords === 0 && secondaryWords === 0 && !hasWidget) return 1.5; // Blank canvas beat
  const floor = 0.55 + primaryWords * 0.2 + secondaryWords * 0.14 + (hasWidget ? 0.45 : 0);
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
      const box = estimateLayerBoxPct(layer, doc.format.aspectRatio);
      if (layer.x < 4 || layer.x > 96 || layer.y < 4 || layer.y > 96 || box.left < 1.5 || box.right > 98.5) {
        checks.push({
          id: `clip-${layer.id}`,
          severity: 'warn',
          category: 'spatial',
          beatId: beat.id,
          message: `Beat ${idx + 1} layer "${layer.name}" (${Math.round(box.left)}%..${Math.round(box.right)}%) bleeds past safe frame margin.`,
        });
        penalty += 4;
      }
    }

    // Check pairwise 2D bounding-box collisions among foreground content layers
    const contentLayers = beat.layers.filter((l) => l.kind !== 'shape');
    for (let i = 0; i < contentLayers.length; i++) {
      for (let j = i + 1; j < contentLayers.length; j++) {
        const a = estimateLayerBoxPct(contentLayers[i], doc.format.aspectRatio);
        const b = estimateLayerBoxPct(contentLayers[j], doc.format.aspectRatio);
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (overlapX > 3.5 && overlapY > 3.5) {
          checks.push({
            id: `overlap-${beat.id}-${contentLayers[i].id}-${contentLayers[j].id}`,
            severity: 'warn',
            category: 'spatial',
            beatId: beat.id,
            message: `Beat ${idx + 1}: "${contentLayers[i].name}" and "${contentLayers[j].name}" overlap on canvas.`,
          });
          penalty += 6;
        }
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

      // Smart typography normalization + Subtitle paragraph font-size discipline
      if (patched.kind === 'text' && patched.text) {
        const norm = normalizeSmartTypography(patched.text);
        if (norm.changed) {
          patched.text = norm.text;
          autoHealed.push(`Beat ${idx + 1}: normalized smart curly quotes / em-dashes`);
        }

        const wCount = countCleanWords(patched.text);
        if (patched.textRole === 'subtitle' || patched.textRole === 'caption' || wCount >= 16) {
          const maxSubtitleMu = wCount >= 24 ? 2.4 : wCount >= 15 ? 2.75 : 3.2;
          if (patched.fontSizeMu > maxSubtitleMu) {
            autoHealed.push(
              `Beat ${idx + 1}: scaled ${wCount}-word subtitle fontSizeMu ${patched.fontSizeMu} -> ${maxSubtitleMu} to prevent vertical overflow`
            );
            patched.fontSizeMu = maxSubtitleMu;
          }
        }
      }

      // Clamp runaway 3D scale on multi-layer beats so 3D centerpieces never invade text columns
      if (patched.kind === 'model3d' && nextBeat.layers.length > 1 && patched.scale > 1.45) {
        autoHealed.push(
          `Beat ${idx + 1}: normalized oversized 3D scale ${patched.scale.toFixed(2)} -> 1.15 to fit column bounds`
        );
        patched.scale = 1.15;
      }

      // Trim runaway widget pill labels (> 44 chars) so cards stay crisp and balanced
      if (patched.kind === 'widget' && patched.widgetData?.items?.length) {
        let trimmedAny = false;
        const nextItems = patched.widgetData.items.map((it) => {
          if (it.length <= 44) return it;
          trimmedAny = true;
          return `${it.slice(0, 41).trim()}…`;
        });
        if (trimmedAny) {
          patched.widgetData = { ...patched.widgetData, items: nextItems };
          autoHealed.push(`Beat ${idx + 1}: tightened long widget item copy inside card bounds`);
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

      // Clamp horizontal width + outer frame margins (`5%..95%`) so no card/text ever bleeds off-screen!
      if (patched.widthPct > 88) {
        patched.widthPct = 88;
      }
      const halfW = patched.widthPct / 2;
      const minCenterX = Math.min(50, 5.5 + halfW);
      const maxCenterX = Math.max(50, 94.5 - halfW);
      const clampedEdgeX = Number(Math.max(minCenterX, Math.min(maxCenterX, patched.x)).toFixed(1));
      if (Math.abs(clampedEdgeX - patched.x) >= 0.5) {
        autoHealed.push(
          `Beat ${idx + 1}: pulled "${patched.name}" inward (x=${patched.x}% -> ${clampedEdgeX}%) so edges stay inside safe frame`
        );
        patched.x = clampedEdgeX;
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
        x: 28,
        y: 48,
        widthPct: 40,
        align: 'left',
      };
      nextBeat.layers[1] = {
        ...nextBeat.layers[1],
        x: 74,
        y: 50,
        widthPct: Math.min(40, nextBeat.layers[1].widthPct),
      };
      autoHealed.push(
        `Beat ${idx + 1}: reflowed vertical stack into widescreen split layout (left copy x=28, right visual x=74)`
      );
    }

    // 2D Bounding-Box Gutter & Vertical Stack De-Collision Solver!
    const contentIndices = nextBeat.layers
      .map((l, i) => ({ l, i }))
      .filter(({ l }) => l.kind !== 'shape');

    // (a) Enforce clean center gutter on widescreen split beats (`left <= 47.5%`, `right >= 53.5%`)
    if (isWideFormat && contentIndices.length >= 2) {
      const leftCols = contentIndices.filter(({ l }) => l.x < 46);
      const rightCols = contentIndices.filter(({ l }) => l.x > 54);
      if (leftCols.length > 0 && rightCols.length > 0) {
        for (const { i } of leftCols) {
          const lyr = nextBeat.layers[i];
          const w = Math.min(41, lyr.widthPct);
          const x = Math.max(5.5 + w / 2, Math.min(47.5 - w / 2, lyr.x));
          if (w !== lyr.widthPct || Math.abs(x - lyr.x) > 0.4) {
            nextBeat.layers[i] = {
              ...lyr,
              widthPct: Number(w.toFixed(1)),
              x: Number(x.toFixed(1)),
            };
            autoHealed.push(`Beat ${idx + 1}: enforced widescreen left-column gutter on "${lyr.name}"`);
          }
        }
        for (const { i } of rightCols) {
          const lyr = nextBeat.layers[i];
          const w = Math.min(40, lyr.widthPct);
          const x = Math.min(94.5 - w / 2, Math.max(53.5 + w / 2, lyr.x));
          if (w !== lyr.widthPct || Math.abs(x - lyr.x) > 0.4) {
            nextBeat.layers[i] = {
              ...lyr,
              widthPct: Number(w.toFixed(1)),
              x: Number(x.toFixed(1)),
            };
            autoHealed.push(`Beat ${idx + 1}: enforced widescreen right-column gutter on "${lyr.name}"`);
          }
        }
      }
    }

    // (b) Resolve vertical overlaps among layers sharing the same horizontal lane
    const buckets: Array<number[]> = [[], [], []]; // 0=left, 1=center, 2=right
    contentIndices.forEach(({ i }) => {
      const lx = nextBeat.layers[i].x;
      const bIdx = isWideFormat ? (lx < 46 ? 0 : lx > 54 ? 2 : 1) : 1;
      buckets[bIdx].push(i);
    });

    for (const group of buckets) {
      if (group.length < 2) continue;
      group.sort((ia, ib) => nextBeat.layers[ia].y - nextBeat.layers[ib].y);

      // Multi-element vertical anti-crowding pass: if >= 3 layers stack in the same vertical column
      // (e.g. 9:16 Headline + Subtitle + 3D + Widget), tighten oversized fontSizeMu / 3D scale BEFORE spacing!
      if (group.length >= 3) {
        for (const li of group) {
          const lyr = nextBeat.layers[li];
          if (lyr.kind === 'text') {
            if ((lyr.textRole === 'subtitle' || lyr.textRole === 'caption') && lyr.fontSizeMu > 2.95) {
              nextBeat.layers[li] = { ...lyr, fontSizeMu: 2.85 };
              autoHealed.push(
                `Beat ${idx + 1}: tightened dense-stack subtitle fontSizeMu ${lyr.fontSizeMu} -> 2.85`
              );
            } else if (group.length >= 4 && lyr.fontSizeMu > 5.8) {
              nextBeat.layers[li] = { ...lyr, fontSizeMu: 5.6 };
              autoHealed.push(
                `Beat ${idx + 1}: tightened 4-layer stack headline fontSizeMu ${lyr.fontSizeMu} -> 5.6`
              );
            }
          } else if (lyr.kind === 'model3d' && lyr.scale > 0.96) {
            const compactScale = group.length >= 4 ? 0.86 : 0.94;
            nextBeat.layers[li] = { ...lyr, scale: compactScale };
            autoHealed.push(
              `Beat ${idx + 1}: normalized stacked 3D "${lyr.name}" scale ${lyr.scale.toFixed(2)} -> ${compactScale}`
            );
          }
        }
      }

      let boxes = group.map((li) => estimateLayerBoxPct(nextBeat.layers[li], doc.format.aspectRatio));
      const minGap = group.length >= 4 ? 3.8 : 4.4;

      // Check if raw sum of heights + minimum gaps overflows the safe 78% vertical window; if so, compact proportionally!
      const rawHeightsSum = boxes.reduce((acc, b) => acc + b.heightPct, 0);
      const minNeededSpan = rawHeightsSum + (group.length - 1) * minGap;
      if (minNeededSpan > 78) {
        const shrink = Math.max(0.76, 76 / minNeededSpan);
        for (const li of group) {
          const lyr = nextBeat.layers[li];
          if (lyr.kind === 'text' || lyr.kind === 'metric') {
            nextBeat.layers[li] = {
              ...lyr,
              fontSizeMu: Number(Math.max(2.3, lyr.fontSizeMu * shrink).toFixed(2)),
            };
          } else if (lyr.kind === 'model3d') {
            nextBeat.layers[li] = {
              ...lyr,
              scale: Number(Math.max(0.65, (lyr.scale || 1) * shrink).toFixed(2)),
            };
          } else if (lyr.kind === 'widget') {
            nextBeat.layers[li] = {
              ...lyr,
              heightScale: Number(Math.max(0.78, (lyr.heightScale || 1) * shrink).toFixed(2)),
            };
          }
        }
        boxes = group.map((li) => estimateLayerBoxPct(nextBeat.layers[li], doc.format.aspectRatio));
        autoHealed.push(
          `Beat ${idx + 1}: compacted crowded ${group.length}-layer stack (${Math.round(minNeededSpan)}% -> <=78% vertical fill)`
        );
      }

      let hadCollision = minNeededSpan > 78;
      for (let k = 1; k < group.length; k++) {
        const prevBottom = boxes[k - 1].bottom;
        if (boxes[k].top < prevBottom + minGap - 0.4) {
          hadCollision = true;
          const newTop = prevBottom + minGap;
          const h = boxes[k].heightPct;
          boxes[k].top = newTop;
          boxes[k].bottom = newTop + h;
        }
      }

      if (hadCollision) {
        const stackTop = boxes[0].top;
        const stackBottom = boxes[boxes.length - 1].bottom;
        const stackSpan = stackBottom - stackTop;
        const desiredTop = Math.max(8.5, (100 - stackSpan) / 2);
        const shiftY = desiredTop - stackTop;

        group.forEach((li, k) => {
          const halfH = boxes[k].heightPct / 2;
          const minSafeCenter = Math.min(48, 7.5 + halfH);
          const maxSafeCenter = Math.max(52, 92.5 - halfH);
          const newCenterY = Number(
            Math.max(minSafeCenter, Math.min(maxSafeCenter, boxes[k].top + shiftY + halfH)).toFixed(1)
          );
          nextBeat.layers[li] = { ...nextBeat.layers[li], y: newCenterY };
        });
        autoHealed.push(`Beat ${idx + 1}: separated vertically overlapping layers with clean optical breathing room`);
      }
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
