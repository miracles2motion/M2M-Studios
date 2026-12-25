/**
 * Pack library (v0.14.23) — the Marketplace "Packs" tab: every installed
 * Pack v1 bundle with its asset catalog, one-click `assetRef` snippet copy,
 * `.zip` re-export, and removal. Films reference these assets by
 * `<packId>/<kind>/<assetId>`; this pane is where authors look them up.
 */
import React, { useState } from 'react';
import { Check, Copy, Download, Package, Pencil, Trash2 } from 'lucide-react';
import type { PackManifest } from '../types/packSchema';
import { packAssetRef } from '../types/packSchema';
import { buildPackZip } from '../packs/packImport';
import { getPackBinaries } from '../packs/packStore';
import { requestEditAsset } from '../packs/editAssetEvents';

export interface PackLibraryPaneProps {
  packs: PackManifest[];
  onRemovePack: (packId: string) => void;
  onImportClick: () => void;
  onNotice: (kind: 'ok' | 'error', text: string) => void;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}

export const PackLibraryPane: React.FC<PackLibraryPaneProps> = ({ packs, onRemovePack, onImportClick, onNotice }) => {
  const [copiedRef, setCopiedRef] = useState<string | null>(null);

  const handleCopyRef = async (ref: string) => {
    const snippet = JSON.stringify({ assetRef: ref, assetOverrides: {} }, null, 2);
    const ok = await copyText(snippet);
    if (ok) {
      setCopiedRef(ref);
      window.setTimeout(() => setCopiedRef((current) => (current === ref ? null : current)), 1600);
    } else {
      onNotice('error', `Could not copy the assetRef snippet for ${ref}.`);
    }
  };

  const handleExportZip = async (pack: PackManifest) => {
    try {
      const blob = await buildPackZip(pack, getPackBinaries(pack.id));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${pack.id}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      onNotice('error', `Could not export "${pack.name}" as .zip: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  if (packs.length === 0) {
    return (
      <div
        className="m2m-card"
        style={{
          padding: '32px 20px', textAlign: 'center', background: 'var(--m2m-bg-inset)',
          border: '1px dashed var(--m2m-border-strong)',
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px',
        }}
      >
        <Package size={26} style={{ color: 'var(--m2m-text-muted)' }} />
        <div style={{ fontSize: '14.5px', fontWeight: 700, color: 'var(--m2m-text-primary)' }}>No Packs installed yet</div>
        <p style={{ margin: 0, fontSize: 'var(--m2m-font-base)', color: 'var(--m2m-text-secondary)', maxWidth: '460px' }}>
          Import a `.pack.md` or `.zip` bundle to install its Skill rules and reusable assets here.
          Films then reference them as <span className="m2m-mono">&lt;packId&gt;/&lt;kind&gt;/&lt;assetId&gt;</span> — never by copying geometry.
        </p>
        <button type="button" className="m2m-btn m2m-btn-primary" onClick={onImportClick}>
          + Import Skill / Pack
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {packs.map((pack) => (
        <div key={pack.id} className="m2m-card" data-testid={`pack-card-${pack.id}`} style={{ padding: '16px', background: 'var(--m2m-bg-surface)' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: '15px', fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--m2m-text-primary)' }}>{pack.name}</div>
              <div className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-muted)' }}>
                {pack.id} · revision {pack.revision} · {pack.dimensionProfile}
              </div>
              {pack.description && (
                <p style={{ margin: '6px 0 0', fontSize: '12.5px', lineHeight: 1.5, color: 'var(--m2m-text-secondary)', maxWidth: '720px' }}>{pack.description}</p>
              )}
            </div>
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>{pack.assets.length} assets</span>
              {pack.skill && <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>Skill bundled</span>}
              <button
                type="button"
                className="m2m-btn"
                data-testid={`pack-export-${pack.id}`}
                style={{ fontSize: '12px' }}
                onClick={() => void handleExportZip(pack)}
                title="Download this pack as a portable .zip bundle"
              >
                <Download size={13} /> .zip
              </button>
              <button
                type="button"
                className="m2m-btn"
                data-testid={`pack-remove-${pack.id}`}
                aria-label={`Remove pack ${pack.name}`}
                title="Remove this pack from the library (films referencing it fall back to Smart Placeholders)"
                style={{ fontSize: '12px', color: 'var(--m2m-danger-text)' }}
                onClick={() => onRemovePack(pack.id)}
              >
                <Trash2 size={13} /> Remove
              </button>
            </div>
          </div>

          {pack.assets.length > 0 && (
            <ul style={{ margin: '12px 0 0', padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {pack.assets.map((asset) => {
                const ref = packAssetRef(pack.id, asset);
                const copied = copiedRef === ref;
                return (
                  <li
                    key={ref}
                    style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px',
                      padding: '8px 10px', borderRadius: 'var(--m2m-radius-md)',
                      background: 'var(--m2m-bg-inset)', border: '1px solid var(--m2m-border-subtle)',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <span className="m2m-mono" style={{ fontSize: '12px' }}>{ref}</span>
                      <span style={{ fontSize: '12px', color: 'var(--m2m-text-secondary)' }}> — {asset.name} · r{asset.revision}</span>
                      {asset.description && (
                        <div style={{ fontSize: '11.5px', color: 'var(--m2m-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '640px' }}>
                          {asset.description}
                        </div>
                      )}
                    </div>
                    <span style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                      <button
                        type="button"
                        className="m2m-btn"
                        data-testid={`pack-asset-edit-${asset.id}`}
                        style={{ fontSize: '11px' }}
                        onClick={() => requestEditAsset(ref)}
                        title="Open the visual Edit Asset Canvas for this asset"
                      >
                        <Pencil size={12} /> Edit
                      </button>
                      <button
                        type="button"
                        className={`m2m-btn ${copied ? 'm2m-btn-primary' : ''}`}
                        style={{ fontSize: '11px' }}
                        onClick={() => void handleCopyRef(ref)}
                        title="Copy an assetRef JSON snippet for a film layer"
                      >
                        {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'Copied' : 'Copy assetRef'}
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
};
