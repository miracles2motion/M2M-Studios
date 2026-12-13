import React, { useEffect, useState } from 'react';
import { Check, Palette, X } from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import { DEFAULT_M2_BRAND } from '../store/studioStore';
import { HexColorField } from './HexColorField';

/**
 * BrandSetupModal (slimmed): per-project brand-colour editor opened from the
 * Agreements drawer. The old creation flow (format/title/brand gates at
 * project creation) is gone — projects are created immediately and setup is
 * finalized in Plan. This surface only edits the active project's brandKit.
 */
export const BrandSetupModal: React.FC = () => {
  const open = useStudioStore((s) => s.brandEditorOpen);
  const setOpen = useStudioStore((s) => s.setBrandEditorOpen);
  const brandKit = useStudioStore((s) => s.activeProject?.doc.brandKit);
  const [name, setName] = useState('');
  const [accent, setAccent] = useState(DEFAULT_M2_BRAND.accent);
  const [secondary, setSecondary] = useState(DEFAULT_M2_BRAND.secondary);

  useEffect(() => {
    if (!open || !brandKit) return;
    setName(brandKit.name || '');
    setAccent(brandKit.accent);
    setSecondary(brandKit.secondary);
  }, [open, brandKit]);

  if (!open || !brandKit) return null;

  const save = () => {
    const st = useStudioStore.getState();
    st.mutateDoc('brand_editor_save', 'Customised brand colours from Agreements', (doc) => ({
      ...doc,
      brandKit: { ...doc.brandKit, name: name.trim() || doc.brandKit.name, accent, secondary },
    }));
    setOpen(false);
  };

  return (
    <div className="m2m-modal-backdrop" onClick={() => setOpen(false)}>
      <div className="m2m-modal m2m-scroll" style={{ maxWidth: '440px', width: '94vw', maxHeight: '90vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Customise colours">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <strong style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '15px' }}><Palette size={17} /> Customise colours</strong>
          <button type="button" className="m2m-icon-btn" onClick={() => setOpen(false)} aria-label="Close"><X size={16} /></button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div>
            <label className="m2m-label">Brand name</label>
            <input className="m2m-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="My Brand" />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <HexColorField label="Brand colour" value={accent} onChange={setAccent} />
            <HexColorField label="Secondary colour" value={secondary} onChange={setSecondary} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button type="button" className="m2m-btn m2m-btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
            <button type="button" className="m2m-btn m2m-btn-primary" onClick={save}><Check size={14} /> Save colours</button>
          </div>
        </div>
      </div>
    </div>
  );
};
