import { useMemo, useRef, useState } from 'react';
import { Image as ImageIcon, Link2, Plus, Trash2, Upload, Video } from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import { inferMediaKindFromUrl, isValidMediaUrl } from '../media/mediaUrlLoader';
import { loadMediaFileForStudio } from '../media/mediaFileLoader';
import { collectPlaceholderSlots } from './PlaceholdersPanel';
import {
  auditDocAssets,
  currentDataUrl,
  parseAssetLibrary,
  registerAsset,
  removeAsset,
  setAssetStatus,
  type ProjectAssetLibrary,
  type ProjectAssetRecord,
  type ProjectAssetStatus,
} from '../assets/projectAssetLibrary';

/**
 * Blueprint R7 panel: the active project's uploaded assets (GLB, image, font) with their status and audit.
 * Users can upload files or save URLs into the Assets library first, inspect/rename them,
 * and explicitly choose when to add them to the current beat or assign them to a Slot.
 * Nothing is deleted here. Trash is reversible, and "Restore" returns an asset to active.
 */
export function ProjectAssetsPanel() {
  const activeProject = useStudioStore((s) => s.activeProject);
  const setProjectAssetLibrary = useStudioStore((s) => s.setProjectAssetLibrary);
  const addLayerToSelectedBeat = useStudioStore((s) => s.addLayerToSelectedBeat);
  const patchLayerById = useStudioStore((s) => s.patchLayerById);
  const selectBeat = useStudioStore((s) => s.selectBeat);
  const selectLayer = useStudioStore((s) => s.selectLayer);

  const [mediaUrlInput, setMediaUrlInput] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [loadHealth, setLoadHealth] = useState<Record<string, 'ok' | 'broken'>>({});
  const [showTrash, setShowTrash] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const library = useMemo<ProjectAssetLibrary>(() => parseAssetLibrary(activeProject?.assetLibrary), [activeProject]);
  const audit = useMemo(
    () => (activeProject ? auditDocAssets(activeProject.doc, library) : null),
    [activeProject, library]
  );
  const slots = useMemo(
    () => (activeProject ? collectPlaceholderSlots(activeProject.doc) : []),
    [activeProject]
  );

  if (!activeProject) return null;

  const at = new Date().toISOString();
  const change = (asset: ProjectAssetRecord, status: ProjectAssetStatus) =>
    setProjectAssetLibrary(setAssetStatus(library, asset.id, status, at));
  const deletePermanently = (asset: ProjectAssetRecord) => {
    setProjectAssetLibrary(removeAsset(library, asset.id));
    setStatusMessage(`Deleted "${asset.name}" from project assets.`);
  };
  const visibleAssets = library.assets.filter((a) => a.status !== 'trashed');
  const trashedAssets = library.assets.filter((a) => a.status === 'trashed');

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadError('');
    setStatusMessage('');
    let nextLib = parseAssetLibrary(useStudioStore.getState().activeProject?.assetLibrary);
    let addedCount = 0;
    for (const file of Array.from(files)) {
      try {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Empty GLB file.')));
            reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
            reader.readAsDataURL(file);
          });
          nextLib = registerAsset(nextLib, {
            kind: 'glb',
            name: file.name,
            dataUrl,
            at: new Date().toISOString(),
            note: 'Uploaded to Assets',
          }).library;
          addedCount++;
        } else {
          const loaded = await loadMediaFileForStudio(file);
          nextLib = registerAsset(nextLib, {
            kind: 'image',
            name: loaded.name,
            dataUrl: loaded.url,
            at: new Date().toISOString(),
            note: loaded.kind === 'video' ? 'Video uploaded to Assets' : 'Uploaded to Assets',
          }).library;
          addedCount++;
        }
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : `Failed to upload ${file.name}`);
      }
    }
    if (addedCount > 0) {
      setProjectAssetLibrary(nextLib);
      setStatusMessage(`Saved ${addedCount} asset${addedCount > 1 ? 's' : ''} to library. Preview or add to canvas below.`);
    }
  };

  const handleSaveUrlToAssets = () => {
    const clean = mediaUrlInput.trim();
    if (!isValidMediaUrl(clean)) return;
    setUploadError('');
    const name = clean.split('/').pop()?.split('?')[0]?.slice(0, 48) || 'URL Media';
    const nextLib = registerAsset(library, {
      kind: 'image',
      name,
      dataUrl: clean,
      at: new Date().toISOString(),
      note: 'Saved URL to Assets',
    }).library;
    setProjectAssetLibrary(nextLib);
    setMediaUrlInput('');
    setStatusMessage(`Saved "${name}" to Assets. Use + Add to Beat when ready.`);
  };

  const handleAddAssetToBeat = (asset: ProjectAssetRecord) => {
    const url = currentDataUrl(asset) ?? Object.values(asset.dataUrls)[0] ?? '';
    if (!url) return;
    if (asset.kind === 'glb') {
      addLayerToSelectedBeat({
        kind: 'model3d',
        assembly3d: 'CustomGlb',
        name: asset.name.slice(0, 28),
        glbDataUrl: url,
        x: 50,
        y: 50,
        widthPct: 48,
      });
      setStatusMessage(`Added 3D model "${asset.name}" to current beat.`);
      return;
    }
    const kind = inferMediaKindFromUrl(url);
    addLayerToSelectedBeat({
      kind: 'media',
      name: asset.name.slice(0, 28),
      mediaKind: kind,
      mediaUrl: url,
      mediaShape: 'rounded',
      mediaCornerRadius: 16,
      mediaFit: 'contain',
      x: 50,
      y: 50,
      widthPct: 38,
    });
    setStatusMessage(`Added "${asset.name}" to current beat.`);
  };

  const handleAssignToSlot = (asset: ProjectAssetRecord, slotLayerId: string) => {
    const slot = slots.find((s) => s.layerId === slotLayerId);
    const url = currentDataUrl(asset) ?? Object.values(asset.dataUrls)[0] ?? '';
    if (!slot || !url) return;
    if (slot.beatId) selectBeat(slot.beatId);
    selectLayer(slot.layerId, { preserveTab: true });
    patchLayerById(slot.beatId, slot.layerId, 'Assigned asset to slot', {
      mediaKind: inferMediaKindFromUrl(url),
      mediaUrl: url,
      name: asset.name.slice(0, 32),
    });
    setStatusMessage(`Assigned "${asset.name}" to ${slot.label}.`);
  };

  const commitRename = (assetId: string) => {
    const trimmed = renameDraft.trim();
    setRenamingId(null);
    if (!trimmed) return;
    setProjectAssetLibrary({
      ...library,
      assets: library.assets.map((a) =>
        a.id === assetId ? { ...a, name: trimmed.slice(0, 120), updatedAt: new Date().toISOString() } : a
      ),
    });
  };

  return (
    <section
      className="m2m-project-assets"
      aria-label="Project assets"
      data-testid="project-assets-panel"
      style={{ padding: '10px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}
    >
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
        <div>
          <strong style={{ fontSize: '12px' }}>Project assets</strong>
          <span className="m2m-muted" style={{ fontSize: '11px' }}> · {library.assets.length} stored</span>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*,.glb,.gltf"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            void handleUploadFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          className="m2m-btn m2m-btn-primary"
          style={{ fontSize: '11px', padding: '5px 9px' }}
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload size={12} /> Upload Media
        </button>
      </header>

      <div style={{ display: 'flex', gap: '6px' }}>
        <input
          type="url"
          className="m2m-input"
          placeholder="Save image / GIF / video URL to Assets..."
          value={mediaUrlInput}
          onChange={(e) => setMediaUrlInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && isValidMediaUrl(mediaUrlInput)) handleSaveUrlToAssets();
          }}
          style={{ flex: 1, fontSize: '11px', padding: '5px 8px' }}
        />
        <button
          type="button"
          className="m2m-btn"
          style={{ fontSize: '11px', padding: '5px 8px' }}
          disabled={!isValidMediaUrl(mediaUrlInput)}
          onClick={handleSaveUrlToAssets}
          title="Save URL into Assets library first without adding to canvas"
        >
          <Link2 size={12} /> Save URL
        </button>
      </div>

      {uploadError && (
        <div style={{ fontSize: '11px', color: 'var(--m2m-danger)' }}>{uploadError}</div>
      )}
      {statusMessage && (
        <div style={{ fontSize: '11px', color: 'var(--m2m-text-secondary)' }}>{statusMessage}</div>
      )}

      {library.assets.length === 0 && (
        <p className="m2m-muted" style={{ fontSize: 'var(--m2m-font-md)', lineHeight: 1.45 }}>
          No uploaded assets are recorded for this project yet. Upload images, videos, or 3D GLBs here first, then add them to a beat or slot when ready.
        </p>
      )}

      <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {visibleAssets.map((asset) => {
          const inUse = audit ? !audit.unusedAssetIds.includes(asset.id) && !audit.trashedReferencedAssetIds.includes(asset.id) : false;
          const url = currentDataUrl(asset) ?? Object.values(asset.dataUrls)[0] ?? '';
          const mediaKind = url ? inferMediaKindFromUrl(url) : 'image';
          const health = loadHealth[asset.id];
          return (
            <li
              key={asset.id}
              data-testid={`asset-${asset.id}`}
              className="m2m-card"
              style={{
                padding: '8px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                background: 'var(--m2m-bg-surface)',
                border: `1px solid ${health === 'broken' ? 'var(--m2m-danger)' : 'var(--m2m-border-subtle)'}`,
              }}
            >
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                {asset.kind === 'image' && url ? (
                  <div
                    style={{
                      width: '44px',
                      height: '44px',
                      borderRadius: '6px',
                      overflow: 'hidden',
                      flexShrink: 0,
                      background: 'var(--m2m-bg-inset)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {mediaKind === 'video' ? (
                      <video
                        src={url}
                        muted
                        playsInline
                        onLoadedData={() => setLoadHealth((prev) => ({ ...prev, [asset.id]: 'ok' }))}
                        onError={() => setLoadHealth((prev) => ({ ...prev, [asset.id]: 'broken' }))}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      <img
                        src={url}
                        alt={asset.name}
                        draggable={false}
                        onLoad={() => setLoadHealth((prev) => ({ ...prev, [asset.id]: 'ok' }))}
                        onError={() => setLoadHealth((prev) => ({ ...prev, [asset.id]: 'broken' }))}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    )}
                  </div>
                ) : (
                  <div
                    style={{
                      width: '44px',
                      height: '44px',
                      borderRadius: '6px',
                      flexShrink: 0,
                      background: 'var(--m2m-bg-inset)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--m2m-text-secondary)',
                    }}
                  >
                    {mediaKind === 'video' ? <Video size={16} /> : <ImageIcon size={16} />}
                  </div>
                )}

                <div style={{ flex: 1, minWidth: 0 }}>
                  {renamingId === asset.id ? (
                    <input
                      className="m2m-input"
                      style={{ fontSize: 'var(--m2m-font-md)', padding: '2px 6px', width: '100%' }}
                      value={renameDraft}
                      autoFocus
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={() => commitRename(asset.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename(asset.id);
                        if (e.key === 'Escape') setRenamingId(null);
                      }}
                    />
                  ) : (
                    <span
                      title="Double-click to rename"
                      onDoubleClick={() => {
                        setRenamingId(asset.id);
                        setRenameDraft(asset.name);
                      }}
                      style={{ fontSize: '12px', fontWeight: 700, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'text' }}
                    >
                      {asset.name}
                    </span>
                  )}{' '}
                  <span className="m2m-muted" style={{ fontSize: 'var(--m2m-font-sm)' }}>
                    {asset.kind} · v{asset.currentVersion} · {asset.status}
                    {inUse ? ' · used' : ' · not used'}
                    {health === 'ok' ? ' · ✓ verified' : health === 'broken' ? ' · ⚠ failed to load' : ''}
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', alignItems: 'center' }}>
                {asset.status === 'active' && (asset.kind === 'image' || asset.kind === 'glb') && url && (
                  <button
                    type="button"
                    className="m2m-btn m2m-btn-primary"
                    style={{ fontSize: 'var(--m2m-font-sm)', padding: '3px 7px' }}
                    onClick={() => handleAddAssetToBeat(asset)}
                  >
                    <Plus size={11} /> Add to Beat
                  </button>
                )}
                {asset.status === 'active' && asset.kind === 'image' && url && slots.length > 0 && (
                  <select
                    className="m2m-input"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) handleAssignToSlot(asset, e.target.value);
                    }}
                    style={{ fontSize: 'var(--m2m-font-sm)', padding: '3px 6px', maxWidth: '140px' }}
                  >
                    <option value="">Assign to Slot...</option>
                    {slots.map((s) => (
                      <option key={s.layerId} value={s.layerId}>
                        {s.beatLabel}: {s.label}
                      </option>
                    ))}
                  </select>
                )}
                {asset.status === 'active' && (
                  <>
                    <button type="button" className="m2m-btn" style={{ fontSize: 'var(--m2m-font-sm)', padding: '3px 7px' }} onClick={() => change(asset, 'archived')}>Archive</button>{' '}
                    <button type="button" className="m2m-btn" style={{ fontSize: 'var(--m2m-font-sm)', padding: '3px 7px' }} onClick={() => change(asset, 'trashed')}>Move to trash</button>
                  </>
                )}
                {asset.status !== 'active' && (
                  <button type="button" className="m2m-btn" style={{ fontSize: 'var(--m2m-font-sm)', padding: '3px 7px' }} onClick={() => change(asset, 'active')}>Restore</button>
                )}
                <button
                  type="button"
                  className="m2m-btn"
                  title="Delete asset permanently"
                  style={{ fontSize: 'var(--m2m-font-sm)', padding: '3px 7px', color: 'var(--m2m-danger)' }}
                  onClick={() => deletePermanently(asset)}
                >
                  <Trash2 size={11} /> Delete
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {trashedAssets.length > 0 && (
        <div style={{ borderTop: '1px solid var(--m2m-border-subtle)', paddingTop: '8px' }}>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ fontSize: '11px', padding: '3px 6px' }}
            onClick={() => setShowTrash((v) => !v)}
          >
            {showTrash ? 'Hide' : 'Show'} Trash ({trashedAssets.length})
          </button>
          {showTrash && (
            <ul style={{ listStyle: 'none', padding: 0, margin: '6px 0 0', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {trashedAssets.map((asset) => (
                <li
                  key={asset.id}
                  data-testid={`asset-${asset.id}`}
                  style={{ padding: '6px 8px', borderRadius: '6px', background: 'var(--m2m-bg-inset)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', fontSize: '11px' }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {asset.name} <span className="m2m-muted">(trashed{audit?.trashedReferencedAssetIds.includes(asset.id) ? ' · trashed but still used' : ''})</span>
                  </span>
                  <span style={{ display: 'inline-flex', gap: '4px', flexShrink: 0 }}>
                    <button type="button" className="m2m-btn" style={{ fontSize: '10px', padding: '2px 6px' }} onClick={() => change(asset, 'active')}>Restore</button>
                    <button type="button" className="m2m-btn" style={{ fontSize: '10px', padding: '2px 6px', color: 'var(--m2m-danger)' }} onClick={() => deletePermanently(asset)}>Delete</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {audit && audit.unknownReferences.length > 0 && (
        <p className="m2m-warn" style={{ fontSize: '11px' }}>
          {audit.unknownReferences.length} file reference(s) in this film are not in the library. Re-upload them so they are recorded.
        </p>
      )}
    </section>
  );
}
