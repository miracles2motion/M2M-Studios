import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Sparkles, Star, Trash2, Upload, X } from 'lucide-react';
import { M2M_CREATE_SKILL_GUIDE_MD } from './skillAuthoringGuide';
import { M2M_CREATE_PACK_GUIDE_MD } from '../packs/packAuthoringGuide';
import { SkillArtworkPreview } from './SkillArtworkPreview';
import { SkillDetailSheet } from './SkillDetailSheet';
import { PackImportReviewModal, type PackImportConfirmMode } from './PackImportReviewModal';
import { PackLibraryPane } from './PackLibraryPane';
import { pickReadableInk } from './wcagContrast';
import type { SkillImportDiagnostics, TasteSkillSpec } from './tasteSkillTypes';
import { availableSkillId, getLibrarySkillById, getSkillById, listMarketplaceSkills, listLibrarySkills, removeSkillFromLibrary, saveSkillToLibrary, toggleStarSkill, skillRevisionKey } from './tasteSkillsRegistry';
import { useSkillDeleteConfirmation } from './SkillDeleteConfirmation';
import { CopyDiagnosticsButton } from '../shell/CopyDiagnosticsButton';
import { importFilesUnified, readImportFiles } from '../packs/packImport';
import { getInstalledPack, installPack, listInstalledPacks, PACKS_CHANGED_EVENT, removePack } from '../packs/packStore';
import { useStudioStore } from '../store/studioStore';

/** Flight-recorder telemetry (v0.14.29 §4): pack lifecycle is never silent. */
function logPackEvent(event: string, detail: Record<string, unknown>): void {
  try {
    useStudioStore.getState().recordUIEvent(event, detail);
  } catch {
    /* store unavailable — telemetry must never break import */
  }
}
import type { PackParseIssue } from '../packs/packMarkdownIO';
import type { PackManifest } from '../types/packSchema';

interface PendingPackImport {
  manifest: PackManifest;
  issues: PackParseIssue[];
  binaries: Record<string, string>;
  sourceLabel: string;
}

export type MarketplaceFilterId = 'all' | '2d-editorial-ui' | '2d-3d-hybrid' | 'os-design-systems';

export interface MarketplaceHubPaneProps {
  onUseInNewFilm: (skill: TasteSkillSpec) => void;
}

