import React, { useEffect, useRef, useState } from 'react';
import { Check, Palette, RotateCcw, Sparkles, Upload, X } from 'lucide-react';
import { STARTER_TEMPLATES } from '../data/starterProjects';
import { DEFAULT_M2_BRAND, useStudioStore } from '../store/studioStore';
import { aspectRatioSchema, type AspectRatio } from '../types/motionDoc';

interface BrandSetupModalProps {
  onProjectCreated?: (projectId: string) => void;
}

const PRIMARY_ASPECTS: Array<{ id: AspectRatio; label: string; hint: string }> = [
  { id: '9:16', label: '9:16', hint: 'Vertical Reels' },
  { id: '16:9', label: '16:9', hint: 'Widescreen' },
  { id: '1:1', label: '1:1', hint: 'Square (4:4)' },
  { id: '4:5', label: '4:5', hint: 'Social Feed' },
  { id: '5:4', label: '5:4', hint: 'Editorial' },
];

export const BrandSetupModal: React.FC<BrandSetupModalProps> = ({ onProjectCreated }) => {
  const brandModalState = useStudioStore((s) => s.brandModalState);
  const setBrandModalState = useStudioStore((s) => s.setBrandModalState);
  const globalBrand = useStudioStore((s) => s.globalBrand);
  const updateGlobalBrand = useStudioStore((s) => s.updateGlobalBrand);
  const resetGlobalBrandToM2 = useStudioStore((s) => s.resetGlobalBrandToM2);
  const createBlankProject = useStudioStore((s) => s.createBlankProject);
  const createNewProject = useStudioStore((s) => s.createNewProject);

  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const [title, setTitle] = useState('Untitled Motion Film');
  const [aspect, setAspect] = useState<AspectRatio>('9:16');
  const [brandChoice, setBrandChoice] = useState<'defaultM2' | 'inheritGlobal' | 'customProject'>('defaultM2');

  const [draftName, setDraftName] = useState(globalBrand.name);
  const [draftAccent, setDraftAccent] = useState(globalBrand.accent);
  const [draftSecondary, setDraftSecondary] = useState(globalBrand.secondary);
  const [draftLogo, setDraftLogo] = useState(globalBrand.customLogoDataUrl);

  useEffect(() => {
    if (!brandModalState) return;
    if (brandModalState.mode === 'globalSettings') {
      setDraftName(globalBrand.name);
      setDraftAccent(globalBrand.accent);
      setDraftSecondary(globalBrand.secondary);
      setDraftLogo(globalBrand.customLogoDataUrl);
      return;
    }

    if (brandModalState.mode === 'claimTemplate') {
      const tpl = STARTER_TEMPLATES.find((t) => t.id === brandModalState.templateId);
      setTitle(tpl?.doc.title ?? 'Motion Film');
      setAspect(tpl?.doc.format.aspectRatio ?? '9:16');
    } else {
      setTitle('Untitled Motion Film');
      setAspect('9:16');
    }

    setBrandChoice(globalBrand.isConfigured ? 'inheritGlobal' : 'defaultM2');
    setDraftName(globalBrand.isConfigured ? globalBrand.name : 'My Brand');
    setDraftAccent(globalBrand.accent);
    setDraftSecondary(globalBrand.secondary);
    setDraftLogo(globalBrand.customLogoDataUrl);
  }, [brandModalState, globalBrand]);

  if (!brandModalState) return null;

  const isGlobalOnly = brandModalState.mode === 'globalSettings';

  const handleUploadLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraftLogo(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveGlobalSettings = () => {
    updateGlobalBrand({
      name: draftName.trim() || DEFAULT_M2_BRAND.name,
      accent: draftAccent,
      secondary: draftSecondary,
      customLogoDataUrl: draftLogo,
    });
    setBrandModalState(null);
  };

  const handleStartProject = async () => {
    const opts = {
      title,
      aspectRatio: aspect,
      brandChoice,
      customBrand:
        brandChoice === 'customProject'
          ? {
              name: draftName.trim() || 'Custom Brand',
              accent: draftAccent,
              secondary: draftSecondary,
              customLogoDataUrl: draftLogo,
            }
          : undefined,
    };

    const created =
      brandModalState.mode === 'claimTemplate'
        ? await createNewProject(brandModalState.templateId, opts)
        : await createBlankProject(opts);

    setBrandModalState(null);
    onProjectCreated?.(created.id);
  };

  return (
    <div className="m2m-modal-backdrop" onClick={() => setBrandModalState(null)}>
      <div
        className="m2m-modal m2m-scroll"
        style={{ maxWidth: '500px', width: '94vw', maxHeight: '90vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Palette size={17} style={{ color: 'var(--m2m-text-brand)' }} />
            <strong style={{ fontSize: '15px' }}>
              {isGlobalOnly ? 'My Global Brand Kit' : 'New Project — Format & Brand Colours'}
            </strong>
          </div>
          <button
            type="button"
            className="m2m-icon-btn"
            onClick={() => setBrandModalState(null)}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        {isGlobalOnly ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--m2m-text-secondary)', lineHeight: 1.45 }}>
              Configure your default workspace brand colours once here. Every new project can inherit this palette,
              use custom per-project colours, or fall back to the default M2 Studio palette.
            </p>

            <div>
              <label className="m2m-label">Brand / Studio Name</label>
              <input
                className="m2m-input"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Acme Labs"
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label className="m2m-label">Primary Brand Colour</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input
                    type="color"
                    value={draftAccent}
                    onChange={(e) => setDraftAccent(e.target.value)}
                    style={{ width: '44px', height: '36px', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                  />
                  <span className="m2m-mono" style={{ fontSize: '12px' }}>
                    {draftAccent.toUpperCase()}
                  </span>
                </div>
              </div>

              <div>
                <label className="m2m-label">Secondary Accent</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input
                    type="color"
                    value={draftSecondary}
                    onChange={(e) => setDraftSecondary(e.target.value)}
                    style={{ width: '44px', height: '36px', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                  />
                  <span className="m2m-mono" style={{ fontSize: '12px' }}>
                    {draftSecondary.toUpperCase()}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                style={{ display: 'none' }}
                onChange={handleUploadLogo}
              />
              <button
                type="button"
                className="m2m-btn"
                style={{ width: '100%' }}
                onClick={() => logoInputRef.current?.click()}
              >
                <Upload size={13} /> {draftLogo ? 'Replace Saved Brand Logo' : 'Upload Optional Brand Logo'}
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', marginTop: '6px' }}>
              <button
                type="button"
                className="m2m-btn m2m-btn-ghost"
                onClick={() => {
                  resetGlobalBrandToM2();
                  setDraftName(DEFAULT_M2_BRAND.name);
                  setDraftAccent(DEFAULT_M2_BRAND.accent);
                  setDraftSecondary(DEFAULT_M2_BRAND.secondary);
                  setDraftLogo('');
                }}
              >
                <RotateCcw size={13} /> Reset to M2 Default
              </button>

              <button type="button" className="m2m-btn m2m-btn-primary" onClick={handleSaveGlobalSettings}>
                <Check size={14} /> Save My Brand
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {/* 1. Title & Aspect Ratio */}
            <div>
              <label className="m2m-label">Project Title</label>
              <input
                className="m2m-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Untitled Motion Film"
              />
            </div>

            <div>
              <label className="m2m-label">Canvas Orientation (Switchable Anytime in Top Toolbar)</label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '6px' }}>
                {PRIMARY_ASPECTS.filter((a) => aspectRatioSchema.options.includes(a.id)).map((item) => {
                  const active = aspect === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setAspect(item.id)}
                      style={{
                        padding: '8px 4px',
                        borderRadius: 'var(--m2m-radius-sm)',
                        border: `1px solid ${active ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)'}`,
                        background: active ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-inset)',
                        color: 'var(--m2m-text-primary)',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '2px',
                      }}
                    >
                      <strong className="m2m-mono" style={{ fontSize: '12px' }}>
                        {item.label}
                      </strong>
                      <span style={{ fontSize: '9.5px', color: 'var(--m2m-text-muted)' }}>{item.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Per-Project Brand Colour Choice */}
            <div>
              <label className="m2m-label">Project Brand Colours</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                {[
                  {
                    id: 'defaultM2' as const,
                    title: 'Default — M2 Studio Brand',
                    desc: 'Start immediately with our signature studio violet & cyan palette.',
                    swatches: [DEFAULT_M2_BRAND.accent, DEFAULT_M2_BRAND.secondary],
                  },
                  {
                    id: 'inheritGlobal' as const,
                    title: `Inherit My Saved Brand (${globalBrand.name})`,
                    desc: globalBrand.isConfigured
                      ? 'Apply your saved global workspace brand colours to this project.'
                      : 'Uses your workspace brand profile (customizable in "My Brand" on Projects Hub).',
                    swatches: [globalBrand.accent, globalBrand.secondary],
                  },
                  {
                    id: 'customProject' as const,
                    title: 'Custom Colours for This Project Only',
                    desc: 'Pick dedicated brand colours for this film without changing global settings.',
                    swatches: [draftAccent, draftSecondary],
                  },
                ].map((opt) => {
                  const sel = brandChoice === opt.id;
                  return (
                    <div
                      key={opt.id}
                      onClick={() => setBrandChoice(opt.id)}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 'var(--m2m-radius-md)',
                        border: `1px solid ${sel ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)'}`,
                        background: sel ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-inset)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '12.5px', fontWeight: 700 }}>{opt.title}</div>
                        <div style={{ fontSize: '11px', color: 'var(--m2m-text-secondary)', marginTop: '2px' }}>
                          {opt.desc}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '5px', flexShrink: 0 }}>
                        {opt.swatches.map((col, idx) => (
                          <span
                            key={idx}
                            style={{
                              width: '18px',
                              height: '18px',
                              borderRadius: '999px',
                              background: col,
                              border: '1px solid var(--m2m-border-strong)',
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {brandChoice === 'customProject' && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--m2m-radius-md)',
                  background: 'var(--m2m-bg-inset)',
                  border: '1px solid var(--m2m-border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: '8px', alignItems: 'end' }}>
                  <div>
                    <label className="m2m-label">Brand Name</label>
                    <input
                      className="m2m-input"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      placeholder="Client / Brand"
                    />
                  </div>
                  <div>
                    <label className="m2m-label">Primary</label>
                    <input
                      type="color"
                      value={draftAccent}
                      onChange={(e) => setDraftAccent(e.target.value)}
                      style={{ width: '100%', height: '34px', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                    />
                  </div>
                  <div>
                    <label className="m2m-label">Secondary</label>
                    <input
                      type="color"
                      value={draftSecondary}
                      onChange={(e) => setDraftSecondary(e.target.value)}
                      style={{ width: '100%', height: '34px', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                    />
                  </div>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
              <button
                type="button"
                className="m2m-btn m2m-btn-ghost"
                onClick={() => setBrandModalState(null)}
              >
                Cancel
              </button>
              <button type="button" className="m2m-btn m2m-btn-primary" onClick={() => void handleStartProject()}>
                <Sparkles size={14} /> Continue to Studio
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
