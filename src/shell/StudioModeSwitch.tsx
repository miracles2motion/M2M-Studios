import React from 'react';
import { MessageSquareText, Hammer, SlidersHorizontal } from 'lucide-react';

/** Three-mode studio shell (Plan / Build / Editor). Pure presentational switch. */
export type StudioMode = 'plan' | 'build' | 'editor';
export const STUDIO_MODE_STORAGE_KEY = 'm2m:studio-mode';

export function resolveInitialStudioMode(projectMode?: string | null, projectBeatsBuilt?: number): StudioMode {
  if (projectMode === 'build' || projectMode === 'editor' || projectMode === 'plan') return projectMode;
  // Owner rule (v0.10.67): a project with no explicit mode ALWAYS opens in
  // Plan (chat) — never inherit the last-used global mode. The old global
  // fallback made every new project open in Build/Editor, which read as
  // "there is no way back to chat".
  void projectBeatsBuilt;
  return 'plan';
}

export function readStoredStudioMode(): StudioMode {
  if (typeof window === 'undefined') return 'plan';
  try {
    const raw = window.localStorage.getItem(STUDIO_MODE_STORAGE_KEY);
    return raw === 'build' || raw === 'editor' ? raw : 'plan';
  } catch { return 'plan'; }
}
export function writeStoredStudioMode(mode: StudioMode): void {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(STUDIO_MODE_STORAGE_KEY, mode); } catch { /* private mode */ }
}

const MODES: Array<{ id: StudioMode; label: string; title: string }> = [
  { id: 'plan', label: 'Plan', title: 'Plan mode — chat, brainstorm and finalize the implementation plan. Nothing is built here.' },
  { id: 'build', label: 'Build', title: 'Build mode — canvas + director chat. Everything (including export) is achievable here; the manual editor is optional.' },
  { id: 'editor', label: 'Editor', title: 'Editor mode — all manual tools. Changes made here are picked up automatically by Plan and Build.' },
];

export const StudioModeSwitch: React.FC<{ mode: StudioMode; onChange: (m: StudioMode) => void }> = ({ mode, onChange }) => (
  <div role="tablist" aria-label="Studio mode" className="m2m-mode-switch" style={{ display: 'inline-flex', gap: '2px', padding: '2px', borderRadius: '999px', border: '1px solid var(--m2m-border-subtle)', background: 'var(--m2m-bg-inset)', flexShrink: 0, marginLeft: 'auto' }}>
    {MODES.map((m) => {
      const Icon = m.id === 'plan' ? MessageSquareText : m.id === 'build' ? Hammer : SlidersHorizontal;
      const active = mode === m.id;
      return (
        <button key={m.id} type="button" role="tab" aria-selected={active} data-studio-mode={m.id} title={m.title}
          onClick={() => onChange(m.id)}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '4px 10px', borderRadius: '999px', border: 0, cursor: 'pointer', fontSize: '11px', fontWeight: active ? 700 : 500, color: active ? 'var(--m2m-text-on-accent)' : 'var(--m2m-text-secondary)', background: active ? 'var(--m2m-accent)' : 'transparent' }}>
          <Icon size={13} /> <span>{m.label}</span>
        </button>
      );
    })}
  </div>
);
