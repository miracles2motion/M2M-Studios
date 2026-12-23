import React, { useEffect, useRef } from 'react';
import { effectiveBackgroundPreset, isSolidBackground, type BackgroundFamily, type BackgroundPreset, type MotionDoc } from '../types/motionDoc';
import { physicalSkyOwnsBackdrop } from './three/renderPlanes3d';
import { getChromeTierProfile, resolveChromePerfTier } from './chromePerfTier';
import type { AccessibleStagePalette } from './stageContrast';

export const BACKGROUND_PRESETS_BY_FAMILY: Record<BackgroundFamily, { id: BackgroundPreset; label: string }[]> = {
  solid: [{ id: 'solidColor', label: 'Solid Color' }],
  grid: [
    { id: 'swissHairlineGrid', label: 'Swiss Hairline Grid' },
    { id: 'crosshairLedger', label: 'Crosshair Ledger (+)' },
    { id: 'dotMatrixMargin', label: 'Dot Matrix Field' },
    { id: 'isometricBlueprint', label: 'Isometric Blueprint' },
    { id: 'perspectiveHorizonGrid', label: '3D Perspective Horizon' },
    { id: 'gridPulseBeams', label: 'Grid Pulse Light Beams' },
    { id: 'concentricArcs', label: 'Concentric Compass Arcs' },
  ],
  materialStock: [
    { id: 'warmPaperClassic', label: 'Warm Cotton Paper' },
    { id: 'corrugatedCardboard', label: 'Corrugated Kraft Flutes' },
    { id: 'cottonRagWatercolor', label: 'Watercolor Rag Wash' },
    { id: 'japaneseWashiBacklit', label: 'Backlit Japanese Washi' },
    { id: 'risographPrint', label: 'Risograph Halftone Grain' },
    { id: 'wovenBookcloth', label: 'Woven Linen Bookcloth' },
    { id: 'obsidianAnodized', label: 'Anodized Obsidian Metal' },
    { id: 'brushedTitanium', label: 'Brushed Titanium Sheen' },
  ],
  shader: [
    { id: 'silkFolds', label: 'Silk Ribbon Folds' },
    { id: 'auroraCurtains', label: 'Aurora Light Curtains' },
    { id: 'softAuroraEdge', label: 'Soft Aurora Edge Wash' },
    { id: 'topographicSeismic', label: 'Topographic Isolines' },
    { id: 'flutedGlassRefraction', label: 'Fluted Glass Refraction' },
    { id: 'volumetricGodRays', label: 'Volumetric Sunbeams' },
    { id: 'waterCaustics', label: 'Optical Water Caustics' },
    { id: 'bayerOrderedDither', label: 'Ordered Bayer Dither' },
    { id: 'halftoneScreen', label: 'Dynamic Halftone Wave' },
    { id: 'lineEngraving', label: 'Guilloché Line Engraving' },
  ],
  threeWorld: [
    { id: 'dotTerrainWave', label: '3D Dot Terrain Wave' },
    { id: 'dottedGlobe3D', label: '3D Rotating Dotted Globe' },
    { id: 'architecturalSunlitBlinds', label: 'Sunlit Window Blinds' },
    { id: 'painterlyRidgelines', label: 'Parallax Mountain Ridges' },
    { id: 'kineticMonoliths3D', label: 'Floating 3D Monoliths' },
    { id: 'orbitalRings3D', label: '3D Gyroscope Orbital Rings' },
    { id: 'voxelSteps', label: '3D Isometric Voxel Steps' },
  ],
  morphIllustration: [{ id: 'morphStoryHorizon', label: 'Morphing Story Horizon' }],
  photo: [
    { id: 'customPhoto', label: 'Custom Uploaded Photo + Scrim' },
    { id: 'aiGeneratedPhoto', label: 'Cinema Bokeh Depth Field' },
  ],
};

interface StageBackgroundRendererProps {
  doc: MotionDoc;
  palette: AccessibleStagePalette;
  timeSec: number;
  beatIndex: number;
  width: number;
  height: number;
}

