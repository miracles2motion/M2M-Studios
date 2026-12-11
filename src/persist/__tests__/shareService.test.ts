import { afterEach, describe, expect, it, vi } from 'vitest';
import { createShareLink, decodeCompressedShareToken, encodeCompressedShareToken, setShareApiUrl, ShareUnavailableError } from '../shareService';
import { motionDocSchema } from '../../types/motionDoc';

describe('Cloudflare Share Service (Phase C: no mega-URL fallback)', () => {
  afterEach(() => {
    setShareApiUrl('');
    vi.restoreAllMocks();
  });

  it('generates short template share links without network calls', async () => {
    const doc = motionDocSchema.parse({
      version: 1,
      title: 'Tpl',
      format: { aspectRatio: '16:9', fps: 30 },
      beats: [{ id: 'b1', durationSec: 2, layers: [] }],
    });
    const res = await createShareLink(doc, { templateId: 'saas-launch', origin: 'https://m2m.app' });
    expect(res.mode).toBe('template');
    expect(res.url).toBe('https://m2m.app/watch/saas-launch');
  });

  it('posts to Cloudflare Worker /share when configured and returns short /watch/s-<id> URL', async () => {
    setShareApiUrl('https://m2m-share.example.workers.dev');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'aB3x9Kq2' }),
    }));
    const doc = motionDocSchema.parse({
      version: 1,
      title: 'Shared Film',
      format: { aspectRatio: '16:9', fps: 30 },
      beats: [{ id: 'b1', durationSec: 2, layers: [] }],
    });
    const res = await createShareLink(doc, { origin: 'https://m2m.app', projectId: 'p1' });
    expect(res.mode).toBe('cloudflare-short');
    expect(res.url).toBe('https://m2m.app/watch/s-aB3x9Kq2');

    // Second call with unchanged doc reuses cached short URL without extra fetch!
    const res2 = await createShareLink(doc, { origin: 'https://m2m.app', projectId: 'p1' });
    expect(res2.cached).toBe(true);
    expect(res2.url).toBe(res.url);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('rejects with ShareUnavailableError when no Worker URL is configured (never mints fallback)', async () => {
    const doc = motionDocSchema.parse({
      version: 1,
      title: 'Offline Share',
      format: { aspectRatio: '16:9', fps: 30 },
      beats: [{ id: 'b1', durationSec: 2, layers: [] }],
    });
    await expect(createShareLink(doc, { origin: 'https://m2m.app', projectId: 'p1' })).rejects.toBeInstanceOf(ShareUnavailableError);
  });

  it('rejects when the Worker errors or returns no id (never mints fallback)', async () => {
    setShareApiUrl('https://m2m-share.example.workers.dev');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    const doc = motionDocSchema.parse({
      version: 1,
      title: 'Down Worker',
      format: { aspectRatio: '16:9', fps: 30 },
      beats: [{ id: 'b1', durationSec: 2, layers: [] }],
    });
    await expect(createShareLink(doc, { origin: 'https://m2m.app', projectId: 'p2' })).rejects.toBeInstanceOf(ShareUnavailableError);
  });

  it('still round-trips legacy compressed tokens so already-shared links keep opening', async () => {
    const doc = motionDocSchema.parse({
      version: 1,
      title: 'Offline Share',
      format: { aspectRatio: '16:9', fps: 30 },
      beats: [{ id: 'b1', durationSec: 2, layers: [{ id: 't1', kind: 'text', text: 'Hello' }] }],
    });
    const token = await encodeCompressedShareToken(doc);
    const decoded = await decodeCompressedShareToken(token);
    expect(decoded?.title).toBe('Offline Share');
    expect(decoded?.beats[0].layers[0].text).toBe('Hello');
  });
});
