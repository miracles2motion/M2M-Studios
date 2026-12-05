import { useMemo, useState } from 'react';
import { useStudioStore } from '../store/studioStore';
import { inferMediaKindFromUrl, isValidMediaUrl } from '../media/mediaUrlLoader';
import {
  auditDocAssets,
  parseAssetLibrary,
  setAssetStatus,
  type ProjectAssetLibrary,
  type ProjectAssetRecord,
  type ProjectAssetStatus,
} from '../assets/projectAssetLibrary';

/**
 * Blueprint R7 panel: the active project's uploaded assets (GLB, image, font) with their status and audit.
 * Nothing is deleted here. Trash is reversible, and "Restore" returns an asset to active.
 */
export function ProjectAssetsPanel() {
  const activeProject = useStudioStore((s) => s.activeProject);
  const setProjectAssetLibrary = useStudioStore((s) => s.setProjectAssetLibrary);
  const addLayerToSelectedBeat = useStudioStore((s) => s.addLayerToSelectedBeat);
  const [mediaUrlInput, setMediaUrlInput] = useState('');
  const library = useMemo<ProjectAssetLibrary>(() => parseAssetLibrary(activeProject?.assetLibrary), [activeProject]);
  const audit = useMemo(
    () => (activeProject ? auditDocAssets(activeProject.doc, library) : null),
    [activeProject, library]
  );

  if (!activeProject) return null;

  const at = new Date().toISOString();
  const change = (asset: ProjectAssetRecord, status: ProjectAssetStatus) =>
    setProjectAssetLibrary(setAssetStatus(library, asset.id, status, at));

  return (
    <section className="m2m-project-assets" aria-label="Project assets" data-testid="project-assets-panel">
      <header>
        <strong>Project assets</strong>
        <span className="m2m-muted"> · {library.assets.length} stored</span>
      </header>
      <div style={{ display: 'flex', gap: '6px', margin: '8px 0' }}>
        <input
          type="url"
          className="m2m-input"
          placeholder="Load image/GIF/video URL onto stage..."
          value={mediaUrlInput}
          onChange={(e) => setMediaUrlInput(e.target.value)}
          style={{ flex: 1, fontSize: '11px', padding: '5px 8px' }}
        />
        <button
          type="button"
          className="m2m-btn m2m-btn-primary"
          style={{ fontSize: '11px', padding: '5px 8px' }}
          disabled={!isValidMediaUrl(mediaUrlInput)}
          onClick={() => {
            const clean = mediaUrlInput.trim();
            if (!isValidMediaUrl(clean)) return;
            addLayerToSelectedBeat({
              kind: 'media',
              name: clean.split('/').pop()?.split('?')[0]?.slice(0, 28) || 'URL Media',
              mediaKind: inferMediaKindFromUrl(clean),
              mediaUrl: clean,
              mediaShape: 'rounded',
              mediaCornerRadius: 16,
              mediaFit: 'contain',
              x: 50,
              y: 50,
              widthPct: 36,
            });
            setMediaUrlInput('');
          }}
        >
          Load URL
        </button>
      </div>
      {library.assets.length === 0 && (
        <p className="m2m-muted">No uploaded assets are recorded for this project yet. Uploads from the brand setup are listed here once they are recorded.</p>
      )}
      <ul>
        {library.assets.map((asset) => {
          const inUse = audit ? !audit.unusedAssetIds.includes(asset.id) && !audit.trashedReferencedAssetIds.includes(asset.id) : false;
          return (
            <li key={asset.id} data-testid={`asset-${asset.id}`}>
              <span>{asset.name}</span>{' '}
              <span className="m2m-muted">
                {asset.kind} · v{asset.currentVersion} · {asset.status}
                {inUse ? ' · used' : ' · not used'}
                {audit?.trashedReferencedAssetIds.includes(asset.id) ? ' · trashed but still used' : ''}
              </span>{' '}
              {asset.status === 'active' && (
                <>
                  <button type="button" onClick={() => change(asset, 'archived')}>Archive</button>{' '}
                  <button type="button" onClick={() => change(asset, 'trashed')}>Move to trash</button>
                </>
              )}
              {asset.status !== 'active' && (
                <button type="button" onClick={() => change(asset, 'active')}>Restore</button>
              )}
            </li>
          );
        })}
      </ul>
      {audit && audit.unknownReferences.length > 0 && (
        <p className="m2m-warn">
          {audit.unknownReferences.length} file reference(s) in this film are not in the library. Re-upload them so they are recorded.
        </p>
      )}
    </section>
  );
}
