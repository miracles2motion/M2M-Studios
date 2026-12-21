import { ingestDocAssets, parseAssetLibrary } from '../assets/projectAssetLibrary';
import { openDB, type IDBPDatabase } from 'idb';
import {
  PROJECT_TRASH_RETENTION_MS,
  createEmptyIntentLedger,
  creativeBriefSchema,
  createdWithSchema,
  implementationPlanSchema,
  intentLedgerSchema,
  motionDocSchema,
  migrateLoadedProjectRecord,
  normalizeMotionDoc,
  projectRecordSchema,
  type ProjectRecord,
  type AIFlightEntry,
} from '../types/motionDoc';
import { redactSecrets } from './redactSecrets';
import { migrateLegacyVectorMacros } from '../export/legacyVectorMacros';
import {
  ASSET_REF_PREFIX,
  collectMatchingStrings,
  extractAssetRefs,
  isAssetRef,
  replaceAssetRefs,
} from './assetRefs';

const DB_NAME = 'm2m-studio-db';
/** v2 (Gate G2 / spec §1.2): adds the content-addressed `assets` blob store —
 *  project rows keep only `asset://<sha256>` refs; blobs are shared across
 *  projects and stream in after mount. */
const DB_VERSION = 2;
const STORE_PROJECTS = 'projects';
const STORE_ASSETS = 'assets';
const FIRST_RUN_SEEDED_KEY = 'm2m_first_run_seeded_v2';

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          const store = db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains(STORE_ASSETS)) {
          // Out-of-line keys: key = sha256 hex of the data URL, value = data URL.
          db.createObjectStore(STORE_ASSETS);
        }
      },
    });
  }
  return dbPromise;
}

/**
 * Write-ahead blob put (Gate G2): a project row must never reference a hash
 * that is missing from the assets store. Existing hashes are skipped, so
 * identical uploads across projects are stored once.
 */
async function putAssetBlobs(blobs: Map<string, string>): Promise<void> {
  if (blobs.size === 0) return;
  const db = await getDb();
  const tx = db.transaction(STORE_ASSETS, 'readwrite');
  const store = tx.objectStore(STORE_ASSETS);
  await Promise.all(
    Array.from(blobs.entries(), async ([hash, data]) => {
      const existing = await store.get(hash);
      if (existing === undefined) store.put(data, hash);
    })
  );
  await tx.done;
}

/** Read every `asset://` ref found in `record` from the blob store (hash → data). */
export async function readAssetBlobsForRefs(record: unknown): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const refs = collectMatchingStrings(record, isAssetRef);
  if (refs.size === 0) return out;
  const db = await getDb();
  const tx = db.transaction(STORE_ASSETS, 'readonly');
  const store = tx.objectStore(STORE_ASSETS);
  await Promise.all(
    Array.from(refs, async (ref) => {
      const hash = ref.slice(ASSET_REF_PREFIX.length);
      const data = await store.get(hash);
      if (typeof data === 'string') out.set(hash, data);
    })
  );
  await tx.done;
  return out;
}

export async function appendProjectFlight(projectId: string, entry: AIFlightEntry): Promise<void> {
  const db = await getDb(); const tx = db.transaction(STORE_PROJECTS, 'readwrite');
  const record = await tx.store.get(projectId);
  if (record) { record.aiFlightLog = [...(record.aiFlightLog ?? []).slice(-49), redactSecrets(entry)]; await tx.store.put(record); }
  await tx.done;
}

/**
 * Non-destructive recovery & M1 -> M2 freeform layer upgrader
 */
export interface RecoverOptions {
  /** List-view fast path: keep docs byte-identical to storage (no normalize).
      normalizeMotionDoc is O(beats x layers) with auto-layout + instance
      expansion; running it for every project on every hub load is the
      90-project lag. Full normalization still runs on openProject/getProject. */
  light?: boolean;
}

