import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ArrowRight, RotateCcw, Trash2 } from 'lucide-react';
import type { TasteSkillSpec } from './tasteSkillTypes';

/** The same two-step destructive flow as Delete Project, shared by every Skill entry point. */
export function useSkillDeleteConfirmation(onConfirm: (skillId: string) => void) {
  const [pending, setPending] = useState<{ skill: TasteSkillSpec; step: 1 | 2 } | null>(null);
  const confirmRef = useRef(onConfirm);
  confirmRef.current = onConfirm;
  useEffect(() => {
    if (!pending) return;
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setPending(null); } };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [pending]);
  const request = (skill: TasteSkillSpec) => setPending({ skill, step: 1 });
  const confirm = () => {
    if (!pending) return;
    const skillId = pending.skill.id;
    setPending(null);
    confirmRef.current(skillId);
  };
  const modal = pending && typeof document !== 'undefined' ? createPortal(
    <div role="dialog" aria-modal="true" aria-label="Confirm Delete Skill" className="m2m-skill-delete-scrim" onClick={() => setPending(null)}>
      <div className="m2m-skill-delete-dialog" data-step={pending.step} onClick={(event) => event.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><AlertTriangle size={18} style={{ color: pending.step === 2 ? 'var(--m2m-danger-text)' : 'var(--m2m-alert-text)' }} /><h3 style={{ margin: 0, fontSize: 15 }}>{pending.step === 1 ? 'Delete Skill?' : 'Final Confirmation — Delete Skill'}</h3></div>
          <span className="m2m-badge m2m-mono" style={{ fontSize: 10, whiteSpace: 'nowrap' }}>Step {pending.step} of 2</span>
        </div>
        {pending.step === 1 ? <p style={{ margin: 0, color: 'var(--m2m-text-secondary)', lineHeight: 1.5 }}>Do you want to delete <strong style={{ color: 'var(--m2m-text-primary)' }}>“{pending.skill.name}”</strong> from My Library? Projects that already use it are not changed. Built-in Skills can be added again from the Marketplace.</p> : <div style={{ padding: 12, borderRadius: 'var(--m2m-radius-md)', background: 'var(--m2m-danger-bg)', border: '1px solid var(--m2m-danger-border)', color: 'var(--m2m-danger-text)', lineHeight: 1.5 }}>Please confirm one more time: <strong>“{pending.skill.name}”</strong> will be deleted from My Library. Imported or customized copies cannot be recovered unless you saved a bundle.</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          {pending.step === 1 ? <><button type="button" className="m2m-btn" onClick={() => setPending(null)}>Cancel</button><button type="button" className="m2m-btn m2m-btn-primary" onClick={() => setPending({ skill: pending.skill, step: 2 })}>Continue <ArrowRight size={14} /></button></> : <><button type="button" className="m2m-btn" onClick={() => setPending({ skill: pending.skill, step: 1 })}><RotateCcw size={13} /> Back</button><button type="button" className="m2m-btn" style={{ background: 'var(--m2m-danger-border)', color: 'var(--m2m-text-on-brand)', borderColor: 'var(--m2m-danger-border)', fontWeight: 700 }} onClick={confirm}><Trash2 size={14} /> Delete Skill</button></>}
        </div>
      </div>
    </div>, document.body) : null;
  return { request, modal };
}
