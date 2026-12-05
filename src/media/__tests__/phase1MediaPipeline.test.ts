import { afterEach, describe, expect, it } from 'vitest';
import { inferMediaKindFromUrl, isValidMediaUrl, resolveProxyMediaUrl } from '../mediaUrlLoader';
import { setShareApiUrl } from '../../persist/shareService';
import { motionDocSchema } from '../../types/motionDoc';
import { analyzeDesignRichness } from '../../ops/layoutGuard';

describe('Phase 1: Media, Placeholder, Video/GIF & URL Pipeline', () => {
  afterEach(() => {
    setShareApiUrl('');
  });

  it('infers media kind from URLs and resolves Cloudflare CORS proxy URLs when configured', () => {
    expect(inferMediaKindFromUrl('https://assets.coingecko.com/coins/images/1/large/bitcoin.png')).toBe('image');
    expect(inferMediaKindFromUrl('https://example.com/clip.gif?v=1')).toBe('gif');
    expect(inferMediaKindFromUrl('https://cdn.example.com/demo.mp4')).toBe('video');
    expect(inferMediaKindFromUrl('data:video/webm;base64,AAAA')).toBe('video');
    expect(isValidMediaUrl('https://example.com/a.png')).toBe(true);
    expect(isValidMediaUrl('javascript:alert(1)')).toBe(false);

    expect(resolveProxyMediaUrl('https://example.com/pic.jpg')).toBeNull();
    setShareApiUrl('https://m2m-share.workers.dev/');
    expect(resolveProxyMediaUrl('https://example.com/pic.jpg')).toBe(
      'https://m2m-share.workers.dev/proxy?url=https%3A%2F%2Fexample.com%2Fpic.jpg',
    );
  });

  it('parses kind=media layers and counts them as artwork in analyzeDesignRichness', () => {
    const doc = motionDocSchema.parse({
      version: 1,
      title: 'Media Test',
      format: { aspectRatio: '16:9', fps: 30 },
      beats: [
        {
          id: 'b1',
          durationSec: 3,
          layers: [
            { id: 't1', kind: 'text', text: 'Watch Demo', fontSizeMu: 6 },
            {
              id: 'm1',
              kind: 'media',
              mediaKind: 'placeholder',
              placeholderLabel: 'Hero Video',
              mediaShape: 'squircle',
              mediaCornerRadius: 24,
              mediaFit: 'cover',
            },
          ],
        },
      ],
    });
    expect(doc.beats[0].layers[1].kind).toBe('media');
    expect(doc.beats[0].layers[1].mediaShape).toBe('squircle');
    const richness = analyzeDesignRichness(doc);
    expect(richness.issues.some((i) => i.includes('no illustration'))).toBe(false);
  });
});
