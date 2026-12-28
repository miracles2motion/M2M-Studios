/**
 * v0.14.30 (§2): THE one eager Pack/Skill import modal, opened
 * synchronously by the Studio banner and the Marketplace button alike
 * (see `packImportModalStore`). Tapping the trigger ALWAYS shows this
 * modal first; only then does the user tap "Choose file" — a native
 * `<label>` inside the open modal — so no picker ever depends on a
 * CustomEvent → lazy-host gesture chain (the v0.14.29 silent drop).
 *
 * - File tab: `<input type="file" multiple>` with NO `accept` attribute
 *   (Android/MIUI DocumentsUI drops selections for `.md`/`text/markdown`
 *   accepts — the working Projects→Import JSON accepts only
 *   `.json,application/json`, a first-class Android type) and an
 *   sr-only (opacity-0, never `display:none`) presentation. Files are
 *   copied out and fully read BEFORE `input.value` resets.
 * - Paste tab: textarea → the exact same sniff/parse/review/commit
 *   pipeline. 100% picker-proof.
 * - Live status inside the modal (`Selected: …`, `Detected format: …`)
 *   and a red alert box with the exact error (modal stays open) —
 *   nothing fails silently; every stage logs `pack_import_*` telemetry.
 * Pack results continue into the shared `PackImportReviewModal` review
 * step; Skill results delegate to the host pane's existing skill flow
 * (Marketplace collision handling) or explain themselves (Studio).
 */
import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Upload, X } from 'lucide-react';
import { PackImportReviewModal, type PackImportConfirmMode } from '../marketplace/PackImportReviewModal';
import type { SkillImportDiagnostics, TasteSkillSpec } from '../marketplace/tasteSkillTypes';
import { showAppToast } from '../shell/appToast';
import { useStudioStore } from '../store/studioStore';
import { parsePackAssetRef, type PackManifest } from '../types/packSchema';
import { importFilesUnified, readImportFiles, type PackImportInputFile } from './packImport';
import type { PackParseIssue } from './packMarkdownIO';
import {
  closePackImportModal,
  getPackImportModalRequest,
  subscribePackImportModal,
  type PackImportModalRequest,
} from './packImportModalStore';
import { getInstalledPack, installPack } from './packStore';

export interface PackImportModalProps {
  /**
   * Marketplace mount passes its established Skill save/collision flow;
   * the Studio mount omits it and skills get an in-modal explanation.
   */
  onSkillResult?: (skill: TasteSkillSpec, diagnostics: SkillImportDiagnostics | null, sourceLabel: string) => void;
}

