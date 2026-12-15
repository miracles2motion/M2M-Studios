import type { AspectRatio } from '../types/motionDoc';

/** Minimum shot-cut floor (seconds) so rapid 0.9s–1.4s hooks and jump cuts are preserved. */
export const MIN_SHOT_CUT_SEC = 0.45;

/** High-DPI thumbnail width (px) per tile on the Vision AI contact sheet. */
export const CONTACT_SHEET_THUMB_WIDTH = 480;

export interface VideoFrameSample {
  timeSec: number;
  lumaGrid: number[];
  colorHist?: number[];
  edgeFlux?: number;
}

export interface DetectedVideoShot {
  shotNumber: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  avgLuma: number;
  mood?: 'dark' | 'light';
  cutConfidence?: number;
}

export interface ReferenceVideoAnalysis {
  fileName: string;
  durationSec: number;
  /** Original decoded duration; absent when the browser could not report it. */
  sourceDurationSec?: number;
  width: number;
  height: number;
  inferredAspect: AspectRatio;
  isDarkMood: boolean;
  contactSheetDataUrl: string;
  contactSheetThumbWidth?: number;
  detectedShots: DetectedVideoShot[];
}

export function inferClosestAspectRatio(width: number, height: number): AspectRatio {
  if (!width || !height) return '9:16';
  const r = width / height;
  const candidates: Array<{ id: AspectRatio; ratio: number }> = [
    { id: '9:16', ratio: 9 / 16 },
    { id: '4:5', ratio: 4 / 5 },
    { id: '1:1', ratio: 1 },
    { id: '5:4', ratio: 5 / 4 },
    { id: '4:3', ratio: 4 / 3 },
    { id: '16:9', ratio: 16 / 9 },
  ];
  let best = candidates[0];
  let bestDiff = Math.abs(r - best.ratio);
  for (const c of candidates.slice(1)) {
    const d = Math.abs(r - c.ratio);
    if (d < bestDiff) {
      best = c;
      bestDiff = d;
    }
  }
  return best.id;
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function computeSampleDelta(prev: VideoFrameSample, curr: VideoFrameSample): number {
  const len = Math.min(prev.lumaGrid.length, curr.lumaGrid.length);
  let lumaDiffSum = 0;
  for (let k = 0; k < len; k++) {
    lumaDiffSum += Math.abs(prev.lumaGrid[k] - curr.lumaGrid[k]);
  }
  const lumaMad = len > 0 ? lumaDiffSum / len : 0;

  let histDelta = 0;
  if (prev.colorHist && curr.colorHist) {
    const hLen = Math.min(prev.colorHist.length, curr.colorHist.length);
    for (let k = 0; k < hLen; k++) {
      histDelta += Math.abs(prev.colorHist[k] - curr.colorHist[k]);
    }
    if (hLen > 0) histDelta = histDelta / 2;
  }

  let edgeDelta = 0;
  if (typeof prev.edgeFlux === 'number' && typeof curr.edgeFlux === 'number') {
    edgeDelta = Math.abs(curr.edgeFlux - prev.edgeFlux);
  }

  return lumaMad + histDelta * 0.45 + edgeDelta * 0.5;
}

function medianOf(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Pure deterministic shot-cut segmenter from sampled luminance grids, optional RGB color
 * histograms, and optional edge-flux energy. Preserves rapid cuts down to `0.45s`.
 * Exported separately so Vitest can verify cut-detection math without browser video codecs.
 */
export function segmentShotsFromLumaSamples(
  samples: VideoFrameSample[],
  totalDurationSec: number
): DetectedVideoShot[] {
  const clampedTotal = Math.max(0.01, Math.min(60, totalDurationSec || 15));
  if (samples.length < 2) {
    return [{ shotNumber: 1, startSec: 0, endSec: round2(clampedTotal), durationSec: round2(clampedTotal), avgLuma: 120, mood: 'light', cutConfidence: 0 }];
  }

  const deltas: number[] = [];
  for (let i = 1; i < samples.length; i++) {
    deltas.push(computeSampleDelta(samples[i - 1], samples[i]));
  }

  // Adaptive threshold anchored by median frame-to-frame motion, clamped so quiet or all-cut
  // sequences both trigger accurately without false positives.
  const medianDelta = medianOf(deltas);
  const adaptiveThreshold =
    samples.length >= 4
      ? Math.max(14, Math.min(28, medianDelta * 1.85 + 8))
      : 16;

  const cutEntries: Array<{ timeSec: number; confidence: number }> = [{ timeSec: 0, confidence: 1 }];
  for (let i = 1; i < samples.length; i++) {
    const score = deltas[i - 1];
    const t = samples[i].timeSec;
    const sinceLastCut = t - cutEntries[cutEntries.length - 1].timeSec;
    const remaining = clampedTotal - t;
    if (score >= adaptiveThreshold && sinceLastCut >= MIN_SHOT_CUT_SEC && remaining >= MIN_SHOT_CUT_SEC) {
      cutEntries.push({
        timeSec: round2(t),
        confidence: round2(Math.min(1, score / Math.max(adaptiveThreshold, 1))),
      });
    }
  }

  // No cut is evidence of one continuous shot, not permission to invent beat boundaries.
  if (cutEntries.length === 1) cutEntries[0].confidence = 0;

  const shots: DetectedVideoShot[] = [];
  for (let i = 0; i < cutEntries.length; i++) {
    const startSec = cutEntries[i].timeSec;
    const endSec = i < cutEntries.length - 1 ? cutEntries[i + 1].timeSec : round2(clampedTotal);
    const dur = Math.max(0, round2(endSec - startSec));
    const matching = samples.filter((s) => s.timeSec >= startSec && s.timeSec <= endSec);
    const avgLuma =
      matching.length > 0
        ? matching.reduce(
            (acc, s) => acc + s.lumaGrid.reduce((a, b) => a + b, 0) / Math.max(1, s.lumaGrid.length),
            0
          ) / matching.length
        : 90;
    const roundedLuma = Math.round(avgLuma);

    shots.push({
      shotNumber: i + 1,
      startSec,
      endSec,
      durationSec: dur,
      avgLuma: roundedLuma,
      mood: roundedLuma < 118 ? 'dark' : 'light',
      cutConfidence: cutEntries[i].confidence,
    });
  }

  return shots.slice(0, 16);
}

/**
 * Selects high-value timestamps for the high-DPI Vision contact sheet.
 * Fast action beats (`<= 1.6s`) sample start/mid/end so rapid transitions and UI micro-copy are captured.
 */
export function buildContactSheetSampleTimes(
  shots: DetectedVideoShot[],
  durationSec: number,
  maxFrames = 12
): Array<{ timeSec: number; shotNumber: number; positionLabel: 'start' | 'mid' | 'end' }> {
  const safeDuration = Math.max(0.05, durationSec);
  if (!shots.length || (shots.length === 1 && !shots[0].cutConfidence)) {
    return Array.from({ length: maxFrames }, (_, i) => ({
      timeSec: round2(Math.min(safeDuration - 0.01, (safeDuration * (i + 0.4)) / maxFrames)),
      shotNumber: 1,
      positionLabel: 'mid' as const,
    }));
  }

  const candidates: Array<{ timeSec: number; shotNumber: number; positionLabel: 'start' | 'mid' | 'end'; priority: number }> = [];
  for (const shot of shots) {
    const mid = round2(Math.min(safeDuration - 0.04, Math.max(0, shot.startSec + shot.durationSec * 0.5)));
    candidates.push({ timeSec: mid, shotNumber: shot.shotNumber, positionLabel: 'mid', priority: 1 });

    const isFastBeat = shot.durationSec <= 1.6;
    const start = round2(Math.min(safeDuration - 0.04, Math.max(0, shot.startSec + Math.min(0.15, shot.durationSec * 0.14))));
    const end = round2(Math.min(safeDuration - 0.04, Math.max(0, shot.startSec + shot.durationSec * 0.86)));
    candidates.push({ timeSec: start, shotNumber: shot.shotNumber, positionLabel: 'start', priority: isFastBeat ? 2 : 3 });
    candidates.push({ timeSec: end, shotNumber: shot.shotNumber, positionLabel: 'end', priority: isFastBeat ? 2 : 4 });
  }

  candidates.sort((a, b) => a.priority - b.priority || a.timeSec - b.timeSec);
  const picked = candidates.slice(0, maxFrames).sort((a, b) => a.timeSec - b.timeSec);
  return picked.map(({ timeSec, shotNumber, positionLabel }) => ({ timeSec, shotNumber, positionLabel }));
}

function extractProbeSample(probeCtx: CanvasRenderingContext2D, video: HTMLVideoElement, timeSec: number): VideoFrameSample {
  probeCtx.drawImage(video, 0, 0, 8, 8);
  const px = probeCtx.getImageData(0, 0, 8, 8).data;
  const lumaGrid: number[] = [];
  // 12-bin RGB histogram (4 bins per channel), normalized to 0..100 total weight per channel
  const colorHist = new Array<number>(12).fill(0);
  const pixelCount = 64;

  for (let p = 0; p < px.length; p += 4) {
    const r = px[p];
    const g = px[p + 1];
    const b = px[p + 2];
    lumaGrid.push(0.299 * r + 0.587 * g + 0.114 * b);
    colorHist[Math.min(3, r >> 6)] += 100 / pixelCount;
    colorHist[4 + Math.min(3, g >> 6)] += 100 / pixelCount;
    colorHist[8 + Math.min(3, b >> 6)] += 100 / pixelCount;
  }

  // Edge-flux energy (average horizontal + vertical luma gradient on the 8x8 grid)
  let edgeSum = 0;
  let edgePairs = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const idx = y * 8 + x;
      if (x < 7) {
        edgeSum += Math.abs(lumaGrid[idx] - lumaGrid[idx + 1]);
        edgePairs += 1;
      }
      if (y < 7) {
        edgeSum += Math.abs(lumaGrid[idx] - lumaGrid[idx + 8]);
        edgePairs += 1;
      }
    }
  }
  const edgeFlux = edgePairs > 0 ? round2(edgeSum / edgePairs) : 0;

  return { timeSec, lumaGrid, colorHist, edgeFlux };
}