/**
 * v0.14.0 (Gate G2): save-side validation stamp. When saveProject has run the
 * document through motionDocSchema + normalizeMotionDoc and written the exact
 * bytes it validated, it stamps `validatedAt === updatedAt` with
 * `validationVersion`. recoverProjectRecord then skips the O(beats×layers)
 * zod re-parse + normalize on open — an O(1) stamp check instead. Any record
 * without a matching stamp (legacy saves, imports, other writers) falls
 * through to the full validating path unchanged.
 */
const VALIDATION_STAMP_VERSION = 2;

export function recoverProjectRecord(raw: unknown, opts?: RecoverOptions): ProjectRecord | null {
  const stamped = raw as { validationVersion?: unknown; validatedAt?: unknown; updatedAt?: unknown; doc?: unknown } | null;
  if (
    stamped &&
    stamped.validationVersion === VALIDATION_STAMP_VERSION &&
    typeof stamped.validatedAt === 'number' &&
    stamped.validatedAt === stamped.updatedAt &&
    stamped.doc &&
    typeof stamped.doc === 'object' &&
    Array.isArray((stamped.doc as { beats?: unknown }).beats)
  ) {
    // Bytes unchanged since the save that validated + normalized them.
    return migrateLoadedProjectRecord(stamped as unknown as ProjectRecord);
  }
  const migrated = migrateLegacyVectorMacros(raw);
  const strict = projectRecordSchema.safeParse(migrated);
  if (strict.success) {
    return migrateLoadedProjectRecord({
      ...strict.data,
      doc: opts?.light ? strict.data.doc : normalizeMotionDoc(strict.data.doc),
    });
  }

  if (!migrated || typeof migrated !== 'object') return null;
  const candidate = migrated as Record<string, unknown>;
  const id = typeof candidate.id === 'string' && candidate.id.length > 0 ? candidate.id : `proj_${Date.now()}`;
  const docResult = motionDocSchema.safeParse(candidate.doc);
  if (!docResult.success) return null;

  const now = Date.now();
  return migrateLoadedProjectRecord({
    id,
    sourceTemplateId: typeof candidate.sourceTemplateId === 'string' ? candidate.sourceTemplateId : undefined,
    createdAt: typeof candidate.createdAt === 'number' ? candidate.createdAt : now,
    updatedAt: typeof candidate.updatedAt === 'number' ? candidate.updatedAt : now,
    trashedAt:
      typeof candidate.trashedAt === 'number'
        ? candidate.trashedAt
        : candidate.trashedAt === null
        ? null
        : undefined,
    doc: opts?.light ? docResult.data : normalizeMotionDoc(docResult.data),
    ...(candidate.assetLibrary !== undefined ? { assetLibrary: parseAssetLibrary(candidate.assetLibrary) } : {}),
    rail: Array.isArray(candidate.rail) ? (candidate.rail as ProjectRecord['rail']) : [],
    opLog: Array.isArray(candidate.opLog) ? (candidate.opLog as ProjectRecord['opLog']) : [],
    aiFlightLog: Array.isArray(candidate.aiFlightLog) ? (candidate.aiFlightLog as ProjectRecord['aiFlightLog']) : [],
    intentLedger: intentLedgerSchema.safeParse(candidate.intentLedger).success
      ? intentLedgerSchema.parse(candidate.intentLedger)
      : createEmptyIntentLedger(),
    creativeBrief: creativeBriefSchema.safeParse(candidate.creativeBrief).success ? creativeBriefSchema.parse(candidate.creativeBrief) : undefined,
    createdWith: createdWithSchema.safeParse(candidate.createdWith).success ? createdWithSchema.parse(candidate.createdWith) : undefined,
    // The build state must survive a reload like everything else (owner
    // incident: a crashed tab mid-build reloaded to find the plan, the
    // Manual/Auto mode and the blueprint gone — the film was fine, the
    // plan panel was empty and nothing could resume).
    blueprint:
      candidate.blueprint && typeof candidate.blueprint === 'object' &&
      typeof (candidate.blueprint as { shotsSummary?: unknown }).shotsSummary === 'string' &&
      typeof (candidate.blueprint as { approved?: unknown }).approved === 'boolean' &&
      typeof (candidate.blueprint as { updatedAt?: unknown }).updatedAt === 'number'
        ? (candidate.blueprint as ProjectRecord['blueprint'])
        : undefined,
    implementationPlan: implementationPlanSchema.safeParse(candidate.implementationPlan).success
      ? implementationPlanSchema.parse(candidate.implementationPlan)
      : undefined,
    // buildMode is deprecated (Auto-only): intentionally not carried forward.
  });
}

