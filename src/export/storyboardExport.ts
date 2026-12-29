import JSZip from 'jszip';
import { ensureDocTypeFontsLoaded } from '../fonts/fontRegistry';
import { isSettleSwarmLayer, prepareSettleBake } from '../stage/three/physicsSettle3d';
import { takeWasmFallbackWarnings } from '../stage/three/wasmFallback';
import { preloadUserGlb } from '../stage/three/uploadedGlb';
import { preloadParametricScripts } from '../parametric/sceneBridge';
import {
  normalizeMotionDoc,
  resolvePixelDimensions,
  type BeatNode,
  type MotionDoc,
  type ResolutionTier,
} from '../types/motionDoc';
import {
  OffscreenThreeExportRig,
  preloadDocImages,
  renderMotionDocSubframeToCtx,
  triggerBlobDownload,
} from './videoExportEngine';
// v0.14.29 §2: Storyboard PNG previously rendered the RAW doc (only
// `normalizeMotionDoc`) — Zod-defaulted purple cubes, invisible 2D pack
// placeholders, no `[missing pack]` labels. Every entrypoint below now
// routes through the same `hydrateDocForRender` pass as Stage/MP4.
import { hydrateDocForRender } from '../packs/hydrateDocument';
import { lintDocActorCollisions } from '../stage/three/actorCollision3d';
import { getInstalledPackRegistry, getPackBinaries } from '../packs/packStore';

/** Normalize + hydrate (the exact render-doc preparation Stage/MP4 use). */
/**
 * v0.15.02: actor-collision pre-flight over the hydrated storyboard doc
 * (prepareStoryboardDoc already resolved Pack assetRefs) — surfaces Pack
 * collider contacts in the export warnings instead of dropping them.
 */
function actorCollisionWarnings(doc: MotionDoc): string[] {
  const hits = lintDocActorCollisions(doc);
  if (!hits.length) return [];
  const out = [
    `Actor collisions: ${hits.length} contact(s) pre-flighted against hydrated geometry (full entries in Project JSON diagnostics.actorCollisions[]).`,
  ];
  for (const hit of hits.slice(0, 5)) {
    out.push(`  actor ${hit.layerId} (beat ${hit.beatId}) ${hit.modeApplied} vs ${hit.obstaclePartId ?? hit.obstacleLayerId ?? 'obstacle'}${hit.penetrationM > 0 ? ` penetration ${hit.penetrationM.toFixed(3)} m` : ''}`);
  }
  return out;
}

function prepareStoryboardDoc(rawDoc: MotionDoc): MotionDoc {
  return hydrateDocForRender(normalizeMotionDoc(rawDoc), getInstalledPackRegistry(), {
    binariesForPack: getPackBinaries,
  }).doc;
}

export type StoryboardDensity = '1-frame' | '3-frame';

export interface StoryboardRenderedFrame {
  beatId: string;
  beatIndex: number;
  role: string;
  durationSec: number;
  progress: number;
  timeSec: number;
  label: string;
  dataUrl: string;
  width: number;
  height: number;
}

export interface StoryboardBeatColumn {
  beatId: string;
  beatIndex: number;
  role: string;
  durationSec: number;
  transitionOut: string;
  scriptLine: string;
  subLabel: string;
  frames: StoryboardRenderedFrame[];
}

export interface BeatSlideItem {
  beatId: string;
  beatIndex: number;
  role: string;
  filename: string;
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
}

export interface BeatSlidesExportResult {
  ok: boolean;
  slideCount: number;
  filename: string;
  blob: Blob;
  mimeType: 'image/png' | 'application/zip';
  slides: BeatSlideItem[];
  elapsedMs: number;
  /** v0.12.12 Part 1.1: non-fatal WASM fallback notices (splat/physics) from this render. */
  warnings?: string[];
}

export interface StoryboardSheetExportResult {
  ok: boolean;
  filename: string;
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
  beatCount: number;
  framesPerBeat: number;
  elapsedMs: number;
  /** v0.12.12 Part 1.1: non-fatal WASM fallback notices (splat/physics) from this render. */
  warnings?: string[];
}

