import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface VercelHeader {
  key: string;
  value: string;
}

interface VercelHeaderRule {
  source: string;
  headers: VercelHeader[];
}

interface VercelConfig {
  headers?: VercelHeaderRule[];
  rewrites?: Array<{ source: string; destination: string }>;
}

function loadVercelConfig(): VercelConfig {
  const raw = readFileSync(join(process.cwd(), 'vercel.json'), 'utf-8');
  return JSON.parse(raw) as VercelConfig;
}

function headerMap(rule: VercelHeaderRule | undefined): Map<string, string> {
  const map = new Map<string, string>();
  for (const h of rule?.headers ?? []) map.set(h.key, h.value);
  return map;
}

describe('R7.6 security headers (vercel.json)', () => {
  it('ships a global /(.*) block with all 6 security headers and sane values', () => {
    const config = loadVercelConfig();
    expect(Array.isArray(config.headers)).toBe(true);
    const global = config.headers!.find((r) => r.source === '/(.*)');
    expect(global, 'global /(.*) headers block must exist').toBeDefined();
    const headers = headerMap(global);

    expect(headers.get('Strict-Transport-Security')).toBe(
      'max-age=63072000; includeSubDomains; preload',
    );
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(headers.get('X-Frame-Options')).toBe('SAMEORIGIN');

    // Microphone is in active use (AudioStudioSection mic recording via
    // getUserMedia({ audio: true })), so it must NOT be blocked here.
    const permissions = headers.get('Permissions-Policy');
    expect(permissions).toContain('camera=()');
    expect(permissions).toContain('geolocation=()');
    expect(permissions).not.toContain('microphone');

    const csp = headers.get('Content-Security-Policy');
    expect(typeof csp).toBe('string');
    for (const directive of [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      'img-src',
      'media-src',
      'font-src',
      'connect-src',
      "worker-src 'self' blob:",
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self'",
    ]) {
      expect(csp, `CSP must contain: ${directive}`).toContain(directive);
    }
    // Media/font/connect stay permissive for the BYOK + user-URL app model.
    expect(csp).toContain('data:');
    expect(csp).toContain('blob:');
    expect(csp).toContain('https:');
  });

  it('leaves existing cache rules untouched (assets immutable, api no-store)', () => {
    const config = loadVercelConfig();
    const bySource = (s: string) => config.headers!.find((r) => r.source === s);
    expect(headerMap(bySource('/assets/(.*)')).get('Cache-Control')).toBe(
      'public, max-age=31536000, immutable',
    );
    expect(headerMap(bySource('/api/ai/(.*)')).get('Cache-Control')).toBe('no-store');
  });

  it('keeps rewrites excluding api/sw paths', () => {
    const config = loadVercelConfig();
    expect(Array.isArray(config.rewrites)).toBe(true);
    const spa = config.rewrites!.find((r) => r.destination === '/index.html');
    expect(spa, 'SPA fallback rewrite must still exist').toBeDefined();
    expect(spa!.source).toContain('api/');
    expect(spa!.source).toContain('sw\\.js');
  });
});
