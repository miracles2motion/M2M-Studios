/**
 * Missing-pack banner (v0.14.23) — shown in the Stage when the open film
 * references packs that are not installed (or installed below their
 * declared `minRevision`). One click imports the `.pack.md`/`.zip`; the
 * store notifies listeners and every Smart Placeholder hydrates live.
 * Until then the film stays fully playable/editable with placeholders.
 *
 * v0.14.29 (§1): the banner no longer owns a file input or the import
 * flow. The button dispatches `m2m:import-pack`; the app-level
 * `PackImportHost` (persistent input + review modal + toasts + telemetry)
 * handles the rest on every route. The v0.14.28 banner-local
 * `<input accept=".pack.md">` was part of the silent Android-Chrome
 * picker drop (compound-extension accept + input unmountable with the
 * banner), and its success notice unmounted with the banner the moment
 * the install resolved the missing deps — invisible either way.
 */
import React, { useMemo } from 'react';
import { AlertTriangle, Upload } from 'lucide-react';
import type { MotionDoc } from '../types/motionDoc';
import { missingPackDependencies } from './hydrateAssetRef';
import { requestPackImport } from './packImportEvents';
import { useInstalledPackRegistry } from './packStore';

export interface MissingPackBannerProps {
  doc: MotionDoc;
}

export const MissingPackBanner: React.FC<MissingPackBannerProps> = ({ doc }) => {
  const registry = useInstalledPackRegistry();

  const missing = useMemo(() => missingPackDependencies(doc, registry), [doc, registry]);
  if (missing.length === 0) return null;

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
      <AlertTriangle size={15} aria-hidden />
      <span>
        Missing pack{missing.length > 1 ? 's' : ''}: <strong>{labels.join(', ')}</strong>.
        Showing deterministic placeholders until you import {missing.length > 1 ? 'them' : 'it'}.
      </span>
      <button
        type="button"
        className="m2m-btn m2m-btn-primary"
        style={{ fontSize: '12px' }}
        onClick={() => requestPackImport('studio_banner')}
      >
        <Upload size={13} /> Import Pack to hydrate
      </button>
    </div>
  );
};