function slugifyTitle(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'm2m-film'
  );
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function extractBeatHeadline(beat: BeatNode): string {
  if (beat.voiceoverLine?.trim()) {
    return beat.voiceoverLine.trim();
  }
  // v0.15.0 (§A.3): with no authored headline, the beat's displayName wins
  // over the first text layer — expanded component badges (e.g. a HUD text)
  // must never hijack the storyboard card header.
  if (!beat.headline?.trim() && beat.displayName?.trim()) {
    return beat.displayName.trim();
  }
  const textLayer = beat.layers.find(
    (l) => l.kind === 'text' && typeof l.text === 'string' && l.text.trim().length > 0
  );
  if (textLayer?.text) {
    return textLayer.text.replace(/[*~/[\]]/g, '').trim();
  }
  const metricLayer = beat.layers.find((l) => l.kind === 'metric' && l.metricValue);
  if (metricLayer) {
    return `${metricLayer.metricValue} ${metricLayer.metricLabel ?? ''}`.trim();
  }
  return beat.headline?.trim() || `${beat.role.toUpperCase()} beat`;
}

function extractBeatSubLabel(beat: BeatNode): string {
  const parts: string[] = [];
  parts.push(`${beat.layers.length} layer${beat.layers.length === 1 ? '' : 's'}`);
  if (beat.transitionOut) {
    parts.push(`→ ${beat.transitionOut}`);
  }
  if (beat.camera?.move && beat.camera.move !== 'static') {
    parts.push(`cam: ${beat.camera.move}`);
  }
  return parts.join(' · ');
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType = 'image/png', quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode canvas image.'));
      },
      mimeType,
      quality
    );
  });
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function prepareRenderResources(doc: MotionDoc, width: number, height: number) {
  await Promise.all(
    doc.beats
      .flatMap((b) => b.layers)
      .filter((l) => l.assembly3d === 'CustomGlb' && l.glbDataUrl)
      .map((l) => preloadUserGlb(l.glbDataUrl!))
  );
  await preloadParametricScripts(doc); // v0.14.6: settle every script before Frame 0
  await Promise.all(
    doc.beats
      .flatMap((b) => b.layers)
      .filter(isSettleSwarmLayer)
      .map((l) => prepareSettleBake(l.particleCount, l.vectorSeed || 1))
  );
  await ensureDocTypeFontsLoaded(doc);
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const images = await preloadDocImages(doc);
  const needs3D =
    doc.background.family === 'threeWorld' ||
    Boolean(doc.background.splatBackground) ||
    doc.background.envPreset === 'physicalSky' ||
    doc.beats.some((beat) => beat.backgroundOverride?.enabled && beat.backgroundOverride.envPreset === 'physicalSky') ||
    doc.beats.some((b) =>
      b.layers.some(
        (l) => l.kind === 'model3d' || (l.kind === 'rig_anchor' && l.rig?.dimension === '3d')
      )
    );
  const rig = needs3D && typeof document !== 'undefined' ? new OffscreenThreeExportRig(width, height) : null;
  if (rig && !rig.available) {
    rig.dispose();
    return { images, rig: null };
  }
  // v0.12.12 Part 1.1: Storyboard PNG attaches the splat pass through the same
  // safe WASM boundary as Stage/MP4 (blocked WebAssembly degrades, never crashes).
  if (rig) await rig.attachSplatBackground(doc);
  return { images, rig };
}

/**
 * Renders 1 PNG slide per Beat (1 beat -> 1 PNG, N beats -> ZIP of N PNGs + individual blobs).
 */
