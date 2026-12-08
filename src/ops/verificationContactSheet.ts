import { measureBeatTelemetry, type BeatContrastWarning } from '../ai/layoutMacros';
import { resolveAccessibleStagePalette } from '../stage/stageContrast';
import type { BeatNode, MotionDoc, StageLayer } from '../types/motionDoc';
import { lintMotionDoc } from './lintMotionDoc';

export interface VerificationBeatSummary {
  beatId: string;
  beatNumber: number;
  role: string;
  durationSec: number;
  stageMood: string;
  layerCount: number;
  outOfSafeZoneIds: string[];
  overlappingPairs: Array<[string, string]>;
  contrastWarnings: BeatContrastWarning[];
  lintMessages: string[];
  hasErrors: boolean;
  hasWarnings: boolean;
}

export interface VerificationTelemetryReport {
  qaScore: number;
  summaryMarkdown: string;
  issueCount: number;
  beatSummaries: VerificationBeatSummary[];
}

function layerSummaryLabel(layer: StageLayer): string {
  if (layer.kind === 'text' && layer.text?.trim()) {
    const clean = layer.text.replace(/[*~/]/g, '').trim();
    return clean.length > 28 ? `${clean.slice(0, 27)}…` : clean;
  }
  if (layer.kind === 'media') {
    const slotTag = layer.isReplaceableSlot ? '[Media Slot]' : '[Media]';
    return `${slotTag} ${layer.name || layer.id}`.slice(0, 30);
  }
  if (layer.kind === 'metric') {
    return `${layer.metricValue ?? ''} ${layer.metricLabel ?? layer.name}`.trim().slice(0, 28);
  }
  return `${layer.name || layer.id} (${layer.kind})`.slice(0, 28);
}

