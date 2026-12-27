/**
 * Pack library (v0.14.23) — the Marketplace "Packs" tab: every installed
 * Pack v1 bundle with its asset catalog, one-click `assetRef` snippet copy,
 * `.zip` re-export, and removal. Films reference these assets by
 * `<packId>/<kind>/<assetId>`; this pane is where authors look them up.
 */
import React, { useState } from 'react';
import { Check, Clapperboard, Copy, Download, Package, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import type { PackManifest } from '../types/packSchema';
import { packAssetRef } from '../types/packSchema';
import { buildPackZip } from '../packs/packImport';
import { parsePackMarkdown } from '../packs/packMarkdownIO';
import { FLAGSHIP_PACKS, flagshipPackUrl, type FlagshipPackMeta } from '../packs/flagshipPacks';
import { applyPackStarterToDoc } from '../packs/packStarter';
import { getPackBinaries, installPack } from '../packs/packStore';
import { requestEditAsset } from '../packs/editAssetEvents';
import { useStudioStore } from '../store/studioStore';

export interface PackLibraryPaneProps {
  packs: PackManifest[];
  onRemovePack: (packId: string) => void;
  onImportClick: () => void;
  onNotice: (kind: 'ok' | 'error', text: string) => void;
  /** v0.14.30 (§3.2): primary action on installed pack cards. */
  onUsePackInNewFilm?: (pack: PackManifest) => void;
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

/**
 * Flagship starter packs (Phase 3, v0.14.26) — the three built-in
 * `.pack.md` exemplars shipped in `public/packs/`. Shown above the
 * installed library in both the empty and populated states; Download
 * saves the portable file, Install fetches + validates + installs it
 * into the local Pack library in one click.
 */
const FlagshipStarterPacks: React.FC<{
  installedIds: ReadonlySet<string>;
  onNotice: PackLibraryPaneProps['onNotice'];
}> = ({ installedIds, onNotice }) => {
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleInstall = async (meta: FlagshipPackMeta) => {
    setBusyId(meta.id);
    try {
      const response = await fetch(flagshipPackUrl(meta));
      if (!response.ok) throw new Error(`HTTP ${response.status} fetching ${meta.file}`);
      const text = await response.text();
      const parsed = parsePackMarkdown(text);
      if (!parsed.manifest) {
        onNotice('error', `Flagship pack "${meta.name}" did not parse: ${parsed.issues[0]?.message ?? 'unknown error'}`);
        return;
      }
      const exists = installedIds.has(meta.id);
      const saved = installPack(parsed.manifest, { mode: exists ? 'update' : undefined });
      onNotice('ok', `Installed flagship "${saved.saved.name}" (r${saved.saved.revision}). Reference its assets by assetRef — films never copy geometry.`);
    } catch (error) {
      onNotice('error', `Could not install flagship pack "${meta.name}": ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section data-testid="flagship-packs-section" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Sparkles size={15} style={{ color: 'var(--m2m-text-accent, var(--m2m-text-primary))' }} />
        <span style={{ fontSize: '13px', fontWeight: 800, letterSpacing: '-0.01em' }}>Flagship starter packs</span>
        <span style={{ fontSize: '11.5px', color: 'var(--m2m-text-muted)' }}>Built-in `.pack.md` exemplars — every asset kind, ready to install or take to any LLM.</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '10px' }}>
        {FLAGSHIP_PACKS.map((meta) => {
          const installed = installedIds.has(meta.id);
          const busy = busyId === meta.id;
          return (
            <div key={meta.id} className="m2m-card" data-testid={`flagship-pack-${meta.id}`} style={{ padding: '14px', background: 'var(--m2m-bg-inset)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '13.5px', fontWeight: 800 }}>{meta.name}</span>
                {installed && <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>installed</span>}
              </div>
              <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                {meta.kinds.map((kind) => (
                  <span key={kind} className="m2m-badge m2m-mono" style={{ fontSize: '9.5px' }}>{kind}</span>
                ))}
              </div>
              <p style={{ margin: 0, fontSize: '12px', lineHeight: 1.5, color: 'var(--m2m-text-secondary)', flex: 1 }}>{meta.blurb}</p>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="m2m-btn m2m-btn-primary"
                  data-testid={`flagship-install-${meta.id}`}
                  style={{ fontSize: '12px' }}
                  disabled={busy}
                  onClick={() => void handleInstall(meta)}
                >
                  {busy ? 'Installing…' : installed ? 'Update to latest' : 'Install pack'}
                </button>
                <a
                  className="m2m-btn"
                  data-testid={`flagship-download-${meta.id}`}
                  style={{ fontSize: '12px', textDecoration: 'none' }}
                  href={flagshipPackUrl(meta)}
                  download={meta.file}
                  title="Download the portable .pack.md bundle"
                >
                  <Download size={13} /> .pack.md
                </a>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

export const PackLibraryPane: React.FC<PackLibraryPaneProps> = ({ packs, onRemovePack, onImportClick, onNotice, onUsePackInNewFilm }) => {
  const [copiedRef, setCopiedRef] = useState<string | null>(null);
  const installedIds = new Set(packs.map((pack) => pack.id));
  // v0.14.30 (§3.2): "Add to Current Project" only while a film is open.
  const hasActiveProject = useStudioStore((s) => s.activeProject !== null);
  const mutateDoc = useStudioStore((s) => s.mutateDoc);

  const handleAddToCurrentProject = (pack: PackManifest) => {
    mutateDoc('add_pack_to_project', `Added pack "${pack.name}" to the open film`, (doc) => applyPackStarterToDoc(doc, pack));
    onNotice('ok', `Added "${pack.name}" to the open film — pinned as a pack dependency with a starter asset on Beat 1.`);
  };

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
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <FlagshipStarterPacks installedIds={installedIds} onNotice={onNotice} />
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
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <FlagshipStarterPacks installedIds={installedIds} onNotice={onNotice} />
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
              {onUsePackInNewFilm && (
                <button
                  type="button"
                  className="m2m-btn m2m-btn-primary"
                  data-testid={`pack-use-new-film-${pack.id}`}
                  style={{ fontSize: '12px' }}
                  onClick={() => onUsePackInNewFilm(pack)}
                  title="Create a new film pinned to this pack, with its look applied and a starter asset on Beat 1"
                >
                  <Clapperboard size={13} /> Use in New Film
                </button>
              )}
              {hasActiveProject && (
                <button
                  type="button"
                  className="m2m-btn"
                  data-testid={`pack-add-current-${pack.id}`}
                  style={{ fontSize: '12px' }}
                  onClick={() => handleAddToCurrentProject(pack)}
                  title="Pin this pack on the open film and add its starter asset to Beat 1"
                >
                  <Plus size={13} /> Add to Current Project
                </button>
              )}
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
