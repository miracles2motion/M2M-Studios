import React, { useEffect, useMemo, useState } from 'react';
import { Activity, ChevronLeft, ChevronRight, Pause, Play, RotateCcw, Square } from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import { cloneReceiptForBeat, resolveBuildRetryTarget } from '../ai/implementationPlan';
import { isProviderRecoveryReason } from '../ai/providerRecovery';

const BEAT_STATUS_ICON: Record<string, string> = {
  pending: '○',
  building: '▶',
  'awaiting-owner': '⏸',
  'awaiting-handover': '⏸',
  done: '✓',
  'needs-change': '⚠',
};

/**
 * Build footer: watch-only navigation + build-loop requests.
 * Prev / "Beat X of Y" / Next move the doc-beat view (selectedBeatId);
 * chips jump, show the plan beat status, and — for clone beats — a compact
 * receipt (ref vs built duration, Δ, contract warning in the tooltip).
 * Pause/Play/Retry/Stop only set transient store flags: the headless driver
 * consumes requests while Build stays mounted. No callback
 * registry — flags cannot go stale. Nothing here edits the film.
 */
export const BuildBottomBar: React.FC = () => {
  const beats = useStudioStore((s) => s.activeProject?.doc.beats ?? []);
  const plan = useStudioStore((s) => s.activeProject?.implementationPlan);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const selectBeat = useStudioStore((s) => s.selectBeat);
  const agentActivity = useStudioStore((s) => s.agentActivity);
  const buildPauseRequested = useStudioStore((s) => s.buildPauseRequested);
  const setBuildPauseRequested = useStudioStore((s) => s.setBuildPauseRequested);
  const buildRetryRequestedBeatN = useStudioStore((s) => s.buildRetryRequestedBeatN);
  const lastStopReason = useStudioStore((s) => s.activeProject?.lastStopReason);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (agentActivity.kind !== 'building' && agentActivity.kind !== 'responding') return; const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, [agentActivity.kind]);

  const resumeVia = (retryN?: number) => {
    const st = useStudioStore.getState();
    if (retryN !== undefined) st.setBuildRetryRequestedBeatN(retryN);
    st.setBuildPauseRequested(false);
    st.setResumeRequestedAt(Date.now());
  };
  const stopVia = () => {
    const st = useStudioStore.getState();
    st.setStopRequestedAt(Date.now());
  };

  const selIdx = Math.max(0, beats.findIndex((b) => b.id === selectedBeatId));
  const total = beats.length;

  const planBeatByDocBeat = useMemo(() => {
    const byId = new Map<string, number>();
    const byN = new Map<number, number>();
    (plan?.beats ?? []).forEach((beat, i) => {
      byN.set(beat.n, i);
      if (beat.beatId) byId.set(beat.beatId, i);
    });
    return { byId, byN };
  }, [plan]);

  const planBeatFor = (docBeatId: string, positionN: number) => {
    const idx = planBeatByDocBeat.byId.get(docBeatId) ?? planBeatByDocBeat.byN.get(positionN);
    return idx !== undefined ? plan?.beats[idx] : undefined;
  };

  const buildingBeatN =
    agentActivity.kind === 'building' && typeof agentActivity.beatN === 'number'
      ? agentActivity.beatN
      : plan?.beats.find((b) => b.status === 'building')?.n;
  const needsChangeN = plan?.beats.find((b) => b.status === 'needs-change')?.n;
  const failedN = resolveBuildRetryTarget(plan, { lastStopReason })?.n;
  const planPaused = plan?.status === 'paused' || buildPauseRequested;
  const retryVisible =
    plan?.status === 'paused' || plan?.status === 'rejected' || needsChangeN !== undefined;
  const firstPendingN = plan?.beats.find((b) => b.status === 'pending')?.n;
  const retryTargetN = failedN ?? needsChangeN ?? firstPendingN;

  let statusLabel: string;
  if (!plan) statusLabel = 'No plan yet — draft one in Plan mode';
  else if (plan.status === 'complete') statusLabel = `Complete — ${plan.beats.length} beats built`;
  else if (needsChangeN !== undefined) statusLabel = `Beat ${needsChangeN} of ${plan.beats.length} needs changes`;
  else if (plan.status === 'paused' && failedN !== undefined) statusLabel = `Beat ${failedN} of ${plan.beats.length} needs retry`;
  else if (buildPauseRequested) statusLabel = 'Pause requested — stopping at beat end';
  else if (planPaused) statusLabel = 'Paused';
  else if (buildingBeatN !== undefined) statusLabel = `Building beat ${buildingBeatN} of ${plan.beats.length}`;
  else statusLabel = 'Ready to build';

  const isWorking = agentActivity.kind === 'building' || agentActivity.kind === 'responding';
  const activeBeat = plan?.beats.find((beat) => beat.n === buildingBeatN);
  const elapsed = isWorking && agentActivity.startedAt ? Math.max(0, Math.floor((now - agentActivity.startedAt) / 1000)) : 0;
  const timeLabel = elapsed >= 60 ? `${Math.floor(elapsed / 60)}m ${elapsed % 60}s` : `${elapsed}s`;
  const detail = agentActivity.detail || (plan?.status === 'complete' ? 'All planned beats are on the canvas. Use the stage controls to preview or open Editor for changes.' : activeBeat?.visualDirection || activeBeat?.idea || (lastStopReason ?? 'The Director will report each real step here.'));
  const canPause = buildingBeatN !== undefined && !buildPauseRequested;
  const canPlay = buildPauseRequested || plan?.status === 'paused' || plan?.status === 'awaiting-handover';
  const showStop = agentActivity.kind === 'building' || (plan?.status === 'building' && buildingBeatN !== undefined);

  return (
    <footer className="m2m-build-bottombar">
      <section className="m2m-build-activity" data-testid="build-activity-card" aria-live="polite" aria-label="Director build activity" data-state={agentActivity.kind}>
        <span className="m2m-build-activity-icon" aria-hidden="true"><Activity size={17} /></span>
        <div className="m2m-build-activity-copy"><strong>{agentActivity.label || (isWorking ? 'Director is working…' : statusLabel)}</strong><span>{detail}</span></div>
        {isWorking && <span className="m2m-build-activity-time m2m-mono">{timeLabel}</span>}
        {isProviderRecoveryReason(lastStopReason) && <button type="button" className="m2m-btn" onClick={() => { const st = useStudioStore.getState(); const project = st.activeProject; if (!project) return; st.setProviderRetryIntent({ projectId: project.id, providerId: st.byok.providerId, model: st.byok.model, ...(buildingBeatN ?? plan?.beats.find((beat) => beat.status === 'pending')?.n ? { beatN: buildingBeatN ?? plan?.beats.find((beat) => beat.status === 'pending')?.n } : {}) , phase: 'build' }); st.setProviderModalOpen(true); }}>Switch provider &amp; retry</button>}
      </section>
      <div className="m2m-build-nav">
        <button type="button" className="m2m-btn" aria-label="Previous beat" disabled={total === 0 || selIdx <= 0}
          onClick={() => { const prev = beats[selIdx - 1]; if (prev) selectBeat(prev.id); }}>
          <ChevronLeft size={14} /> Prev
        </button>
        <span className="m2m-mono m2m-build-counter" aria-live="polite">
          Beat {total === 0 ? 0 : selIdx + 1} of {total}
        </span>
        <button type="button" className="m2m-btn" aria-label="Next beat" disabled={total === 0 || selIdx >= total - 1}
          onClick={() => { const next = beats[selIdx + 1]; if (next) selectBeat(next.id); }}>
          Next <ChevronRight size={14} />
        </button>
      </div>
      <div className="m2m-build-chips" role="group" aria-label="Beat status">
        {(plan?.beats.length ? plan.beats.map((item) => ({ beat: beats.find((b) => b.id === item.beatId) ?? beats[item.n - 1], item, i: item.n - 1 })) : beats.map((beat, i) => ({ beat, item: undefined, i }))).map(({ beat, item, i }) => {
          if (!beat) return <button key={`missing-${i}`} type="button" className="m2m-btn m2m-build-chip" title={`Beat ${i + 1}: ${item?.status ?? 'pending'}`} disabled><span aria-hidden="true">{BEAT_STATUS_ICON[item?.status ?? 'pending']}</span> {i + 1}</button>;
          const planBeat = planBeatFor(beat.id, i + 1);
          const status = planBeat?.status;
          const receipt = planBeat ? cloneReceiptForBeat(planBeat, beat) : null;
          const icon = status ? (BEAT_STATUS_ICON[status] ?? '○') : '○';
          const current = beat.id === selectedBeatId;
          const title = receipt
            ? `${receipt.label}${receipt.warning ? ` — ${receipt.warning}` : ''}${planBeat?.referenceShots?.[0] ? ` — ${planBeat.referenceShots[0].content}` : ''}`
            : `Beat ${i + 1}`;
          return (
            <button key={beat.id} type="button" className={current ? 'm2m-btn m2m-btn-primary m2m-build-chip' : 'm2m-btn m2m-build-chip'}
              onClick={() => selectBeat(beat.id)}
              title={title}>
              <span aria-hidden="true">{icon}</span> {i + 1}
              {receipt?.hasContract && (
                <span className="m2m-build-chip-receipt">
                  {receipt.builtSec != null && receipt.referenceSec != null
                    ? `${receipt.builtSec}s/${receipt.referenceSec}s${receipt.deltaSec ? ` Δ${receipt.deltaSec > 0 ? '+' : ''}${receipt.deltaSec}` : ''}`
                    : `ref ${receipt.referenceSec}s`}
                  {receipt.warning ? ' ⚠' : ''}
                </span>
              )}
            </button>
          );
        })}
        {plan?.beats.filter((item) => item.status === 'needs-change' || item.n === plan.failedBeatNumber).map((item) => <button key={`retry-${item.n}`} type="button" className="m2m-btn m2m-build-chip" aria-label={`Retry beat ${item.n}`} onClick={() => resumeVia(item.n)}><RotateCcw size={12} /> Retry {item.n}</button>)}
      </div>
      <div className="m2m-mono m2m-build-status" data-testid="build-status-label">
        {statusLabel}{buildRetryRequestedBeatN != null ? ` · Retry queued: beat ${buildRetryRequestedBeatN}` : ''}
      </div>
      <div className="m2m-build-controls">
        <button type="button" className="m2m-btn" disabled={!canPause}
          title={canPause ? 'Pause at the end of the current beat' : 'Pause is available while a beat is building'}
          onClick={() => setBuildPauseRequested(true)}>
          <Pause size={13} /> {buildPauseRequested ? 'Pause at beat end' : 'Pause'}
        </button>
        <button type="button" className="m2m-btn" disabled={!canPlay}
          title={canPlay ? 'Resume the paused build' : 'Play resumes a paused build'}
          onClick={() => { if (canPlay) resumeVia(); }}>
          <Play size={13} /> Play
        </button>
        {retryVisible && (
          <button type="button" className="m2m-btn" disabled={retryTargetN === undefined}
            title={retryTargetN ? `Retry beat ${retryTargetN}, then resume` : 'No failed beat to retry'}
            onClick={() => { if (retryTargetN !== undefined) resumeVia(retryTargetN); }}>
            <RotateCcw size={13} /> Retry{retryTargetN ? ` Beat ${retryTargetN}` : ''}
          </button>
        )}
        {showStop && (
          <button type="button" className="m2m-btn" title="Stop the build now (halts in place)" onClick={stopVia}>
            <Square size={13} /> Stop
          </button>
        )}
      </div>
    </footer>
  );
};
