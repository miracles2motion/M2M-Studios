import { estimateLayerBoxPct } from '../ops/lintMotionDoc';
import { resolveAccessibleStagePalette } from './stageContrast';
import { resolvePixelDimensions, type MotionDoc } from '../types/motionDoc';
import { paintVectorCanvas } from '../vector/vectorRendering';
import { parseVectorViewBox } from '../vector/pathEditing';
import { resolveVectorSymbol } from '../vector/vectorScene';

const rejectedVisionEndpoints = new Set<string>();

/**
 * Records a provider+model endpoint that rejected multimodal `image_url` payloads
 * (HTTP 400 / 415 / 422) so subsequent turns automatically use text-only mode
 * with zero latency penalty.
 */
export function markEndpointTextOnly(providerId: string, modelId: string): void {
  rejectedVisionEndpoints.add(`${providerId}::${modelId}`.toLowerCase());
}

/**
 * Heuristic detector for vision-capable multimodal LLMs across OpenAI, Anthropic,
 * Gemini, OpenRouter, Groq, NVIDIA, Moonshot/Kimi, and Mistral.
 * Pure text-only models (e.g. DeepSeek-R1/V3 text, Nemotron-Super text, Qwen-Coder,
 * Llama-3.1/3.3 text) return `false` so they rely on the 2D bounding-box spatial radar.
 */
export function isVisionCapableModel(providerId: string, modelId: string): boolean {
  const key = `${providerId}::${modelId}`.toLowerCase();
  if (rejectedVisionEndpoints.has(key)) return false;

  const m = (modelId || '').toLowerCase();
  if (!m) return false;

  // Explicit text-only or code-only model families
  if (
    m.includes('deepseek-reasoner') ||
    m.includes('deepseek-chat') ||
    m.includes('deepseek-r1') ||
    m.includes('deepseek-v3') ||
    m.includes('coder') ||
    m.includes('llama-3.1-') ||
    m.includes('llama-3.3-') ||
    (m.includes('nemotron') && !m.includes('vl') && !m.includes('vision') && !m.includes('nano-12b-v2-vl'))
  ) {
    return false;
  }

  return (
    m.includes('gpt-4o') ||
    m.includes('gpt-4.1') ||
    m.includes('gpt-4.5') ||
    m.includes('gpt-5') ||
    /^o[134](-|$)/.test(m) ||
    m.includes('claude-3') ||
    m.includes('claude-sonnet-4') ||
    m.includes('claude-opus-4') ||
    m.includes('claude-haiku-4') ||
    m.includes('gemini-1.5') ||
    m.includes('gemini-2') ||
    m.includes('gemini-3') ||
    m.includes('pixtral') ||
    m.includes('vision') ||
    /(^|[-_/])vl($|[-_/0-9])/.test(m) ||
    m.includes('llama-4') ||
    m.includes('grok-2-vision') ||
    m.includes('grok-3') ||
    m.includes('grok-4') ||
    m.includes('kimi-k2.5')
  );
}

/**
 * Renders a compact, faithful 2D + WebGL proportional snapshot (`<= 540px` long edge,
 * `~18-32 KB` JPEG data URL) of the active stage beat so vision-capable AI Co-Director
 * models literally see the live layout, typography sizing, 3D buffer, margins, and crowding.
 */
