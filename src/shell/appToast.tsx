import React, { useEffect, useRef, useState } from 'react';

/**
 * Minimal app-wide toast (Phase C). The app had no toast system; share failures
 * need a non-modal signal. Design-token styled (check-tokens gate: no raw colors).
 */
export interface AppToastState {
  id: number;
  message: string;
  tone: 'error' | 'info';
}

let nextId = 1;
type Listener = (toast: AppToastState | null) => void;
const listeners = new Set<Listener>();

export function showAppToast(message: string, tone: AppToastState['tone'] = 'info'): void {
  const toast: AppToastState = { id: nextId++, message, tone };
  listeners.forEach((fn) => fn(toast));
}

export const AppToastHost: React.FC = () => {
  const [toast, setToast] = useState<AppToastState | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const fn: Listener = (next) => {
      setToast(next);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (next) {
        timerRef.current = window.setTimeout(() => setToast(null), 4500);
      }
    };
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  if (!toast) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="app-toast"
      onClick={() => setToast(null)}
      style={{
        position: 'fixed',
        left: '50%',
        bottom: '20px',
        transform: 'translateX(-50%)',
        zIndex: 200,
        maxWidth: 'min(92vw, 460px)',
        padding: '10px 16px',
        borderRadius: 'var(--m2m-radius-md)',
        background: toast.tone === 'error' ? 'var(--m2m-danger-bg)' : 'var(--m2m-bg-panel)',
        color: toast.tone === 'error' ? 'var(--m2m-danger-text)' : 'var(--m2m-text-primary)',
        border: '1px solid var(--m2m-border-strong)',
        boxShadow: 'var(--m2m-shadow-lg)',
        fontSize: '13px',
        fontWeight: 600,
        textAlign: 'center',
        cursor: 'pointer',
      }}
    >
      {toast.message}
    </div>
  );
};
