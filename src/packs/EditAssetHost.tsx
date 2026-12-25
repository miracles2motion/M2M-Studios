/**
 * Pack v1 Phase 2 PR 1 (v0.14.24): app-level host for the Edit Asset Canvas.
 * Mounted once in `App.tsx` (outside any routed pane) so "Edit Asset in
 * Pack" works from every surface: Marketplace → Packs asset rows and the
 * Inspector's Pack Asset row both dispatch `m2m:edit-pack-asset`; this host
 * resolves the installed pack and opens the canvas — or explains when the
 * pack is not installed yet.
 */
import React, { useEffect, useState } from 'react';
import { parsePackAssetRef } from '../types/packSchema';
import { getInstalledPack, useInstalledPackRegistry } from './packStore';
import { EditAssetCanvas } from './EditAssetCanvas';
import { EDIT_ASSET_EVENT } from './editAssetEvents';

export { EDIT_ASSET_EVENT, requestEditAsset } from './editAssetEvents';

export const EditAssetHost: React.FC = () => {
  const [assetRef, setAssetRef] = useState<string | null>(null);
  // Re-resolve against storage whenever packs change (install/remove/save).
  useInstalledPackRegistry();

  useEffect(() => {
    const onEdit = (event: Event) => {
      const ref = (event as CustomEvent<{ assetRef?: string }>).detail?.assetRef;
      if (typeof ref === 'string' && ref.length > 0) setAssetRef(ref);
    };
    if (typeof window === 'undefined') return;
    window.addEventListener(EDIT_ASSET_EVENT, onEdit);
    return () => window.removeEventListener(EDIT_ASSET_EVENT, onEdit);
  }, []);

  if (!assetRef) return null;
  const parsed = parsePackAssetRef(assetRef);
  const pack = parsed ? getInstalledPack(parsed.packId) : undefined;

  if (!parsed || !pack) {
    return (
      <div
        data-testid="edit-asset-missing-pack"
        role="alert"
        style={{
          position: 'fixed', inset: 0, zIndex: 90, background: 'rgba(8, 10, 18, 0.66)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '12px',
        }}
        onClick={() => setAssetRef(null)}
      >
        <div
          className="m2m-card"
          style={{ maxWidth: '440px', padding: '18px', background: 'var(--m2m-bg-surface)', display: 'flex', flexDirection: 'column', gap: '10px' }}
          onClick={(e) => e.stopPropagation()}
        >
          <strong style={{ fontSize: '15px' }}>Pack not installed</strong>
          <p style={{ margin: 0, fontSize: '13px', lineHeight: 1.55, color: 'var(--m2m-text-secondary)' }}>
            <span className="m2m-mono">{assetRef}</span> belongs to pack{' '}
            <span className="m2m-mono">{parsed?.packId ?? '(unreadable ref)'}</span>, which is not in your Pack
            Library yet. Import its `.pack.md` or `.zip` from Marketplace → <strong>+ Import Skill / Pack</strong>,
            then open the canvas again.
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="m2m-btn m2m-btn-primary" onClick={() => setAssetRef(null)}>
              Got it
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <EditAssetCanvas
      pack={pack}
      assetRef={assetRef}
      onClose={() => setAssetRef(null)}
    />
  );
};
