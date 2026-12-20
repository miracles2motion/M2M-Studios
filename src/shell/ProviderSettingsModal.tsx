import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Activity,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { discoverProviderModels } from '../ai/discoverModels';
import { MODEL_CATALOG_VERSION, resolveModelVision, subscribeVisionCapabilities, visionCapabilityRevision } from '../ai/modelCapabilityCatalog';
import { useStudioStore } from '../store/studioStore';
import { AI_PROVIDER_PRESETS, type DiscoveredModel } from '../types/motionDoc';

export function filterDiscoveredModels(
  models: DiscoveredModel[],
  query: string
): DiscoveredModel[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return models;
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  return models.filter((m) => {
    const haystack = `${m.id} ${m.label} ${m.ownedBy ?? ''}`.toLowerCase();
    return tokens.every((tok) => haystack.includes(tok));
  });
}

function formatContextBadge(ctx?: number): string | null {
  if (!ctx || ctx <= 0) return null;
  if (ctx >= 1_000_000) return `${(ctx / 1_000_000).toFixed(ctx % 1_000_000 === 0 ? 0 : 1)}M ctx`;
  if (ctx >= 1_000) return `${Math.round(ctx / 1_000)}k ctx`;
  return `${ctx} ctx`;
}

export const ByokSettingsPanel: React.FC<{
  embedded?: boolean;
  onClose?: () => void;
}> = ({ embedded = false, onClose }) => {
  const isOpen = useStudioStore((s) => s.isProviderModalOpen);
  const setOpen = useStudioStore((s) => s.setProviderModalOpen);
  const byok = useStudioStore((s) => s.byok);
  const byokProfiles = useStudioStore((s) => s.byokProfiles);
  const selectByokProvider = useStudioStore((s) => s.selectByokProvider);
  const updateByok = useStudioStore((s) => s.updateByok);
  const setDiscoveredModelsForProvider = useStudioStore((s) => s.setDiscoveredModelsForProvider);
  const clearByokKey = useStudioStore((s) => s.clearByokKey);
  const modelRoles = useStudioStore((s) => s.modelRoles);
  const setModelRoles = useStudioStore((s) => s.setModelRoles);
  const secondaryProviderId = useStudioStore((s) => s.secondaryProviderId);
  const setSecondaryProviderId = useStudioStore((s) => s.setSecondaryProviderId);
  const recordAIFlight = useStudioStore((s) => s.recordAIFlight);
  const activeProject = useStudioStore((s) => s.activeProject);

  const [showKey, setShowKey] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [discoveryState, setDiscoveryState] = useState<{
    loading: boolean;
    ok?: boolean;
    message?: string;
  }>({ loading: false });
  const [probeState, setProbeState] = useState<{
    loading: boolean;
    ok?: boolean;
    message?: string;
  }>({ loading: false });

  const latestTargetRef = useRef({ providerId: byok.providerId, apiKey: byok.apiKey, baseUrl: byok.baseUrl });
  latestTargetRef.current = { providerId: byok.providerId, apiKey: byok.apiKey, baseUrl: byok.baseUrl };
  const discoveryRequestRef = useRef(0);

  const activePreset = useMemo(
    () => AI_PROVIDER_PRESETS.find((p) => p.id === byok.providerId) ?? AI_PROVIDER_PRESETS[0],
    [byok.providerId]
  );

  const activeProfile = byokProfiles[byok.providerId];
  const discoveredModels = activeProfile?.discoveredModels ?? [];
  const legacyCatalog = discoveredModels.length > 0 && activeProfile?.modelCatalogVersion !== MODEL_CATALOG_VERSION;
  useSyncExternalStore(subscribeVisionCapabilities, visionCapabilityRevision, visionCapabilityRevision);
  const selectedModel = discoveredModels.find((model) => model.id === byok.model);
  const selectedContext = formatContextBadge(selectedModel?.contextLength);
  const selectedVision = resolveModelVision(byok.providerId, byok.model, byok.visionPreference, selectedModel, byok.baseUrl);
  const selectedVisionTitle = selectedVision.reason === 'disabled' ? 'Vision-capable; image input is disabled for this provider' : selectedVision.source === 'provider' ? 'Vision input supported (provider metadata)' : 'Vision input supported (verified M2M model)';

  // Reset transient UI state cleanly whenever the user switches AI providers
  useEffect(() => {
    setShowKey(false);
    setModelSearch('');
    setProbeState({ loading: false });
    setDiscoveryState({ loading: false });
  }, [byok.providerId]);

  const runModelDiscovery = useCallback(
    async (opts?: { silentIfMissingKey?: boolean }) => {
      const targetProviderId = byok.providerId;
      const key = byok.apiKey.trim();
      const baseUrl = byok.baseUrl;
      const isPublic = Boolean(activePreset.publicModelCatalog);

      if (!key && !isPublic) {
        if (!opts?.silentIfMissingKey) {
          setDiscoveryState({
            loading: false,
            ok: false,
            message: `Paste your ${activePreset.name} API key above to discover available models.`,
          });
        }
        return;
      }

      const requestId = ++discoveryRequestRef.current;
      setDiscoveryState({
        loading: true,
        message: `Querying live ${activePreset.name} model catalog...`,
      });

      const res = await discoverProviderModels({
        providerId: targetProviderId,
        baseUrl,
        apiKey: key,
      });

      const latest = latestTargetRef.current;
      if (discoveryRequestRef.current !== requestId || latest.providerId !== targetProviderId || latest.apiKey.trim() !== key || latest.baseUrl !== baseUrl) return;

      if (res.ok) {
        setDiscoveredModelsForProvider(targetProviderId, res.models);
        setDiscoveryState({
          loading: false,
          ok: true,
          message:
            res.models.length > 0
              ? `Discovered ${res.models.length} live models (${res.ms}ms). Type below to filter & click to select.`
              : `Connected (${res.ms}ms), but provider returned 0 models. You can type a custom model ID below.`,
        });
      } else {
        setDiscoveryState({
          loading: false,
          ok: false,
          message: res.error || 'Could not fetch live models. Check API key or endpoint.',
        });
      }
    },
    [
      activePreset.name,
      activePreset.publicModelCatalog,
      byok.apiKey,
      byok.baseUrl,
      byok.providerId,
      setDiscoveredModelsForProvider,
    ]
  );

  const isActiveView = embedded || isOpen;

  // Auto-discover live models when panel mounts/opens or when pasting a key for a provider with empty catalog
  useEffect(() => {
    if (!isActiveView) return;
    const hasKey = byok.apiKey.trim().length >= 8;
    const canAutoDiscover = hasKey || Boolean(activePreset.publicModelCatalog);
    if (!canAutoDiscover || discoveredModels.length > 0) return;

    const timer = window.setTimeout(() => {
      void runModelDiscovery({ silentIfMissingKey: true });
    }, 420);
    return () => window.clearTimeout(timer);
  }, [
    isActiveView,
    byok.providerId,
    byok.apiKey,
    activePreset.publicModelCatalog,
    discoveredModels.length,
    runModelDiscovery,
  ]);

  const filteredModels = useMemo(
    () => filterDiscoveredModels(discoveredModels, modelSearch),
    [discoveredModels, modelSearch]
  );

  if (!isActiveView) return null;

  const handleSelectProvider = (providerId: string) => {
    if (providerId === byok.providerId) return;
    setShowKey(false);
    setModelSearch('');
    setProbeState({ loading: false });
    setDiscoveryState({ loading: false });
    selectByokProvider(providerId);
  };

  const handleTestKey = async () => {
    const key = byok.apiKey.trim();
    if (!key && !activePreset.publicModelCatalog) {
      setProbeState({
        loading: false,
        ok: false,
        message: `Paste your ${activePreset.name} API key first to test connectivity.`,
      });
      return;
    }

    setProbeState({ loading: true, message: discoveredModels.length ? 'Testing key...' : 'Testing key & discovering live models...' });
    const started = performance.now();

    try {
      // New connections discover immediately; saved catalogs update explicitly through Refresh.
      if (!discoveredModels.length) void runModelDiscovery({ silentIfMissingKey: true });

      const r = await fetch('/api/ai/keytest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(key ? { 'x-m2m-key': key } : {}),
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
          ? `Verified ${activePreset.name} (${data.status ?? 200}) in ${elapsed}ms${
              byok.model ? ` · Active model: ${byok.model}` : ' · Select a model below'
            }`
          : `HTTP ${data.status ?? r.status} (${data.fault ?? 'error'}): ${
              data.detail ?? 'Check API key or endpoint URL.'
            }`,
      });

      recordAIFlight({
        turnId: `keytest_${Date.now().toString(36)}`,
        at: Date.now(),
        phase: 'keytest',
        provider: byok.providerId,
        model: byok.model || '(discovering)',
        httpStatus: data.status ?? r.status,
        timing: { ttftMs: elapsed, totalMs: elapsed, streamChunks: 0, aborted: false },
        promptDigest: {
          aspectRatio: activeProject?.doc.format.aspectRatio ?? '9:16',
          renderMode: activeProject?.doc.renderMode ?? '2.5dSpatial',
          beatCount: activeProject?.doc.beats.length ?? 0,
          lockedPaths: [],
        },
        rawModelOutput: '',
        openUiParse: {
          validStatements: 0,
          recoveredStatements: 0,
          syntaxWarnings: [],
          unknownComponents: [],
        },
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

  const configuredCount = Object.values(byokProfiles).filter(
    (p) => p.apiKey.trim().length > 0
  ).length;
  const activeHasKey = byok.apiKey.trim().length > 0;
  const trimmedSearch = modelSearch.trim();
  const exactMatchExists = discoveredModels.some(
    (m) => m.id.toLowerCase() === trimmedSearch.toLowerCase()
  );

  const closeHandler = onClose ?? (() => setOpen(false));

  const panelBody = (
    <div
      className={embedded ? undefined : 'm2m-scroll'}
      style={{
        width: '100%',
        maxWidth: embedded ? '100%' : '640px',
        maxHeight: embedded ? undefined : '90dvh',
        overflowY: embedded ? undefined : 'auto',
        background: embedded ? 'var(--m2m-bg-surface)' : 'var(--m2m-bg-elevated)',
        border: `1px solid ${embedded ? 'var(--m2m-border-subtle)' : 'var(--m2m-border-strong)'}`,
        borderRadius: 'var(--m2m-radius-lg)',
        padding: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
      }}
      onClick={embedded ? undefined : (e) => e.stopPropagation()}
    >
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <KeyRound size={18} style={{ color: 'var(--m2m-text-brand)' }} />
          <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>
            Multi-Provider BYOK Vault
          </h2>
          <span className="m2m-badge">Isolated Keys · Live Discovery</span>
          {configuredCount > 0 && (
            <span
              className="m2m-badge m2m-mono"
              style={{ color: 'var(--m2m-ok)', borderColor: 'var(--m2m-border-subtle)' }}
            >
              {configuredCount} saved
            </span>
          )}
        </div>
        {!embedded && (
          <button
            type="button"
            className="m2m-icon-btn"
            onClick={closeHandler}
            aria-label="Close BYOK Vault"
          >
            <X size={16} />
          </button>
        )}
      </div>

        <div
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--m2m-radius-md)',
            background: 'var(--m2m-accent-soft)',
            border: '1px solid var(--m2m-border-accent)',
            display: 'flex',
            gap: '8px',
            alignItems: 'flex-start',
            fontSize: '12px',
            color: 'var(--m2m-text-primary)',
            lineHeight: 1.45,
          }}
        >
          <ShieldCheck
            size={16}
            style={{ color: 'var(--m2m-accent-2)', flexShrink: 0, marginTop: '2px' }}
          />
          <div>
            <strong>Strict Per-Provider Isolation:</strong> Each AI provider maintains its own separate API key and live model list. Switching providers never exposes another provider&apos;s key, and keys are redacted from all exports.
          </div>
        </div>

        {/* 1. Per-Provider Grid with Independent Key Status */}
        <div>
          <span className="m2m-label">1. CHOOSE AI PROVIDER (EACH HAS ITS OWN ISOLATED KEY)</span>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(178px, 1fr))',
              gap: '6px',
            }}
          >
            {AI_PROVIDER_PRESETS.map((preset) => {
              const selected = preset.id === byok.providerId;
              const profileHasKey = Boolean(
                byokProfiles[preset.id]?.apiKey && byokProfiles[preset.id].apiKey.trim().length > 0
              );
              const savedModel = byokProfiles[preset.id]?.model || '';

              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectProvider(preset.id)}
                  style={{
                    textAlign: 'left',
                    padding: '8px 10px',
                    borderRadius: 'var(--m2m-radius-sm)',
                    background: selected ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-inset)',
                    border: `1px solid ${
                      selected ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)'
                    }`,
                    color: 'var(--m2m-text-primary)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '3px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '6px',
                      width: '100%',
                    }}
                  >
                    <span
                      style={{
                        fontSize: '12px',
                        fontWeight: selected ? 700 : 600,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {preset.name}
                    </span>
                    <span
                      className="m2m-mono"
                      style={{
                        fontSize: 'var(--m2m-font-xs)',
                        flexShrink: 0,
                        color: profileHasKey ? 'var(--m2m-ok)' : 'var(--m2m-text-muted)',
                      }}
                    >
                      {profileHasKey ? '● Key set' : '○ Empty'}
                    </span>
                  </div>
                  <div
                    className="m2m-mono"
                    style={{
                      fontSize: '10px',
                      color: 'var(--m2m-text-muted)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {savedModel ? savedModel : preset.publicModelCatalog ? 'Public / Local catalog' : 'No model chosen'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Isolated Provider Credentials & Endpoint (keyed by providerId so DOM inputs never carry stale state!) */}
        <div
          key={byok.providerId}
          style={{
            padding: '12px',
            borderRadius: 'var(--m2m-radius-md)',
            background: 'var(--m2m-bg-surface)',
            border: '1px solid var(--m2m-border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <div style={{ fontSize: '13px', fontWeight: 700 }}>
              2. {activePreset.name} Credentials
            </div>
            <span
              className="m2m-mono"
              style={{
                fontSize: '11px',
                color: activeHasKey ? 'var(--m2m-ok)' : 'var(--m2m-text-muted)',
              }}
            >
              {activeHasKey ? 'API Key Configured for this provider' : 'No API key configured for this provider'}
            </span>
          </div>

          <div>
            <label className="m2m-label" htmlFor="byok-key-input">
              {activePreset.name.toUpperCase()} API KEY ({activePreset.keyHint})
            </label>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                id="byok-key-input"
                type={showKey ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                className="m2m-input m2m-mono"
                value={byok.apiKey}
                placeholder={`Paste ${activePreset.name} key (${activePreset.keyHint})`}
                onChange={(e) => updateByok({ apiKey: e.target.value })}
              />
              <button
                type="button"
                className="m2m-btn"
                onClick={() => setShowKey((v) => !v)}
                title={showKey ? 'Hide API Key' : 'Reveal API Key'}
                aria-label={showKey ? 'Hide API Key' : 'Reveal API Key'}
              >
                {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
              {activeHasKey && (
                <button
                  type="button"
                  className="m2m-btn"
                  style={{ color: 'var(--m2m-danger)' }}
                  onClick={() => clearByokKey(byok.providerId)}
                  title={`Clear ${activePreset.name} API key only`}
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '8px', alignItems: 'end' }}>
            <div>
              <label className="m2m-label" htmlFor="byok-base-url">
                BASE ENDPOINT URL
              </label>
              <input
                id="byok-base-url"
                className="m2m-input m2m-mono"
                value={byok.baseUrl}
                onChange={(e) => updateByok({ baseUrl: e.target.value })}
              />
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '7px',
                fontSize: 'var(--m2m-font-md)',
                height: '34px',
                padding: '0 8px',
                color: 'var(--m2m-text-secondary)',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
              title="When unchecked, this provider's key lives in sessionStorage and clears when you close the browser tab"
            >
              <input
                type="checkbox"
                checked={byok.rememberKeyLocally}
                onChange={(e) => updateByok({ rememberKeyLocally: e.target.checked })}
              />
              <span>Remember on device</span>
            </label>
          </div>

          <label className="m2m-label" htmlFor="byok-vision">VISUAL INPUT CAPABILITY</label>
          <select id="byok-vision" className="m2m-select" value={byok.visionPreference === 'disabled' ? 'disabled' : 'auto'} onChange={(e) => updateByok({ visionPreference: e.target.value as 'auto' | 'disabled' })}>
            <option value="auto">Auto: provider metadata or verified M2M model support</option>
            <option value="disabled">Text only: disable images for this provider</option>
          </select>
          <p className="m2m-vector-hint">Vision is checked per model. An eye means image input is supported; no eye means text-only or unverified. A manual setting cannot enable an unknown or text-only model.</p>
          {/* Proposal 3.1: Role-Based Multi-Model Routing — optional, zero-friction when unset. */}
          <div style={{ paddingTop: '8px', borderTop: '1px solid var(--m2m-border-subtle)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <span className="m2m-label">MODEL ROLES (OPTIONAL — ROLE-BASED ROUTING)</span>
            <p className="m2m-vector-hint">Leave every role on <strong>Primary model</strong> for zero routing. Roles resolve within this provider only — no silent cross-provider switching.</p>
            {([['planner', 'Planner / Storyboard role'], ['builder', 'Builder / Repair role'], ['visionCritic', 'Vision Critic role']] as const).map(([role, label]) => {
              const value = modelRoles[role] ?? '';
              const roleModel = discoveredModels.find((model) => model.id === value);
              const roleVision = roleModel ? resolveModelVision(byok.providerId, roleModel.id, byok.visionPreference, roleModel, byok.baseUrl) : null;
              return (
                <React.Fragment key={role}>
                  <label className="m2m-label" htmlFor={`byok-role-${role}`}>{label.toUpperCase()}</label>
                  <select
                    id={`byok-role-${role}`}
                    className="m2m-select"
                    value={value}
                    onChange={(e) => setModelRoles({ ...modelRoles, [role]: e.target.value || undefined })}
                  >
                    <option value="">Primary model (default — no routing)</option>
                    {discoveredModels.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.label || model.id}{role === 'visionCritic' ? (roleVision?.allowed ? ' — vision ✓' : ' — no vision (critic will skip)') : ''}
                      </option>
                    ))}
                  </select>
                </React.Fragment>
              );
            })}
            <span className="m2m-label" style={{ marginTop: '6px' }}>QUOTA-RESUME PROVIDER (OPTIONAL — EXPLICIT OPT-IN)</span>
            <select
              id="byok-secondary-provider"
              className="m2m-select"
              value={secondaryProviderId ?? ''}
              onChange={(e) => setSecondaryProviderId(e.target.value || null)}
            >
              <option value="">None — I will switch providers myself</option>
              {AI_PROVIDER_PRESETS.filter((preset) => preset.id !== byok.providerId).map((preset) => (
                <option key={preset.id} value={preset.id}>{preset.name}</option>
              ))}
            </select>
            <p className="m2m-vector-hint">When a daily request cap halts a build, the halt message offers this provider as a one-tap resume target. M2M never switches providers automatically — you stay in control.</p>
          </div>
          {/* 3. Live Model Discovery + Type-to-Search */}
          <div
            style={{
              paddingTop: '8px',
              borderTop: '1px solid var(--m2m-border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <span className="m2m-label" style={{ margin: 0 }}>
                  3. LIVE MODEL DISCOVERY &amp; TYPE-TO-SEARCH
                </span>
                {byok.model ? (
                  <span
                    className="m2m-badge m2m-mono"
                    style={{
                      background: 'var(--m2m-accent-soft)',
                      borderColor: 'var(--m2m-border-accent)',
                      color: 'var(--m2m-text-primary)',
                    }}
                  >
                    <Check size={11} style={{ color: 'var(--m2m-ok)' }} /> {byok.model}
                    {selectedVision.supported && selectedVision.reason !== 'rejected' && <span role="img" aria-label="Vision input supported" title={selectedVisionTitle} style={{ display: 'inline-flex' }}><Eye size={12} aria-hidden="true" style={{ color: selectedVision.reason === 'disabled' ? 'var(--m2m-text-muted)' : 'var(--m2m-ok)' }} /></span>}
                    {selectedContext && <span>{selectedContext}</span>}
                  </span>
                ) : (
                  <span className="m2m-badge" style={{ color: 'var(--m2m-text-muted)' }}>
                    None selected
                  </span>
                )}
              </div>

              <button
                type="button"
                className="m2m-btn"
                style={{ height: '28px', padding: '0 10px', fontSize: 'var(--m2m-font-md)' }}
                onClick={() => void runModelDiscovery()}
                disabled={discoveryState.loading}
                title="Refresh live model capabilities; your API key and selected model are kept"
              >
                <RefreshCw size={12} />
                <span>
                  {discoveryState.loading
                    ? 'Discovering...'
                    : discoveredModels.length > 0
                    ? `Refresh (${discoveredModels.length})`
                    : byok.model ? 'Refresh' : 'Discover Models'}
                </span>
              </button>
            </div>

            {legacyCatalog && (
              <div role="status" style={{ fontSize: 'var(--m2m-font-md)', color: 'var(--m2m-warn)' }}>
                Saved catalog: click Refresh to update vision labels from your provider. Your key and selected model stay unchanged.
              </div>
            )}

            {/* Type-to-Search Input */}
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: '10px',
                  color: 'var(--m2m-text-muted)',
                  pointerEvents: 'none',
                }}
              />
              <input
                id="byok-model-search"
                type="text"
                autoComplete="off"
                spellCheck={false}
                className="m2m-input m2m-mono"
                style={{ paddingLeft: '32px' }}
                value={modelSearch}
                onChange={(e) => setModelSearch(e.target.value)}
                placeholder={
                  discoveredModels.length > 0
                    ? `Type to search ${discoveredModels.length} live ${activePreset.name} models...`
                    : byok.model ? 'Click "Refresh" above or type a model ID to search...' : 'Click "Discover Models" above or type a model ID to search...'
                }
              />
              {modelSearch && (
                <button
                  type="button"
                  className="m2m-icon-btn"
                  style={{ position: 'absolute', right: '6px', width: '24px', height: '24px' }}
                  onClick={() => setModelSearch('')}
                  aria-label="Clear model search"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {discoveryState.message && (
              <div
                style={{
                  fontSize: 'var(--m2m-font-md)',
                  color: discoveryState.loading
                    ? 'var(--m2m-text-secondary)'
                    : discoveryState.ok
                    ? 'var(--m2m-ok)'
                    : 'var(--m2m-warn)',
                }}
              >
                {discoveryState.message}
              </div>
            )}

            {/* Live Searchable Model Results Box */}
            <div
              className="m2m-scroll"
              role="listbox"
              aria-label="Discovered Provider Models"
              style={{
                maxHeight: '192px',
                overflowY: 'auto',
                borderRadius: 'var(--m2m-radius-sm)',
                border: '1px solid var(--m2m-border-subtle)',
                background: 'var(--m2m-bg-inset)',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              {discoveredModels.length === 0 ? (
                <div
                  style={{
                    padding: '14px 12px',
                    fontSize: '12px',
                    color: 'var(--m2m-text-muted)',
                    textAlign: 'center',
                    lineHeight: 1.45,
                  }}
                >
                  {activeHasKey || activePreset.publicModelCatalog
                    ? `Click "${byok.model ? 'Refresh' : 'Discover Models'}" to load the live model catalog directly from this provider.`
                    : `Paste your ${activePreset.name} API key above, then click "${byok.model ? 'Refresh' : 'Discover Models'}" so you can search & pick exact live models without typos.`}
                </div>
              ) : filteredModels.length === 0 ? (
                <div
                  style={{
                    padding: '12px',
                    fontSize: '12px',
                    color: 'var(--m2m-text-muted)',
                    textAlign: 'center',
                  }}
                >
                  No discovered models match &ldquo;{modelSearch}&rdquo;.
                </div>
              ) : (
                filteredModels.slice(0, 100).map((m) => {
                  const isChosen = byok.model === m.id;
                  const ctxBadge = formatContextBadge(m.contextLength);
                  const vision = resolveModelVision(byok.providerId, m.id, byok.visionPreference, m, byok.baseUrl);
                  const visionTitle = vision.reason === 'rejected' ? 'Provider rejected image input; refresh to check again' : vision.reason === 'disabled' ? 'Vision-capable; image input is disabled for this provider' : vision.source === 'provider' ? 'Vision input supported (provider metadata)' : 'Vision input supported (verified M2M model)';
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="option"
                      aria-selected={isChosen}
                      onClick={() => updateByok({ model: m.id })}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '7px 10px',
                        border: 'none',
                        borderBottom: '1px solid var(--m2m-border-subtle)',
                        background: isChosen ? 'var(--m2m-accent-soft)' : 'transparent',
                        color: 'var(--m2m-text-primary)',
                        textAlign: 'left',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '1px' }}>
                        <span
                          className="m2m-mono"
                          style={{
                            fontSize: '12px',
                            fontWeight: isChosen ? 700 : 600,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {m.id}
                        </span>
                        {m.label && m.label !== m.id && (
                          <span
                            style={{
                              fontSize: 'var(--m2m-font-sm)',
                              color: 'var(--m2m-text-muted)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {m.label}
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                        {vision.supported && vision.reason !== 'rejected' && (
                          <span data-testid="model-vision-icon" role="img" aria-label="Vision input supported" title={visionTitle} style={{ display: 'inline-flex', color: vision.reason === 'disabled' ? 'var(--m2m-text-muted)' : 'var(--m2m-ok)' }}>
                            <Eye size={13} aria-hidden="true" />
                          </span>
                        )}
                        {ctxBadge && (
                          <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>
                            {ctxBadge}
                          </span>
                        )}
                        {isChosen && <Check size={14} style={{ color: 'var(--m2m-ok)' }} />}
                      </div>
                    </button>
                  );
                })
              )}

              {/* Escape hatch for custom fine-tuned / preview model IDs */}
              {trimmedSearch.length > 0 && !exactMatchExists && (
                <button
                  type="button"
                  onClick={() => {
                    updateByok({ model: trimmedSearch });
                    setModelSearch('');
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 10px',
                    border: 'none',
                    background: 'var(--m2m-bg-surface)',
                    color: 'var(--m2m-text-brand)',
                    fontSize: 'var(--m2m-font-md)',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <Sparkles size={13} />
                  <span>
                    Use custom typed model ID: <strong className="m2m-mono">{trimmedSearch}</strong>
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Connectivity Probe Banner */}
        {probeState.message && (
          <div
            style={{
              padding: '9px 12px',
              borderRadius: 'var(--m2m-radius-sm)',
              background: 'var(--m2m-bg-inset)',
              border: `1px solid ${
                probeState.ok
                  ? 'var(--m2m-ok)'
                  : probeState.loading
                  ? 'var(--m2m-border-strong)'
                  : 'var(--m2m-danger)'
              }`,
              color: probeState.ok
                ? 'var(--m2m-ok)'
                : probeState.loading
                ? 'var(--m2m-text-secondary)'
                : 'var(--m2m-danger)',
              fontSize: '12px',
              fontFamily: 'var(--m2m-font-mono)',
            }}
          >
            {probeState.message}
          </div>
        )}

        {/* Footer Actions */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            className="m2m-btn"
            onClick={() => void handleTestKey()}
            disabled={probeState.loading}
          >
            <Activity size={14} />
            <span>{probeState.loading ? 'Testing...' : `Verify ${activePreset.name} Key`}</span>
          </button>

          {!embedded && (
            <button type="button" className="m2m-btn m2m-btn-primary" onClick={closeHandler}>
              <Check size={14} />
              <span>Done</span>
            </button>
          )}
        </div>
    </div>
  );

  if (embedded) {
    return panelBody;
  }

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
      onClick={closeHandler}
    >
      {panelBody}
    </div>
  );
};

export const ProviderSettingsModal: React.FC = () => <ByokSettingsPanel />;