function visibleLayersAtMidpoint(beat: BeatNode): StageLayer[] {
  const midSec = beat.durationSec * 0.5;
  return beat.layers.filter((layer) => {
    const inSec = layer.inSec ?? layer.delaySec ?? 0;
    const outSec = layer.outSec ?? beat.durationSec;
    return inSec <= midSec && outSec >= midSec;
  });
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Runs `lintMotionDoc` and `measureBeatTelemetry` across every beat to produce
 * a copyable Telemetry & Lint Diff Prompt for ChatGPT / Claude / Gemini self-correction.
 */
export function buildVerificationTelemetryReport(doc: MotionDoc): VerificationTelemetryReport {
  const qa = lintMotionDoc(doc);
  const nonPassChecks = qa.checks.filter((c) => c.severity !== 'pass');
  const globalChecks = nonPassChecks.filter((c) => !c.beatId);

  let telemetryIssueCount = 0;
  const beatSummaries: VerificationBeatSummary[] = doc.beats.map((beat, index) => {
    const telemetry = measureBeatTelemetry(doc, beat.id);
    const outOfSafeZoneIds = telemetry.boxes.filter((b) => b.outOfSafeZone).map((b) => b.id);
    const beatChecks = nonPassChecks.filter((c) => c.beatId === beat.id);
    const lintMessages = beatChecks.map((c) => `[${c.severity.toUpperCase()}:${c.category}] ${c.message}`);

    const hasErrors =
      beatChecks.some((c) => c.severity === 'error') ||
      outOfSafeZoneIds.length > 0 ||
      telemetry.contrastWarnings.length > 0;
    const hasWarnings =
      !hasErrors && (beatChecks.some((c) => c.severity === 'warn') || telemetry.overlappingPairs.length > 0);

    telemetryIssueCount +=
      outOfSafeZoneIds.length + telemetry.overlappingPairs.length + telemetry.contrastWarnings.length;

    const stageMood = beat.backgroundOverride?.enabled
      ? beat.backgroundOverride.stageMood
      : doc.background.stageMood;

    return {
      beatId: beat.id,
      beatNumber: index + 1,
      role: beat.role,
      durationSec: beat.durationSec,
      stageMood,
      layerCount: telemetry.layerCount,
      outOfSafeZoneIds,
      overlappingPairs: telemetry.overlappingPairs,
      contrastWarnings: telemetry.contrastWarnings,
      lintMessages,
      hasErrors,
      hasWarnings,
    };
  });

  const issueCount = nonPassChecks.length + telemetryIssueCount;

  const lines: string[] = [
    `# Verification Telemetry & Lint Diff Prompt — ${doc.title || 'Untitled Project'}`,
    `- **Format**: ${doc.format.aspectRatio} · **Duration**: ${qa.totalDurationSec.toFixed(1)}s · **Beats**: ${doc.beats.length} · **QA Score**: ${qa.score}/100 · **Issues**: ${issueCount}`,
    '',
  ];

  if (globalChecks.length > 0) {
    lines.push('## Global Lint Findings');
    for (const check of globalChecks) {
      lines.push(`- [${check.severity.toUpperCase()}:${check.category}] ${check.message}`);
    }
    lines.push('');
  }

  lines.push('## Per-Beat Telemetry (t = 50% Midpoint Audit)');
  for (const b of beatSummaries) {
    const badge = b.hasErrors ? 'FAIL' : b.hasWarnings ? 'WARN' : 'PASS';
    lines.push(
      `### Beat ${b.beatNumber} (\`${b.beatId}\`, ${b.role}, ${b.durationSec}s, mood: ${b.stageMood}) — **${badge}**`
    );
    lines.push(
      `- Layers: ${b.layerCount} · Safe-zone overflows: ${b.outOfSafeZoneIds.length} · Overlaps: ${b.overlappingPairs.length} · Contrast warnings: ${b.contrastWarnings.length}`
    );
    if (b.outOfSafeZoneIds.length > 0) {
      lines.push(`  - Out of safe zone: ${b.outOfSafeZoneIds.map((id) => `\`${id}\``).join(', ')}`);
    }
    if (b.overlappingPairs.length > 0) {
      lines.push(
        `  - Overlapping pairs: ${b.overlappingPairs.map(([a, c]) => `(\`${a}\`, \`${c}\`)`).join(', ')}`
      );
    }
    if (b.contrastWarnings.length > 0) {
      for (const cw of b.contrastWarnings) {
        lines.push(
          `  - Low contrast on \`${cw.layerId}\`: ${cw.fgHex} on ${cw.bgHex} (${cw.ratio}:1 < 4.5:1)`
        );
      }
    }
    for (const msg of b.lintMessages) {
      lines.push(`  - ${msg}`);
    }
  }

  lines.push('');
  lines.push(
    issueCount > 0
      ? '## Self-Correction Instruction\nPatch only the failing beat/layer IDs listed above so every beat passes safe-zone bounds, overlap checks, and >= 4.5:1 WCAG contrast without rewriting passing beats.'
      : '## Self-Correction Instruction\nAll technical telemetry and lint checks passed. Proceed to visual art-direction review.'
  );

  return {
    qaScore: qa.score,
    summaryMarkdown: lines.join('\n'),
    issueCount,
    beatSummaries,
  };
}

