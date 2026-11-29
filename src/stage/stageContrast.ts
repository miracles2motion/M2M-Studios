import type { MotionDoc } from '../types/motionDoc';

export interface AccessibleStagePalette {
  isDarkStage: boolean;
  bgBaseHex: string;
  bgGradient: string;
  fgPrimary: string;
  fgSecondary: string;
  fgAccent: string;
  fgAccent2: string;
  cardBg: string;
  cardBorder: string;
  gridStroke: string;
  primaryContrast: number;
  accentContrast: number;
}

function parseHexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexToRgb(hex);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Shifts a hex color iteratively toward white (on dark grounds) or black (on light grounds)
 * until `contrastRatio(candidate, bgHex) >= minRatio`, preserving hue vibrancy!
 */
export function ensureMinContrast(fgHex: string, bgHex: string, minRatio: number): string {
  if (contrastRatio(fgHex, bgHex) >= minRatio) return fgHex;
  const bgLum = relativeLuminance(bgHex);
  const targetRgb: [number, number, number] = bgLum < 0.35 ? [255, 255, 255] : [8, 10, 16];
  const [r0, g0, b0] = parseHexToRgb(fgHex);

  for (let step = 1; step <= 24; step++) {
    const u = step / 24;
    const candidate = rgbToHex(
      r0 + (targetRgb[0] - r0) * u,
      g0 + (targetRgb[1] - g0) * u,
      b0 + (targetRgb[2] - b0) * u
    );
    if (contrastRatio(candidate, bgHex) >= minRatio) {
      return candidate;
    }
  }
  return rgbToHex(targetRgb[0], targetRgb[1], targetRgb[2]);
}

export function resolveAccessibleStagePalette(doc: MotionDoc): AccessibleStagePalette {
  const { stageMood, counterLightTone } = doc.background;
  const { brandKit } = doc;
  const isDarkStage = stageMood === 'obsidianInk' || stageMood === 'mineralSlate';

  let bgBaseHex = brandKit.paperWarm || '#F6F5F0';
  let bgGradient = bgBaseHex;

  switch (stageMood) {
    case 'warmPaper':
      bgBaseHex = '#F6F4EC';
      bgGradient = 'linear-gradient(160deg, #F8F6EF 0%, #EFECE1 100%)';
      break;
    case 'alabasterGrid':
      bgBaseHex = '#F3F5FA';
      bgGradient = 'linear-gradient(160deg, #F7F9FC 0%, #E9EEF7 100%)';
      break;
    case 'editorialIvory':
      bgBaseHex = '#FAF6ED';
      bgGradient = 'linear-gradient(155deg, #FCF9F2 0%, #F2EBDC 100%)';
      break;
    case 'studioCyclorama':
      bgBaseHex = '#EDF0F6';
      bgGradient = 'radial-gradient(circle at 50% 35%, #F8FAFD 0%, #DFE5F0 100%)';
      break;
    case 'brandWash':
      bgBaseHex = '#EEF0FA';
      bgGradient = `linear-gradient(150deg, #F6F5FA 0%, ${brandKit.accent}1A 100%)`;
      break;
    case 'obsidianInk': {
      bgBaseHex = '#0A0C14';
      const counter =
        counterLightTone === 'sky'
          ? '#1A3448'
          : counterLightTone === 'sand'
          ? '#2C2318'
          : counterLightTone === 'sage'
          ? '#172C24'
          : `${brandKit.accent}33`;
      bgGradient = `radial-gradient(circle at 22% 18%, ${counter} 0%, #090B12 72%)`;
      break;
    }
    case 'mineralSlate':
      bgBaseHex = '#121722';
      bgGradient = 'linear-gradient(160deg, #181E2C 0%, #0D111A 100%)';
      break;
  }

  const rawPrimary = isDarkStage ? brandKit.inkLight || '#F5F6FA' : brandKit.inkDark || '#0B0D14';
  const rawSecondary = isDarkStage ? '#B4BCD0' : '#3E4352';

  const fgPrimary = ensureMinContrast(rawPrimary, bgBaseHex, 7.0);
  const fgSecondary = ensureMinContrast(rawSecondary, bgBaseHex, 4.6);
  const fgAccent = ensureMinContrast(brandKit.accent || '#6A3FD0', bgBaseHex, 4.6);
  const fgAccent2 = ensureMinContrast(brandKit.secondary || '#2BB8E6', bgBaseHex, 4.5);

  const cardBg = isDarkStage ? 'rgba(22, 26, 38, 0.84)' : 'rgba(255, 255, 255, 0.90)';
  const cardBorder = isDarkStage ? 'rgba(255, 255, 255, 0.14)' : 'rgba(11, 13, 20, 0.11)';
  const gridStroke = isDarkStage ? 'rgba(255, 255, 255, 0.08)' : 'rgba(11, 13, 20, 0.075)';

  return {
    isDarkStage,
    bgBaseHex,
    bgGradient,
    fgPrimary,
    fgSecondary,
    fgAccent,
    fgAccent2,
    cardBg,
    cardBorder,
    gridStroke,
    primaryContrast: Number(contrastRatio(fgPrimary, bgBaseHex).toFixed(2)),
    accentContrast: Number(contrastRatio(fgAccent, bgBaseHex).toFixed(2)),
  };
}
