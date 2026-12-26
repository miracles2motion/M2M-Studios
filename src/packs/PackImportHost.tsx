/**
 * Pack v1 (v0.14.29 §1/§4): APP-LEVEL pack import host, mounted once in
 * `App.tsx` behind a lazy boundary (entry-graph gate G1), exactly like
 * `EditAssetHost`. It owns the ONE persistent `<input type="file">` and
 * the `PackImportReviewModal` for every surface:
 *
 * - The Studio missing-pack banner dispatches `m2m:import-pack`; this host
 *   opens the picker. The input never unmounts with banner/popover state —
 *   the v0.14.28 banner-local input + `.pack.md`-only `accept` made the
 *   Android Chrome picker close silently with no event at all.
 * - `accept` is permissive and format detection is by CONTENT sniffing
 *   (frontmatter / `m2m-asset:` fences / ZIP `PK` magic), never by
 *   `file.type` or filename suffix.
 * - Success AND failure are unmistakable: a toast (`Installed … — hydrated
 *   N layers` or the plain error) plus `pack_import_*` flight-recorder
 *   events. Exceptions are never swallowed.
 * - On commit the pack store notifies (`m2m:packs-changed`); the open
 *   Studio session re-hydrates live and the banner dismisses itself.
 */
import React, { useEffect, useRef, useState } from 'react';
import { PackImportReviewModal, type PackImportConfirmMode } from '../marketplace/PackImportReviewModal';
import { showAppToast } from '../shell/appToast';
import { useStudioStore } from '../store/studioStore';
import { parsePackAssetRef } from '../types/packSchema';
import { importFilesUnified, readImportFiles, type PackImportInputFile } from './packImport';
import { PACK_IMPORT_EVENT, type PackImportRequestDetail } from './packImportEvents';
import { getInstalledPack, installPack, onPackStorePersistenceError } from './packStore';
import type { PackManifest } from '../types/packSchema';
import type { PackParseIssue } from './packMarkdownIO';

export { PACK_IMPORT_EVENT, requestPackImport } from './packImportEvents';

/** Permissive picker accept (v0.14.29): never compound `.pack.md` alone. */
export const PACK_IMPORT_ACCEPT = '.md,.txt,.json,.zip,text/markdown,text/plain,application/json,application/zip';

interface PendingPackImport {
  manifest: PackManifest;
  issues: PackParseIssue[];
  binaries: Record<string, string>;
  sourceLabel: string;
  source: string;
}

/** Flight-recorder telemetry (v0.14.29 §4): pack lifecycle is never silent. */
function logPackEvent(event: string, detail: Record<string, unknown>): void {
  try {
    useStudioStore.getState().recordUIEvent(event, detail);
  } catch {
    /* store unavailable (SSR/tests) — telemetry must never break import */
  }
}

function countOpenFilmRefs(packId: string): number {
  try {
    const doc = useStudioStore.getState().activeProject?.doc;
    if (!doc) return 0;
    let count = 0;
    for (const beat of doc.beats) {
      for (const layer of beat.layers) {
        if (layer.assetRef && parsePackAssetRef(layer.assetRef)?.packId === packId) count += 1;
      }
    }
    return count;
  } catch {
    return 0;
  }
}

