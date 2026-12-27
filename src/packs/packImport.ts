/**
 * Unified `+ Import Skill / Pack` intake (v0.14.23) — one entrypoint that
 * auto-detects every supported artifact and routes it to the right loader:
 *
 *   - `.pack.md` (Pack v1 markdown)        → `parsePackMarkdown` (bad asset
 *     fences are skipped with per-block diagnostics, never fatal)
 *   - `.zip` bundle (`<id>.pack.md` + binary payloads, or skill JSON pair)
 *     → JSZip extraction; GLB/texture payloads become relative-path data
 *     URLs for the pack store sidecar
 *   - `.SKILL.md` / skill markdown         → legacy `compileTasteSkillImport`
 *   - `skill.json` + `components.json`     → legacy skill pair compilation
 *   - `openui-1.0` design-system JSON      → `compileOpenUiDesignSystem`
 *
 * Skill-shaped inputs return a compiled `TasteSkillSpec` (the pre-existing
 * Marketplace save/collision flow is untouched); pack-shaped inputs return
 * a validated `PackManifest` for the review modal (update vs copy via
 * `diffPacks`/`mergePackUpdate`).
 */
import JSZip from 'jszip';
import { compileOpenUiDesignSystem } from '../marketplace/openUiCompiler';
import { compileTasteSkillImport, isSkillPackageJson } from '../marketplace/skillImport';
import type { SkillImportDiagnostics, TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import type { PackManifest } from '../types/packSchema';
import {
  exportPackMarkdown,
  isPackMarkdown,
  parsePackMarkdown,
  type PackParseIssue,
} from './packMarkdownIO';

export interface PackImportInputFile {
  name: string;
  text?: string;
  bytes?: ArrayBuffer;
  /** Picker-reported MIME type (often `""` on Android `content://` URIs). */
  mimeType?: string;
  /** File size in bytes (telemetry). */
  sizeBytes?: number;
}

export type UnifiedImportResult =
  | { kind: 'pack'; manifest: PackManifest; issues: PackParseIssue[]; binaries: Record<string, string>; sourceLabel: string }
  | { kind: 'skill'; skill: TasteSkillSpec; diagnostics: SkillImportDiagnostics | null; sourceLabel: string }
  | { kind: 'error'; message: string; issues: PackParseIssue[] };

const MIME_BY_EXT: Record<string, string> = {
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  json: 'application/json',
};

function mimeForPath(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

function bytesToDataUrl(bytes: ArrayBuffer, mimeType: string): string {
  const view = new Uint8Array(bytes);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < view.length; i += chunk) {
    binary += String.fromCharCode(...view.subarray(i, i + chunk));
  }
  return `data:${mimeType};base64,${btoa(binary)}`;
}

/**
 * Strict pack sniff: a `.pack.md` filename, `packVersion: "1.0"` frontmatter,
 * or `m2m-asset:` fences. (A SKILL.md with an `id:` frontmatter key must NOT
 * be mistaken for a pack.)
 */
export function looksLikePackMarkdown(name: string, text: string): boolean {
  if (/\.pack\.md$/i.test(name)) return true;
  if (/packVersion:\s*["']?1\.0/.test(text.slice(0, 4000))) return true;
  if (/```json\s+m2m-asset:/.test(text)) return true;
  return isPackMarkdown(text) && /```json\s+m2m-asset:/.test(text);
}

function isZipFile(file: PackImportInputFile): boolean {
  return /\.zip$/i.test(file.name) || (!file.text && Boolean(file.bytes));
}

async function importZip(file: PackImportInputFile): Promise<UnifiedImportResult> {
  if (!file.bytes) return { kind: 'error', message: `Could not read "${file.name}".`, issues: [] };
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file.bytes);
  } catch (error) {
    return { kind: 'error', message: `"${file.name}" is not a readable ZIP bundle: ${error instanceof Error ? error.message : String(error)}`, issues: [] };
  }
  const entries = Object.values(zip.files).filter((entry) => !entry.dir);
  const byName = new Map(entries.map((entry) => [entry.name.replace(/^\.\//, ''), entry]));

  // 1) Pack markdown inside the bundle (Full view round-trips losslessly).
  const packEntryName = entries
    .map((entry) => entry.name)
    .find((name) => /\.pack\.md$/i.test(name))
    ?? entries.map((entry) => entry.name).find((name) => /\.md$/i.test(name));
  let packText: string | null = null;
  if (packEntryName) {
    const candidate = await byName.get(packEntryName.replace(/^\.\//, ''))!.async('string');
    if (looksLikePackMarkdown(packEntryName, candidate)) packText = candidate;
  }
  if (packText !== null) {
    const parsed = parsePackMarkdown(packText);
    if (!parsed.manifest) {
      return {
        kind: 'error',
        message: `Pack inside "${file.name}" did not validate. ${parsed.issues.filter((i) => i.severity === 'error').length} blocking issue(s) — individual bad asset blocks are listed below.`,
        issues: parsed.issues,
      };
    }
    const manifest = parsed.manifest;
    const wanted = new Set<string>([
      ...(manifest.binaryAssets ?? []).map((b) => b.relativePath.replace(/^\.\//, '')),
      ...manifest.assets.flatMap((asset) => (asset.kind === 'prop3d' && asset.glbRelativePath ? [asset.glbRelativePath.replace(/^\.\//, '')] : [])),
    ]);
    const binaries: Record<string, string> = {};
    for (const entry of entries) {
      const rel = entry.name.replace(/^\.\//, '');
      const isPayload = wanted.has(rel) || /\.(glb|gltf|png|jpe?g|webp)$/i.test(rel);
      if (!isPayload || /\.pack\.md$/i.test(rel)) continue;
      const bytes = await entry.async('arraybuffer');
      binaries[rel] = bytesToDataUrl(bytes, mimeForPath(rel));
    }
    return { kind: 'pack', manifest, issues: parsed.issues, binaries, sourceLabel: file.name };
  }

  // 2) Skill JSON pair inside the bundle.
  const jsonEntries = entries.filter((entry) => /\.json$/i.test(entry.name));
  if (jsonEntries.length > 0) {
    const texts = new Map<string, string>();
    for (const entry of jsonEntries) texts.set(entry.name.replace(/^\.\//, ''), await entry.async('string'));
    return importSkillFromTexts([], [...texts.entries()].map(([name, text]) => ({ name, text })), file.name);
  }

  return { kind: 'error', message: `"${file.name}" contains no .pack.md or skill JSON to import.`, issues: [] };
}

interface JsonEntry { name: string; data: unknown }

function parseJsonEntries(files: PackImportInputFile[]): { entries: JsonEntry[]; errors: string[] } {
  const entries: JsonEntry[] = [];
  const errors: string[] = [];
  for (const file of files) {
    if (!/\.json$/i.test(file.name) || file.text === undefined) continue;
    try {
      entries.push({ name: file.name, data: JSON.parse(file.text) as unknown });
    } catch (error) {
      errors.push(`"${file.name}" is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { entries, errors };
}

function isOpenUiEntry(entry: JsonEntry): boolean {
  return Boolean(entry.data && typeof entry.data === 'object' && !Array.isArray(entry.data)
    && (entry.data as Record<string, unknown>).openuiTheme);
}

function compileSkillOutcome(compiled: TasteSkillSpec, sourceLabel: string): UnifiedImportResult {
  return { kind: 'skill', skill: compiled, diagnostics: compiled.diagnostics ?? null, sourceLabel };
}

function importSkillFromTexts(mdFiles: PackImportInputFile[], jsonFiles: PackImportInputFile[], sourceLabel: string): UnifiedImportResult {
  const { entries, errors } = parseJsonEntries(jsonFiles);
  if (errors.length > 0 && entries.length === 0) {
    return { kind: 'error', message: errors.join(' '), issues: [] };
  }
  const md = mdFiles.find((file) => file.text !== undefined);
  const kit = entries.find((entry) => Array.isArray(entry.data) || /components\.json$/i.test(entry.name));
  const full = entries.find((entry) => entry !== kit && isSkillPackageJson(entry.data));
  const openUi = entries.find(isOpenUiEntry);

  try {
    if (md) {
      return compileSkillOutcome(
        compileTasteSkillImport({ markdown: md.text, filename: md.name, packageJson: full?.data, componentsJson: kit?.data }).skill,
        sourceLabel,
      );
    }
    if (openUi) {
      const compiled = compileOpenUiDesignSystem(openUi.data, entries.find((entry) => entry !== openUi)?.data);
      return compileSkillOutcome({ ...compiled, diagnostics: compileTasteSkillImport({ packageJson: compiled }).diagnostics }, sourceLabel);
    }
    if (full || kit) {
      return compileSkillOutcome(
        compileTasteSkillImport({
          packageJson: (full ?? kit)!.data,
          componentsJson: kit && kit !== full ? kit.data : undefined,
          filename: (full ?? kit)!.name,
        }).skill,
        sourceLabel,
      );
    }
    if (entries.length > 0) {
      const compiled = compileOpenUiDesignSystem(entries[0].data, entries[1]?.data);
      return compileSkillOutcome({ ...compiled, diagnostics: compileTasteSkillImport({ packageJson: compiled }).diagnostics }, sourceLabel);
    }
  } catch (error) {
    return { kind: 'error', message: error instanceof Error ? error.message : 'Failed to compile the imported Skill.', issues: [] };
  }
  return { kind: 'error', message: 'No recognizable Skill (.SKILL.md, skill.json + components.json, or openui-1.0 JSON) found in the selected files.', issues: [] };
}

/** Route a multi-file selection through the unified importer. */
export async function importFilesUnified(files: PackImportInputFile[]): Promise<UnifiedImportResult> {
  if (files.length === 0) return { kind: 'error', message: 'No files selected.', issues: [] };

  const zipFile = files.find(isZipFile);
  if (zipFile) return importZip(zipFile);

  const textFiles = files.filter((file) => file.text !== undefined);
  const mdFiles = textFiles.filter((file) => /\.(md|markdown|txt)$/i.test(file.name));
  const jsonFiles = textFiles.filter((file) => /\.json$/i.test(file.name));

  // Pack markdown wins over skill markdown (strict sniff, §4).
  const packFile = mdFiles.find((file) => looksLikePackMarkdown(file.name, file.text!))
    ?? textFiles.find((file) => looksLikePackMarkdown(file.name, file.text!));
  if (packFile) {
    const parsed = parsePackMarkdown(packFile.text!);
    if (parsed.manifest) {
      return { kind: 'pack', manifest: parsed.manifest, issues: parsed.issues, binaries: {}, sourceLabel: packFile.name };
    }
    return {
      kind: 'error',
      message: `Pack "${packFile.name}" did not validate. ${parsed.issues.filter((i) => i.severity === 'error').length} blocking issue(s) — see details. Individual bad asset blocks were skipped where possible.`,
      issues: parsed.issues,
    };
  }

  return importSkillFromTexts(mdFiles, jsonFiles, files.map((f) => f.name).join(', '));
}

/** Build a portable `.zip` bundle (`<id>.pack.md` Full + binary payloads). */
export async function buildPackZip(manifest: PackManifest, binaries: Record<string, string> = {}): Promise<Blob> {
  const zip = new JSZip();
  zip.file(`${manifest.id}.pack.md`, exportPackMarkdown(manifest, 'full'));
  for (const [relativePath, dataUrl] of Object.entries(binaries)) {
    const comma = dataUrl.indexOf(',');
    if (comma < 0) continue;
    zip.file(relativePath, dataUrl.slice(comma + 1), { base64: true });
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

/** FileReader fallback when `file.arrayBuffer()` throws (some Android WebViews). */
function readFileViaFileReader(file: File): Promise<ArrayBuffer> {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error(`Could not read "${file.name}".`));
    reader.readAsArrayBuffer(file);
  });
}

async function readFileBytes(file: File): Promise<ArrayBuffer> {
  try {
    return await file.arrayBuffer();
  } catch {
    return readFileViaFileReader(file);
  }
}

/**
 * Browser `File` → importer input. v0.14.29 (§1): ZIP detection sniffs the
 * `PK\x03\x04` magic bytes, NOT the filename — Android Chrome pickers
 * frequently rename bundles (`bundle.zip (1)`, `.txt` suffixes,
 * `content://` URIs with `file.type === ""`) and the old name-only check
 * fed binary garbage into the text path. Text decoding uses UTF-8 with
 * replacement fallback (never throws on odd encodings).
 * v0.14.30 (§1): callers must COPY the File list first and reset
 * `input.value` only AFTER this resolves (Android invalidates a live
 * FileList on reset); a FileReader fallback covers WebViews where
 * `arrayBuffer()` throws.
 */
export async function readImportFiles(fileList: FileList | File[]): Promise<PackImportInputFile[]> {
  const files = Array.from(fileList);
  return Promise.all(files.map(async (file) => {
    const bytes = await readFileBytes(file);
    const head = new Uint8Array(bytes.slice(0, 2));
    const isZipBytes = head.length === 2 && head[0] === 0x50 && head[1] === 0x4b;
    const base = { name: file.name, mimeType: file.type || undefined, sizeBytes: file.size };
    if (isZipBytes || /\.zip$/i.test(file.name)) return { ...base, bytes };
    return { ...base, text: new TextDecoder('utf-8').decode(bytes) };
  }));
}