/**
 * Automatically purges any trashed project whose `trashedAt` age >= 3 days (`PROJECT_TRASH_RETENTION_MS`).
 */
export async function purgeExpiredTrashProjects(nowMs = Date.now()): Promise<number> {
  const db = await getDb();
  const all = await db.getAll(STORE_PROJECTS);
  let purgedCount = 0;
  for (const item of all) {
    const rec = recoverProjectRecord(item, { light: true });
    if (
      rec &&
      typeof rec.trashedAt === 'number' &&
      rec.trashedAt > 0 &&
      nowMs - rec.trashedAt >= PROJECT_TRASH_RETENTION_MS
    ) {
      await db.delete(STORE_PROJECTS, rec.id);
      purgedCount += 1;
    }
  }
  return purgedCount;
}

export async function listProjects(nowMs = Date.now()): Promise<ProjectRecord[]> {
  const db = await getDb();
  const all = await db.getAll(STORE_PROJECTS);
  const recovered: ProjectRecord[] = [];
  for (const item of all) {
    const rec = recoverProjectRecord(item, { light: true });
    if (!rec) continue;
    if (typeof rec.trashedAt === 'number' && rec.trashedAt > 0 && nowMs - rec.trashedAt >= PROJECT_TRASH_RETENTION_MS) {
      await db.delete(STORE_PROJECTS, rec.id);
      continue;
    }
    recovered.push(rec);
  }
  if (recovered.length === 0) {
    const alreadySeeded =
      typeof window !== 'undefined' && window.localStorage.getItem(FIRST_RUN_SEEDED_KEY) === '1';
    if (!alreadySeeded) {
      if (typeof window !== 'undefined') window.localStorage.setItem(FIRST_RUN_SEEDED_KEY, '1');
      // v0.14.0 (G1): first-run seed loads the template registry lazily so the
      // dashboard entry graph ships zero starter/lab film JSON.
      const { createStarterProjectRecord } = await import('../data/starterProjects');
      const starter = createStarterProjectRecord('editorial-pacing-9x16');
      await saveProject(starter);
      return [starter];
    }
    return [];
  }
  return recovered
    .filter((p) => !p.trashedAt)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function listTrashedProjects(nowMs = Date.now()): Promise<ProjectRecord[]> {
  const db = await getDb();
  const all = await db.getAll(STORE_PROJECTS);
  const trashed: ProjectRecord[] = [];
  for (const item of all) {
    const rec = recoverProjectRecord(item, { light: true });
    if (!rec || typeof rec.trashedAt !== 'number' || rec.trashedAt <= 0) continue;
    if (nowMs - rec.trashedAt >= PROJECT_TRASH_RETENTION_MS) {
      await db.delete(STORE_PROJECTS, rec.id);
      continue;
    }
    trashed.push(rec);
  }
  return trashed.sort((a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0));
}

export async function moveProjectToTrash(
  id: string,
  trashedAtMs = Date.now()
): Promise<ProjectRecord | null> {
  const existing = await getProject(id);
  if (!existing) return null;
  const db = await getDb();
  const sanitized = redactSecrets({
    ...existing,
    doc: normalizeMotionDoc(existing.doc),
    trashedAt: trashedAtMs,
  });
  await db.put(STORE_PROJECTS, sanitized);
  return sanitized;
}

export async function restoreProjectFromTrash(id: string): Promise<ProjectRecord | null> {
  const existing = await getProject(id);
  if (!existing) return null;
  const db = await getDb();
  const restored: ProjectRecord = {
    ...existing,
    trashedAt: null,
    updatedAt: Date.now(),
    doc: normalizeMotionDoc(existing.doc),
  };
  const sanitized = redactSecrets(restored);
  await db.put(STORE_PROJECTS, sanitized);
  return sanitized;
}

export async function emptyTrashedProjects(): Promise<number> {
  const trashed = await listTrashedProjects();
  const db = await getDb();
  for (const rec of trashed) {
    await db.delete(STORE_PROJECTS, rec.id);
  }
  return trashed.length;
}

export async function getProject(id: string): Promise<ProjectRecord | null> {
  const db = await getDb();
  const raw = await db.get(STORE_PROJECTS, id);
  if (!raw) return null;
  const rec = recoverProjectRecord(raw);
  if (!rec) return null;
  // Gate G2: swap any `asset://` refs for their blobs (identity no-op when the
  // record carries none, so the O(1) stamp fast path above stays free).
  const blobs = await readAssetBlobsForRefs(rec);
  return replaceAssetRefs(rec, blobs);
}

/**
 * Gate G2 manifest open (spec §1.2): recover ONLY — `asset://` refs stay in
 * place so the open path never waits on blob reads. The studio store streams
 * blobs in the background (readAssetBlobsForRefs + replaceAssetRefs) and
 * re-applies them to the LIVE record so mid-window edits survive.
 */
export async function getProjectManifest(id: string): Promise<ProjectRecord | null> {
  const db = await getDb();
  const raw = await db.get(STORE_PROJECTS, id);
  if (!raw) return null;
  return recoverProjectRecord(raw);
}

export async function saveProject(project: ProjectRecord): Promise<ProjectRecord> {
  // The asset library holds base64 binary (GLB, images, fonts). It is kept out of the secret redactor, because
  // redaction rewrites any substring that looks like a token. Everything else is still redacted as before.
  const { assetLibrary, ...rest } = project;
  const normalizedDoc = normalizeMotionDoc(rest.doc);
  const now = Date.now();
  // Blueprint R7: record any document asset the library does not know yet, so every existing uploader is covered at save.
  const library = ingestDocAssets(normalizedDoc, parseAssetLibrary(assetLibrary), new Date(now).toISOString());
  const sanitized = {
    ...redactSecrets({ ...rest, doc: normalizedDoc, updatedAt: now }),
    ...(library.assets.length > 0 || assetLibrary !== undefined ? { assetLibrary: library } : {}),
  } as ProjectRecord;
  if (typeof indexedDB === 'undefined') {
    return sanitized;
  }
  const db = await getDb();
  // Gate G2 blob split: heavy data URLs leave the row (refs in, blobs written
  // first so a row never dangles); identical uploads dedupe by sha256.
  const { value: stored, blobs } = await extractAssetRefs(sanitized);
  await putAssetBlobs(blobs);
  // G2: stamp the record only when the exact stored bytes validate, so the
  // next open can trust them without a full schema re-parse.
  const validated = motionDocSchema.safeParse(stored.doc).success;
  const stamped = validated
    ? ({ ...stored, validationVersion: VALIDATION_STAMP_VERSION, validatedAt: now } as ProjectRecord & { validationVersion: number; validatedAt: number })
    : stored;
  await db.put(STORE_PROJECTS, stamped);
  return sanitized;
}

export async function deleteProject(id: string): Promise<void> {
  const db = await getDb();
  await db.delete(STORE_PROJECTS, id);
}

export async function duplicateProject(id: string): Promise<ProjectRecord | null> {
  const existing = await getProject(id);
  if (!existing) return null;
  const now = Date.now();
  const copy: ProjectRecord = {
    ...JSON.parse(JSON.stringify(existing)),
    id: `proj_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    sourceTemplateId: undefined,
    trashedAt: null,
    createdAt: now,
    updatedAt: now,
    doc: {
      ...existing.doc,
      title: `${existing.doc.title} (Copy)`,
    },
  };
  return saveProject(copy);
}