async function seekVideo(video: HTMLVideoElement, targetSec: number, rawDuration: number): Promise<void> {
  await new Promise<void>((resolve) => {
    let settled = false;
    const finishSeek = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', finishSeek);
      resolve();
    };
    video.addEventListener('seeked', finishSeek, { once: true });
    try {
      video.currentTime = Math.min(Math.max(0, rawDuration - 0.04), Math.max(0, targetSec));
    } catch {
      finishSeek();
    }
    window.setTimeout(finishSeek, 1200);
  });
}

/**
 * Extracts a high-DPI `480px`-wide tile Contact Sheet + adaptive luma/histogram/edge-flux
 * cut timings completely client-side so Vision AI can read small UI text & micro-tokens.
 */
export async function analyzeReferenceVideoFile(file: File): Promise<ReferenceVideoAnalysis> {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Timed out loading video metadata.')), 8000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Could not decode reference video file in this browser.'));
      };
    });

    const durationKnown = Number.isFinite(video.duration) && video.duration > 0;
    const rawDuration = durationKnown ? video.duration : 15;
    const durationSec = Math.min(60, Math.max(0.01, rawDuration));
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) throw new Error('Could not read video dimensions. Choose a different video or browser.');
    const inferredAspect = inferClosestAspectRatio(vw, vh);

    // Pass 1: Dense lightweight 8x8 probe pass (~0.35s step, capped at 32 frames) to catch rapid 0.45s cuts
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 8;
    probeCanvas.height = 8;
    const probeCtx = probeCanvas.getContext('2d');
    if (!probeCtx) throw new Error('Could not read reference frames in this browser. Choose a different browser.');

    const probeCount = Math.max(12, Math.min(32, Math.ceil(durationSec / 0.35)));
    const frameSamples: VideoFrameSample[] = [];
    for (let i = 0; i < probeCount; i++) {
      const t = round2((durationSec * (i + 0.3)) / probeCount);
      await seekVideo(video, t, rawDuration);
      frameSamples.push(extractProbeSample(probeCtx, video, t));
    }

    const detectedShots = segmentShotsFromLumaSamples(frameSamples, durationSec);
    const overallLuma =
      detectedShots.reduce((acc, s) => acc + s.avgLuma, 0) / Math.max(1, detectedShots.length);

    // Pass 2: High-DPI 480px contact sheet sampling start/mid/end on fast action beats
    const cols = 4;
    const rows = 3;
    const totalTiles = cols * rows;
    const thumbW = CONTACT_SHEET_THUMB_WIDTH;
    const thumbH = Math.max(270, Math.round(thumbW * (vh / vw)));

    const sheetCanvas = document.createElement('canvas');
    sheetCanvas.width = cols * thumbW;
    sheetCanvas.height = rows * thumbH;
    const sheetCtx = sheetCanvas.getContext('2d');
    if (!sheetCtx) throw new Error('Could not create reference frames in this browser. Choose a different browser.');
    sheetCtx.fillStyle = '#0B0D14';
    sheetCtx.fillRect(0, 0, sheetCanvas.width, sheetCanvas.height);

    const tileSamples = buildContactSheetSampleTimes(detectedShots, durationSec, totalTiles);
    for (let i = 0; i < tileSamples.length; i++) {
      const tile = tileSamples[i];
      await seekVideo(video, tile.timeSec, rawDuration);

      const col = i % cols;
      const row = Math.floor(i / cols);
      const dx = col * thumbW;
      const dy = row * thumbH;
      sheetCtx.drawImage(video, dx, dy, thumbW, thumbH);

      // Burn crisp timestamp + shot badge for Vision AI readability
      sheetCtx.fillStyle = 'rgba(9, 11, 18, 0.84)';
      sheetCtx.fillRect(dx + 8, dy + 8, 138, 26);
      sheetCtx.fillStyle = '#FFFFFF';
      sheetCtx.font = 'bold 14px monospace';
      sheetCtx.fillText(`S${tile.shotNumber} · ${tile.timeSec.toFixed(2)}s (${tile.positionLabel})`, dx + 14, dy + 25);
    }

    const contactSheetDataUrl = sheetCanvas.toDataURL('image/jpeg', 0.82);

    return {
      fileName: file.name,
      durationSec: round2(durationSec),
      ...(durationKnown ? { sourceDurationSec: round2(rawDuration) } : {}),
      width: vw,
      height: vh,
      inferredAspect,
      isDarkMood: overallLuma < 118,
      contactSheetDataUrl,
      contactSheetThumbWidth: thumbW,
      detectedShots,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Builds an explicit Vision Decomposition prompt for Co-Director when cloning a reference `.mp4`.
 */
export function buildReferenceCloneDecompositionPrompt(
  analysis: ReferenceVideoAnalysis,
  options?: { visionEnabled?: boolean; customTopic?: string }
): string {
  const visionEnabled = options?.visionEnabled ?? true;
  const topicNote = options?.customTopic?.trim()
    ? `Target topic/brand adaptation: ${options.customTopic.trim()}.`
    : `Reference file: ${analysis.fileName}.`;

  const shotLines = analysis.detectedShots.map((shot) => {
    const moodLabel = (shot.mood ?? (shot.avgLuma < 118 ? 'dark' : 'light')).toUpperCase();
    return `- Shot ${shot.shotNumber}: ${shot.startSec}s–${shot.endSec}s (${shot.durationSec}s · ${moodLabel} mood, avgLuma ${shot.avgLuma})`;
  });

  if (!visionEnabled) return [
    `Analyze pacing only for this reference video (${analysis.durationSec}s, ${analysis.inferredAspect}). Do not claim visual observations or invent objects, copy, camera moves, or a visual plan.`,
    topicNote,
    'Candidate timing windows (not confirmed cuts):',
    ...shotLines,
  ].join('\n');

  return [
    `Decompose the structure, pacing, and visible craft of this reference video (${analysis.durationSec}s, ${analysis.inferredAspect}, overall ${analysis.isDarkMood ? 'dark' : 'light'} mood, ${analysis.detectedShots.length} candidate shot${analysis.detectedShots.length === 1 ? '' : 's'}). Do not invent objects or text that are not visible; mark unreadable details as unknown.`,
    topicNote,
    'Candidate cut windows (review before building):',
    ...shotLines,
    'Required decomposition specs:',
    '1. Per-shot background color & mood switches: use `backgroundOverride` (`enabled: true`, `stageMood`, `family`, `preset`, optional `customBgColor: "#RRGGBB"` for solid) whenever a shot shifts surface luminance, palette, or mood.',
    visionEnabled
      ? `2. Exact on-screen copy: read the attached high-DPI (${analysis.contactSheetThumbWidth ?? CONTACT_SHEET_THUMB_WIDTH}px tile) contact sheet verbatim to transcribe headlines, micro-labels, pills, and UI tokens for every shot.`
      : '2. On-screen copy: no vision image is attached — use honest, neutral editable placeholder labels (`Shot 1 — Opening Hook`, `Shot 2 — Feature Beat`, etc.) and do not claim visual observations beyond the measured cut timings.',
    '3. Proportional Media Slots: for every screen capture, product photo, or video insert in a shot, author a replaceable media slot (`isReplaceableSlot: true`) with realistic `widthPct` matching the reference framing.',
    '4. Camera & rack-blur transitions: match camera framing, push/pull/tilt motion, rack-blur cues (`dof`, `focusDistance`), and cut transitions (`transitionOut`).',
    '5. Matching Taste Skill: align palette, font pairing, and motion DNA with the closest Taste Skill for this aesthetic.',
  ].join('\n');
}

/**
 * Offline / keyless fallback storyboard generator using honest, neutral editable placeholders.
 */
export function buildStoryboardFromReferenceAnalysis(
  analysis: ReferenceVideoAnalysis,
  customTopic?: string
): string {
  const topic = customTopic?.trim() || `Reference Pacing · ${analysis.fileName.replace(/\.[^.]+$/, '')}`;
  const renderMode = analysis.isDarkMood ? 'hybridCinema' : '2.5dSpatial';
  const roles = ['hook', 'premise', 'mechanism', 'consequence', 'rule', 'cta'];
  const cams = ['heroTiltReveal', 'isometricLeft', 'gentleDrift', 'dutchEditorial', 'isometricRight', 'frontClean'];
  const morphs = ['floodShapeMorph', 'magicMoveMorph', 'whipPanDirectional', 'irisOriginReveal', 'softScaleThrough', 'End hold'];

  const lines = analysis.detectedShots.map((shot, idx) => {
    const isLast = idx === analysis.detectedShots.length - 1;
    const role = isLast ? 'cta' : roles[idx % (roles.length - 1)];
    const headline =
      idx === 0
        ? 'Shot 1 — Opening Hook'
        : isLast && analysis.detectedShots.length > 1
        ? `Shot ${shot.shotNumber} — Closing Beat`
        : `Shot ${shot.shotNumber} — Feature Beat`;
    const vo =
      idx === 0
        ? 'Editable placeholder — connect Vision AI for exact on-screen copy extraction.'
        : `Editable placeholder (${shot.startSec}s–${shot.endSec}s). Connect Vision AI for exact copy extraction.`;
    const move = `${cams[idx % cams.length]} · ${shot.durationSec}s cut window (${shot.mood ?? (shot.avgLuma < 118 ? 'dark' : 'light')} mood)`;
    return `s${idx + 1} = BeatRow(${idx + 1}, ${JSON.stringify(role)}, ${
      shot.durationSec
    }, ${JSON.stringify(headline)}, ${JSON.stringify(vo)}, ${JSON.stringify(move)}, ${JSON.stringify(
      morphs[idx % morphs.length]
    )})`;
  });

  const refs = analysis.detectedShots.map((_, i) => `s${i + 1}`).join(', ');
  lines.push(
    `root = StoryboardBlueprint(${JSON.stringify(topic.slice(0, 56))}, ${JSON.stringify(
      analysis.inferredAspect
    )}, ${JSON.stringify(renderMode)}, ${analysis.durationSec}, [${refs}])`
  );
  return lines.join('\n');
}
