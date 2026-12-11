import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Palette, Sparkles, X } from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import type { AspectRatio, BrandKit } from '../types/motionDoc';
import type { TasteSkillSpec } from './tasteSkillTypes';

export interface NewFilmFromSkillOptions {
  title: string;
  aspectRatio: AspectRatio;
  colorSource: 'skill' | 'brand';
  customBrandKit?: Partial<BrandKit>;
}

export interface NewFilmFromSkillModalProps {
  skill: TasteSkillSpec;
  onCancel: () => void;
  onConfirm: (opts: NewFilmFromSkillOptions) => void;
}

const ASPECT_OPTIONS: Array<{ id: AspectRatio; label: string; sub: string }> = [
  { id: '16:9', label: '16:9', sub: 'Landscape · YouTube' },
  { id: '9:16', label: '9:16', sub: 'Vertical · Reels / Shorts' },
  { id: '1:1', label: '1:1', sub: 'Square · Feed' },
  { id: '4:5', label: '4:5', sub: 'Portrait · Social' },
  { id: '4:3', label: '4:3', sub: 'Classic · Editorial' },
  { id: '5:4', label: '5:4', sub: 'Print · Poster' },
];

export const NewFilmFromSkillModal: React.FC<NewFilmFromSkillModalProps> = ({
  skill,
  onCancel,
  onConfirm,
}) => {
  const globalBrand = useStudioStore((s) => s.globalBrand);

  const [title, setTitle] = useState(`${skill.name} Film`);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [colorSource, setColorSource] = useState<'skill' | 'brand'>('skill');
  const [brandAccent, setBrandAccent] = useState(globalBrand.accent || skill.palette.accent);
  const [brandSecondary, setBrandSecondary] = useState(globalBrand.secondary || skill.palette.secondary);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const handleCreate = () => {
    onConfirm({
      title: title.trim() || `${skill.name} Film`,
      aspectRatio,
      colorSource,
      customBrandKit:
        colorSource === 'brand'
          ? {
              ...globalBrand,
              accent: brandAccent,
              secondary: brandSecondary,
              origin: 'user',
            }
          : undefined,
    });
  };

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`New Film from ${skill.name}`}
      data-testid="new-film-from-skill-modal"
      onClick={onCancel}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1005,
        background: 'var(--m2m-overlay-backdrop)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(520px, 95vw)',
          background: 'var(--m2m-bg-elevated)',
          border: '1px solid var(--m2m-border-strong)',
          borderRadius: 'var(--m2m-radius-lg)',
          boxShadow: 'var(--m2m-shadow-high)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--m2m-border-subtle)',
            background: 'var(--m2m-bg-surface)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
          }}
        >
          <div>
            <span className="m2m-label" style={{ margin: 0 }}>
              NEW FILM · TASTE SKILL
            </span>
            <h3 style={{ margin: '2px 0 0', fontSize: '16px', fontWeight: 800, color: 'var(--m2m-text-primary)' }}>
              {skill.name}
            </h3>
          </div>
          <button
            type="button"
            className="m2m-icon-btn"
            aria-label="Close new film setup"
            onClick={onCancel}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Film Title */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label htmlFor="m2m-skill-film-title" className="m2m-label" style={{ margin: 0 }}>
              FILM TITLE
            </label>
            <input
              id="m2m-skill-film-title"
              type="text"
              className="m2m-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              style={{ height: '36px', fontSize: '13px' }}
            />
          </div>

          {/* Aspect Ratio Picker */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <span className="m2m-label" style={{ margin: 0 }}>
              ASPECT RATIO
            </span>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(136px, 1fr))',
                gap: '8px',
              }}
            >
              {ASPECT_OPTIONS.map((opt) => {
                const active = aspectRatio === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`skill-aspect-${opt.id}`}
                    onClick={() => setAspectRatio(opt.id)}
                    style={{
                      padding: '9px 10px',
                      borderRadius: 'var(--m2m-radius-md)',
                      border: `1.5px solid ${active ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)'}`,
                      background: active ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-panel)',
                      color: 'var(--m2m-text-primary)',
                      textAlign: 'left',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '2px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span className="m2m-mono" style={{ fontSize: 'var(--m2m-font-base)', fontWeight: 800 }}>
                        {opt.label}
                      </span>
                      {active && <Check size={13} style={{ color: 'var(--m2m-accent)' }} />}
                    </div>
                    <span style={{ fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-text-muted)' }}>
                      {opt.sub}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Color Palette Mode: Skill Colors vs My Brand Colors */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <span className="m2m-label" style={{ margin: 0 }}>
              COLOR PALETTE
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <button
                type="button"
                data-testid="skill-colors-mode-skill"
                onClick={() => setColorSource('skill')}
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--m2m-radius-md)',
                  border: `1.5px solid ${colorSource === 'skill' ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)'}`,
                  background: colorSource === 'skill' ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-panel)',
                  color: 'var(--m2m-text-primary)',
                  textAlign: 'left',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ fontSize: '12px', fontWeight: 700 }}>Use Skill Colors</div>
                <div style={{ display: 'flex', gap: '5px' }}>
                  {[skill.palette.surface, skill.palette.accent, skill.palette.secondary, skill.palette.ink].map(
                    (hex, i) => (
                      <span
                        key={i}
                        style={{
                          width: '14px',
                          height: '14px',
                          borderRadius: '999px',
                          background: hex,
                          border: '1px solid var(--m2m-border-strong)',
                          display: 'inline-block',
                        }}
                      />
                    )
                  )}
                </div>
              </button>

              <button
                type="button"
                data-testid="skill-colors-mode-brand"
                onClick={() => setColorSource('brand')}
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--m2m-radius-md)',
                  border: `1.5px solid ${colorSource === 'brand' ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)'}`,
                  background: colorSource === 'brand' ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-panel)',
                  color: 'var(--m2m-text-primary)',
                  textAlign: 'left',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ fontSize: '12px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <Palette size={12} /> Use My Brand Colors
                </div>
                <div style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
                  <span
                    style={{
                      width: '14px',
                      height: '14px',
                      borderRadius: '999px',
                      background: brandAccent,
                      border: '1px solid var(--m2m-border-strong)',
                      display: 'inline-block',
                    }}
                  />
                  <span
                    style={{
                      width: '14px',
                      height: '14px',
                      borderRadius: '999px',
                      background: brandSecondary,
                      border: '1px solid var(--m2m-border-strong)',
                      display: 'inline-block',
                    }}
                  />
                  <span style={{ fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-text-muted)' }}>
                    {globalBrand.name || 'Custom Brand'}
                  </span>
                </div>
              </button>
            </div>

            {colorSource === 'brand' && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--m2m-radius-md)',
                  background: 'var(--m2m-bg-inset)',
                  border: '1px solid var(--m2m-border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '14px',
                  flexWrap: 'wrap',
                }}
              >
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--m2m-text-primary)' }}>
                  <input
                    type="color"
                    aria-label="Brand primary accent color"
                    value={brandAccent}
                    onChange={(e) => setBrandAccent(e.target.value)}
                    style={{ width: '26px', height: '26px', border: 'none', background: 'transparent', cursor: 'pointer' }}
                  />
                  Accent <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-muted)' }}>{brandAccent}</span>
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--m2m-text-primary)' }}>
                  <input
                    type="color"
                    aria-label="Brand secondary color"
                    value={brandSecondary}
                    onChange={(e) => setBrandSecondary(e.target.value)}
                    style={{ width: '26px', height: '26px', border: 'none', background: 'transparent', cursor: 'pointer' }}
                  />
                  Secondary <span className="m2m-mono" style={{ fontSize: '11px', color: 'var(--m2m-text-muted)' }}>{brandSecondary}</span>
                </label>
                <div style={{ fontSize: '11px', color: 'var(--m2m-text-muted)', flexBasis: '100%' }}>
                  Keeps {skill.name}&apos;s grid, layout plates, typography &amp; motion signature while painting accents in your brand palette.
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid var(--m2m-border-subtle)',
            background: 'var(--m2m-bg-surface)',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: '8px',
          }}
        >
          <button type="button" className="m2m-btn" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            data-testid="confirm-new-film-from-skill"
            className="m2m-btn m2m-btn-primary"
            onClick={handleCreate}
          >
            <Sparkles size={13} /> Create {aspectRatio} Film
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
