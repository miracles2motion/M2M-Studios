/**
 * Pack import review modal (v0.14.23) — the structured "what's inside /
 * what changed" step of the unified `+ Import Skill / Pack` flow. Shows the
 * incoming manifest (skill presence, assets by kind, binaries), any
 * skipped-block diagnostics, and — when the pack id is already installed —
 * the field-level `diffPacks` result. The user picks **Update existing**
 * (same id, revision strictly increases) or **Import as copy** (fresh id);
 * nothing is overwritten silently.
 */
import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { PackManifest } from '../types/packSchema';
import { diffPacks, type PackParseIssue } from '../packs/packMarkdownIO';

export type PackImportConfirmMode = 'install' | 'update' | 'copy';

export interface PackImportReviewModalProps {
  manifest: PackManifest;
  issues: PackParseIssue[];
  binariesCount: number;
  existing: PackManifest | null;
  sourceLabel: string;
  onConfirm: (mode: PackImportConfirmMode) => void;
  onCancel: () => void;
}

export const PackImportReviewModal: React.FC<PackImportReviewModalProps> = ({
  manifest,
  issues,
  binariesCount,
  existing,
  sourceLabel,
  onConfirm,
  onCancel,
}) => {
  const diff = existing ? diffPacks(existing, manifest) : null;
  const errors = issues.filter((issue) => issue.severity === 'error');
  const warnings = issues.filter((issue) => issue.severity === 'warning');

  // v0.15.0 (§A.1): portaled so transformed ancestors (hub swipe track)
  // cannot off-centre the dialog on mobile.
  return createPortal(
    <div
      data-testid="pack-import-review"
      role="dialog"
      aria-modal="true"
      aria-label="Review pack import"
      style={{
        position: 'fixed', inset: 0, zIndex: 90,
        background: 'rgba(8, 10, 18, 0.62)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '16px',
      }}
      onClick={onCancel}
    >
      <div
        className="m2m-card"
        style={{
          maxWidth: 'min(520px, calc(100vw - 32px))', width: '100%', maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto',
          padding: '18px', background: 'var(--m2m-bg-surface)',
          display: 'flex', flexDirection: 'column', gap: '12px',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
          <div>
            <div className="m2m-label">PACK IMPORT REVIEW · {sourceLabel}</div>
            <h3 style={{ margin: '2px 0 0', fontSize: '17px', fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--m2m-text-primary)' }}>
              {manifest.name}
            </h3>
            <div className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-muted)' }}>
              {manifest.id} · revision {manifest.revision}
              {existing ? ` (installed: r${existing.revision})` : ''} · {manifest.dimensionProfile}
            </div>
          </div>
          <button type="button" className="m2m-icon-btn" aria-label="Cancel pack import" onClick={onCancel}>
            <X size={15} />
          </button>
        </div>

        {manifest.description && (
          <p style={{ margin: 0, fontSize: '13px', lineHeight: 1.5, color: 'var(--m2m-text-secondary)' }}>{manifest.description}</p>
        )}

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>
            {manifest.skill ? 'Skill bundled' : 'Assets only (no Skill rules)'}
          </span>
          <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>{manifest.assets.length} assets</span>
          {binariesCount > 0 && <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>{binariesCount} binary payloads</span>}
        </div>

        <div>
          <strong style={{ fontSize: '13px' }}>Inside this pack</strong>
          {manifest.assets.length === 0 ? (
            <div style={{ fontSize: '12.5px', color: 'var(--m2m-text-secondary)', marginTop: '4px' }}>
              Standalone Skill pack — no assets. Films apply its rules/look-dev only.
            </div>
          ) : (
            <ul style={{ margin: '6px 0 0', paddingLeft: '18px', fontSize: '12.5px', lineHeight: 1.55, color: 'var(--m2m-text-secondary)' }}>
              {manifest.assets.map((asset) => (
                <li key={`${asset.kind}/${asset.id}`}>
                  <span className="m2m-mono">{manifest.id}/{asset.kind}/{asset.id}</span> — {asset.name}
                  {' · '}<span className="m2m-mono">{asset.kind}</span> r{asset.revision}
                </li>
              ))}
            </ul>
          )}
        </div>

        {diff && (
          <div data-testid="pack-import-diff">
            <strong style={{ fontSize: '13px' }}>Changes vs installed r{diff.existingRevision} → r{diff.incomingRevision}</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: '18px', fontSize: '12.5px', lineHeight: 1.55, color: 'var(--m2m-text-secondary)' }}>
              {diff.added.length > 0 && <li>Added: {diff.added.map((ref) => <span key={ref} className="m2m-mono">{ref}</span>).reduce<React.ReactNode[]>((acc, node, i) => (i === 0 ? [node] : [...acc, ', ', node]), [])}</li>}
              {diff.edited.map((entry) => (
                <li key={entry.ref}>
                  Edited <span className="m2m-mono">{entry.ref}</span> — fields: {entry.changedFields.join(', ')}
                </li>
              ))}
              <li>Unchanged: {diff.unchanged.length} asset(s)</li>
              <li>Skill rules: {diff.skillChanged ? 'changed' : 'unchanged'}</li>
            </ul>
          </div>
        )}

        {(errors.length > 0 || warnings.length > 0) && (
          <div data-testid="pack-import-issues">
            <strong style={{ fontSize: '13px' }}>Skipped / flagged blocks</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: '18px', fontSize: '12.5px', lineHeight: 1.55 }}>
              {errors.map((issue, i) => (
                <li key={`e${i}`} style={{ color: 'var(--m2m-danger-text)' }}>{issue.message}</li>
              ))}
              {warnings.map((issue, i) => (
                <li key={`w${i}`}>{issue.message}</li>
              ))}
            </ul>
            <div style={{ fontSize: '12px', color: 'var(--m2m-text-muted)', marginTop: '4px' }}>
              The rest of the pack is unaffected and will import normally.
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <button type="button" className="m2m-btn" onClick={onCancel}>Cancel</button>
          {existing ? (
            <>
              <button type="button" className="m2m-btn" data-testid="pack-import-copy" onClick={() => onConfirm('copy')}>
                Import as copy
              </button>
              <button type="button" className="m2m-btn m2m-btn-primary" data-testid="pack-import-update" onClick={() => onConfirm('update')}>
                Update existing {existing.id}
              </button>
            </>
          ) : (
            <button type="button" className="m2m-btn m2m-btn-primary" data-testid="pack-import-install" onClick={() => onConfirm('install')}>
              Install pack
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
