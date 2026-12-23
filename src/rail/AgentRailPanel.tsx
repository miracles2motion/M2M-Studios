import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Eye, ListChecks, Plus, Send, Square } from 'lucide-react';
import { AgreementsDrawer } from './AgreementsDrawer';
import { BrandLogo } from '../shell/LlmGuideModal';
import { createParser, isElementNode } from '@openuidev/lang-core';
import { z } from 'zod/v3';
import { generateStudioBackgroundPlate } from '../ai/bgGenerator';
import { applyClearScreenReset, buildCoDirectorCacheBlocks, buildCoDirectorSystemPrompt, buildConversationalCacheBlocks, buildDurationPacingContract, buildSceneAwarenessSnapshot, conversationalFallbackReply, formatCommittedBeatsSummary, formatRecentRailHistory, isClearScreenCommand, isConversationOnlyPrompt, isTechnicalExplanationRequest, parseCoDirectorStream, parseRequestedBeatCount, parseRequestedFilmDurationSec, runKeylessCoDirectorTurn, visibleConversationReply } from '../ai/coDirectorBrain';
import { buildCacheBlocks, type PromptCacheBlock } from '../ai/cachePolicy';
import { buildBatchUserContext, buildBeatUserContext, buildStaticBuildContext, contextTier } from '../ai/buildContext';
import { compileNativeBeat, compileNativeBeats, extractNativeBeat } from '../ai/nativeBeat';
import { classifyProviderError, computeRetryDelayMs, isDailyQuotaFailure, isVisionInputRejection, isVisionUnavailableReply } from '../ai/providerErrors';
import { addSpend, emptyBuildSpend, estimateBuildSpend, formatLiveSpend, formatSpendSummary, BUILD_BATCH_SIZE, BUILD_BATCH_SIZE_TURBO, type BuildSpendLive } from '../ai/spendEstimate';
import { MODEL3D_SCHEMA_SNIPPET } from '../ai/buildContext';
import { buildCriticSystemPrompt, contactSheetToPngDataUrl, runVisionStoryboardCritic } from '../layout/visionCritic';
import { buildStoryboardContactSheet } from '../layout/contactSheet';
import { losslessSanitizeDoc } from '../layout/sanitizer';
import { auditBeatGeometry } from '../layout/geometryAudit';
import { replaceBeatAtomic } from '../layout/ratchet';
import { isProviderCapacityFailure, isProviderRecoveryReason, PROVIDER_CAPACITY_BACKOFF_MS, providerRecoveryMessage } from '../ai/providerRecovery';
import { applyTasteSkillToDoc, buildSkillPromptPack, enforceSkillRulesOnDoc, getSkillById, resolveNamedSkillRequest } from '../marketplace/tasteSkillsRegistry';
import { autoFixLowContrastText, hydrateDocSkillComponents, pruneDuplicateSkillChrome } from '../ops/hydrateSkillComponents';
import { describeDocChange, isPendingEditConfirmation, plainCommitMessage, scopeDocToBeat, type AgentChangeReceipt } from '../ai/changeReceipt';
import { analyzeReferenceVideoFile, buildReferenceCloneDecompositionPrompt } from '../ai/referenceVideoCloner';
import { streamByokOpenUI, type StreamOpenUIOutcome } from '../ai/streamClient';
import { noteStructuredOutputRejected, structuredOutputRejected } from '../ai/structuredOutput';
import { cloneVisionGateMessage, enrichDiscoveredModel, resolveModelVision, subscribeVisionCapabilities, visionCapabilityRevision } from '../ai/modelCapabilityCatalog';
import { computeMessageBudget, resolveRequestMaxOutputTokens } from '../ai/messageBudget';
import { chatRailLibrary, buildStoryboardSystemPrompt, OpenUIRailCardRenderer } from '../openui/chatRailLibrary';
import { compileOpenUILangToDoc, type OpenUICompileResult } from '../openui/motionStageLibrary';
import { applyStudioEdits } from '../ai/studioEdits';
import { analyzeBeatOverlaps, analyzeDesignRichness, analyzeLayoutOverlaps, guardAgentBeatGeometry, repairLayoutOverlaps } from '../ops/layoutGuard';
import { searchOpenverseCc0Audio, fetchCachedAudioBytes, resolveCuratedCc0MusicLoop } from '../audio/openverseAudioClient';
import { requestAllBeatsTtsVoiceover } from '../audio/liveStudioAudioPlayer';
import { completeRemainingVoiceover, remainingVoiceoverBeatIds } from '../audio/voiceoverState';
import { markEndpointTextOnly } from '../stage/captureStageSnapshot';
import { useStudioStore, type ByokConfig, type LookDevStudy } from '../store/studioStore';
import { buildLookDevUserPrompt, compileLookDevStudy, parseLookDevStudies } from '../ai/lookDev';
import { getSharedTraceClient, rasterFromDataUrl } from '../vector/traceV2/traceClient';
import { parseAssetLibrary, removeAsset, resolveProjectAsset } from '../assets/projectAssetLibrary';
import { AI_PROVIDER_PRESETS, ensureIntentLedger, implementationPlanStatusSchema, isDarkStageMood, type AIFlightEntry, type AspectRatio, type DiscoveredModel, type ImplementationPlan, type ImplementationPlanBeat, type MotionDoc, type ProjectRecord, type RailEntry } from '../types/motionDoc';
import { extractOwnerDecision, guardFinishedBeats, buildHandoverPacket } from '../ai/continuity';
import { planFromStoryboardCode } from '../ai/planParser';
import { advanceAfterHandover, advancePlanAfterCommit, applyRevisionPreservingProgress, awaitingBeat, beatsNeedingRehandover, buildPlanStructureInstruction, flagUnmetCloneContracts, formatPlanChecklist, formatPlanForPrompt, handOverPlan, isBuildRequest, isCompletePlanRequest, markBeatBuilding, markBeatNeedsChange, nextPendingBeat, planBeatReplacementRequested, planSummaryText, preparePlanBeatRetry, reconcilePlanWithDoc, resolveBuildRetryTarget, tickAwaitingBeat, withBeatStatus, withPlanStatus } from '../ai/implementationPlan';
import { applyModelBrief, draftCreativeBrief, enforceBriefTokens } from '../ai/creativeBrief';
import { extractModelBriefStatement } from '../ai/modelBrief';
import { REVIEW_SYSTEM_PROMPT, buildReviewInstruction, reviewVerdict } from '../ai/beatReview';
import { auditBeatQuality, auditDocQuality, formatAuditSummary } from '../ai/qualityLoop';
import { visionCriticTrigger } from '../layout/criticGate';
import { dealMusicBed, ensureSoundPlan } from '../ai/soundPlan';
import { applyMotionFloor } from '../ai/motionFloor';
import { applyLaunchFloor } from '../ai/launchFloor';
import { buildSalvageBatchCode, countCompleteBeatStatements, decideDurationAction, extractCompleteEditStatements, humanizeRejection, rescaleDocToDuration, sanitizeOwnerText } from '../ai/buildSalvage';
import { classifyQueuedMessage, greetingText, hasConversationEntries, isBuildProgressQuestion, isBuildStopWord, shortModelLabel, aspectFromOrientationText, isStandaloneOrientationIntent, isHandoverIntent, isExplicitPlanIntent, isInterrogative, parseScopedBeat } from './planComposer';

/**
 * Resume-from-Build: when the rail unmounts for a mode switch while a driver
 * generation must keep running rail-less (resume consumed in Plan, owner
 * watching in Build), the unmount cleanup must NOT abort it. Scoped to one
 * unmount + project; normal unmounts still abort. There is deliberately no
 * callback registry — Build controls only set transient store flags, and
 * this flag is the single, explicit generation-preservation handoff.
 */
let preserveGenerationOnUnmountForProject: string | null = null;
/**
 * The live generation is shared across rail mounts (module-level, not a
 * per-mount ref): a build started in Plan keeps running rail-less in Build,
 * and when the owner returns to Plan the remounted rail must see — and be
 * able to stop — that same generation. A per-mount ref made the remounted
 * rail blind (stop-words and resume guards silently no-opped).
 */
const sharedGenerationRef: { current: Generation | null } = { current: null };
const sharedBuildBeatRef: { current: number | null } = { current: null };
import { applyBackgroundFloor, scoreDesign } from '../ai/designDealers';
import { ChatMarkdown } from './ChatMarkdown';

export function enforceNonDestructivePatch(candidate: MotionDoc, base: MotionDoc, _prompt: string, confirmed = false): { doc: MotionDoc; rejected: boolean; reason: string } {
  const receipt = describeDocChange(base, candidate);
  return receipt.status === 'pending-confirmation' && !confirmed ? { doc: base, rejected: true, reason: receipt.message } : { doc: candidate, rejected: false, reason: '' };
}

export function verifyAgentGeometryFulfillment(candidate: MotionDoc, base: MotionDoc, prompt: string, targetIds?: string[]): { doc: MotionDoc; rejected: boolean; reason: string } {
  if (!/\b(scale|resize|larger|bigger|smaller|shrink|enlarge)\b/i.test(prompt)) return { doc: candidate, rejected: false, reason: '' };
  const old = base.beats.flatMap((beat) => beat.layers);
  const explicit = targetIds?.length ? targetIds : old.filter((layer) => prompt.includes(layer.id)).map((layer) => layer.id);
  const ordinal = /\bsecond\b/i.test(prompt) ? [old[1]?.id] : /\bfirst\b/i.test(prompt) ? [old[0]?.id] : [];
  const ids = explicit.length ? explicit : ordinal.filter((id): id is string => Boolean(id));
  if (!ids.length) return { doc: candidate, rejected: false, reason: 'No unambiguous resize target was supplied; visual fulfillment was not certified.' };
  const smaller = /\b(smaller|shrink|reduce)\b/i.test(prompt);
  for (const id of ids) {
    const before = old.find((layer) => layer.id === id); const after = candidate.beats.flatMap((beat) => beat.layers).find((layer) => layer.id === id);
    if (!before || !after || (smaller ? after.widthPct * after.scale >= before.widthPct * before.scale : after.widthPct * after.scale <= before.widthPct * before.scale)) return { doc: base, rejected: true, reason: `The requested resize of ${id} was not fulfilled. No change was applied.` };
  }
  return { doc: candidate, rejected: false, reason: '' };
}

export function shouldAutoContinueChunks(input: { chunked: boolean; committed: boolean; chunksUsed: number; beatsNow: number; beatsGrew: boolean; targetBeats: number; durationShort?: boolean; maxChunks?: number }): boolean {
  // F8 (export 9, entry 4): a chunk that patched an existing beat without
  // adding a new one still needs continuation while the film is short of
  // the requested duration — beat growth alone must not gate the loop.
  return input.chunked && input.committed && (input.beatsGrew || input.durationShort === true) && input.chunksUsed < (input.maxChunks ?? 4) && (input.beatsNow < input.targetBeats || input.durationShort === true);
}

/**
 * Planned chunked builds (v0.08.05, owner request): multi-beat films are
 * built ONE beat at a time by default — each beat commits and appears on the
 * canvas before the next is designed. Single-shot batches remain only for
 * small asks; they were the root fragility on weaker providers (16k-token
 * all-or-nothing responses that truncate and die).
 */
/**
 * Export (1) / API flights: a planned beat-by-beat build instructs the model
 * to emit ONLY the first beat, but the compiler was still handed the final
 * beat count — so the correct first chunk was rejected with "Expected 6
 * complete beats; received 1", and the correction round then pushed the
 * model into a fragile all-at-once retry. Chunked turns compile without the
 * final-count gate; the auto-continue loop owns completeness.
 */
export function expectedBeatCountForCompile(input: { chunked: boolean; expected?: number }): number | undefined {
  return input.chunked ? undefined : input.expected;
}

/**
 * Foundation audit §4.3: a "design richness" critique used to buy a full extra
 * provider generation (complete re-emit) on top of compile corrections, even
 * though the deterministic layout repairer runs afterwards anyway. Only
 * measured reading-area overlaps justify spending a model round on refinement,
 * and at most one such round per turn; richness findings stay advisory notes.
 */
export function shouldRefineLayout(input: { overlapCount: number; alreadyRefined: boolean }): boolean {
  return input.overlapCount > 0 && !input.alreadyRefined;
}

export function buildFirstBeatInstruction(original: string, totalBeats?: number, targetSec?: number): string {
  return `Build this film ONE beat at a time. In THIS response emit only: (1) any patchProject setup (format, background, audio) and (2) the FIRST beat, complete — createBeat with a fresh ID (or patchBeat on beat 1) with its full artwork, rig casting, motion and narration only if this film is narrated (for a music-only film leave voiceoverLine empty and voiceover disabled — never write production notes there). Do NOT emit the remaining beats in this response: the app commits this beat, shows it on the canvas, and then asks you for the next beat automatically until the film is complete (${totalBeats ? `about ${totalBeats} beats` : 'the planned beat count'}${targetSec ? `, about ${targetSec} seconds in total` : ''}). Keep each response small and complete. Original request: ${original}`;
}

export function buildTruncationRetryPrompt(original: string): string {
  return `Your previous response was cut off by the provider output limit and nothing was applied. Rebuild in small parts: emit ONLY the first beat (or the first scoped change) for this request now — complete and valid. Do not emit the remaining beats in this response; the build continues automatically from what commits. If a later message reports a validation error, fix exactly that field and re-emit the COMPLETE corrected batch for the original request — never shrink the build into a one-beat patch. Original request: ${original}`;
}

/** Historical API retained for callers; missing scenes are never fabricated. */
export function enforceVectorSequencePostcondition(candidate: MotionDoc, _base: MotionDoc, _prompt: string): MotionDoc { return candidate; }

interface Generation { phase?: 'storyboard' | 'build' | 'judge' | 'patch' | 'conversation'; id: string; project: ProjectRecord; signature: string; controller: AbortController; transactionId: string; replyId: string; attempt: number; committing: boolean; loggedRequests: Set<string>; prompt: string; failoverNote?: string; chunkedRebuild?: boolean; replyText?: string; partialReply?: string; committedAny?: boolean; lastAttempt?: { outcome: StreamOpenUIOutcome; system: string }; /** Live token/request spend for the pre-build HUD + Build Spend Summary (proposal 0.5.4). */ spend?: BuildSpendLive; spendStartedAt?: number; route?: { providerId: string; model: string; role?: 'planner' | 'builder' | 'visionCritic' } }

type RailCardAction = { type: string; params: Record<string, unknown>; humanFriendlyMessage: string };

/**
 * One rail entry, memoized on the entry object: store updates replace only
 * the entry that changed, so a streaming reply never re-renders (or
 * re-parses the markdown of) the whole history — a real phone freeze on
 * long builds (owner report).
 */