function buildSvgContactSheetDataUrl(doc: MotionDoc, report: VerificationTelemetryReport): string {
  const cols = Math.min(4, Math.max(1, doc.beats.length));
  const rows = Math.max(1, Math.ceil(doc.beats.length / cols));
  const tileW = 320;
  const tileH = 210;
  const pad = 16;
  const headerH = 44;
  const width = cols * tileW + (cols + 1) * pad;
  const height = headerH + rows * tileH + (rows + 1) * pad;

  const tilesSvg = doc.beats.map((beat, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = pad + col * (tileW + pad);
    const y = headerH + pad + row * (tileH + pad);
    const summary = report.beatSummaries[idx];
    const palette = resolveAccessibleStagePalette(doc, beat);
    const badgeText = summary?.hasErrors ? 'ERR' : summary?.hasWarnings ? 'WARN' : 'PASS';
    const badgeFill = summary?.hasErrors ? '#D93848' : summary?.hasWarnings ? '#C88418' : '#1E9E6B';
    const visible = visibleLayersAtMidpoint(beat).slice(0, 5);

    const layerRows = visible
      .map((layer, lIdx) => {
        const ly = y + 66 + lIdx * 22;
        const label = escapeXml(layerSummaryLabel(layer));
        const isSlot = layer.kind === 'media' && layer.isReplaceableSlot;
        return `<rect x="${x + 12}" y="${ly - 13}" width="${tileW - 24}" height="18" rx="4" fill="${
          isSlot ? palette.fgAccent : palette.fgPrimary
        }" fill-opacity="${isSlot ? '0.22' : '0.1'}" />` +
          `<text x="${x + 18}" y="${ly}" fill="${palette.fgPrimary}" font-family="system-ui, sans-serif" font-size="11">${label}</text>`;
      })
      .join('');

    return [
      `<g>`,
      `<rect x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="10" fill="${palette.bgBaseHex}" stroke="${palette.fgPrimary}" stroke-opacity="0.22" />`,
      `<text x="${x + 12}" y="${y + 22}" fill="${palette.fgPrimary}" font-family="system-ui, sans-serif" font-size="13" font-weight="700">Beat ${idx + 1} · ${beat.durationSec}s (t=50%)</text>`,
      `<text x="${x + 12}" y="${y + 39}" fill="${palette.fgPrimary}" fill-opacity="0.72" font-family="monospace" font-size="10">${escapeXml(
        `${beat.role} · ${summary?.stageMood ?? doc.background.stageMood}`
      )}</text>`,
      `<rect x="${x + tileW - 60}" y="${y + 10}" width="48" height="20" rx="10" fill="${badgeFill}" />`,
      `<text x="${x + tileW - 36}" y="${y + 24}" text-anchor="middle" fill="#FFFFFF" font-family="monospace" font-size="10" font-weight="700">${badgeText}</text>`,
      layerRows ||
        `<text x="${x + 14}" y="${y + 74}" fill="${palette.fgPrimary}" fill-opacity="0.6" font-family="system-ui, sans-serif" font-size="11">(Empty stage at t=50%)</text>`,
      `<text x="${x + 12}" y="${y + tileH - 12}" fill="${palette.fgPrimary}" fill-opacity="0.65" font-family="monospace" font-size="10">${beat.layers.length} layers · ${
        summary?.outOfSafeZoneIds.length ?? 0
      } safe · ${summary?.overlappingPairs.length ?? 0} ovl · ${summary?.contrastWarnings.length ?? 0} wcag</text>`,
      `</g>`,
    ].join('');
  });

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="#11131A" />`,
    `<text x="${pad}" y="28" fill="#F4F6FB" font-family="system-ui, sans-serif" font-size="15" font-weight="700">${escapeXml(
      `Verification Contact Sheet · ${doc.title || 'Untitled'} (${doc.format.aspectRatio}) · QA ${report.qaScore}/100`
    )}</text>`,
    ...tilesSvg,
    `</svg>`,
  ].join('');

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Renders a labeled storyboard contact sheet (`t = 50%` per beat, showing beat number,
 * duration, background mood, layer titles/slots, and QA badges).
 * Uses HTMLCanvasElement PNG in browser environments and falls back to a deterministic SVG data URL in headless/jsdom.
 */
export function renderVerificationContactSheetDataUrl(doc: MotionDoc): string {
  const report = buildVerificationTelemetryReport(doc);

  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    try {
      const canvas = document.createElement('canvas');
      const cols = Math.min(4, Math.max(1, doc.beats.length));
      const rows = Math.max(1, Math.ceil(doc.beats.length / cols));
      const tileW = 320;
      const tileH = 210;
      const pad = 16;
      const headerH = 44;

      canvas.width = cols * tileW + (cols + 1) * pad;
      canvas.height = headerH + rows * tileH + (rows + 1) * pad;

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#11131A';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.fillStyle = '#F4F6FB';
        ctx.font = 'bold 15px system-ui, sans-serif';
        ctx.fillText(
          `Verification Contact Sheet · ${doc.title || 'Untitled'} (${doc.format.aspectRatio}) · QA ${report.qaScore}/100`,
          pad,
          28
        );

        doc.beats.forEach((beat, idx) => {
          const col = idx % cols;
          const row = Math.floor(idx / cols);
          const x = pad + col * (tileW + pad);
          const y = headerH + pad + row * (tileH + pad);
          const summary = report.beatSummaries[idx];
          const palette = resolveAccessibleStagePalette(doc, beat);
          const badgeText = summary?.hasErrors ? 'ERR' : summary?.hasWarnings ? 'WARN' : 'PASS';
          const badgeFill = summary?.hasErrors ? '#D93848' : summary?.hasWarnings ? '#C88418' : '#1E9E6B';

          // Card background
          ctx.fillStyle = palette.bgBaseHex;
          ctx.fillRect(x, y, tileW, tileH);
          ctx.strokeStyle = palette.fgPrimary;
          ctx.globalAlpha = 0.25;
          ctx.strokeRect(x, y, tileW, tileH);
          ctx.globalAlpha = 1;

          // Beat header
          ctx.fillStyle = palette.fgPrimary;
          ctx.font = 'bold 13px system-ui, sans-serif';
          ctx.fillText(`Beat ${idx + 1} · ${beat.durationSec}s (t=50%)`, x + 12, y + 22);

          ctx.globalAlpha = 0.75;
          ctx.font = '10px monospace';
          ctx.fillText(`${beat.role} · ${summary?.stageMood ?? doc.background.stageMood}`, x + 12, y + 39);
          ctx.globalAlpha = 1;

          // QA badge
          ctx.fillStyle = badgeFill;
          ctx.fillRect(x + tileW - 60, y + 10, 48, 20);
          ctx.fillStyle = '#FFFFFF';
          ctx.font = 'bold 10px monospace';
          ctx.fillText(badgeText, x + tileW - 49, y + 24);

          // Visible layers at t = 50%
          const visible = visibleLayersAtMidpoint(beat).slice(0, 5);
          if (visible.length === 0) {
            ctx.fillStyle = palette.fgPrimary;
            ctx.globalAlpha = 0.6;
            ctx.font = '11px system-ui, sans-serif';
            ctx.fillText('(Empty stage at t=50%)', x + 14, y + 74);
            ctx.globalAlpha = 1;
          } else {
            visible.forEach((layer, lIdx) => {
              const ly = y + 66 + lIdx * 22;
              const isSlot = layer.kind === 'media' && layer.isReplaceableSlot;
              ctx.fillStyle = isSlot ? palette.fgAccent : palette.fgPrimary;
              ctx.globalAlpha = isSlot ? 0.22 : 0.1;
              ctx.fillRect(x + 12, ly - 13, tileW - 24, 18);
              ctx.globalAlpha = 1;
              ctx.fillStyle = palette.fgPrimary;
              ctx.font = '11px system-ui, sans-serif';
              ctx.fillText(layerSummaryLabel(layer), x + 18, ly);
            });
          }

          // Footer telemetry
          ctx.fillStyle = palette.fgPrimary;
          ctx.globalAlpha = 0.7;
          ctx.font = '10px monospace';
          ctx.fillText(
            `${beat.layers.length} layers · ${summary?.outOfSafeZoneIds.length ?? 0} safe · ${
              summary?.overlappingPairs.length ?? 0
            } ovl · ${summary?.contrastWarnings.length ?? 0} wcag`,
            x + 12,
            y + tileH - 12
          );
          ctx.globalAlpha = 1;
        });

        const pngUrl = canvas.toDataURL('image/png');
        if (pngUrl && pngUrl.startsWith('data:image/png')) {
          return pngUrl;
        }
      }
    } catch {
      // Fall back cleanly to deterministic SVG in headless/jsdom environments.
    }
  }

  return buildSvgContactSheetDataUrl(doc, report);
}
