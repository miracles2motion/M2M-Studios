/**
 * ParametricScript3D → .glb export (Wave 2 / spec §2.5 G5: "valid .glb").
 *
 * Compiles the script (lazy, cached), builds the named-node group and
 * serialises it with three's GLTFExporter, then validates the container:
 * magic/version/total length, a JSON chunk, and every part name present as
 * a node — the names `glbNodeOverrides[]` explode/spin against.
 */
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { buildParametricGroup, compileParametric } from '../parametric/sceneBridge';

export interface ParametricGlbExport {
  bytes: Uint8Array;
  /** Node names found in the GLB JSON chunk (part names + scene nodes). */
  nodeNames: string[];
}

/** Parse the GLB container and assert it carries every expected node name. */
export function validateParametricGlb(bytes: Uint8Array, expectedNames: readonly string[]): string[] {
  if (bytes.length < 28) throw new Error(`glb too small (${bytes.length} bytes)`);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const MAGIC = 0x46546c67; // 'glTF'
  const JSON_CHUNK = 0x4e4f534a; // 'JSON'
  if (dv.getUint32(0, true) !== MAGIC) throw new Error('bad glb magic');
  if (dv.getUint32(4, true) !== 2) throw new Error(`unsupported glb version ${dv.getUint32(4, true)}`);
  const total = dv.getUint32(8, true);
  if (total !== bytes.length) throw new Error(`glb length mismatch: header ${total} vs bytes ${bytes.length}`);
  const chunkLen = dv.getUint32(12, true);
  const chunkType = dv.getUint32(16, true);
  if (chunkType !== JSON_CHUNK) throw new Error('glb first chunk is not JSON');
  if (20 + chunkLen > bytes.length) throw new Error('glb JSON chunk overruns the buffer');
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + chunkLen))) as {
    nodes?: Array<{ name?: string }>;
    meshes?: unknown[];
    asset?: { version?: string };
  };
  if (!json.asset || json.asset.version !== '2.0') throw new Error('glb JSON asset.version != 2.0');
  if (!Array.isArray(json.nodes) || json.nodes.length === 0) throw new Error('glb has no nodes');
  const names = new Set(json.nodes.map((n) => n.name).filter((n): n is string => Boolean(n)));
  for (const expected of expectedNames) {
    if (!names.has(expected)) throw new Error(`glb missing node '${expected}'`);
  }
  return [...names];
}

/** Compile + export a ParametricScript3D source as a validated .glb. */
export async function exportParametricGlb(script: string): Promise<ParametricGlbExport> {
  const compiled = await compileParametric(script);
  if (!compiled.ok) {
    throw new Error(
      `parametric compile failed: ${compiled.errors[0] ? `${compiled.errors[0].message} (line ${compiled.errors[0].line})` : 'unknown'}`
    );
  }
  const group = buildParametricGroup(compiled);
  const exporter = new GLTFExporter();
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    exporter.parse(
      group,
      (result) => {
        if (result instanceof ArrayBuffer) resolve(result);
        else reject(new Error('GLTFExporter returned a JSON scene; expected binary'));
      },
      (err) => reject(err instanceof Error ? err : new Error(String(err))),
      { binary: true }
    );
  });
  const bytes = new Uint8Array(buffer);
  const nodeNames = validateParametricGlb(bytes, compiled.parts.map((p) => p.name));
  return { bytes, nodeNames };
}