export function captureBeatStageVisionSnapshot(
  doc: MotionDoc,
  selectedBeatId?: string | null
): string | null {
  if (typeof document === 'undefined') return null;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) {
    return null;
  }

  const beatIndex = Math.max(
    0,
    selectedBeatId ? doc.beats.findIndex((b) => b.id === selectedBeatId) : 0
  );
  const beat = doc.beats[beatIndex] ?? doc.beats[0];
  if (!beat) return null;

  const { width: fullW, height: fullH } = resolvePixelDimensions(
    doc.format.aspectRatio,
    '1080p'
  );
  const maxLongEdge = 540;
  const scale = maxLongEdge / Math.max(fullW, fullH);
  const cw = Math.max(180, Math.round(fullW * scale));
  const ch = Math.max(180, Math.round(fullH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const palette = resolveAccessibleStagePalette(doc);

  // 1. Paint exact stage mood surface + subtle atmospheric radial glow
  ctx.fillStyle = palette.bgBaseHex;
  ctx.fillRect(0, 0, cw, ch);

  const grad = ctx.createRadialGradient(cw * 0.5, ch * 0.42, cw * 0.05, cw * 0.5, ch * 0.5, Math.max(cw, ch) * 0.72);
  grad.addColorStop(0, palette.isDarkStage ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.03)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, cw, ch);

  // 2. Composite live WebGL / procedural canvases inside `[data-m2m-stage-canvas="true"]` if available
  try {
    const stageRoot = document.querySelector('[data-m2m-stage-canvas="true"]');
    if (stageRoot) {
      const liveCanvases = stageRoot.querySelectorAll('canvas');
      liveCanvases.forEach((srcCanvas) => {
        if (srcCanvas.width > 0 && srcCanvas.height > 0) {
          ctx.drawImage(srcCanvas, 0, 0, cw, ch);
        }
      });
    }
  } catch {
    // Graceful fallback if a canvas is tainted or unavailable in headless tests
  }

  // 3. Draw subtle 20% / 50% / 80% coordinate ruler ticks so vision models can read exact % coordinates
  ctx.save();
  ctx.strokeStyle = palette.isDarkStage ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.08)';
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 4]);
  for (const pct of [20, 50, 80]) {
    const gx = (pct / 100) * cw;
    const gy = (pct / 100) * ch;
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, ch);
    ctx.moveTo(0, gy);
    ctx.lineTo(cw, gy);
    ctx.stroke();
  }
  ctx.restore();

  // 4. Render every layer's true proportional bounding box & typography so vision models see exact crowding!
  const muPx = Math.min(cw, ch) / 100;
  const sortedLayers = [...beat.layers].sort((a, b) => (a.z ?? 0) - (b.z ?? 0));

  for (const layer of sortedLayers) {
    const box = estimateLayerBoxPct(layer, doc.format.aspectRatio);
    const bx = (box.left / 100) * cw;
    const by = (box.top / 100) * ch;
    const bw = Math.max(12, (box.widthPct / 100) * cw);
    const bh = Math.max(10, (box.heightPct / 100) * ch);

    const toneHex =
      layer.colorTone === 'custom' && layer.customColor
        ? layer.customColor
        : layer.colorTone === 'accent'
        ? palette.fgAccent
        : layer.colorTone === 'secondary'
        ? palette.fgSecondary
        : palette.fgPrimary;

    ctx.save();
    if (layer.kind === 'vector') {
      const resolved = resolveVectorSymbol(doc, layer); const viewBox = parseVectorViewBox(resolved.vectorViewBox);
      ctx.translate(layer.x / 100 * cw, layer.y / 100 * ch); ctx.rotate(layer.rotationDeg * Math.PI / 180); ctx.scale(layer.scale, layer.scale); ctx.globalAlpha = layer.opacity;
      const width = layer.widthPct / 100 * cw;
      paintVectorCanvas(ctx, resolved, width, width * viewBox.height / viewBox.width * resolved.heightScale, 0.55, palette.fgAccent);
    } else if (layer.kind === 'widget') {
      ctx.fillStyle = palette.cardBg;
      ctx.strokeStyle = palette.cardBorder;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(bx, by, bw, bh, 8);
      } else {
        ctx.rect(bx, by, bw, bh);
      }
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = palette.fgAccent;
      ctx.font = `600 ${Math.max(9, Math.round(muPx * 2.4))}px sans-serif`;
      ctx.fillText(
        `[${layer.widgetKind ?? 'Widget'}] ${(layer.widgetTitle || layer.widgetData?.primaryText || '').slice(0, 26)}`,
        bx + 8,
        by + Math.min(bh - 6, 18),
        Math.max(20, bw - 16)
      );
    } else if (layer.kind === 'model3d') {
      ctx.strokeStyle = palette.fgAccent;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(bx, by, bw, bh);
      ctx.setLineDash([]);
      ctx.fillStyle = palette.fgAccent;
      ctx.font = `700 ${Math.max(9, Math.round(muPx * 2.3))}px sans-serif`;
      ctx.fillText(
        `3D: ${layer.assembly3d ?? 'Model'} (scale ${(layer.scale ?? 1).toFixed(2)})`,
        bx + 6,
        by + 14,
        Math.max(20, bw - 12)
      );
    } else if (layer.kind === 'text' || layer.kind === 'metric') {
      const rawText =
        layer.kind === 'metric'
          ? `${layer.metricValue ?? ''} ${layer.metricLabel ?? ''}`.trim()
          : (layer.text ?? '').replace(/[*~]/g, '');
      const fontPx = Math.max(9, Math.round((layer.fontSizeMu || 4.8) * muPx));
      ctx.font = `${layer.fontWeight ?? 700} ${fontPx}px sans-serif`;
      ctx.fillStyle = toneHex;
      ctx.textBaseline = 'top';

      // Word-wrap inside `[bx..bx+bw]`
      const words = rawText.replace(/\s*\/\s*/g, ' \n ').split(/\s+/).filter(Boolean);
      const lines: string[] = [];
      let cur = '';
      for (const w of words) {
        if (w === '\n') {
          if (cur) lines.push(cur);
          cur = '';
          continue;
        }
        const cand = cur ? `${cur} ${w}` : w;
        if (ctx.measureText(cand).width <= bw || !cur) {
          cur = cand;
        } else {
          lines.push(cur);
          cur = w;
        }
      }
      if (cur) lines.push(cur);

      const lh = fontPx * (layer.textRole === 'subtitle' ? 1.32 : 1.15);
      lines.slice(0, 6).forEach((ln, idx) => {
        let tx = bx;
        const lw = ctx.measureText(ln).width;
        if (layer.align === 'center') tx = bx + (bw - lw) / 2;
        else if (layer.align === 'right') tx = bx + bw - lw;
        ctx.fillText(ln, tx, by + idx * lh, bw);
      });

      // Faint bounding outline so the vision model sees exact margins/overlaps
      ctx.strokeStyle = palette.isDarkStage ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.15)';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(bx, by, bw, bh);
    } else if (layer.kind === 'shape') {
      ctx.fillStyle = toneHex;
      ctx.fillRect(bx, by + bh * 0.35, bw, Math.max(3, bh * 0.3));
    }
    ctx.restore();
  }

  // 5. Stamp compact beat HUD tag in top-left corner
  ctx.fillStyle = 'rgba(0,0,0,0.62)';
  ctx.fillRect(6, 6, Math.min(cw - 12, 196), 20);
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 10px monospace';
  ctx.fillText(
    `Beat ${beatIndex + 1}/${doc.beats.length} · ${doc.format.aspectRatio} · ${sortedLayers.length} layers`,
    11,
    19
  );

  try {
    const dataUrl = canvas.toDataURL('image/jpeg', 0.76);
    return dataUrl.startsWith('data:image/') ? dataUrl : null;
  } catch {
    return null;
  }
}
