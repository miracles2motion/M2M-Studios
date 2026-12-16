import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Eye, Sparkles, Star, Trash2, X } from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import { SkillDetailSheet } from './SkillDetailSheet';
import { useSkillDeleteConfirmation } from './SkillDeleteConfirmation';
import type { TasteSkillSpec } from './tasteSkillTypes';
import {
  applyTasteSkillToDoc,
  listMarketplaceSkills,
  listLibrarySkills,
  getLibrarySkillById,
  removeSkillFromLibrary,
  toggleStarSkill,
} from './tasteSkillsRegistry';

export interface InEditorSkillPickerProps {
  isOpen: boolean;
  onClose: () => void;
}

export const InEditorSkillPicker: React.FC<InEditorSkillPickerProps> = ({ isOpen, onClose }) => {
  const activeProject = useStudioStore((s) => s.activeProject);
  const mutateDoc = useStudioStore((s) => s.mutateDoc);

  const [tab, setTab] = useState<'library' | 'marketplace'>('library');
  const [keepBrandColors, setKeepBrandColors] = useState(false);
  const [revision, setRevision] = useState(0);
  const [inspectSkill, setInspectSkill] = useState<TasteSkillSpec | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !inspectSkill) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, inspectSkill, onClose]);

  const librarySkills = useMemo(() => listLibrarySkills(), [revision, isOpen, tab]);
  const marketplaceSkills = useMemo(() => listMarketplaceSkills(), [revision, isOpen, tab]);
  const libraryIds = useMemo(() => new Set(librarySkills.map((s) => s.id)), [librarySkills]);



  const handleApplySkill = (skill: TasteSkillSpec) => {
    mutateDoc('apply_taste_skill', `Applied Taste Skill "${skill.name}"`, (doc) =>
      applyTasteSkillToDoc(doc, skill, {
        colorSource: keepBrandColors ? 'brand' : 'skill',
      })
    );
    setRevision((r) => r + 1);
  };

  const handleToggleStar = (e: React.MouseEvent, skillId: string) => {
    e.stopPropagation();
    const stored = getLibrarySkillById(skillId);
    if (stored) { deletion.request(stored); return; }
    toggleStarSkill(skillId);
    setRevision((r) => r + 1);
  };

  const handleDeleteSkill = (skillId: string) => {
    removeSkillFromLibrary(skillId);
    setInspectSkill((selected) => selected?.id === skillId && (tab === 'library' || !marketplaceSkills.some((skill) => skill.id === skillId)) ? null : selected);
    setRevision((r) => r + 1);
  };

  const deletion = useSkillDeleteConfirmation(handleDeleteSkill);
  if (!isOpen || !activeProject) return null;
  const activeSkillId = activeProject.doc.tasteSkillId;
  const visible = tab === 'library' ? librarySkills : marketplaceSkills;

  const drawerNode = (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="In-Editor Taste Skill Picker"
        data-testid="in-editor-skill-picker"
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 990,
          background: 'var(--m2m-overlay-backdrop)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          justifyContent: 'flex-end',
        }}
      >
        <aside
          onClick={(e) => e.stopPropagation()}
          style={{
            width: 'min(420px, 92vw)',
            height: '100%',
            background: 'var(--m2m-bg-elevated)',
            borderLeft: '1px solid var(--m2m-border-strong)',
            boxShadow: 'var(--m2m-shadow-high)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          {/* Header */}
          <div
            style={{
              padding: '14px 16px',
              borderBottom: '1px solid var(--m2m-border-subtle)',
              background: 'var(--m2m-bg-surface)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
            }}
          >
            <div>
              <span className="m2m-label" style={{ margin: 0 }}>
                STUDIO TASTE SKILL
              </span>
              <h3 style={{ margin: '2px 0 0', fontSize: '15px', fontWeight: 800, color: 'var(--m2m-text-primary)' }}>
                Switch Skill Without Leaving Editor
              </h3>
            </div>
            <button
              type="button"
              className="m2m-icon-btn"
              onClick={onClose}
              aria-label="Close Skill Picker"
            >
              <X size={16} />
            </button>
          </div>

          {/* 2-Tab Bar: My Library (default) | Browse Marketplace */}
          <div
            role="tablist"
            aria-label="In-Editor Skill Views"
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '6px',
              padding: '10px 14px',
              borderBottom: '1px solid var(--m2m-border-subtle)',
              background: 'var(--m2m-bg-surface)',
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'library'}
              className={`m2m-btn ${tab === 'library' ? 'm2m-btn-primary' : 'm2m-btn-ghost'}`}
              style={{ height: '30px', fontSize: '12px' }}
              onClick={() => setTab('library')}
            >
              My Library ({librarySkills.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'marketplace'}
              className={`m2m-btn ${tab === 'marketplace' ? 'm2m-btn-primary' : 'm2m-btn-ghost'}`}
              style={{ height: '30px', fontSize: '12px' }}
              onClick={() => setTab('marketplace')}
            >
              Browse Marketplace ({marketplaceSkills.length})
            </button>
          </div>

          {/* Color Source Toggle: Skill Colors vs Keep My Brand Colors */}
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '8px 14px',
              borderBottom: '1px solid var(--m2m-border-subtle)',
              background: 'var(--m2m-bg-inset)',
              fontSize: '12px',
              color: 'var(--m2m-text-secondary)',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={keepBrandColors}
              onChange={(e) => setKeepBrandColors(e.target.checked)}
            />
            <span>Keep my project&apos;s Brand Colors when applying a Skill</span>
          </label>

          {/* Skills List */}
          <div
            className="m2m-scroll"
            style={{
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            {visible.length === 0 ? (
              <div
                style={{
                  padding: '24px 16px',
                  borderRadius: 'var(--m2m-radius-md)',
                  border: '1px dashed var(--m2m-border-strong)',
                  background: 'var(--m2m-bg-inset)',
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--m2m-text-primary)' }}>
                  {tab === 'library' ? 'No saved skills in My Library yet' : 'No Marketplace Skills available yet'}
                </div>
                <p style={{ margin: 0, fontSize: '12px', color: 'var(--m2m-text-secondary)' }}>
                  {tab === 'library' ? 'Import a Skill in the Marketplace to add it to your library.' : 'New Skills will appear here when added. You can import your own Skills into My Library.'}
                </p>
                {tab === 'library' && <button
                  type="button"
                  className="m2m-btn m2m-btn-primary"
                  style={{ fontSize: '12px' }}
                  onClick={() => setTab('marketplace')}
                >
                  Browse Marketplace
                </button>}
              </div>
            ) : (
              visible.map((skill) => {
                const isActive = activeSkillId === skill.id;
                const starred = libraryIds.has(skill.id);
                return (
                  <div
                    key={skill.id}
                    className="m2m-card"
                    style={{
                      padding: '11px 12px',
                      background: isActive ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-panel)',
                      border: `1px solid ${isActive ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)'}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                        <span
                          aria-hidden="true"
                          style={{
                            width: '14px',
                            height: '14px',
                            borderRadius: '999px',
                            background: skill.palette.accent,
                            border: `2px solid ${skill.palette.surface}`,
                            flexShrink: 0,
                          }}
                        />
                        <span
                          style={{
                            fontSize: '13px',
                            fontWeight: 700,
                            color: 'var(--m2m-text-primary)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {skill.name}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                        <span className="m2m-badge m2m-mono" style={{ fontSize: 'var(--m2m-font-xs)' }}>
                          {skill.dimensionProfile.toUpperCase()}
                        </span>
                        {(!starred || tab === 'marketplace') && <button
                          type="button"
                          className="m2m-icon-btn"
                          style={{ width: '26px', height: '26px' }}
                          aria-label={starred ? `Unstar ${skill.name}` : `Star ${skill.name}`}
                          onClick={(e) => handleToggleStar(e, skill.id)}
                        >
                          <Star size={13} fill={starred ? 'currentColor' : 'none'} />
                        </button>}
                        {starred && <button
                          type="button"
                          className="m2m-icon-btn"
                          style={{ width: '26px', height: '26px', color: 'var(--m2m-danger-text)' }}
                          aria-label={`Delete ${skill.name}`}
                          title="Delete Skill from My Library"
                          onClick={(e) => { e.stopPropagation(); deletion.request(skill); }}
                        >
                          <Trash2 size={13} />
                        </button>}
                      </div>
                    </div>

                    <div style={{ fontSize: 'var(--m2m-font-md)', color: 'var(--m2m-text-secondary)', lineHeight: 1.4 }}>
                      {skill.tagline}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                      <span className="m2m-mono" style={{ fontSize: '10px', color: 'var(--m2m-text-muted)' }}>
                        {skill.components.length} components · {skill.motionSignature.entrance}
                      </span>
                      <div style={{ display: 'flex', gap: '5px' }}>
                        <button
                          type="button"
                          className="m2m-btn"
                          style={{ height: '26px', padding: '0 8px', fontSize: '11px' }}
                          onClick={() => setInspectSkill(skill)}
                        >
                          <Eye size={12} /> Inspect
                        </button>
                        <button
                          type="button"
                          className={`m2m-btn ${isActive ? '' : 'm2m-btn-primary'}`}
                          style={{ height: '26px', padding: '0 9px', fontSize: '11px' }}
                          onClick={() => handleApplySkill(skill)}
                        >
                          {isActive ? <Check size={12} /> : <Sparkles size={12} />}
                          <span>{isActive ? 'Active' : 'Apply'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>

      {inspectSkill && (
        <SkillDetailSheet
          skill={inspectSkill}
          onClose={() => setInspectSkill(null)}
          onSkillUpdated={(updated) => {
            setInspectSkill(updated);
            setRevision((r) => r + 1);
          }}
          onSkillDeleted={handleDeleteSkill}
          onRequestDelete={deletion.request}
          onApplyToProject={(skill) => {
            handleApplySkill(skill);
            onClose();
          }}
        />
      )}
      {deletion.modal}
    </>
  );

  return typeof document !== 'undefined' ? createPortal(drawerNode, document.body) : drawerNode;
};
