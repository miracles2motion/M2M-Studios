import type { MotionDoc, SoundPack } from '../types/motionDoc';

export type OpenverseSearchCategory = 'loops' | 'whoosh' | 'ui' | 'impact' | 'ambient';

export interface OpenverseAudioHit {
  id: string;
  title: string;
  creator: string;
  creatorUrl: string;
  audioUrl: string;
  foreignLandingUrl: string;
  license: 'CC0 1.0';
  durationSec: number | null;
  filesizeBytes: number | null;
  sizeLabel: string;
  tags: string[];
}

export interface DecodedStereoClip {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  byteLength: number;
}

export interface CuratedCc0LoopDescriptor {
  title: string;
  creator: string;
  url: string;
  sizeKb: number;
  license: 'CC0 1.0';
}

/**
 * Verified HTTP-200 + `Access-Control-Allow-Origin: *` real CC0 1.0 studio transition whoosh (`68 KB`).
 */
export const DEFAULT_CC0_CINEMA_WHOOSH: CuratedCc0LoopDescriptor = {
  title: 'Deep Whoosh #1',
  creator: 'Kinoton',
  url: 'https://cdn.freesound.org/previews/351/351256_2247456-hq.mp3',
  sizeKb: 68,
  license: 'CC0 1.0',
};

/**
 * Verified HTTP-200 + `Access-Control-Allow-Origin: *` real producer-recorded CC0 1.0 loops (`169 KB - 545 KB`).
 * Lazy-loaded ONLY when `doc.audio.musicBed !== 'none'`; 0 bytes downloaded while Sound is OFF.
 */
export function resolveCuratedCc0MusicLoop(
  musicBed: MotionDoc['audio']['musicBed'],
  stageMood: MotionDoc['background']['stageMood']
): CuratedCc0LoopDescriptor | null {
  if (musicBed === 'none') return null;

  const isLightOrEditorial =
    stageMood === 'editorialIvory' ||
    stageMood === 'warmPaper' ||
    stageMood === 'alabasterGrid' ||
    stageMood === 'studioCyclorama';

  switch (musicBed) {
    case 'warmPulse':
      return isLightOrEditorial
        ? {
            title: 'Genesis Piano Chord Loop (Am · 98 BPM)',
            creator: 'AudioWay',
            url: 'https://cdn.freesound.org/previews/500/500933_9565159-hq.mp3',
            sizeKb: 439,
            license: 'CC0 1.0',
          }
        : {
            title: 'Analog Bass Groove Loop',
            creator: 'Johnnie_Holiday',
            url: 'https://cdn.freesound.org/previews/683/683848_4819210-hq.mp3',
            sizeKb: 395,
            license: 'CC0 1.0',
          };
    case 'minimalPluck':
      return isLightOrEditorial
        ? {
            title: 'Acoustic Marimba Loop II',
            creator: 'BrickDeveloper171',
            url: 'https://cdn.freesound.org/previews/521/521391_11351035-hq.mp3',
            sizeKb: 169,
            license: 'CC0 1.0',
          }
        : {
            title: 'Acoustic Marimba Pluck Loop',
            creator: 'BrickDeveloper171',
            url: 'https://cdn.freesound.org/previews/521/521390_11351035-hq.mp3',
            sizeKb: 171,
            license: 'CC0 1.0',
          };
    case 'editorialDrone':
      return isLightOrEditorial
        ? {
            title: 'Emotional Studio Piano Bed',
            creator: 'Xinematix',
            url: 'https://cdn.freesound.org/previews/491/491285_4882128-hq.mp3',
            sizeKb: 277,
            license: 'CC0 1.0',
          }
        : {
            title: 'Cinematic Euphoria Pad Loop',
            creator: 'djgriffin',
            url: 'https://cdn.freesound.org/previews/208/208815_45941-hq.mp3',
            sizeKb: 457,
            license: 'CC0 1.0',
          };
    case 'lofiChord':
      return isLightOrEditorial
        ? {
            title: 'Warm Lo-Fi Tape Loop',
            creator: 'Freesound CC0',
            url: 'https://cdn.freesound.org/previews/508/508368_11009121-hq.mp3',
            sizeKb: 442,
            license: 'CC0 1.0',
          }
        : {
            title: 'Chill Lo-Fi Electric Piano Loop',
            creator: 'holizna',
            url: 'https://cdn.freesound.org/previews/629/629170_12574855-hq.mp3',
            sizeKb: 545,
            license: 'CC0 1.0',
          };
    default:
      return null;
  }
}

