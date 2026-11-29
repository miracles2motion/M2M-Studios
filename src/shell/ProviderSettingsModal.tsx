import React from 'react';
import { Check, KeyRound, ShieldCheck, Trash2, X } from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import { AI_PROVIDER_PRESETS } from '../types/motionDoc';

export const ProviderSettingsModal: React.FC = () => {
  const isOpen = useStudioStore((s) => s.isProviderModalOpen);
  const setOpen = useStudioStore((s) => s.setProviderModalOpen);
  const byok = useStudioStore((s) => s.byok);
  const updateByok = useStudioStore((s) => s.updateByok);
  const clearByokKey = useStudioStore((s) => s.clearByokKey);

  if (!isOpen) return null;

  const activePreset = AI_PROVIDER_PRESETS.find((p) => p.id === byok.providerId) ?? AI_PROVIDER_PRESETS[0];

  const handleSelectProvider = (providerId: string) => {
    const preset = AI_PROVIDER_PRESETS.find((p) => p.id === providerId);
    if (!preset) return;
    updateByok({
      providerId: preset.id,
      baseUrl: preset.baseUrl,
      model: preset.defaultModels[0],
    });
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
            {byok.apiKey && (
              <button type="button" className="m2m-btn" onClick={clearByokKey} title="Clear stored key">
                <Trash2 size={14} /> Clear
              </button>
            )}
          </div>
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