const RailEntryView = React.memo(function RailEntryView({
  entry,
  onAction,
  onSendContext,
}: {
  entry: RailEntry;
  onAction: (entryId: string, code: string, event: RailCardAction) => void;
  onSendContext: (payload: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <article className={`m2m-agent-message ${entry.role === 'user' ? 'm2m-agent-user' : entry.role === 'system' ? 'm2m-agent-system' : entry.role === 'card' || entry.cardKind ? 'm2m-agent-card' : 'm2m-agent-plain'}`}>
      {entry.role !== 'user' && (
        <small>
          <BrandLogo alt="M2" style={{ height: '1em', width: 'auto', display: 'inline-block', verticalAlign: '-0.12em' }} />
          {entry.role === 'agent' ? 'Director' : entry.role === 'card' ? 'CONTEXT' : 'SYSTEM'}
        </small>
      )}
      {entry.text && <ChatMarkdown text={entry.text} isUser={entry.role === 'user'} />}
      {entry.cardKind === 'context_packet' && entry.contextPayload && (
        <div
          style={{
            marginTop: '6px',
            padding: '8px',
            borderRadius: 'var(--m2m-radius-sm)',
            border: '1px solid var(--m2m-border-subtle)',
            background: 'var(--m2m-bg-inset)',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <pre
            className="m2m-mono"
            style={{
              margin: 0,
              maxHeight: '130px',
              overflow: 'auto',
              fontSize: '10px',
              lineHeight: 1.4,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              color: 'var(--m2m-text-secondary)',
            }}
          >
            {entry.contextPayload}
          </pre>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="m2m-btn"
              style={{ fontSize: '11px', padding: '4px 9px' }}
              onClick={() => {
                void navigator.clipboard?.writeText(entry.contextPayload!).catch(() => undefined);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1800);
              }}
            >
              {copied ? 'Copied ✓' : 'Copy Context'}
            </button>
            <button
              type="button"
              className="m2m-btn m2m-btn-primary"
              style={{ fontSize: '11px', padding: '4px 9px' }}
              onClick={() => onSendContext(entry.contextPayload!)}
            >
              Send to Chat
            </button>
          </div>
        </div>
      )}
      {entry.openUiCode && entry.cardKind === 'storyboard' ? (
        <span className="m2m-agent-plan-notice">Plan saved — review it in Agreements.</span>
      ) : entry.openUiCode ? (
        <OpenUIRailCardRenderer
          openUiCode={entry.openUiCode}
          isStreaming={false}
          cardState={entry.cardState}
          onAction={(event) => onAction(entry.id, entry.openUiCode!, event)}
        />
      ) : null}
    </article>
  );
});
const inspectSchema = z.object({ beatId: z.string(), frameProgress: z.number().min(0).max(1).default(0.55) }).strict();
const digest = (value: string) => { let hash = 2166136261; for (const character of value) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619); return `fnv1a_${(hash >>> 0).toString(16)}`; };

const referenceGateCode = (choices: Array<{ label: string; action: string }>): string => [
  ...choices.map((choice, index) => `choice${index} = ChoicePill(${JSON.stringify(choice.label)}, ${JSON.stringify(choice.action)})`),
  `root = ClarifyChoice("Reference video options", [${choices.map((_, index) => `choice${index}`).join(', ')}])`,
].join('\n');

export const AgentRailPanel: React.FC<{ planOnly?: boolean; driverOnly?: boolean }> = ({ planOnly = false, driverOnly = false }) => {
  const [prompt, setPrompt] = useState(() => typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('prompt') ?? '');
  const [isStreaming, setIsStreaming] = useState(false);
  const [retryPrompt, setRetryPrompt] = useState('');
  const providerRetryIntent = useStudioStore((s) => s.providerRetryIntent);
  const lastProviderReason = useStudioStore((s) => s.activeProject?.lastStopReason);
  const [urlBarOpen, setUrlBarOpen] = useState(false);
  const [brandUrlDraft, setBrandUrlDraft] = useState('');
  // The plan panel rests MINIMISED so it can never block the chat (owner
  // directive) — with two choreographed exceptions: it auto-EXPANDS when a
  // plan is offered for a decision, and auto-MINIMISES when approved. It
  // also collapses when the owner leaves the Director tab. Manual toggle
  // works at any other time.
  const [planExpanded, setPlanExpanded] = useState(false);
  const generationRef = sharedGenerationRef;
  const buildBeatRef = sharedBuildBeatRef;
  // Phase 2.5: "+" composer menu popover.
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  // Composer auto-grow: 1 row up to 140px, then the textarea scrolls.
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
    el.style.overflowY = el.scrollHeight > 140 ? 'auto' : 'hidden';
  }, [prompt]);
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false); };
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('pointerdown', onPointerDown); document.removeEventListener('keydown', onKeyDown); };
  }, [menuOpen]);
  const videoRef = useRef<HTMLInputElement>(null); const feedRef = useRef<HTMLDivElement>(null);
  const referenceIntentRef = useRef<'visual' | 'pacing'>('visual');
  const referenceModelRef = useRef<{ providerId: string; model: string; baseUrl: string; apiKey: string } | null>(null);
  useSyncExternalStore(subscribeVisionCapabilities, visionCapabilityRevision, visionCapabilityRevision);
  const activeProject = useStudioStore((state) => state.activeProject);
  const selectedBeatId = useStudioStore((state) => state.selectedBeatId);
  const selectedLayerId = useStudioStore((state) => state.selectedLayerId);
  const byok = useStudioStore((state) => state.byok);
  const profiles = useStudioStore((state) => state.byokProfiles);
  const transaction = useStudioStore((state) => state.agentStageTransaction);
  const resumeRequestedAt = useStudioStore((s) => s.resumeRequestedAt);
  const stopRequestedAt = useStudioStore((s) => s.stopRequestedAt);
  const receipt = useStudioStore((state) => state.agentLastReceipt);
  const mobileActiveTab = useStudioStore((state) => state.mobileActiveTab);
  const desktopLeftTab = useStudioStore((state) => state.desktopLeftTab);
  const state = () => useStudioStore.getState();
  const current = (g: Generation, requireBase = true) => generationRef.current?.id === g.id && !g.controller.signal.aborted && state().activeProject?.id === g.project.id && (!requireBase || state().isAgentStageStreamCurrent(g.transactionId));

  const stop = (message = 'Generation cancelled. No partial changes were applied.') => {
    const g = generationRef.current;
    generationRef.current = null;
    if (g) { g.controller.abort(); state().cancelAgentStageStream(g.transactionId); if (state().activeProject?.id === g.project.id) state().updateRailCard(g.replyId, { text: message, openUiCode: '', cardState: 'notes_requested' }); }
    setIsStreaming(false);
    // Phase 2.5: truthful stop bookkeeping — a real stop leaves a reason + needs-decision.
    if (g) {
      const firstLine = message.split('\n')[0].trim().slice(0, 140) || 'Generation stopped.';
      const beat = buildBeatRef.current;
      state().setLastStopReason(beat != null ? `Stopped during beat ${beat} — ${firstLine}` : firstLine);
      state().setAgentActivity({ kind: 'needs-decision' });
      // Phase 3: an agent-initiated stop in Build returns to Plan so the stop
      // card is visible (Build has no rail). Pause never calls stop(), so
      // Pause never switches mode.
      if (state().activeProject?.studioMode === 'build') state().setProjectStudioMode('plan', { requestUi: true });
    }
  };
  useEffect(() => {
    const projectId = activeProject?.id;
    return () => {
      const g = generationRef.current;
      if (!g || g.project.id !== projectId) return;
      // A plan-build generation survives mode switches rail-less: switching
      // to Build (watch) or back to Plan (chat) never stops the agent — only
      // Stop does. The shared ref lets the next mounted rail control it.
      const planBuilding = state().activeProject?.implementationPlan?.status === 'building';
      if (preserveGenerationOnUnmountForProject != null && preserveGenerationOnUnmountForProject === g.project.id) {
        preserveGenerationOnUnmountForProject = null;
        return;
      }
      if (planBuilding) return;
      generationRef.current = null; g.controller.abort(); state().cancelAgentStageStream(g.transactionId);
    };
  }, [activeProject?.id]);
  // Watchdog: cancel the generation if the owner changes the project under
  // it. The doc signature is recomputed ONLY when the doc object is actually
  // replaced (a commit or an edit) — never per store event. During a long
  // stream the store changes on every chunk, and re-serialising a 300-layer
  // document each time froze phone UIs mid-build (owner report).
  useEffect(() => {
    let cachedDoc: unknown = null;
    let cachedSignature = '';
    return useStudioStore.subscribe((next) => {
      const g = generationRef.current;
      if (!g || g.committing) return;
      if (next.activeProject?.id !== g.project.id) { stop('The project changed. Generation was cancelled without overwriting your work.'); return; }
      const doc = next.activeProject?.doc;
      if (doc !== cachedDoc) { cachedDoc = doc; cachedSignature = doc ? JSON.stringify(doc) : ''; }
      if (cachedSignature !== g.signature) stop('The project changed. Generation was cancelled without overwriting your work.');
    });
  }, []);
  useEffect(() => { const el = feedRef.current; if (el) el.scrollTop = el.scrollHeight; }, [activeProject?.rail.length, isStreaming]);
  useEffect(() => { if (mobileActiveTab !== 'director' && desktopLeftTab !== 'director') setPlanExpanded(false); }, [mobileActiveTab, desktopLeftTab]);
  // Offer/approve choreography (owner directive): when a plan is OFFERED
  // (draft awaiting its decision) the panel opens itself, so the beats and
  // the Approve/Reject/Paste actions are right there — a minimised offer
  // just confuses. Approving minimises it back to the one-line bar for the
  // build. A revised draft is a new offer and opens again; the owner's own
  // manual minimise in between is respected.
  const lastPlanOfferRef = useRef<string | null>(null);
  // v0.14.05 (item 4): rejected beats wait HERE with their exact validation
  // error and are retried BEFORE the driver advances to the next batch.
  const scopedRetryRef = useRef<Array<{ n: number; reason: string }>>([]);
  const offeredPlan = activeProject?.implementationPlan;
  useEffect(() => {
    if (!offeredPlan || offeredPlan.status !== 'draft') return;
    const offerKey = `${offeredPlan.id}:${offeredPlan.updatedAt}`;
    if (lastPlanOfferRef.current !== offerKey) { lastPlanOfferRef.current = offerKey; setPlanExpanded(true); }
  }, [offeredPlan]);
  // During a long build, keep the beat currently being built visible inside
  // the plan's own scroll box — with 12+ beats it would otherwise tick past
  // unseen while the owner watches the canvas.
  const planBeatStatuses = offeredPlan?.beats.map((beat) => beat.status).join(',');
  useEffect(() => {
    if (!planExpanded) return;
    document.querySelector('.m2m-agent-plan-beat.is-building, .m2m-agent-plan-beat.is-awaiting-owner')?.scrollIntoView({ block: 'nearest' });
  }, [planExpanded, planBeatStatuses]);
  useEffect(() => { const params = new URLSearchParams(window.location.search); if (params.has('prompt')) { params.delete('prompt'); window.history.replaceState({}, '', `${window.location.pathname}${params.size ? `?${params}` : ''}`); } }, []);

  if (!activeProject) return null;
  const provider = AI_PROVIDER_PRESETS.find((item) => item.id === byok.providerId) ?? AI_PROVIDER_PRESETS[0];
  const switchProvider = () => {
    const st = state(); const project = st.activeProject; if (!project) return;
    st.setProviderRetryIntent({ projectId: project.id, providerId: st.byok.providerId, model: st.byok.model, ...(retryPrompt || sharedGenerationRef.current?.prompt ? { prompt: retryPrompt || sharedGenerationRef.current?.prompt } : {}), ...(sharedBuildBeatRef.current ? { beatN: sharedBuildBeatRef.current } : {}), ...(sharedGenerationRef.current?.phase ? { phase: sharedGenerationRef.current.phase === 'judge' ? 'build' : sharedGenerationRef.current.phase } : {}) });
    st.setProviderModalOpen(true);
  };
  const configuredForStreaming = (config: ByokConfig) => Boolean(config.model.trim() && (config.apiKey.trim() || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/.test(config.baseUrl)));
  const canStream = configuredForStreaming(byok);
  const discovered = profiles[byok.providerId]?.discoveredModels.find((model) => model.id === byok.model);
  const lookDevState = useStudioStore((s) => s.lookDev);
  const visionCapability = (config = state().byok) => resolveModelVision(config.providerId, config.model, config.visionPreference, state().byokProfiles[config.providerId]?.discoveredModels.find((model) => model.id === config.model), config.baseUrl);

  /** Proposal 3.1: optional per-role model override from the BYOK Vault (unset = Primary model, zero-friction). */
  const roleRoute = (role: 'planner' | 'builder' | 'visionCritic'): { byok: ByokConfig; discoveredModel: DiscoveredModel; role: 'planner' | 'builder' | 'visionCritic' } | undefined => {
    const st = state();
    const overrideModel = st.modelRoles?.[role];
    if (!overrideModel || overrideModel === st.byok.model) return undefined;
    const raw = st.byokProfiles[st.byok.providerId]?.discoveredModels.find((model) => model.id === overrideModel);
    return { byok: { ...st.byok, model: overrideModel }, discoveredModel: enrichDiscoveredModel(st.byok.providerId, raw ?? { id: overrideModel, label: overrideModel }), role };
  };
  const vision = () => visionCapability().allowed;
  const selectedVision = visionCapability(byok);

  const begin = (text: string, echo = true): Generation => {
    if (generationRef.current) stop();
    const project = state().activeProject!;
    const transactionId = state().beginAgentStageStream(); if (!transactionId) throw new Error('Open a project first.');
    if (echo) state().appendRailMessage('user', text);
    const ownerDecision = extractOwnerDecision(text); if (ownerDecision) state().recordIntentDecision(ownerDecision);
    const replyId = state().appendRailCard({ text: '' });
    const g: Generation = { id: crypto.randomUUID(), project, signature: JSON.stringify(project.doc), controller: new AbortController(), transactionId, replyId, attempt: 0, committing: false, loggedRequests: new Set(), prompt: text, spend: emptyBuildSpend(), spendStartedAt: Date.now() };
    generationRef.current = g; setIsStreaming(true); setRetryPrompt('');
    // Phase 2.5: conversation/draft turns report "responding" — never clobber an active build.
    if (project.implementationPlan?.status !== 'building') state().setAgentActivity({ kind: 'responding' });
    return g;
  };
  const finish = (g: Generation) => {
    if (generationRef.current?.id !== g.id) return;
    generationRef.current = null; setIsStreaming(false);
    // Phase 2.5: turn end clears to idle/plan-derived state — but never while a
    // plan build is still running (buildOnePlanBeat owns 'building').
    const planNow = state().activeProject?.implementationPlan;
    if (planNow?.status !== 'building') {
      if (g.phase === 'build' && (planNow?.status === 'complete' || planNow?.status === 'paused')) state().cancelAgentStageStream(g.transactionId);
      if (planNow?.status === 'paused' && state().agentActivity.kind === 'needs-decision') return;
      state().setAgentActivity(
        planNow?.status === 'complete' ? { kind: 'complete' }
        : planNow?.status === 'paused' ? { kind: 'paused' }
        : { kind: 'idle' }
      );
    }
    // Live-follow wrap-up (v0.08.05): after a working turn, return the canvas
    // to the first beat so the owner watches the film from the top.
    if (g.committedAny) { const project = state().activeProject; if (project?.id === g.project.id && project.doc.beats[0]) state().selectBeat(project.doc.beats[0].id); }
  };
  const fail = (g: Generation, message: string, originalPrompt = '', opts?: { buildBeatN?: number }) => {
    state().cancelAgentStageStream(g.transactionId);
    // Chat hygiene (v0.08.02): the owner never sees raw errors or JSON — the
    // full detail stays in the flight log; the card gets plain language.
    // Final guarantee (owner directive): if any brace/bracket payload
    // survives sanitising, the owner gets a plain sentence, never the JSON.
    const preserve = isTechnicalExplanationRequest(originalPrompt || g.prompt);
    const cleaned = sanitizeOwnerText(message, preserve);
    let safeMessage = !preserve && /[{[]/.test(cleaned)
      ? 'Something went wrong with that request. Try again, or ask for a smaller change.'
      : cleaned;
    if (g.partialReply && !safeMessage.includes(g.partialReply)) safeMessage = `${g.partialReply}\n\n${safeMessage}`;
    if (g.committedAny) {
      const savedBeats = state().activeProject?.doc.beats.length ?? g.project.doc.beats.length;
      safeMessage = `Saved ${savedBeats} beat(s) so far before the provider stopped (${safeMessage}). Press Play in Build (or Resume in the plan panel) to finish the remaining beats without losing your work.`;
    }
    if (state().activeProject?.id === g.project.id) state().updateRailCard(g.replyId, { text: safeMessage, openUiCode: '', cardState: 'notes_requested' });
    if (originalPrompt && generationRef.current?.id === g.id) setRetryPrompt(originalPrompt);
    // Phase 2.5: build-related failures leave a reason + needs-decision (consumed by the status card).
    if (opts?.buildBeatN != null && state().activeProject?.id === g.project.id) {
      const livePlan = state().activeProject?.implementationPlan;
      if (livePlan) state().setImplementationPlan({ ...livePlan, failedBeatNumber: opts.buildBeatN }, { summary: `Beat ${opts.buildBeatN} failed; retry is scoped to this beat.` });
      state().setLastStopReason(`Beat ${opts.buildBeatN}: ${message.split('\n')[0].trim().slice(0, 120)}`);
      state().setAgentActivity({ kind: 'needs-decision' });
    }
    // Phase 3 auto-switch: a build-turn failure in Build returns to Plan so
    // the fail card is visible (Build has no rail). Draft-plan fails are
    // Plan-only by construction and never switch; salvage-success paths never
    // call fail(). Never switches on a user Pause (pause never calls fail).
    if ((opts?.buildBeatN != null || g.chunkedRebuild === true) && state().activeProject?.studioMode === 'build' && !isProviderRecoveryReason(message)) {
      state().setProjectStudioMode('plan', { requestUi: true });
    }
  };
  const log = (g: Generation, outcome: StreamOpenUIOutcome, system: string, phase: AIFlightEntry['phase'], execution: NonNullable<AIFlightEntry['execution']>, compiled?: OpenUICompileResult, snapshot?: AIFlightEntry['snapshot'], retried = false, diagnostics?: Pick<AIFlightEntry, 'judgeRawText' | 'judgeOutcome' | 'judgeScore' | 'effectiveConfig'>) => {
    if (g.loggedRequests.has(outcome.requestId)) return;
    g.loggedRequests.add(outcome.requestId);
    if (g.lastAttempt?.outcome.requestId === outcome.requestId) system = g.lastAttempt.system;
    const index = g.attempt++;
    // Record the provider ACTUALLY used: after a failover the store's byok has
    // switched, while this turn's closures still hold the original (F12).
    const liveByok = state().byok;
    state().recordAIFlight({ turnId: `${g.id}-${index}`, generationId: g.id, requestId: outcome.requestId, attemptIndex: index, at: Date.now(), phase, role: g.route?.role, provider: g.route?.providerId ?? liveByok.providerId, model: g.route?.model ?? liveByok.model, httpStatus: outcome.httpStatus, finishReason: outcome.finishReason, inputChars: system.length, snapshot,
      timing: { ttftMs: outcome.ttftMs, totalMs: outcome.totalMs, streamChunks: outcome.streamChunks, aborted: outcome.aborted }, usage: { promptTokens: outcome.promptTokens, completionTokens: outcome.completionTokens, cachedTokens: outcome.cachedPromptTokens, reasoningCharsStripped: outcome.reasoningCharsStripped },
      promptDigest: { systemPromptHash: digest(system), aspectRatio: g.project.doc.format.aspectRatio, renderMode: g.project.doc.renderMode, beatCount: g.project.doc.beats.length, lockedPaths: Object.keys(g.project.doc.locks).filter((key) => g.project.doc.locks[key]) }, rawModelOutput: outcome.rawText,
      requestedMaxOutputTokens: outcome.requestedMaxOutputTokens, reasoningEffort: outcome.reasoningEffort, userPromptChars: outcome.userPromptChars, transport: outcome.transport, proxyDebug: outcome.proxyDebug,
      openUiParse: { validStatements: compiled?.telemetry.validStatements ?? 0, recoveredStatements: compiled?.telemetry.recoveredStatements ?? 0, syntaxWarnings: compiled?.telemetry.syntaxWarnings ?? [], unknownComponents: compiled?.telemetry.unknownComponents ?? [] },
      linterReactions: { autoHealed: compiled?.telemetry.autoHealed ?? [], rejectedOps: compiled?.telemetry.rejectedOps ?? [], autoRetryTriggered: retried }, error: outcome.error, execution, ...diagnostics }, g.project.id);
  };
  const request = async (g: Generation, system: string, text: string, imageDataUrl?: string, creative = false, override?: { byok: ByokConfig; discoveredModel?: DiscoveredModel; role?: 'planner' | 'builder' | 'visionCritic' }, cacheBlocks?: PromptCacheBlock[], temperatureOverride?: number) => {
    const activeByok = override?.byok ?? byok;
    const rawDiscovered = override ? override.discoveredModel : state().byokProfiles[activeByok.providerId]?.discoveredModels.find((model) => model.id === activeByok.model) ?? discovered;
    const activeDiscovered = enrichDiscoveredModel(activeByok.providerId, rawDiscovered ?? { id: activeByok.model, label: activeByok.model });
    // Role-Based Multi-Model Routing (3.1): record the resolved route so the
    // flight log shows which role/provider/model served each call.
    const routeRole = override?.role ?? (g.phase === 'storyboard' ? 'planner' : g.phase === 'build' || g.phase === 'patch' ? 'builder' : undefined);
    g.route = { providerId: activeByok.providerId, model: activeDiscovered.id, ...(routeRole ? { role: routeRole } : {}) };
    const budget = computeMessageBudget({ systemChars: system.length, userChars: text.length, contextLength: activeDiscovered.contextLength, modelMaxOutputTokens: activeDiscovered.maxOutputTokens });
    const resolvedCacheBlocks: PromptCacheBlock[] = cacheBlocks && cacheBlocks.length > 0
      ? cacheBlocks
      : (() => {
          const skillMarker = '\n\n## ACTIVE TASTE SKILL LOCK:';
          const skillIdx = system.indexOf(skillMarker);
          if (skillIdx >= 0) {
            const afterSkill = system.indexOf('\n\n', skillIdx + skillMarker.length);
            const engineDsl = system.slice(0, skillIdx);
            const tasteSkill = afterSkill >= 0 ? system.slice(skillIdx + 2, afterSkill) : system.slice(skillIdx + 2);
            const turnDelta = afterSkill >= 0 ? system.slice(afterSkill + 2) : '';
            return buildCacheBlocks({ engineDsl, tasteSkill, turnDelta });
          }
          return buildCacheBlocks({ engineDsl: system });
        })();
    // Streamed UI updates are throttled to a calm cadence: unthrottled, every
    // chunk re-parsed the whole accumulated reply and re-rendered the whole
    // rail, saturating the main thread on long builds (owner report:
    // "clicking won't work until I allow it to cool"). 150ms still reads as
    // live typing; commits/receipts land through apply() as before.
    let lastUiPushMs = 0;
    let firstOutput = false;
    let lastActivityMs = 0;
    const reportProvider = (label: string, phase: 'provider' | 'writing' | 'judging', detail?: string) => {
      if (g.phase === 'storyboard') { state().setAgentActivity({ kind: 'responding', label, detail, phase }); return; }
      if (g.phase !== 'build' && g.phase !== 'judge') return;
      const n = buildBeatRef.current; const plan = state().activeProject?.implementationPlan;
      if (n && plan) state().setAgentActivity({ kind: 'building', beatN: n, beatM: plan.beats.length, label, detail, phase: g.phase === 'judge' ? 'judging' : phase });
    };
    reportProvider(g.phase === 'judge' ? 'Checking this beat with the Judge…' : g.phase === 'storyboard' ? 'Drafting the implementation plan…' : 'Connecting to the provider…', 'provider', g.phase === 'build' ? 'Only the current beat is being sent; earlier beats stay untouched.' : undefined);
    const uiPushDue = () => { const now = Date.now(); if (now - lastUiPushMs < 150) return false; lastUiPushMs = now; return true; };
    // Instrumentation-only census (logging-only): the requested max tokens below
    // is recorded on the outcome; null means the field is omitted on the wire.
    const isAnthropicDialect = activeByok.providerId === 'anthropic' || activeByok.baseUrl.includes('api.anthropic.com');
    const nativeJson = (g.phase === 'build' || g.phase === 'judge') && activeDiscovered.supportsStructuredOutput === true && !structuredOutputRejected(activeByok.providerId, `${activeByok.model}:native-json`);
    const requestedMaxOutputTokens = resolveRequestMaxOutputTokens(budget, isAnthropicDialect);
    let outcome: StreamOpenUIOutcome = budget.exceeded ? { ok: false, httpStatus: null, rawText: '', ttftMs: null, totalMs: 0, streamChunks: 0, aborted: false, completed: false, requestId: crypto.randomUUID(), reasoningCharsStripped: 0, error: { code: 'context_budget_exceeded', message: 'This project context exceeds the selected model budget. Inspect a smaller scope or select a larger-context model; no context was silently discarded.' } } : await streamByokOpenUI({ byok: activeByok, system, userPrompt: text, imageDataUrl, visionCapability: rawDiscovered, supportsReasoning: activeDiscovered.supportsReasoning, cacheBlocks: resolvedCacheBlocks, reasoningEffort: activeByok.reasoningEffort ?? 'medium', temperature: temperatureOverride ?? (g.phase === 'storyboard' ? 0.65 : g.phase === 'build' ? 0.25 : g.phase === 'judge' ? 0.1 : creative ? 0.7 : 0.35), maxOutputTokens: requestedMaxOutputTokens, signal: g.controller.signal, ...(nativeJson ? { jsonMode: true } : {}),
    onProgress: (_ms) => { /* dot loading only — no waiting-for-provider text */ },
    onReasoning: (_chars) => { if (current(g) && uiPushDue()) { /* no-op: status label removed */ } },
    onText: (text) => { if (!current(g)) return; if (g.phase === 'build' && (!firstOutput || Date.now() - lastActivityMs > 2500)) { firstOutput = true; lastActivityMs = Date.now(); if (text.trim()) reportProvider('Writing artwork and narration…', 'writing', 'Receiving the beat from the provider; nothing is applied until it validates.'); } if (!uiPushDue()) return; const preserve = isTechnicalExplanationRequest(g.prompt) && isConversationOnlyPrompt(g.prompt); const visible = visibleConversationReply(text, preserve);
      // Preserve the model's markdown prose as it writes; only fall back to a
      // neutral line before any prose exists (v0.08.02).
      state().updateRailCard(g.replyId, { text: visible.trim() ? sanitizeOwnerText(visible, preserve) : 'Preparing a proposal. No changes have been applied yet.' }); },
    });
    if (nativeJson && !outcome.ok && outcome.httpStatus && [400, 404, 415, 422].includes(outcome.httpStatus)) {
      noteStructuredOutputRejected(activeByok.providerId, `${activeByok.model}:native-json`);
      const fallback = await streamByokOpenUI({ byok: activeByok, system, userPrompt: text, imageDataUrl, visionCapability: rawDiscovered, supportsReasoning: activeDiscovered.supportsReasoning, cacheBlocks: resolvedCacheBlocks, reasoningEffort: activeByok.reasoningEffort ?? 'medium', temperature: temperatureOverride ?? (g.phase === 'judge' ? 0.1 : 0.25), maxOutputTokens: requestedMaxOutputTokens, signal: g.controller.signal });
      if (fallback.requestId) { Object.assign(outcome, fallback, { structuredMode: 'prompted-fallback' }); }
    }
    outcome.requestedMaxOutputTokens = requestedMaxOutputTokens;
    outcome.reasoningEffort = activeByok.reasoningEffort ?? 'medium';
    outcome.userPromptChars = text.length;
    outcome.transport = /localhost|127\.0\.0\.1/.test(activeByok.baseUrl) ? 'local-direct' : 'proxy';
    g.lastAttempt = { outcome, system };
    // Honest per-call spend telemetry (proposal 0.5.4): every upstream call
    // folds its EXACT usage (incl. provider-reported cached prompt tokens)
    // into the live HUD counters — no copy-pasted rows, no hidden calls.
    g.spend = addSpend(g.spend ?? emptyBuildSpend(), {
      promptTokens: outcome.promptTokens,
      completionTokens: outcome.completionTokens,
      cachedTokens: outcome.cachedPromptTokens,
    });
    if (isProviderCapacityFailure(outcome) && !outcome.aborted && current(g, false)) {
      state().setLastStopReason(providerRecoveryMessage(g.phase === 'build' ? buildBeatRef.current ?? undefined : undefined));
    } else if (outcome.ok && isProviderRecoveryReason(state().activeProject?.lastStopReason)) state().clearLastStopReason();
    if (outcome.ok) g.partialReply = undefined;
    if (!outcome.ok && !outcome.aborted && outcome.rawText) {
      const preserve = isTechnicalExplanationRequest(g.prompt) && isConversationOnlyPrompt(g.prompt);
      const visible = sanitizeOwnerText(visibleConversationReply(outcome.rawText, preserve), preserve).trim();
      if (visible.length >= 20 && (!g.partialReply || visible.length >= g.partialReply.length)) g.partialReply = visible;
    }
    return outcome;
  };


  // No-switch law (owner directive 2026-12-02): the app NEVER changes the
  // owner's provider or model on its own — no automatic failover, no silent
  // persistence of a switched provider. A failed turn stops, says so in plain
  // language, and the owner chooses: Retry (same model), open provider
  // settings, or cancel. `request` is therefore the only provider entry point.

  const resolveAudio = async (g: Generation, candidate: MotionDoc): Promise<{ doc: MotionDoc; note: string }> => {
    let doc = candidate; let note = '';
    const query = candidate.audio.musicSearchQuery.trim();
    const previous = g.project.doc.audio;
    const retainMusicSource = () => ({ ...doc, audio: { ...doc.audio, musicBed: previous.musicBed, musicSearchQuery: previous.musicSearchQuery, openverseMusicUrl: previous.openverseMusicUrl, openverseMusicTitle: previous.openverseMusicTitle, customMusicName: previous.customMusicName, customMusicDataUrl: previous.customMusicDataUrl, customMusicPeaks: previous.customMusicPeaks, usageHistory: previous.usageHistory, selectionSource: previous.selectionSource } });
    if (query && query !== previous.musicSearchQuery) {
      const hits = await searchOpenverseCc0Audio({ category: 'loops', query, pageSize: 12 }).catch(() => []);
      if (!current(g)) throw new Error('Cancelled while resolving audio.');
      const used = new Set((previous.usageHistory ?? []).map((item) => item.url).filter(Boolean));
      if (previous.openverseMusicUrl) used.add(previous.openverseMusicUrl);
      const previousPreset = resolveCuratedCc0MusicLoop(previous.musicBed);
      if (previousPreset) used.add(previousPreset.url);
      const hit = hits.find((item) => item.audioUrl && !used.has(item.audioUrl));
      if (!hit) { doc = retainMusicSource(); note = 'No new licensed track was available; the existing music source was preserved. Other requested mix/voice changes remain intact.'; }
      else {
        const bytes = await fetchCachedAudioBytes(hit.audioUrl);
        if (!bytes) { doc = retainMusicSource(); note = 'The selected track could not be downloaded; the existing music source was preserved.'; }
        else { doc = { ...doc, audio: { ...doc.audio, openverseMusicUrl: hit.audioUrl, openverseMusicTitle: `${hit.title} - ${hit.creator}`, usageHistory: [...(previous.usageHistory ?? []), ...(previousPreset ? [{ url: previousPreset.url, preset: previous.musicBed, rejected: false }] : []), { url: hit.audioUrl, rejected: false }].slice(-80), selectionSource: 'agent' } }; note = `Loaded CC0 track "${hit.title}".`; }
      }
    } else if (candidate.audio.musicBed !== previous.musicBed) doc = { ...doc, audio: { ...doc.audio, selectionSource: 'agent', usageHistory: [...(previous.usageHistory ?? []), { preset: candidate.audio.musicBed, rejected: false }].slice(-80) } };
    const sfxQuery = candidate.audio.sfxSearchQuery.trim();
    if (sfxQuery && sfxQuery !== previous.sfxSearchQuery) {
      const hits = await searchOpenverseCc0Audio({ category: 'whoosh', query: sfxQuery, pageSize: 8 }).catch(() => []);
      if (!current(g)) throw new Error('Cancelled while resolving sound effects.');
      const hit = hits.find((item) => item.audioUrl !== previous.customTransitionSfxUrl);
      if (hit && await fetchCachedAudioBytes(hit.audioUrl)) { doc = { ...doc, audio: { ...doc.audio, customTransitionSfxUrl: hit.audioUrl, customTransitionSfxTitle: hit.title } }; note += ` Loaded CC0 sound effect "${hit.title}".`; }
      else note += ' No new sound effect was loaded.';
    }
    return { doc, note };
  };

  /**
   * Keep the Implementation Plan honest against the canvas (owner report:
   * "the plan never ticked"). Any committed change that built into pending
   * plan beats ticks them; a beat wedged at 'building' by an interruption
   * resolves to awaiting/done. Called from the single commit choke point so
   * no road — driver, free edit, confirmed replacement — can desync it.
   */
  const syncPlanAfterExternalCommit = (changedLayerIds?: ReadonlySet<string>) => {
    const project = state().activeProject;
    const plan = project?.implementationPlan;
    if (!project || !plan) return;
    const rec = reconcilePlanWithDoc(plan, project.doc, changedLayerIds);
    if (rec.changed) state().setImplementationPlan(rec.plan, { summary: 'Plan updated to match the canvas.', source: 'system' });
  };

  const apply = async (g: Generation, candidate: MotionDoc, summary: string, audio = false, extraNote = '', scopeBeatId?: string): Promise<AgentChangeReceipt> => {
    let note = ''; let doc = candidate;
    // Live activity (v0.08.02): the purple bar tracks the real commit phases.
    const phase = (label: string) => { const n = buildBeatRef.current; const plan = state().activeProject?.implementationPlan; if (n && plan && g.phase === 'build') state().setAgentActivity({ kind: 'building', beatN: n, beatM: plan.beats.length, label, phase: label.includes('motion') ? 'checking' : 'applying' }); };
    phase(audio ? 'Finding music & sounds…' : 'Directing the scene…');
    if (audio) try { const resolved = await resolveAudio(g, candidate); doc = resolved.doc; note = resolved.note; } catch (error) { if (!current(g)) throw error; doc = { ...candidate, audio: g.project.doc.audio }; note = 'Audio lookup failed; existing audio was preserved.'; }
    // v0.13 P0 (proposal 0.5.1): Lossless Sanitizer runs on EVERY live commit
    // (build, batch, chunked EditBatch, patch) — clampable fields are repaired,
    // never rejected. Compile-path notices already ride the flight log's
    // autoHealed, so this final sweep stays silent.
    try {
      doc = losslessSanitizeDoc(doc, { skill: doc.tasteSkillId ? getSkillById(doc.tasteSkillId) : undefined }).doc;
    } catch { /* advisory — the schema gate downstream still validates */ }
    phase('Directing the motion…');
    if (extraNote) note = note ? `${note} ${extraNote}` : extraNote;
    // Internal quality machinery (brief token enforcement, motion/launch
    // floors, music/background dealers, sound-plan guarantee) still RUNS —
    // but its diagnostics never reach the chat any more (owner directive:
    // purge the jargon). They live in the flight log and diagnostics export;
    // the chat receipt below is one short plain sentence.
    const brief = g.project.creativeBrief;
    const activeSkill = doc.tasteSkillId ? getSkillById(doc.tasteSkillId) : undefined;
    const artworkChanged = g.phase === 'build' || doc.beats.length !== g.project.doc.beats.length || doc.beats.some((beat, index) => JSON.stringify(beat.layers) !== JSON.stringify(g.project.doc.beats[index]?.layers));
    if (brief) doc = enforceBriefTokens(doc, brief).doc;
    if (artworkChanged && brief) doc = applyLaunchFloor(doc, brief).doc;
    if (brief) {
      if (!doc.tasteSkillId) {
        doc = applyBackgroundFloor(doc, g.project.doc, brief).doc;
      }
      if (!activeSkill?.docPatch?.audio || !Object.hasOwn(activeSkill.docPatch.audio, 'musicBed')) doc = dealMusicBed(doc, g.project.doc, brief).doc;
    }
    if (activeSkill?.components?.length) {
      doc = hydrateDocSkillComponents(doc, activeSkill.components, { skill: activeSkill }).doc;
    }
    if (activeSkill && artworkChanged) {
      doc = enforceSkillRulesOnDoc(doc, activeSkill).doc;
    }
    if (artworkChanged && (brief || activeSkill || doc.motionSignature)) doc = applyMotionFloor(doc, brief).doc;
    doc = pruneDuplicateSkillChrome(doc);
    if (scopeBeatId || g.phase === 'build') doc = guardAgentBeatGeometry(doc, scopeBeatId).doc;
    doc = autoFixLowContrastText(doc).doc;
    // Phase 1 quality loop: deterministic audit of the exact doc about to
    // commit (heal+lint+design+overlaps). Advisory at this layer — the
    // repair round runs in reviewCommitted — but the summary is recorded
    // on the flight receipt extraNote so diagnostics always show the audit.
    try {
      const preCommitAudit = auditDocQuality(doc, { base: g.project.doc, brief });
      note = note ? `${note} Quality audit: ${formatAuditSummary(preCommitAudit)}.` : `Quality audit: ${formatAuditSummary(preCommitAudit)}.`;
    } catch { /* audit is advisory; never block a commit */ }
    doc = ensureSoundPlan(doc, g.project.doc, state().activeProject?.implementationPlan?.soundPlan, g.project.doc.tasteSkillId ? getSkillById(g.project.doc.tasteSkillId) : undefined).doc;
    // The one sound fact the owner needs in plain words: narration exists but
    // the voice clips are still generating.
    let voiceNote = '';
    if (doc.audio.voiceoverEnabled) {
      const pendingVoice = doc.beats.filter((beat) => beat.voiceoverLine?.trim() && !beat.voiceoverAudioDataUrl).length;
      if (pendingVoice) voiceNote = 'The voiceover is still generating — wait a few seconds before exporting if you need the voice.';
    }
    if (g.failoverNote) note = note ? `${note} ${g.failoverNote}` : g.failoverNote;
    if (scopeBeatId) doc = scopeDocToBeat(doc, g.project.doc, scopeBeatId, g.phase === 'judge' || buildBeatRef.current !== null && buildBeatRef.current !== 1);
    const guard = scopeBeatId ? { blockedBeatIds: [], blockedBeatNames: [] } : guardFinishedBeats(g.project.doc, doc, ensureIntentLedger(g.project.intentLedger), g.prompt);
    if (!current(g)) throw new Error('The project changed or generation was cancelled. No late changes were applied.');
    phase('Applying to your stage…');
    g.committing = true;
    const automatedBuild = Boolean(scopeBeatId && (buildBeatRef.current !== null || g.phase === 'judge' && state().activeProject?.implementationPlan?.status === 'building'));
    const result = guard.blockedBeatIds.length && !automatedBuild
      ? state().commitAgentStageStream('agent_explicit_edit', summary, doc, g.transactionId, false, true, g.phase === 'build' && buildBeatRef.current !== null ? buildBeatRef.current : undefined)
      : state().commitAgentStageStream('agent_explicit_edit', summary, doc, g.transactionId, automatedBuild, false, g.phase === 'build' && buildBeatRef.current !== null ? buildBeatRef.current : undefined);
    if (result.status === 'committed') {
      g.committedAny = true; g.partialReply = undefined;
      // Live canvas follow (v0.08.05): while the agent works, the stage
      // navigates to the beat just built or changed — the owner watches the
      // film assemble beat by beat. Only the canvas moves; the owner's sheet
      // tab and scroll position are never touched.
      const changedBeat = result.changedLayerIds.length ? doc.beats.find((beat) => beat.layers.some((layer) => result.changedLayerIds.includes(layer.id))) : undefined;
      const navBeat = scopeBeatId ? doc.beats.find((beat) => beat.id === scopeBeatId) ?? changedBeat : changedBeat ?? [...doc.beats].reverse().find((beat) => beat.layers.length);
      if (navBeat && state().activeProject?.id === g.project.id) state().selectBeat(navBeat.id);
    }
    if (g.chunkedRebuild && result.status === 'committed') { for (const beat of doc.beats) if (beat.id !== doc.beats[0]?.id) state().setBeatProgress(beat.id, 'in-progress', 'Building in parts.'); note = `${note ? `${note} ` : ''}Building in parts — the build continues automatically.`; }
    if (state().activeProject?.id === g.project.id) {
      // The model's markdown reply is preserved at the top; the app receipt
      // (one short plain sentence, owner directive) follows it — the guard,
      // QA scores and internal notes stay out of the chat from here on.
      const extras = [note, voiceNote].filter(Boolean).join('\n');
      const receipt = sanitizeOwnerText(`${plainCommitMessage(result)}${extras ? `\n${extras}` : ''}`);
      const reply = g.replyText?.trim() ? sanitizeOwnerText(g.replyText, isTechnicalExplanationRequest(g.prompt)) : '';
      state().updateRailCard(g.replyId, { text: reply ? `${reply}\n\n${receipt}` : receipt, openUiCode: '', cardState: result.status === 'committed' ? 'completed' : 'pending' });
    }
    // The plan must always match the canvas, whichever road built the work:
    // a commit that built into pending plan beats ticks them here.
    if (result.status === 'committed' && !(scopeBeatId && buildBeatRef.current)) syncPlanAfterExternalCommit(new Set(result.changedLayerIds));
    return result;
  };

  const validateStoryboard = (code: string, expected?: number): number => {
    const parsed = createParser(chatRailLibrary.toJSONSchema(), 'StoryboardBlueprint').parse(code);
    if (!parsed.root || parsed.root.typeName !== 'StoryboardBlueprint' || parsed.meta.errors.length) throw new Error('The storyboard is incomplete or invalid. No partial card was approved.');
    const shots = parsed.root.props.shots;
    if (!Array.isArray(shots) || shots.some((shot) => !isElementNode(shot)) || !shots.length) throw new Error('Complete every storyboard shot reference.');
    if (expected && shots.length !== expected) throw new Error(`Expected ${expected} complete shots; received ${shots.length}.`);
    return shots.length;
  };

  // Self-check (generic): one render of the committed beat goes back to the model with the owner's request. It either
  // confirms the beat or returns one revision batch. A revision must touch only that beat, or it is not applied.
  // Every outcome is logged once, so the flight log shows what the review did.
  const reviewCommitted = async (g: Generation, text: string, changedLayerIds: string[], mode: 'build' | 'patch', base: StreamOpenUIOutcome, system: string, targetBeatId?: string): Promise<void> => {
    let last = base;
    const finish = (status: NonNullable<AIFlightEntry['execution']>['status'], message: string, compiled?: OpenUICompileResult, receipt?: AgentChangeReceipt) => {
      if (!current(g, false)) return;
      log(g, { ...last, requestId: `${last.requestId}:review` }, system, mode, { status, message: `Review pass: ${message}`, changedFields: receipt?.changedFields, changedLayerIds: receipt?.changedLayerIds }, compiled);
    };
    const fresh = state().activeProject;
    if (!fresh || fresh.id !== g.project.id) return;
    const beatId = targetBeatId ?? fresh.doc.beats.find((beat) => beat.layers.some((layer) => changedLayerIds.includes(layer.id)))?.id ?? fresh.doc.beats[0]?.id;
    if (!beatId) return;
    let image: string;
    try {
      const { renderCanonicalBeatSnapshot } = await import('../export/videoExportEngine');
      const [inSnap, midSnap, outSnap] = await Promise.all([
        renderCanonicalBeatSnapshot(fresh.doc, beatId, 0.15),
        renderCanonicalBeatSnapshot(fresh.doc, beatId, 0.55),
        renderCanonicalBeatSnapshot(fresh.doc, beatId, 0.88),
      ]);
      image = midSnap.dataUrl;
      if (typeof document !== 'undefined') {
        const loadImg = (src: string) =>
          new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = src;
          });
        try {
          const imgs = await Promise.all([loadImg(inSnap.dataUrl), loadImg(midSnap.dataUrl), loadImg(outSnap.dataUrl)]);
          const cellW = Math.max(160, Math.min(360, imgs[1].width || 320));
          const cellH = Math.max(90, Math.round(cellW * ((imgs[1].height || 180) / Math.max(1, imgs[1].width || 320))));
          const sheet = document.createElement('canvas');
          sheet.width = cellW * 3;
          sheet.height = cellH;
          const sctx = sheet.getContext('2d');
          if (sctx) {
            imgs.forEach((im, idx) => sctx.drawImage(im, idx * cellW, 0, cellW, cellH));
            image = sheet.toDataURL('image/jpeg', 0.86);
          }
        } catch {
          // Fall back to mid frame in headless environments
        }
      }
    } catch {
      finish('failed', 'the beat could not be rendered, so it was not reviewed. The committed change stands.');
      return;
    }
    const brief = fresh.creativeBrief;
    const designScore = scoreDesign(fresh.doc, brief);
    const reviewSystem = `${buildCoDirectorSystemPrompt({ project: fresh, selectedBeatId: beatId, selectedLayerId: null, userPrompt: text, hasVisionImageAttached: true })}\n\n${REVIEW_SYSTEM_PROMPT}`;

    const designNote = `Design audit score ${designScore.score}/100${designScore.notes.length ? ` (${designScore.notes.slice(0, 3).join('; ')})` : ''}. The attached image is a 3-frame contact sheet (in 15%, mid 55%, out 88%).`;
    // Phase 1: deterministic audit findings ride along with the contact
    // sheet so the reviewing model fixes measured defects, not vibes.
    let auditNote = '';
    try {
      const audit = auditDocQuality(fresh.doc, { brief });
      if (!audit.pass) auditNote = `\nDeterministic audit findings to fix in your revision (if any):\n${audit.issues.slice(0, 10).map((i) => `- ${i}`).join('\n')}`;
    } catch { /* advisory */ }
    const outcome = await request(g, reviewSystem, `${buildReviewInstruction({ request: text, subject: brief?.subject ?? '', visualPlan: brief?.visualThesis ?? '', beatId })}\n\n${designNote}${auditNote}`, image, true);
    last = outcome;
    if (!outcome.ok) { finish('failed', 'the provider did not answer, so the committed change stands.'); return; }
    const parsed = parseCoDirectorStream(outcome.rawText);
    if (reviewVerdict(parsed.openUiCode) === 'ok') { finish('reply', 'the beat matches the request. No change.'); return; }
    const latest = state().activeProject;
    if (!latest || latest.id !== g.project.id || !current(g)) return;
    const compiled = compileOpenUILangToDoc({ rawModelOutput: parsed.openUiCode, baseDoc: latest.doc, isPatch: true, assetLibrary: latest.assetLibrary, beatScope: { currentBeatId: beatId, allowCreateBeat: false, beatIndex: latest.doc.beats.findIndex((beat) => beat.id === beatId) } });
    if (!compiled.ok || !compiled.doc) {
      finish('rejected', `the revision was rejected (${compiled.telemetry.rejectedOps[0] ?? compiled.telemetry.syntaxWarnings[0] ?? 'unreadable'}). The committed change stands.`, compiled);
      return;
    }
    const touchesOther = compiled.doc.beats.length !== latest.doc.beats.length
      || latest.doc.beats.some((b) => b.id !== beatId && JSON.stringify(b) !== JSON.stringify(compiled.doc!.beats.find((x) => x.id === b.id)));
    if (touchesOther) { finish('rejected', 'the revision changed other beats, so it was not applied. The committed change stands.', compiled); return; }
    const receipt = await apply(g, compiled.doc, `Review pass: ${text}`, false, `Review pass revised ${beatId}.`);
    finish(receipt.status, `revised ${beatId}. ${receipt.message}`, compiled, receipt);
  };

  const run = async (text: string, mode: 'conversation' | 'storyboard' | 'build' = 'conversation', blueprint?: { code: string; count: number }, referenceImage?: string) => {
    // All conversation-mode prompts route to the provider — no local canned replies.
    if (!canStream) { state().appendRailMessage('user', text); state().appendRailMessage('agent', 'Configure a provider and model for original creative direction. No canned film or built-in 3D asset was substituted. Manual vector tools and user GLB uploads remain available.'); return; }
    // Brief auto-draft is gated on explicit intent: conversation turns
    // (greetings, questions) never create a brief, plan, or title change.
    const projectNow = state().activeProject;
    if (projectNow && !projectNow.creativeBrief && (mode !== 'conversation' || isExplicitPlanIntent(text))) { try { state().setCreativeBrief(draftCreativeBrief(projectNow.doc, text, projectNow.id)); } catch { /* brief is advisory; never block a turn */ } }
    const g = begin(text); g.phase = mode === 'conversation' ? 'conversation' : mode; let image: string | undefined = referenceImage; let snapshot: AIFlightEntry['snapshot'];
    let truncationRetried = false; let chunksUsed = 0;
    // F8: the scoped first-part instruction applies to exactly ONE round.
    // Correction rounds must re-emit the complete corrected batch (export 9,
    // entry 4 died because the correction inherited the scoped instruction
    // and shrank a 12-beat build into a one-beat patch).
    let scopedRound = -1; let invisibleBurnRetried = false;
    // Planned chunked builds (v0.08.05): multi-beat films are designed one
    // beat at a time from the first response — commit, show on canvas, then
    // continue — instead of one all-or-nothing batch that truncates and dies.
    const targetDurationSec = parseRequestedFilmDurationSec(text);
    // Export 12 safety net: even if a conversation-only prompt reaches the
    // provider path, a stage/storyboard/directions action from it is never
    // applied — chat must not become film content.
    const isExplicitYesNoQuestion = /\b(?:yes or no|or not|simple question)\b/i.test(text);
    const isPureObservationQuestion =
      mode === 'conversation' &&
      !blueprint &&
      (isExplicitYesNoQuestion ||
        (/^(?:can you|could you|do you|what(?:'s| is)|why|how|is all)\b/i.test(text.trim()) &&
          !/\b(?:create|make|build|add|change|edit|fix|delete|remove|set|update|load|put|place|generate|apply|mute|unmute|turn|duplicate|clone|copy|arrange|group|ungroup|rotate|animate|swap|replace)\b/i.test(text)));
    const conversationOnly = (mode === 'conversation' && !blueprint && isConversationOnlyPrompt(text)) || isPureObservationQuestion;
    const statedBeats = blueprint?.count ?? parseRequestedBeatCount(text);
    const plannedChunks = !conversationOnly && mode !== 'storyboard' && ((statedBeats ?? 0) >= 3 || (targetDurationSec ?? 0) >= 12);
    const plannedBeatTotal = statedBeats ?? (targetDurationSec ? Math.max(3, Math.round(targetDurationSec / 3.5)) : undefined);
    if (plannedChunks) { g.chunkedRebuild = true; scopedRound = 0; }
    const roundBudget = plannedChunks ? Math.min(22, (plannedBeatTotal ?? 8) + 8) : 9;
    const chunkBudget = plannedChunks ? Math.min(14, (plannedBeatTotal ?? 8) + 2) : 4;
    try {
      const beatMatch = text.match(/\bbeat\s*(\d+)\b/i);
      const requestedBeat = beatMatch ? g.project.doc.beats[Number(beatMatch[1]) - 1]?.id : selectedBeatId ?? g.project.doc.beats[0].id;
      if (vision() && !image && g.project.doc.beats.some((beat) => beat.layers.length)) {
        try { const { renderCanonicalBeatSnapshot } = await import('../export/videoExportEngine'); const result = await renderCanonicalBeatSnapshot(g.project.doc, requestedBeat!, 0.55); image = result.dataUrl; snapshot = { beatId: result.beatId, frameProgress: result.frameProgress, hash: result.hash, source: 'canonical-renderer' }; } catch { snapshot = { beatId: requestedBeat!, frameProgress: 0.55, source: 'none' }; }
      }
      if (!vision()) image = undefined;
      let inspection = '';
      let corrections = 0;
      let layoutRefined = false;
      let committedChunks = 0;
      for (let round = 0; round < roundBudget; round++) {
        if (!current(g)) throw new Error('Generation was cancelled.');
        // Phase 3 (a): a pre-set or mid-run pause request is honored at chunk
        // boundaries of an auto-continuing multi-beat build (first beat
        // included). Single turns are unaffected; the queue is plan-scoped
        // and drains in the plan driver only.
        if ((g.chunkedRebuild || plannedChunks) && state().buildPauseRequested && consumePauseAtBoundary()) return;
        const expected = blueprint?.count ?? parseRequestedBeatCount(text, mode === 'build' ? undefined : g.project.doc.beats.length);
        const promptCacheBlocks = mode === 'storyboard'
          ? undefined
          : conversationOnly
            // Read-only turn: plain-text prompt, no StudioEdit directive (<1s replies).
            ? buildConversationalCacheBlocks({ project: g.project, userPrompt: text })
            : buildCoDirectorCacheBlocks({ project: g.project, selectedBeatId, selectedLayerId, userPrompt: text, hasVisionImageAttached: Boolean(image), snapshotDescription: snapshot?.source === 'canonical-renderer' ? `Beat ID ${snapshot.beatId}, frame progress ${snapshot.frameProgress}.` : undefined });
        const system = mode === 'storyboard' ? buildStoryboardSystemPrompt({ aspectRatio: g.project.doc.format.aspectRatio, renderMode: g.project.doc.renderMode, durationDirective: buildDurationPacingContract(parseRequestedFilmDurationSec(text)), skillPack: g.project.doc.tasteSkillId && getSkillById(g.project.doc.tasteSkillId) ? buildSkillPromptPack(getSkillById(g.project.doc.tasteSkillId)!) : undefined })
          : promptCacheBlocks!.map((b) => b.text).join('\n\n');
        // Foundation audit §4.4: continuation rounds of a chunked build carry
        // the compact committed-beats summary, not the full rail history.
        const history = g.chunkedRebuild && round > 0 ? formatCommittedBeatsSummary(g.project.doc) : formatRecentRailHistory(g.project);
        const instruction = [history, round === scopedRound ? (truncationRetried ? buildTruncationRetryPrompt(text) : buildFirstBeatInstruction(text, plannedBeatTotal, targetDurationSec ?? undefined)) : `Current owner request: ${text}`, blueprint ? `Approved storyboard (${blueprint.count} shots). Construct these exact concepts as editable artwork; preserve the plan's count, timings and meaning:\n${blueprint.code}` : '', inspection, expected && round !== scopedRound ? `Required final complete beat count: ${expected}.` : ''].filter(Boolean).join('\n\n');
        let outcome = await request(g, system, instruction, image, mode !== 'conversation', mode === 'storyboard' ? roleRoute('planner') : mode === 'build' ? roleRoute('builder') : undefined, promptCacheBlocks);
        if (!outcome.ok && image && isVisionInputRejection({ status: outcome.httpStatus, code: outcome.error?.code, bodyText: outcome.error?.message }) && current(g)) {
          if (referenceImage) { log(g, outcome, system, 'storyboard', { status: 'failed', message: 'The provider rejected reference image input; no text-only fallback was attempted.' }, undefined, snapshot); markEndpointTextOnly(byok.providerId, byok.model, byok.baseUrl); fail(g, 'The provider rejected image input for this model. Visual cloning stopped; choose a model with an eye icon in BYOK Vault. No text-only clone was attempted.'); return; }
          log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: 'failed', message: 'Image input was rejected. Retrying once with structured facts only.' }, undefined, snapshot);
          markEndpointTextOnly(byok.providerId, byok.model, byok.baseUrl); image = undefined; snapshot = snapshot ? { ...snapshot, source: 'none', hash: undefined } : undefined;
          const textCacheBlocks = buildCoDirectorCacheBlocks({ project: g.project, selectedBeatId, selectedLayerId, userPrompt: text, hasVisionImageAttached: false });
          const textSystem = textCacheBlocks.map((b) => b.text).join('\n\n');
          outcome = await request(g, textSystem, instruction, undefined, mode !== 'conversation', mode === 'storyboard' ? roleRoute('planner') : mode === 'build' ? roleRoute('builder') : undefined, textCacheBlocks);
        }
        // OpenCode SessionRetry: transient provider failures (429, 5xx, idle/first-progress
        // timeout with zero output) automatically back off and retry up to 2 times on the
        // same model instead of dying silently after a single hiccup.
        for (let retryAttempt = 1; retryAttempt <= 2; retryAttempt++) {
          if (outcome.ok || outcome.aborted || !current(g)) break;
          if (isProviderCapacityFailure(outcome) && retryAttempt > 1) break;
          const zeroOutputTransient =
            (outcome.retryable || outcome.error?.code === 'first_progress_timeout' || outcome.error?.code === 'idle_timeout') &&
            outcome.streamChunks === 0;
          if (!zeroOutputTransient) break;
          const delayMs = isProviderCapacityFailure(outcome) ? PROVIDER_CAPACITY_BACKOFF_MS : Math.min(8000, computeRetryDelayMs(retryAttempt, outcome.retryAfterMs));
          const delaySec = Math.max(1, Math.round(delayMs / 1000));
          log(g, outcome, system, mode === 'build' ? 'build' : 'patch', {
            status: 'failed',
            message: `Transient provider issue (${outcome.error?.code ?? 'timeout'}); retrying automatically in ${delaySec}s (attempt ${retryAttempt + 1}/3).`,
          }, undefined, snapshot, true);
          await new Promise<void>((resolve) => {
            const timer = window.setTimeout(resolve, delayMs);
            g.controller.signal.addEventListener('abort', () => { window.clearTimeout(timer); resolve(); }, { once: true });
          });
          if (!current(g) || g.controller.signal.aborted) break;
          outcome = await request(g, system, instruction, image, mode !== 'conversation', mode === 'storyboard' ? roleRoute('planner') : mode === 'build' ? roleRoute('builder') : undefined, promptCacheBlocks);
        }
        // If a model returns an empty stream or spends all tokens in hidden <think> tags without visible text, retry once with a direct-answer nudge.
        const initialParsed = outcome.ok ? parseCoDirectorStream(outcome.rawText) : null;
        if (
          current(g) &&
          !outcome.aborted &&
          (outcome.error?.code === 'empty_stream' ||
            (outcome.ok && initialParsed && initialParsed.actionKind === 'none' && !initialParsed.replyText.trim() && !initialParsed.inCodeBlock))
        ) {
          log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: 'failed', message: 'Provider returned an empty visible reply; retrying once.' }, undefined, snapshot);

          outcome = await request(
            g,
            system,
            `${instruction}\n\nIMPORTANT: Your previous response had no visible text. Answer the owner directly in plain text (or emit one complete action fence if an edit was requested).`,
            image,
            mode !== 'conversation',
          );
        }
        // Creative brief: the model's own setBrief statement changes the brief, never the film.
        if (outcome.ok && current(g) && !conversationOnly && /setBrief/.test(outcome.rawText)) {
          const extracted = extractModelBriefStatement(outcome.rawText);
          const briefNotes = [...extracted.notes];
          const before = state().activeProject?.creativeBrief ?? g.project.creativeBrief;
          if (extracted.statement && before) {
            const next = applyModelBrief(before, g.project.doc, extracted.statement, briefNotes);
            state().setCreativeBrief(next);
            log(g, { ...outcome, requestId: `${outcome.requestId}:brief` }, system, mode === 'build' ? 'build' : 'patch', { status: 'reply', message: `Creative brief set: ${next.subject || 'no subject'}. Style: ${next.skillPackId || 'general'}.${briefNotes.length ? ` ${briefNotes.join(' ')}` : ''}` }, undefined, snapshot);
          } else if (briefNotes.length) {
            log(g, { ...outcome, requestId: `${outcome.requestId}:brief` }, system, mode === 'build' ? 'build' : 'patch', { status: 'failed', message: `Creative brief not changed. ${briefNotes.join(' ')}` }, undefined, snapshot);
          }
        }
        // OpenCode-grade incremental salvage: NEVER discard 3 minutes of streamed beats
        // when a provider times out, disconnects, or truncates mid-turn. Any complete beat
        // or EditBatch statement already received is compiled, committed, and resumed.
        let salvaged = false;
        if (!conversationOnly && !outcome.ok && !outcome.aborted && current(g) && outcome.rawText && outcome.rawText.trim().length > 40) {
          const partial = parseCoDirectorStream(outcome.rawText);
          // F10 (export 10): try the MotionVideo salvager first, then the
          // EditBatch salvager — complete StudioEdit statements extracted from
          // the truncated stream, rebuilt into a clean batch. Smaller models
          // speak EditBatch; both dialects now yield committed chunks.
          let recovered: ReturnType<typeof compileOpenUILangToDoc> | undefined;
          if (partial.actionKind === 'stage' && partial.openUiCode && countCompleteBeatStatements(partial.openUiCode) > 0) {
            try { recovered = compileOpenUILangToDoc({ rawModelOutput: partial.openUiCode, baseDoc: g.project.doc, isPatch: true, assetLibrary: g.project.assetLibrary }); } catch { recovered = undefined; }
          }
          if ((!recovered?.ok || !recovered.doc) && partial.openUiCode) {
            const statements = extractCompleteEditStatements(partial.openUiCode);
            if (statements.length) {
              try { recovered = compileOpenUILangToDoc({ rawModelOutput: buildSalvageBatchCode(statements), baseDoc: g.project.doc, isPatch: true, assetLibrary: g.project.assetLibrary }); } catch { recovered = undefined; }
            }
          }
          if (recovered?.ok && recovered.doc) {
            const grew = recovered.doc.beats.length > g.project.doc.beats.length
              || recovered.doc.beats.reduce((sum, beat) => sum + beat.layers.length, 0) > g.project.doc.beats.reduce((sum, beat) => sum + beat.layers.length, 0);
            if (grew) {
            try {
                g.chunkedRebuild = true;
                log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: 'failed', message: `Provider output hit its limit; salvaged ${recovered.doc.beats.length - g.project.doc.beats.length} complete beat(s) from the partial response and continuing in chunks.` }, recovered, snapshot);
                const beatsBeforeSalvage = g.project.doc.beats.length;
                const result = await apply(g, recovered.doc, text, true, 'Recovered the finished part of a cut-off reply — building continues.');
                log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: result.status, message: result.message, changedFields: result.changedFields, changedLayerIds: result.changedLayerIds }, recovered, snapshot);
                const freshProject = state().activeProject;
                if (result.status === 'committed' && freshProject && freshProject.id === g.project.id && shouldAutoContinueChunks({ chunked: true, committed: true, chunksUsed, beatsNow: freshProject.doc.beats.length, beatsGrew: freshProject.doc.beats.length > beatsBeforeSalvage, targetBeats: Math.max(expected ?? 0, statedBeats ?? 0, plannedBeatTotal ?? 0, 5), maxChunks: chunkBudget })) {
                  chunksUsed++; committedChunks++;
                  g.project = freshProject;
                  g.transactionId = state().beginAgentStageStream() ?? g.transactionId;
                  g.signature = JSON.stringify(freshProject.doc);
                  image = undefined;
                  inspection = `Chunk committed (${freshProject.doc.beats.length} beat(s) so far of about ${Math.max(expected ?? 0, 5)}). Emit ONLY the next beat now (beat ${freshProject.doc.beats.length + 1}) via createBeat with a fresh ID, continuing the same film: same palette, background world and illustration style, its own grouped illustration, dealt motion and narration only if this film is narrated. Do not repeat or rebuild earlier beats.`;
                  if (current(g)) salvaged = true;
                } else if (result.status === 'committed') { return; }
            } catch { /* salvage is best-effort; fall through to the scoped retry */ }
            }
          }
        }
        if (salvaged) { g.partialReply = undefined; continue; }
        const classified = classifyProviderError({ status: outcome.httpStatus, code: outcome.error?.code, bodyText: outcome.error?.message });
        if (!outcome.ok && !outcome.aborted && current(g) && (conversationOnly || outcome.error?.code !== 'output_truncated' || truncationRetried) && g.partialReply) {
          state().cancelAgentStageStream(g.transactionId);
          const note = g.committedAny ? 'Earlier saved work was preserved; retry if you need the rest.' : 'No document changes were applied; retry if you need the rest.';
          const faultNote = classified.fault !== 'request_error' ? ` ${classified.userMessage}` : '';
          state().updateRailCard(g.replyId, { text: `${g.partialReply}\n\nThe reply was interrupted.${faultNote} ${note}`, openUiCode: '' });
          setRetryPrompt(text);
          log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: 'failed', message: 'Provider stream interrupted; visible reply preserved. No partial document changes applied.' }, undefined, snapshot);
          return;
        }
        // F6 (export 9, entry 2): a truncation with NO visible text at the
        // token cap (streamChunks 0, completionTokens 16384) means the
        // provider burned the budget before any film text arrived — there
        // is nothing to salvage or scope. It falls through to the scoped
        // retry below ON THE SAME MODEL (no-switch law: providers are never
        // changed without the owner's instruction).
        if (!conversationOnly && !outcome.ok && outcome.error?.code === 'output_truncated' && !invisibleBurnRetried && current(g) && !(outcome.rawText ?? '').trim() && (outcome.completionTokens ?? 0) >= 8000) {
          invisibleBurnRetried = true;
          log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: 'failed', message: 'Provider output hit its limit with no visible content (the budget was burned before any film text arrived). Retrying once with a scoped first-part instruction on the same model.' }, undefined, snapshot);
          if (current(g)) { /* retry path continues silently */ }
        }
        if (!conversationOnly && !outcome.ok && outcome.error?.code === 'output_truncated' && !truncationRetried && current(g)) {
          truncationRetried = true; scopedRound = round; g.chunkedRebuild = true;
          log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: 'failed', message: 'Provider output hit its limit; retrying once with a scoped first-part instruction. Nothing was applied from the truncated response.' }, undefined, snapshot);
          if (current(g)) continue;
        }
        if (!outcome.ok || !current(g)) {
          const fault = classified.fault;
          const message = outcome.aborted || g.controller.signal.aborted
            ? 'Generation cancelled. No partial changes were applied.'
            : outcome.error?.code === 'empty_stream'
              ? `The provider (${byok.model}) returned an empty response${outcome.reasoningCharsStripped ? ' after reasoning' : ''}. Try again or switch model.`
              : outcome.error?.code === 'output_truncated'
                ? 'The provider hit its output limit twice, so no partial work was applied. Ask for a beat-by-beat rebuild (e.g. "rebuild beat 1") — the build then continues automatically.'
                : fault === 'provider_rate_limited'
                  ? 'The provider is rate-limited right now. No changes were applied — give it a moment, or switch provider or model and try again.'
                  : fault === 'provider_upstream_5xx'
                    ? 'The provider is temporarily unavailable. No changes were applied — try again in a moment, or switch provider or model.'
                    : fault === 'provider_quota_exhausted'
                      ? 'The provider account has exhausted its quota or credits. Check billing in your provider dashboard. No changes were applied.'
                      : fault === 'key_rejected'
                        ? 'The provider rejected the API key or permissions. Check the key in BYOK Vault. No changes were applied.'
                        : fault === 'context_overflow'
                          ? 'The prompt or attached media exceeded the model context window. Shorten it or select a larger-context model. No changes were applied.'
                          : fault === 'model_not_found'
                            ? 'The selected model was not found. Run Discover Models in BYOK Vault to pick an active model. No changes were applied.'
                            : fault === 'content_filtered'
                              ? 'The provider blocked this response due to content safety filters. No changes were applied.'
                              : 'The provider request did not complete. No changes were applied — try again, or switch provider or model.';
          log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: outcome.aborted ? 'cancelled' : 'failed', message }, undefined, snapshot); fail(g, message, text); return;
        }
        const parsed = parseCoDirectorStream(outcome.rawText);
        if (conversationOnly && isTechnicalExplanationRequest(text) && (parsed.actionKind !== 'none' || parsed.validationError)) {
          const safeReply = sanitizeOwnerText(visibleConversationReply(outcome.rawText, true), true).trim();
          state().cancelAgentStageStream(g.transactionId);
          state().updateRailCard(g.replyId, { text: safeReply || 'I can explain this without changing the project. No document changes were applied.', openUiCode: '' });
          log(g, outcome, system, 'patch', { status: 'reply', message: 'Technical explanation preserved as examples; no document changes applied.' }, undefined, snapshot);
          return;
        }
        if (parsed.validationError || (parsed.inCodeBlock && parsed.actionKind !== 'none')) { const message = parsed.validationError ?? 'The action block was not complete. No partial changes were applied.'; log(g, outcome, system, 'patch', { status: 'rejected', message }); fail(g, message, text); return; }
        if (parsed.actionKind === 'inspect') {
          const target = inspectSchema.parse(JSON.parse(parsed.openUiCode));
          if (!g.project.doc.beats.some((beat) => beat.id === target.beatId)) throw new Error('Inspection targeted an unknown beat ID.');
          log(g, outcome, system, 'patch', { status: 'reply', message: 'Read-only inspection requested.' }, undefined, snapshot);
          inspection = `Inspection of ${target.beatId}:\n${buildSceneAwarenessSnapshot(g.project.doc, target.beatId, null, '', g.project.assetLibrary)}`;
          image = undefined;
           snapshot = { beatId: target.beatId, frameProgress: target.frameProgress, source: 'none' };
           if (vision()) try { const { renderCanonicalBeatSnapshot } = await import('../export/videoExportEngine'); const result = await renderCanonicalBeatSnapshot(g.project.doc, target.beatId, target.frameProgress); image = result.dataUrl; snapshot = { beatId: result.beatId, frameProgress: result.frameProgress, hash: result.hash, source: 'canonical-renderer' }; } catch (error) { inspection += `\nNo image could be rendered: ${error instanceof Error ? error.message : 'unavailable'}. Do not claim visual observation.`; }
          continue;
        }
        if ((parsed.actionKind === 'stage' || parsed.actionKind === 'storyboard' || parsed.actionKind === 'directions') && parsed.openUiCode && conversationOnly) {
          const safeReply = sanitizeOwnerText(parsed.replyText, isTechnicalExplanationRequest(text)).trim();
          state().cancelAgentStageStream(g.transactionId);
          state().updateRailCard(g.replyId, { text: safeReply || 'I can explain this without changing the project. No document changes were applied.', openUiCode: '' });
          log(g, outcome, system, 'patch', { status: 'reply', message: 'Read-only conversation: stage-shaped provider output was not executed.' }, undefined, snapshot);
          return;
        }
        if (parsed.actionKind === 'storyboard' || mode === 'storyboard') {
          const code = parsed.openUiCode || outcome.rawText;
          validateStoryboard(code, expected);
          state().cancelAgentStageStream(g.transactionId);
          state().updateRailCard(g.replyId, { text: sanitizeOwnerText(parsed.replyText || 'Complete storyboard proposal. Review before building.'), openUiCode: code, cardKind: 'storyboard', cardState: 'pending' });
          log(g, outcome, system, 'storyboard', { status: 'proposal', message: 'Complete storyboard proposed, not applied.' }, undefined, snapshot); return;
        }
        if (parsed.actionKind === 'directions') {
          state().cancelAgentStageStream(g.transactionId); state().updateRailCard(g.replyId, { text: sanitizeOwnerText(parsed.replyText || 'Design alternatives for review.'), openUiCode: parsed.openUiCode, cardKind: 'direction', cardState: 'pending' }); log(g, outcome, system, 'patch', { status: 'proposal', message: 'Design alternatives proposed.' }); return;
        }
        if (parsed.actionKind === 'stage' && parsed.openUiCode) {
          // Preserve the model's markdown prose for the final card (v0.08.02):
          // the receipt is appended to it, never replaces it.
          if (parsed.replyText.trim()) g.replyText = parsed.replyText;
          // Execute any explicit deleteAsset statements against project.assetLibrary
          if (/deleteAsset/.test(parsed.openUiCode)) {
            const matches = [...parsed.openUiCode.matchAll(/StudioEdit\s*\(\s*"deleteAsset"\s*,\s*\[([^\]]*)\]/g)];
            if (matches.length > 0) {
              let nextLib = parseAssetLibrary(state().activeProject?.assetLibrary ?? g.project.assetLibrary);
              const removedNames: string[] = [];
              for (const m of matches) {
                const refs = [...m[1].matchAll(/"([^"]+)"/g)].map((r) => r[1]);
                for (const ref of refs) {
                  const found = resolveProjectAsset(nextLib, ref);
                  const targetId = found?.asset.id ?? ref;
                  const existing = nextLib.assets.find((a) => a.id === targetId);
                  if (existing) {
                    nextLib = removeAsset(nextLib, existing.id);
                    removedNames.push(existing.name);
                  }
                }
              }
              if (removedNames.length > 0) {
                state().setProjectAssetLibrary(nextLib);
                g.project = state().activeProject ?? g.project;
                g.replyText = [g.replyText, `Deleted ${removedNames.join(', ')} from Project Assets.`].filter(Boolean).join('\n\n');
              }
            }
          }
          const compiled = compileOpenUILangToDoc({ rawModelOutput: parsed.openUiCode, baseDoc: g.project.doc, isPatch: true, assetLibrary: g.project.assetLibrary, expectedBeatCount: expectedBeatCountForCompile({ chunked: Boolean(g.chunkedRebuild || plannedChunks), expected }) });
          if (!compiled.ok || !compiled.doc) {
            const reason = compiled.telemetry.rejectedOps.join('; ') || compiled.telemetry.syntaxWarnings.join('; ') || 'Invalid action.';
            const message = `Edit rejected: ${humanizeRejection(reason)}`;
            const willRetry = corrections < 2 && current(g);
            log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: 'rejected', message }, compiled, snapshot, willRetry);
            if (willRetry) {
              // Self-correction: return the exact validation error to the model and let it re-emit
              // the complete transaction in canonical form instead of dead-ending the turn.
              corrections++;
              inspection = (g.chunkedRebuild || plannedChunks)
                ? `Your previous EditBatch was rejected and NOTHING was applied. Reason: ${reason}\nThis is a beat-by-beat build: re-emit ONLY the corrected current chunk (the single beat you were just asked for), complete and valid — do NOT emit the whole film in this response; the app commits this beat and then asks for the next one.`
                : `Your previous EditBatch was rejected and NOTHING was applied. Reason: ${reason}\nRe-emit the COMPLETE corrected EditBatch for the original request. Canonical shapes: patches are {"patch":{...}} (deep partials); paints are objects {"kind":"solid","color":"#RRGGBB"} or {"kind":"none"} (never bare hex strings); text colors use customColor as a plain hex string with colorTone "custom"; widthPct is 0.5..96 (full-bleed background: x 50, y 50, widthPct 96); beat role is exactly hook|premise|mechanism|rule|consequence|cta; reference only beat/layer IDs that already exist (use createBeat/createLayer for new ones with fresh IDs).`;
              if (state().activeProject?.id === g.project.id) state().updateRailCard(g.replyId, { text: 'The first draft had a fixable issue — asking the model to correct it…', openUiCode: '', cardState: 'notes_requested' });

              continue;
            }
            fail(g, message, text); return;
          }
          const targetDuration = parseRequestedFilmDurationSec(text);
          // F1+F8 (export-failure fixes): a complete film that misses the
          // requested total is RESCALED deterministically (F1); a PARTIAL
          // chunk of an in-progress build is committed and the bounded
          // auto-continue below finishes the film (F8 — export 9, entry 4:
          // a correction round shrank the build to one beat and the old gate
          // rejected the whole turn because 3s cannot stretch to 32s). Only
          // a complete, unrescalable film is rejected.
          let durationNote = '';
          let chunkCommit = false;
          if (targetDuration) {
            const totalSec = compiled.doc.beats.reduce((sum, beat) => sum + beat.durationSec, 0);
            if (Math.abs(totalSec - targetDuration) > 0.5) {
              const rescaled = rescaleDocToDuration(compiled.doc, targetDuration);
              const decision = decideDurationAction({ totalSec, targetSec: targetDuration, beats: compiled.doc.beats.length, chunked: Boolean(g.chunkedRebuild) || chunksUsed > 0 || mode === 'build', canRescale: rescaled.rescaled });
              if (decision.action === 'rescale') {
                compiled.doc = rescaled.doc;
                durationNote = 'Adjusted the beat timing to fit the length you asked for.';
              } else if (decision.action === 'commit-and-continue') {
                g.chunkedRebuild = true; chunkCommit = true;
                durationNote = '';
              } else { const reason = decision.action === 'reject' ? decision.reason : 'the draft total did not match the requested duration'; const message = `Duration requirement was not met (${targetDuration}s): ${reason}. No incomplete film was applied.`; log(g, outcome, system, 'build', { status: 'rejected', message }, compiled); fail(g, message, text); return; }
            }
          }
          if (targetDuration) { compiled.doc.constraints = { durationSec: targetDuration, toleranceSec: 0.5 }; compiled.doc.audio.voiceAutoSyncEnabled = false; }
          // Layout + richness feedback loop: measured facts, not taste. The model gets up to two
          // chances to fix its own composition; the deterministic guard repairs what remains.
          let finalDoc = compiled.doc;
          let designNote = durationNote;
          let overlaps = analyzeLayoutOverlaps(finalDoc);
          let richness = analyzeDesignRichness(finalDoc);
          // Foundation audit §4.3: only measured overlaps bought a refinement
          // round (max one); other richness issues were advisory. The Long
          // Tail film showed why that was too weak: camera monotony, stamped
          // entrances and plain-text hero numbers are also measured facts,
          // so they buy the same single correction round. Taste stays free.
          const hardRichness = richness.issues.filter((issue) => /same camera move|Two entrances account|hero number\(s\) are plain text/.test(issue));
          if ((shouldRefineLayout({ overlapCount: overlaps.length, alreadyRefined: layoutRefined }) || hardRichness.length > 0) && !layoutRefined && current(g)) {
            layoutRefined = true;
            const facts = [...overlaps.slice(0, 6).map((o) => `- ${o.message}`), ...hardRichness.slice(0, 3).map((issue) => `- ${issue}`)].join('\n');
            inspection = `Your previous EditBatch was applied, but a measured quality audit found problems:\n${facts}\nRe-emit the COMPLETE corrected EditBatch: move artwork or labels so nothing covers or crosses text (labels ON their own card are fine), keep groups grouped, vary shape vocabulary, use soft fills instead of heavy dark outlines, vary the camera move family and entrances by role, put hero numbers on metric/Odometer layers (CountdownTimer for a deadline), and keep every text clear.`;
            if (state().activeProject?.id === g.project.id) state().updateRailCard(g.replyId, { text: 'Composition check found overlaps. Asking the model to refine…', openUiCode: '', cardState: 'notes_requested' });

            continue;
          }
          const repaired = repairLayoutOverlaps(finalDoc);
          if (repaired.movedLayerIds.length) designNote = 'Tidied a few overlaps so the text stays readable.';
          finalDoc = repaired.doc;
          overlaps = analyzeLayoutOverlaps(finalDoc);
          richness = analyzeDesignRichness(finalDoc);
          if (overlaps.length) designNote = `${designNote ? `${designNote} ` : ''}A few items still overlap the text — ask me to fix the layout, or nudge them on the canvas.`;
          if (richness.issues.length) designNote = `${designNote ? `${designNote} ` : ''}${richness.issues[0]}`;
          const beatsBefore = g.project.doc.beats.length;
          const layersBefore = g.project.doc.beats.reduce((sum, beat) => sum + beat.layers.length, 0);
          const totalSecBefore = g.project.doc.beats.reduce((sum, beat) => sum + beat.durationSec, 0);
          const result = await apply(g, finalDoc, text, true, designNote);
          log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: result.status, message: result.message, changedFields: result.changedFields, changedLayerIds: result.changedLayerIds }, compiled, snapshot);
          // Self-check: one review of a committed change (not chunked builds, which continue themselves). A model that cannot take images says so in the log.
          if (result.status === 'committed' && result.changedLayerIds.length && !g.chunkedRebuild && !chunkCommit) {
            // v0.13 P0 cutover: the retired blind per-beat text Judge loop no
            // longer runs. A vision-capable model still performs ONE review of
            // the committed change; text-only models skip cleanly (never a
            // blind text Judge).
            if (vision()) await reviewCommitted(g, text, result.changedLayerIds, mode === 'build' ? 'build' : 'patch', outcome, system);
          }
          // Chunked builds continue themselves: the owner asked for a film, not a first beat.
          const freshProject = state().activeProject;
          const targetBeats = Math.max(expected ?? 0, statedBeats ?? 0, plannedBeatTotal ?? 0, 5);
          if (result.status === 'committed' && g.chunkedRebuild) committedChunks++;
          // F8: continuation also fires when only DURATION is short (a chunk
          // that patched an existing beat added no new beat) — measured
          // against the prompt's target seconds, not just the beat count.
          const freshTotalSec = freshProject ? freshProject.doc.beats.reduce((sum, beat) => sum + beat.durationSec, 0) : 0;
          const durationShort = Boolean(targetDuration) && freshTotalSec < targetDuration! * 0.95;
          // Progress = a new beat, new layers, more seconds than before — or,
          // for a planned build still short of its beat target, a committed
          // chunk that changed layers (e.g. beat 1 rebuilt in place).
          const progressed = Boolean(freshProject) && (freshProject!.doc.beats.length > beatsBefore
            || freshProject!.doc.beats.reduce((sum, beat) => sum + beat.layers.length, 0) > layersBefore
            || freshTotalSec > totalSecBefore
            || (result.status === 'committed' && result.changedLayerIds.length > 0 && freshProject!.doc.beats.length < targetBeats));
          if (freshProject && freshProject.id === g.project.id && shouldAutoContinueChunks({ chunked: Boolean(g.chunkedRebuild) || chunkCommit, committed: result.status === 'committed', chunksUsed, beatsNow: freshProject.doc.beats.length, beatsGrew: progressed, targetBeats, durationShort, maxChunks: chunkBudget })) {
            chunksUsed++;
            g.project = freshProject;
            g.transactionId = state().beginAgentStageStream() ?? g.transactionId;
            g.signature = JSON.stringify(freshProject.doc);
            image = undefined;
            const remainingSec = targetDuration ? Math.max(1, Math.round(targetDuration - freshTotalSec)) : 0;
            inspection = chunkCommit && targetDuration
              ? `Chunk committed: the film is ${freshTotalSec.toFixed(1)}s of the requested ${targetDuration}s across ${freshProject.doc.beats.length} beat(s), with about ${remainingSec}s still to build. Emit ONLY the next beat now via createBeat with a fresh ID (2–30s, sized from the remaining ${remainingSec}s), continuing the same film: same palette, background world and illustration style, its own grouped illustration, dealt motion and narration only if this film is narrated. Do not repeat or rebuild earlier beats.`
              : `Chunk committed (${freshProject.doc.beats.length} beat(s) so far of about ${targetBeats}). Emit ONLY the next beat now (beat ${freshProject.doc.beats.length + 1}) via createBeat with a fresh ID, continuing the same film: same palette, background world and illustration style, its own grouped illustration, dealt motion and narration only if this film is narrated. Do not repeat or rebuild earlier beats.`;
            if (current(g)) continue;
          }
          return;
        }
        if (mode === 'build') { const message = 'The provider did not return a complete build action. The approved storyboard and document were preserved.'; log(g, outcome, system, 'build', { status: 'rejected', message }); fail(g, message, text); return; }
        state().cancelAgentStageStream(g.transactionId);
        const rawVisible = sanitizeOwnerText(visibleConversationReply(outcome.rawText, isTechnicalExplanationRequest(g.prompt))).trim();
        const safeReply = rawVisible || conversationalFallbackReply(outcome.rawText ?? '');
        state().updateRailCard(g.replyId, {
          text: `${safeReply}\n\nNo document changes were applied.`,
          openUiCode: '',
        });
        log(g, outcome, system, 'patch', { status: 'reply', message: rawVisible ? 'Conversation only; document unchanged.' : 'Conversation only; provider payload carried no conversational text — clean fallback shown.' }, undefined, snapshot);
        return;
      }
      if (committedChunks) { state().updateRailCard(g.replyId, { text: `Build paused after ${state().activeProject?.doc.beats.length ?? 0} beat(s) (request budget reached). Press Play in Build to keep building — nothing is lost.`, openUiCode: '', cardState: 'pending' }); }
      else fail(g, 'The bounded inspection sequence ended without a complete action. No changes were applied.', text);
    } catch (error) { const message = error instanceof Error ? error.message : 'Generation failed safely.'; if (g.lastAttempt) log(g, g.lastAttempt.outcome, g.lastAttempt.system, mode === 'build' ? 'build' : 'patch', { status: g.controller.signal.aborted ? 'cancelled' : 'rejected', message }, undefined, snapshot); fail(g, message, text); }
    finally { finish(g); }
  };

  // ── Implementation Plan (plan-first building) ─────────────────────────────
  // Law: Plan settles everything and builds nothing; the explicit Handover
  // to Build button snapshots the packet and starts the driver, which builds
  // exactly one plan beat per provider turn (beat-scope compile), halting
  // only for plan-change decisions. The app holds the plan.

  const draftPlan = async (text: string, opts?: { image?: string; visualReference?: boolean; revisionNotes?: string; ownerPlanText?: string; basePlan?: ImplementationPlan; displayPrompt?: string; scopedBeatN?: number | null }): Promise<ImplementationPlan | null> => {
    if (!canStream) { state().appendRailMessage('user', text); state().appendRailMessage('agent', 'Configure a provider and model so I can draft the plan. Nothing was built.'); return null; }
    if (opts?.visualReference && (!opts.image || !vision())) { state().appendRailMessage('agent', cloneVisionGateMessage(visionCapability(), state().byok.model)); return null; }
    const visualConfig = opts?.visualReference ? { ...state().byok } : null;
    const visualOverride = visualConfig ? { byok: visualConfig, discoveredModel: state().byokProfiles[visualConfig.providerId]?.discoveredModels.find((model) => model.id === visualConfig.model) } : undefined;
    const visualConnectionChanged = () => {
      if (!visualConfig) return false;
      const live = state().byok;
      return live.providerId !== visualConfig.providerId || live.model !== visualConfig.model || live.baseUrl !== visualConfig.baseUrl || live.apiKey !== visualConfig.apiKey || (live.visionPreference === 'disabled') !== (visualConfig.visionPreference === 'disabled');
    };
    const projectNow = state().activeProject;
    if (!opts?.basePlan && !opts?.revisionNotes && !opts?.visualReference && projectNow) {
      const requested = resolveNamedSkillRequest(text);
      if (requested.skill && projectNow.doc.tasteSkillId !== requested.skill.id) {
        if (projectNow.doc.tasteSkillId && projectNow.doc.beats.some((beat) => beat.layers.length)) {
          state().appendRailMessage('user', text); state().appendRailMessage('agent', `This project already uses another Skill and has artwork. Open Skills / Taste to explicitly switch to ${requested.skill.name} before drafting.`); return null;
        }
        state().mutateDoc('apply_taste_skill', `Applied Taste Skill "${requested.skill.name}" from Plan`, (doc) => applyTasteSkillToDoc(doc, requested.skill!));
      } else if (requested.name && !requested.skill) {
        state().appendRailMessage('user', text); state().appendRailMessage('agent', `I could not find the Skill "${requested.name}" in My Library. Import it in Marketplace or choose a registered Skill before I draft; I will not substitute a generic style.`); return null;
      }
    }
    if (!opts?.basePlan && projectNow && /\b(?:create|build|draft|plan|make|generate)\b[^.!?]{0,75}\b(?:film|video|project|explainer|reel|animation)\b/i.test(text)) { const aspect = aspectFromOrientationText(text); if (aspect) state().setProjectAspectRatio(aspect); }
    const live = state().activeProject;
    if (live) {
      const active = live.doc.tasteSkillId ? getSkillById(live.doc.tasteSkillId) : undefined;
      if (!live.creativeBrief || active && live.creativeBrief.skillPackId !== active.id) {
        try { const fresh = draftCreativeBrief(live.doc, text, live.id); state().setCreativeBrief({ ...fresh, subject: live.creativeBrief?.subject ?? fresh.subject }); } catch { /* brief is advisory; never block a turn */ }
      }
    }
    const g = begin(opts?.displayPrompt ?? text);
    g.phase = 'storyboard';
    try {
      const system = buildStoryboardSystemPrompt({ aspectRatio: g.project.doc.format.aspectRatio, renderMode: g.project.doc.renderMode, durationDirective: buildDurationPacingContract(parseRequestedFilmDurationSec(text)), skillPack: g.project.doc.tasteSkillId && getSkillById(g.project.doc.tasteSkillId) ? buildSkillPromptPack(getSkillById(g.project.doc.tasteSkillId)!) : undefined, previousSummary: opts?.basePlan ? formatPlanForPrompt(opts.basePlan, 0) : undefined });
      const instruction = opts?.ownerPlanText
        ? buildPlanStructureInstruction(opts.ownerPlanText)
        : opts?.revisionNotes
          ? `Revise the current Implementation Plan using the owner's notes. Return the COMPLETE revised StoryboardBlueprint. Change only what the notes ask for; preserve the intent of beats already built. Do not build anything — this turn only revises the plan.\n\nCURRENT PLAN:\n${formatPlanForPrompt(opts.basePlan!, 0)}\n\nOWNER NOTES: ${opts.revisionNotes}`
          : `Draft the Implementation Plan for this request: a StoryboardBlueprint whose beats each carry a headline, a narration line, and specific what-moves-and-camera direction (artwork construction, composition, choreography). Include the film's one-sentence promise and its sound plan. Do NOT build anything — this turn only plans. Never build from chat; direct handover requests to the Agreements drawer button ("Handover to Build").\n\nOwner request: ${text}`;

      let outcome = await request(g, system, instruction, opts?.image, true, visualOverride ?? roleRoute('planner'));
      // A provider that sends nothing within the first-progress budget gets one more attempt. The first attempt is logged.
      if (!outcome.ok && (outcome.error?.code === 'first_progress_timeout' && outcome.streamChunks === 0 || isProviderCapacityFailure(outcome)) && !outcome.aborted && current(g) && !visualConnectionChanged()) {
        if (isProviderCapacityFailure(outcome)) { await new Promise<void>((resolve) => { const timer = window.setTimeout(resolve, PROVIDER_CAPACITY_BACKOFF_MS); g.controller.signal.addEventListener('abort', () => { window.clearTimeout(timer); resolve(); }, { once: true }); }); if (!current(g) || g.controller.signal.aborted) return null; }
        log(g, outcome, system, 'storyboard', { status: 'failed', message: 'The provider sent nothing in time. Trying the plan once more.' });

        outcome = await request(g, system, instruction, opts?.image, true, visualOverride ?? roleRoute('planner'));
      }
      if (visualConnectionChanged() && current(g)) {
        log(g, outcome, system, 'storyboard', { status: 'failed', message: 'The owner changed provider/model/connection or disabled image input during visual reference planning.' });
        fail(g, 'Visual cloning stopped: the selected provider, model, or connection changed. Nothing was saved. Choose Clone a video again to confirm the new model.');
        return null;
      }
      if (!outcome.ok || !current(g)) {
        log(g, outcome, system, 'storyboard', { status: outcome.aborted ? 'cancelled' : 'failed', message: 'Plan drafting turn failed at the provider.' });
        if (opts?.visualReference && (outcome.error?.code === 'vision_not_supported' || isVisionInputRejection({ status: outcome.httpStatus, code: outcome.error?.code, bodyText: outcome.error?.message }))) {
          if (visualConfig && isVisionInputRejection({ status: outcome.httpStatus, code: outcome.error?.code, bodyText: outcome.error?.message })) markEndpointTextOnly(visualConfig.providerId, visualConfig.model, visualConfig.baseUrl);
          fail(g, 'The provider rejected image input for this model. Visual cloning stopped; choose a model with an eye icon in BYOK Vault. No text-only clone was attempted.');
          return null;
        }
        fail(g, outcome.aborted || g.controller.signal.aborted ? 'Stopped while drafting the plan. Nothing was built.' : opts?.visualReference ? 'The provider did not return a visual reference plan. Nothing was saved or built. Select Clone a video again to retry with the same model, or choose another vision model.' : 'The provider did not return a plan. Nothing was built, and your provider/model was not changed. Press Retry to try again with the same model.', opts?.visualReference ? '' : text);
        return null;
      }
      if (visualConfig) {
        if (isVisionUnavailableReply(outcome.rawText) || isVisionInputRejection({ bodyText: outcome.rawText })) {
          log(g, outcome, system, 'storyboard', { status: 'failed', message: 'The provider said it could not see the attached reference; no text-only fallback was attempted.' });
          if (isVisionInputRejection({ bodyText: outcome.rawText })) markEndpointTextOnly(visualConfig.providerId, visualConfig.model, visualConfig.baseUrl);
          fail(g, 'The provider said it could not see the attached reference. Visual cloning stopped; no text-only plan was saved. Choose a model with an eye icon or click Refresh in BYOK Vault.');
          return null;
        }
      }
      const parsed = parseCoDirectorStream(outcome.rawText);
      let plan: ImplementationPlan;
      try {
        plan = planFromStoryboardCode(parsed.openUiCode || outcome.rawText, { sourcePrompt: opts?.ownerPlanText ? 'Owner-pasted plan' : text, source: opts?.ownerPlanText ? 'owner-paste' : 'agent', skill: g.project.doc.tasteSkillId ? getSkillById(g.project.doc.tasteSkillId) : undefined, dimensionProfile: g.project.doc.dimensionProfile, threeDMode: g.project.doc.threeDMode });
      } catch (error) {
        log(g, outcome, system, 'storyboard', { status: 'rejected', message: error instanceof Error ? error.message : 'Invalid plan draft.' });
        fail(g, 'The plan draft did not come back complete, so nothing was saved and nothing was built. Try again.', opts?.visualReference ? '' : text);
        return null;
      }
      if (opts?.basePlan) {
        const revisionResult = applyRevisionPreservingProgress(opts.basePlan, plan, opts.scopedBeatN);
        plan = revisionResult.plan;
        if (revisionResult.revertedCount > 0) {
          state().appendRailMessage('agent', `Scoped revision: ${revisionResult.revertedCount} beat(s) outside the scoped range were reverted to their previous state. Only beat ${opts.scopedBeatN} was revised.`);
        }
        if (revisionResult.countChanged) {
          state().appendRailMessage('agent', 'Scoped revision: the beat count changed — the previous plan structure was kept. Only the scoped beat was revised.');
        }
      }
      state().setImplementationPlan(plan, { summary: opts?.basePlan ? `Implementation plan revised: ${plan.title} (${plan.beats.length} beats).` : `Implementation plan drafted: ${plan.title} (${plan.beats.length} beats).`, source: opts?.ownerPlanText ? 'user' : 'agent' });
      // AI title as Plan setup: a still-Untitled project takes the plan's
      // AI-proposed title immediately (setup, not building); the owner can
      // rename it in the Plan setup area or by chat revision.
      const freshProject = state().activeProject;
      if (freshProject && /untitled/i.test(freshProject.doc.title) && plan.title && !/untitled/i.test(plan.title)) {
        state().mutateDoc('ai_project_title', `Project titled "${plan.title}" from the drafted plan`, (doc) => ({ ...doc, title: plan.title }));
      }
      // Subject backfill: an empty brief subject takes the drafted plan's
      // concept (promise, else title, else first beat) — never chat text.
      const briefNow = state().activeProject?.creativeBrief;
      if (briefNow && !briefNow.subject.trim()) {
        const subject = (plan.promise || plan.title || plan.beats[0]?.idea || '').trim().slice(0, 160);
        if (subject) state().setCreativeBrief({ ...briefNow, subject });
      }
      if (opts?.basePlan) state().setProjectBlueprint({ approved: false, shotsSummary: planSummaryText(plan) });
      log(g, outcome, system, 'storyboard', { status: 'proposal', message: 'Implementation plan drafted; awaiting owner approval. Nothing built.' });
      state().cancelAgentStageStream(g.transactionId);
      state().updateRailCard(g.replyId, { text: opts?.basePlan ? 'Plan updated — review it in Agreements.' : 'Plan drafted — review it in Agreements.', openUiCode: '' });
      return plan;
    } catch (error) { fail(g, error instanceof Error ? error.message : 'Plan drafting failed safely. Nothing was built.', opts?.visualReference ? '' : text); return null; }
    finally { finish(g); }
  };

  const pausePlanForBeat = (n: number, beatStatus: 'pending' | 'needs-change', summary: string) => {
    const plan = state().activeProject?.implementationPlan;
    if (!plan) return;
    const target = plan.beats.find((beat) => beat.n === n);
    const scoped = withBeatStatus(plan, n, beatStatus);
    state().setImplementationPlan({ ...withPlanStatus(scoped, 'paused'), ...(beatStatus === 'needs-change' && target?.beatId ? { needsChangeBeatId: target.beatId } : {}) }, { summary });
  };

  /**
   * Smart 429 quota guard (proposal 0.5.4): a DAILY RPD/billing quota
   * exhaustion halts the queue immediately — committed beats are preserved,
   * no doomed Beat N+1 request is ever fired, and the owner gets the exact
   * provider reason + reset window + a 1-tap switch-provider path.
   */
  const haltForDailyQuota = (g: Generation, reason: string, outcome?: StreamOpenUIOutcome): 'halted' => {
    const project = state().activeProject;
    const plan = project?.implementationPlan;
    const savedBeats = plan ? plan.beats.filter((beat) => beat.status === 'done').length : 0;
    if (outcome) {
      g.spend = addSpend(g.spend ?? emptyBuildSpend(), { promptTokens: outcome.promptTokens, completionTokens: outcome.completionTokens, cachedTokens: outcome.cachedPromptTokens });
      log(g, outcome, g.lastAttempt?.system ?? '', 'build', { status: 'failed', message: `Daily quota halt: ${reason}` });
    }
    if (plan) state().setImplementationPlan(withPlanStatus(plan, 'paused'), { summary: `Build halted: ${reason}`, source: 'system' });
    state().setLastStopReason(reason);
    state().setAgentActivity({ kind: 'needs-decision' });
    const secondary = state().secondaryProviderId;
    const secondaryNote = secondary && secondary !== state().byok.providerId ? ` A Quota-resume provider is configured (${secondary}): switch to it in Settings → BYOK Vault, then Resume from the next pending beat — the app never switches providers on its own.` : '';
    state().appendRailMessage(
      'agent',
      `${reason}${outcome ? ` · ${formatLiveSpend(g.spend ?? emptyBuildSpend(), estimateBuildSpend({ beatCount: plan?.beats.length ?? 1, mode: state().quotaBuildMode, visionCritic: state().visionCriticEnabled }).requests)}` : ''} ${savedBeats} beat${savedBeats === 1 ? '' : 's'} saved — nothing half-built was lost. The queue is stopped, so no further requests will fire until quota resets.${secondaryNote} Open BYOK Vault to switch provider/model and resume from the next pending beat, or resume after the provider's quota window resets.`,
    );
    if (state().activeProject?.studioMode === 'build') state().setProjectStudioMode('plan', { requestUi: true });
    return 'halted';
  };

  /**
   * Phase 3 boundary pause: consume a pending pause request at a beat
   * boundary only (never abort in-flight work). Clears the flag, persists
   * 'paused', reports paused activity — no stop reason, no failure card.
   * Returns true when the driver must return cleanly.
   */
  const consumePauseAtBoundary = (): boolean => {
    if (!state().buildPauseRequested) return false;
    state().setBuildPauseRequested(false);
    const livePlan = state().activeProject?.implementationPlan;
    if (livePlan && livePlan.status === 'building') {
      state().setImplementationPlan(withPlanStatus(livePlan, 'paused'), { summary: 'Build paused at beat boundary.', source: 'user' });
    }
    state().setAgentActivity({ kind: 'paused' });
    return true;
  };

  /**
   * Phase 3 queue consumption at a beat boundary (BEFORE the next beat
   * request, AFTER the pause check — the queue persists while paused).
   * Cat4 halts the driver without starting the beat or clearing the queue;
   * otherwise cat2/cat3 drain oldest-first (cap ~4000 chars) into the next
   * beat's instruction, and a cat3 tagged with the just-completed beat flags
   * that beat needs-change (no rebuild now).
   */
  const consumeQueueAtBoundary = (justCompletedBeatN: number | null): { notes: string } | { halted: true } => {
    const concerns = state().activeProject?.pendingPlanConcerns ?? [];
    if (!concerns.length) return { notes: '' };
    const cat4 = concerns.filter((concern) => concern.category === 'cat4');
    if (cat4.length) {
      const plan = state().activeProject?.implementationPlan;
      if (plan) {
        const tagged = new Set(cat4.map((concern) => concern.beatN).filter((beatN): beatN is number => beatN != null));
        const beats = plan.beats.map((beat) => (tagged.has(beat.n) ? { ...beat, status: 'needs-change' as const } : beat));
        // 'needs-change' is beat-level; the plan itself parks at 'paused'
        // (enum-checked so a future plan-level value would be honored).
        const parked = implementationPlanStatusSchema.safeParse('needs-change').success ? 'needs-change' : 'paused';
        state().setImplementationPlan({ ...plan, beats, status: parked as typeof plan.status, updatedAt: Date.now() }, { summary: 'Plan change requested during build — parked for owner review.' });
      }
      state().setAgentActivity({ kind: 'needs-decision' });
      state().setLastStopReason('Plan change requested during build — review in Plan and re-hand over.');
      state().appendRailCard({
        role: 'card',
        text: `Plan changes requested during the build (building is parked — nothing else will build until you review):\n${cat4.map((concern) => `- ${concern.beatN != null ? `[beat ${concern.beatN}] ` : ''}${concern.text}`).join('\n')}`,
        openUiCode: '',
        cardKind: 'direction',
        cardState: 'pending',
      });
      // A parked build returns to Plan where the halt card is visible.
      if (state().activeProject?.studioMode === 'build') state().setProjectStudioMode('plan', { requestUi: true });
      return { halted: true };
    }
    const drainable = concerns.filter((concern) => concern.category === 'cat2' || concern.category === 'cat3');
    if (!drainable.length) return { notes: '' };
    const lines: string[] = [];
    let chars = 0;
    const drainedIds: string[] = [];
    for (const concern of drainable) {
      if (concern.category === 'cat3' && concern.beatN != null && concern.beatN === justCompletedBeatN) {
        const plan = state().activeProject?.implementationPlan;
        if (plan && plan.beats.some((beat) => beat.n === concern.beatN)) {
          state().setImplementationPlan(markBeatNeedsChange(plan, concern.beatN), { summary: `Beat ${concern.beatN} flagged needs-change from a queued owner note.` });
        }
      }
      const line = `- ${concern.beatN != null ? `[beat ${concern.beatN}] ` : ''}${concern.text}`;
      if (chars + line.length > 4000) break;
      chars += line.length;
      lines.push(line);
      if (concern.id) drainedIds.push(concern.id);
    }
    if (drainedIds.length) state().clearPlanConcernsByIds(drainedIds);
    if (!lines.length) return { notes: '' };
    return { notes: `\n\nOwner notes queued during build (apply where relevant; do not rebuild finished beats):\n${lines.join('\n')}` };
  };

  /** Build exactly one plan beat (with same-beat corrections). Assumes the caller owns the Generation lifecycle message-wise. Queue notes are assembled once per beat by the driver (drain once per beat, not per retry). */
  const buildOnePlanBeat = async (g: Generation, n: number, queueNotes = ''): Promise<'committed' | 'halted'> => {
    const planAtStart = state().activeProject!.implementationPlan!;
    const beat = planAtStart.beats.find((item) => item.n === n)!;
    state().setImplementationPlan(markBeatBuilding(planAtStart, n), { summary: `Building beat ${n} of ${planAtStart.beats.length}: ${beat.title}.` });
    // Phase 2.5: truthful activity — the Build card reads beat N of M from here.
    state().setAgentActivity({ kind: 'building', beatN: n, beatM: planAtStart.beats.length, label: `Preparing beat ${n}: ${beat.title}`, phase: 'checking' });
    g.phase = 'build';
    buildBeatRef.current = n;
    const docBeatId = beat.beatId ?? state().activeProject!.doc.beats.find((item) => item.id === `beat-${n}`)?.id ?? state().activeProject!.doc.beats[n - 1]?.id;
    const rebuilding = Boolean(docBeatId && planBeatReplacementRequested(planAtStart, n, docBeatId) && state().activeProject!.doc.beats.find((item) => item.id === docBeatId)?.layers.length);
    const targetInstruction = rebuilding ? ` This is an owner-approved atomic rebuild of existing beat ${n}; return beat.replaceLayers:true and a complete layer array. Do not merge old artwork.` : docBeatId && state().activeProject!.doc.beats.find((item) => item.id === docBeatId)?.layers.length ? ` Existing artwork on beat ${n} is preserved. Upsert by exact layer ID; do not replace unmentioned artwork unless explicitly requested.` : '';
    if (docBeatId) state().selectBeat(docBeatId);

    let inspection = '';
    for (let round = 0; round < 3; round++) {
      if (!current(g)) throw new Error('Generation was cancelled.');
      // Pause honored between correction rounds too — a boundary, never mid-request.
      if (round > 0 && state().buildPauseRequested && consumePauseAtBoundary()) return 'halted';
      const freshProject = state().activeProject!;
      const livePlan = freshProject.implementationPlan ?? planAtStart;
      const skill = freshProject.doc.tasteSkillId ? getSkillById(freshProject.doc.tasteSkillId) : undefined;
      const promptCacheBlocks = buildStaticBuildContext(skill);
      const system = promptCacheBlocks.map((block) => block.text).join('\n\n');
      const model = enrichDiscoveredModel(state().byok.providerId, state().byokProfiles[state().byok.providerId]?.discoveredModels.find((item) => item.id === state().byok.model) ?? { id: state().byok.model, label: state().byok.model });
      const instruction = buildBeatUserContext({ doc: freshProject.doc, plan: livePlan, beat, tier: contextTier(model), targetId: docBeatId, queueNotes, inspection: `${inspection}${targetInstruction}` });
      let outcome = await request(g, system, instruction, undefined, true, roleRoute('builder'), promptCacheBlocks);
      // OpenCode SessionRetry for plan beats: automatically retry transient 429/5xx/timeouts
      // AND zero-chunk reasoning-budget burns (finish: length, chunks: 0) before halting.
      for (let retryAttempt = 1; retryAttempt <= 2; retryAttempt++) {
        if (outcome.ok || outcome.aborted || !current(g)) break;
        // Daily RPD/billing quota never clears on backoff — never burn a doomed retry.
        if (isDailyQuotaFailure({ httpStatus: outcome.httpStatus, error: outcome.error })) break;
        if (isProviderCapacityFailure(outcome) && retryAttempt > 1) break;
        const invisibleBurn = outcome.error?.code === 'output_truncated' && outcome.streamChunks === 0 && !(outcome.rawText ?? '').trim();
        const zeroOutputTransient =
          (outcome.retryable || outcome.error?.code === 'first_progress_timeout' || outcome.error?.code === 'idle_timeout') &&
          outcome.streamChunks === 0;
        if (!invisibleBurn && !zeroOutputTransient) break;
        const delayMs = isProviderCapacityFailure(outcome) ? PROVIDER_CAPACITY_BACKOFF_MS : invisibleBurn ? 1200 : Math.min(8000, computeRetryDelayMs(retryAttempt, outcome.retryAfterMs));
        const delaySec = Math.max(1, Math.round(delayMs / 1000));
        log(g, outcome, system, 'build', {
          status: 'failed',
          message: invisibleBurn
            ? `Beat ${n}: model burned its reasoning budget with 0 visible output; retrying directly (attempt ${retryAttempt + 1}/3).`
            : `Beat ${n}: transient provider issue (${outcome.error?.code ?? 'timeout'}); retrying in ${delaySec}s (attempt ${retryAttempt + 1}/3).`,
        }, undefined, undefined, true);
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, delayMs);
          g.controller.signal.addEventListener('abort', () => { window.clearTimeout(timer); resolve(); }, { once: true });
        });
        if (!current(g) || g.controller.signal.aborted) break;
        const retryInstruction = invisibleBurn
          ? `${instruction}\n\nIMPORTANT: Your previous attempt exhausted its token limit before printing any visible output. Keep internal reasoning very brief and immediately emit native beat JSON for beat ${n} only.`
          : instruction;
        outcome = await request(g, system, retryInstruction, undefined, true, roleRoute('builder'), promptCacheBlocks);
      }
      // Smart 429: daily quota exhausted → halt the queue NOW (Beat N+1 never fires).
      if (!outcome.ok && !outcome.aborted && current(g)) {
        const dailyReason = isDailyQuotaFailure({ httpStatus: outcome.httpStatus, error: outcome.error });
        if (dailyReason) return haltForDailyQuota(g, dailyReason, outcome);
      }
      let compiled: ReturnType<typeof compileOpenUILangToDoc> | undefined;
      let salvagedNote = '';
      if (outcome.ok && current(g)) {
        const parsed = parseCoDirectorStream(outcome.rawText);
        const native = extractNativeBeat(outcome.rawText);
        if (parsed.replyText.trim() && !native) g.replyText = parsed.replyText;
        if (native) {
          compiled = compileNativeBeat(outcome.rawText, { baseDoc: freshProject.doc, targetId: docBeatId, beatIndex: n - 1, assetLibrary: freshProject.assetLibrary, planBeat: beat, nextPlanBeat: livePlan.beats.find((item) => item.n === n + 1), rebuild: rebuilding }) ?? undefined;
        } else if (!parsed.validationError && !parsed.inCodeBlock && (parsed.actionKind !== 'stage' || !parsed.openUiCode)) {
          // Plan-change protocol: the model says this beat cannot be built as
          // planned. Halt in BOTH modes; only the owner can change the plan.
          log(g, outcome, system, 'build', { status: 'reply', message: `Beat ${n}: model reported the plan needs a change; halted for the owner.` });
          pausePlanForBeat(n, 'needs-change', `Beat ${n} needs a plan decision: ${beat.title}.`);
          state().cancelAgentStageStream(g.transactionId);
          state().updateRailCard(g.replyId, { text: sanitizeOwnerText(`${parsed.replyText?.trim() || `Beat ${n} can't be built exactly as planned.`}\n\nBuilding has halted, because only you can change the plan. Review the plan panel: revise the plan, or keep the plan and retry this beat. Nothing else will build until you decide.`), openUiCode: '', cardState: 'notes_requested' });
          // Phase 2.5: plan-change halt needs an owner decision (no fail() on this path).
          state().setAgentActivity({ kind: 'needs-decision' });
          return 'halted';
        }
        if (!native && !parsed.validationError && !parsed.inCodeBlock && parsed.openUiCode) {
          compiled = compileOpenUILangToDoc({ rawModelOutput: parsed.openUiCode, baseDoc: freshProject.doc, isPatch: true, assetLibrary: freshProject.assetLibrary, beatScope: { currentBeatId: docBeatId, allowCreateBeat: !docBeatId, beatIndex: n - 1 } });
        } else if (!native && !compiled && round < 2) {
          log(g, outcome, system, 'build', { status: 'rejected', message: `Beat ${n}: incomplete action block.` });
          inspection = `Your previous response for beat ${n} was incomplete. Emit ONE complete native JSON beat object for beat ${n} only.`;

          continue;
        }
      } else if (!outcome.ok && !outcome.aborted && outcome.rawText && outcome.rawText.trim().length > 40 && current(g)) {
        // Truncated mid-beat: salvage whatever complete scoped work exists.
        const partial = parseCoDirectorStream(outcome.rawText);
        if (partial.openUiCode || extractNativeBeat(outcome.rawText)) {
          try { compiled = compileNativeBeat(outcome.rawText, { baseDoc: freshProject.doc, targetId: docBeatId, beatIndex: n - 1, assetLibrary: freshProject.assetLibrary, planBeat: beat, nextPlanBeat: livePlan.beats.find((item) => item.n === n + 1), rebuild: rebuilding }) ?? (partial.openUiCode ? compileOpenUILangToDoc({ rawModelOutput: partial.openUiCode, baseDoc: freshProject.doc, isPatch: true, assetLibrary: freshProject.assetLibrary, beatScope: { currentBeatId: docBeatId, allowCreateBeat: !docBeatId, beatIndex: n - 1 } }) : undefined); } catch { compiled = undefined; }
          if (compiled?.ok) salvagedNote = 'Part of that reply was cut off; I kept the finished part.';
        }
      }
      if (!current(g, false)) return 'halted';
      if (!outcome.ok && !compiled?.ok) {
        log(g, outcome, system, 'build', { status: outcome.aborted ? 'cancelled' : 'failed', message: `Plan beat ${n} failed at the provider.` });
        pausePlanForBeat(n, 'pending', `Beat ${n} build stopped (provider). Plan paused.`);
        fail(g, outcome.aborted || g.controller.signal.aborted ? `Stopped during beat ${n}. The plan is paused — Retry resumes this beat with the same model.` : isProviderCapacityFailure(outcome) ? `503: the provider is temporarily overloaded on beat ${n}. Nothing was applied. Use Switch provider & retry, or retry with the same model.` : `The provider did not complete beat ${n}. Nothing was applied, and your provider/model was not changed. Retry uses the same model; switch providers only in provider settings if you want to.`, '', { buildBeatN: n });
        return 'halted';
      }
      if (!compiled?.ok || !compiled.doc) {
        const reason = compiled?.telemetry.rejectedOps.join('; ') || compiled?.telemetry.syntaxWarnings.join('; ') || 'Invalid action.';
        log(g, outcome, system, 'build', { status: 'rejected', message: `Plan beat ${n} rejected: ${reason}` }, compiled);
        if (round < 2 && current(g)) {
          inspection = `Your previous native beat JSON for beat ${n} was rejected and NOTHING was applied. Reason: ${reason}\nRe-emit ONLY beat ${n}, complete and valid: paints are objects {"kind":"solid","color":"#RRGGBB"}; widthPct 0.5..96; vertical size is heightScale 0.1..3 (multiplier of native height) — heightPct does NOT exist; convert any % height you planned via heightScale ≈ (heightPct/widthPct) x (stageH/stageW), clamped 0.1..3; beat role hook|premise|mechanism|rule|consequence|cta; target only beat ${n}${docBeatId ? ` ("${docBeatId}")` : ' via createBeat with a fresh ID'}.`;

          continue;
        }
        pausePlanForBeat(n, 'pending', `Beat ${n} could not be built after corrections. Plan paused.`);
        fail(g, `Beat ${n} could not be built after corrections, so the plan is paused with nothing half-applied. Retry this beat, or revise the plan.`, '', { buildBeatN: n });
        return 'halted';
      }
      // Only send a beat back for refinement on ACTUAL measured overlaps (max 1 refinement
      // round). Advisory richness notes must never throw away a clean, 0-overlap beat and
      // waste 2+ minutes re-generating it.
      const scopedBeat = (docBeatId ? compiled.doc.beats.find((candidate) => candidate.id === docBeatId) : undefined) ?? compiled.doc.beats[n - 1];
      const timedDoc = compiled.doc;
      state().setAgentActivity({ kind: 'building', beatN: n, beatM: planAtStart.beats.length, label: 'Checking layout and Skill rules…', detail: 'Validating the beat, checking overlaps and contrast before it is applied.', phase: 'checking' });
      const geometry = guardAgentBeatGeometry(timedDoc, scopedBeat?.id);
      const guardedDoc = geometry.doc;
      compiled = { ...compiled, doc: guardedDoc };
      const beatOverlaps = scopedBeat ? analyzeBeatOverlaps(guardedDoc, guardedDoc.beats.find((item) => item.id === scopedBeat.id) ?? scopedBeat) : [];
      if (beatOverlaps.length > 0 && round < 1 && current(g)) {
        const facts = beatOverlaps.slice(0, 6).map((overlap) => `- ${overlap.message}`).join('\n');
        inspection = `Your previous native beat JSON for beat ${n} had layout overlaps:\n${facts}\nRe-emit ONLY beat ${n}, moving artwork or labels so nothing covers or crosses text. Do not rebuild other beats.`;
        log(g, outcome, system, 'build', { status: 'rejected', message: `Plan beat ${n} overlap correction requested: ${beatOverlaps.length} overlap(s).` }, compiled);

        continue;
      }
      // Ahead-of-plan work is set aside by the beat-scope compile; the owner
      // hears only that this beat was built (the plan panel shows the rest).
      const repaired = repairLayoutOverlaps(guardedDoc);
      const result = await apply(g, repaired.doc, `Plan beat ${n}: ${beat.title}`, true, salvagedNote, docBeatId ?? scopedBeat?.id);
      log(g, outcome, system, 'build', { status: result.status, message: result.message, changedFields: result.changedFields, changedLayerIds: result.changedLayerIds }, compiled);
      if (result.status !== 'committed') {
        pausePlanForBeat(n, 'pending', `Beat ${n} was not committed (${result.status}). Plan paused.`);
        return 'halted';
      }
      // Re-base the generation onto the canvas just committed: the commit
      // closed the stream transaction and changed the doc, so every currency
      // check from here must judge the NEW base — otherwise the driver reads
      // its own progress as "the project changed" and silently stops after
      // beat 1 (owner report, Wisp export).
      const committedProject = state().activeProject;
      if (committedProject && committedProject.id === g.project.id) {
        g.project = committedProject;
        g.transactionId = state().beginAgentStageStream() ?? g.transactionId;
        g.signature = JSON.stringify(committedProject.doc);
      }
      const fresh = state().activeProject!;
      const docBeatNow = (docBeatId ? fresh.doc.beats.find((candidate) => candidate.id === docBeatId) : undefined) ?? fresh.doc.beats.find((candidate) => candidate.id === `beat-${n}`) ?? fresh.doc.beats[n - 1];
      const progressed = Boolean(docBeatNow) && (result.changedLayerIds.length > 0 || (docBeatNow?.layers.length ?? 0) > 0);
      if (!progressed && round < 2 && current(g)) {
        inspection = `Your edits produced no visible change on beat ${n} (everything landed outside this beat's scope or was empty). Emit native JSON that builds beat ${n} itself: artwork layers, text and motion on ${docBeatId ? `beat "${docBeatId}"` : 'a fresh createBeat'}.`;

        continue;
      }
      if (!progressed) {
        pausePlanForBeat(n, 'pending', `Beat ${n} produced no change. Plan paused.`);
        fail(g, `Beat ${n} came back empty, so the plan is paused rather than ticking off work that isn't there. Retry this beat, or revise the plan.`, '', { buildBeatN: n });
        return 'halted';
      }
      // v0.13 P0 cutover: the per-beat blind text Judge loop is gone. Visual QA
      // runs once at end-of-film as the Single-Shot Vision Storyboard Critic;
      // here we only report honest live spend in the Build status HUD.
      state().setAgentActivity({ kind: 'building', beatN: n, beatM: planAtStart.beats.length, label: `Beat ${n} committed`, detail: formatLiveSpend(g.spend ?? emptyBuildSpend(), estimateBuildSpend({ beatCount: planAtStart.beats.length, mode: state().quotaBuildMode, visionCritic: state().visionCriticEnabled }).requests), phase: 'applying' });
      return 'committed';
    }
    pausePlanForBeat(n, 'pending', `Beat ${n} exceeded its correction budget. Plan paused.`);
    fail(g, `Beat ${n} could not be completed, so the plan is paused. Retry this beat, or revise the plan.`, '', { buildBeatN: n });
    return 'halted';
  };

  /** Auto-only driver: build sequentially from beat `fromN` to the end — never more than one beat per provider turn, never an owner gate between beats. Pause/queue are consumed only at beat boundaries. */
  const completeBuildVoiceover = async (g: Pick<Generation, 'project'>): Promise<boolean> => {
    const project = state().activeProject; if (!project || project.id !== g.project.id) return false;
    const pending = remainingVoiceoverBeatIds(project.doc); if (!pending.length) return true;
    state().appendRailMessage('agent', 'The film is built. I’m generating the remaining voiceover before it is ready to export.');
    try {
      const merged = await completeRemainingVoiceover({ doc: project.doc, request: async (ids, fixed) => (await requestAllBeatsTtsVoiceover({ doc: project.doc, byok: state().byok, autoSyncTiming: project.doc.audio.voiceAutoSyncEnabled !== false && !project.doc.constraints, fixedBeatIds: fixed, allowBrowserFallback: false, beatIds: [...ids] })).doc, latest: () => { const latest = state().activeProject; return latest?.id === project.id ? latest.doc : undefined; } });
      if (!merged) return false;
      if (merged.appliedCount) state().mutateDoc('build_complete_voiceover', `Generated ${merged.appliedCount} voiceover clip(s) at Build completion`, () => merged.doc, 'system');
      if (merged.overflowedIndices.length) state().appendRailMessage('agent', `Voiceover exceeded fixed beat duration on Beat(s) ${merged.overflowedIndices.join(', ')}; kept other fitting clips.`);
      const remaining = remainingVoiceoverBeatIds(state().activeProject?.doc);
      state().appendRailMessage('agent', remaining.length ? `Voiceover is still pending for ${remaining.length} beat(s); retry synthesis before exporting if you need the voice.` : 'Voiceover is ready to export.');
      return remaining.length === 0;
    } catch (error) { if (state().activeProject?.id === project.id) state().appendRailMessage('agent', `Voiceover is still pending; retry synthesis before exporting. ${error instanceof Error ? error.message : ''}`); return false; }
  };

  /**
   * Batch / Quota-Saver grouping (proposal 0.5.2): the pending beats from
   * `startN`, capped at BUILD_BATCH_SIZE, stopping at the first non-pending
   * gap (needs-change beats stay parked for Re-handover).
   */
  const effectiveBatchSize = (): number => (state().quotaBatchTurbo ? BUILD_BATCH_SIZE_TURBO : BUILD_BATCH_SIZE);
  const collectPendingBatch = (plan: ImplementationPlan, startN: number): number[] => {
    const limit = effectiveBatchSize();
    const out: number[] = [startN];
    for (const row of plan.beats) {
      if (row.n <= startN) continue;
      if (row.status !== 'pending') break;
      out.push(row.n);
      if (out.length >= limit) break;
    }
    return out;
  };

  /**
   * ONE request carries 3–5 plan beats as compact SceneTrees (0.5.2). Valid
   * beats commit atomically in a single apply; only the missing/truncated
   * entries come back — the driver's next pass scopes its request to exactly
   * those beats. Returns the committed beat numbers, `[]` when nothing
   * committed (paused + fail card already raised), or `null` on quota halt.
   */
  const buildBeatBatch = async (g: Generation, ns: number[], queueNotes = ''): Promise<number[] | null> => {
    const planAtStart = state().activeProject!.implementationPlan!;
    const rows = ns.map((n) => planAtStart.beats.find((item) => item.n === n)).filter((row): row is ImplementationPlanBeat => Boolean(row));
    if (rows.length < 2) {
      const single = await buildOnePlanBeat(g, ns[0], queueNotes);
      return single === 'committed' ? [ns[0]] : null;
    }
    const rowList = rows.map((row) => row.n).join(', ');
    state().setImplementationPlan(markBeatBuilding(planAtStart, rows[0].n), { summary: `Batch-building beats ${rowList} of ${planAtStart.beats.length} (Quota-Saver).` });
    state().setAgentActivity({ kind: 'building', beatN: rows[0].n, beatM: planAtStart.beats.length, label: `Batch-building beats ${rowList}`, detail: 'One request builds all beats in this batch.', phase: 'checking' });
    g.phase = 'build';
    buildBeatRef.current = rows[0].n;
    const planned = estimateBuildSpend({ beatCount: planAtStart.beats.length, mode: 'batch', visionCritic: state().visionCriticEnabled });

    const freshProject0 = state().activeProject!;
    const skill0 = freshProject0.doc.tasteSkillId ? getSkillById(freshProject0.doc.tasteSkillId) : undefined;
    const promptCacheBlocks = buildStaticBuildContext(skill0);
    const system = promptCacheBlocks.map((block) => block.text).join('\n\n');
    const model = enrichDiscoveredModel(state().byok.providerId, state().byokProfiles[state().byok.providerId]?.discoveredModels.find((item) => item.id === state().byok.model) ?? { id: state().byok.model, label: state().byok.model });
    const rebuildNs = rows
      .filter((row) => row.beatId && planBeatReplacementRequested(planAtStart, row.n, row.beatId) && (state().activeProject?.doc.beats.find((item) => item.id === row.beatId)?.layers.length ?? 0) > 0)
      .map((row) => row.n);
    const instruction = buildBatchUserContext({ doc: freshProject0.doc, plan: planAtStart, beats: rows, tier: contextTier(model), queueNotes });

    let outcome = await request(g, system, instruction, undefined, true, roleRoute('builder'), promptCacheBlocks);
    for (let retryAttempt = 1; retryAttempt <= 2; retryAttempt++) {
      if (outcome.ok || outcome.aborted || !current(g)) break;
      if (isDailyQuotaFailure({ httpStatus: outcome.httpStatus, error: outcome.error })) break;
      if (isProviderCapacityFailure(outcome) && retryAttempt > 1) break;
      const invisibleBurn = outcome.error?.code === 'output_truncated' && outcome.streamChunks === 0 && !(outcome.rawText ?? '').trim();
      const zeroOutputTransient = (outcome.retryable || outcome.error?.code === 'first_progress_timeout' || outcome.error?.code === 'idle_timeout') && outcome.streamChunks === 0;
      if (!invisibleBurn && !zeroOutputTransient) break;
      const delayMs = isProviderCapacityFailure(outcome) ? PROVIDER_CAPACITY_BACKOFF_MS : invisibleBurn ? 1200 : Math.min(8000, computeRetryDelayMs(retryAttempt, outcome.retryAfterMs));
      log(g, outcome, system, 'build', { status: 'failed', message: `Batch beats ${rowList}: transient provider issue (${outcome.error?.code ?? 'timeout'}); retrying (attempt ${retryAttempt + 1}/3).` }, undefined, undefined, true);
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, delayMs);
        g.controller.signal.addEventListener('abort', () => { window.clearTimeout(timer); resolve(); }, { once: true });
      });
      if (!current(g) || g.controller.signal.aborted) break;
      outcome = await request(g, system, instruction, undefined, true, roleRoute('builder'), promptCacheBlocks);
    }
    if (!outcome.ok) {
      if (!outcome.aborted && current(g)) {
        const dailyReason = isDailyQuotaFailure({ httpStatus: outcome.httpStatus, error: outcome.error });
        if (dailyReason) { haltForDailyQuota(g, dailyReason, outcome); return null; }
      }
      log(g, outcome, system, 'build', { status: outcome.aborted ? 'cancelled' : 'failed', message: `Batch build (beats ${rowList}) failed at the provider (${outcome.error?.code ?? outcome.httpStatus ?? 'no status'}); committed beats stand.` });
      pausePlanForBeat(rows[0].n, 'pending', `Batch (beats ${rowList}) failed at the provider.`);
      fail(g, `The batched build request failed, so the plan is paused with the beats that already exist preserved. Retry the plan, or revise the plan.`, '', { buildBeatN: rows[0].n });
      return [];
    }
    const compiled = compileNativeBeats(outcome.rawText, { baseDoc: state().activeProject!.doc, planBeats: rows, assetLibrary: state().activeProject!.assetLibrary, rebuildNs });
    if (!compiled) {
      log(g, outcome, system, 'build', { status: 'rejected', message: `Batch build (beats ${rowList}) returned no native beats JSON; committed beats stand.` });
      pausePlanForBeat(rows[0].n, 'pending', `Batch (beats ${rowList}) returned no beats JSON.`);
      fail(g, `The provider answered, but not with the batched beats JSON, so nothing was applied and the plan is paused. Retry the plan to request these beats again.`, '', { buildBeatN: rows[0].n });
      return [];
    }
    if (compiled.failed.length) {
      // 4: park the exact validation errors so the NEXT request retries these
      // beats first (with a valid model3d schema snippet when a 3D beat failed).
      scopedRetryRef.current = compiled.failed.map((entry) => ({ n: entry.n, reason: entry.reason }));
      log(g, outcome, system, 'build', { status: 'rejected', message: `Batch partial: committed ${compiled.ok.length}/${rows.length}; scoped retry next for beat(s) ${compiled.failed.map((f) => f.n).join(', ')} — ${compiled.failed.map((f) => `#${f.n} ${f.reason}`).join('; ')}`.slice(0, 4000) });
    } else {
      scopedRetryRef.current = [];
    }
    if (!compiled.ok.length) {
      pausePlanForBeat(rows[0].n, 'pending', `Batch (beats ${rowList}) compiled 0 beats.`);
      fail(g, `None of the batched beats validated, so the plan is paused and existing artwork stands. Retry the plan, or revise the plan.`, '', { buildBeatN: rows[0].n });
      return [];
    }
    const receipt = await apply(g, compiled.doc, `Batch build: beat(s) ${compiled.ok.map((item) => item.n).join(', ')}`, false, `Batch committed ${compiled.ok.length}/${rows.length} beat(s).`);
    log(g, outcome, system, 'build', { status: receipt.status, message: receipt.message, changedLayerIds: receipt.changedLayerIds, changedFields: receipt.changedFields });
    if (receipt.status !== 'committed') {
      if (current(g, false)) {
        pausePlanForBeat(rows[0].n, 'pending', `Batch commit was not applied (${receipt.status}).`);
        fail(g, `The batched beats did not commit (${receipt.message}), so the plan is paused with existing work preserved.`, '', { buildBeatN: rows[0].n });
      }
      return [];
    }
    state().setAgentActivity({ kind: 'building', beatN: rows[0].n, beatM: planAtStart.beats.length, label: `Batch committed ${compiled.ok.length}/${rows.length} beats`, detail: formatLiveSpend(g.spend ?? emptyBuildSpend(), planned.requests), phase: 'applying' });
    return compiled.ok.map((item) => item.n);
  };

  /**
   * Single-Shot Vision Storyboard Critic (proposal 0.5.1/0.5.4): ONE vision
   * call over the whole-film contact sheet → at most 3 beat-scoped fixes,
   * each committed through the schema + geometry RATCHET (a regressing fix
   * rolls back to the original beat). Strictly skipped when the active model
   * has no vision or the owner enabled Fast / Quota-Saver (Skip Critic) —
   * never a blind text-Judge fallback. Returns a short rail note (or '').
   */
  const runEndOfFilmCritic = async (g: Generation, opts?: { force?: boolean }): Promise<string> => {
    if (g.controller.signal.aborted) return '';
    // 5: the deterministic audit can FORCE this pass on (design < 75, missing
    // headline, ≤2 non-chrome layers, detached component labels) — the owner's
    // Skip Critic toggle only silences the discretionary run.
    if (!opts?.force && !state().visionCriticEnabled) return '';
    if (!vision() && !opts?.force) return '';
    const project = state().activeProject;
    if (!project) return '';
    try {
      const sheet = buildStoryboardContactSheet(project.doc, { aspectRatio: project.doc.format.aspectRatio });
      const png = await contactSheetToPngDataUrl(sheet.svg);
      if (!png) return '';
      state().setAgentActivity({ kind: 'building', label: 'Reviewing the finished film…', detail: 'Single-shot vision critique of the contact sheet.', phase: 'checking' });
      const skill = project.doc.tasteSkillId ? getSkillById(project.doc.tasteSkillId) : undefined;
      // Role-Based Multi-Model Routing (3.1): the Vision Critic role model is
      // used when configured — and it MUST have vision. A blind role model
      // skips the critic outright; the retired text Judge is never a fallback.
      const criticRoute = roleRoute('visionCritic');
      const criticByok = criticRoute?.byok ?? state().byok;
      if (!visionCapability(criticByok).allowed) return opts?.force ? '' : ' The Vision Critic role model cannot see images — the critic was skipped (a vision request is never sent to a blind model; the text Judge stays retired).';
      g.route = { providerId: criticByok.providerId, model: criticByok.model, role: 'visionCritic' };
      let criticOutcome: StreamOpenUIOutcome | undefined;
      const critic = await runVisionStoryboardCritic({
        doc: project.doc,
        byok: criticByok,
        imageDataUrl: png,
        aspectRatio: project.doc.format.aspectRatio,
        skill,
        sheet,
        signal: g.controller.signal,
        onOutcome: (outcome) => {
          criticOutcome = outcome;
          g.spend = addSpend(g.spend ?? emptyBuildSpend(), { promptTokens: outcome.promptTokens, completionTokens: outcome.completionTokens, cachedTokens: outcome.cachedPromptTokens });
        },
      });
      if (criticOutcome) log(g, criticOutcome, buildCriticSystemPrompt(), 'vision_ref', { status: critic.error ? 'failed' : critic.pass ? 'passed' : 'committed', message: critic.error ? `Vision critic: ${critic.error}` : `Vision critic ${critic.pass ? 'passed' : `returned ${critic.findings.length} finding(s)`}.` });
      if (critic.error || g.controller.signal.aborted) return '';
      const actionable = critic.findings.filter((finding) => finding.beatId && finding.repairDirective).slice(0, 3);
      if (!actionable.length) return critic.pass ? '' : ' The vision critic found nothing actionable to repair.';
      const latest = state().activeProject;
      if (!latest || latest.id !== project.id || !current(g)) return '';
      const wantedIds = new Set(actionable.map((finding) => finding.beatId));
      const planRows = (latest.implementationPlan?.beats ?? []).filter((row) => row.beatId && wantedIds.has(row.beatId));
      if (!planRows.length) return ' The vision critic found issues, but no plan beats matched for repair.';
      const repairSystem = buildStaticBuildContext(skill).map((block) => block.text).join('\n\n');
      const directive = [
        'The end-of-film vision critic found visual defects. Return ONLY {"beats":[…]} with one corrected beat per listed id — prefer a complete sceneTree rewrite of that beat; keep its exact id, role, durationSec and voiceoverLine.',
        ...actionable.map((finding) => `- ${finding.beatId} [${finding.severity}]: ${finding.visualDefect} Fix: ${finding.repairDirective}`),
      ].join('\n');
      const repairOutcome = await request(g, repairSystem, directive, undefined, true, roleRoute('builder'), undefined, 0.2);
      if (!repairOutcome.ok) {
        if (!repairOutcome.aborted && current(g)) {
          const dailyReason = isDailyQuotaFailure({ httpStatus: repairOutcome.httpStatus, error: repairOutcome.error });
          if (dailyReason) { haltForDailyQuota(g, dailyReason, repairOutcome); return ' The vision critic requested repairs, but daily quota halted the queue before they could run.'; }
        }
        log(g, repairOutcome, repairSystem, 'vision_ref', { status: 'failed', message: 'Vision critic repair request failed; the built film stands unchanged.' });
        return ' The vision critic requested repairs, but the repair request failed — the built film stands unchanged.';
      }
      const repaired = compileNativeBeats(repairOutcome.rawText, { baseDoc: latest.doc, planBeats: planRows, assetLibrary: latest.assetLibrary });
      if (!repaired || !repaired.ok.length) {
        log(g, repairOutcome, repairSystem, 'vision_ref', { status: 'rejected', message: 'Vision critic repair returned no usable beats; the built film stands unchanged.' });
        return ' The vision critic requested repairs, but no repair beat validated — the built film stands unchanged.';
      }
      // Ratchet gate per repaired beat: a fix that regresses geometry QA rolls
      // back to the original beat (proposal: replaceBeatAtomic + Ratchet).
      const aspectRatio = latest.doc.format.aspectRatio;
      let ratcheted = latest.doc;
      const kept: string[] = [];
      const rolledBack: string[] = [];
      for (const ok of repaired.ok) {
        const original = ratcheted.beats.find((beat) => beat.id === ok.id);
        const candidate = repaired.doc.beats.find((beat) => beat.id === ok.id);
        if (!original || !candidate) continue;
        const verdict = replaceBeatAtomic(ratcheted, ok.id, candidate, { baseline: { beat: original, findings: auditBeatGeometry(original, ratcheted, { aspectRatio }) }, aspectRatio });
        if (verdict.ok) { ratcheted = verdict.doc; kept.push(ok.id); } else rolledBack.push(ok.id);
      }
      if (!kept.length) {
        log(g, repairOutcome, repairSystem, 'vision_ref', { status: 'rejected', message: 'Every vision-critic repair was rolled back by the quality ratchet; the built film stands unchanged.' });
        return ' The vision critic suggested fixes, but the quality ratchet rolled them all back — the built film stands unchanged.';
      }
      const receipt = await apply(g, ratcheted, `Vision critic repair: ${kept.join(', ')}`, false, `Vision critic repaired ${kept.length} beat(s)${rolledBack.length ? `; rolled back ${rolledBack.length}` : ''}.`);
      log(g, repairOutcome, repairSystem, 'vision_ref', { status: receipt.status, message: `Vision critic repair: ${receipt.message}`, changedLayerIds: receipt.changedLayerIds });
      if (receipt.status !== 'committed') return ' The vision critic repairs did not commit — the built film stands unchanged.';
      return ` The vision critic reviewed the film and repaired ${kept.length} beat${kept.length === 1 ? '' : 's'}.`;
    } catch {
      return ''; // Critic is advisory — never block film completion.
    }
  };

  /** End-of-film receipt: Skill QA floor → clone contracts → Vision Critic → voiceover → final message + honest Build Spend Summary. */
  const completeBuiltFilm = async (g: Generation, plan: ImplementationPlan): Promise<void> => {
    const fresh = state().activeProject!;
    const flagged = flagUnmetCloneContracts(plan, fresh.doc);
    const finalAudit = fresh.doc.tasteSkillId ? auditDocQuality(fresh.doc, { brief: fresh.creativeBrief }) : undefined;
    // 5: contact sheet → Vision Critic → replaceBeatAtomic is AUTO-ENFORCED
    // whenever the deterministic audit finds a real defect (vision model needed).
    const trigger = visionCriticTrigger(fresh.doc, { brief: fresh.creativeBrief, ...(finalAudit ? { designScore: finalAudit.design.score } : {}) });
    const criticNote = await runEndOfFilmCritic(g, { force: trigger.length > 0 });
    if (finalAudit && finalAudit.qa.score < 85) {
        const weakest = plan.beats.map((beat) => ({ beat, audit: (beat.beatId ? fresh.doc.beats.find((item) => item.id === beat.beatId) : fresh.doc.beats[beat.n - 1]) ? auditBeatQuality(fresh.doc, (beat.beatId ?? fresh.doc.beats[beat.n - 1]?.id)!, fresh.creativeBrief) : undefined })).filter((entry) => entry.audit).sort((a, b) => a.audit!.qa.score - b.audit!.qa.score)[0]?.beat;
        const next = weakest ? { ...markBeatNeedsChange(plan, weakest.n), status: 'paused' as const } : { ...plan, status: 'paused' as const };
        const exact = [formatAuditSummary(finalAudit), ...finalAudit.rejectedOps.map((op) => `Rejected operation: ${op}`), ...finalAudit.overlaps.map((overlap) => overlap.message)].filter(Boolean).join('; ');
        state().setImplementationPlan(next, { summary: exact.slice(0, 4000), source: 'system' });
        state().setLastStopReason(exact.slice(0, 4000));
        state().appendRailMessage('agent', `The artwork is saved, but final Skill QA is ${finalAudit.qa.score}/100 (target 85). ${weakest ? `Beat ${weakest.n} needs a focused revision before completion; earlier work is preserved.` : 'Review the remaining quality findings before completing the film.'}\n${exact.slice(0, 2000)}`);
        return;
    }
    if (flagged.flagged.length) state().setImplementationPlan(flagged.plan, { summary: 'Clone contract check flagged beat(s) ' + flagged.flagged.join(', ') + '.', source: 'system' });
    const voiceReady = await completeBuildVoiceover(g);
    const spend = g.spend ?? emptyBuildSpend();
    // Honest counts (v0.14.05): never claim "10/10 built" unless the canvas
    // actually holds every plan beat.
    const builtNow = state().activeProject?.doc.beats.length ?? 0;
    const plannedNow = plan.beats.length;
    const builtLine = builtNow >= plannedNow
      ? `\u2713 The film is built \u2014 all ${plannedNow} beats.`
      : `\u2713 ${builtNow} of ${plannedNow} plan beats are on the canvas.`;
    const summary = formatSpendSummary({ builtBeats: builtNow, totalBeats: plannedNow, spend, elapsedMs: Date.now() - (g.spendStartedAt ?? Date.now()) });
    state().appendRailMessage('agent', builtLine + '\n\n' + formatPlanChecklist(flagged.flagged.length ? flagged.plan : plan) + criticNote + '\n\n' + summary + (voiceReady ? '\n\nPlay it from the top, export it, or ask me for edits beat by beat.' : '\n\nThe visual cut is ready; retry the pending voiceover before exporting with narration.'));
  };

  const runPlanDriver = async (fromN: number) => {
    const startProject = state().activeProject;
    if (!startProject?.implementationPlan || generationRef.current) return;
    syncPlanAfterExternalCommit();
    const reconciled0 = state().activeProject?.implementationPlan;
    if (reconciled0 && awaitingBeat(reconciled0)) {
      const ticked = tickAwaitingBeat(reconciled0);
      state().setImplementationPlan(ticked.plan, { summary: 'Legacy review beat ticked done (Auto-only).', source: 'system' });
    }
    const g = begin('Build the handed-over plan: ' + startProject.implementationPlan.title, false);
    g.phase = 'build';
    state().clearLastStopReason();
    let lastBuiltN = fromN;
    let justCompletedN: number | null = null;
    try {
      let n: number | undefined = fromN;
      while (n !== undefined) {
        if (consumePauseAtBoundary()) return;
        const boundary = consumeQueueAtBoundary(justCompletedN);
        if ('halted' in boundary) return;
        justCompletedN = null;
        const liveNow = state().activeProject!.implementationPlan!;
        const liveBeat = liveNow.beats.find((beat) => beat.n === n);
        if (liveBeat?.status === 'done') {
          const nx = nextPendingBeat(liveNow);
          if (!nx) {
            const flagged = beatsNeedingRehandover(liveNow);
            if (flagged.length) {
              // Needs-change beats wait for Re-handover; park, never rebuild silently.
              state().setImplementationPlan(withPlanStatus(liveNow, 'paused'), { summary: 'Build parked: beat(s) ' + flagged.map((b) => b.n).join(', ') + ' need changes.' });
              state().appendRailMessage('agent', 'Built everything else. Beat(s) ' + flagged.map((b) => b.n).join(', ') + ' are flagged needs-change — review in Plan and Re-hand over to rebuild just those.');
              return;
            }
            if (liveNow.status !== 'complete') state().setImplementationPlan(withPlanStatus(liveNow, 'complete'), { summary: 'Implementation plan complete: every beat is on the canvas.' });
            const voiceReady = await completeBuildVoiceover(g);
            const builtNow2 = state().activeProject?.doc.beats.length ?? 0;
            const plannedNow2 = liveNow.beats.length;
            const builtLine2 = builtNow2 >= plannedNow2
              ? `✓ The film is built — all ${plannedNow2} beats.`
              : `✓ ${builtNow2} of ${plannedNow2} plan beats are on the canvas.`;
            state().appendRailMessage('agent', builtLine2 + '\n\n' + formatPlanChecklist(liveNow.status === 'complete' ? liveNow : { ...liveNow, status: 'complete' }) + (voiceReady ? '\n\nPlay it from the top, export it, or ask me for edits beat by beat.' : '\n\nThe visual cut is ready; retry the pending voiceover before exporting with narration.'));
            return;
          }
          n = nx.n;
          continue;
        }
        lastBuiltN = n;
        // Batch / Quota-Saver (0.5.2): default mode carries up to 5 pending
        // SceneTree beats per request; Single-Beat keeps the legacy 1-beat path.
        // 4: rejected beats are re-queued FIRST, carrying their exact validation
        // error (plus a valid model3d schema when a 3D beat was rejected).
        const pendingRetries = scopedRetryRef.current.filter((entry) => liveNow.beats.find((row) => row.n === entry.n)?.status === 'pending');
        scopedRetryRef.current = pendingRetries;
        const retryNotes = pendingRetries.length
          ? `SCOPED RETRY — build these rejected beats BEFORE any new beat; fix the exact error and do not change their ids:\n${pendingRetries.map((entry) => `- beat ${entry.n}: ${entry.reason}`).join('\n')}${pendingRetries.some((entry) => /model3d|3d|assembly|parametric|voxel|primitive/i.test(entry.reason)) ? `\n${MODEL3D_SCHEMA_SNIPPET}` : ''}`
          : '';
        const joinNotes = (base: string) => [base, retryNotes].filter(Boolean).join('\n\n');
        const batchNs = state().quotaBuildMode === 'batch' ? collectPendingBatch(liveNow, n) : [n];
        const builtNs = batchNs.length > 1
          ? await buildBeatBatch(g, batchNs, joinNotes(boundary.notes))
          : (await buildOnePlanBeat(g, n, joinNotes(boundary.notes))) === 'committed' ? [n] : null;
        if (!builtNs?.length) return;
        if (builtNs.length) scopedRetryRef.current = scopedRetryRef.current.filter((entry) => !builtNs.includes(entry.n));
        // Driver liveness is "not stopped, not superseded, same project" —
        // never transaction currency: a beat commit closes the transaction
        // by design, so judging currency here would read every successful
        // beat as a cancellation and halt silently after beat 1.
        if (!current(g, false)) return;
        // Re-base the generation onto the canvas just committed — per batch
        // entry (partial commits are real: valid beats tick done, missing
        // ones stay pending for a strictly scoped follow-up request).
        let advanced: { plan: ImplementationPlan; outcome: 'continue' | 'complete' } | undefined;
        for (const doneN of builtNs) {
          const committedProject = state().activeProject!;
          g.project = committedProject;
          g.transactionId = state().beginAgentStageStream() ?? g.transactionId;
          g.signature = JSON.stringify(committedProject.doc);
          const freshLoop = state().activeProject!;
          const liveLoop = freshLoop.implementationPlan!;
          const planTarget = liveLoop.beats.find((beat) => beat.n === doneN);
          const docBeatNow = (planTarget?.beatId ? freshLoop.doc.beats.find((beat) => beat.id === planTarget.beatId) : undefined) ?? freshLoop.doc.beats.find((beat) => beat.id === `beat-${doneN}`) ?? freshLoop.doc.beats[doneN - 1];
          advanced = advancePlanAfterCommit(liveLoop, doneN, docBeatNow?.id);
          if (advanced.plan !== liveLoop && (planTarget?.status !== 'done' || planTarget.beatId !== docBeatNow?.id)) state().setImplementationPlan(advanced.plan, { summary: 'Beat ' + doneN + ' of ' + liveLoop.beats.length + ' committed: ' + (liveLoop.beats.find((beat) => beat.n === doneN)?.title ?? '') + '.' });
        }
        if (advanced?.outcome === 'complete') {
          await completeBuiltFilm(g, advanced.plan);
          return;
        }
        if (consumePauseAtBoundary()) return;
        justCompletedN = builtNs[builtNs.length - 1];
        const next = nextPendingBeat(advanced!.plan);
        if (!next) {
          const flagged = beatsNeedingRehandover(advanced!.plan);
          if (flagged.length) state().setImplementationPlan(withPlanStatus(advanced!.plan, 'paused'), { summary: 'Build parked: beat(s) ' + flagged.map((b) => b.n).join(', ') + ' need changes.' });
          return;
        }
        n = next.n;
        g.project = state().activeProject!;
        g.transactionId = state().beginAgentStageStream() ?? g.transactionId;
        g.signature = JSON.stringify(g.project.doc);
      }
    } catch (error) {
      const plan = state().activeProject?.implementationPlan;
      if (current(g, false) && plan?.status === 'building') pausePlanForBeat(lastBuiltN, 'pending', 'Plan paused after an interruption.');
      if (current(g, false)) fail(g, error instanceof Error ? error.message : 'The plan build stopped safely. The plan is paused; nothing half-built was applied.', '', { buildBeatN: lastBuiltN });
    } finally {
      const ownsGeneration = (generationRef.current as Generation | null)?.id === g.id;
      finish(g);
      if (!ownsGeneration) return;
      buildBeatRef.current = null;
      const project = state().activeProject;
      const plan = project?.implementationPlan;
      if (plan && project?.id === g.project.id) {
        if (plan.status === 'complete') state().setAgentActivity({ kind: 'complete' });
        else if (plan.status === 'paused' || plan.status === 'rejected' || beatsNeedingRehandover(plan).length) {
          if (state().agentActivity.kind !== 'needs-decision' && state().agentActivity.kind !== 'paused') state().setAgentActivity({ kind: plan.status === 'rejected' || beatsNeedingRehandover(plan).length ? 'needs-decision' : 'paused' });
        } else state().setAgentActivity({ kind: 'idle' });
      }
      const target = project?.implementationPlan?.beats.find((beat) => beat.n === lastBuiltN)?.beatId ?? project?.doc.beats[lastBuiltN - 1]?.id;
      if (project && target) state().selectBeat(target);
    }
  };

  /**
   * Handover to Build — the ONLY building trigger. Snapshots the settled
   * packet {brief, brand, skillId, palette, beats, referenceShots}, parks
   * the plan at awaiting-handover, switches the UI to Build, and starts the
   * driver via advanceAfterHandover. Re-handover rebuilds only needs-change
   * beats; done beats are never rebuilt. Chat wording never calls this.
   */
  /** Proposal 2.1: ONE request → 2–3 compiled Beat-1 studies → owner picks a direction. */
  const startLookDev = async (project: ProjectRecord, plan: ImplementationPlan): Promise<void> => {
    state().setLookDev({ status: 'generating', studies: [] });
    const g = begin('Look-Dev Beat 1', false);
    g.phase = 'storyboard'; // planner role (Role-Based Routing 3.1)
    const skill = project.doc.tasteSkillId ? getSkillById(project.doc.tasteSkillId) : undefined;
    const blocks = buildStaticBuildContext(skill);
    const system = blocks.map((block) => block.text).join('\n\n');
    const beat1Row = plan.beats.find((row) => row.n === 1);
    const briefText = [
      project.creativeBrief?.subject,
      project.creativeBrief?.visualThesis,
      beat1Row?.headline,
      beat1Row?.visualDirection,
      beat1Row?.voiceoverLine,
    ].filter(Boolean).join(' — ');
    const allows3d = project.doc.threeDMode !== '2d-only';
    const count: 2 | 3 = allows3d ? 3 : 2;
    const instruction = buildLookDevUserPrompt({ beat1Brief: briefText || plan.title, count, aspectRatio: project.doc.format.aspectRatio, allows3d });
    const outcome = await request(g, system, instruction, undefined, true, undefined, blocks);
    if (!outcome.ok) {
      log(g, outcome, system, 'storyboard', { status: 'failed', message: 'Look-Dev request failed; Beat 1 will build with the batch instead.' });
      const daily = isDailyQuotaFailure({ httpStatus: outcome.httpStatus, error: outcome.error });
      if (daily && current(g)) { haltForDailyQuota(g, daily, outcome); finish(g); return; }
      state().setLookDev({ status: 'idle', studies: [] });
      if (!outcome.aborted && current(g)) state().appendRailMessage('agent', 'Look-Dev could not reach the provider — skipping the gate and handing over normally (Beat 1 builds with the batch).');
      finish(g);
      if (current(g) === false || !generationRef.current) handoverPlan();
      return;
    }
    const parsed = parseLookDevStudies(outcome.rawText, count);
    if (parsed.error) {
      log(g, outcome, system, 'storyboard', { status: 'rejected', message: `Look-Dev parse failed: ${parsed.error}` });
      state().setLookDev({ status: 'idle', studies: [] });
      state().appendRailMessage('agent', `Look-Dev returned no usable studies (${parsed.error}) — handing over normally.`);
      finish(g);
      handoverPlan();
      return;
    }
    const beatId = beat1Row?.beatId ?? project.doc.beats[0]?.id;
    const baseBeat = project.doc.beats.find((beat) => beat.id === beatId) ?? project.doc.beats[0];
    const compiled: { study: (typeof parsed.studies)[number]; layers: MotionDoc['beats'][number]['layers'] }[] = [];
    for (const study of parsed.studies) {
      const result = compileLookDevStudy(study, { doc: project.doc, beatId, skill });
      if ('error' in result) continue;
      compiled.push({ study, layers: result.layers });
    }
    if (!compiled.length) {
      log(g, outcome, system, 'storyboard', { status: 'rejected', message: 'Look-Dev: every study failed local compilation.' });
      state().setLookDev({ status: 'idle', studies: [] });
      state().appendRailMessage('agent', 'Look-Dev studies did not compile locally — handing over normally.');
      finish(g);
      handoverPlan();
      return;
    }
    const { renderCanonicalBeatSnapshot } = await import('../export/videoExportEngine');
    const studies: LookDevStudy[] = [];
    for (const item of compiled) {
      let thumbDataUrl: string | undefined;
      try {
        const tempDoc: MotionDoc = { ...project.doc, beats: project.doc.beats.map((beat) => (beat.id === beatId ? { ...baseBeat, layers: item.layers } : beat)) };
        thumbDataUrl = (await renderCanonicalBeatSnapshot(tempDoc, beatId, 0.55)).dataUrl;
      } catch { thumbDataUrl = undefined; }
      studies.push({ id: item.study.id, title: item.study.title, direction: item.study.direction, sceneTree: item.study.sceneTree, thumbDataUrl });
    }
    log(g, outcome, system, 'storyboard', { status: 'committed', message: `Look-Dev: ${studies.length} Beat-1 directions compiled in ONE call.` });
    state().setLookDev({ status: 'ready', studies });
    state().updateRailCard(g.replyId, { text: `Beat 1 Look-Dev ready — ${studies.length} distinct directions compiled from a single call. Pick one below (or skip); the choice is yours, nothing was applied yet.` });
    finish(g);
  };

  /** Proposal 2.1: commit the chosen direction as Beat 1, then continue the deferred handover. */
  const useLookDevDirection = async (studyId: string): Promise<void> => {
    const project = state().activeProject;
    const study = state().lookDev.studies.find((item) => item.id === studyId);
    const plan = project?.implementationPlan;
    if (!project || !plan || !study || isStreaming) return;
    const beat1Row = plan.beats.find((row) => row.n === 1);
    const targetId = beat1Row?.beatId ?? project.doc.beats[0]?.id;
    const g = begin(`Use Look-Dev direction ${studyId}`, false);
    g.phase = 'build';
    const compiled = compileNativeBeat(JSON.stringify({ beat: { id: targetId, sceneTree: study.sceneTree } }), {
      baseDoc: project.doc,
      targetId,
      beatIndex: 0,
      planBeat: beat1Row,
    });
    if (!compiled?.ok || !compiled.doc) {
      fail(g, `Direction ${studyId} could not commit: ${compiled ? compiled.telemetry.syntaxWarnings.join(' ') || compiled.telemetry.rejectedOps.join(' ') || 'compile failed' : 'no result'}`);
      finish(g);
      return;
    }
    const receipt = await apply(g, compiled.doc, `Look-Dev direction ${studyId} locked for Beat 1`, false, `Look-Dev direction ${studyId} could not be applied; Beat 1 is unchanged.`);
    if (receipt.status !== 'committed') { finish(g); return; }
    const nextPlan: ImplementationPlan = {
      ...plan,
      beats: plan.beats.map((row) => (row.n === 1 ? { ...row, status: 'done', beatId: targetId, updatedAt: Date.now() } : row)),
      updatedAt: Date.now(),
    };
    state().setImplementationPlan(nextPlan, { summary: `Look-Dev direction ${studyId} locked for Beat 1.`, source: 'user' });
    state().setLookDev({ status: 'idle', studies: [] });
    state().appendRailMessage('agent', `Direction ${studyId} locked — Beat 1 is committed. Handing over to build Beats 2–${nextPlan.beats.length} in Quota-Saver batches.`);
    finish(g);
    handoverPlan();
  };

  /** Proposal 2.1: opt out of the gate — Beat 1 builds with the batch as usual. */
  const skipLookDev = (): void => {
    state().setLookDev({ status: 'idle', studies: [] });
    state().setLookDevFirst(false);
    state().appendRailMessage('agent', 'Look-Dev skipped — Beat 1 will build with the batch.');
  };

  const handoverPlan = () => {
    const project = state().activeProject;
    const plan = project?.implementationPlan;
    if (!plan || isStreaming) return;
    // Beat-1 Look-Dev gate (proposal 2.1): while the toggle is on and Beat 1 is
    // still unbuilt, handover first buys the single Look-Dev call.
    const beat1Row = plan.beats.find((row) => row.n === 1);
    if (state().lookDevFirst && beat1Row && beat1Row.status !== 'done') {
      if (state().lookDev.status === 'idle') { void startLookDev(project, plan); return; }
      if (state().lookDev.status === 'generating') return;
      // status 'ready': the owner may still press Handover to skip the choice.
    }
    const rehandover = beatsNeedingRehandover(plan);
    if (plan.status !== 'draft' && plan.status !== 'paused' && !rehandover.length) return;
    state().setProjectBlueprint({ approved: true, shotsSummary: planSummaryText(plan) });
    const sound = ensureSoundPlan(project.doc, project.doc, plan.soundPlan, project.doc.tasteSkillId ? getSkillById(project.doc.tasteSkillId) : undefined);
    if (sound.doc.audio !== project.doc.audio) state().mutateDoc('handover_sound', 'Enabled the approved sound plan at handover', (d) => ({ ...d, audio: sound.doc.audio }));
    const handed = handOverPlan(plan, {
      brief: project.creativeBrief,
      brand: project.doc.brandKit,
      skillId: project.doc.tasteSkillId,
      threeDMode: plan.threeDMode ?? project.doc.threeDMode,
      audio: sound.doc.audio,
      palette: { accent: project.doc.brandKit.accent, secondary: project.doc.brandKit.secondary },
    });
    state().setImplementationPlan(handed, { summary: (rehandover.length ? 'Re-handed over ' + rehandover.length + ' changed beat(s): ' : 'Handed over to Build: ') + plan.title + '.', source: 'user' });
    setPlanExpanded(false);
    state().appendRailMessage('agent', rehandover.length ? 'Re-handed over — rebuilding only the ' + rehandover.length + ' changed beat(s) in Build. Finished beats stay as they are.' : state().quotaBuildMode === 'batch' ? 'Handed over to Build — building in Quota-Saver batches (up to 5 SceneTree beats per request, so a 10-beat film fits in a handful of calls). Watch it in Build; pause or stop from the bottom bar there.' : 'Handed over to Build — building every beat back-to-back, one at a time. Watch it in Build; pause or stop from the bottom bar there.');
    const advanced = advanceAfterHandover(handed);
    if (!advanced.beats.some((beat) => beat.status === 'building')) {
      state().appendRailMessage('agent', 'Every beat is already built — nothing to hand over.');
      return;
    }
    state().setImplementationPlan(advanced, { summary: 'Handover accepted — build started.', source: 'system' });
    // The driver starts here in Plan; the switch to Build unmounts the rail,
    // so preserve this generation across that one unmount (it keeps running
    // rail-less and the shared ref lets any remounted rail stop it).
    preserveGenerationOnUnmountForProject = project.id;
    state().setProjectStudioMode('build', { requestUi: true });
    const first = advanced.beats.find((beat) => beat.status === 'building');
    if (first) void runPlanDriver(first.n);
  };

  /**
   * Orientation is finalized in Plan (compact control + chat) and locks at
   * handover: pre-handover it reflows the canvas as free setup; post-handover
   * it is a plan revision — built beats flag needs-change and the plan
   * returns to draft for Re-handover.
   */
  const applyOrientation = (aspect: AspectRatio) => {
    const st = state();
    if (!st.activeProject) return;
    if (!st.setProjectAspectRatio(aspect)) return;
    const plan = st.activeProject?.implementationPlan;
    if (plan?.handoverSnapshot && plan.status !== 'draft') {
      st.setImplementationPlan(
        { ...plan, status: 'draft', beats: plan.beats.map((b) => (b.status === 'done' || b.status === 'building' ? { ...b, status: 'needs-change' as const } : b)), updatedAt: Date.now() },
        { summary: `Orientation changed to ${aspect} after handover — re-handover required.`, source: 'user' }
      );
      st.appendRailMessage('agent', `Orientation is now ${aspect}. That change came after handover, so built beats are flagged needs-change — review the plan and Re-handover to rebuild them for ${aspect}.`);
    }
  };



  /** Resume a paused/interrupted build (Plan panel button, Build Play via the mount-consumed flag, finish-the-plan chat intent). */
  const resumePlan = () => {
    const project = state().activeProject;
    let plan = project?.implementationPlan;
    if (!plan || isStreaming || generationRef.current) return;
    syncPlanAfterExternalCommit();
    plan = state().activeProject?.implementationPlan ?? plan;
    if (plan.status === 'complete') { if (project && remainingVoiceoverBeatIds(project.doc).length) { void completeBuildVoiceover({ project }); } else state().appendRailMessage('agent', '✓ The film is complete — every planned beat is built. Play it from the top or ask me for edits.'); return; }
    if (awaitingBeat(plan)) {
      const ticked = tickAwaitingBeat(plan);
      state().setImplementationPlan(ticked.plan, { summary: 'Legacy review beat ticked done (Auto-only).', source: 'system' });
      plan = ticked.plan;
    }
    const stuck = plan.beats.find((beat) => beat.status === 'needs-change');
    if (stuck && plan.status !== 'awaiting-handover') { state().appendRailMessage('agent', 'Beat ' + stuck.n + ' needs a plan decision first. Revise the plan, then Re-hand over — or keep the plan and retry beat ' + stuck.n + ' from the plan panel.'); return; }
    const next = resolveBuildRetryTarget(plan, { lastStopReason: state().activeProject?.lastStopReason }) ?? plan.beats.find((beat) => beat.status === 'pending' || beat.status === 'building') ?? nextPendingBeat(plan);
    if (next) { state().setImplementationPlan(withPlanStatus(plan, 'building'), { summary: 'Build resumed.', source: 'user' }); void runPlanDriver(next.n); }
  };
  const continuePlan = resumePlan;



  /** Finish-the-plan intent: resume the driver for every remaining beat. */
  const finishPlanNow = () => { resumePlan(); };

  const reviseCurrentPlan = async (notes: string, echo: boolean) => {
    const plan = state().activeProject?.implementationPlan;
    if (!plan) return;
    const scopedBeatN = parseScopedBeat(notes);
    await draftPlan(echo ? notes : `Revise plan: ${notes}`, { revisionNotes: notes, basePlan: plan, displayPrompt: echo ? notes : `Revise plan: ${notes}`, scopedBeatN });
  };

  /**
   * Phase 3 resume-from-Build: reset a retry beat needs-change→pending
   * (beatId stays linked so the driver atomically replaces it), clear transient
   * flags, then resume the driver. No chat message appended.
   */
  const resumePausedBuild = () => {
    const st = state();
    const explicit = st.buildRetryRequestedBeatN;
    if (generationRef.current) {
      if (explicit == null) return;
      const old = generationRef.current; generationRef.current = null; old.controller.abort(); st.cancelAgentStageStream(old.transactionId); setIsStreaming(false);
    }
    const proj = st.activeProject;
    const livePlan = proj?.implementationPlan;
    if (!proj || !livePlan) return;
    const retryN = explicit ?? resolveBuildRetryTarget(livePlan, { lastStopReason: proj.lastStopReason })?.n;
    if (retryN != null) {
      const target = livePlan.beats.find((beat) => beat.n === retryN);
      if (target && (explicit != null || target.status === 'needs-change' || target.status === 'pending' || target.status === 'building')) {
        st.setImplementationPlan(preparePlanBeatRetry(livePlan, retryN), { summary: `Beat ${retryN} reset to pending for retry from Build controls.` });
      }
      st.setBuildRetryRequestedBeatN(null);
    }
    st.setBuildPauseRequested(false);
    st.clearLastStopReason();
    if (retryN != null) { const nextPlan = state().activeProject?.implementationPlan; if (nextPlan) { state().setImplementationPlan(withPlanStatus(nextPlan, 'building'), { summary: `Retrying beat ${retryN}.`, source: 'user' }); void runPlanDriver(retryN); } } else continuePlan();
  };

  useEffect(() => {
    const intent = providerRetryIntent;
    const st = state();
    if (!intent || intent.projectId !== st.activeProject?.id || !configuredForStreaming(st.byok) || intent.providerId === st.byok.providerId && intent.model === st.byok.model) return;
    st.setProviderRetryIntent(null);
    st.clearLastStopReason();
    const old = generationRef.current;
    if (old) { generationRef.current = null; old.controller.abort(); st.cancelAgentStageStream(old.transactionId); setIsStreaming(false); }
    if (intent.beatN && st.activeProject?.implementationPlan) {
      const plan = st.activeProject.implementationPlan;
      if (plan.status === 'building') pausePlanForBeat(intent.beatN, 'pending', 'Provider switched by owner; retrying this beat.');
      st.setBuildRetryRequestedBeatN(intent.beatN);
      st.setResumeRequestedAt(Date.now());
    } else if (intent.prompt) {
      if (intent.phase === 'storyboard') void draftPlan(intent.prompt);
      else void run(intent.prompt, intent.phase === 'patch' ? 'conversation' : intent.phase === 'build' ? 'build' : 'conversation');
    }
    st.setProviderModalOpen(false);
  }, [providerRetryIntent, byok.providerId, byok.model, byok.apiKey]);

  /**
   * Stop-from-Build with no live generation (fresh mount / already-aborted
   * driver): park the plan deterministically — building beat back to
   * pending, plan paused, truthful stop reason. Never a silent no-op.
   */
  const stopOrphanedBuild = () => {
    const st = state();
    const livePlan = st.activeProject?.implementationPlan;
    if (livePlan && livePlan.status === 'building') {
      const beats = livePlan.beats.map((beat) => (beat.status === 'building' ? { ...beat, status: 'pending' as const } : beat));
      st.setImplementationPlan({ ...livePlan, beats, status: 'paused', updatedAt: Date.now() }, { summary: 'Build stopped from Build controls (no live generation).', source: 'user' });
    }
    st.setLastStopReason('Stopped from Build controls.');
    st.setAgentActivity({ kind: 'needs-decision' });
  };

  // Build-request consumption: Build has no rail mounted, so its controls
  // only set transient flags + request Plan. On mount we consume them here:
  // stop aborts a live generation (or parks an orphaned one), resume starts
  // the driver and hands the owner back to Build with the generation
  // preserved across the unmount. No callback registry — flags cannot go
  // stale the way closures from an unmounted rail can.
  useEffect(() => {
    const pending = state();
    if (pending.stopRequestedAt != null) {
      pending.setStopRequestedAt(null);
      if (generationRef.current) stop('Stopped from Build controls.');
      else stopOrphanedBuild();
    } else if (pending.resumeRequestedAt != null) {
      pending.setResumeRequestedAt(null);
      if (pending.activeProject?.id) preserveGenerationOnUnmountForProject = pending.activeProject.id;
      resumePausedBuild();
      if (!driverOnly) pending.setProjectStudioMode('build', { requestUi: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeRequestedAt, stopRequestedAt]);

  /**
   * Phase 2.5 Option D (Plan only, plan building): stop-words halt via the
   * existing stop(); greetings/smalltalk and progress questions get local
   * acks (no provider turn, no generation touched); everything else queues a
   * plan concern for the next beat boundary. Queue CONSUMPTION is Phase 3.
   */
  const handleBuildingMessage = async (text: string) => {
    const livePlan = state().activeProject?.implementationPlan;
    if (!livePlan || livePlan.status !== 'building') { void runDirectorTurn(text); return; }
    const activity = state().agentActivity;
    const buildingN =
      (activity.kind === 'building' && typeof activity.beatN === 'number' && activity.beatN > 0)
        ? activity.beatN
        : livePlan.beats.find((beat) => beat.status === 'building')?.n ?? null;
    if (isBuildStopWord(text)) {
      state().appendRailMessage('user', text);
      stop(`Owner stop: "${text.slice(0, 80)}". Nothing half-built was applied.`);
      return;
    }
    if (isBuildProgressQuestion(text)) {
      state().appendRailMessage('user', text);
      state().appendRailMessage('system', 'Beat build in progress — status updates appear in the Build bottom bar.');
      return;
    }
    const { category, beatN } = classifyQueuedMessage(text, buildingN);
    state().queuePlanConcern({ text: text.slice(0, 500), category, ...(beatN != null ? { beatN } : {}) });
    state().appendRailMessage('user', text);
      state().appendRailMessage('system', 'Queued for next beat boundary.');
  };

  const runDirectorTurn = async (text: string) => {
    // Plan mode (three-mode shell): conversation, storyboard and plan drafting
    // only — NOTHING builds here, whatever the wording. Build intent is
    // answered with direction to switch to Build mode.
    if (planOnly) {
      // Phase 2.5 Option D: while a plan build is running, Plan sends are
      // intercepted — stop-words halt, smalltalk/progress get local acks, and
      // everything else queues for the next beat boundary (Phase 3 consumes).
      const livePlan = state().activeProject?.implementationPlan;
      if (livePlan && livePlan.status === 'building') { void handleBuildingMessage(text); return; }
      if (/\b(storyboard|blueprint)\b/i.test(text) && !/\b(?:build|plan|draft|create|make)\b[^.?!]{0,75}\b(?:project|film|video|explainer|reel|animation)\b/i.test(text)) { await run(text, 'storyboard'); return; }
      // Chat can never trigger handover: a short handover-intent message
      // only opens Agreements (no snapshot, no build, no mode switch, no
      // provider call). Longer messages with these words are normal chat.
      if (isHandoverIntent(text) && state().activeProject?.implementationPlan) {
        state().appendRailMessage('user', text);
        state().setAgreementsOpen(true);
        state().appendRailMessage('agent', 'Open Agreements to review everything, then press Handover to Build.');
        return;
      }
      // Orientation is Plan setup: "make it vertical" applies immediately
      // (re-handover flagged automatically if a build was already handed over).
      const aspectAsk = aspectFromOrientationText(text);
      if (aspectAsk && isStandaloneOrientationIntent(text)) {
        state().appendRailMessage('user', text);
        const before = state().activeProject?.doc.format.aspectRatio;
        applyOrientation(aspectAsk);
        if (before === aspectAsk) state().appendRailMessage('agent', `Already ${aspectAsk} — nothing to change.`);
        else if (!state().activeProject?.implementationPlan?.handoverSnapshot) state().appendRailMessage('agent', `Orientation set to ${aspectAsk}. Setup like this is finalized here in Plan and locks when you hand over to Build.`);
        return;
      }
      if (/\b(?:build|plan|draft|create|make)\b[^.?!]{0,75}\b(?:project|film|video|explainer|reel|animation)\b/i.test(text) && /\b(?:skill|using|about|on|for)\b/i.test(text)) { await draftPlan(text); return; }
      const buildIntent = /\b(build|make|create|render|animate)(?:\s+\w+){0,6}\s+(film|beat|video|animation|movie|scene|it|this)\b/i.test(text) || /^(make|build|create)\b/i.test(text.trim());
      if (buildIntent) {
        if (isExplicitPlanIntent(text)) { await draftPlan(text); return; }
        state().appendRailMessage('user', text);
        state().appendRailMessage('agent', 'We\'re in Plan mode — I can brainstorm the film, draft and revise the implementation plan, pick visual directions and skills, and review uploads here, but nothing builds in Plan mode, whatever the wording. When the plan feels right, press "Handover to Build" on the plan card — that is the only building trigger — or tell me what to adjust in the plan first.');
        return;
      }
      // Default Plan behavior is CONVERSATION. Drafting requires explicit
      // intent (isExplicitPlanIntent); any interrogative without that
      // explicit creation pattern is conversation — never an auto-draft.
      const projectNow = state().activeProject!;
      const planNow = projectNow.implementationPlan;
      const explicitIntent = isExplicitPlanIntent(text);
      const interrogative = isInterrogative(text);
      if (explicitIntent && !planNow) { await draftPlan(text); return; }
      if (planNow && (planNow.status === 'draft' || planNow.status === 'paused') && !interrogative) { await reviseCurrentPlan(text, true); return; }
      if (explicitIntent && planNow && planNow.status !== 'building') { await draftPlan(text); return; }
      await run(text, 'conversation');
      return;
    }
    const pending = state().agentStageTransaction;
    if (pending?.pending && isPendingEditConfirmation(text)) { state().appendRailMessage('user', text); const result = state().confirmAgentStageStream(pending.id); state().appendRailMessage('agent', result ? plainCommitMessage(result) : 'The proposal expired; please request it again.'); return; }
    if (isClearScreenCommand(text)) { const g = begin(text); try { await apply(g, applyClearScreenReset(g.project.doc), text); } finally { finish(g); } return; }
    const utility = runKeylessCoDirectorTurn({ userPrompt: text, doc: state().activeProject!.doc, selectedBeatId, hasKey: canStream });
    if (utility.actionKind === 'stage' && utility.mutatedDoc) { const g = begin(text); try { await apply(g, utility.mutatedDoc, 'Explicit owner audio control'); } finally { finish(g); } return; }
    const ratio = text.trim().match(/^(?:(?:switch|change|set)(?: the)?(?: canvas| aspect ratio)?(?: to)?\s+|to\s+)?(\d+:\d+|square|widescreen|landscape|vertical)[.!\s]*$/i);
    // Orientation finalizes in Plan and locks at handover (app-side setup op;
    // the agent compiler itself never switches it after handover).
    const aspectAsk = aspectFromOrientationText(text);
    if (ratio && aspectAsk) { state().appendRailMessage('user', text); applyOrientation(aspectAsk); return; }
    if (ratio) { state().appendRailMessage('user', text); state().appendRailMessage('agent', 'Name an orientation I know — 9:16, 16:9, 1:1, 4:5, 5:4 or 4:3 — and I will set it here in Plan.'); return; }
    if (/^(?:fit safe zone|fit all into safe zone)$/i.test(text.trim())) { state().appendRailMessage('user', text); state().appendRailMessage('agent', 'Safe-zone fitting is retired - layers are never auto-shrunk into a margin. Move/resize layers manually, or ask me to reposition specific layers.'); return; }
    if (/\b(trace|vectori[sz]e)\b/i.test(text) && /\b(logo|image|raster|png|jpe?g|webp)\b/i.test(text)) {
      // Vector Trace Engine v2: decode → Web-Worker pipeline → traceImageToVectors
      // StudioEdit op (atomic undo, native grouped vector layers, honest match %).
      const g = begin(text);
      try {
        const selected = g.project.doc.beats.flatMap((beat) => beat.layers).find((layer) => layer.id === selectedLayerId);
        const url = selected?.kind === 'logo' ? selected.logoDataUrl : selected?.kind === 'media' ? selected.mediaUrl : undefined;
        if (!selected || !url) throw new Error('Select an uploaded logo or image layer first.');
        const raster = await rasterFromDataUrl(url);
        const mode = /silhouette|monochrome|\bblack\b/i.test(text) ? 'silhouette' : /logo|brand/i.test(text) ? 'logo' : 'celArt';
        const run = getSharedTraceClient().trace(raster, { mode, maxColors: 8, fidelity: 75 });
        const result = await run.promise;
        if (!result.layers.length) throw new Error('No foreground layers were detected. Try “trace as logo” or “trace silhouette”.');
        const doc = applyStudioEdits(g.project.doc, [
          { operation: 'traceImageToVectors', targetIds: [selected.id], options: { result, mode, maxColors: 8, fidelity: 75, hideSource: true } },
        ]);
        await apply(
          g,
          doc,
          `Traced ${selected.name} into ${result.layers.length} editable vector layers at ${Math.round(result.score.composite * 100)}% honest match; raster hidden.`
        );
      } catch (error) { fail(g, error instanceof Error ? error.message : 'Trace failed safely.'); } finally { finish(g); } return;
    }
    // Plan/Editor routing: provider conversation, draft, revise, or build — no local canned replies.
    const projectNow = state().activeProject!;
    const plan = projectNow.implementationPlan;
    if (/\b(?:build|plan|draft|create|make)\b[^.?!]{0,75}\b(?:project|film|video|explainer|reel|animation)\b/i.test(text) && /\b(?:skill|using|about|on|for)\b/i.test(text)) { await draftPlan(text); return; }
    const isQuestion = /\?\s*$/.test(text.trim()) || /^(why|what|how|when|who|can you|could you|should|is it|do you)\b/i.test(text.trim());
    // A draft plan is waiting for a decision: plain composer text revises it
    // (the panel says so); questions about it stay conversation.
    if (plan?.status === 'draft' && !isQuestion) { await reviseCurrentPlan(text, true); return; }
    // Finish-the-plan intent resumes the driver for the remaining beats —
    // one beat per turn back-to-back, never a wholesale off-plan build.
    if (plan && (plan.status === 'building' || plan.status === 'paused') && isCompletePlanRequest(text)) { state().appendRailMessage('user', text); finishPlanNow(); return; }
    // Plan-first law: build requests draft a plan. Small edits to an existing
    // film go straight to the edit path (owner decision, 2026-12-02).
    if (canStream && isBuildRequest(text, projectNow.doc)) { await draftPlan(text); return; }
    await run(text);
  };

  const onCardAction = (entryId: string, code: string, event: { type: string; params: Record<string, unknown>; humanFriendlyMessage: string }) => {
    if (event.type === 'clarify_answer' && event.params.promptText === 'm2m:reference-open-vault') { state().setProviderModalOpen(true); return; }
    if (isStreaming) return;
    if (event.type === 'approve_storyboard') {
      // Legacy storyboard cards become Implementation Plans: approval starts
      // the plan driver (one beat per turn), never a whole-film build.
      try {
        const plan = planFromStoryboardCode(code, { sourcePrompt: 'Approved storyboard card', source: 'agent', dimensionProfile: state().activeProject?.doc.dimensionProfile, threeDMode: state().activeProject?.doc.threeDMode });
        state().updateRailCard(entryId, { cardState: 'approved' });
        state().setProjectBlueprint({ approved: true, shotsSummary: String(event.params.shotsSummary ?? event.params.title ?? planSummaryText(plan)) });
        state().setImplementationPlan(plan, { summary: `Implementation plan drafted from storyboard card: ${plan.title} (${plan.beats.length} beats).`, source: 'user' });
        setPlanExpanded(false);
        // Approval of a storyboard card is a handover: snapshot + Build + driver.
        handoverPlan();
      } catch (error) { state().appendRailMessage('agent', error instanceof Error ? error.message : 'Invalid storyboard.'); }
    } else if (event.type === 'revise_storyboard') {
      state().updateRailCard(entryId, { cardState: 'notes_requested' });
      const note = String(event.params.note ?? '');
      const existing = state().activeProject?.implementationPlan;
      if (existing) void draftPlan(note, { revisionNotes: note, basePlan: existing, displayPrompt: `Revise plan: ${note}` });
      else {
        try { const plan = planFromStoryboardCode(code, { sourcePrompt: 'Storyboard card', source: 'agent', dimensionProfile: state().activeProject?.doc.dimensionProfile, threeDMode: state().activeProject?.doc.threeDMode }); state().setImplementationPlan(plan, { summary: `Implementation plan drafted from storyboard card: ${plan.title}.` }); void draftPlan(note, { revisionNotes: note, basePlan: plan, displayPrompt: `Revise plan: ${note}` }); }
        catch (error) { state().appendRailMessage('agent', error instanceof Error ? error.message : 'Invalid storyboard.'); }
      }
    }
    else if (event.type === 'pick_direction') {
      const g = begin(`Apply selected direction: ${String(event.params.label ?? '')}`);
      try { const patch = event.params.settings ? JSON.parse(String(event.params.settings)) : { renderMode: event.params.renderMode, background: { stageMood: event.params.stageMood }, typography: { archetype: event.params.typeArchetype } }; const doc = applyStudioEdits(g.project.doc, [{ operation: 'patchProject', targetIds: [], options: { patch } }]); void apply(g, doc, 'Applied owner-selected design direction').finally(() => finish(g)); } catch (error) { fail(g, error instanceof Error ? error.message : 'Invalid direction.'); finish(g); }
    } else if (event.type === 'clarify_answer') {
      const action = String(event.params.promptText ?? event.params.label ?? '');
      if (action === 'm2m:reference-pacing') { requestReferenceVideo('pacing', true); return; }
      if (action === 'm2m:reference-choose') { requestReferenceVideo('visual', true); return; }
      if (action === 'm2m:reference-cancel') { state().updateRailCard(entryId, { text: 'Reference video cancelled. Nothing was uploaded.', openUiCode: '', cardState: 'completed' }); return; }
      void runDirectorTurn(action);
    }
    else if (event.type === 'auto_heal_qa') { const before = JSON.stringify(state().activeProject?.doc); state().autoFixReadTimeFloors(); state().appendRailMessage('agent', before !== JSON.stringify(state().activeProject?.doc) ? 'Updated estimated reading-time floors as explicitly requested. No artistic layout rewrite was performed.' : `No reading-time change was applied. ${state().vectorError || 'The current timing was retained.'}`); }
  };

  // Stable card-action dispatcher so memoized rail entries never re-render
  // just because this component did (see RailEntryView).
  const onCardActionRef = useRef(onCardAction);
  onCardActionRef.current = onCardAction;
  const stableCardAction = useCallback((entryId: string, code: string, event: RailCardAction) => { onCardActionRef.current(entryId, code, event); }, []);

  const referenceModel = (config: ByokConfig) => ({ providerId: config.providerId, model: config.model, baseUrl: config.baseUrl, apiKey: config.apiKey });
  const sameReferenceModel = (config: ByokConfig) => {
    const selected = referenceModelRef.current;
    return !selected || (selected.providerId === config.providerId && selected.model === config.model && selected.baseUrl === config.baseUrl && selected.apiKey === config.apiKey);
  };
  const showReferenceGate = (message: string, choices: Array<{ label: string; action: string }>) => state().appendRailCard({ role: 'agent', text: message, openUiCode: referenceGateCode(choices), cardKind: 'clarify', cardState: 'pending' });
  const referenceGateBlock = () => {
    const config = state().byok;
    const capability = visionCapability(config);
    if (!capability.allowed) return cloneVisionGateMessage(capability, config.model);
    if (!configuredForStreaming(config)) return 'Visual cloning is blocked: no API key is connected for this model. Open BYOK Vault and connect your key, or use Analyze pacing only. The gallery was not opened.';
    if (!sameReferenceModel(config)) return 'Visual cloning stopped: the selected provider, model, or connection changed. Choose Clone a video again to confirm the new model. The gallery was not opened.';
    return null;
  };
  const requestReferenceVideo = (intent: 'visual' | 'pacing', openPicker = false) => {
    referenceIntentRef.current = intent;
    if (!openPicker) referenceModelRef.current = null;
    if (intent === 'pacing') {
      referenceModelRef.current = null;
      if (openPicker) videoRef.current?.click();
      return;
    }
    const blocked = referenceGateBlock();
    if (blocked) {
      referenceModelRef.current = null;
      showReferenceGate(blocked, [{ label: 'Open BYOK Vault', action: 'm2m:reference-open-vault' }, { label: 'Analyze pacing only', action: 'm2m:reference-pacing' }]);
      return;
    }
    referenceModelRef.current = referenceModel(state().byok);
    state().appendRailMessage('agent', 'Vision-capable model selected. Reference frames inform planning only; this is an editable approximation, not a verified visual clone. Source audio is not copied.');
    videoRef.current?.click();
  };

  const referenceUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
    const intent = referenceIntentRef.current;
    const visual = intent === 'visual';
    if (visual) {
      const blocked = referenceGateBlock();
      if (blocked) { showReferenceGate(blocked, [{ label: 'Open BYOK Vault', action: 'm2m:reference-open-vault' }, { label: 'Analyze pacing only', action: 'm2m:reference-pacing' }]); return; }
      referenceModelRef.current = referenceModel(state().byok);
    }
    const g = begin(`${visual ? 'Analyze reference video' : 'Analyze pacing only'}: ${file.name}`);
    try {
      const analysis = await analyzeReferenceVideoFile(file); if (!current(g)) return;
      if (visual) {
        const blocked = referenceGateBlock();
        if (blocked) { fail(g, blocked); return; }
      }
      state().cancelAgentStageStream(g.transactionId);
      const shotSummary = analysis.detectedShots
        .map((shot) => `Shot ${shot.shotNumber}: ${shot.startSec}s-${shot.endSec}s (${shot.durationSec}s)`)
        .join(' · ');
      const limitNote = analysis.sourceDurationSec && analysis.sourceDurationSec > analysis.durationSec ? ` Only the first ${analysis.durationSec}s of ${analysis.sourceDurationSec}s were analyzed.` : !analysis.sourceDurationSec ? ' Duration was unavailable; a 15s fallback was used and timing is not reliable.' : '';
      const continuousNote = analysis.detectedShots.length === 1 && analysis.detectedShots[0].cutConfidence === 0 ? 'No cut detected; this is one continuous shot.' : '';
      state().updateRailCard(g.replyId, {
        text: visual
          ? `Analyzed **${file.name}** (${analysis.durationSec}s · ${analysis.inferredAspect} · ${analysis.detectedShots.length} candidate shot${analysis.detectedShots.length === 1 ? '' : 's'}).${limitNote}\n${continuousNote || shotSummary}`
          : `Pacing-only analysis for **${file.name}** (${analysis.durationSec}s · ${analysis.inferredAspect}).${limitNote}\n${continuousNote || shotSummary}\nNo visual clone or plan was created. Cut timings are estimates; no visual observations or audio were analyzed.`,
        openUiCode: '',
        cardKind: 'info',
        cardState: 'completed',
      });
      if (visual) {
        finish(g);
        const drafted = await draftPlan(
          buildReferenceCloneDecompositionPrompt(analysis, { visionEnabled: true }),
          { image: analysis.contactSheetDataUrl, visualReference: true, displayPrompt: `Clone reference video: ${file.name}` }
        );
        if (drafted && state().activeProject?.implementationPlan?.id === drafted.id && analysis.detectedShots.length) {
          state().setImplementationPlan({
            ...drafted,
            beats: drafted.beats.map((beat, i) => {
              const shot = analysis.detectedShots[i];
              if (!shot) return beat;
              return { ...beat, durationSec: beat.durationSec || shot.durationSec, referenceShots: [{ shotIndex: shot.shotNumber, referenceTimeSec: shot.startSec, timingWindowSec: shot.durationSec, content: `Shot ${shot.shotNumber}: ${shot.startSec}s–${shot.endSec}s (${shot.durationSec}s) — match this shot's framing, content and cut timing.` }] };
            }),
          }, { summary: 'Clone reference shots pinned to plan beats.', source: 'system' });
        }
      }
    } catch (error) { fail(g, error instanceof Error ? error.message : 'Reference analysis failed.'); } finally { finish(g); }
  };

  const backdrop = async () => {
    const text = prompt.trim() || `Original backdrop for ${activeProject.doc.title}`; setPrompt(''); const g = begin(text);
    try {
      const base = g.project.doc;
      const result = await generateStudioBackgroundPlate({ prompt: text, byok, accentHex: base.brandKit.accent, secondaryHex: base.brandKit.secondary, isDarkStage: isDarkStageMood(base.background.stageMood) });
      if (!current(g)) return;
      const doc = { ...base, brandKit: { ...base.brandKit, customBgPhotoDataUrl: result.dataUrl }, background: { ...base.background, family: 'photo' as const, preset: 'aiGeneratedPhoto' as const, textZoneClearMask: true } };
      g.committing = true; const resultReceipt = state().commitAgentStageStream('agent_backdrop', result.note, doc, g.transactionId, false, result.source !== 'byok-image-api');
      state().updateRailCard(g.replyId, { text: `${result.note}\n${plainCommitMessage(resultReceipt)}` });
    } catch (error) { fail(g, error instanceof Error ? error.message : 'Backdrop generation failed.'); } finally { finish(g); }
  };

  const plan = activeProject.implementationPlan;
  
  const draftPlanFromComposer = () => {
    void draftPlan(prompt.trim() || `Draft a film plan about ${activeProject.doc.title}`);
  };
  const fromUrl = async (overrideUrl?: string) => {
    const rawUrl = (overrideUrl ?? brandUrlDraft).trim();
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      state().appendRailMessage('agent', 'Enter a valid https:// or http:// URL to extract brand context.');
      return;
    }
    setUrlBarOpen(false);

    try {
      const res = await fetch('/api/ai/brand-extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: rawUrl }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok && data.brand) {
        const b = data.brand as { name?: string; tagline?: string; themeColor?: string; headings?: string[] };
        state().mutateDoc('url_brand_extract', `Imported brand context from ${rawUrl}`, (d) => ({
          ...d,
          title: b.name || d.title,
          brandKit: {
            ...d.brandKit,
            name: b.name || d.brandKit.name,
            accent: /^#[0-9a-f]{6}$/i.test(b.themeColor ?? '') ? b.themeColor! : d.brandKit.accent,
          },
        }));
        setBrandUrlDraft('');
        const summaryPrompt = `Create a 4-beat launch film for ${b.name || rawUrl}. Tagline: ${b.tagline || ''}. Key points: ${(b.headings ?? []).join('; ')}`;
        await draftPlan(summaryPrompt);
      } else {
        state().appendRailMessage('agent', data?.detail || `Could not extract brand info from ${rawUrl} (HTTP ${res.status}).`);
      }
    } catch (err) {
      state().appendRailMessage('agent', err instanceof Error ? err.message : `Failed to reach ${rawUrl}.`);
    } finally {

    }
  };

  const buildingInPlan = planOnly && plan?.status === 'building';
	 const showGreeting = planOnly && !hasConversationEntries(activeProject.rail);
  const plusItem = (label: string, title: string, onPick: () => void) => (
    <button key={label} type="button" role="menuitem" className="m2m-btn" style={{ justifyContent: 'flex-start' }} title={title} onClick={() => { setMenuOpen(false); onPick(); }}>{label}</button>
  );

  if (driverOnly) return null;
  return <div className="m2m-agent-rail">
    <input ref={videoRef} type="file" accept="video/mp4,video/webm,video/quicktime" hidden onChange={referenceUpload} />
    <header className="m2m-agent-header"><span><BrandLogo alt="M2" style={{ height: 18 }} /> Director</span><span className="m2m-agent-header-actions">{planOnly && <button type="button" className="m2m-btn m2m-agreements-btn" onClick={() => state().setAgreementsOpen(true)} title="Review everything finalized in Plan, then hand over to Build"><ListChecks size={13} /> Agreements{(plan?.beats.some((b) => b.status === 'needs-change')) ? <span className="m2m-agreements-dot is-warn" aria-label="Beats need changes" /> : plan?.status === 'draft' && plan.beats.length > 0 ? <span className="m2m-agreements-dot is-ready" aria-label="Plan ready to hand over" /> : null}</button>}<button type="button" className="m2m-btn" title="Send a provider-agnostic handover context card to chat with Copy & Send buttons" onClick={() => { const project = state().activeProject; if (!project) return; const packet = buildHandoverPacket(project); state().appendRailCard({ role: 'card', text: 'Project Context Packet — copy to any provider or send straight into this chat:', openUiCode: '', cardKind: 'context_packet', cardState: 'pending', contextPayload: packet }); }}>Share Context</button></span></header>
    {urlBarOpen && (
      <div style={{ display: 'flex', gap: '6px', padding: '6px 10px', borderBottom: '1px solid var(--m2m-border-subtle)', background: 'var(--m2m-bg-inset)' }}>
        <input
          type="url"
          className="m2m-input"
          placeholder="https://your-product.com"
          value={brandUrlDraft}
          onChange={(e) => setBrandUrlDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void fromUrl(); }}
          style={{ flex: 1, fontSize: 'var(--m2m-font-md)', padding: '5px 8px' }}
        />
        <button type="button" className="m2m-btn m2m-btn-primary" style={{ fontSize: '11px', padding: '5px 9px' }} onClick={() => void fromUrl()}>Import</button>
      </div>
    )}
    <div className={showGreeting ? 'm2m-plan-column m2m-plan-hero' : 'm2m-plan-column'}>
    {transaction?.pending && <div className="m2m-agent-confirm" role="status"><strong>Replacement preview, not applied</strong><p>{receipt ? plainCommitMessage(receipt) : 'A preview is waiting for your decision.'}</p><button type="button" className="m2m-btn m2m-btn-primary" onClick={() => { const result = state().confirmAgentStageStream(transaction.id); state().appendRailMessage('agent', result ? plainCommitMessage(result) : 'The proposal expired.'); }}>Apply Replacement</button><button type="button" className="m2m-btn" onClick={() => { state().cancelAgentStageStream(transaction.id); state().appendRailMessage('agent', 'Proposal discarded. Your original document is unchanged.'); }}>Keep Current</button></div>}
    <div ref={feedRef} className="m2m-scroll m2m-agent-feed">{activeProject.rail.map((entry) => <RailEntryView key={entry.id} entry={entry} onAction={stableCardAction} onSendContext={(payload) => void run(payload)} />)}{lookDevState.status === 'generating' && <div className="m2m-agent-message" data-testid="lookdev-generating" role="status">Generating 2–3 Beat-1 Look-Dev directions (one call)…</div>}{lookDevState.status === 'ready' && <div className="m2m-agent-message" data-testid="lookdev-studies" style={{ width: '100%' }}><div style={{ fontWeight: 600, marginBottom: 6 }}>Beat 1 Look-Dev — pick a direction (+1 call spent; nothing applied yet)</div><div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 4 }}>{lookDevState.studies.map((study) => <div key={study.id} style={{ flex: '0 0 auto', width: 196, border: '1px solid var(--m2m-border-subtle)', borderRadius: 8, padding: 8, background: 'var(--m2m-bg-inset)' }}>{study.thumbDataUrl ? <img src={study.thumbDataUrl} alt={`${study.title} preview`} style={{ width: '100%', borderRadius: 6, display: 'block' }} /> : <div style={{ height: 108, borderRadius: 6, background: 'var(--m2m-border-subtle)' }} />}<div style={{ fontSize: 12, fontWeight: 600, marginTop: 6 }}>{study.id}. {study.title}</div>{study.direction && <div style={{ fontSize: 11, opacity: 0.75, marginTop: 2 }}>{study.direction}</div>}<button type="button" className="m2m-btn m2m-btn-primary" style={{ marginTop: 6, width: '100%', fontSize: 11, padding: '5px 8px' }} onClick={() => void useLookDevDirection(study.id)}>Use Direction {study.id}</button></div>)}</div><button type="button" className="m2m-btn" style={{ marginTop: 8, fontSize: 11 }} onClick={skipLookDev}>Skip Look-Dev — build Beat 1 with the batch</button></div>}{isStreaming && <div data-testid="director-thinking-bubble" className="m2m-agent-message" role="status"><span className="m2m-director-dots" aria-label="AI Director is working"><span /><span /><span /><span /></span></div>}{retryPrompt && !isStreaming && <button type="button" className="m2m-btn" onClick={() => void (planOnly ? runDirectorTurn(retryPrompt) : run(retryPrompt))}>Retry Provider Request</button>}{isProviderRecoveryReason(lastProviderReason) && <button type="button" className="m2m-btn" onClick={switchProvider}>Switch provider &amp; retry</button>}</div>
    {showGreeting && (
      <div className="m2m-agent-greeting m2m-hero-greeting"><span className="m2m-hero-logo"><BrandLogo alt="M2" style={{ height: '28px' }} /></span><span>{greetingText()}</span></div>
    )}
    <form className="m2m-agent-input m2m-composer" onSubmit={(event) => { event.preventDefault(); const text = prompt.trim(); if (!text) return; if (buildingInPlan) { setPrompt(''); void handleBuildingMessage(text); return; } if (isStreaming) return; setPrompt(''); void runDirectorTurn(text); }}>
      <div className="m2m-composer-dock">
        <textarea ref={composerRef} className="m2m-input m2m-composer-textarea" rows={1} value={prompt} onChange={(event) => setPrompt(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder="Write a message…" style={{ background: 'transparent', border: 0, resize: 'none', width: '100%' }} />
        <div className="m2m-composer-footer">
          <div ref={menuRef} style={{ position: 'relative', flexShrink: 0 }}>
            <button type="button" className="m2m-btn m2m-composer-plus" aria-label="More composer actions" aria-expanded={menuOpen} title="More actions" onClick={() => setMenuOpen((v) => !v)}><Plus size={14} /></button>
            {menuOpen && (
              <div role="menu" aria-label="Composer actions" style={{ position: 'absolute', bottom: 'calc(100% + 6px)', left: 0, zIndex: 40, display: 'flex', flexDirection: 'column', gap: '2px', padding: '6px', minWidth: '220px', background: 'var(--m2m-bg-panel)', border: '1px solid var(--m2m-border-strong)', borderRadius: '10px', boxShadow: 'var(--m2m-shadow-lg)' }}>
                {plusItem('Clone a video', 'Check model vision capability before choosing a reference video', () => requestReferenceVideo('visual'))}
                {plusItem('Analyze pacing only', 'Analyze timing locally without vision or a visual plan', () => requestReferenceVideo('pacing', true))}
                {plusItem('From URL', 'Extract brand context from a URL', () => setUrlBarOpen((v) => !v))}
                {plusItem('Skills / Taste', 'Open the Taste Skill picker', () => window.dispatchEvent(new Event('m2m:open-skill-picker')))}
                {plusItem('Upload video/media', 'Check model vision capability before uploading a reference video', () => requestReferenceVideo('visual'))}
                {plusItem('AI Backdrop', 'Generate an AI backdrop', () => void backdrop())}
                {plusItem('Draft implementation plan', 'Draft a film plan about this project', draftPlanFromComposer)}
              </div>
            )}
          </div>
          <span style={{ flex: 1, minWidth: 0 }} />
          {isStreaming
            ? <button type="button" className="m2m-btn m2m-composer-send is-stop" aria-label="Stop response" title="Stop response" onClick={() => stop()}><Square size={13} /></button>
            : <button type="submit" className="m2m-btn m2m-composer-send" disabled={buildingInPlan ? !prompt.trim() : !prompt.trim()} aria-label="Send direction"><Send size={14} /></button>}
        </div>
      </div>
      <div className="m2m-composer-micro">
        <span className="m2m-composer-micro-text">M2 Director can make mistakes — review the agreements before handover.</span>
        <button type="button" className="m2m-btn m2m-provider-pill" title={canStream ? `${provider.name} · ${byok.model} · ${byok.reasoningEffort ?? 'medium'}` : 'Configure AI provider'} aria-label={canStream ? `${provider.name} · ${byok.model} · ${byok.reasoningEffort ?? 'medium'}` : 'Configure AI provider'} onClick={() => state().setProviderModalOpen(true)}>{canStream ? <span className="m2m-provider-pill-text"><span className="m2m-provider-model">{shortModelLabel(byok.model, discovered?.label)}</span>{selectedVision.supported && selectedVision.reason !== 'rejected' && <span role="img" aria-label="Vision input supported" title={selectedVision.reason === 'disabled' ? 'Vision-capable; image input is disabled' : selectedVision.source === 'provider' ? 'Vision input supported (provider metadata)' : 'Vision input supported (verified M2M model)'} style={{ display: 'inline-flex' }}><Eye size={12} aria-hidden="true" style={{ color: selectedVision.reason === 'disabled' ? 'var(--m2m-text-muted)' : 'var(--m2m-ok)' }} /></span>} <span className="m2m-provider-effort">{(byok.reasoningEffort ?? 'medium').charAt(0).toUpperCase() + (byok.reasoningEffort ?? 'medium').slice(1)}</span></span> : <span className="m2m-provider-pill-text">AI Key</span>}</button>
      </div>
    </form>
    </div>
    {planOnly && <AgreementsDrawer onHandover={handoverPlan} onApplyOrientation={applyOrientation} />}
  </div>;
};

/** Headless Build driver: same rail lifecycle and store flags, but no chat/inspector UI. */
export const BuildDriverHost: React.FC = () => <AgentRailPanel driverOnly />;