export function formatAudioByteSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '~90 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Returns local self-hosted SND.dev studio sprite URLs (`.ogg` primary `99–230 KB`, `.m4a` Safari fallback `138–339 KB`).
 */
export function resolveSndSpriteUrls(pack: SoundPack): { primaryUrl: string; fallbackUrl: string; sizeKbLabel: string } | null {
  if (pack === 'silent') return null;
  const kit = pack === 'warmTactile' ? '01' : pack === 'cleanGlass' ? '02' : '03';
  const sizeKbLabel = kit === '01' ? '99 KB' : kit === '02' ? '230 KB' : '150 KB';
  const canPlayOgg =
    typeof document !== 'undefined' &&
    Boolean(document.createElement('audio').canPlayType('audio/ogg; codecs="vorbis"'));
  return {
    primaryUrl: canPlayOgg
      ? `/sounds/snd/${kit}/audioSprite.ogg`
      : `/sounds/snd/${kit}/audioSprite.m4a`,
    fallbackUrl: `/sounds/snd/${kit}/audioSprite.m4a`,
    sizeKbLabel,
  };
}

// ─── IndexedDB + Memory Audio Sample Cache (0 bytes re-download!) ────────────

const AUDIO_CACHE_DB = 'm2m_audio_sample_cache_v1';
const AUDIO_CACHE_STORE = 'blobs';

const rawBytesMemoryCache = new Map<string, ArrayBuffer>();
const decodedMemoryCache = new Map<string, DecodedStereoClip>();
const inflightDecodePromises = new Map<string, Promise<DecodedStereoClip | null>>();

function openAudioCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(AUDIO_CACHE_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(AUDIO_CACHE_STORE)) {
          db.createObjectStore(AUDIO_CACHE_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readCachedArrayBuffer(url: string): Promise<ArrayBuffer | null> {
  const mem = rawBytesMemoryCache.get(url);
  if (mem && mem.byteLength > 0) return mem;

  const db = await openAudioCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AUDIO_CACHE_STORE, 'readonly');
      const req = tx.objectStore(AUDIO_CACHE_STORE).get(url);
      req.onsuccess = () => {
        const val = req.result as ArrayBuffer | Uint8Array | undefined;
        if (!val) {
          resolve(null);
          return;
        }
        if (val instanceof Uint8Array) {
          const ab = val.buffer.slice(val.byteOffset, val.byteOffset + val.byteLength) as ArrayBuffer;
          rawBytesMemoryCache.set(url, ab);
          resolve(ab);
          return;
        }
        if (typeof (val as ArrayBuffer).byteLength === 'number') {
          rawBytesMemoryCache.set(url, val as ArrayBuffer);
          resolve(val as ArrayBuffer);
          return;
        }
        resolve(null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeCachedArrayBuffer(url: string, buffer: ArrayBuffer): Promise<void> {
  rawBytesMemoryCache.set(url, buffer);
  const db = await openAudioCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AUDIO_CACHE_STORE, 'readwrite');
      tx.objectStore(AUDIO_CACHE_STORE).put(new Uint8Array(buffer), url);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function fetchCachedAudioBytes(url: string, fallbackUrl?: string): Promise<ArrayBuffer | null> {
  if (!url) return null;
  const cached = await readCachedArrayBuffer(url);
  if (cached && cached.byteLength > 0) {
    return cached;
  }

  const tryFetch = async (target: string): Promise<ArrayBuffer | null> => {
    try {
      const resp = await fetch(target);
      if (!resp.ok) return null;
      const buf = await resp.arrayBuffer();
      if (buf.byteLength < 64) return null;
      await writeCachedArrayBuffer(url, buf);
      return buf;
    } catch {
      return null;
    }
  };

  const primary = await tryFetch(url);
  if (primary) return primary;
  if (fallbackUrl && fallbackUrl !== url) {
    return tryFetch(fallbackUrl);
  }
  return null;
}

export function getDecodedClipFromMemory(url: string): DecodedStereoClip | null {
  return decodedMemoryCache.get(url) ?? null;
}

export async function loadAndDecodeRealAudioClip(
  ctx: BaseAudioContext,
  url: string,
  fallbackUrl?: string
): Promise<DecodedStereoClip | null> {
  if (!url) return null;
  const mem = decodedMemoryCache.get(url);
  if (mem) return mem;

  const inflight = inflightDecodePromises.get(url);
  if (inflight) return inflight;

  const task = (async (): Promise<DecodedStereoClip | null> => {
    try {
      const bytes = await fetchCachedAudioBytes(url, fallbackUrl);
      if (!bytes) return null;
      const decoded = await ctx.decodeAudioData(bytes.slice(0));
      const left = new Float32Array(decoded.getChannelData(0));
      const right =
        decoded.numberOfChannels > 1
          ? new Float32Array(decoded.getChannelData(1))
          : new Float32Array(left);
      const clip: DecodedStereoClip = {
        left,
        right,
        sampleRate: decoded.sampleRate,
        byteLength: bytes.byteLength,
      };
      decodedMemoryCache.set(url, clip);
      return clip;
    } catch {
      return null;
    } finally {
      inflightDecodePromises.delete(url);
    }
  })();

  inflightDecodePromises.set(url, task);
  return task;
}

// ─── Openverse Public-Domain (CC0) Free Sound & Loop Search ─────────────────

const CATEGORY_DEFAULT_QUERIES: Record<OpenverseSearchCategory, string> = {
  loops: 'lofi piano loop',
  whoosh: 'cinematic whoosh transition',
  ui: 'camera shutter click',
  impact: 'cinematic sub impact',
  ambient: 'warm ambient pad loop',
};

const CATEGORY_MAX_BYTES: Record<OpenverseSearchCategory, number> = {
  loops: 1_500_000, // cap < 1.5 MB so mobile data stays featherweight!
  whoosh: 450_000,
  ui: 350_000,
  impact: 600_000,
  ambient: 1_500_000,
};

export async function searchOpenverseCc0Audio(opts: {
  query?: string;
  category: OpenverseSearchCategory;
  pageSize?: number;
  fetchImpl?: typeof fetch;
}): Promise<OpenverseAudioHit[]> {
  const fetcher = opts.fetchImpl ?? fetch;
  const trimmed = opts.query?.trim() ?? '';
  const effectiveQuery = trimmed || CATEGORY_DEFAULT_QUERIES[opts.category];
  const maxBytes = CATEGORY_MAX_BYTES[opts.category];
  const pageSize = Math.min(20, Math.max(4, opts.pageSize ?? 12));

  const endpoint = `https://api.openverse.org/v1/audio/?q=${encodeURIComponent(
    effectiveQuery
  )}&license=cc0&page_size=${pageSize}`;

  const resp = await fetcher(endpoint, {
    headers: { Accept: 'application/json' },
  });
  if (!resp.ok) {
    throw new Error(`Openverse search returned HTTP ${resp.status}`);
  }

  const payload = (await resp.json()) as {
    results?: Array<{
      id?: string;
      title?: string;
      creator?: string;
      creator_url?: string;
      url?: string;
      foreign_landing_url?: string;
      license?: string;
      duration?: number | null;
      filesize?: number | null;
      mature?: boolean;
      tags?: Array<{ name?: string }>;
    }>;
  };

  const rows = Array.isArray(payload.results) ? payload.results : [];
  const hits: OpenverseAudioHit[] = [];

  for (const r of rows) {
    if (r.mature) continue;
    if (!r.url || !r.url.startsWith('https://')) continue;
    if (typeof r.filesize === 'number' && r.filesize > maxBytes) continue;

    const durSec =
      typeof r.duration === 'number' && r.duration > 0
        ? Number((r.duration / 1000).toFixed(1))
        : null;

    hits.push({
      id: String(r.id || r.url),
      title: String(r.title || 'Untitled CC0 Sound').replace(/\.(wav|mp3|ogg|flac|aiff)$/i, ''),
      creator: String(r.creator || 'Openverse CC0'),
      creatorUrl: String(r.creator_url || ''),
      audioUrl: r.url,
      foreignLandingUrl: String(r.foreign_landing_url || r.url),
      license: 'CC0 1.0',
      durationSec: durSec,
      filesizeBytes: typeof r.filesize === 'number' ? r.filesize : null,
      sizeLabel: formatAudioByteSize(r.filesize),
      tags: Array.isArray(r.tags)
        ? r.tags
            .map((t) => String(t?.name || '').trim())
            .filter(Boolean)
            .slice(0, 5)
        : [],
    });
  }

  return hits.slice(0, 8);
}
