/**
 * GLB metadata reader (Macro 3D Phase 3, v0.13.7).
 *
 * Synchronously reads an uploaded `.glb` (or embedded JSON `.gltf`) data URL
 * and returns the real scene-graph node names + embedded animation clip names
 * so the in-app agent (`inspectLayer`) and the Inspector's GLB tree can show
 * exact names instead of guessing (proposal Phase 3.3).
 *
 * Pure binary/JSON parsing — no THREE/GLTFLoader, no network, deterministic.
 */

export interface GlbMetadata {
  /** Unique non-empty node names in document order (first occurrence wins). */
  nodeNames: string[];
  /** Clip names; unnamed clips fall back to `clip<N>` (0-based index). */
  clipNames: string[];
}

function decodeDataUrl(dataUrl: string): Uint8Array | null {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return null;
  const meta = dataUrl.slice(0, comma);
  const payload = dataUrl.slice(comma + 1);
  if (meta.includes(';base64')) {
    const binary = typeof atob === 'function' ? atob(payload) : Buffer.from(payload, 'base64').toString('binary');
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  try {
    const text = decodeURIComponent(payload);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
    return bytes;
  } catch {
    return null;
  }
}

/** GLB container → JSON chunk (12-byte header, magic 'glTF', little-endian chunk length). */
function parseGlbJson(bytes: Uint8Array): string | null {
  if (bytes.length < 20) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67) return null; // 'glTF'
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunkLength = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    offset += 8;
    if (offset + chunkLength > bytes.length) return null;
    if (chunkType === 0x4e4f534a) {
      // JSON chunk — trim trailing NUL/space padding.
      const jsonBytes = bytes.subarray(offset, offset + chunkLength);
      let end = jsonBytes.length;
      while (end > 0 && (jsonBytes[end - 1] === 0x20 || jsonBytes[end - 1] === 0x00)) end--;
      try {
        return new TextDecoder().decode(jsonBytes.subarray(0, end));
      } catch {
        return null;
      }
    }
    offset += chunkLength;
  }
  return null;
}

function collectMetadata(gltf: unknown): GlbMetadata | null {
  if (!gltf || typeof gltf !== 'object') return null;
  const data = gltf as { nodes?: unknown; animations?: unknown };
  const nodeNames: string[] = [];
  const seen = new Set<string>();
  if (Array.isArray(data.nodes)) {
    for (const node of data.nodes) {
      const name = node && typeof node === 'object' ? (node as { name?: unknown }).name : undefined;
      if (typeof name === 'string' && name && !seen.has(name)) {
        seen.add(name);
        nodeNames.push(name);
      }
    }
  }
  const clipNames: string[] = [];
  if (Array.isArray(data.animations)) {
    data.animations.forEach((anim, index) => {
      const name = anim && typeof anim === 'object' ? (anim as { name?: unknown }).name : undefined;
      clipNames.push(typeof name === 'string' && name ? name : `clip${index}`);
    });
  }
  return { nodeNames, clipNames };
}

/**
 * Reads node + clip names from a GLB/GLTF data URL. Returns `null` for
 * unreadable/garbage payloads (callers treat that as "no metadata", never a
 * throw — an agent must not fail a doc because a model is opaque).
 */
export function readGlbMetadata(dataUrl: string | undefined | null): GlbMetadata | null {
  if (!dataUrl) return null;
  try {
    const bytes = decodeDataUrl(dataUrl);
    if (!bytes || bytes.length < 2) return null;
    let json: string | null = null;
    if (bytes.length >= 4) {
      const magic = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true);
      if (magic === 0x46546c67) json = parseGlbJson(bytes); // 'glTF' little-endian
    }
    if (!json) {
      // Embedded JSON .gltf data URL (or raw JSON payload).
      const head = String.fromCharCode(...bytes.subarray(0, Math.min(64, bytes.length))).trimStart();
      if (!head.startsWith('{')) return null;
      json = new TextDecoder().decode(bytes);
    }
    return collectMetadata(JSON.parse(json));
  } catch {
    return null;
  }
}
