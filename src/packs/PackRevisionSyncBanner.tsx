/**
 * Pack revision sync prompt (Phase 2 PR 2, v0.14.25) — shown in the Stage
 * when a newer revision of a pinned pack is installed in the library.
 * Hydration never forces the upgrade (only missing/too-old installs fall
 * back to Smart Placeholders); the editor explicitly chooses per pack:
 * "Update pin to rN" (raises `packDependencies[].minRevision` via the
 * store's `mutateDoc`, fully undoable) or "Keep rM" (dismisses for this
 * session; the film keeps hydrating at the installed revision because the
 * pin is a floor, not a lock).
 */
import React, { useMemo, useState } from 'react';
import { ArrowUpCircle } from 'lucide-react';
import type { MotionDoc } from '../types/motionDoc';
import { useInstalledPackRegistry } from './packStore';
import { applyPinnedRevision, pinDriftReport } from './revisionGuard';

export interface PackRevisionSyncBannerProps {
  doc: MotionDoc;
  /** Injectable mutation path (tests); defaults to the studio store. */
  onApplyPin?: (packId: string, installedRevision: number) => void;
}

export const PackRevisionSyncBanner: React.FC<PackRevisionSyncBannerProps> = ({ doc, onApplyPin }) => {
  const registry = useInstalledPackRegistry();
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const drift = useMemo(() => pinDriftReport(doc, registry).outdated.filter((d) => !dismissed.has(d.packId)), [doc, registry, dismissed]);
  if (drift.length === 0) return null;

  const applyPin = (packId: string, installedRevision: number) => {
    if (onApplyPin) {
      onApplyPin(packId, installedRevision);
      return;
    }
    void import('../store/studioStore').then(({ useStudioStore }) => {
      useStudioStore.getState().mutateDoc(
        'pack-pin-update',
        `Pin pack to r${installedRevision}`,
        (draft) => applyPinnedRevision(draft, packId, installedRevision),
      );
    });
  };

  return (
    <div
      data-testid="pack-revision-sync-banner"
      role="status"
      style={{
        display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap',
        padding: '8px 12px', marginBottom: '8px',
        borderRadius: 'var(--m2m-radius-md)',
        border: '1px solid var(--m2m-border-strong, var(--m2m-border-subtle))',
        background: 'var(--m2m-bg-inset)',
        color: 'var(--m2m-text-secondary)',
        fontSize: '12.5px',
      }}
    >
      <ArrowUpCircle size={15} aria-hidden />
      <span style={{ flexBasis: '100%' }}>
        {drift.map((d) => (
          <span key={d.packId} data-testid={`pack-pin-drift-${d.packId}`} style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', margin: '2px 0' }}>
            <span>
              <strong>{d.packName ?? d.packId}</strong> r{d.installedRevision} is installed; this film pins r{d.pinnedRevision}
              {d.referencingLayers > 0 && ` (${d.referencingLayers} layer${d.referencingLayers === 1 ? '' : 's'})`}.
            </span>
            <button
              type="button"
              className="m2m-btn m2m-btn-primary"
              style={{ fontSize: '12px' }}
              data-testid={`pack-pin-update-${d.packId}`}
              onClick={() => applyPin(d.packId, d.installedRevision)}
            >
              Update pin to r{d.installedRevision}
            </button>
            <button
              type="button"
              className="m2m-btn"
              style={{ fontSize: '12px' }}
              data-testid={`pack-pin-keep-${d.packId}`}
              onClick={() => setDismissed((prev) => new Set(prev).add(d.packId))}
            >
              Keep pinned r{d.pinnedRevision}
            </button>
          </span>
        ))}
      </span>
    </div>
  );
};