export const MarketplaceHubPane: React.FC<MarketplaceHubPaneProps> = ({ onUseInNewFilm }) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [subTab, setSubTab] = useState<'discover' | 'library' | 'packs'>('discover');
  const [filter, setFilter] = useState<MarketplaceFilterId>('all');
  const [revision, setRevision] = useState(0);
  const [selectedSkill, setSelectedSkill] = useState<TasteSkillSpec | null>(null);
  const [importNotice, setImportNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [importDiagnostics, setImportDiagnostics] = useState<SkillImportDiagnostics | null>(null);
  const [pendingImport, setPendingImport] = useState<TasteSkillSpec | null>(null);
  const [pendingPack, setPendingPack] = useState<PendingPackImport | null>(null);
  const [pendingTargetRevision, setPendingTargetRevision] = useState<string | undefined>();
  const importRequest = useRef(0);

  // Pack library changes made elsewhere (missing-pack banner) refresh this pane live.
  useEffect(() => {
    const onPacksChanged = () => setRevision((r) => r + 1);
    window.addEventListener(PACKS_CHANGED_EVENT, onPacksChanged);
    return () => window.removeEventListener(PACKS_CHANGED_EVENT, onPacksChanged);
  }, []);

  const marketplaceSkills = useMemo(() => listMarketplaceSkills(), [revision, subTab]);
  const librarySkills = useMemo(() => listLibrarySkills(), [revision, subTab]);
  const installedPacks = useMemo(() => listInstalledPacks(), [revision, subTab]);
  const libraryIds = useMemo(() => new Set(librarySkills.map((s) => s.id)), [librarySkills]);
  const isCatalogEmpty = subTab === 'library' ? librarySkills.length === 0 : marketplaceSkills.length === 0;

  const visibleSkills = useMemo(() => {
    const base = subTab === 'library' ? librarySkills : marketplaceSkills;
    return base.filter((skill) => {
      if (filter === 'all') return true;
      if (filter === '2d-editorial-ui') {
        return skill.dimensionProfile === '2d' && skill.category !== 'os-design-system';
      }
      if (filter === '2d-3d-hybrid') {
        return skill.dimensionProfile === '2d+3d' || skill.dimensionProfile === '3d';
      }
      if (filter === 'os-design-systems') {
        return skill.category === 'os-design-system';
      }
      return true;
    });
  }, [subTab, filter, marketplaceSkills, librarySkills]);

  const refresh = () => setRevision((r) => r + 1);

  const handleDeleteSkill = (skillId: string) => {
    const stored = getLibrarySkillById(skillId);
    if (!stored) return;
    removeSkillFromLibrary(skillId);
    setSelectedSkill((selected) => selected?.id === skillId && (subTab === 'library' || !marketplaceSkills.some((skill) => skill.id === skillId)) ? null : selected);
    setPendingImport((pending) => pending?.id === skillId ? null : pending);
    setImportDiagnostics(null);
    setImportNotice({ kind: 'ok', text: `Deleted "${stored.name}" from My Library.` });
    refresh();
  };

  const deletion = useSkillDeleteConfirmation(handleDeleteSkill);
  const handleToggleStar = (e: React.MouseEvent, skillId: string) => {
    e.stopPropagation();
    const stored = getLibrarySkillById(skillId);
    if (stored) { deletion.request(stored); return; }
    toggleStarSkill(skillId);
    refresh();
  };

  const finishImport = (compiled: TasteSkillSpec, collision?: 'copy' | 'update') => {
    let saved: TasteSkillSpec;
    try { saved = saveSkillToLibrary(compiled, collision === 'update' ? { collision, expectedRevision: pendingTargetRevision } : collision ? { collision } : undefined); }
    catch (error) { setImportNotice({ kind: 'error', text: error instanceof Error ? error.message : 'The target Skill changed; re-import and choose again.' }); return; }
    refresh();
    setSubTab('library');
    setPendingImport(null);
    setSelectedSkill(saved);
    setImportDiagnostics(saved.diagnostics ?? null);
    setImportNotice({ kind: 'ok', text: `Imported "${saved.name}" (${saved.components.length} components) into My Library${saved.id !== compiled.id ? ` as ${saved.id}` : ''}.` });
  };

  const confirmPackImport = (mode: PackImportConfirmMode) => {
    if (!pendingPack) return;
    let outcome;
    try {
      outcome = installPack(pendingPack.manifest, {
        mode: mode === 'install' ? undefined : mode,
        binaries: pendingPack.binaries,
      });
    } catch (error) {
      // v0.14.29: persistence failures (storage quota) surface loudly —
      // previously this throw escaped uncaught and the install vanished.
      const reason = error instanceof Error ? error.message : 'Pack install failed.';
      logPackEvent('pack_import_failed', { source: 'marketplace', stage: 'persist', reason });
      setPendingPack(null);
      setImportNotice({ kind: 'error', text: reason });
      return;
    }
    logPackEvent('pack_import_committed', {
      source: 'marketplace',
      packId: outcome.saved.id,
      revision: outcome.saved.revision,
      mode: outcome.mode,
    });
    setPendingPack(null);
    refresh();
    setSubTab('packs');
    setImportNotice({
      kind: 'ok',
      text: `${outcome.mode === 'updated' ? 'Updated' : outcome.mode === 'copied' ? 'Imported as copy' : 'Installed'} pack "${outcome.saved.name}" (${outcome.saved.id} r${outcome.saved.revision}, ${outcome.saved.assets.length} assets) into the Pack Library. Films referencing it now hydrate live.`,
    });
  };

  const handleImportFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    e.target.value = '';
    if (!fileList || fileList.length === 0) return;
    const request = ++importRequest.current;
    const firstFile = fileList[0];
    logPackEvent('pack_import_started', {
      source: 'marketplace',
      filename: firstFile.name,
      sizeBytes: firstFile.size,
      mimeType: firstFile.type || '',
    });
    try {
      setImportNotice(null); setImportDiagnostics(null); setPendingImport(null); setPendingPack(null);
      const inputs = await readImportFiles(fileList);
      if (request !== importRequest.current) return;
      // Unified intake: .pack.md / .zip → pack review; .SKILL.md / skill.json pair /
      // openui-1.0 JSON → the established Skill compile + collision flow.
      const result = await importFilesUnified(inputs);
      if (request !== importRequest.current) return;
      if (result.kind === 'error') {
        logPackEvent('pack_import_failed', { source: 'marketplace', stage: 'parse', reason: result.message });
        const detail = result.issues.filter((issue) => issue.severity === 'error').map((issue) => issue.message).join('\n');
        setImportNotice({ kind: 'error', text: detail ? `${result.message}\n${detail}` : result.message });
        return;
      }
      if (result.kind === 'pack') {
        logPackEvent('pack_import_parsed', {
          source: 'marketplace',
          packId: result.manifest.id,
          revision: result.manifest.revision,
          assetCount: result.manifest.assets.length,
          skippedBlocks: result.issues.filter((issue) => issue.severity === 'error').length,
        });
        setPendingPack({ manifest: result.manifest, issues: result.issues, binaries: result.binaries, sourceLabel: result.sourceLabel });
        setImportNotice({ kind: 'ok', text: `Pack "${result.manifest.name}" detected — review what's inside, then install, update, or copy.` });
        return;
      }
      const compiled = result.skill;
      setImportDiagnostics(result.diagnostics);
      if (compiled.diagnostics?.errors.length) {
        setPendingTargetRevision(skillRevisionKey(getSkillById(compiled.id)));
        setPendingImport(compiled);
        setImportNotice({ kind: 'error', text: 'Import contains errors. Review the diagnostics; explicitly save it only if you want to keep the incomplete result.' });
      } else if (getSkillById(compiled.id)) {
        setPendingTargetRevision(skillRevisionKey(getSkillById(compiled.id)));
        setPendingImport(compiled);
        setImportNotice({ kind: 'ok', text: `ID collision: "${compiled.id}" already exists. Update it explicitly or save a copy as "${availableSkillId(compiled.id)}".` });
      } else finishImport(compiled);
    } catch (err) {
      if (request !== importRequest.current) return;
      const reason = err instanceof Error ? err.message : 'Failed to import Skill, Pack, or OpenUI JSON.';
      logPackEvent('pack_import_failed', { source: 'marketplace', stage: 'read', reason });
      setImportNotice({ kind: 'error', text: reason });
    }
  };

  return (
    <div
      data-testid="marketplace-hub-pane"
      style={{
        maxWidth: '1260px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
      }}
    >
      <input
        ref={fileInputRef}
        data-testid="skill-import-input"
        aria-label="Import Skill, Pack, or Design System files (.pack.md, .zip, .SKILL.md, skill.json + components.json, openui-1.0 JSON)"
        type="file"
        multiple
        accept=".md,.txt,.json,.zip,text/markdown,text/plain,application/json,application/zip"
        style={{ display: 'none' }}
        onChange={(e) => void handleImportFiles(e)}
      />

      {/* Top Row: Heading + 2-Segment Sub-Tab Bar + Import Action */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <span className="m2m-label">ANTI-SLOP TASTE SKILLS &amp; DESIGN SYSTEMS</span>
          <h2
            style={{
              margin: 0,
              fontSize: '18px',
              fontWeight: 700,
              letterSpacing: '-0.02em',
              color: 'var(--m2m-text-primary)',
            }}
          >
            Skill Marketplace
          </h2>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {/* 2-Segment Sub-Tab Bar: Discover | My Library (N) */}
          <div
            role="tablist"
            aria-label="Marketplace Library Views"
            style={{
              display: 'inline-flex',
              padding: '3px',
              borderRadius: 'var(--m2m-radius-md)',
              background: 'var(--m2m-bg-inset)',
              border: '1px solid var(--m2m-border-subtle)',
              gap: '3px',
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'discover'}
              className={`m2m-btn ${subTab === 'discover' ? 'm2m-btn-primary' : 'm2m-btn-ghost'}`}
              style={{ height: '28px', padding: '0 12px', fontSize: '12px' }}
              onClick={() => setSubTab('discover')}
            >
              Discover
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'library'}
              className={`m2m-btn ${subTab === 'library' ? 'm2m-btn-primary' : 'm2m-btn-ghost'}`}
              style={{ height: '28px', padding: '0 12px', fontSize: '12px' }}
              onClick={() => setSubTab('library')}
            >
              My Library ({librarySkills.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'packs'}
              className={`m2m-btn ${subTab === 'packs' ? 'm2m-btn-primary' : 'm2m-btn-ghost'}`}
              style={{ height: '28px', padding: '0 12px', fontSize: '12px' }}
              onClick={() => setSubTab('packs')}
            >
              Packs ({installedPacks.length})
            </button>
          </div>

          <button
            type="button"
            className="m2m-btn"
            data-testid="download-skill-authoring-guide"
            style={{ height: '34px', padding: '0 12px', fontSize: '12px' }}
            onClick={() => {
              const blob = new Blob([M2M_CREATE_SKILL_GUIDE_MD], { type: 'text/markdown;charset=utf-8' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = 'm2m-create-a-skill-guide.md';
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
            title="Download a self-contained guide you can paste into any LLM to design your own M2M Skill"
          >
            <Download size={13} /> Skill Guide (.md)
          </button>

          <button
            type="button"
            className="m2m-btn"
            data-testid="download-pack-authoring-guide"
            style={{ height: '34px', padding: '0 12px', fontSize: '12px' }}
            onClick={() => {
              const blob = new Blob([M2M_CREATE_PACK_GUIDE_MD], { type: 'text/markdown;charset=utf-8' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = 'm2m-create-a-pack-guide.md';
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
            title="Download a self-contained guide you can paste into any LLM to design your own M2M Pack (.pack.md / .zip)"
          >
            <Download size={13} /> Pack Guide (.md)
          </button>

          <button
            type="button"
            className="m2m-btn"
            style={{ height: '34px', padding: '0 12px', fontSize: '12px' }}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={13} /> + Import Skill / Pack
          </button>
        </div>
      </div>

      {/* Filter Pills */}
      {subTab !== 'packs' && (
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
        {(
          [
            { id: 'all', label: 'All' },
            { id: '2d-editorial-ui', label: '2D Editorial & UI' },
            { id: '2d-3d-hybrid', label: '2D + 3D Hybrid' },
            { id: 'os-design-systems', label: 'OS & Design Systems' },
          ] as const
        ).map((pill) => (
          <button
            key={pill.id}
            type="button"
            className={`m2m-btn ${filter === pill.id ? 'm2m-btn-primary' : 'm2m-btn-ghost'}`}
            style={{
              height: '28px',
              padding: '0 11px',
              fontSize: 'var(--m2m-font-md)',
              borderRadius: 'var(--m2m-radius-pill)',
              border:
                filter === pill.id
                  ? '1px solid var(--m2m-border-accent)'
                  : '1px solid var(--m2m-border-subtle)',
            }}
            onClick={() => setFilter(pill.id)}
          >
            {pill.label}
          </button>
        ))}
      </div>
      )}

      {/* Import feedback banner */}
      {importNotice && (
        <div
          role={importNotice.kind === 'error' ? 'alert' : 'status'}
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--m2m-radius-md)',
            border: `1px solid ${
              importNotice.kind === 'error'
                ? 'var(--m2m-danger-border)'
                : 'var(--m2m-border-accent)'
            }`,
            background:
              importNotice.kind === 'error'
                ? 'var(--m2m-danger-bg)'
                : 'var(--m2m-accent-soft)',
            color:
              importNotice.kind === 'error'
                ? 'var(--m2m-danger-text)'
                : 'var(--m2m-text-primary)',
            fontSize: 'var(--m2m-font-base)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <span>{importNotice.text}</span>
          {importNotice.kind === 'error' && <CopyDiagnosticsButton text={[importNotice.text, importDiagnostics ? JSON.stringify(importDiagnostics, null, 2) : ''].filter(Boolean).join('\n\n')} />}
          <button
            type="button"
            className="m2m-icon-btn"
            aria-label="Dismiss import notice"
            onClick={() => setImportNotice(null)}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {pendingImport && (
        <div className="m2m-card" style={{ padding: '10px 14px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <strong>Choose how to save “{pendingImport.name}”</strong>
          {getSkillById(pendingImport.id) ? <>
            <button type="button" className="m2m-btn" onClick={() => finishImport(pendingImport, 'copy')}>Save copy as {availableSkillId(pendingImport.id)}</button>
            <button type="button" className="m2m-btn m2m-btn-primary" onClick={() => finishImport(pendingImport, 'update')}>Update existing {pendingImport.id}</button>
          </> : <button type="button" className="m2m-btn m2m-btn-primary" onClick={() => finishImport(pendingImport)}>Save incomplete result</button>}
        </div>
      )}

      {importDiagnostics && (
        <details data-testid="skill-import-diagnostics" className="m2m-card" style={{ padding: '10px 14px' }} open={importDiagnostics.errors.length > 0 || importDiagnostics.warnings.length > 0}>
          <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Import diagnostics · {importDiagnostics.authoredJson} authored JSON · {importDiagnostics.synthesizedFromCheatSheet} synthesized from Cheat-Sheet · {importDiagnostics.warnings.length} notices</summary>
          <div style={{ display: 'grid', gap: 8, marginTop: 10, fontSize: 12 }}>
            {importDiagnostics.errors.length > 0 && <ul style={{ margin: 0, color: 'var(--m2m-danger-text)' }}>{importDiagnostics.errors.map((warning, i) => <li key={i}>{warning}</li>)}</ul>}
            {importDiagnostics.warnings.length > 0 && <ul style={{ margin: 0 }}>{importDiagnostics.warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul>}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
              {(['light', 'dark'] as const).map((mode) => <div key={mode}><strong>{mode.toUpperCase()} WCAG</strong><div>ink/surface: {importDiagnostics.contrast[mode].inkOnSurface.toFixed(2)}:1</div><div>ink/card: {importDiagnostics.contrast[mode].inkOnCard.toFixed(2)}:1</div><div>mutedInk/card: {importDiagnostics.contrast[mode].mutedInkOnCard.toFixed(2)}:1</div><div>CTA {importDiagnostics.contrast[mode].ctaInk}/accent: {importDiagnostics.contrast[mode].autoCtaInkOnAccent.toFixed(2)}:1</div><div>accent/surface: {importDiagnostics.contrast[mode].accentOnSurface.toFixed(2)}:1</div></div>)}
            </div>
            <details><summary style={{ cursor: 'pointer' }}>Exact parsed tokens</summary><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(importDiagnostics.parsedTokens, null, 2)}</pre></details>
          </div>
        </details>
      )}

      {/* Packs Library */}
      {subTab === 'packs' ? (
        <PackLibraryPane
          packs={installedPacks}
          onRemovePack={(packId) => {
            const removed = getInstalledPack(packId);
            removePack(packId);
            refresh();
            setImportNotice({ kind: 'ok', text: `Removed pack "${removed?.name ?? packId}" from the Pack Library. Films referencing it now show Smart Placeholders.` });
          }}
          onImportClick={() => fileInputRef.current?.click()}
          onNotice={(kind, text) => setImportNotice({ kind, text })}
        />
      ) : visibleSkills.length === 0 ? (
        <div
          className="m2m-card"
          style={{
            padding: '32px 20px',
            textAlign: 'center',
            background: 'var(--m2m-bg-inset)',
            border: '1px dashed var(--m2m-border-strong)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <div style={{ fontSize: '14.5px', fontWeight: 700, color: 'var(--m2m-text-primary)' }}>
            {isCatalogEmpty
              ? subTab === 'library' ? 'Your Skill Library is empty' : 'No Marketplace Skills available yet'
              : 'No Taste Skills match this filter'}
          </div>
          <p style={{ margin: 0, fontSize: 'var(--m2m-font-base)', color: 'var(--m2m-text-secondary)', maxWidth: '420px' }}>
            {isCatalogEmpty
              ? subTab === 'library' ? 'Import a SKILL.md or OpenUI design system to build your reusable studio kit.' : 'New Skills will appear here when added. You can import your own Skills into My Library now.'
              : 'Try switching to All or import your own Skill.'}
          </p>
          {subTab === 'library' && isCatalogEmpty && (
            <button
              type="button"
              className="m2m-btn m2m-btn-primary"
              onClick={() => fileInputRef.current?.click()}
            >
              + Import Skill / Pack
            </button>
          )}
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
            gap: '14px',
          }}
        >
          {visibleSkills.map((skill) => {
            const starred = libraryIds.has(skill.id);
            return (
              <div
                key={skill.id}
                role="button"
                tabIndex={0}
                data-testid={`skill-card-${skill.id}`}
                className="m2m-card"
                onClick={() => setSelectedSkill(skill)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedSkill(skill);
                  }
                }}
                style={{
                  padding: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '12px',
                  background: 'var(--m2m-bg-surface)',
                  cursor: 'pointer',
                }}
              >
                {/* Distinct Visual Stage Preview Banner */}
                <div style={{ position: 'relative' }}>
                  <SkillArtworkPreview skill={skill} height={132} />
                  <div
                    style={{
                      position: 'absolute',
                      top: '8px',
                      left: '8px',
                      right: '8px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '6px',
                      pointerEvents: 'none',
                    }}
                  >
                    <span
                      style={{
                        fontSize: '10px',
                        fontWeight: 800,
                        padding: '2px 7px',
                        borderRadius: '999px',
                        background: skill.palette.accent,
                        color: pickReadableInk(skill.palette.accent, skill.palette.ink, skill.palette.surface),
                        pointerEvents: 'auto',
                      }}
                    >
                      {skill.dimensionProfile.toUpperCase()}
                    </span>
                    {starred && (
                      <span
                        style={{
                          fontSize: '10px',
                          fontWeight: 800,
                          padding: '2px 8px',
                          borderRadius: '999px',
                          background: skill.palette.card,
                          color: pickReadableInk(skill.palette.card, skill.palette.ink),
                          border: `1px solid ${skill.palette.border}`,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          pointerEvents: 'auto',
                        }}
                      >
                        <Star size={10} fill="currentColor" /> Saved
                      </span>
                    )}
                  </div>
                </div>

                {/* Title & Font Pairing */}
                <div>
                  <div
                    style={{
                      fontSize: '15px',
                      fontWeight: 800,
                      letterSpacing: '-0.02em',
                      lineHeight: 1.2,
                      color: 'var(--m2m-text-primary)',
                    }}
                  >
                    {skill.name}
                  </div>
                  <div
                    style={{
                      fontSize: '11px',
                      color: 'var(--m2m-text-muted)',
                      marginTop: '3px',
                    }}
                  >
                    {skill.fontPairing.display} + {skill.fontPairing.body}
                  </div>
                </div>

                {/* Metadata & Badges */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                    <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>
                      {skill.components.length} Components
                    </span>
                    <span className="m2m-mono" style={{ fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-text-muted)' }}>
                      {skill.motionSignature.entrance} · {skill.motionDna.staggerCadenceMs}ms
                    </span>
                  </div>
                  <p
                    style={{
                      margin: 0,
                      fontSize: '12px',
                      color: 'var(--m2m-text-secondary)',
                      lineHeight: 1.45,
                    }}
                  >
                    {skill.tagline}
                  </p>
                </div>

                {/* Quick Footer Actions */}
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="m2m-btn m2m-btn-primary"
                    style={{ flex: 1, fontSize: '12px' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onUseInNewFilm(skill);
                    }}
                  >
                    <Sparkles size={13} /> Use in New Film
                  </button>
                  <button
                    type="button"
                    className="m2m-btn"
                    style={{ fontSize: '12px' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedSkill(skill);
                    }}
                  >
                    Inspect
                  </button>
                  {(!starred || subTab === 'discover') && <button
                    type="button"
                    className={`m2m-btn ${starred ? 'm2m-btn-primary' : ''}`}
                    data-testid={`skill-card-star-${skill.id}`}
                    aria-label={starred ? `Remove ${skill.name} from My Library` : `Save ${skill.name} to My Library`}
                    aria-pressed={starred}
                    title={starred ? 'Saved in My Library (click to remove)' : 'Add to My Library'}
                    style={{ padding: '0 9px', minWidth: '34px', justifyContent: 'center' }}
                    onClick={(e) => handleToggleStar(e, skill.id)}
                  >
                    <Star size={13} fill={starred ? 'currentColor' : 'none'} />
                  </button>}
                  {starred && <button
                    type="button"
                    className="m2m-btn"
                    data-testid={`skill-card-delete-${skill.id}`}
                    aria-label={`Delete ${skill.name}`}
                    title="Delete Skill from My Library"
                    style={{ padding: '0 8px', minWidth: '34px', justifyContent: 'center', fontSize: '12px', color: 'var(--m2m-danger-text)' }}
                    onClick={(e) => { e.stopPropagation(); deletion.request(skill); }}
                  >
                    <Trash2 size={13} /> Delete
                  </button>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {pendingPack && (
        <PackImportReviewModal
          manifest={pendingPack.manifest}
          issues={pendingPack.issues}
          binariesCount={Object.keys(pendingPack.binaries).length}
          existing={getInstalledPack(pendingPack.manifest.id) ?? null}
          sourceLabel={pendingPack.sourceLabel}
          onConfirm={confirmPackImport}
          onCancel={() => setPendingPack(null)}
        />
      )}

      {selectedSkill && (
        <SkillDetailSheet
          skill={selectedSkill}
          onClose={() => setSelectedSkill(null)}
          onSkillUpdated={(updated) => {
            setSelectedSkill((selected) => getLibrarySkillById(updated.id) || (selected?.id === updated.id ? updated : selected));
            refresh();
          }}
          onSkillDeleted={handleDeleteSkill}
          onRequestDelete={deletion.request}
          onUseInNewFilm={onUseInNewFilm}
        />
      )}
      {deletion.modal}
    </div>
  );
};
