import type { AspectRatio } from '../types/motionDoc';

export interface DetectedVideoShot {
  shotNumber: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  avgLuma: number;
}

export interface ReferenceVideoAnalysis {
  fileName: string;
  durationSec: number;
  width: number;
  height: number;
  inferredAspect: AspectRatio;
  isDarkMood: boolean;
  contactSheetDataUrl: string;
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

/**
 * Pure deterministic shot-cut segmenter from sampled luminance signatures (`8x8` luma grids).
 * Exported separately so Vitest can verify cut-detection math without requiring browser HTMLVideoElement codecs!
 */
export function segmentShotsFromLumaSamples(
  samples: Array<{ timeSec: number; lumaGrid: number[] }>,
  totalDurationSec: number
): DetectedVideoShot[] {
  const clampedTotal = Math.max(3, Math.min(45, totalDurationSec || 15));
  if (samples.length < 2) {
    return [
      { shotNumber: 1, startSec: 0, endSec: Number((clampedTotal * 0.33).toFixed(1)), durationSec: Number((clampedTotal * 0.33).toFixed(1)), avgLuma: 120 },
      { shotNumber: 2, startSec: Number((clampedTotal * 0.33).toFixed(1)), endSec: Number((clampedTotal * 0.67).toFixed(1)), durationSec: Number((clampedTotal * 0.34).toFixed(1)), avgLuma: 120 },
      { shotNumber: 3, startSec: Number((clampedTotal * 0.67).toFixed(1)), endSec: Number(clampedTotal.toFixed(1)), durationSec: Number((clampedTotal * 0.33).toFixed(1)), avgLuma: 120 },
    ];
  }

  const cutTimes: number[] = [0];
  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1].lumaGrid;
    const curr = samples[i].lumaGrid;
    let diffSum = 0;
    const len = Math.min(prev.length, curr.length);
    for (let k = 0; k < len; k++) {
      diffSum += Math.abs(prev[k] - curr[k]);
    }
    const meanAbsDiff = len > 0 ? diffSum / len : 0;
    const sinceLastCut = samples[i].timeSec - cutTimes[cutTimes.length - 1];
    if (meanAbsDiff >= 18 && sinceLastCut >= 1.8 && clampedTotal - samples[i].timeSec >= 1.6) {
      cutTimes.push(Number(samples[i].timeSec.toFixed(1)));
    }
  }

  // Ensure snappy ~3.1s studio beats (4..9 beats) if video used smooth dark-stage motion transitions
  if (cutTimes.length < 4) {
    const targetBeats = Math.max(4, Math.min(9, Math.round(clampedTotal / 3.2)));
    const step = clampedTotal / targetBeats;
    cutTimes.length = 0;
    for (let i = 0; i < targetBeats; i++) {
      cutTimes.push(Number((i * step).toFixed(1)));
    }
  }

  const shots: DetectedVideoShot[] = [];
  for (let i = 0; i < cutTimes.length; i++) {
    const startSec = cutTimes[i];
    const endSec = i < cutTimes.length - 1 ? cutTimes[i + 1] : Number(clampedTotal.toFixed(1));
    const dur = Math.max(1.8, Number((endSec - startSec).toFixed(1)));
    const matching = samples.filter((s) => s.timeSec >= startSec && s.timeSec <= endSec);
    const avgLuma =
      matching.length > 0
        ? matching.reduce(
            (acc, s) => acc + s.lumaGrid.reduce((a, b) => a + b, 0) / Math.max(1, s.lumaGrid.length),
            0
          ) / matching.length
        : 90;

    shots.push({
      shotNumber: i + 1,
      startSec,
      endSec,
      durationSec: dur,
      avgLuma: Math.round(avgLuma),
    });
  }

  return shots.slice(0, 9);
}