export const PackImportHost: React.FC = () => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const sourceRef = useRef<string>('studio_banner');
  const [pending, setPending] = useState<PendingPackImport | null>(null);

  useEffect(() => {
    const onRequest = (event: Event) => {
      const detail = (event as CustomEvent<PackImportRequestDetail>).detail;
      if (detail?.source) sourceRef.current = detail.source;
      inputRef.current?.click();
    };
    if (typeof window === 'undefined') return;
    window.addEventListener(PACK_IMPORT_EVENT, onRequest);
    // Async IndexedDB failures (post-local-write) surface loudly too.
    onPackStorePersistenceError((error) => {
      logPackEvent('pack_import_failed', { stage: 'persist-async', reason: error.message });
      showAppToast(`Pack storage failed: ${error.message}`, 'error');
    });
    return () => {
      window.removeEventListener(PACK_IMPORT_EVENT, onRequest);
      onPackStorePersistenceError(null);
    };
  }, []);

  const handleFiles = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = event.target.files;
    // Reset FIRST (v0.14.29): re-selecting the same file must re-fire change.
    event.target.value = '';
    if (!fileList || fileList.length === 0) return;
    const source = sourceRef.current;
    const first = fileList[0];
    logPackEvent('pack_import_started', {
      source,
      filename: first.name,
      sizeBytes: first.size,
      mimeType: first.type || '',
    });
    try {
      const inputs: PackImportInputFile[] = await readImportFiles(fileList);
      const result = await importFilesUnified(inputs);
      if (result.kind === 'pack') {
        logPackEvent('pack_import_parsed', {
          source,
          packId: result.manifest.id,
          revision: result.manifest.revision,
          assetCount: result.manifest.assets.length,
          skippedBlocks: result.issues.filter((issue) => issue.severity === 'error').length,
        });
        setPending({ manifest: result.manifest, issues: result.issues, binaries: result.binaries, sourceLabel: result.sourceLabel, source });
        return;
      }
      if (result.kind === 'skill') {
        const reason = `"${result.sourceLabel}" is a Skill, not a Pack — use Marketplace → + Import Skill / Pack to install it with its assets.`;
        logPackEvent('pack_import_failed', { source, stage: 'parse', reason: 'skill-not-pack' });
        showAppToast(reason, 'error');
        return;
      }
      logPackEvent('pack_import_failed', { source, stage: 'parse', reason: result.message });
      const detail = result.issues.filter((issue) => issue.severity === 'error').map((issue) => issue.message).join('\n');
      showAppToast(detail ? `${result.message}\n${detail}` : result.message, 'error');
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Pack import failed.';
      logPackEvent('pack_import_failed', { source, stage: 'read', reason });
      showAppToast(reason, 'error');
    }
  };

  const confirmImport = (mode: PackImportConfirmMode) => {
    if (!pending) return;
    try {
      const outcome = installPack(pending.manifest, {
        mode: mode === 'install' ? undefined : mode,
        binaries: pending.binaries,
      });
      logPackEvent('pack_import_committed', {
        source: pending.source,
        packId: outcome.saved.id,
        revision: outcome.saved.revision,
        mode: outcome.mode,
      });
      const hydratedLayers = countOpenFilmRefs(pending.manifest.id);
      const verb = outcome.mode === 'updated' ? 'Updated' : outcome.mode === 'copied' ? 'Imported as copy' : 'Installed';
      showAppToast(
        hydratedLayers > 0
          ? `${verb} "${outcome.saved.name}" r${outcome.saved.revision} — hydrated ${hydratedLayers} layer${hydratedLayers === 1 ? '' : 's'} in the open film.`
          : `${verb} "${outcome.saved.name}" r${outcome.saved.revision} (${outcome.saved.assets.length} assets) — films referencing it now hydrate live.`,
        'info',
      );
      setPending(null);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Pack install failed.';
      logPackEvent('pack_import_failed', { source: pending.source, stage: 'persist', reason });
      showAppToast(reason, 'error');
      setPending(null);
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        data-testid="pack-import-input"
        type="file"
        accept={PACK_IMPORT_ACCEPT}
        aria-label="Import a pack file (.pack.md or .zip bundle)"
        style={{ display: 'none' }}
        onChange={(event) => void handleFiles(event)}
      />
      {pending && (
        <PackImportReviewModal
          manifest={pending.manifest}
          issues={pending.issues}
          binariesCount={Object.keys(pending.binaries).length}
          existing={getInstalledPack(pending.manifest.id) ?? null}
          sourceLabel={pending.sourceLabel}
          onConfirm={confirmImport}
          onCancel={() => setPending(null)}
        />
      )}
    </>
  );
};
