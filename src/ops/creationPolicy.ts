import { assembly3dSchema, type MotionDoc, type StageLayer } from '../types/motionDoc';
import { parsePackAssetRef } from '../types/packSchema';

export const RETIRED_WIDGETS = new Set(['ClayDominoChain', 'ExpressiveClayOrb', 'Text3DMonument']);

/**
 * Approved model3d foreground assemblies — derived from assembly3dSchema so
 * the import/authoring guards can never lag the validator (v0.14.5: this list
 * previously omitted ParametricScript3D and rejected valid showcase imports).
 */
export const APPROVED_MODEL3D_ASSEMBLIES: ReadonlySet<string> = new Set<string>(assembly3dSchema.options);
const MAX_GLB_BYTES = 25 * 1024 * 1024;

export function isRetiredAsset(layer: Pick<StageLayer, 'kind' | 'assembly3d' | 'widgetKind'> & { thingInstance?: { thingId?: string }; assetRef?: string }, definitions?: unknown): boolean {
  const validThing = !layer.assembly3d && typeof layer.thingInstance?.thingId === 'string' && Array.isArray(definitions) && definitions.some((def) => def && typeof def === 'object' && (def as { id?: unknown }).id === layer.thingInstance!.thingId);
  // Pack v1 (v0.14.27 hotfix): a `model3d` layer carrying a valid `assetRef`
  // and NO explicit `assembly3d` is a Pack reference — geometry lives in the
  // Pack (hydrated at render, Smart Placeholder when missing), never in the
  // film. Exempt exactly like `thingInstance`; an explicit retired
  // `assembly3d` on the same layer is still rejected below.
  const validPackRef = !layer.assembly3d && typeof layer.assetRef === 'string' && layer.assetRef.trim().length > 0 && parsePackAssetRef(layer.assetRef) !== null;
  return layer.kind === 'model3d'
    ? !validThing && !validPackRef && !APPROVED_MODEL3D_ASSEMBLIES.has(layer.assembly3d ?? '')
    : layer.kind === 'widget' && RETIRED_WIDGETS.has(layer.widgetKind ?? '');
}

export function validateNewAuthoring(next: MotionDoc, base: MotionDoc, allowUserUploads = false): void {
  if (next.beats.length > Math.max(128, base.beats.length)) throw new Error('Create at most 128 beats in a new film.');
  const uploads = new Set(base.beats.flatMap((beat) => beat.layers).filter((layer) => layer.assembly3d === 'CustomGlb' && layer.glbDataUrl).map((layer) => layer.glbDataUrl));
  const preExistingRetired = new Set(
    base.beats.flatMap((beat) => beat.layers).filter((layer) => isRetiredAsset(layer, base.thingDefinitions)).map((layer) => `${layer.id}:${layer.kind}:${layer.assembly3d ?? ''}:${layer.widgetKind ?? ''}`)
  );
  const beats = new Set<string>();
  for (const beat of next.beats) {
    if (beats.has(beat.id)) throw new Error(`Duplicate beat ID: ${beat.id}`);
    beats.add(beat.id);
    const ids = new Set<string>();
    for (const layer of beat.layers) {
      if (ids.has(layer.id)) throw new Error(`Duplicate layer ID: ${layer.id}`);
      ids.add(layer.id);
      const retiredKey = `${layer.id}:${layer.kind}:${layer.assembly3d ?? ''}:${layer.widgetKind ?? ''}`;
      if (isRetiredAsset(layer, next.thingDefinitions) && !(allowUserUploads && preExistingRetired.has(retiredKey))) {
        throw new Error('Unsupported foreground 3D assembly. Use an approved procedural primitive, voxel swarm, parametric geometry (Extrude3D, Lathe3D, Tube3D), an existing rig, or a human-uploaded GLB.');
      }
      if (layer.kind === 'model3d' && layer.assembly3d === 'CustomGlb' && (!layer.glbDataUrl || !uploads.has(layer.glbDataUrl) && !(allowUserUploads && layer.glbDataUrl.startsWith('data:')))) throw new Error('A CustomGlb layer must reference a GLB already uploaded by the user. Upload a model in Add before asking the agent to use it.');
      if (layer.kind === 'model3d' && layer.assembly3d !== 'CustomGlb' && layer.glbDataUrl) throw new Error('Only a user-uploaded CustomGlb layer may contain GLB bytes. Procedural primitives and swarms do not accept external assets.');
    }
  }
}

function validateGlbJson(json: Record<string, any>): void {
  if (json.asset?.version !== '2.0') throw new Error('Use a GLB or self-contained glTF 2.0 model.');
  for (const entry of [...(json.buffers ?? []), ...(json.images ?? [])]) if (entry.uri && !String(entry.uri).startsWith('data:')) throw new Error('Embed external buffers and textures before uploading the GLB.');
}

/** Validate an embedded Skill model without fetching any referenced asset. */
export function validateEmbeddedSkillGlb(dataUrl: string): void {
  if (!dataUrl.startsWith('data:')) throw new Error('Skill models must embed a self-contained GLB data URL.');
  const comma = dataUrl.indexOf(',');
  if (comma < 0) throw new Error('The embedded GLB data URL is invalid.');
  const header = dataUrl.slice(0, comma), payload = dataUrl.slice(comma + 1);
  const base64 = /;base64$/i.test(header);
  const encodedLimit = base64 ? 4 * Math.ceil(MAX_GLB_BYTES / 3) : MAX_GLB_BYTES * 3;
  if (payload.length > encodedLimit) throw new Error('GLB uploads are limited to 25 MB.');
  let bytes: Uint8Array;
  if (base64) {
    try { const binary = atob(payload); bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0)); }
    catch { throw new Error('The embedded GLB data URL has invalid base64.'); }
  } else {
    try { bytes = new TextEncoder().encode(decodeURIComponent(payload)); }
    catch { throw new Error('The embedded GLB data URL is invalid.'); }
  }
  if (bytes.byteLength > MAX_GLB_BYTES) throw new Error('GLB uploads are limited to 25 MB.');
  const leading = new TextDecoder().decode(bytes.subarray(0, 32)).trimStart();
  if (leading.startsWith('{')) { validateGlbJson(JSON.parse(new TextDecoder().decode(bytes))); return; }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== bytes.byteLength) throw new Error('Upload a valid, self-contained GLB 2.0 file.');
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== 0x4e4f534a || jsonLength > bytes.byteLength - 20) throw new Error('The GLB JSON chunk is invalid.');
  validateGlbJson(JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength)).trim()));
}

export async function readUserGlb(file: File): Promise<string> {
  if (file.size > MAX_GLB_BYTES) throw new Error('GLB uploads are limited to 25 MB.');
  const bytes = await file.arrayBuffer();
  const header = new DataView(bytes);
  let json: Record<string, any>;
  if (/\.gltf$/i.test(file.name)) json = JSON.parse(new TextDecoder().decode(bytes));
  else {
    if (bytes.byteLength < 20 || header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== bytes.byteLength) throw new Error('Upload a valid, self-contained GLB 2.0 file.');
    const jsonLength = header.getUint32(12, true);
    if (header.getUint32(16, true) !== 0x4e4f534a || jsonLength > bytes.byteLength - 20) throw new Error('The GLB JSON chunk is invalid.');
    json = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonLength)).trim());
  }
  validateGlbJson(json);
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read the GLB.'));
    reader.onerror = () => reject(new Error('Could not read the GLB.'));
    reader.readAsDataURL(file);
  });
}