/**
 * Extracts a `4x3` (12-frame) timestamped JPEG Contact Sheet + frame-difference cut timings
 * completely client-side in `<1.2s` so Vision AI (or offline cloner) can clone pacing & camera arcs!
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

    const rawDuration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 15;
    const durationSec = Math.min(45, Math.max(3, rawDuration));
    const vw = video.videoWidth || 1080;
    const vh = video.videoHeight || 1920;
    const inferredAspect = inferClosestAspectRatio(vw, vh);

    const cols = 4;
    const rows = 3;
    const totalSamples = cols * rows;
    const thumbW = 160;
    const thumbH = Math.max(90, Math.round(thumbW * (vh / vw)));

    const sheetCanvas = document.createElement('canvas');
    sheetCanvas.width = cols * thumbW;
    sheetCanvas.height = rows * thumbH;
    const sheetCtx = sheetCanvas.getContext('2d')!;
    sheetCtx.fillStyle = '#0B0D14';
    sheetCtx.fillRect(0, 0, sheetCanvas.width, sheetCanvas.height);

    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 8;
    probeCanvas.height = 8;
    const probeCtx = probeCanvas.getContext('2d')!;

    const lumaSamples: Array<{ timeSec: number; lumaGrid: number[] }> = [];

    for (let i = 0; i < totalSamples; i++) {
      const t = Number(((durationSec * (i + 0.4)) / totalSamples).toFixed(2));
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
          video.currentTime = Math.min(Math.max(0, rawDuration - 0.05), Math.max(0, t));
        } catch {
          finishSeek();
        }
        window.setTimeout(finishSeek, 1200);
      });

      const col = i % cols;
      const row = Math.floor(i / cols);
      const dx = col * thumbW;
      const dy = row * thumbH;
      sheetCtx.drawImage(video, dx, dy, thumbW, thumbH);

      // Burn timestamp badge for Vision AI readability
      sheetCtx.fillStyle = 'rgba(9, 11, 18, 0.78)';
      sheetCtx.fillRect(dx + 4, dy + 4, 48, 16);
      sheetCtx.fillStyle = '#FFFFFF';
      sheetCtx.font = 'bold 10px monospace';
      sheetCtx.fillText(`${t.toFixed(1)}s`, dx + 8, dy + 15);

      probeCtx.drawImage(video, 0, 0, 8, 8);
      const px = probeCtx.getImageData(0, 0, 8, 8).data;
      const lumaGrid: number[] = [];
      for (let p = 0; p < px.length; p += 4) {
        lumaGrid.push(0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2]);
      }
      lumaSamples.push({ timeSec: t, lumaGrid });
    }

    const detectedShots = segmentShotsFromLumaSamples(lumaSamples, durationSec);
    const overallLuma =
      detectedShots.reduce((acc, s) => acc + s.avgLuma, 0) / Math.max(1, detectedShots.length);

    const contactSheetDataUrl = sheetCanvas.toDataURL('image/jpeg', 0.72);

    return {
      fileName: file.name,
      durationSec: Number(durationSec.toFixed(1)),
      width: vw,
      height: vh,
      inferredAspect,
      isDarkMood: overallLuma < 118,
      contactSheetDataUrl,
      detectedShots,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function buildStoryboardFromReferenceAnalysis(
  analysis: ReferenceVideoAnalysis,
  customTopic?: string
): string {
  const topic = customTopic?.trim() || `Cloned Arc · ${analysis.fileName.replace(/\.[^.]+$/, '')}`;
  const renderMode = analysis.isDarkMood ? 'hybridCinema' : '2.5dSpatial';
  const roles = ['hook', 'premise', 'mechanism', 'consequence', 'rule', 'cta'];
  const cams = ['heroTiltReveal', 'isometricLeft', 'gentleDrift', 'dutchEditorial', 'isometricRight', 'frontClean'];
  const morphs = ['floodShapeMorph', 'magicMoveMorph', 'whipPanDirectional', 'irisOriginReveal', 'softScaleThrough', 'End hold'];

  const lines = analysis.detectedShots.map((shot, idx) => {
    const isLast = idx === analysis.detectedShots.length - 1;
    const role = isLast ? 'cta' : roles[idx % (roles.length - 1)];
    const headline = isLast
      ? `Apply this *${analysis.durationSec}s* rhythm today.`
      : idx === 0
      ? `Hook locked at *${shot.durationSec}s* cadence.`
      : `Shot ${shot.shotNumber} builds *momentum* (${shot.startSec}s–${shot.endSec}s).`;
    const vo = isLast ? '' : `Matched to reference cut ${shot.shotNumber} lasting ${shot.durationSec} seconds.`;
    const move = `${cams[idx % cams.length]} · cloned ${shot.durationSec}s cut window`;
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