interface PendingPack {
  manifest: PackManifest;
  issues: PackParseIssue[];
  binaries: Record<string, string>;
  sourceLabel: string;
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

const errorBoxStyle: React.CSSProperties = {
  padding: '10px 12px',
  borderRadius: 'var(--m2m-radius-md)',
  border: '1px solid var(--m2m-danger-border)',
  background: 'var(--m2m-danger-bg)',
  color: 'var(--m2m-danger-text)',
  fontSize: '12.5px',
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
};

export const PackImportModal: React.FC<PackImportModalProps> = ({ onSkillResult }) => {
  const inputId = useId().replace(/:/g, '');
  const [request, setRequest] = useState<PackImportModalRequest | null>(() => getPackImportModalRequest());
  const [tab, setTab] = useState<'file' | 'paste'>('file');
  const [selectedLine, setSelectedLine] = useState<string | null>(null);
  const [detectedLine, setDetectedLine] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [pendingPack, setPendingPack] = useState<PendingPack | null>(null);
  const [showReview, setShowReview] = useState(false);
  const wasOpenRef = useRef(false);
  // Supersede guard: a newer pick/paste invalidates an in-flight read/parse
  // (the old pane's importRequest counter, preserved through the move).
  const readRequestRef = useRef(0);

  useEffect(() => subscribePackImportModal(setRequest), []);

  // Fresh stage on every open.
  useEffect(() => {
    if (request && !wasOpenRef.current) {
      setTab('file');
      setSelectedLine(null);
      setDetectedLine(null);
      setErrorText(null);
      setPasteText('');
      setPendingPack(null);
      setShowReview(false);
    }
    wasOpenRef.current = request !== null;
  }, [request]);

  if (!request) return null;
  const source = request.source;

  const failWith = (stage: string, reason: string) => {
    logPackEvent('pack_import_failed', { source, stage, reason });
    setDetectedLine(null);
    setErrorText(reason);
  };

  const processInputs = async (inputs: PackImportInputFile[], request?: number) => {
    let result;
    try {
      result = await importFilesUnified(inputs);
    } catch (error) {
      if (request !== undefined && request !== readRequestRef.current) return;
      failWith('parse', error instanceof Error ? error.message : 'Import failed while parsing the selected input.');
      return;
    }
    if (request !== undefined && request !== readRequestRef.current) return;
    if (result.kind === 'pack') {
      const skipped = result.issues.filter((issue) => issue.severity === 'error').length;
      logPackEvent('pack_import_parsed', {
        source,
        packId: result.manifest.id,
        revision: result.manifest.revision,
        assetCount: result.manifest.assets.length,
        skippedBlocks: skipped,
      });
      setDetectedLine(
        `Detected format: Pack (${result.manifest.id} r${result.manifest.revision}) · ${result.manifest.assets.length} assets · ${skipped} skipped`,
      );
      setErrorText(null);
      setPendingPack({ manifest: result.manifest, issues: result.issues, binaries: result.binaries, sourceLabel: result.sourceLabel });
      setShowReview(true);
      return;
    }
    if (result.kind === 'skill') {
      const skill = result.skill;
      const errorCount = skill.diagnostics?.errors.length ?? 0;
      setDetectedLine(`Detected format: Skill · ${skill.components.length} components · ${errorCount} errors`);
      if (onSkillResult) {
        onSkillResult(skill, result.diagnostics, result.sourceLabel);
        closePackImportModal();
        return;
      }
      failWith(
        'parse',
        `"${result.sourceLabel}" is a Skill, not a Pack. Open Marketplace → + Import Skill / Pack to install it with its assets.`,
      );
      return;
    }
    const detail = result.issues.filter((issue) => issue.severity === 'error').map((issue) => issue.message).join('\n');
    setDetectedLine('Detected format: unrecognized input');
    failWith('parse', detail ? `${result.message}\n${detail}` : result.message);
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    // Copy the File objects FIRST (v0.14.30 §1): resetting input.value
    // before the reads resolve can invalidate the live FileList on
    // Android Chrome/WebView. Reset happens in `finally`, after reading.
    const files = Array.from(input.files ?? []);
    if (files.length === 0) {
      setSelectedLine(null);
      failWith('read', 'No file selected — the picker returned nothing. Try "Select file from device..." again, or use the Paste tab.');
      return;
    }
    setPendingPack(null);
    setShowReview(false);
    setErrorText(null);
    setDetectedLine(null);
    setSelectedLine(
      `Selected: ${files.map((f) => f.name).join(', ')} (${files[0].size} B, mime: "${files[0].type}")`,
    );
    logPackEvent('pack_import_started', {
      source,
      filename: files[0].name,
      sizeBytes: files[0].size,
      mimeType: files[0].type || '',
    });
    const request = ++readRequestRef.current;
    try {
      const inputs = await readImportFiles(files);
      if (request !== readRequestRef.current) return; // superseded by a newer pick
      await processInputs(inputs, request);
    } catch (error) {
      if (request !== readRequestRef.current) return;
      failWith('read', error instanceof Error ? error.message : `Could not read "${files[0].name}".`);
    } finally {
      input.value = '';
    }
  };

  const handlePasteReview = async () => {
    const text = pasteText.trim();
    if (!text) {
      failWith('read', 'Nothing to import yet — paste a .pack.md, .SKILL.md, or Skill JSON first.');
      return;
    }
    const sizeBytes = new TextEncoder().encode(text).length;
    setPendingPack(null);
    setShowReview(false);
    setErrorText(null);
    setDetectedLine(null);
    setSelectedLine(`Selected: pasted text (${sizeBytes} B, mime: "text/plain")`);
    logPackEvent('pack_import_started', { source, filename: 'pasted-text', sizeBytes, mimeType: 'text/plain' });
    const request = ++readRequestRef.current;
    await processInputs([{ name: 'pasted.pack.md', text, mimeType: 'text/plain', sizeBytes }], request);
  };

  const confirmPack = (mode: PackImportConfirmMode) => {
    if (!pendingPack) return;
    let outcome;
    try {
      outcome = installPack(pendingPack.manifest, {
        mode: mode === 'install' ? undefined : mode,
        binaries: pendingPack.binaries,
      });
    } catch (error) {
      // Back to the picker stage with the exact error visible (never a
      // silent close); the parsed pack stays put for a retry.
      setShowReview(false);
      failWith('persist', error instanceof Error ? error.message : 'Pack install failed.');
      return;
    }
    logPackEvent('pack_import_committed', {
      source,
      packId: outcome.saved.id,
      revision: outcome.saved.revision,
      mode: outcome.mode,
    });
    const hydratedLayers = countOpenFilmRefs(pendingPack.manifest.id);
    const verb = outcome.mode === 'updated' ? 'Updated' : outcome.mode === 'copied' ? 'Imported as copy' : 'Installed';
    showAppToast(
      hydratedLayers > 0
        ? `${verb} "${outcome.saved.name}" r${outcome.saved.revision} — hydrated ${hydratedLayers} layer${hydratedLayers === 1 ? '' : 's'} in the open film.`
        : `${verb} "${outcome.saved.name}" r${outcome.saved.revision} (${outcome.saved.assets.length} assets) — films referencing it now hydrate live.`,
      'info',
    );
    setPendingPack(null);
    setShowReview(false);
    closePackImportModal();
  };

  // The review modal renders as a sibling overlay (z-90 > this shell's 85)
  // rather than replacing this modal, so the live Selected/Detected status
  // lines stay mounted underneath — cancelling the review returns here
  // with the detected format still visible (§2 status contract).
  // v0.15.0 (§A.1): portaled to document.body — the Marketplace hub's
  // swipe track is transformed, which silently re-anchors `fixed`
  // descendants and shoved this dialog ~85% off-screen on mobile.
  return createPortal(
    <>
    <div
      data-testid="pack-import-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Import a pack or skill"
      style={{
        position: 'fixed', inset: 0, zIndex: 85,
        background: 'rgba(8, 10, 18, 0.66)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '16px',
      }}
      onClick={closePackImportModal}
    >
      <div
        className="m2m-card"
        style={{
          maxWidth: 'min(520px, calc(100vw - 32px))', width: '100%', maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto',
          padding: '18px', background: 'var(--m2m-bg-surface)',
          display: 'flex', flexDirection: 'column', gap: '12px',
        }}
        onClick={(event) => event.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
          <div>
            <div style={{ fontSize: '16px', fontWeight: 800 }}>Import Pack / Skill</div>
            <div style={{ fontSize: '12px', color: 'var(--m2m-text-secondary)', marginTop: '2px' }}>
              Choose a <span className="m2m-mono">.pack.md</span> / <span className="m2m-mono">.zip</span> bundle or paste its text — format is detected from content.
            </div>
          </div>
          <button
            type="button"
            className="m2m-btn"
            data-testid="pack-import-close"
            aria-label="Close import"
            onClick={closePackImportModal}
          >
            <X size={15} />
          </button>
        </div>

        <div role="tablist" aria-label="Import source" style={{ display: 'flex', gap: '6px' }}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'file'}
            data-testid="pack-import-tab-file"
            className={`m2m-btn ${tab === 'file' ? 'm2m-btn-primary' : ''}`}
            style={{ fontSize: '12px' }}
            onClick={() => setTab('file')}
          >
            <Upload size={13} /> Upload File
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'paste'}
            data-testid="pack-import-tab-paste"
            className={`m2m-btn ${tab === 'paste' ? 'm2m-btn-primary' : ''}`}
            style={{ fontSize: '12px' }}
            onClick={() => setTab('paste')}
          >
            Paste Text
          </button>
        </div>

        {tab === 'file' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {/* v0.14.30: NO accept attribute (Android/MIUI drops .md selects) +
                sr-only presentation (never display:none) + native label click. */}
            <input
              id={inputId}
              data-testid="pack-import-file-input"
              type="file"
              multiple
              style={{ position: 'absolute', width: '1px', height: '1px', opacity: 0, overflow: 'hidden', pointerEvents: 'none' }}
              aria-hidden="true"
              tabIndex={-1}
              onChange={(event) => void handleFileChange(event)}
            />
            <label htmlFor={inputId} className="m2m-btn m2m-btn-primary" style={{ fontSize: '13px', alignSelf: 'flex-start', cursor: 'pointer' }}>
              <Upload size={14} /> Select file from device...
            </label>
            <span style={{ fontSize: '11.5px', color: 'var(--m2m-text-muted)' }}>
              .pack.md, .SKILL.md, .zip bundles, and Skill JSON — detected from content, no extension filtering.
            </span>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <textarea
              data-testid="pack-import-paste-text"
              aria-label="Paste pack or skill text"
              placeholder="Paste .pack.md, .SKILL.md, or Skill JSON here…"
              rows={10}
              value={pasteText}
              onChange={(event) => setPasteText(event.target.value)}
              style={{
                width: '100%', boxSizing: 'border-box', resize: 'vertical',
                padding: '10px', borderRadius: 'var(--m2m-radius-md)',
                border: '1px solid var(--m2m-border-strong)',
                background: 'var(--m2m-bg-inset)', color: 'var(--m2m-text-primary)',
                fontFamily: 'var(--m2m-font-mono, monospace)', fontSize: '12px',
              }}
            />
            <button
              type="button"
              className="m2m-btn m2m-btn-primary"
              data-testid="pack-import-paste-review"
              style={{ fontSize: '13px', alignSelf: 'flex-start' }}
              onClick={() => void handlePasteReview()}
            >
              Review &amp; Import
            </button>
          </div>
        )}

