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

/**
 * v0.12.12 Part 2.1 — warm every typeface a document can rasterize BEFORE the
 * first export frame. `textToSvgPath` (Text3D) reads pixels from a 2D canvas:
 * a face still in its FOIT window paints nothing, the contour trace returns
 * null and the layer silently renders 0 px. Awaits the brand custom font plus
 * `document.fonts.load()` for every authored `text3dFontFamily`, then the
 * document-wide `fonts.ready`. Never rejects — unknown/system faces resolve
 * to their fallback and rendering proceeds.
 */
export async function ensureDocTypeFontsLoaded(doc: {
  brandKit?: { customFontName?: string; customFontDataUrl?: string };
  beats?: Array<{ layers?: Array<{ text3dFontFamily?: string }> }>;
}): Promise<void> {
  await ensureCustomFontLoaded(doc.brandKit?.customFontName, doc.brandKit?.customFontDataUrl);
  if (typeof document === 'undefined' || !document.fonts) return;
  const families = new Set<string>();
  for (const beat of doc.beats ?? []) {
    for (const layer of beat.layers ?? []) {
      const family = layer.text3dFontFamily?.trim();
      if (family) families.add(family);
    }
  }
  for (const family of families) {
    try {
      await document.fonts.load(`700 120px "${family.replace(/"/g, '')}"`);
    } catch { /* unknown face: canvas falls back deterministically */ }
  }
  try {
    await document.fonts.ready;
  } catch { /* fonts API unavailable */ }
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

/* ==========================================================================
   Milestone B (Phase 5 item 7, partial): verified on-demand Google Fonts
   allowlist + opt-in loader. The loader is NOT called by Stage, export, or
   import paths yet: on failure (offline, unknown face, blocked CSS) it keeps
   the current offline @fontsource stack, so Stage/MP4 parity can never break.
   ========================================================================== */

export interface AllowlistedGoogleFont {
  family: string;
  fallback: TypographyArchetype;
}

/** Verified on-demand catalog (66 motion/editorial faces) + offline fallback archetype. */
export const GOOGLE_FONT_ALLOWLIST: readonly AllowlistedGoogleFont[] = [
  { family: 'Inter', fallback: 'precisionGrotesk' },
  { family: 'Roboto', fallback: 'precisionGrotesk' },
  { family: 'Manrope', fallback: 'precisionGrotesk' },
  { family: 'DM Sans', fallback: 'precisionGrotesk' },
  { family: 'Work Sans', fallback: 'precisionGrotesk' },
  { family: 'Public Sans', fallback: 'precisionGrotesk' },
  { family: 'Libre Franklin', fallback: 'precisionGrotesk' },
  { family: 'Archivo', fallback: 'precisionGrotesk' },
  { family: 'Source Sans 3', fallback: 'precisionGrotesk' },
  { family: 'Noto Sans', fallback: 'precisionGrotesk' },
  { family: 'Open Sans', fallback: 'precisionGrotesk' },
  { family: 'IBM Plex Sans', fallback: 'precisionGrotesk' },
  { family: 'Plus Jakarta Sans', fallback: 'geometricModern' },
  { family: 'Outfit', fallback: 'geometricModern' },
  { family: 'Poppins', fallback: 'geometricModern' },
  { family: 'Montserrat', fallback: 'geometricModern' },
  { family: 'Raleway', fallback: 'geometricModern' },
  { family: 'Nunito', fallback: 'geometricModern' },
  { family: 'Quicksand', fallback: 'geometricModern' },
  { family: 'Jost', fallback: 'geometricModern' },
  { family: 'Urbanist', fallback: 'geometricModern' },
  { family: 'Figtree', fallback: 'geometricModern' },
  { family: 'Mulish', fallback: 'geometricModern' },
  { family: 'Exo 2', fallback: 'geometricModern' },
  { family: 'Instrument Serif', fallback: 'editorialAuthority' },
  { family: 'Playfair Display', fallback: 'editorialAuthority' },
  { family: 'Fraunces', fallback: 'editorialAuthority' },
  { family: 'Libre Baskerville', fallback: 'editorialAuthority' },
  { family: 'Lora', fallback: 'editorialAuthority' },
  { family: 'Merriweather', fallback: 'editorialAuthority' },
  { family: 'Cormorant Garamond', fallback: 'editorialAuthority' },
  { family: 'EB Garamond', fallback: 'editorialAuthority' },
  { family: 'DM Serif Display', fallback: 'editorialAuthority' },
  { family: 'Bodoni Moda', fallback: 'editorialAuthority' },
  { family: 'Italiana', fallback: 'editorialAuthority' },
  { family: 'Abril Fatface', fallback: 'editorialAuthority' },
  { family: 'Space Grotesk', fallback: 'swissKinetic' },
  { family: 'Archivo Black', fallback: 'swissKinetic' },
  { family: 'Anton', fallback: 'swissKinetic' },
  { family: 'Bebas Neue', fallback: 'swissKinetic' },
  { family: 'Oswald', fallback: 'swissKinetic' },
  { family: 'Barlow Condensed', fallback: 'swissKinetic' },
  { family: 'Alfa Slab One', fallback: 'swissKinetic' },
  { family: 'Bungee', fallback: 'swissKinetic' },
  { family: 'Syne', fallback: 'swissKinetic' },
  { family: 'Sora', fallback: 'swissKinetic' },
  { family: 'Bricolage Grotesque', fallback: 'humanistCreator' },
  { family: 'Caveat', fallback: 'humanistCreator' },
  { family: 'Kalam', fallback: 'humanistCreator' },
  { family: 'Shantell Sans', fallback: 'humanistCreator' },
  { family: 'Patrick Hand', fallback: 'humanistCreator' },
  { family: 'Dancing Script', fallback: 'humanistCreator' },
  { family: 'Pacifico', fallback: 'humanistCreator' },
  { family: 'Lobster', fallback: 'humanistCreator' },
  { family: 'Shadows Into Light', fallback: 'humanistCreator' },
  { family: 'Gaegu', fallback: 'humanistCreator' },
  { family: 'JetBrains Mono', fallback: 'systemsMono' },
  { family: 'Space Mono', fallback: 'systemsMono' },
  { family: 'IBM Plex Mono', fallback: 'systemsMono' },
  { family: 'Roboto Mono', fallback: 'systemsMono' },
  { family: 'Source Code Pro', fallback: 'systemsMono' },
  { family: 'Fira Code', fallback: 'systemsMono' },
  { family: 'Inconsolata', fallback: 'systemsMono' },
  { family: 'DM Mono', fallback: 'systemsMono' },
  { family: 'Courier Prime', fallback: 'systemsMono' },
  { family: 'Share Tech Mono', fallback: 'systemsMono' },
];

const allowlistByLower = new Map<string, AllowlistedGoogleFont>(
  GOOGLE_FONT_ALLOWLIST.map((entry) => [entry.family.toLowerCase(), entry])
);

/** Look up an allowlisted face (case-insensitive); null = unknown, use the archetype stack. */
export function resolveAllowlistedGoogleFont(family?: string): AllowlistedGoogleFont | null {
  const name = String(family ?? '').trim();
  if (!name) return null;
  return allowlistByLower.get(name.toLowerCase()) ?? null;
}

export type GoogleFontLoadStatus = 'loaded' | 'cached' | 'fallback' | 'unknown' | 'offline';

const loadedGoogleFonts = new Set<string>();
const injectedGoogleFontLinks = new Set<string>();

function googleFontsCssUrl(family: string): string {
  return `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}&display=swap`;
}

/**
 * Opt-in on-demand Google Font load. Injects the CSS2 stylesheet once, awaits
 * `document.fonts.load`, and resolves `'fallback'` on any failure (offline,
 * blocked CSS, timeout) so callers keep the mapped offline archetype stack.
 * Unknown faces resolve `'unknown'` without any network. Never throws.
 */
export async function ensureGoogleFontLoaded(family?: string): Promise<GoogleFontLoadStatus> {
  const entry = resolveAllowlistedGoogleFont(family);
  if (!entry) return 'unknown';
  if (typeof window === 'undefined' || typeof document === 'undefined') return 'offline';
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
  if (!fonts) return 'offline';
  const key = entry.family.toLowerCase();
  if (loadedGoogleFonts.has(key)) return 'cached';
  try {
    if (!injectedGoogleFontLinks.has(key) && typeof document.head !== 'undefined') {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = googleFontsCssUrl(entry.family);
      document.head.appendChild(link);
      injectedGoogleFontLinks.add(key);
    }
    const spec = `16px "${entry.family}"`;
    const loaded = await Promise.race([
      fonts.load(spec, 'BESbsw').then(
        () => true,
        () => false
      ),
      new Promise<boolean>((resolve) => {
        window.setTimeout(() => resolve(false), 3000);
      }),
    ]);
    if (loaded) {
      loadedGoogleFonts.add(key);
      return 'loaded';
    }
  } catch {
    // Fall through to graceful offline fallback below.
  }
  return 'fallback';
}
