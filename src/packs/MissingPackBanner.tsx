/**
 * Missing-pack banner (v0.14.23) — shown in the Stage when the open film
 * references packs that are not installed (or installed below their
 * declared `minRevision`). One click imports the `.pack.md`/`.zip`; the
 * store notifies listeners and every Smart Placeholder hydrates live.
 * Until then the film stays fully playable/editable with placeholders.
 */
import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Upload } from 'lucide-react';
import type { MotionDoc } from '../types/motionDoc';
import { missingPackDependencies } from './hydrateAssetRef';
import { importFilesUnified, readImportFiles } from './packImport';
import { installPack, useInstalledPackRegistry } from './packStore';

export interface MissingPackBannerProps {
  doc: MotionDoc;
}

export const MissingPackBanner: React.FC<MissingPackBannerProps> = ({ doc }) => {
  const registry = useInstalledPackRegistry();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const missing = useMemo(() => missingPackDependencies(doc, registry), [doc, registry]);
  if (missing.length === 0) return null;

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    e.target.value = '';
    if (!files || files.length === 0) return;
    setBusy(true);
    setNotice(null);
    try {
      const inputs = await readImportFiles(files);
      const result = await importFilesUnified(inputs);
      if (result.kind === 'pack') {
        const exists = registry.has(result.manifest.id);
        const saved = installPack(result.manifest, {
          mode: exists ? 'update' : undefined,
          binaries: result.binaries,
        });
        setNotice(`Installed "${saved.saved.name}" (r${saved.saved.revision}) — placeholders referencing it now hydrate live.`);
      } else if (result.kind === 'skill') {
        setNotice(`"${result.skill.name}" is a Skill, not a Pack — use Marketplace → + Import Skill / Pack from the Packs tab to install it with its assets.`);
      } else {
        setNotice(result.message);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Pack import failed.');
    } finally {
      setBusy(false);
    }
  };

  const labels = missing.map((dep) => {
    const installed = registry.get(dep.packId);
    const needs = dep.minRevision !== undefined ? ` (needs r${dep.minRevision}${installed ? `, installed r${installed.revision}` : ', not installed'})` : '';
    return `${dep.packName ?? dep.packId}${needs}`;
  });

  return (
    <div
      data-testid="missing-pack-banner"
      role="alert"
      style={{
        display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap',
        padding: '8px 12px', marginBottom: '8px',
        borderRadius: 'var(--m2m-radius-md)',
        border: '1px solid var(--m2m-danger-border)',
        background: 'var(--m2m-danger-bg)',
        color: 'var(--m2m-danger-text)',
        fontSize: '12.5px',
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".pack.md,.md,.zip,application/zip"
        style={{ display: 'none' }}
        aria-label="Import a pack file to hydrate missing dependencies"
        onChange={(e) => void handleFile(e)}
      />
      <AlertTriangle size={15} aria-hidden />
      <span>
        Missing pack{missing.length > 1 ? 's' : ''}: <strong>{labels.join(', ')}</strong>.
        Showing deterministic placeholders until you import {missing.length > 1 ? 'them' : 'it'}.
      </span>
      <button
        type="button"
        className="m2m-btn m2m-btn-primary"
        style={{ fontSize: '12px' }}
        disabled={busy}
        onClick={() => fileInputRef.current?.click()}
      >
        <Upload size={13} /> {busy ? 'Importing…' : 'Import Pack to hydrate'}
      </button>
      {notice && <span style={{ flexBasis: '100%' }}>{notice}</span>}
    </div>
  );
};
