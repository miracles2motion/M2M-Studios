import React, { useEffect, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import { BUILD_BATCH_SIZE, BUILD_BATCH_SIZE_TURBO } from '../ai/spendEstimate';
import { DEFAULT_M2_BRAND } from '../store/studioStore';
import { beatsNeedingRehandover } from '../ai/implementationPlan';
import { estimateBuildSpend } from '../ai/spendEstimate';
import { getSkillById } from '../marketplace/tasteSkillsRegistry';
import { BrandSetupModal } from '../shell/BrandSetupModal';
import { BrandLogo } from '../shell/LlmGuideModal';
import { normalizeHexInput } from '../shell/HexColorField';
import type { AspectRatio, ImplementationPlanBeat, ThreeDMode } from '../types/motionDoc';

const THREE_D_MODES: Array<{ id: ThreeDMode; label: string; hint: string }> = [
  { id: 'auto', label: 'Auto', hint: 'Subject-led: 3D only when it serves the subject' },
  { id: '2d-only', label: '2D only', hint: 'Pure 2D and 2.5D; no 3D meshes' },
  { id: '3d-featured', label: '3D featured', hint: 'Prefer topic-relevant 3D without inventing props' },
];

const ASPECTS: Array<{ id: AspectRatio; label: string; hint: string }> = [
  { id: '9:16', label: '9:16', hint: 'Vertical Reels' },
  { id: '16:9', label: '16:9', hint: 'Widescreen' },
  { id: '1:1', label: '1:1', hint: 'Square' },
  { id: '4:5', label: '4:5', hint: 'Social Feed' },
  { id: '5:4', label: '5:4', hint: 'Editorial' },
];

const ColourRow: React.FC<{ name: string; value: string; disabled: boolean; onChange: (hex: string) => void }> = ({ name, value, disabled, onChange }) => (
  <div className="m2m-agreements-colour-row">
    <input type="color" className="m2m-agreements-swatch" value={normalizeHexInput(value) ?? DEFAULT_M2_BRAND.accent} disabled={disabled} aria-label={`${name} swatch`} onChange={(e) => onChange(e.target.value.toUpperCase())} />
    <span className="m2m-agreements-colour-name">{name}</span>
    <input className="m2m-input m2m-agreements-hex" defaultValue={value.toUpperCase()} key={value} disabled={disabled} aria-label={`${name} hex`}
      onBlur={(e) => { const parsed = normalizeHexInput(e.target.value); if (parsed && parsed !== value.toUpperCase()) onChange(parsed); else e.target.value = value.toUpperCase(); }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
  </div>
);

function fmt(v: string | number | undefined | null): React.ReactNode {
  const val = v != null && v !== '' ? v : null;
  return val != null ? <span className="m2m-agreements-detail-val">{String(val)}</span> : <span className="m2m-agreements-detail-muted">—</span>;
}

const BeatDetail: React.FC<{ beat: ImplementationPlanBeat }> = ({ beat }) => (
  <div className="m2m-agreements-beat-detail-inner">
    <div className="m2m-agreements-detail-row"><span className="m2m-agreements-detail-label">title</span>{fmt(beat.title)}</div>
    <div className="m2m-agreements-detail-row"><span className="m2m-agreements-detail-label">role</span>{fmt(beat.role)}</div>
    <div className="m2m-agreements-detail-row"><span className="m2m-agreements-detail-label">durationSec</span>{fmt(beat.durationSec)}</div>
    <div className="m2m-agreements-detail-row"><span className="m2m-agreements-detail-label">idea</span>{fmt(beat.idea)}</div>
    <div className="m2m-agreements-detail-row"><span className="m2m-agreements-detail-label">headline</span>{fmt(beat.headline)}</div>
    <div className="m2m-agreements-detail-row"><span className="m2m-agreements-detail-label">narration</span>{fmt(beat.voiceoverLine)}</div>
    <div className="m2m-agreements-detail-row"><span className="m2m-agreements-detail-label">visual direction</span>{fmt(beat.visualDirection)}</div>
    <div className="m2m-agreements-detail-row"><span className="m2m-agreements-detail-label">motion notes</span>{fmt(beat.motionNotes)}</div>
    <div className="m2m-agreements-detail-row"><span className="m2m-agreements-detail-label">status</span>{fmt(beat.status)}</div>
    <div className="m2m-agreements-detail-row"><span className="m2m-agreements-detail-label">doc beatId</span>{fmt(beat.beatId)}</div>
    {beat.referenceShots && beat.referenceShots.length > 0 && (
      <div className="m2m-agreements-detail-row"><span className="m2m-agreements-detail-label">reference shots</span>
        <span className="m2m-agreements-detail-val">{beat.referenceShots.map((s) => `#${s.shotIndex} @${s.referenceTimeSec}s${s.timingWindowSec ? ` ±${s.timingWindowSec}s` : ''}: ${s.content}`).join('; ')}</span>
      </div>
    )}
  </div>
);

/**
 * Agreements drawer — the single Plan finalization surface (settings-sheet
 * layout: label/value rows, hairline sections, sticky header + footer).
 * Handover is the footer action and reuses the rail's handover path verbatim.
 */
export const AgreementsDrawer: React.FC<{
  onHandover: () => void;
  onApplyOrientation: (aspect: AspectRatio) => void;
}> = ({ onHandover, onApplyOrientation }) => {
  const open = useStudioStore((s) => s.agreementsOpen);
  const setOpen = useStudioStore((s) => s.setAgreementsOpen);
  const quotaBuildMode = useStudioStore((s) => s.quotaBuildMode);
  const setQuotaBuildMode = useStudioStore((s) => s.setQuotaBuildMode);
  const quotaBatchTurbo = useStudioStore((s) => s.quotaBatchTurbo);
  const setQuotaBatchTurbo = useStudioStore((s) => s.setQuotaBatchTurbo);
  const visionCriticEnabled = useStudioStore((s) => s.visionCriticEnabled);
  const setVisionCriticEnabled = useStudioStore((s) => s.setVisionCriticEnabled);
  const lookDevFirst = useStudioStore((s) => s.lookDevFirst);
  const setLookDevFirst = useStudioStore((s) => s.setLookDevFirst);
  const project = useStudioStore((s) => s.activeProject);
  const globalBrand = useStudioStore((s) => s.globalBrand);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);
const [expandedBeatN, setExpandedBeatN] = useState<number | null>(null);
const toggleBeat = (n: number) => setExpandedBeatN((prev) => (prev === n ? null : n));

  if (!open || !project) return null;
  const st = () => useStudioStore.getState();
  const doc = project.doc;
  const plan = project.implementationPlan;
  const brief = project.creativeBrief;
  const building = plan?.status === 'building';
  const rehandover = plan ? beatsNeedingRehandover(plan) : [];
  const previouslyHandedOver = Boolean(plan?.handoverSnapshot);
  const skill = doc.tasteSkillId ? getSkillById(doc.tasteSkillId) : undefined;
  const threeDMode = plan?.threeDMode ?? doc.threeDMode ?? 'auto';
  const setThreeDMode = (mode: ThreeDMode) => {
    if (plan) st().setImplementationPlan({ ...plan, threeDMode: mode, ...(mode === '2d-only' ? { beats: plan.beats.map((beat) => beat.heroMedium?.startsWith('3d-') ? { ...beat, heroMedium: 'vector-schematic' as const } : beat) } : {}) }, { summary: `3D Mode set to ${mode}.`, source: 'user' });
    else st().mutateDoc('plan_three_d_mode', `3D Mode set to ${mode}`, (d) => ({ ...d, threeDMode: mode }));
  };

  const gates = [
    { label: 'Plan drafted', pass: Boolean(plan && plan.beats.length > 0), hard: true },
    { label: 'Beats titled', pass: Boolean(plan?.beats.length && plan.beats.every((b) => b.title.trim())), hard: true },
    { label: 'Orientation set', pass: Boolean(doc.format.aspectRatio), hard: true },
    { label: 'Title set', pass: !/untitled/i.test(doc.title), hard: false },
    { label: 'Palette set', pass: Boolean(doc.brandKit.accent && doc.brandKit.secondary), hard: true },
  ];
  const hardFailed = gates.filter((g) => g.hard && !g.pass);
  const canHandover = !building && hardFailed.length === 0 && Boolean(plan) && (plan!.status === 'draft' || plan!.status === 'paused' || rehandover.length > 0);
  const brandSource = doc.brandKit.origin === 'template' ? 'Template original' : globalBrand.isConfigured && doc.brandKit.accent === globalBrand.accent && doc.brandKit.secondary === globalBrand.secondary ? `Saved brand (${globalBrand.name})` : doc.brandKit.origin === 'applicationDefault' ? 'Default M2' : 'Custom';

  const row = (label: string, value: React.ReactNode) => (
    <div className="m2m-agreements-row"><span className="m2m-agreements-label">{label}</span><div className="m2m-agreements-value">{value}</div></div>
  );

  return (
    <>
      <div className="m2m-agreements-scrim" onClick={() => setOpen(false)} aria-hidden="true" />
      <aside className="m2m-agreements-drawer" role="dialog" aria-modal="true" aria-label="Agreements">
        <header className="m2m-agreements-head">
          <div className="m2m-agreements-head-main">
            <span className="m2m-agreements-title"><BrandLogo alt="M2" style={{ height: '18px' }} /><strong>Agreements</strong></span>
            <span className="m2m-agreements-sub">Everything finalized before handover</span>
          </div>
          <button type="button" className="m2m-icon-btn m2m-agreements-close" onClick={() => setOpen(false)} aria-label="Close Agreements"><X size={16} /></button>
        </header>
        {building && <div className="m2m-agreements-banner" role="status">Agent building — pause to revise agreements</div>}
        <div className="m2m-agreements-body" aria-disabled={building}>
          <section className="m2m-agreements-section">
            <h3>Project</h3>
            {row('Title', <input key={project.id + doc.title} className="m2m-input" defaultValue={doc.title} disabled={building} aria-label="Project title"
              onBlur={(e) => { const title = e.target.value.trim(); if (title && title !== doc.title) st().mutateDoc('rename_project', `Renamed project to ${title}`, (d) => ({ ...d, title })); }}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />)}
            {row('Subject', brief
              ? <textarea className="m2m-input" rows={2} defaultValue={brief.subject} disabled={building} aria-label="Creative brief subject" key={brief.updatedAt}
                  onBlur={(e) => { const subject = e.target.value.trim(); if (subject !== brief.subject) st().setCreativeBrief({ ...brief, subject }); }} />
              : <span className="m2m-agreements-value-text">No creative brief yet — chat in Plan to draft one.</span>)}
          </section>

          <section className="m2m-agreements-section">
            <h3>Format</h3>
            {row('Format', <div className="m2m-plan-setup-aspects" role="group" aria-label="Canvas orientation">
              {ASPECTS.map((item) => (
                <button key={item.id} type="button" disabled={building} className={doc.format.aspectRatio === item.id ? 'm2m-btn m2m-btn-primary' : 'm2m-btn'} aria-pressed={doc.format.aspectRatio === item.id} title={`${item.label} — ${item.hint}`} onClick={() => onApplyOrientation(item.id)}>{item.label}</button>
              ))}
            </div>)}
            <p className="m2m-agreements-note">Orientation locks at handover; changing it afterwards flags built beats for re-handover.</p>
          </section>

          <section className="m2m-agreements-section">
            <h3>Brand &amp; colours</h3>
            {row('Source', <span className="m2m-agreements-value-strong">{brandSource}</span>)}
            <ColourRow name="Accent" value={doc.brandKit.accent} disabled={building} onChange={(hex) => st().mutateDoc('plan_brand_accent', 'Set brand colour in Agreements', (d) => ({ ...d, brandKit: { ...d.brandKit, accent: hex } }))} />
            <ColourRow name="Secondary" value={doc.brandKit.secondary} disabled={building} onChange={(hex) => st().mutateDoc('plan_brand_secondary', 'Set secondary colour in Agreements', (d) => ({ ...d, brandKit: { ...d.brandKit, secondary: hex } }))} />
            <div className="m2m-agreements-actions">
              {globalBrand.isConfigured && <button type="button" className="m2m-agreements-text-btn" disabled={building} onClick={() => st().mutateDoc('plan_brand_inherit', `Applied saved brand "${globalBrand.name}" in Agreements`, (d) => ({ ...d, brandKit: { ...d.brandKit, name: globalBrand.name, accent: globalBrand.accent, secondary: globalBrand.secondary, customLogoDataUrl: globalBrand.customLogoDataUrl } }))}>Use my saved brand</button>}
              <button type="button" className="m2m-agreements-text-btn" disabled={building} onClick={() => st().setBrandEditorOpen(true)}>Customise colours</button>
            </div>
          </section>

          <section className="m2m-agreements-section">
            <h3>Design &amp; skills</h3>
            {row('Skill', <span className="m2m-agreements-value-inline"><strong>{skill?.name ?? 'None selected'}</strong><button type="button" className="m2m-agreements-text-btn" disabled={building} onClick={() => window.dispatchEvent(new Event('m2m:open-skill-picker'))}>Change</button></span>)}
            {row('Type', <span className="m2m-agreements-value-text">{brief ? `${brief.typePairing.display || '—'} / ${brief.typePairing.body || '—'}` : '—'}</span>)}
            {row('Background', <span className="m2m-agreements-value-text">{brief?.backgroundFamily ?? doc.background.family}</span>)}
            {row('Illustration', <span className="m2m-agreements-value-text">{brief?.illustrationStyle ?? '—'}</span>)}
            {row('3D Mode', <div className="m2m-plan-setup-aspects" role="group" aria-label="3D Mode">
              {THREE_D_MODES.map((item) => <button key={item.id} type="button" disabled={building || item.id === '3d-featured' && (skill?.dimensionProfile === '2d' || doc.dimensionProfile === '2d')} className={threeDMode === item.id ? 'm2m-btn m2m-btn-primary' : 'm2m-btn'} aria-pressed={threeDMode === item.id} title={item.hint} onClick={() => setThreeDMode(item.id)}>{item.label}</button>)}
            </div>)}
            <p className="m2m-agreements-note">Auto is subject-led. 2D Skills always forbid 3D; hybrid Skills can stay fully 2D.</p>
          </section>

          <section className="m2m-agreements-section">
            <h3>Sound</h3>
            {row('Sound', <span className="m2m-agreements-value-text">Music {doc.audio.musicEnabled ? `on · ${doc.audio.musicBed}` : 'off'} · Voice {doc.audio.voiceoverEnabled ? 'on' : 'off'}</span>)}
          </section>

          <section className="m2m-agreements-section">
            <h3>Implementation plan</h3>
            {plan ? <>
              {row('Status', <span className="m2m-agreements-value-strong">{plan.status}</span>)}
              <ul className="m2m-agreements-gates">
                {gates.map((g) => <li key={g.label} className={g.pass ? 'is-pass' : g.hard ? 'is-fail' : 'is-warn'}>{g.pass ? '✓' : g.hard ? '✗' : '⚠'} {g.label}{!g.pass && !g.hard ? ' (warning, not blocking)' : ''}</li>)}
              </ul>
              <div className="m2m-agreements-beats">
                {plan.beats.map((beat, index) => {
                  const n = index + 1;
                  return (
                    <div key={n} className="m2m-agreements-beat">
                      <button type="button" className="m2m-agreements-beat-btn" aria-expanded={expandedBeatN === n} aria-controls={`beat-detail-${n}`} onClick={() => toggleBeat(n)}>
                        <ChevronDown size={12} className={`m2m-agreements-beat-chevron${expandedBeatN === n ? ' is-expanded' : ''}`} />
                        <span className="m2m-mono m2m-agreements-beat-n">{n}</span><span className="m2m-agreements-beat-title">{beat.title || '(untitled)'}</span>
                        <span className="m2m-mono m2m-agreements-beat-dur">{beat.durationSec}s</span><span className={`m2m-agreements-chip is-${beat.status}`}>{beat.status}</span>
                      </button>
                      {expandedBeatN === n && (
                        <div id={`beat-detail-${n}`} className="m2m-agreements-beat-detail">
                          <BeatDetail beat={beat} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {(project.pendingPlanConcerns?.length ?? 0) > 0 && <p className="m2m-agreements-note">{project.pendingPlanConcerns!.length} queued concern(s) will be addressed at beat boundaries.</p>}
            </> : <p className="m2m-agreements-readonly">No plan yet — draft one in Plan chat.</p>}
          </section>
        </div>
        {!building && (
          <footer className="m2m-agreements-footer">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', width: '100%' }}>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                <span className="m2m-label" style={{ fontSize: '11px' }}>Build mode</span>
                <button type="button" className={quotaBuildMode === 'batch' ? 'm2m-btn m2m-btn-primary' : 'm2m-btn'} style={{ fontSize: '11px', padding: '4px 8px' }} aria-pressed={quotaBuildMode === 'batch'} title="Batch / Quota-Saver builds 2–3 SceneTree beats per request (recommended)." onClick={() => setQuotaBuildMode('batch')}>Batch (Quota-Saver)</button>
                <button type="button" className={quotaBuildMode === 'single' ? 'm2m-btn m2m-btn-primary' : 'm2m-btn'} style={{ fontSize: '11px', padding: '4px 8px' }} aria-pressed={quotaBuildMode === 'single'} title="One request per beat — for ultra-dense custom art beats." onClick={() => setQuotaBuildMode('single')}>Single-Beat</button>
                <button type="button" className={quotaBatchTurbo ? 'm2m-btn m2m-btn-primary' : 'm2m-btn'} style={{ fontSize: '11px', padding: '4px 8px' }} aria-pressed={quotaBatchTurbo} disabled={quotaBuildMode !== 'batch'} title="5-beat turbo: pack 5 SceneTree beats into each build request (fewer requests, longer outputs). Off by default — the Quota-Saver batch is 2–3 beats." onClick={() => setQuotaBatchTurbo(!quotaBatchTurbo)}>{quotaBatchTurbo ? 'Turbo: 5 beats/call' : 'Turbo: 5 beats (off)'}</button>
                <button type="button" className={visionCriticEnabled ? 'm2m-btn m2m-btn-primary' : 'm2m-btn'} style={{ fontSize: '11px', padding: '4px 8px' }} aria-pressed={visionCriticEnabled} title="Single-shot vision review of the finished film (+1 request). Fast / Quota-Saver skips it." onClick={() => setVisionCriticEnabled(!visionCriticEnabled)}>{visionCriticEnabled ? 'Vision Critic: On' : 'Vision Critic: Skipped'}</button>
                <button type="button" className={lookDevFirst ? 'm2m-btn m2m-btn-primary' : 'm2m-btn'} style={{ fontSize: '11px', padding: '4px 8px' }} aria-pressed={lookDevFirst} title="Generate 2–3 distinct Beat-1 visual directions in ONE call (+1 request) and pick your favorite before the batch builds." onClick={() => setLookDevFirst(!lookDevFirst)}>{lookDevFirst ? 'Look-Dev Beat 1: On (+1 call)' : 'Look-Dev Beat 1: Off'}</button>
              </div>
              <small className="m2m-agreements-reason" aria-live="polite">{estimateBuildSpend({ beatCount: plan?.beats.length ?? 0, mode: quotaBuildMode, visionCritic: visionCriticEnabled, lookDev: lookDevFirst, batchSize: quotaBatchTurbo ? BUILD_BATCH_SIZE_TURBO : BUILD_BATCH_SIZE }).line}</small>
            </div>
            <button type="button" className="m2m-btn m2m-btn-primary m2m-agreements-handover" disabled={!canHandover} onClick={() => { onHandover(); setOpen(false); }}>
              {rehandover.length > 0 && previouslyHandedOver ? `Re-handover ${rehandover.length} changed beat${rehandover.length === 1 ? '' : 's'}` : 'Handover to Build'}
            </button>
            {!canHandover && <small className="m2m-agreements-reason">{plan ? `Waiting on: ${hardFailed.map((g) => g.label).join(', ') || 'plan state'}.` : 'Draft a plan first.'}</small>}
          </footer>
        )}
      </aside>
      <BrandSetupModal />
    </>
  );
};
