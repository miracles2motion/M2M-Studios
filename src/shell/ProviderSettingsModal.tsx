import React, { useState } from 'react';
import { Activity, Check, KeyRound, ShieldCheck, Trash2, X } from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import { AI_PROVIDER_PRESETS } from '../types/motionDoc';

export const ProviderSettingsModal: React.FC = () => {
  const isOpen = useStudioStore((s) => s.isProviderModalOpen);
  const setOpen = useStudioStore((s) => s.setProviderModalOpen);
  const byok = useStudioStore((s) => s.byok);
  const updateByok = useStudioStore((s) => s.updateByok);
  const clearByokKey = useStudioStore((s) => s.clearByokKey);
  const recordAIFlight = useStudioStore((s) => s.recordAIFlight);
  const activeProject = useStudioStore((s) => s.activeProject);

  const [probeState, setProbeState] = useState<{
    loading: boolean;
    ok?: boolean;
    message?: string;
  }>({ loading: false });

  if (!isOpen) return null;

  const activePreset = AI_PROVIDER_PRESETS.find((p) => p.id === byok.providerId) ?? AI_PROVIDER_PRESETS[0];

  const handleSelectProvider = (providerId: string) => {
    const preset = AI_PROVIDER_PRESETS.find((p) => p.id === providerId);
    if (!preset) return;
    setProbeState({ loading: false });
    updateByok({
      providerId: preset.id,
      baseUrl: preset.baseUrl,
      model: preset.defaultModels[0],
    });
  };

  const handleTestKey = async () => {
    if (!byok.apiKey.trim()) {
      setProbeState({ loading: false, ok: false, message: 'Paste an API key first to test connectivity.' });
      return;
    }
    setProbeState({ loading: true, message: 'Testing key via stateless /api/ai/keytest...' });
    const started = performance.now();
    try {
      const r = await fetch('/api/ai/keytest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-m2m-key': byok.apiKey.trim(),
        },
        body: JSON.stringify({
          providerId: byok.providerId,
          baseUrl: byok.baseUrl,
          model: byok.model,
        }),
      });
      const data = (await r.json()) as {
        ok?: boolean;
        status?: number;
        fault?: string | null;
        ms?: number;
        detail?: string;
      };
      const elapsed = data.ms ?? Math.round(performance.now() - started);
      setProbeState({
        loading: false,
        ok: Boolean(data.ok),
        message: data.ok
          ? `Connected (${data.status ?? 200}) in ${elapsed}ms — ${byok.model} ready.`
          : `HTTP ${data.status ?? r.status} (${data.fault ?? 'error'}): ${data.detail ?? 'Check key or model ID.'}`,
      });

      recordAIFlight({
        turnId: `keytest_${Date.now().toString(36)}`,
        at: Date.now(),
        phase: 'keytest',
        provider: byok.providerId,
        model: byok.model,
        httpStatus: data.status ?? r.status,
        timing: { ttftMs: elapsed, totalMs: elapsed, streamChunks: 0, aborted: false },
        promptDigest: {
          aspectRatio: activeProject?.doc.format.aspectRatio ?? '9:16',
          renderMode: activeProject?.doc.renderMode ?? '2.5dSpatial',
          beatCount: activeProject?.doc.beats.length ?? 0,
          lockedPaths: [],
        },
        rawModelOutput: '',
        openUiParse: { validStatements: 0, recoveredStatements: 0, syntaxWarnings: [], unknownComponents: [] },
        linterReactions: { autoHealed: [], rejectedOps: [], autoRetryTriggered: false },
        error: data.ok
          ? undefined
          : {
              code: String(data.fault ?? data.status ?? 'KEYTEST_FAILED'),
              message: String(data.detail ?? 'Key probe failed'),
            },
      });
    } catch (err) {
      setProbeState({
        loading: false,
        ok: false,
        message: err instanceof Error ? err.message : 'Network error during key test.',
      });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Multi-Provider BYOK Vault"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        background: 'color-mix(in srgb, var(--m2m-bg-canvas) 78%, transparent)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={() => setOpen(false)}
    >
      <div
        className="m2m-card m2m-scroll"
        style={{
          width: '100%',
          maxWidth: '640px',
          maxHeight: '88dvh',
          overflowY: 'auto',
          padding: '22px',
          boxShadow: 'var(--m2m-shadow-floating)',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <KeyRound size={18} style={{ color: 'var(--m2m-accent)' }} />
            <div>
              <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>Multi-Provider BYOK Vault</h2>
              <div style={{ fontSize: '12px', color: 'var(--m2m-text-secondary)' }}>
                100% Pure Uncapped BYOK · Zero server keys · Zero M2M usage limits
              </div>
            </div>
          </div>

          <button type="button" className="m2m-btn m2m-btn-ghost" onClick={() => setOpen(false)} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        {/* Security & Uncapped Guarantee Banner */}
        <div
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--m2m-radius-md)',
            background: 'var(--m2m-bg-inset)',
            border: '1px solid var(--m2m-border-subtle)',
            display: 'flex',
            gap: '10px',
            alignItems: 'flex-start',
            fontSize: '12px',
            color: 'var(--m2m-text-secondary)',
            lineHeight: 1.45,
          }}
        >
          <ShieldCheck size={18} style={{ color: 'var(--m2m-ok)', flexShrink: 0, marginTop: '2px' }} />
          <div>
            Your API key stays strictly in this browser ({byok.rememberKeyLocally ? 'localStorage' : 'sessionStorage'})
            and is <strong>never</strong> logged, capped, throttled, or written to <code className="m2m-mono">project.json</code>.
            Use your key freely until upstream provider limits. Keyless Studio mode always remains unlocked.
          </div>
        </div>

        {/* Provider Preset Grid */}
        <div>
          <label className="m2m-label">Select AI Provider Preset (10 Supported)</label>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))',
              gap: '8px',
            }}
          >
            {AI_PROVIDER_PRESETS.map((preset) => {
              const selected = preset.id === byok.providerId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectProvider(preset.id)}
                  style={{
                    textAlign: 'left',
                    padding: '9px 11px',
                    borderRadius: 'var(--m2m-radius-md)',
                    border: `1px solid ${selected ? 'var(--m2m-accent)' : 'var(--m2m-border-subtle)'}`,
                    background: selected ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-elevated)',
                    color: 'var(--m2m-text-primary)',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: '12px', fontWeight: 700, display: 'flex', justifyContent: 'space-between' }}>
                    <span>{preset.name}</span>
                    {selected && <Check size={13} style={{ color: 'var(--m2m-accent)' }} />}
                  </div>
                  <div className="m2m-mono" style={{ fontSize: '10.5px', color: 'var(--m2m-text-muted)', marginTop: '3px' }}>
                    {preset.defaultModels[0]}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Endpoint + Model */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <div>
            <label className="m2m-label">Model ID (Preset or Custom)</label>
            <input
              className="m2m-input m2m-mono"
              list="m2m-provider-models"
              value={byok.model}
              onChange={(e) => updateByok({ model: e.target.value })}
            />
            <datalist id="m2m-provider-models">
              {activePreset.defaultModels.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </div>

          <div>
            <label className="m2m-label">Base URL</label>
            <input
              className="m2m-input m2m-mono"
              value={byok.baseUrl}
              onChange={(e) => updateByok({ baseUrl: e.target.value })}
            />
          </div>
        </div>

        {/* API Key Input */}
        <div>
          <label className="m2m-label">API Key ({activePreset.keyHint})</label>
          <div style={{ display: 'flex', gap: '8px' }}>
            <input
              type="password"
              className="m2m-input m2m-mono"
              placeholder={`Paste ${activePreset.name} key...`}
              value={byok.apiKey}
              onChange={(e) => updateByok({ apiKey: e.target.value })}
            />
            <button
              type="button"
              className="m2m-btn"
              disabled={probeState.loading || !byok.apiKey.trim()}
              onClick={() => void handleTestKey()}
              title="Send 1-token ping to verify key & model"
            >
              <Activity size={14} /> {probeState.loading ? 'Testing...' : 'Test Key'}
            </button>
            {byok.apiKey && (
              <button type="button" className="m2m-btn" onClick={clearByokKey} title="Clear stored key">
                <Trash2 size={14} /> Clear
              </button>
            )}
          </div>
          {probeState.message && (
            <div
              className="m2m-mono"
              style={{
                marginTop: '6px',
                fontSize: '11px',
                color: probeState.ok ? 'var(--m2m-ok)' : 'var(--m2m-warn)',
              }}
            >
              {probeState.message}
            </div>
          )}
        </div>

        {/* Remember Checkbox + Done */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={byok.rememberKeyLocally}
              onChange={(e) => updateByok({ rememberKeyLocally: e.target.checked })}
            />
            <span>Remember key across browser restarts (localStorage; default is session-only)</span>
          </label>

          <button type="button" className="m2m-btn m2m-btn-primary" onClick={() => setOpen(false)}>
            Save & Close
          </button>
        </div>
      </div>
    </div>
  );
};