function hexWithAlpha(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  const r = parseInt(clean.slice(0, 2), 16) || 120;
  const g = parseInt(clean.slice(2, 4), 16) || 90;
  const b = parseInt(clean.slice(4, 6), 16) || 210;
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

let lightPaperTile: HTMLCanvasElement | null = null;
let darkPaperTile: HTMLCanvasElement | null = null;

/** Seeded 128x128 organic paper fiber & granulation tile (built once per polarity). */
function getPaperNoisePattern(ctx: CanvasRenderingContext2D, isDark: boolean): CanvasPattern | null {
  if (typeof document === 'undefined') return null;
  let tile = isDark ? darkPaperTile : lightPaperTile;
  if (!tile) {
    tile = document.createElement('canvas');
    tile.width = 128;
    tile.height = 128;
    const tCtx = tile.getContext('2d');
    if (tCtx) {
      let seed = isDark ? 9137 : 4219;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      const img = tCtx.createImageData(128, 128);
      for (let i = 0; i < img.data.length; i += 4) {
        const n = Math.round((rand() - 0.5) * 42);
        const base = isDark ? 210 : 75;
        img.data[i] = base;
        img.data[i + 1] = isDark ? 205 : 62;
        img.data[i + 2] = isDark ? 195 : 42;
        img.data[i + 3] = Math.max(0, Math.min(24, Math.abs(n) * 0.48));
      }
      tCtx.putImageData(img, 0, 0);
      tCtx.lineWidth = 0.7;
      for (let f = 0; f < 44; f++) {
        const fx = rand() * 128;
        const fy = rand() * 128;
        const ang = rand() * Math.PI * 2;
        const len = 4 + rand() * 9;
        tCtx.strokeStyle = isDark ? 'rgba(255,246,225,0.055)' : 'rgba(92,70,42,0.065)';
        tCtx.beginPath();
        tCtx.moveTo(fx, fy);
        tCtx.lineTo(fx + Math.cos(ang) * len, fy + Math.sin(ang) * len);
        tCtx.stroke();
      }
    }
    if (isDark) darkPaperTile = tile;
    else lightPaperTile = tile;
  }
  try {
    return ctx.createPattern(tile, 'repeat');
  } catch {
    return null;
  }
}

export function getStockBgOverride(
  preset: BackgroundPreset,
  isDarkStage: boolean
): string | null {
  if (preset === 'corrugatedCardboard') {
    return isDarkStage ? '#261D15' : '#DFC7A7';
  }
  if (preset === 'obsidianAnodized') {
    return '#0D1017';
  }
  if (preset === 'brushedTitanium') {
    return isDarkStage ? '#1B202B' : '#DCE1EA';
  }
  if (preset === 'japaneseWashiBacklit') {
    return isDarkStage ? '#1E1B16' : '#F8F2E4';
  }
  return null;
}

/**
 * Paints the exact stage mood base gradient (`palette.bgGradient` / `stockBgOverride`) onto a 2D canvas
 * so exported `.mp4` / `.png` frames match CSS `StageBackgroundRenderer` 1:1.
 */
function paintMoodBaseGradient(
  ctx: CanvasRenderingContext2D,
  doc: MotionDoc,
  palette: AccessibleStagePalette,
  width: number,
  height: number
): void {
  // v0.14.9 (Fix 5): when the physical-sky dome is the effective backdrop it
  // must own every pixel — a solid-colour fill here would paint an opaque wall
  // straight over bgScene. Leave the frame transparent instead.
  if (physicalSkyOwnsBackdrop(doc.background)) {
    ctx.clearRect(0, 0, width, height);
    return;
  }
  if (isSolidBackground(doc.background)) {
    ctx.fillStyle = doc.background.customBgColor ?? palette.bgBaseHex;
    ctx.fillRect(0, 0, width, height);
    return;
  }
  const stockOverride = getStockBgOverride(doc.background.preset, palette.isDarkStage);
  if (stockOverride) {
    ctx.fillStyle = stockOverride;
    ctx.fillRect(0, 0, width, height);
    return;
  }

  ctx.fillStyle = palette.bgBaseHex;
  ctx.fillRect(0, 0, width, height);

  const { stageMood, counterLightTone } = doc.background;
  const maxDim = Math.max(width, height);

  const paintRadial = (cxPct: number, cyPct: number, innerColor: string, outerColor: string, stopPct = 0.78) => {
    const cx = width * cxPct;
    const cy = height * cyPct;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxDim * stopPct);
    g.addColorStop(0, innerColor);
    g.addColorStop(1, outerColor);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  };

  const paintLinear = (x0: number, y0: number, x1: number, y1: number, stops: Array<[number, string]>) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    for (const [pos, col] of stops) {
      g.addColorStop(pos, col);
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  };

  switch (stageMood) {
    case 'warmPaper':
      paintLinear(width * 0.3, 0, width * 0.7, height, [
        [0, '#F8F4E9'],
        [1, '#E7DFCA'],
      ]);
      break;
    case 'alabasterGrid':
      paintLinear(width * 0.3, 0, width * 0.7, height, [
        [0, '#F2F8F5'],
        [1, '#D7E8E1'],
      ]);
      break;
    case 'editorialIvory':
      paintLinear(width * 0.25, 0, width * 0.75, height, [
        [0, '#FDF7E8'],
        [1, '#EADBC0'],
      ]);
      break;
    case 'studioCyclorama':
      paintRadial(0.5, 0.32, '#F8FAFE', '#D4DFEF', 0.85);
      break;
    case 'studioCycloramaWhite':
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      break;
    case 'studioCycloramaDark':
      ctx.fillStyle = '#0B0D12';
      ctx.fillRect(0, 0, width, height);
      break;
    case 'brandWash':
      paintLinear(0, 0, width, height, [
        [0, '#F5F6FC'],
        [0.55, hexWithAlpha(doc.brandKit.accent, 0.14)],
        [1, hexWithAlpha(doc.brandKit.secondary, 0.125)],
      ]);
      break;
    case 'obsidianInk': {
      const counter =
        counterLightTone === 'sky'
          ? '#1A3448'
          : counterLightTone === 'sand'
          ? '#2C2318'
          : counterLightTone === 'sage'
          ? '#172C24'
          : hexWithAlpha(doc.brandKit.accent, 0.2);
      paintRadial(0.22, 0.18, '#090B12', '#090B12', 0.95);
      paintRadial(0.22, 0.18, counter, '#090B12', 0.72);
      break;
    }
    case 'mineralSlate':
      paintLinear(width * 0.3, 0, width * 0.7, height, [
        [0, '#1A2334'],
        [1, '#0C1019'],
      ]);
      break;
    case 'midnightNavy':
      ctx.fillStyle = '#071122';
      ctx.fillRect(0, 0, width, height);
      paintRadial(0.76, 0.2, '#15345E', '#071122', 0.76);
      break;
    case 'emeraldNocturne':
      ctx.fillStyle = '#061713';
      ctx.fillRect(0, 0, width, height);
      paintRadial(0.25, 0.22, '#134436', '#061713', 0.76);
      break;
    case 'espressoVelvet':
      ctx.fillStyle = '#140C08';
      ctx.fillRect(0, 0, width, height);
      paintRadial(0.3, 0.2, '#3A2316', '#140C08', 0.78);
      break;
    case 'cyberViolet':
      ctx.fillStyle = '#0D071B';
      ctx.fillRect(0, 0, width, height);
      paintRadial(0.74, 0.24, '#2F185C', '#0D071B', 0.76);
      break;
    case 'crimsonNoir':
      ctx.fillStyle = '#14060B';
      ctx.fillRect(0, 0, width, height);
      paintRadial(0.28, 0.22, '#461426', '#14060B', 0.78);
      break;
  }
}