        {selectedLine && (
          <div data-testid="pack-import-status-selected" className="m2m-mono" style={{ fontSize: '12px', color: 'var(--m2m-text-secondary)', wordBreak: 'break-all' }}>
            {selectedLine}
          </div>
        )}
        {detectedLine && (
          <div data-testid="pack-import-status-detected" className="m2m-mono" style={{ fontSize: '12px', color: 'var(--m2m-text-secondary)', wordBreak: 'break-all' }}>
            {detectedLine}
          </div>
        )}
        {errorText && (
          <div role="alert" data-testid="pack-import-error" style={errorBoxStyle}>
            {errorText}
          </div>
        )}
        {pendingPack && !showReview && (
          <button
            type="button"
            className="m2m-btn m2m-btn-primary"
            data-testid="pack-import-review-again"
            style={{ fontSize: '13px', alignSelf: 'flex-start' }}
            onClick={() => { setErrorText(null); setShowReview(true); }}
          >
            Review &amp; install “{pendingPack.manifest.name}”
          </button>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="m2m-btn" style={{ fontSize: '12px' }} onClick={closePackImportModal}>
            Cancel
          </button>
        </div>
      </div>
    </div>
    {pendingPack && showReview && (
      <PackImportReviewModal
        manifest={pendingPack.manifest}
        issues={pendingPack.issues}
        binariesCount={Object.keys(pendingPack.binaries).length}
        existing={getInstalledPack(pendingPack.manifest.id) ?? null}
        sourceLabel={pendingPack.sourceLabel}
        onConfirm={confirmPack}
        onCancel={() => setShowReview(false)}
      />
    )}
    </>,
    document.body,
  );
};
