import type { TypographyArchetype } from '../types/motionDoc';

export interface ArchetypeSpec {
  id: TypographyArchetype;
  label: string;
  sample: string;
  displayFamily: string;
  bodyFamily: string;
  letterSpacingEm: number;
  lineHeight: number;
}

export const TYPOGRAPHY_ARCHETYPES: Record<TypographyArchetype, ArchetypeSpec> = {
  precisionGrotesk: {
    id: 'precisionGrotesk',
    label: 'Precision Grotesk (Inter)',
    sample: 'Linear / Vercel crisp UI clarity',
    displayFamily: '"Inter Variable", "Inter", system-ui, sans-serif',
    bodyFamily: '"Inter Variable", "Inter", system-ui, sans-serif',
    letterSpacingEm: -0.032,
    lineHeight: 1.1,
  },
  geometricModern: {
    id: 'geometricModern',
    label: 'Geometric Modern (Plus Jakarta)',
    sample: 'Clean modern product storytelling',
    displayFamily: '"Plus Jakarta Sans Variable", "Plus Jakarta Sans", sans-serif',
    bodyFamily: '"Figtree Variable", "Figtree", sans-serif',
    letterSpacingEm: -0.026,
    lineHeight: 1.13,
  },
  editorialAuthority: {
    id: 'editorialAuthority',
    label: 'Editorial Authority (Instrument Serif)',
    sample: 'Magazine & documentary contrast',
    displayFamily: '"Instrument Serif", Georgia, serif',
    bodyFamily: '"Inter Variable", "Inter", sans-serif',
    letterSpacingEm: -0.012,
    lineHeight: 1.06,
  },
  swissKinetic: {
    id: 'swissKinetic',
    label: 'Swiss Kinetic (Space Grotesk)',
    sample: 'Architectural posters & bold stats',
    displayFamily: '"Space Grotesk Variable", "Space Grotesk", sans-serif',
    bodyFamily: '"IBM Plex Sans", sans-serif',
    letterSpacingEm: -0.035,
    lineHeight: 1.08,
  },
  humanistCreator: {
    id: 'humanistCreator',
    label: 'Humanist Expressive (Bricolage)',
    sample: 'Warm tactile & expressive character',
    displayFamily: '"Bricolage Grotesque Variable", "Bricolage Grotesque", sans-serif',
    bodyFamily: '"Figtree Variable", "Figtree", sans-serif',
    letterSpacingEm: -0.025,
    lineHeight: 1.12,
  },
  systemsMono: {
    id: 'systemsMono',
    label: 'Systems Technical (JetBrains Mono)',
    sample: 'Engineering, telemetry & data',
    displayFamily: '"JetBrains Mono Variable", "JetBrains Mono", monospace',
    bodyFamily: '"IBM Plex Sans", sans-serif',
    letterSpacingEm: -0.02,
    lineHeight: 1.18,
  },
};

const loadedCustomFonts = new Set<string>();

export async function ensureCustomFontLoaded(fontName?: string, dataUrl?: string): Promise<void> {
  if (!fontName || !dataUrl || typeof window === 'undefined' || !('FontFace' in window)) return;
  const cacheKey = `${fontName}::${dataUrl.slice(0, 64)}`;
  if (loadedCustomFonts.has(cacheKey)) return;
  try {
    const face = new FontFace(fontName, `url(${dataUrl})`);
    const loaded = await face.load();
    document.fonts.add(loaded);
    loadedCustomFonts.add(cacheKey);
  } catch {
    // Keep graceful fallback to archetype family if binary fails
  }
}

export function resolveStageFontStack(
  archetype: TypographyArchetype,
  role: 'display' | 'body' | 'mono',
  customFontName?: string
): { fontFamily: string; letterSpacing: string; lineHeight: number } {
  const spec = TYPOGRAPHY_ARCHETYPES[archetype] ?? TYPOGRAPHY_ARCHETYPES.geometricModern;
  if (role === 'mono') {
    return {
      fontFamily: '"JetBrains Mono Variable", "JetBrains Mono", monospace',
      letterSpacing: '-0.015em',
      lineHeight: 1.25,
    };
  }
  if (role === 'display' && customFontName) {
    return {
      fontFamily: `"${customFontName}", ${spec.displayFamily}`,
      letterSpacing: `${spec.letterSpacingEm}em`,
      lineHeight: spec.lineHeight,
    };
  }
  return {
    fontFamily: role === 'display' ? spec.displayFamily : spec.bodyFamily,
    letterSpacing: role === 'display' ? `${spec.letterSpacingEm}em` : '-0.01em',
    lineHeight: role === 'display' ? spec.lineHeight : 1.38,
  };
}