export function paintBackgroundPatternLayer(
  ctx: CanvasRenderingContext2D,
  preset: BackgroundPreset,
  palette: AccessibleStagePalette,
  timeSec: number,
  beatIndex: number,
  width: number,
  height: number
): void {
  const minDim = Math.min(width, height);
  const mu = minDim / 100;
  const strokeMain = palette.isDarkStage ? 'rgba(255,255,255,0.12)' : 'rgba(11,13,20,0.11)';
  const strokeSoft = palette.isDarkStage ? 'rgba(255,255,255,0.065)' : 'rgba(11,13,20,0.06)';
  const accentA = palette.fgAccent;
  const accentB = palette.fgAccent2;
  const t = timeSec;

  switch (preset) {
    case 'solidColor':
      break; // Phase 2b: flat ground painted by paintMoodBaseGradient; zero texture.
    /* ---------------- FAMILY A: ARCHITECTURAL GRIDS ---------------- */
    case 'swissHairlineGrid': {
      const step = Math.max(18, mu * 7.5);
      ctx.strokeStyle = strokeMain;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = (width % step) * 0.5; x < width; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      for (let y = (height % step) * 0.5; y < height; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();
      break;
    }

    case 'crosshairLedger': {
      const step = Math.max(24, mu * 10);
      const arm = Math.max(3.5, mu * 0.9);
      ctx.strokeStyle = strokeMain;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let x = step * 0.5; x < width; x += step) {
        for (let y = step * 0.5; y < height; y += step) {
          ctx.moveTo(x - arm, y);
          ctx.lineTo(x + arm, y);
          ctx.moveTo(x, y - arm);
          ctx.lineTo(x, y + arm);
        }
      }
      ctx.stroke();
      break;
    }

    case 'dotMatrixMargin': {
      const step = Math.max(16, mu * 6);
      for (let x = step * 0.5; x < width; x += step) {
        for (let y = step * 0.5; y < height; y += step) {
          const wave = 0.5 + 0.5 * Math.sin(x * 0.03 + y * 0.03 + t * 1.8);
          const r = Math.max(1.1, mu * (0.22 + wave * 0.22));
          ctx.fillStyle = wave > 0.78 ? hexWithAlpha(accentA, 0.35) : strokeMain;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }

    case 'isometricBlueprint': {
      const step = Math.max(22, mu * 8.5);
      ctx.strokeStyle = hexWithAlpha(accentB, palette.isDarkStage ? 0.18 : 0.16);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let offset = -height; offset < width + height; offset += step) {
        ctx.moveTo(offset, 0);
        ctx.lineTo(offset + height * 0.866, height);
        ctx.moveTo(offset, 0);
        ctx.lineTo(offset - height * 0.866, height);
      }
      ctx.stroke();
      break;
    }

    case 'perspectiveHorizonGrid': {
      const horizonY = height * 0.56;
      ctx.strokeStyle = hexWithAlpha(accentA, 0.26);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      const cols = 14;
      for (let i = -cols; i <= cols; i++) {
        const topX = width * 0.5 + i * (width * 0.03);
        const botX = width * 0.5 + i * (width * 0.18);
        ctx.moveTo(topX, horizonY);
        ctx.lineTo(botX, height);
      }
      const phase = (t * 0.55) % 1;
      for (let r = 0; r < 10; r++) {
        const u = Math.pow((r + phase) / 10, 1.85);
        const y = horizonY + u * (height - horizonY);
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();
      break;
    }

    case 'gridPulseBeams': {
      const step = Math.max(24, mu * 9);
      ctx.strokeStyle = strokeSoft;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = step; x < width; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      for (let y = step; y < height; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();

      for (let i = 0; i < 4; i++) {
        const yLine = Math.floor(((i + 1) * height) / 5 / step) * step;
        const beamX = ((t * (95 + i * 28) + i * 140) % (width + 160)) - 80;
        const grad = ctx.createLinearGradient(beamX - 70, yLine, beamX + 70, yLine);
        grad.addColorStop(0, 'transparent');
        grad.addColorStop(0.5, hexWithAlpha(i % 2 === 0 ? accentA : accentB, 0.72));
        grad.addColorStop(1, 'transparent');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(beamX - 70, yLine);
        ctx.lineTo(beamX + 70, yLine);
        ctx.stroke();
      }
      break;
    }

    case 'concentricArcs': {
      const step = Math.max(24, mu * 9);
      ctx.strokeStyle = strokeMain;
      ctx.lineWidth = 1.1;
      for (let r = step; r < Math.hypot(width, height); r += step) {
        ctx.beginPath();
        ctx.arc(width * 0.88, height * 0.14, r + Math.sin(t + r * 0.02) * 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }

    /* ---------------- FAMILY B: PHYSICAL MATERIAL STOCKS ---------------- */
    case 'warmPaperClassic':
    case 'japaneseWashiBacklit': {
      const pattern = getPaperNoisePattern(ctx, palette.isDarkStage);
      if (pattern) {
        ctx.save();
        ctx.translate(Math.sin(t * 0.25) * mu * 0.8, Math.cos(t * 0.2) * mu * 0.6);
        ctx.fillStyle = pattern;
        ctx.fillRect(-mu * 2, -mu * 2, width + mu * 4, height + mu * 4);
        ctx.restore();
      }
      const count = preset === 'japaneseWashiBacklit' ? 95 : 65;
      ctx.lineWidth = 0.85;
      for (let i = 0; i < count; i++) {
        const sx = ((i * 73.13 + i * i * 0.07) % 1) * width;
        const sy = ((i * 41.77 + i * 0.13) % 1) * height;
        const angle = (i * 1.91) % Math.PI;
        const len = preset === 'japaneseWashiBacklit' ? mu * 5.8 : mu * 2.5;
        ctx.strokeStyle = palette.isDarkStage ? 'rgba(255,248,230,0.06)' : 'rgba(95,75,45,0.08)';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(
          sx + Math.cos(angle + 0.35) * len * 0.5,
          sy + Math.sin(angle + 0.35) * len * 0.5,
          sx + Math.cos(angle) * len,
          sy + Math.sin(angle) * len
        );
        ctx.stroke();
      }
      break;
    }

    case 'corrugatedCardboard': {
      const fluteW = Math.max(8, mu * 2.4);
      for (let x = 0; x < width; x += fluteW) {
        const grad = ctx.createLinearGradient(x, 0, x + fluteW, 0);
        grad.addColorStop(0, 'rgba(0,0,0,0.11)');
        grad.addColorStop(0.45, 'rgba(255,255,255,0.10)');
        grad.addColorStop(1, 'rgba(0,0,0,0.11)');
        ctx.fillStyle = grad;
        ctx.fillRect(x, 0, fluteW, height);
      }
      break;
    }

    case 'cottonRagWatercolor': {
      for (let i = 0; i < 4; i++) {
        const cx = width * (0.18 + i * 0.24) + Math.sin(t * 0.38 + i * 1.4) * mu * 4;
        const cy = height * (0.25 + ((i * 37) % 50) / 100) + Math.cos(t * 0.31 + i) * mu * 2.5;
        const rad = minDim * (0.38 + (i % 2) * 0.14);
        const col = i % 2 === 0 ? accentA : accentB;
        const g = ctx.createRadialGradient(cx, cy, rad * 0.08, cx, cy, rad);
        g.addColorStop(0, hexWithAlpha(col, 0.16));
        g.addColorStop(0.72, hexWithAlpha(col, 0.11));
        g.addColorStop(0.9, hexWithAlpha(col, 0.22)); // pigment wet-edge ring
        g.addColorStop(1, 'transparent');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);
      }
      const ragPattern = getPaperNoisePattern(ctx, palette.isDarkStage);
      if (ragPattern) {
        ctx.save();
        ctx.globalAlpha *= 0.85;
        ctx.fillStyle = ragPattern;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
      break;
    }

    case 'risographPrint': {
      // Subtle editorial riso micro-grain confined softly to the outer corners — never giant polka dots.
      const step = Math.max(9, mu * 1.4);
      const misX = Math.sin(t * 0.35) * 0.8;
      const misY = Math.cos(t * 0.35) * 0.8;
      const maxDist = Math.hypot(width * 0.5, height * 0.5);
      for (let x = step * 0.5; x < width; x += step) {
        for (let y = step * 0.5; y < height; y += step) {
          const edgeFactor = Math.hypot(x - width * 0.5, y - height * 0.5) / maxDist;
          if (edgeFactor < 0.42) continue;
          const r = Math.min(1.6, Math.max(0.55, (edgeFactor - 0.35) * mu * 0.14));
          ctx.fillStyle = hexWithAlpha(accentA, 0.055 * edgeFactor);
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = hexWithAlpha(accentB, 0.04 * edgeFactor);
          ctx.beginPath();
          ctx.arc(x + step * 0.32 + misX, y + step * 0.32 + misY, r * 0.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      const risoPattern = getPaperNoisePattern(ctx, palette.isDarkStage);
      if (risoPattern) {
        ctx.save();
        ctx.globalAlpha *= 0.75;
        ctx.fillStyle = risoPattern;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
      break;
    }

    case 'wovenBookcloth': {
      const pitch = Math.max(6, mu * 1.8);
      ctx.strokeStyle = strokeSoft;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x < width; x += pitch) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      for (let y = 0; y < height; y += pitch) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();
      break;
    }

    case 'obsidianAnodized':
    case 'brushedTitanium': {
      const lines = preset === 'brushedTitanium' ? 95 : 55;
      for (let i = 0; i < lines; i++) {
        const y = (i / lines) * height;
        ctx.strokeStyle =
          preset === 'brushedTitanium'
            ? i % 2 === 0
              ? 'rgba(255,255,255,0.09)'
              : 'rgba(0,0,0,0.07)'
            : 'rgba(255,255,255,0.04)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
      const sheenX = width * (0.5 + 0.35 * Math.sin(t * 0.45));
      const sheen = ctx.createLinearGradient(sheenX - width * 0.35, 0, sheenX + width * 0.35, height);
      sheen.addColorStop(0, 'transparent');
      sheen.addColorStop(0.5, hexWithAlpha(accentB, 0.16));
      sheen.addColorStop(1, 'transparent');
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, width, height);
      break;
    }

    /* ---------------- FAMILY C: PROCEDURAL SHADER FIELDS ---------------- */
    case 'silkFolds': {
      for (let band = 0; band < 7; band++) {
        ctx.beginPath();
        const baseY = height * (0.14 + band * 0.12);
        for (let x = 0; x <= width; x += 8) {
          const y =
            baseY +
            Math.sin(x * 0.012 + t * 1.1 + band * 0.8) * (mu * 4.5) +
            Math.cos(x * 0.006 - t * 0.7 + band) * (mu * 2.5);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = hexWithAlpha(band % 2 === 0 ? accentA : accentB, 0.28);
        ctx.lineWidth = mu * 1.8;
        ctx.stroke();
      }
      break;
    }

    case 'auroraCurtains': {
      const cols = 22;
      const colW = width / cols;
      for (let i = 0; i < cols; i++) {
        const wave = 0.5 + 0.5 * Math.sin(i * 0.55 + t * 1.35);
        const h = height * (0.35 + wave * 0.45);
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, hexWithAlpha(i % 2 === 0 ? accentA : accentB, 0.32 * wave));
        g.addColorStop(1, 'transparent');
        ctx.fillStyle = g;
        ctx.fillRect(i * colW, 0, colW + 1, h);
      }
      break;
    }

    case 'softAuroraEdge': {
      const blobs: Array<[number, number, number, string, number]> = [
        [0.18 + Math.sin(t * 0.6) * 0.04, 0.96, 0.44, accentA, 0.34],
        [0.52 + Math.cos(t * 0.45) * 0.05, 0.98, 0.48, accentB, 0.30],
        [0.86 + Math.sin(t * 0.55) * 0.04, 0.92, 0.42, '#F59E0B', 0.24],
        [0.10, 0.14, 0.32, accentB, 0.12],
      ];
      for (const [bx, by, radFactor, hex, alpha] of blobs) {
        const cx = width * bx;
        const cy = height * by;
        const r = Math.max(width, height) * radFactor;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, hexWithAlpha(hex, alpha));
        g.addColorStop(0.55, hexWithAlpha(hex, alpha * 0.35));
        g.addColorStop(1, 'transparent');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);
      }
      break;
    }

    case 'topographicSeismic':
    case 'lineEngraving': {
      const rows = preset === 'lineEngraving' ? 28 : 14;
      ctx.lineWidth = preset === 'lineEngraving' ? Math.max(0.9, mu * 0.14) : Math.max(1.3, mu * 0.19);
      for (let r = 0; r < rows; r++) {
        ctx.beginPath();
        const baseY = ((r + 0.5) / rows) * height;
        for (let x = 0; x <= width; x += 8) {
          const disp =
            Math.sin(x * 0.015 + r * 0.55 + t * 0.9) * (mu * 2.8) +
            Math.sin(x * 0.032 - t * 0.6 + r) * (mu * 1.4);
          if (x === 0) ctx.moveTo(x, baseY + disp);
          else ctx.lineTo(x, baseY + disp);
        }
        ctx.strokeStyle = r % 3 === 0 ? hexWithAlpha(accentA, 0.3) : strokeMain;
        ctx.stroke();
      }
      break;
    }

    case 'flutedGlassRefraction': {
      const orbX = width * (0.5 + 0.28 * Math.cos(t * 0.8));
      const orbY = height * (0.48 + 0.22 * Math.sin(t * 0.65));
      const g = ctx.createRadialGradient(orbX, orbY, 4, orbX, orbY, minDim * 0.48);
      g.addColorStop(0, hexWithAlpha(accentA, 0.42));
      g.addColorStop(0.55, hexWithAlpha(accentB, 0.22));
      g.addColorStop(1, 'transparent');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);

      const fluteW = Math.max(12, mu * 3.6);
      for (let x = 0; x < width; x += fluteW) {
        const refractShift = Math.sin((x - orbX) * 0.018 + t * 0.6) * 0.12;
        const fluteGrad = ctx.createLinearGradient(x, 0, x + fluteW, 0);
        fluteGrad.addColorStop(0, 'rgba(255,255,255,0.09)');
        fluteGrad.addColorStop(0.35 + refractShift, 'rgba(255,255,255,0.015)');
        fluteGrad.addColorStop(0.78, palette.isDarkStage ? 'rgba(0,0,0,0.16)' : 'rgba(15,23,42,0.06)');
        fluteGrad.addColorStop(1, 'rgba(255,255,255,0.06)');
        ctx.fillStyle = fluteGrad;
        ctx.fillRect(x, 0, fluteW, height);
      }
      break;
    }

    case 'volumetricGodRays': {
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.translate(width * 0.1, -height * 0.1);
        ctx.rotate(0.28 + i * 0.14 + Math.sin(t * 0.5 + i) * 0.03);
        const rayGrad = ctx.createLinearGradient(0, 0, 0, height * 1.5);
        rayGrad.addColorStop(0, hexWithAlpha(i % 2 === 0 ? accentA : accentB, 0.22));
        rayGrad.addColorStop(1, 'transparent');
        ctx.fillStyle = rayGrad;
        ctx.fillRect(-mu * 4, 0, mu * 9, height * 1.5);
        ctx.restore();
      }
      break;
    }

    case 'waterCaustics': {
      for (let i = 0; i < 16; i++) {
        const cx = width * ((Math.sin(i * 2.1 + t * 0.45) + 1) * 0.5);
        const cy = height * ((Math.cos(i * 1.7 + t * 0.38) + 1) * 0.5);
        ctx.strokeStyle = hexWithAlpha(i % 2 === 0 ? accentB : accentA, 0.22);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx, cy, mu * (6 + (i % 5) * 2.5), 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }

    case 'bayerOrderedDither':
    case 'halftoneScreen': {
      // Crisp fine manga screentone / dither concentrated softly around the outer vignette,
      // keeping the center canvas clean and readable (never giant polka-dot circles).
      const step = Math.max(8, mu * 1.45);
      const maxDist = Math.hypot(width * 0.5, height * 0.5);
      for (let x = step * 0.5; x < width; x += step) {
        for (let y = step * 0.5; y < height; y += step) {
          const edgeFactor = Math.hypot(x - width * 0.5, y - height * 0.5) / maxDist;
          if (edgeFactor < 0.38) continue;
          const v = 0.45 + 0.55 * Math.sin((x / width) * 3.5 + (y / height) * 2.5 + t * 0.8);
          const alpha = (preset === 'bayerOrderedDither' ? 0.085 : 0.09) * edgeFactor;
          ctx.fillStyle = hexWithAlpha(accentA, alpha);
          if (preset === 'bayerOrderedDither') {
            const sz = Math.min(2.6, v * step * 0.24);
            ctx.fillRect(x - sz * 0.5, y - sz * 0.5, sz, sz);
          } else {
            ctx.beginPath();
            ctx.arc(x, y, Math.min(1.9, Math.max(0.5, v * edgeFactor * step * 0.14)), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      break;
    }

    /* ---------------- FAMILY D: SPATIAL 3D PROJECTED WORLDS ---------------- */
    case 'dotTerrainWave': {
      const rows = 16;
      const cols = 22;
      for (let rz = 1; rz <= rows; rz++) {
        const depth = rz / rows;
        const projYBase = height * (0.48 + depth * 0.5);
        for (let cx = 0; cx <= cols; cx++) {
          const nx = (cx / cols - 0.5) * 2;
          const spread = 0.35 + depth * 0.85;
          const px = width * 0.5 + nx * width * 0.55 * spread;
          const elev = Math.sin(nx * 3.5 + t * 1.6 + rz * 0.45) * mu * 3.2 * depth;
          const py = projYBase - elev;
          ctx.fillStyle = hexWithAlpha(cx % 3 === 0 ? accentB : accentA, 0.2 + depth * 0.45);
          ctx.beginPath();
          ctx.arc(px, py, Math.max(1, mu * 0.42 * (0.5 + depth)), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }

    case 'dottedGlobe3D': {
      const R = minDim * 0.36;
      const cx = width * 0.5;
      const cy = height * 0.5;
      const yaw = t * 0.45;
      for (let lat = -75; lat <= 75; lat += 15) {
        const phi = (lat * Math.PI) / 180;
        for (let lon = 0; lon < 360; lon += 15) {
          const theta = (lon * Math.PI) / 180 + yaw;
          const x3 = R * Math.cos(phi) * Math.sin(theta);
          const y3 = R * Math.sin(phi);
          const z3 = R * Math.cos(phi) * Math.cos(theta);
          if (z3 > -R * 0.15) {
            const alpha = 0.12 + 0.5 * ((z3 + R) / (2 * R));
            ctx.fillStyle = hexWithAlpha(lat === 0 ? accentB : accentA, alpha);
            ctx.beginPath();
            ctx.arc(cx + x3, cy + y3, z3 > 0 ? Math.max(1.3, mu * 0.38) : 1, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      break;
    }

    case 'architecturalSunlitBlinds': {
      ctx.save();
      ctx.rotate(-0.26);
      const slatH = Math.max(16, mu * 5.2);
      const drift = Math.sin(t * 0.6) * mu * 1.5;
      for (let y = -height * 0.5; y < height * 1.5; y += slatH * 2) {
        ctx.fillStyle = palette.isDarkStage ? 'rgba(255,235,195,0.065)' : 'rgba(18,22,36,0.065)';
        ctx.fillRect(-width * 0.5, y + drift, width * 2, slatH);
      }
      ctx.restore();
      break;
    }

    case 'painterlyRidgelines': {
      for (let layer = 0; layer < 4; layer++) {
        const baseY = height * (0.55 + layer * 0.11);
        ctx.beginPath();
        ctx.moveTo(0, height);
        for (let x = 0; x <= width; x += 10) {
          const y =
            baseY -
            Math.abs(Math.sin(x * 0.008 + layer * 1.4 + t * (0.12 * (layer + 1)))) * (mu * (8 - layer * 1.2));
          ctx.lineTo(x, y);
        }
        ctx.lineTo(width, height);
        ctx.closePath();
        ctx.fillStyle = hexWithAlpha(layer % 2 === 0 ? accentA : accentB, 0.1 + layer * 0.05);
        ctx.fill();
      }
      break;
    }

    case 'kineticMonoliths3D': {
      for (let i = 0; i < 6; i++) {
        const bx = width * (0.14 + i * 0.15);
        const by = height * (0.35 + ((i * 0.27) % 0.4)) + Math.sin(t * 0.9 + i) * mu * 3.2;
        const bw = mu * 7;
        const bh = mu * 18;
        ctx.fillStyle = hexWithAlpha(i % 2 === 0 ? accentA : accentB, 0.16);
        ctx.strokeStyle = hexWithAlpha(accentA, 0.3);
        ctx.lineWidth = 1;
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeRect(bx, by, bw, bh);
      }
      break;
    }

    case 'orbitalRings3D': {
      const cx = width * 0.5;
      const cy = height * 0.5;
      const maxR = minDim * 0.4;
      for (let ring = 0; ring < 3; ring++) {
        const rad = maxR * (0.55 + ring * 0.22);
        const tilt = ring === 0 ? 0.34 : ring === 1 ? -0.42 : 0.72;
        const spin = t * (0.45 + ring * 0.25) * (ring % 2 === 0 ? 1 : -1);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tilt);
        ctx.scale(1, 0.44 + ring * 0.14);
        ctx.strokeStyle = hexWithAlpha(ring % 2 === 0 ? accentA : accentB, 0.34 - ring * 0.06);
        ctx.lineWidth = Math.max(1.2, mu * 0.28);
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.stroke();
        const nx = Math.cos(spin) * rad;
        const ny = Math.sin(spin) * rad;
        ctx.fillStyle = ring % 2 === 0 ? accentA : accentB;
        ctx.beginPath();
        ctx.arc(nx, ny, Math.max(2.5, mu * 0.65), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      break;
    }

    case 'voxelSteps': {
      const cols = 6;
      const stepW = minDim * 0.075;
      const isoX = stepW * 0.866;
      const isoY = stepW * 0.5;
      const originX = width * 0.5;
      const originY = height * 0.74;
      for (let row = 0; row < cols; row++) {
        for (let col = 0; col < cols; col++) {
          const elev = (1 + 0.55 * Math.sin(t * 1.4 - (row + col) * 0.65)) * mu * (2.6 + (cols - row) * 0.85);
          const x = originX + (col - row) * isoX;
          const y = originY - (col + row) * isoY - elev;
          const fillTop = hexWithAlpha((row + col) % 2 === 0 ? accentA : accentB, 0.24);
          ctx.fillStyle = fillTop;
          ctx.strokeStyle = hexWithAlpha(accentA, 0.34);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + isoX, y + isoY);
          ctx.lineTo(x, y + isoY * 2);
          ctx.lineTo(x - isoX, y + isoY);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }
      break;
    }

    /* ---------------- FAMILY E: MORPHING HORIZONS & PHOTOS ---------------- */
    case 'morphStoryHorizon': {
      ctx.beginPath();
      ctx.moveTo(0, height);
      const hBase = height * (0.64 - (beatIndex % 3) * 0.06);
      for (let x = 0; x <= width; x += 10) {
        const y = hBase + Math.sin(x * 0.01 + t * 0.9 + beatIndex * 1.1) * (mu * 5.2);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(width, height);
      ctx.closePath();
      const g = ctx.createLinearGradient(0, hBase - mu * 8, 0, height);
      g.addColorStop(0, hexWithAlpha(accentA, 0.26));
      g.addColorStop(1, hexWithAlpha(accentB, 0.08));
      ctx.fillStyle = g;
      ctx.fill();
      break;
    }

    case 'customPhoto':
    case 'aiGeneratedPhoto': {
      for (let i = 0; i < 7; i++) {
        const bx = width * ((0.15 + i * 0.17 + Math.sin(t * 0.3 + i) * 0.05) % 1);
        const by = height * ((0.2 + i * 0.23 + Math.cos(t * 0.25 + i) * 0.05) % 1);
        const rad = mu * (10 + (i % 4) * 6);
        const g = ctx.createRadialGradient(bx, by, 2, bx, by, rad);
        g.addColorStop(0, hexWithAlpha(i % 2 === 0 ? accentA : accentB, 0.28));
        g.addColorStop(1, 'transparent');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);
      }
      break;
    }
  }
}

let exportPatternScratchCanvas: HTMLCanvasElement | null = null;

/**
 * Full 1:1 WYSIWYG Background Composer for `.mp4` / `.webm` / `.png` Export:
 * Paints the exact Stage mood gradient, custom photo scrim, all 28 procedural presets
 * (with `textZoneClearMask` radial mask), and `floorReflection` horizon sheen!
 */
export function paintFullStageBackgroundToCanvas(
  ctx: CanvasRenderingContext2D,
  doc: MotionDoc,
  palette: AccessibleStagePalette,
  timeSec: number,
  beatIndex: number,
  width: number,
  height: number,
  loadedImages: Map<string, HTMLImageElement>
): void {
  const { textZoneClearMask, floorReflection } = doc.background;
  const preset = effectiveBackgroundPreset(doc.background);

  // 1. Exact Mood Base Gradient / Stock Override
  paintMoodBaseGradient(ctx, doc, palette, width, height);
  if (isSolidBackground(doc.background)) return;

  // 2. Optional Uploaded / AI Background Photo at 0.42 opacity
  if ((preset === 'customPhoto' || preset === 'aiGeneratedPhoto') && doc.brandKit.customBgPhotoDataUrl) {
    const img = loadedImages.get(doc.brandKit.customBgPhotoDataUrl);
    if (img && img.width > 0 && img.height > 0) {
      ctx.save();
      ctx.globalAlpha = 0.42;
      const scale = Math.max(width / img.width, height / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, (width - dw) * 0.5, (height - dh) * 0.5, dw, dh);
      ctx.restore();
    }
  }

  // 3. Procedural Pattern Layer (with CSS-identical textZoneClearMask radial mask when enabled)
  const isJsdomEnv = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
  if (textZoneClearMask && typeof document !== 'undefined' && !isJsdomEnv) {
    if (!exportPatternScratchCanvas) {
      exportPatternScratchCanvas = document.createElement('canvas');
    }
    if (exportPatternScratchCanvas.width !== width || exportPatternScratchCanvas.height !== height) {
      exportPatternScratchCanvas.width = width;
      exportPatternScratchCanvas.height = height;
    }
    const pCtx = exportPatternScratchCanvas.getContext('2d');
    if (pCtx) {
      pCtx.clearRect(0, 0, width, height);
      pCtx.save();
      paintBackgroundPatternLayer(pCtx, preset, palette, timeSec, beatIndex, width, height);
      pCtx.globalCompositeOperation = 'destination-in';
      const maxR = Math.hypot(width * 0.5, height * 0.5);
      const maskGrad = pCtx.createRadialGradient(
        width * 0.5,
        height * 0.48,
        maxR * 0.12,
        width * 0.5,
        height * 0.48,
        maxR * 0.85
      );
      maskGrad.addColorStop(0, 'rgba(0,0,0,0.32)');
      maskGrad.addColorStop(1, 'rgba(0,0,0,0.96)');
      pCtx.fillStyle = maskGrad;
      pCtx.fillRect(0, 0, width, height);
      pCtx.restore();
      ctx.drawImage(exportPatternScratchCanvas, 0, 0, width, height);
    } else {
      paintBackgroundPatternLayer(ctx, preset, palette, timeSec, beatIndex, width, height);
    }
  } else {
    paintBackgroundPatternLayer(ctx, preset, palette, timeSec, beatIndex, width, height);
  }

  // 4. Optional Glossy Studio Floor Horizon Reflection
  const showFloorSheen = floorReflection || doc.background.floorMode === 'reflectiveStudio';
  if (showFloorSheen) {
    const floorTop = height * 0.76;
    const fg = ctx.createLinearGradient(0, height, 0, floorTop);
    fg.addColorStop(0, palette.isDarkStage ? 'rgba(255,255,255,0.065)' : 'rgba(11,13,20,0.055)');
    fg.addColorStop(1, 'transparent');
    ctx.fillStyle = fg;
    ctx.fillRect(0, floorTop, width, height - floorTop);
  }
}

export const StageBackgroundRenderer: React.FC<StageBackgroundRendererProps> = ({
  doc,
  palette,
  timeSec,
  beatIndex,
  width,
  height,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { textZoneClearMask } = doc.background;
  const preset = effectiveBackgroundPreset(doc.background);
  const stockBgOverride = getStockBgOverride(preset, palette.isDarkStage);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width < 16 || height < 16 || isSolidBackground(doc.background)) return;
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) return;
    const maxDpr = getChromeTierProfile(resolveChromePerfTier()).maxDpr;
    const dpr = Math.min(maxDpr, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const cw = Math.max(32, Math.round(width * dpr));
    const ch = Math.max(32, Math.round(height * dpr));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);
    paintBackgroundPatternLayer(ctx, preset, palette, timeSec, beatIndex, width, height);
    ctx.restore();
  }, [doc.background, preset, palette, timeSec, beatIndex, width, height]);

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        background: physicalSkyOwnsBackdrop(doc.background)
          ? 'transparent'
          : isSolidBackground(doc.background) ? (doc.background.customBgColor ?? palette.bgBaseHex) : (stockBgOverride ?? palette.bgGradient),
        overflow: 'hidden',
        pointerEvents: 'none',
      }}
    >
      {/* Optional User Custom or BYOK AI-Generated Background Photo with automatic WCAG contrast scrim */}
      {(preset === 'customPhoto' || preset === 'aiGeneratedPhoto') && doc.brandKit.customBgPhotoDataUrl && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backgroundImage: `url(${doc.brandKit.customBgPhotoDataUrl})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            opacity: 0.42,
          }}
        />
      )}

      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          maskImage: textZoneClearMask
            ? 'radial-gradient(circle at 50% 48%, rgba(0,0,0,0.32) 12%, rgba(0,0,0,0.96) 72%)'
            : undefined,
          WebkitMaskImage: textZoneClearMask
            ? 'radial-gradient(circle at 50% 48%, rgba(0,0,0,0.32) 12%, rgba(0,0,0,0.96) 72%)'
            : undefined,
        }}
      />

      {/* Subtle glossy studio floor horizon when floorReflection or reflectiveStudio floorMode is active */}
      {!isSolidBackground(doc.background) && (doc.background.floorReflection || doc.background.floorMode === 'reflectiveStudio') && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: '24%',
            background: palette.isDarkStage
              ? 'linear-gradient(to top, rgba(255,255,255,0.065), transparent)'
              : 'linear-gradient(to top, rgba(11,13,20,0.055), transparent)',
          }}
        />
      )}
    </div>
  );
};
