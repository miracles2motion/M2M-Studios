import React, { useEffect, useRef, useState } from 'react';
import { Check, Download, RefreshCw } from 'lucide-react';
import {
  applyUpdate,
  checkForUpdate,
  type UpdateCheckResult,
} from '../pwa/updateCheck';
import { M2M_ENGINE_VERSION } from '../version';

type PanelState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'up-to-date'; latest: string }
  | { kind: 'update-available'; latest: string }
  | { kind: 'offline' }
  | { kind: 'error'; message: string }
  | { kind: 'applying' };

function toPanel(r: Exclude<UpdateCheckResult, { kind: 'no-sw' }>): PanelState {
  return r.kind === 'up-to-date' || r.kind === 'update-available'
    ? { kind: r.kind, latest: r.latest }
    : r.kind === 'offline'
      ? { kind: 'offline' }
      : { kind: 'error', message: (r as { message: string }).message };
}

/**
 * Settings item #1 (Phase 0): manual update check.
 * Compares the running build against deployed /version.json, then activates
 * the waiting service worker and reloads into the new version.
 */
export const AppUpdatePanel: React.FC = () => {
  const [state, setState] = useState<PanelState>({ kind: 'idle' });
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const runCheck = async () => {
    setState({ kind: 'checking' });
    const result = await checkForUpdate();
    if (!mounted.current) return;
    setCheckedAt(Date.now());
    setState(result.kind === 'no-sw' ? { kind: 'error', message: 'Service worker unavailable' } : toPanel(result));
  };

  const runApply = async () => {
    setState({ kind: 'applying' });
    await applyUpdate();
  };

  const latest =
    state.kind === 'up-to-date' || state.kind === 'update-available' ? state.latest : null;

  return (
    <section
      aria-label="App Update"
      data-testid="app-update-panel"
      className="m2m-card"
      style={{
        padding: '20px',
        background: 'var(--m2m-bg-surface)',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <RefreshCw size={18} style={{ color: 'var(--m2m-text-brand)' }} />
        <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>App Update</h2>
        {state.kind === 'update-available' && (
          <span
            className="m2m-badge m2m-mono"
            style={{ fontSize: '10px' }}
            data-testid="update-available-badge"
          >
            UPDATE AVAILABLE
          </span>
        )}
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '12px',
        }}
      >
        <div
          style={{
            padding: '14px',
            borderRadius: 'var(--m2m-radius-md)',
            background: 'var(--m2m-bg-inset)',
            border: '1px solid var(--m2m-border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span className="m2m-label">THIS DEVICE</span>
          <span style={{ fontSize: '18px', fontWeight: 700 }} data-testid="current-version">
            {M2M_ENGINE_VERSION}
          </span>
          <span style={{ fontSize: '12px', color: 'var(--m2m-text-secondary)' }}>
            Version running on this device right now.
          </span>
        </div>

        <div
          style={{
            padding: '14px',
            borderRadius: 'var(--m2m-radius-md)',
            background: 'var(--m2m-bg-inset)',
            border: '1px solid var(--m2m-border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          <span className="m2m-label">LATEST PUBLISHED</span>
          <span style={{ fontSize: '18px', fontWeight: 700 }} data-testid="latest-version">
            {latest ?? '—'}
          </span>
          <span style={{ fontSize: '12px', color: 'var(--m2m-text-secondary)' }}>
            {checkedAt
              ? `Checked ${new Date(checkedAt).toLocaleTimeString()}`
              : 'Not checked yet this session.'}
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="button"
          className="m2m-btn m2m-btn-primary"
          data-testid="check-update-button"
          disabled={state.kind === 'checking' || state.kind === 'applying'}
          onClick={() => void runCheck()}
        >
          <RefreshCw size={14} className={state.kind === 'checking' ? 'm2m-spin' : undefined} />
          {state.kind === 'checking' ? 'Checking…' : 'Check for updates'}
        </button>

        {state.kind === 'update-available' && (
          <button
            type="button"
            className="m2m-btn m2m-btn-primary"
            data-testid="apply-update-button"
            onClick={() => void runApply()}
          >
            <Download size={14} /> Update to {latest} &amp; reload
          </button>
        )}

        {state.kind === 'up-to-date' && (
          <span
            data-testid="update-status-up-to-date"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}
          >
            <Check size={15} style={{ color: 'var(--m2m-text-brand)' }} />
            You&apos;re on the latest version.
          </span>
        )}
        {state.kind === 'offline' && (
          <span data-testid="update-status-offline" style={{ fontSize: '13px', color: 'var(--m2m-text-secondary)' }}>
            You&apos;re offline — reconnect, then check again.
          </span>
        )}
        {state.kind === 'error' && (
          <span data-testid="update-status-error" style={{ fontSize: '13px', color: 'var(--m2m-text-secondary)' }}>
            {state.message}
          </span>
        )}
        {state.kind === 'applying' && (
          <span data-testid="update-status-applying" style={{ fontSize: '13px' }}>
            Updating… the app will reload into the new version.
          </span>
        )}
      </div>

      <p style={{ margin: 0, fontSize: '12px', color: 'var(--m2m-text-secondary)' }}>
        Installed on your phone as an app? This is the reliable way to pull a new release —
        tap <strong>Check for updates</strong>, then <strong>Update &amp; reload</strong>. Your
        projects stay on this device; nothing is lost.
      </p>
    </section>
  );
};
