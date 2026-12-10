import { describe, expect, it } from 'vitest';
import {
  PWA_BACKGROUND_COLOR,
  PWA_MAX_PRECACHE_BYTES,
  PWA_NAME,
  PWA_REGISTER_TYPE,
  PWA_SHORT_NAME,
  PWA_THEME_COLOR,
  pwaManifest,
  pwaNavigateFallback,
  pwaNavigateFallbackDenylist,
  pwaOptions,
  pwaRuntimeCacheRules,
} from '../pwa/pwaConfig';

describe('Phase 7 PWA config (Milestone C Slice C5a)', () => {
  it('uses autoUpdate registration (no prompt UI surface exists)', () => {
    expect(PWA_REGISTER_TYPE).toBe('autoUpdate');
    expect(pwaOptions.registerType).toBe('autoUpdate');
    // Manual registration in main.tsx (production only), not auto-injected.
    expect(pwaOptions.injectRegister).toBe(false);
  });

  it('declares an installable standalone manifest with brand colors', () => {
    expect(pwaManifest.name).toBe(PWA_NAME);
    expect(PWA_NAME).toBe('M2M Studio');
    expect(pwaManifest.short_name).toBe(PWA_SHORT_NAME);
    expect(pwaManifest.display).toBe('standalone');
    expect(pwaManifest.start_url).toBe('/');
    expect(pwaManifest.scope).toBe('/');
    expect(pwaManifest.theme_color).toBe(PWA_THEME_COLOR);
    expect(pwaManifest.background_color).toBe(PWA_BACKGROUND_COLOR);
    // Dark openui_bg from m2m-ui-tokens.json (default mode is dark).
    expect(PWA_THEME_COLOR).toBe('#141519');
    expect(pwaManifest.icons.length).toBeGreaterThan(0);
    for (const icon of pwaManifest.icons) {
      expect(icon.src.startsWith('/')).toBe(true);
      expect(icon.sizes.length).toBeGreaterThan(0);
      expect(icon.type).toBe('image/png');
    }
  });

  it('keeps guide-pack fresh (NetworkFirst) and never caches the BYOK proxy', () => {
    const byRule = (p: string) =>
      pwaRuntimeCacheRules.find((r) => p.match(new RegExp(r.urlPattern)));
    expect(byRule('/llms.txt')?.handler).toBe('NetworkFirst');
    expect(byRule('/llms-full.txt')?.handler).toBe('NetworkFirst');
    expect(byRule('/docs/m2m-project-json-spec.md')?.handler).toBe('NetworkFirst');
    expect(byRule('/api/ai/anthropic')?.handler).toBe('NetworkOnly');
    expect(byRule('/api/ai/openai')?.handler).toBe('NetworkOnly');
  });

  it('cache-firsts immutable fonts and sounds', () => {
    const byRule = (p: string) =>
      pwaRuntimeCacheRules.find((r) => p.match(new RegExp(r.urlPattern)));
    expect(byRule('/assets/inter-latin-400.woff2')?.handler).toBe('CacheFirst');
    expect(byRule('/sounds/snd/01/audioSprite.m4a')?.handler).toBe('CacheFirst');
  });

  it('precaches large vendor chunks for offline use', () => {
    // spark-splats chunk is ~5MB; the 2MiB Workbox default would exclude it.
    expect(PWA_MAX_PRECACHE_BYTES).toBe(6 * 1024 * 1024);
    expect(pwaOptions.workbox.maximumFileSizeToCacheInBytes).toBe(
      PWA_MAX_PRECACHE_BYTES,
    );
  });

  it('excludes /api from the SPA navigation fallback', () => {
    expect(pwaNavigateFallback).toBe('/index.html');
    expect(pwaNavigateFallbackDenylist.length).toBeGreaterThan(0);
    const denied = (p: string) =>
      pwaNavigateFallbackDenylist.some((s) => p.match(new RegExp(s)));
    expect(denied('/api/ai/anthropic')).toBe(true);
    expect(denied('/')).toBe(false);
    expect(pwaOptions.workbox.navigateFallback).toBe(pwaNavigateFallback);
    expect(pwaOptions.workbox.navigateFallbackDenylist).toEqual(
      pwaNavigateFallbackDenylist,
    );
  });
});