export async function exportBeatSlidesDeliverable(
  rawDoc: MotionDoc,
  options?: {
    resolutionTier?: ResolutionTier;
    frameProgress?: number;
    signal?: AbortSignal;
    onProgress?: (percent: number, message: string) => void;
  }
): Promise<BeatSlidesExportResult> {
  const startedAt = performance.now();
  const doc = prepareStoryboardDoc(rawDoc);
  const tier = options?.resolutionTier ?? doc.format.resolutionTier ?? '1080p';
  const progress = Math.max(0.05, Math.min(0.98, options?.frameProgress ?? 0.72));
  const dims = resolvePixelDimensions(doc.format.aspectRatio, tier);
  const slug = slugifyTitle(doc.title);

  options?.onProgress?.(4, 'Preparing fonts & media…');
  const { images, rig } = await prepareRenderResources(doc, dims.width, dims.height);

  try {
    const canvas = document.createElement('canvas');
    canvas.width = dims.width;
    canvas.height = dims.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable for slide export.');

    const slides: BeatSlideItem[] = [];
    let elapsedOffset = 0;

    for (let i = 0; i < doc.beats.length; i++) {
      if (options?.signal?.aborted) {
        throw new Error('Slide export cancelled.');
      }
      const beat = doc.beats[i];
      const timeSec = elapsedOffset + beat.durationSec * progress;
      elapsedOffset += beat.durationSec;

      options?.onProgress?.(
        Math.round(10 + ((i + 0.5) / Math.max(1, doc.beats.length)) * 80),
        `Rendering slide ${i + 1} of ${doc.beats.length} (${beat.role})…`
      );

      renderMotionDocSubframeToCtx({
        ctx,
        doc,
        timeSec,
        width: dims.width,
        height: dims.height,
        threeRig: rig,
        loadedImages: images,
      });

      const blob = await canvasToBlob(canvas, 'image/png');
      const dataUrl = canvas.toDataURL('image/png');
      const roleSlug = beat.role.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const filename = `${slug}-slide-${pad2(i + 1)}-${roleSlug}.png`;

      slides.push({
        beatId: beat.id,
        beatIndex: i,
        role: beat.role,
        filename,
        blob,
        dataUrl,
        width: dims.width,
        height: dims.height,
      });
      await yieldFrame();
    }

    if (slides.length === 1) {
      options?.onProgress?.(100, 'Slide PNG ready.');
      return {
        ok: true,
        slideCount: 1,
        filename: slides[0].filename,
        blob: slides[0].blob,
        mimeType: 'image/png',
        slides,
        elapsedMs: Math.round(performance.now() - startedAt),
        warnings: [...actorCollisionWarnings(doc), ...takeWasmFallbackWarnings()],
      };
    }

    options?.onProgress?.(94, `Packaging ${slides.length} slides into ZIP…`);
    const zip = new JSZip();
    for (const slide of slides) {
      zip.file(slide.filename, slide.blob);
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    options?.onProgress?.(100, `${slides.length} beat slides ready.`);

    return {
      ok: true,
      slideCount: slides.length,
      filename: `${slug}-slides-${slides.length}beats.zip`,
      blob: zipBlob,
      mimeType: 'application/zip',
      slides,
      elapsedMs: Math.round(performance.now() - startedAt),
      warnings: [...actorCollisionWarnings(doc), ...takeWasmFallbackWarnings()],
    };
  } finally {
    rig?.dispose();
  }
}

/**
 * Triggers individual browser downloads for every rendered Beat slide PNG.
 */
export async function downloadIndividualBeatSlides(slides: BeatSlideItem[]): Promise<void> {
  for (let i = 0; i < slides.length; i++) {
    triggerBlobDownload(slides[i].filename, slides[i].blob);
    if (i < slides.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 160));
    }
  }
}

/**
 * Renders live thumbnail columns for the interactive Storyboard View (and Storyboard PNG compositor).
 */
export async function renderStoryboardColumns(
  rawDoc: MotionDoc,
  options?: {
    density?: StoryboardDensity;
    maxThumbEdge?: number;
    signal?: AbortSignal;
    onProgress?: (percent: number, message: string) => void;
  }
): Promise<StoryboardBeatColumn[]> {
  const doc = prepareStoryboardDoc(rawDoc);
  const density: StoryboardDensity = options?.density ?? '3-frame';
  const progressStops =
    density === '1-frame'
      ? [{ p: 0.72, label: 'Settled' }]
      : [
          { p: 0.18, label: 'Intro' },
          { p: 0.55, label: 'Mid' },
          { p: 0.88, label: 'Settled' },
        ];

  const baseDims = resolvePixelDimensions(doc.format.aspectRatio, '1080p');
  const maxEdge = options?.maxThumbEdge ?? 420;
  const scale = maxEdge / Math.max(baseDims.width, baseDims.height);
  const width = Math.max(120, Math.round(baseDims.width * scale));
  const height = Math.max(120, Math.round(baseDims.height * scale));

  options?.onProgress?.(5, 'Preparing storyboard renderer…');
  const { images, rig } = await prepareRenderResources(doc, width, height);

  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable for storyboard.');

    const columns: StoryboardBeatColumn[] = [];
    let elapsedOffset = 0;
    const totalJobs = Math.max(1, doc.beats.length * progressStops.length);
    let doneJobs = 0;

    for (let i = 0; i < doc.beats.length; i++) {
      const beat = doc.beats[i];
      const frames: StoryboardRenderedFrame[] = [];

      for (const stop of progressStops) {
        if (options?.signal?.aborted) {
          throw new Error('Storyboard render cancelled.');
        }
        const timeSec = elapsedOffset + beat.durationSec * stop.p;
        renderMotionDocSubframeToCtx({
          ctx,
          doc,
          timeSec,
          width,
          height,
          threeRig: rig,
          loadedImages: images,
        });
        const dataUrl = canvas.toDataURL('image/png');
        frames.push({
          beatId: beat.id,
          beatIndex: i,
          role: beat.role,
          durationSec: beat.durationSec,
          progress: stop.p,
          timeSec,
          label: stop.label,
          dataUrl,
          width,
          height,
        });
        doneJobs++;
        options?.onProgress?.(
          Math.round(8 + (doneJobs / totalJobs) * 84),
          `Rendering Beat ${i + 1}/${doc.beats.length} (${stop.label})…`
        );
        await yieldFrame();
      }

      elapsedOffset += beat.durationSec;
      columns.push({
        beatId: beat.id,
        beatIndex: i,
        role: beat.role,
        durationSec: beat.durationSec,
        transitionOut: beat.transitionOut ?? 'cut',
        scriptLine: extractBeatHeadline(beat),
        subLabel: extractBeatSubLabel(beat),
        frames,
      });
    }

    options?.onProgress?.(100, 'Storyboard ready.');
    return columns;
  } finally {
    rig?.dispose();
  }
}

function loadImgFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load storyboard frame image.'));
    img.src = dataUrl;
  });
}

function drawTruncatedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number
): void {
  if (ctx.measureText(text).width <= maxWidth) {
    ctx.fillText(text, x, y);
    return;
  }
  let out = text;
  while (out.length > 3 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  ctx.fillText(`${out}…`, x, y);
}

/**
 * Composites a single high-res Studio Storyboard Sheet PNG (Allo-style multi-column layout).
 */
export async function exportStoryboardSheetPng(
  rawDoc: MotionDoc,
  options?: {
    density?: StoryboardDensity;
    columns?: StoryboardBeatColumn[];
    signal?: AbortSignal;
    onProgress?: (percent: number, message: string) => void;
  }
): Promise<StoryboardSheetExportResult> {
  const startedAt = performance.now();
  const doc = prepareStoryboardDoc(rawDoc);
  const density: StoryboardDensity = options?.density ?? '3-frame';
  const columns =
    options?.columns ??
    (await renderStoryboardColumns(doc, {
      density,
      maxThumbEdge: 460,
      signal: options?.signal,
      onProgress: (pct, msg) => options?.onProgress?.(Math.round(pct * 0.88), msg),
    }));

  if (columns.length === 0) {
    throw new Error('Cannot export storyboard for an empty project.');
  }

  options?.onProgress?.(92, 'Compositing Storyboard Sheet PNG…');

  const sampleFrame = columns[0].frames[0];
  const frameW = sampleFrame.width;
  const frameH = sampleFrame.height;
  const framesPerBeat = columns[0].frames.length;

  const maxColsPerRow = Math.min(columns.length, 6);
  const rowCount = Math.ceil(columns.length / maxColsPerRow);

  const outerPad = 56;
  const topBannerH = 62;
  const colGap = 20;
  const rowGap = 44;
  const scriptBarH = 34;
  const subBarH = 26;
  const frameGap = 12;

  const colBlockH = scriptBarH + 4 + subBarH + 10 + framesPerBeat * frameH + (framesPerBeat - 1) * frameGap;
  const sheetW = outerPad * 2 + maxColsPerRow * frameW + (maxColsPerRow - 1) * colGap;
  const sheetH = outerPad * 2 + topBannerH + rowCount * colBlockH + (rowCount - 1) * rowGap;

  const canvas = document.createElement('canvas');
  canvas.width = sheetW;
  canvas.height = sheetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Storyboard compositor canvas unavailable.');

  // Studio dark mat background
  ctx.fillStyle = '#2B2B2E';
  ctx.fillRect(0, 0, sheetW, sheetH);

  // Top title banner
  const totalSec = doc.beats.reduce((sum, b) => sum + b.durationSec, 0);
  ctx.fillStyle = '#F5F5F7';
  ctx.textBaseline = 'middle';
  /* v0.16.0 (A.5): the banner title must never clip — shrink first (at most
     22%, floor 14px), then wrap to two measured lines, then ellipsis. */
  const bannerFont = (px: number) => `700 ${px}px system-ui, -apple-system, Segoe UI, sans-serif`;
  const titleText = doc.title || 'Untitled Storyboard';
  const titleAvailW = Math.max(48, sheetW - outerPad * 2);
  let titlePx = 22;
  ctx.font = bannerFont(titlePx);
  if (ctx.measureText(titleText).width > titleAvailW) {
    titlePx = Math.max(14, 22 * 0.78, (22 * titleAvailW) / Math.max(1, ctx.measureText(titleText).width));
    ctx.font = bannerFont(titlePx);
  }
  if (ctx.measureText(titleText).width <= titleAvailW) {
    ctx.fillText(titleText, outerPad, outerPad + 16);
  } else {
    const words = titleText.split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
      const trial = current ? `${current} ${word}` : word;
      if (ctx.measureText(trial).width <= titleAvailW || !current) current = trial;
      else {
        lines.push(current);
        current = word;
      }
      if (lines.length === 2) break;
    }
    if (current && lines.length < 2) lines.push(current);
    if (lines.length === 2) {
      const shown = lines.join(' ');
      const rest = titleText.startsWith(shown) ? titleText.slice(shown.length).trim() : '';
      if (rest) {
        let clipped = lines[1];
        while (clipped && ctx.measureText(`${clipped}…`).width > titleAvailW) clipped = clipped.slice(0, -1).trimEnd();
        lines[1] = clipped ? `${clipped}…` : '…';
      }
    } else if (lines.length === 1 && ctx.measureText(lines[0]).width > titleAvailW) {
      let clipped = lines[0];
      while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > titleAvailW) clipped = clipped.slice(0, -1);
      lines[0] = `${clipped}…`;
    }
    ctx.fillText(lines[0] ?? '', outerPad, outerPad + 8);
    if (lines[1]) ctx.fillText(lines[1], outerPad, outerPad + 25);
  }

  ctx.fillStyle = '#A1A1AA';
  ctx.font = '500 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  const metaText = `${doc.beats.length} BEATS · ${doc.format.aspectRatio} · ${totalSec.toFixed(1)}s · ${
    framesPerBeat === 1 ? 'SLIDE OVERVIEW' : `${framesPerBeat} FRAMES / BEAT`
  }`;
  ctx.fillText(metaText, outerPad, outerPad + 40);

  // Draw beat columns
  for (let idx = 0; idx < columns.length; idx++) {
    const col = columns[idx];
    const rowIdx = Math.floor(idx / maxColsPerRow);
    const colIdx = idx % maxColsPerRow;
    const x = outerPad + colIdx * (frameW + colGap);
    const y = outerPad + topBannerH + rowIdx * (colBlockH + rowGap);

    // Light Script Header Strip (Allo storyboard style)
    ctx.fillStyle = '#F7F7F8';
    ctx.fillRect(x, y, frameW, scriptBarH);

    ctx.fillStyle = '#6B7280';
    ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';
    const beatTag = `${pad2(col.beatIndex + 1)} · ${col.role.toUpperCase()}`;
    ctx.fillText(beatTag, x + 10, y + scriptBarH / 2);

    const tagW = ctx.measureText(beatTag).width + 18;
    ctx.fillStyle = '#111827';
    ctx.font = '600 11.5px system-ui, -apple-system, Segoe UI, sans-serif';
    drawTruncatedText(ctx, col.scriptLine, x + 10 + tagW, y + scriptBarH / 2, frameW - tagW - 20);

    // Dark Sub-Header Strip
    const subY = y + scriptBarH + 4;
    ctx.fillStyle = '#111114';
    ctx.fillRect(x, subY, frameW, subBarH);

    ctx.fillStyle = '#A1A1AA';
    ctx.font = '500 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    drawTruncatedText(
      ctx,
      `${col.durationSec.toFixed(1)}s · ${col.subLabel}`,
      x + 10,
      subY + subBarH / 2,
      frameW - 20
    );

    // Stacked beat frames
    let frameY = subY + subBarH + 10;
    for (const frame of col.frames) {
      const img = await loadImgFromDataUrl(frame.dataUrl);
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 4;
      ctx.drawImage(img, x, frameY, frameW, frameH);
      ctx.restore();

      // Subtle frame hairline
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, frameY + 0.5, frameW - 1, frameH - 1);

      // Small corner time pill when multi-frame
      if (framesPerBeat > 1) {
        const pillText = `${frame.label} · ${frame.timeSec.toFixed(1)}s`;
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        const pillW = ctx.measureText(pillText).width + 12;
        ctx.fillStyle = 'rgba(15, 15, 18, 0.72)';
        ctx.fillRect(x + 8, frameY + frameH - 22, pillW, 16);
        ctx.fillStyle = '#E4E4E7';
        ctx.fillText(pillText, x + 14, frameY + frameH - 14);
      }

      frameY += frameH + frameGap;
    }
  }

  const blob = await canvasToBlob(canvas, 'image/png');
  const dataUrl = canvas.toDataURL('image/png');
  const slug = slugifyTitle(doc.title);

  options?.onProgress?.(100, 'Storyboard PNG ready.');

  return {
    ok: true,
    filename: `${slug}-storyboard-${density}.png`,
    blob,
    dataUrl,
    width: sheetW,
    height: sheetH,
    beatCount: columns.length,
    framesPerBeat,
    elapsedMs: Math.round(performance.now() - startedAt),
    warnings: [...actorCollisionWarnings(doc), ...takeWasmFallbackWarnings()],
  };
}
