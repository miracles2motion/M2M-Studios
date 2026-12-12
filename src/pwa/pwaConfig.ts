/**
 * Milestone C Slice C5a — Offline-first installable PWA configuration.
 *
 * Factored out of `vite.config.ts` so the manifest + Workbox runtime-cache
 * rules are unit-testable (see `src/__tests__/phase7PwaConfig.test.ts`).
 *
 * Brand colors come from `m2m-ui-tokens.json`:
 * - theme/background: dark `openui_bg` `#141519` (app default mode is dark)
 * - brand accent `#6A3FD0` reserved for the icon/brand mark only
 */

export const PWA_NAME = 'M2M Studio';
export const PWA_SHORT_NAME = 'M2M Studio';
export const PWA_DESCRIPTION =
  'M2M Studio — Code-driven 2D, 2.5D & 3D motion graphics studio with multi-provider BYOK AI and real MP4 export.';
/** Dark `openui_bg` from m2m-ui-tokens.json (default theme mode is dark). */
export const PWA_THEME_COLOR = '#141519';
/** Same dark surface so the splash screen matches the app shell. */
export const PWA_BACKGROUND_COLOR = '#141519';

/**
 * autoUpdate (not prompt): the app has no global toast/modal update affordance,
 * so a "new version available" prompt would need brand-new UI surface. With
 * autoUpdate the SW refreshes silently on navigation and offline editing keeps
 * working because project state is local-first (IndexedDB) already.
 */
export const PWA_REGISTER_TYPE = 'autoUpdate' as const;

export interface PwaManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

/**
 * NOTE (icon debt): the repo ships no 192/512px maskable PNGs — `favicon.png`
 * is 64x64 and `brands/m2/*` logos are non-square lockups. These entries point
 * at existing assets only (no fabricated binaries); dedicated 192/512 +
 * maskable icons still need a design export before the install prompt is fully
 * reliable on all browsers.
 */
export const pwaManifestIcons: PwaManifestIcon[] = [
  { src: '/favicon.png', sizes: '64x64', type: 'image/png', purpose: 'any' },
  {
    src: '/brands/m2/logo-gradient.png',
    sizes: '553x374',
    type: 'image/png',
    purpose: 'any',
  },
];

export interface PwaManifest {
  name: string;
  short_name: string;
  description: string;
  theme_color: string;
  background_color: string;
  display: 'standalone' | 'fullscreen' | 'minimal-ui' | 'browser';
  start_url: string;
  scope: string;
  icons: PwaManifestIcon[];
}

export const pwaManifest: PwaManifest = {
  name: PWA_NAME,
  short_name: PWA_SHORT_NAME,
  description: PWA_DESCRIPTION,
  theme_color: PWA_THEME_COLOR,
  background_color: PWA_BACKGROUND_COLOR,
  display: 'standalone',
  start_url: '/',
  scope: '/',
  icons: pwaManifestIcons,
};

export type PwaCacheHandler = 'NetworkFirst' | 'NetworkOnly' | 'CacheFirst';

export interface PwaRuntimeCacheRule {
  /** Serialized RegExp source (RegExp itself is not JSON-cloneable). */
  urlPattern: string;
  handler: PwaCacheHandler;
  /** Human-readable rationale, surfaced in tests/docs. */
  reason: string;
}

export const pwaRuntimeCacheRules: PwaRuntimeCacheRule[] = [
  {
    // /llms*.txt + /docs/* — guide pack must not go stale (mirrors the
    // vercel.json must-revalidate intent).
    urlPattern: '^/(llms.*\\.txt|docs/.*)$',
    handler: 'NetworkFirst',
    reason: 'guide-pack freshness: network first, cache fallback offline',
  },
  {
    // BYOK proxy responses must NEVER be cached (auth material passes through).
    urlPattern: '^/api/ai/.*$',
    handler: 'NetworkOnly',
    reason: 'BYOK proxy: never cache auth-bearing AI responses',
  },
  {
    // Bundled @fontsource woff2 + any remote font files.
    urlPattern: '\\.(woff2?|ttf|otf)(\\?.*)?$',
    handler: 'CacheFirst',
    reason: 'fonts are content-hashed and immutable',
  },
  {
    // snd-lib audio sprites + sound assets.
    urlPattern: '^/sounds/.*$',
    handler: 'CacheFirst',
    reason: 'audio sprites are versioned static assets',
  },
];

/** SPA navigation fallback must never swallow API traffic. */
export const pwaNavigateFallback = '/index.html';
export const pwaNavigateFallbackDenylist: string[] = ['^/api'];

/**
 * Workbox precache cap. The `spark-splats` vendor chunk is ~5MB, so the
 * 2MiB default would exclude it from the offline precache (and fail the
 * build). 6MiB covers current chunks with headroom; revisit if bundles grow.
 */
export const PWA_MAX_PRECACHE_BYTES = 6 * 1024 * 1024;

/** Full option bag consumed by `VitePWA()` in `vite.config.ts`. */
export interface PwaOptions {
  registerType: typeof PWA_REGISTER_TYPE;
  injectRegister: 'script' | 'inline' | 'script-defer' | 'auto' | null | false;
  manifest: PwaManifest;
  workbox: {
    navigateFallback: string;
    navigateFallbackDenylist: string[];
    maximumFileSizeToCacheInBytes: number;
    runtimeCaching: PwaRuntimeCacheRule[];
    /** Phase 0 fix: without these the new SW waits forever and phones never update. */
    skipWaiting: boolean;
    clientsClaim: boolean;
  };
  includeAssets: string[];
}

export const pwaOptions: PwaOptions = {
  registerType: PWA_REGISTER_TYPE,
  // Manual registration in src/main.tsx (production only); the auto-injected
  // script would register in every env including previews.
  injectRegister: false,
  manifest: pwaManifest,
  workbox: {
    navigateFallback: pwaNavigateFallback,
    navigateFallbackDenylist: pwaNavigateFallbackDenylist,
    maximumFileSizeToCacheInBytes: PWA_MAX_PRECACHE_BYTES,
    runtimeCaching: pwaRuntimeCacheRules,
    skipWaiting: true,
    clientsClaim: true,
  },
  includeAssets: ['favicon.png', 'robots.txt', 'sitemap.xml'],
};
