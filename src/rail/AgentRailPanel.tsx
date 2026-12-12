import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, ChevronDown, ChevronRight, Clapperboard, ClipboardCheck, Eye, Film, ImagePlus, KeyRound, Layers, Send, Sparkles, Square, Wand2 } from 'lucide-react';
import { createParser, isElementNode } from '@openuidev/lang-core';
import { z } from 'zod/v3';
import { generateStudioBackgroundPlate } from '../ai/bgGenerator';
import { applyClearScreenReset, buildCoDirectorCacheBlocks, buildCoDirectorSystemPrompt, buildDurationPacingContract, buildSceneAwarenessSnapshot, conversationOnlyReply, formatCommittedBeatsSummary, formatRecentRailHistory, isClearScreenCommand, isConversationOnlyPrompt, parseCoDirectorStream, parseRequestedBeatCount, parseRequestedFilmDurationSec, runKeylessCoDirectorTurn } from '../ai/coDirectorBrain';
import { buildCacheBlocks, type PromptCacheBlock } from '../ai/cachePolicy';
import { computeRetryDelayMs } from '../ai/providerErrors';
import { enforceSkillRulesOnDoc, getSkillById } from '../marketplace/tasteSkillsRegistry';
import { autoFixLowContrastText, hydrateDocSkillComponents } from '../ops/hydrateSkillComponents';
import { describeDocChange, isPendingEditConfirmation, plainCommitMessage, type AgentChangeReceipt } from '../ai/changeReceipt';
import { analyzeReferenceVideoFile, buildReferenceCloneDecompositionPrompt, buildStoryboardFromReferenceAnalysis } from '../ai/referenceVideoCloner';
import { buildJudgeRevisionInstruction, describeChangedBeatsForJudge, judgeFixPolicy, judgePasses, runBlindJudge, type JudgeTransport } from '../ai/designJudge';
import { generateOrthogonalBeatVariations, type OrthogonalBeatVariation } from '../ai/motionDna';
import { buildVerificationTelemetryReport, renderVerificationContactSheetDataUrl } from '../ops/verificationContactSheet';
import { streamByokOpenUI, type StreamOpenUIOutcome } from '../ai/streamClient';
import { JUDGE_VERDICT_CONTRACT, noteStructuredOutputRejected, structuredOutputRejected } from '../ai/structuredOutput';
import { enrichDiscoveredModel } from '../ai/modelCapabilityCatalog';
import { computeMessageBudget } from '../ai/messageBudget';
import { chatRailLibrary, buildStoryboardSystemPrompt, OpenUIRailCardRenderer } from '../openui/chatRailLibrary';
import { compileOpenUILangToDoc, type OpenUICompileResult } from '../openui/motionStageLibrary';
import { applyStudioEdits } from '../ai/studioEdits';
import { analyzeBeatOverlaps, analyzeDesignRichness, analyzeLayoutOverlaps, repairLayoutOverlaps } from '../ops/layoutGuard';
import { searchOpenverseCc0Audio, fetchCachedAudioBytes, resolveCuratedCc0MusicLoop } from '../audio/openverseAudioClient';
import { isVisionCapableModel, markEndpointTextOnly } from '../stage/captureStageSnapshot';
import { useStudioStore, type ByokConfig } from '../store/studioStore';
import { traceLogoDataUrl } from '../vector/logoDnaEngine';
import { parseAssetLibrary, removeAsset, resolveProjectAsset } from '../assets/projectAssetLibrary';
import { AI_PROVIDER_PRESETS, ensureIntentLedger, isDarkStageMood, type AIFlightEntry, type DiscoveredModel, type ImplementationPlan, type MotionDoc, type ProjectRecord, type RailEntry } from '../types/motionDoc';
import { extractOwnerDecision, guardFinishedBeats, isContinueRequest, buildHandoverPacket } from '../ai/continuity';
import { advancePlanAfterCommit, applyRevisionPreservingProgress, awaitingBeat, buildPlanStructureInstruction, formatPlanChecklist, formatPlanForPrompt, isBuildRequest, isCompletePlanRequest, markBeatBuilding, nextPendingBeat, planFromStoryboardCode, planSummaryText, reconcilePlanWithDoc, summarizePlanDiff, tickAwaitingBeat, withBeatStatus, withPlanStatus } from '../ai/implementationPlan';
import { applyModelBrief, draftCreativeBrief, enforceBriefTokens } from '../ai/creativeBrief';
import { extractModelBriefStatement } from '../ai/modelBrief';
import { REVIEW_SYSTEM_PROMPT, buildReviewInstruction, reviewVerdict } from '../ai/beatReview';
import { auditDocQuality, buildRepairInstruction, formatAuditSummary } from '../ai/qualityLoop';
import { dealMusicBed, ensureSoundPlan } from '../ai/soundPlan';
import { applyMotionFloor } from '../ai/motionFloor';
import { applyLaunchFloor } from '../ai/launchFloor';
import { buildSalvageBatchCode, countCompleteBeatStatements, decideDurationAction, extractCompleteEditStatements, humanizeRejection, rescaleDocToDuration, sanitizeOwnerText } from '../ai/buildSalvage';
import { activityForStreamText } from './agentActivity';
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

/**
 * Structural conversation gate (plan §8): evaluated at the entry of the
 * provider-turn runner itself, not only in the composer submit path — a
 * greeting must be answered locally no matter which UI surface sent it
 * (export (11) showed a provider flight answering "Hey").
 */
export function conversationGateApplies(input: { text: string; mode: 'conversation' | 'storyboard' | 'build'; hasBlueprint: boolean }): boolean {
  return input.mode === 'conversation' && !input.hasBlueprint && isConversationOnlyPrompt(input.text);
}

export function buildFirstBeatInstruction(original: string, totalBeats?: number, targetSec?: number): string {
  return `Build this film ONE beat at a time. In THIS response emit only: (1) any patchProject setup (format, background, audio) and (2) the FIRST beat, complete — createBeat with a fresh ID (or patchBeat on beat 1) with its full artwork, rig casting, motion and narration only if this film is narrated (for a music-only film leave voiceoverLine empty and voiceover disabled — never write production notes there). Do NOT emit the remaining beats in this response: the app commits this beat, shows it on the canvas, and then asks you for the next beat automatically until the film is complete (${totalBeats ? `about ${totalBeats} beats` : 'the planned beat count'}${targetSec ? `, about ${targetSec} seconds in total` : ''}). Keep each response small and complete. Original request: ${original}`;
}

export function buildTruncationRetryPrompt(original: string): string {
  return `Your previous response was cut off by the provider output limit and nothing was applied. Rebuild in small parts: emit ONLY the first beat (or the first scoped change) for this request now — complete and valid. Do not emit the remaining beats in this response; the build continues automatically from what commits, and the owner can also say "continue". If a later message reports a validation error, fix exactly that field and re-emit the COMPLETE corrected batch for the original request — never shrink the build into a one-beat patch. Original request: ${original}`;
}

/** Historical API retained for callers; missing scenes are never fabricated. */
export function enforceVectorSequencePostcondition(candidate: MotionDoc, _base: MotionDoc, _prompt: string): MotionDoc { return candidate; }

interface Generation { id: string; project: ProjectRecord; signature: string; controller: AbortController; transactionId: string; replyId: string; attempt: number; committing: boolean; loggedRequests: Set<string>; prompt: string; failoverNote?: string; chunkedRebuild?: boolean; replyText?: string; committedAny?: boolean; lastAttempt?: { outcome: StreamOpenUIOutcome; system: string } }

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
    <article className={`m2m-agent-message ${entry.role === 'user' ? 'm2m-agent-user' : ''}`}>
      {entry.role !== 'user' && (
        <small>
          <Sparkles size={11} />
          {entry.role === 'agent' ? 'CO-DIRECTOR' : entry.role === 'card' ? 'CONTEXT' : 'SYSTEM'}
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
      {entry.openUiCode && (
        <OpenUIRailCardRenderer
          openUiCode={entry.openUiCode}
          isStreaming={false}
          cardState={entry.cardState}
          onAction={(event) => onAction(entry.id, entry.openUiCode!, event)}
        />
      )}
    </article>
  );
});
const inspectSchema = z.object({ beatId: z.string(), frameProgress: z.number().min(0).max(1).default(0.55) }).strict();
const digest = (value: string) => { let hash = 2166136261; for (const character of value) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619); return `fnv1a_${(hash >>> 0).toString(16)}`; };

export const AgentRailPanel: React.FC<{ planOnly?: boolean }> = ({ planOnly = false }) => {
  const [prompt, setPrompt] = useState(() => typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('prompt') ?? '');
  const [isStreaming, setIsStreaming] = useState(false);
  const [statusLabel, setStatusLabel] = useState('');
  const [retryPrompt, setRetryPrompt] = useState('');
  // Implementation Plan composer modes: 'paste' = next message is the owner's
  // own plan text; 'revise' = next message is revision notes for the plan.
  const [planInputMode, setPlanInputMode] = useState<'paste' | 'revise' | null>(null);
  const [planRetryBeat, setPlanRetryBeat] = useState<number | null>(null);
  const [urlBarOpen, setUrlBarOpen] = useState(false);
  const [brandUrlDraft, setBrandUrlDraft] = useState('');
  const [takesBarOpen, setTakesBarOpen] = useState(false);
  const [activeTakeId, setActiveTakeId] = useState<OrthogonalBeatVariation['id'] | null>(null);
  // The plan panel rests MINIMISED so it can never block the chat (owner
  // directive) — with two choreographed exceptions: it auto-EXPANDS when a
  // plan is offered for a decision, and auto-MINIMISES when approved. It
  // also collapses when the owner leaves the Director tab. Manual toggle
  // works at any other time.
  const [planExpanded, setPlanExpanded] = useState(false);
  const generationRef = useRef<Generation | null>(null);
  const videoRef = useRef<HTMLInputElement>(null); const feedRef = useRef<HTMLDivElement>(null);
  const activeProject = useStudioStore((state) => state.activeProject);
  const selectedBeatId = useStudioStore((state) => state.selectedBeatId);
  const selectedLayerId = useStudioStore((state) => state.selectedLayerId);
  const byok = useStudioStore((state) => state.byok);
  const profiles = useStudioStore((state) => state.byokProfiles);
  const transaction = useStudioStore((state) => state.agentStageTransaction);
  const receipt = useStudioStore((state) => state.agentLastReceipt);
  const mobileActiveTab = useStudioStore((state) => state.mobileActiveTab);
  const desktopLeftTab = useStudioStore((state) => state.desktopLeftTab);
  const state = () => useStudioStore.getState();
  const current = (g: Generation, requireBase = true) => generationRef.current?.id === g.id && !g.controller.signal.aborted && state().activeProject?.id === g.project.id && (!requireBase || state().isAgentStageStreamCurrent(g.transactionId));

  const stop = (message = 'Generation cancelled. No partial changes were applied.') => {
    const g = generationRef.current;
    generationRef.current = null;
    if (g) { g.controller.abort(); state().cancelAgentStageStream(g.transactionId); if (state().activeProject?.id === g.project.id) state().updateRailCard(g.replyId, { text: message, openUiCode: '', cardState: 'notes_requested' }); }
    setIsStreaming(false); setStatusLabel(message);
  };
  useEffect(() => {
    const projectId = activeProject?.id;
    return () => { const g = generationRef.current; if (g && g.project.id === projectId) { generationRef.current = null; g.controller.abort(); state().cancelAgentStageStream(g.transactionId); } };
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
  const canStream = Boolean(byok.model.trim() && (byok.apiKey.trim() || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/.test(byok.baseUrl)));
  const discovered = profiles[byok.providerId]?.discoveredModels.find((model) => model.id === byok.model);
  const vision = () => isVisionCapableModel(byok.providerId, byok.model, byok.visionPreference, discovered?.supportsVision);

  const begin = (text: string, echo = true): Generation => {
    if (generationRef.current) stop();
    const project = state().activeProject!;
    const transactionId = state().beginAgentStageStream(); if (!transactionId) throw new Error('Open a project first.');
    if (echo) state().appendRailMessage('user', text);
    const ownerDecision = extractOwnerDecision(text); if (ownerDecision) state().recordIntentDecision(ownerDecision);
    const replyId = state().appendRailCard({ text: '' });
    const g: Generation = { id: crypto.randomUUID(), project, signature: JSON.stringify(project.doc), controller: new AbortController(), transactionId, replyId, attempt: 0, committing: false, loggedRequests: new Set(), prompt: text };
    generationRef.current = g; setIsStreaming(true); setRetryPrompt(''); setPlanRetryBeat(null); setStatusLabel('Looking at your project…');
    return g;
  };
  const finish = (g: Generation) => {
    if (generationRef.current?.id !== g.id) return;
    generationRef.current = null; setIsStreaming(false); setStatusLabel('');
    // Live-follow wrap-up (v0.08.05): after a working turn, return the canvas
    // to the first beat so the owner watches the film from the top.
    if (g.committedAny) { const project = state().activeProject; if (project?.id === g.project.id && project.doc.beats[0]) state().selectBeat(project.doc.beats[0].id); }
  };
  const fail = (g: Generation, message: string, originalPrompt = '') => {
    state().cancelAgentStageStream(g.transactionId);
    // Chat hygiene (v0.08.02): the owner never sees raw errors or JSON — the
    // full detail stays in the flight log; the card gets plain language.
    // Final guarantee (owner directive): if any brace/bracket payload
    // survives sanitising, the owner gets a plain sentence, never the JSON.
    const cleaned = sanitizeOwnerText(message);
    let safeMessage = /[{[]/.test(cleaned)
      ? 'Something went wrong with that request. Try again, or ask for a smaller change.'
      : cleaned;
    if (g.committedAny) {
      const savedBeats = state().activeProject?.doc.beats.length ?? g.project.doc.beats.length;
      safeMessage = `Saved ${savedBeats} beat(s) so far before the provider stopped (${safeMessage}). Say "continue" or press Retry to finish the remaining beats without losing your work.`;
    }
    if (state().activeProject?.id === g.project.id) state().updateRailCard(g.replyId, { text: safeMessage, openUiCode: '', cardState: 'notes_requested' });
    if (originalPrompt && generationRef.current?.id === g.id) setRetryPrompt(originalPrompt);
  };
  const log = (g: Generation, outcome: StreamOpenUIOutcome, system: string, phase: AIFlightEntry['phase'], execution: NonNullable<AIFlightEntry['execution']>, compiled?: OpenUICompileResult, snapshot?: AIFlightEntry['snapshot'], retried = false, diagnostics?: Pick<AIFlightEntry, 'judgeRawText' | 'judgeOutcome' | 'judgeScore' | 'effectiveConfig'>) => {
    if (g.loggedRequests.has(outcome.requestId)) return;
    g.loggedRequests.add(outcome.requestId);
    if (g.lastAttempt?.outcome.requestId === outcome.requestId) system = g.lastAttempt.system;
    const index = g.attempt++;
    // Record the provider ACTUALLY used: after a failover the store's byok has
    // switched, while this turn's closures still hold the original (F12).
    const liveByok = state().byok;
    state().recordAIFlight({ turnId: `${g.id}-${index}`, generationId: g.id, requestId: outcome.requestId, attemptIndex: index, at: Date.now(), phase, provider: liveByok.providerId, model: liveByok.model, httpStatus: outcome.httpStatus, finishReason: outcome.finishReason, inputChars: system.length, snapshot,
      timing: { ttftMs: outcome.ttftMs, totalMs: outcome.totalMs, streamChunks: outcome.streamChunks, aborted: outcome.aborted }, usage: { promptTokens: outcome.promptTokens, completionTokens: outcome.completionTokens, reasoningCharsStripped: outcome.reasoningCharsStripped },
      promptDigest: { systemPromptHash: digest(system), aspectRatio: g.project.doc.format.aspectRatio, renderMode: g.project.doc.renderMode, beatCount: g.project.doc.beats.length, lockedPaths: Object.keys(g.project.doc.locks).filter((key) => g.project.doc.locks[key]) }, rawModelOutput: outcome.rawText,
      openUiParse: { validStatements: compiled?.telemetry.validStatements ?? 0, recoveredStatements: compiled?.telemetry.recoveredStatements ?? 0, syntaxWarnings: compiled?.telemetry.syntaxWarnings ?? [], unknownComponents: compiled?.telemetry.unknownComponents ?? [] },
      linterReactions: { autoHealed: compiled?.telemetry.autoHealed ?? [], rejectedOps: compiled?.telemetry.rejectedOps ?? [], autoRetryTriggered: retried }, error: outcome.error, execution, ...diagnostics }, g.project.id);
  };
  const request = async (g: Generation, system: string, text: string, imageDataUrl?: string, creative = false, override?: { byok: ByokConfig; discoveredModel?: DiscoveredModel }, cacheBlocks?: PromptCacheBlock[]) => {
    const activeByok = override?.byok ?? byok;
    const activeDiscovered = override ? override.discoveredModel : discovered;
    const activeProvider = AI_PROVIDER_PRESETS.find((item) => item.id === activeByok.providerId) ?? provider;
    const budget = computeMessageBudget({ systemChars: system.length, userChars: text.length, contextLength: activeDiscovered?.contextLength, modelMaxOutputTokens: activeDiscovered?.maxOutputTokens });
    const available = budget.available;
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
    const uiPushDue = () => { const now = Date.now(); if (now - lastUiPushMs < 150) return false; lastUiPushMs = now; return true; };
    const outcome: StreamOpenUIOutcome = available < 512 ? { ok: false, httpStatus: null, rawText: '', ttftMs: null, totalMs: 0, streamChunks: 0, aborted: false, completed: false, requestId: crypto.randomUUID(), reasoningCharsStripped: 0, error: { code: 'context_budget_exceeded', message: 'This project context exceeds the selected model budget. Inspect a smaller scope or select a larger-context model; no context was silently discarded.' } } : await streamByokOpenUI({ byok: activeByok, system, userPrompt: text, imageDataUrl, cacheBlocks: resolvedCacheBlocks, reasoningEffort: activeByok.reasoningEffort ?? 'medium', temperature: creative ? 0.7 : 0.35, maxOutputTokens: Math.max(512, (g as Generation & { outputBudgetBoost?: boolean }).outputBudgetBoost ? Math.min(16_384, Math.max(4_096, budget.maxOutputTokens * 3)) : budget.maxOutputTokens), signal: g.controller.signal,
    onProgress: (_ms) => { if (current(g) && uiPushDue()) setStatusLabel(`Waiting for ${activeProvider.name}…`); },
    onReasoning: (_chars) => { if (current(g) && uiPushDue()) setStatusLabel('Thinking…'); },
    onText: (text) => { if (!current(g) || !uiPushDue()) return; const parsed = parseCoDirectorStream(text); const activity = activityForStreamText(text); if (activity) setStatusLabel(activity); else if (parsed.actionKind !== 'none') setStatusLabel('Composing…'); // Live activity bar: what the stream is doing right now.
      // Preserve the model's markdown prose as it writes; only fall back to a
      // neutral line before any prose exists (v0.08.02).
      state().updateRailCard(g.replyId, { text: parsed.replyText?.trim() ? sanitizeOwnerText(parsed.replyText) : 'Preparing a proposal. No changes have been applied yet.' }); },
    });
    g.lastAttempt = { outcome, system };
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
    const rec = reconcilePlanWithDoc(plan, project.doc, project.buildMode ?? 'manual', changedLayerIds);
    if (rec.changed) state().setImplementationPlan(rec.plan, { summary: 'Plan updated to match the canvas.', source: 'system' });
  };

  const apply = async (g: Generation, candidate: MotionDoc, summary: string, audio = false, extraNote = ''): Promise<AgentChangeReceipt> => {
    let note = ''; let doc = candidate;
    // Live activity (v0.08.02): the purple bar tracks the real commit phases.
    const phase = (label: string) => { if (current(g, false)) setStatusLabel(label); };
    phase(audio ? 'Finding music & sounds…' : 'Directing the scene…');
    if (audio) try { const resolved = await resolveAudio(g, candidate); doc = resolved.doc; note = resolved.note; } catch (error) { if (!current(g)) throw error; doc = { ...candidate, audio: g.project.doc.audio }; note = 'Audio lookup failed; existing audio was preserved.'; }
    phase('Directing the motion…');
    if (extraNote) note = note ? `${note} ${extraNote}` : extraNote;
    // Internal quality machinery (brief token enforcement, motion/launch
    // floors, music/background dealers, sound-plan guarantee) still RUNS —
    // but its diagnostics never reach the chat any more (owner directive:
    // purge the jargon). They live in the flight log and diagnostics export;
    // the chat receipt below is one short plain sentence.
    const brief = g.project.creativeBrief;
    const activeSkill = doc.tasteSkillId ? getSkillById(doc.tasteSkillId) : undefined;
    if (brief) doc = enforceBriefTokens(doc, brief).doc;
    if (brief) doc = applyMotionFloor(doc, brief).doc;
    if (brief) doc = applyLaunchFloor(doc, brief).doc;
    if (brief) {
      if (!doc.tasteSkillId) {
        doc = applyBackgroundFloor(doc, g.project.doc, brief).doc;
      }
      doc = dealMusicBed(doc, g.project.doc, brief).doc;
    }
    if (activeSkill?.components?.length) {
      doc = hydrateDocSkillComponents(doc, activeSkill.components).doc;
    }
    if (activeSkill) {
      doc = enforceSkillRulesOnDoc(doc, activeSkill).doc;
    }
    doc = autoFixLowContrastText(doc).doc;
    // Phase 1 quality loop: deterministic audit of the exact doc about to
    // commit (heal+lint+design+overlaps). Advisory at this layer — the
    // repair round runs in reviewCommitted — but the summary is recorded
    // on the flight receipt extraNote so diagnostics always show the audit.
    try {
      const preCommitAudit = auditDocQuality(doc, { base: g.project.doc, brief });
      note = note ? `${note} Quality audit: ${formatAuditSummary(preCommitAudit)}.` : `Quality audit: ${formatAuditSummary(preCommitAudit)}.`;
    } catch { /* audit is advisory; never block a commit */ }
    doc = ensureSoundPlan(doc, g.project.doc).doc;
    // The one sound fact the owner needs in plain words: narration exists but
    // the voice clips are still generating.
    let voiceNote = '';
    if (doc.audio.voiceoverEnabled) {
      const pendingVoice = doc.beats.filter((beat) => beat.voiceoverLine?.trim() && !beat.voiceoverAudioDataUrl).length;
      if (pendingVoice) voiceNote = 'The voiceover is still generating — wait a few seconds before exporting if you need the voice.';
    }
    if (g.failoverNote) note = note ? `${note} ${g.failoverNote}` : g.failoverNote;
    const guard = guardFinishedBeats(g.project.doc, doc, ensureIntentLedger(g.project.intentLedger), g.prompt);
    if (!current(g)) throw new Error('The project changed or generation was cancelled. No late changes were applied.');
    phase('Applying to your stage…');
    g.committing = true;
    const result = guard.blockedBeatIds.length
      ? state().commitAgentStageStream('agent_explicit_edit', summary, doc, g.transactionId, false, true)
      : state().commitAgentStageStream('agent_explicit_edit', summary, doc, g.transactionId);
    if (result.status === 'committed') {
      g.committedAny = true;
      // Live canvas follow (v0.08.05): while the agent works, the stage
      // navigates to the beat just built or changed — the owner watches the
      // film assemble beat by beat. Only the canvas moves; the owner's sheet
      // tab and scroll position are never touched.
      const changedBeat = result.changedLayerIds.length ? doc.beats.find((beat) => beat.layers.some((layer) => result.changedLayerIds.includes(layer.id))) : undefined;
      const navBeat = changedBeat ?? [...doc.beats].reverse().find((beat) => beat.layers.length);
      if (navBeat && state().activeProject?.id === g.project.id) state().selectBeat(navBeat.id);
    }
    if (g.chunkedRebuild && result.status === 'committed') { for (const beat of doc.beats) if (beat.id !== doc.beats[0]?.id) state().setBeatProgress(beat.id, 'in-progress', 'Building in parts.'); note = `${note ? `${note} ` : ''}Building in parts — say "continue" if anything is missing.`; }
    if (state().activeProject?.id === g.project.id) {
      // The model's markdown reply is preserved at the top; the app receipt
      // (one short plain sentence, owner directive) follows it — the guard,
      // QA scores and internal notes stay out of the chat from here on.
      const extras = [note, voiceNote].filter(Boolean).join('\n');
      const receipt = sanitizeOwnerText(`${plainCommitMessage(result)}${extras ? `\n${extras}` : ''}`);
      const reply = g.replyText?.trim() ? sanitizeOwnerText(g.replyText) : '';
      state().updateRailCard(g.replyId, { text: reply ? `${reply}\n\n${receipt}` : receipt, openUiCode: '', cardState: result.status === 'committed' ? 'completed' : 'pending' });
    }
    // The plan must always match the canvas, whichever road built the work:
    // a commit that built into pending plan beats ticks them here.
    if (result.status === 'committed') syncPlanAfterExternalCommit(new Set(result.changedLayerIds));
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
  const reviewCommitted = async (g: Generation, text: string, changedLayerIds: string[], mode: 'build' | 'patch', base: StreamOpenUIOutcome, system: string): Promise<void> => {
    let last = base;
    const finish = (status: NonNullable<AIFlightEntry['execution']>['status'], message: string, compiled?: OpenUICompileResult, receipt?: AgentChangeReceipt) => {
      if (!current(g, false)) return;
      log(g, { ...last, requestId: `${last.requestId}:review` }, system, mode, { status, message: `Review pass: ${message}`, changedFields: receipt?.changedFields, changedLayerIds: receipt?.changedLayerIds }, compiled);
    };
    const fresh = state().activeProject;
    if (!fresh || fresh.id !== g.project.id) return;
    const beatId = fresh.doc.beats.find((beat) => beat.layers.some((layer) => changedLayerIds.includes(layer.id)))?.id ?? fresh.doc.beats[0]?.id;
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
    setStatusLabel('Reviewing 3-frame contact sheet…');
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
    const compiled = compileOpenUILangToDoc({ rawModelOutput: parsed.openUiCode, baseDoc: latest.doc, isPatch: true, assetLibrary: latest.assetLibrary });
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

  // Auto judge-gate on commit (fix 2): after a build commits, a blind judge
  // (text descriptions only — works for non-vision providers too) scores the
  // changed beats. Fail → ONE builder revision round scoped to the changed
  // beat(s); the committed work always stands if anything goes wrong.
  const judgeGateCommitted = async (g: Generation, text: string, changedLayerIds: string[], mode: 'build' | 'patch', base: StreamOpenUIOutcome, system: string): Promise<void> => {
    const fresh = state().activeProject;
    if (!fresh || fresh.id !== g.project.id || !changedLayerIds.length) return;
    const beatId = fresh.doc.beats.find((beat) => beat.layers.some((layer) => changedLayerIds.includes(layer.id)))?.id ?? fresh.doc.beats[0]?.id;
    if (!beatId) return;
    let judgeDiag: Pick<AIFlightEntry, 'judgeRawText' | 'judgeOutcome' | 'judgeScore' | 'effectiveConfig'> | undefined;
    const finish = (status: NonNullable<AIFlightEntry['execution']>['status'], message: string, compiled?: OpenUICompileResult) => {
      if (!current(g, false)) return;
      log(g, { ...base, requestId: `${base.requestId}:judge` }, system, mode, { status, message: `Judge gate: ${message}` }, compiled, undefined, false, judgeDiag);
    };
    let verdict: Awaited<ReturnType<typeof runBlindJudge>>;
    try {
      setStatusLabel('Blind judge checking the build…');
      const transport: JudgeTransport = async (sys, user) => {
        const liveByok = state().byok;
        const enriched = enrichDiscoveredModel(liveByok.providerId, { id: liveByok.model, label: liveByok.model, supportsStructuredOutput: discovered?.supportsStructuredOutput });
        const wantStructured = enriched.supportsStructuredOutput === true && !structuredOutputRejected(liveByok.providerId, liveByok.model);
        let outcome = await streamByokOpenUI({ byok: liveByok, system: sys, userPrompt: user, temperature: 0.2, maxOutputTokens: 512, signal: g.controller.signal, ...(wantStructured ? { structuredContract: JUDGE_VERDICT_CONTRACT } : {}) });
        let modeUsed: 'structured' | 'prompted-fallback' | 'none' = wantStructured ? 'structured' : 'none';
        if (wantStructured && !outcome.ok) {
          // H8: one demotion + prompted retry — a capability guess must never
          // cost the verdict (or the committed build) outright.
          noteStructuredOutputRejected(liveByok.providerId, liveByok.model);
          outcome = await streamByokOpenUI({ byok: liveByok, system: sys, userPrompt: user, temperature: 0.2, maxOutputTokens: 512, signal: g.controller.signal });
          modeUsed = 'prompted-fallback';
        }
        judgeDiag = {
          judgeRawText: outcome.rawText.slice(0, 8000),
          effectiveConfig: { temperature: 0.2, maxOutputTokens: 512, transport: /localhost|127\.0\.0\.1/.test(liveByok.baseUrl) ? 'local-direct' : 'proxy', structuredMode: modeUsed },
          ...(outcome.finishReason && /length|max_tokens/i.test(outcome.finishReason) ? { judgeOutcome: 'truncated' as const } : {}),
        };
        if (!outcome.ok) judgeDiag.judgeOutcome = 'call-failed';
        return outcome.rawText;
      };
      verdict = await runBlindJudge(transport, describeChangedBeatsForJudge(fresh.doc, changedLayerIds), fresh.creativeBrief);
    } catch {
      judgeDiag = { ...(judgeDiag ?? {}), judgeOutcome: 'call-failed' };
      finish('failed', 'the judge did not answer, so the committed change stands.');
      return;
    }
    if (!current(g, false)) return;
    const intendedKind = fresh.creativeBrief?.subjectKind ?? 'general';
    const policy = judgeFixPolicy(0, verdict, intendedKind);
    if (policy === 'accept') { finish('reply', `passed (${verdict!.score}/10, subject recognized).`); return; }
    if (!verdict) { if (!judgeDiag?.judgeOutcome) judgeDiag = { ...(judgeDiag ?? {}), judgeOutcome: 'unparseable' }; finish('failed', 'no structured verdict, so the committed change stands.'); return; }
    judgeDiag = { ...(judgeDiag ?? {}), judgeOutcome: (policy as string) === 'accept' ? 'parsed-pass' : 'parsed-fail', judgeScore: verdict.score };
    const revision = buildJudgeRevisionInstruction(verdict, beatId);
    // Phase 1: when the deterministic audit also fails, hand the builder
    // the measured repair lines alongside the judge's creative notes.
    let auditRepair = '';
    try {
      const audit = auditDocQuality(fresh.doc, { brief: fresh.creativeBrief });
      if (!audit.pass) auditRepair = `\n\n${buildRepairInstruction(audit, { beatId, request: text })}`;
    } catch { /* advisory */ }
    setStatusLabel('Judge asked for one revision…');
    const outcome = await request(g, system, `${revision.instruction}${auditRepair}\n\nOriginal request: ${text}`, undefined, true);
    if (!outcome.ok) { finish('failed', `judge scored ${verdict.score}/10 but the revision request failed; the committed change stands.`); return; }
    const parsed = parseCoDirectorStream(outcome.rawText);
    if (!parsed.openUiCode) { finish('reply', `judge scored ${verdict.score}/10; no revision batch returned, committed change stands.`); return; }
    const latest = state().activeProject;
    if (!latest || latest.id !== g.project.id || !current(g)) return;
    const compiled = compileOpenUILangToDoc({ rawModelOutput: parsed.openUiCode, baseDoc: latest.doc, isPatch: true, assetLibrary: latest.assetLibrary });
    if (!compiled.ok || !compiled.doc) { finish('rejected', `the judge revision was rejected (${compiled.telemetry.rejectedOps[0] ?? compiled.telemetry.syntaxWarnings[0] ?? 'unreadable'}). The committed change stands.`, compiled); return; }
    const allowed = new Set(describeChangedBeatsForJudge(latest.doc, changedLayerIds).length ? latest.doc.beats.filter((beat) => beat.layers.some((layer) => changedLayerIds.includes(layer.id))).map((beat) => beat.id) : [beatId]);
    const touchesOther = compiled.doc.beats.length !== latest.doc.beats.length
      || latest.doc.beats.some((b) => !allowed.has(b.id) && JSON.stringify(b) !== JSON.stringify(compiled.doc!.beats.find((x) => x.id === b.id)));
    if (touchesOther) { finish('rejected', 'the judge revision changed other beats, so it was not applied. The committed change stands.', compiled); return; }
    const receipt = await apply(g, compiled.doc, `Judge revision: ${text}`, false, `Judge revision (was ${verdict.score}/10).`);
    finish(receipt.status, `revised after judge ${verdict.score}/10. ${receipt.message}`, compiled);
  };

  const run = async (text: string, mode: 'conversation' | 'storyboard' | 'build' = 'conversation', blueprint?: { code: string; count: number }, referenceImage?: string) => {
    // Structural conversation gate (plan §8): enforced here, at the runner's
    // entry, so no UI surface can route a greeting into a provider turn.
    if (conversationGateApplies({ text, mode, hasBlueprint: Boolean(blueprint) })) {
      state().appendRailMessage('user', text);
      state().appendRailMessage('agent', conversationOnlyReply(text));
      return;
    }
    if (!canStream) { state().appendRailMessage('user', text); state().appendRailMessage('agent', 'Configure a provider and model for original creative direction. No canned film or built-in 3D asset was substituted. Manual vector tools and user GLB uploads remain available.'); return; }
    // Phase 6 engagement fix: a Creative Brief must exist for EVERY build path, not only
    // storyboard-approved ones. Draft it deterministically before the turn starts so the
    // prompt, token enforcement and Creative QA all engage on this very turn.
    const projectNow = state().activeProject;
    if (projectNow && !projectNow.creativeBrief) { try { state().setCreativeBrief(draftCreativeBrief(projectNow.doc, text, projectNow.id)); } catch { /* brief is advisory; never block a turn */ } }
    const g = begin(text); let image: string | undefined = referenceImage; let snapshot: AIFlightEntry['snapshot'];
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
        const expected = blueprint?.count ?? parseRequestedBeatCount(text, mode === 'build' ? undefined : g.project.doc.beats.length);
        const promptCacheBlocks = mode === 'storyboard'
          ? undefined
          : buildCoDirectorCacheBlocks({ project: g.project, selectedBeatId, selectedLayerId, userPrompt: text, hasVisionImageAttached: Boolean(image), snapshotDescription: snapshot?.source === 'canonical-renderer' ? `Beat ID ${snapshot.beatId}, frame progress ${snapshot.frameProgress}.` : undefined });
        const system = mode === 'storyboard' ? buildStoryboardSystemPrompt({ aspectRatio: g.project.doc.format.aspectRatio, renderMode: g.project.doc.renderMode, durationDirective: buildDurationPacingContract(parseRequestedFilmDurationSec(text)) })
          : promptCacheBlocks!.map((b) => b.text).join('\n\n');
        // Foundation audit §4.4: continuation rounds of a chunked build carry
        // the compact committed-beats summary, not the full rail history.
        const history = g.chunkedRebuild && round > 0 ? formatCommittedBeatsSummary(g.project.doc) : formatRecentRailHistory(g.project);
        const instruction = [history, round === scopedRound ? (truncationRetried ? buildTruncationRetryPrompt(text) : buildFirstBeatInstruction(text, plannedBeatTotal, targetDurationSec ?? undefined)) : `Current owner request: ${text}`, blueprint ? `Approved storyboard (${blueprint.count} shots). Construct these exact concepts as editable artwork; preserve the plan's count, timings and meaning:\n${blueprint.code}` : '', inspection, expected && round !== scopedRound ? `Required final complete beat count: ${expected}.` : ''].filter(Boolean).join('\n\n');
        let outcome = await request(g, system, instruction, image, mode !== 'conversation', undefined, promptCacheBlocks);
        if (!outcome.ok && image && [400, 415, 422].includes(outcome.httpStatus ?? 0) && current(g)) {
          log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: 'failed', message: 'Image input was rejected. Retrying once with structured facts only.' }, undefined, snapshot);
          markEndpointTextOnly(byok.providerId, byok.model); image = undefined; snapshot = snapshot ? { ...snapshot, source: 'none', hash: undefined } : undefined;
          const textCacheBlocks = buildCoDirectorCacheBlocks({ project: g.project, selectedBeatId, selectedLayerId, userPrompt: text, hasVisionImageAttached: false });
          const textSystem = textCacheBlocks.map((b) => b.text).join('\n\n');
          outcome = await request(g, textSystem, instruction, undefined, mode !== 'conversation', undefined, textCacheBlocks);
        }
        // OpenCode SessionRetry: transient provider failures (429, 5xx, idle/first-progress
        // timeout with zero output) automatically back off and retry up to 2 times on the
        // same model instead of dying silently after a single hiccup.
        for (let retryAttempt = 1; retryAttempt <= 2; retryAttempt++) {
          if (outcome.ok || outcome.aborted || !current(g)) break;
          const zeroOutputTransient =
            (outcome.retryable || outcome.error?.code === 'first_progress_timeout' || outcome.error?.code === 'idle_timeout') &&
            outcome.streamChunks === 0;
          if (!zeroOutputTransient) break;
          const delayMs = Math.min(8000, computeRetryDelayMs(retryAttempt, outcome.retryAfterMs));
          const delaySec = Math.max(1, Math.round(delayMs / 1000));
          log(g, outcome, system, mode === 'build' ? 'build' : 'patch', {
            status: 'failed',
            message: `Transient provider issue (${outcome.error?.code ?? 'timeout'}); retrying automatically in ${delaySec}s (attempt ${retryAttempt + 1}/3).`,
          }, undefined, snapshot, true);
          setStatusLabel(`Provider busy — retrying in ${delaySec}s (${retryAttempt + 1}/3)…`);
          await new Promise<void>((resolve) => {
            const timer = window.setTimeout(resolve, delayMs);
            g.controller.signal.addEventListener('abort', () => { window.clearTimeout(timer); resolve(); }, { once: true });
          });
          if (!current(g) || g.controller.signal.aborted) break;
          setStatusLabel(`Retrying with ${byok.model} (attempt ${retryAttempt + 1}/3)…`);
          outcome = await request(g, system, instruction, image, mode !== 'conversation', undefined, promptCacheBlocks);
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
          setStatusLabel('Retrying for a visible reply…');
          outcome = await request(
            g,
            system,
            `${instruction}\n\nIMPORTANT: Your previous response had no visible text. Answer the owner directly in plain text (or emit one complete action fence if an edit was requested).`,
            image,
            mode !== 'conversation',
          );
        }
        // Creative brief: the model's own setBrief statement changes the brief, never the film.
        if (outcome.ok && current(g) && /setBrief/.test(outcome.rawText)) {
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
        if (!outcome.ok && !outcome.aborted && current(g) && outcome.rawText && outcome.rawText.trim().length > 40) {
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
                  if (current(g)) setStatusLabel(`Building beat ${freshProject.doc.beats.length + 1}…`);
                  salvaged = true;
                } else if (result.status === 'committed') { return; }
            } catch { /* salvage is best-effort; fall through to the scoped retry */ }
            }
          }
        }
        if (salvaged) continue;
        // F6 (export 9, entry 2): a truncation with NO visible text at the
        // token cap (streamChunks 0, completionTokens 16384) means the
        // provider burned the budget before any film text arrived — there
        // is nothing to salvage or scope. It falls through to the scoped
        // retry below ON THE SAME MODEL (no-switch law: providers are never
        // changed without the owner's instruction).
        if (!outcome.ok && outcome.error?.code === 'output_truncated' && !invisibleBurnRetried && current(g) && !(outcome.rawText ?? '').trim() && (outcome.completionTokens ?? 0) >= 8000) {
          invisibleBurnRetried = true;
          log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: 'failed', message: 'Provider output hit its limit with no visible content (the budget was burned before any film text arrived). Retrying once with a scoped first-part instruction on the same model.' }, undefined, snapshot);
          if (current(g)) setStatusLabel('Retrying in smaller parts…');
        }
        if (!outcome.ok && outcome.error?.code === 'output_truncated' && !truncationRetried && current(g)) {
          truncationRetried = true; scopedRound = round; g.chunkedRebuild = true;
      (g as Generation & { outputBudgetBoost?: boolean }).outputBudgetBoost = true;
          log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: 'failed', message: 'Provider output hit its limit; retrying once with a scoped first-part instruction. Nothing was applied from the truncated response.' }, undefined, snapshot);
          if (current(g)) setStatusLabel('Retrying in smaller parts…');
          continue;
        }
        if (!outcome.ok || !current(g)) {
          const message = outcome.aborted || g.controller.signal.aborted
            ? 'Generation cancelled. No partial changes were applied.'
            : outcome.error?.code === 'empty_stream'
              ? `The provider (${byok.model}) returned an empty response${outcome.reasoningCharsStripped ? ' after reasoning' : ''}. Try again or switch model.`
              : outcome.error?.code === 'output_truncated'
                ? 'The provider hit its output limit twice, so no partial work was applied. Ask for a beat-by-beat rebuild (e.g. "rebuild beat 1"), then say "continue" for each next beat.'
                : outcome.error?.code === 'provider_rate_limited'
                  ? 'The provider is rate-limited right now. No changes were applied — give it a moment, or switch provider or model and try again.'
                  : outcome.error?.code === 'provider_upstream_5xx'
                    ? 'The provider is temporarily unavailable. No changes were applied — try again in a moment, or switch provider or model.'
                    : 'The provider request did not complete. No changes were applied — try again, or switch provider or model.';
          log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: outcome.aborted ? 'cancelled' : 'failed', message }, undefined, snapshot); fail(g, message, text); return;
        }
        const parsed = parseCoDirectorStream(outcome.rawText);
        if (parsed.validationError || parsed.inCodeBlock) { const message = parsed.validationError ?? 'The action block was not complete. No partial changes were applied.'; log(g, outcome, system, 'patch', { status: 'rejected', message }); fail(g, message, text); return; }
        if (conversationOnly && parsed.actionKind !== 'none') {
          state().cancelAgentStageStream(g.transactionId);
          const fallbackAnswer = isConversationOnlyPrompt(text)
            ? conversationOnlyReply(text)
            : /\bduplicate\b/i.test(text)
              ? 'Yes — I can duplicate existing layers on your canvas and arrange them whenever you ask.'
              : 'Answered as a read-only question without modifying your canvas.';
          state().updateRailCard(g.replyId, { text: `${sanitizeOwnerText(parsed.replyText.trim() || fallbackAnswer)}\n\nNo document changes were applied.`, openUiCode: '' });
          log(g, outcome, system, 'patch', { status: 'reply', message: 'Conversation-only prompt; provider action suppressed; document unchanged.' }, undefined, snapshot);
          return;
        }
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
              setStatusLabel('Correcting the draft…');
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
            setStatusLabel('Refining the layout…');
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
            if (vision()) await reviewCommitted(g, text, result.changedLayerIds, mode === 'build' ? 'build' : 'patch', outcome, system);
            else await judgeGateCommitted(g, text, result.changedLayerIds, mode === 'build' ? 'build' : 'patch', outcome, system);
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
            if (current(g)) setStatusLabel(`Building beat ${freshProject.doc.beats.length + 1} of the film…`);
            continue;
          }
          return;
        }
        if (mode === 'build') { const message = 'The provider did not return a complete build action. The approved storyboard and document were preserved.'; log(g, outcome, system, 'build', { status: 'rejected', message }); fail(g, message, text); return; }
        state().cancelAgentStageStream(g.transactionId);
        const safeReply = sanitizeOwnerText(parsed.replyText).trim();
        state().updateRailCard(g.replyId, {
          text: `${safeReply || 'The provider returned no visible reply. Please try again or switch model.'}\n\nNo document changes were applied.`,
          openUiCode: '',
        });
        log(g, outcome, system, 'patch', { status: 'reply', message: safeReply ? 'Conversation only; document unchanged.' : 'Empty visible reply from provider.' }, undefined, snapshot);
        return;
      }
      if (committedChunks) { state().updateRailCard(g.replyId, { text: `Build paused after ${state().activeProject?.doc.beats.length ?? 0} beat(s) (request budget reached). Say "continue" to keep building — nothing is lost.`, openUiCode: '', cardState: 'pending' }); }
      else fail(g, 'The bounded inspection sequence ended without a complete action. No changes were applied.', text);
    } catch (error) { const message = error instanceof Error ? error.message : 'Generation failed safely.'; if (g.lastAttempt) log(g, g.lastAttempt.outcome, g.lastAttempt.system, mode === 'build' ? 'build' : 'patch', { status: g.controller.signal.aborted ? 'cancelled' : 'rejected', message }, undefined, snapshot); fail(g, message, text); }
    finally { finish(g); }
  };

  // ── Implementation Plan (plan-first building) ─────────────────────────────
  // Law: builds start as a plan the owner approves; the agent then builds
  // exactly one plan beat per provider turn, enforced by the app (beat-scope
  // compile), halting after each beat in Manual mode (the default) and only
  // for plan-change decisions in Auto mode. The app holds the plan.

  const draftPlan = async (text: string, opts?: { image?: string; revisionNotes?: string; ownerPlanText?: string; basePlan?: ImplementationPlan; displayPrompt?: string }) => {
    if (!canStream) { state().appendRailMessage('user', text); state().appendRailMessage('agent', 'Configure a provider and model so I can draft the plan. Nothing was built.'); return; }
    const projectNow = state().activeProject;
    if (projectNow && !projectNow.creativeBrief) { try { state().setCreativeBrief(draftCreativeBrief(projectNow.doc, text, projectNow.id)); } catch { /* brief is advisory; never block a turn */ } }
    const g = begin(opts?.displayPrompt ?? text);
    try {
      const system = buildStoryboardSystemPrompt({ aspectRatio: g.project.doc.format.aspectRatio, renderMode: g.project.doc.renderMode, durationDirective: buildDurationPacingContract(parseRequestedFilmDurationSec(text)), previousSummary: opts?.basePlan ? formatPlanForPrompt(opts.basePlan, 0) : undefined });
      const instruction = opts?.ownerPlanText
        ? buildPlanStructureInstruction(opts.ownerPlanText)
        : opts?.revisionNotes
          ? `Revise the current Implementation Plan using the owner's notes. Return the COMPLETE revised StoryboardBlueprint. Change only what the notes ask for; preserve the intent of beats already built. Do not build anything — this turn only revises the plan.\n\nCURRENT PLAN:\n${formatPlanForPrompt(opts.basePlan!, 0)}\n\nOWNER NOTES: ${opts.revisionNotes}`
          : `Draft the Implementation Plan for this request: a StoryboardBlueprint whose beats each carry a headline, a narration line, and specific what-moves-and-camera direction (artwork construction, composition, choreography). Include the film's one-sentence promise and its sound plan. Do NOT build anything — this turn only plans.\n\nOwner request: ${text}`;
      setStatusLabel(opts?.basePlan ? 'Revising the plan…' : 'Drafting the plan…');
      let outcome = await request(g, system, instruction, opts?.image, true);
      // A provider that sends nothing within the first-progress budget gets one more attempt. The first attempt is logged.
      if (!outcome.ok && outcome.error?.code === 'first_progress_timeout' && outcome.streamChunks === 0 && !outcome.aborted && current(g)) {
        log(g, outcome, system, 'storyboard', { status: 'failed', message: 'The provider sent nothing in time. Trying the plan once more.' });
        setStatusLabel('The provider is slow. Trying the plan once more…');
        outcome = await request(g, system, instruction, opts?.image, true);
      }
      if (!outcome.ok || !current(g)) {
        log(g, outcome, system, 'storyboard', { status: outcome.aborted ? 'cancelled' : 'failed', message: 'Plan drafting turn failed at the provider.' });
        fail(g, outcome.aborted || g.controller.signal.aborted ? 'Stopped while drafting the plan. Nothing was built.' : 'The provider did not return a plan. Nothing was built, and your provider/model was not changed. Press Retry to try again with the same model.', text);
        return;
      }
      const parsed = parseCoDirectorStream(outcome.rawText);
      let plan: ImplementationPlan;
      try {
        plan = planFromStoryboardCode(parsed.openUiCode || outcome.rawText, { sourcePrompt: opts?.ownerPlanText ? 'Owner-pasted plan' : text, source: opts?.ownerPlanText ? 'owner-paste' : 'agent' });
      } catch (error) {
        log(g, outcome, system, 'storyboard', { status: 'rejected', message: error instanceof Error ? error.message : 'Invalid plan draft.' });
        fail(g, 'The plan draft did not come back complete, so nothing was saved and nothing was built. Try again.', text);
        return;
      }
      let diffLines: string[] = [];
      if (opts?.basePlan) { const merged = applyRevisionPreservingProgress(opts.basePlan, plan); diffLines = summarizePlanDiff(opts.basePlan, merged); plan = merged; }
      state().setImplementationPlan(plan, { summary: opts?.basePlan ? `Implementation plan revised: ${plan.title} (${plan.beats.length} beats).` : `Implementation plan drafted: ${plan.title} (${plan.beats.length} beats).`, source: opts?.ownerPlanText ? 'user' : 'agent' });
      if (opts?.basePlan) state().setProjectBlueprint({ approved: false, shotsSummary: planSummaryText(plan) });
      log(g, outcome, system, 'storyboard', { status: 'proposal', message: 'Implementation plan drafted; awaiting owner approval. Nothing built.' });
      state().cancelAgentStageStream(g.transactionId);
      const intro = opts?.basePlan
        ? `Here's the revised plan${diffLines.length ? ` — ${diffLines.join(' ')}` : ''} Nothing new builds until you approve it.`
        : `Here's the plan for "${plan.title}" — ${plan.beats.length} beat(s), about ${Math.round(plan.totalSeconds)} seconds. Nothing is built yet.`;
      state().updateRailCard(g.replyId, { text: sanitizeOwnerText(`${parsed.replyText?.trim() ? `${parsed.replyText.trim()}\n\n` : ''}${intro} Review it in the plan panel: Approve to start building beat by beat, Reject it, type changes to revise it, or paste your own plan instead.`), openUiCode: '' });
    } catch (error) { fail(g, error instanceof Error ? error.message : 'Plan drafting failed safely. Nothing was built.', text); }
    finally { finish(g); }
  };

  const pausePlanForBeat = (n: number, beatStatus: 'pending' | 'needs-change', summary: string) => {
    const plan = state().activeProject?.implementationPlan;
    if (!plan) return;
    state().setImplementationPlan(withPlanStatus(withBeatStatus(plan, n, beatStatus), 'paused'), { summary });
  };

  /** Build exactly one plan beat (with same-beat corrections). Assumes the caller owns the Generation lifecycle message-wise. */
  const buildOnePlanBeat = async (g: Generation, n: number): Promise<'committed' | 'halted'> => {
    const planAtStart = state().activeProject!.implementationPlan!;
    const beat = planAtStart.beats.find((item) => item.n === n)!;
    state().setImplementationPlan(markBeatBuilding(planAtStart, n), { summary: `Building beat ${n} of ${planAtStart.beats.length}: ${beat.title}.` });
    const docBeatId = beat.beatId ?? state().activeProject!.doc.beats[n - 1]?.id;
    if (docBeatId) state().selectBeat(docBeatId);
    setStatusLabel(`Building beat ${n} of ${planAtStart.beats.length}…`);
    let inspection = '';
    for (let round = 0; round < 3; round++) {
      if (!current(g)) throw new Error('Generation was cancelled.');
      const freshProject = state().activeProject!;
      const livePlan = freshProject.implementationPlan ?? planAtStart;
      // Keep the scene awareness window bounded on long 10-16 beat films so prompt tokens
      // stay lean (~22k chars instead of 62k+ chars) and reasoning models never burn their
      // output budget before emitting beat N. Earlier beats are already summarized below.
      const windowBeats = freshProject.doc.beats.length > 3
        ? freshProject.doc.beats.filter((b, idx) =>
            b.id === docBeatId || idx >= freshProject.doc.beats.length - 2
          )
        : freshProject.doc.beats;
      const scopedProject: ProjectRecord = windowBeats.length === freshProject.doc.beats.length
        ? freshProject
        : { ...freshProject, doc: { ...freshProject.doc, beats: windowBeats } };
      const promptCacheBlocks = buildCoDirectorCacheBlocks({
        project: scopedProject,
        selectedBeatId: docBeatId ?? windowBeats[windowBeats.length - 1]?.id ?? null,
        selectedLayerId: null,
        userPrompt: livePlan.sourcePrompt,
        hasVisionImageAttached: false,
      });
      const system = promptCacheBlocks.map((b) => b.text).join('\n\n');
      const instruction = [
        formatPlanForPrompt(livePlan, n),
        n > 1 ? formatCommittedBeatsSummary(freshProject.doc) : '',
        `Build ONLY beat ${n} ("${beat.title}") now${docBeatId ? ` — it is doc beat "${docBeatId}"; target patchBeat/createLayer/setRig/setMascot/setDeviceScene/motion ops at that beat and its layers` : ' — via createBeat with a fresh ID'}. patchProject setup (title, background, audio) is allowed. Do NOT create, delete or edit any other beat: the application applies only beat ${n} and sets ahead-work aside. Emit one EditBatch. Keep reasoning concise and output the EditBatch promptly. If this beat cannot be built as planned, reply with prose only (no EditBatch) and explain what must change in the plan.`,
        inspection,
      ].filter(Boolean).join('\n\n');
      let outcome = await request(g, system, instruction, undefined, true, undefined, promptCacheBlocks);
      // OpenCode SessionRetry for plan beats: automatically retry transient 429/5xx/timeouts
      // AND zero-chunk reasoning-budget burns (finish: length, chunks: 0) before halting.
      for (let retryAttempt = 1; retryAttempt <= 2; retryAttempt++) {
        if (outcome.ok || outcome.aborted || !current(g)) break;
        const invisibleBurn = outcome.error?.code === 'output_truncated' && outcome.streamChunks === 0 && !(outcome.rawText ?? '').trim();
        const zeroOutputTransient =
          (outcome.retryable || outcome.error?.code === 'first_progress_timeout' || outcome.error?.code === 'idle_timeout') &&
          outcome.streamChunks === 0;
        if (!invisibleBurn && !zeroOutputTransient) break;
        const delayMs = invisibleBurn ? 1200 : Math.min(8000, computeRetryDelayMs(retryAttempt, outcome.retryAfterMs));
        const delaySec = Math.max(1, Math.round(delayMs / 1000));
        log(g, outcome, system, 'build', {
          status: 'failed',
          message: invisibleBurn
            ? `Beat ${n}: model burned its reasoning budget with 0 visible output; retrying directly (attempt ${retryAttempt + 1}/3).`
            : `Beat ${n}: transient provider issue (${outcome.error?.code ?? 'timeout'}); retrying in ${delaySec}s (attempt ${retryAttempt + 1}/3).`,
        }, undefined, undefined, true);
        setStatusLabel(
          invisibleBurn
            ? `Beat ${n}: retrying with concise output (${retryAttempt + 1}/3)…`
            : `Beat ${n}: provider busy — retrying in ${delaySec}s (${retryAttempt + 1}/3)…`
        );
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, delayMs);
          g.controller.signal.addEventListener('abort', () => { window.clearTimeout(timer); resolve(); }, { once: true });
        });
        if (!current(g) || g.controller.signal.aborted) break;
        const retryInstruction = invisibleBurn
          ? `${instruction}\n\nIMPORTANT: Your previous attempt exhausted its token limit before printing any visible output. Keep internal reasoning very brief and immediately emit the EditBatch for beat ${n} only.`
          : instruction;
        outcome = await request(g, system, retryInstruction, undefined, true, undefined, promptCacheBlocks);
      }
      let compiled: ReturnType<typeof compileOpenUILangToDoc> | undefined;
      let salvagedNote = '';
      if (outcome.ok && current(g)) {
        const parsed = parseCoDirectorStream(outcome.rawText);
        if (parsed.replyText.trim()) g.replyText = parsed.replyText;
        if (!parsed.validationError && !parsed.inCodeBlock && (parsed.actionKind !== 'stage' || !parsed.openUiCode)) {
          // Plan-change protocol: the model says this beat cannot be built as
          // planned. Halt in BOTH modes; only the owner can change the plan.
          log(g, outcome, system, 'build', { status: 'reply', message: `Beat ${n}: model reported the plan needs a change; halted for the owner.` });
          pausePlanForBeat(n, 'needs-change', `Beat ${n} needs a plan decision: ${beat.title}.`);
          state().cancelAgentStageStream(g.transactionId);
          state().updateRailCard(g.replyId, { text: sanitizeOwnerText(`${parsed.replyText?.trim() || `Beat ${n} can't be built exactly as planned.`}\n\nBuilding has halted — this happens in Auto mode too, because only you can change the plan. Review the plan panel: revise the plan, or keep the plan and retry this beat. Nothing else will build until you decide.`), openUiCode: '', cardState: 'notes_requested' });
          return 'halted';
        }
        if (!parsed.validationError && !parsed.inCodeBlock && parsed.openUiCode) {
          compiled = compileOpenUILangToDoc({ rawModelOutput: parsed.openUiCode, baseDoc: freshProject.doc, isPatch: true, assetLibrary: freshProject.assetLibrary, beatScope: { currentBeatId: docBeatId, allowCreateBeat: !docBeatId, beatIndex: n - 1 } });
        } else if (round < 2) {
          log(g, outcome, system, 'build', { status: 'rejected', message: `Beat ${n}: incomplete action block.` });
          inspection = `Your previous response for beat ${n} was incomplete. Emit ONE complete EditBatch for beat ${n} only.`;
          setStatusLabel('Correcting the draft…');
          continue;
        }
      } else if (!outcome.ok && !outcome.aborted && outcome.rawText && outcome.rawText.trim().length > 40 && current(g)) {
        // Truncated mid-beat: salvage whatever complete scoped work exists.
        const partial = parseCoDirectorStream(outcome.rawText);
        if (partial.openUiCode) {
          try { compiled = compileOpenUILangToDoc({ rawModelOutput: partial.openUiCode, baseDoc: freshProject.doc, isPatch: true, assetLibrary: freshProject.assetLibrary, beatScope: { currentBeatId: docBeatId, allowCreateBeat: !docBeatId, beatIndex: n - 1 } }); } catch { compiled = undefined; }
          if (compiled?.ok) salvagedNote = 'Part of that reply was cut off; I kept the finished part.';
        }
      }
      if (!outcome.ok && !compiled?.ok) {
        log(g, outcome, system, 'build', { status: outcome.aborted ? 'cancelled' : 'failed', message: `Plan beat ${n} failed at the provider.` });
        pausePlanForBeat(n, 'pending', `Beat ${n} build stopped (provider). Plan paused.`);
        setPlanRetryBeat(n);
        fail(g, outcome.aborted || g.controller.signal.aborted ? `Stopped during beat ${n}. The plan is paused — Retry resumes this beat with the same model.` : `The provider did not complete beat ${n}. Nothing was applied, and your provider/model was not changed. Retry uses the same model; switch providers only in provider settings if you want to.`);
        return 'halted';
      }
      if (!compiled?.ok || !compiled.doc) {
        const reason = compiled?.telemetry.rejectedOps.join('; ') || compiled?.telemetry.syntaxWarnings.join('; ') || 'Invalid action.';
        log(g, outcome, system, 'build', { status: 'rejected', message: `Plan beat ${n} rejected: ${reason}` }, compiled);
        if (round < 2 && current(g)) {
          inspection = `Your previous EditBatch for beat ${n} was rejected and NOTHING was applied. Reason: ${reason}\nRe-emit ONLY beat ${n}, complete and valid: paints are objects {"kind":"solid","color":"#RRGGBB"}; widthPct 0.5..96; vertical size is heightScale 0.1..3 (multiplier of native height) — heightPct does NOT exist; convert any % height you planned via heightScale ≈ (heightPct/widthPct) x (stageH/stageW), clamped 0.1..3; beat role hook|premise|mechanism|rule|consequence|cta; target only beat ${n}${docBeatId ? ` ("${docBeatId}")` : ' via createBeat with a fresh ID'}.`;
          setStatusLabel('Correcting the draft…');
          continue;
        }
        pausePlanForBeat(n, 'pending', `Beat ${n} could not be built after corrections. Plan paused.`);
        setPlanRetryBeat(n);
        fail(g, `Beat ${n} could not be built after corrections, so the plan is paused with nothing half-applied. Retry this beat, or revise the plan.`);
        return 'halted';
      }
      // Only send a beat back for refinement on ACTUAL measured overlaps (max 1 refinement
      // round). Advisory richness notes must never throw away a clean, 0-overlap beat and
      // waste 2+ minutes re-generating it.
      const scopedBeat = compiled.doc.beats[n - 1] ?? compiled.doc.beats.find((candidate) => candidate.id === docBeatId);
      const beatOverlaps = scopedBeat ? analyzeBeatOverlaps(compiled.doc, scopedBeat) : [];
      if (beatOverlaps.length > 0 && round < 1 && current(g)) {
        const facts = beatOverlaps.slice(0, 6).map((overlap) => `- ${overlap.message}`).join('\n');
        inspection = `Your previous EditBatch for beat ${n} had layout overlaps:\n${facts}\nRe-emit ONLY beat ${n}, moving artwork or labels so nothing covers or crosses text. Do not rebuild other beats.`;
        log(g, outcome, system, 'build', { status: 'rejected', message: `Plan beat ${n} overlap correction requested: ${beatOverlaps.length} overlap(s).` }, compiled);
        setStatusLabel('Refining this beat…');
        continue;
      }
      // Ahead-of-plan work is set aside by the beat-scope compile; the owner
      // hears only that this beat was built (the plan panel shows the rest).
      const repaired = repairLayoutOverlaps(compiled.doc);
      const result = await apply(g, repaired.doc, `Plan beat ${n}: ${beat.title}`, true, salvagedNote);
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
      const docBeatNow = fresh.doc.beats[n - 1];
      const progressed = Boolean(docBeatNow) && (result.changedLayerIds.length > 0 || (docBeatNow?.layers.length ?? 0) > 0);
      if (!progressed && round < 2 && current(g)) {
        inspection = `Your edits produced no visible change on beat ${n} (everything landed outside this beat's scope or was empty). Emit operations that build beat ${n} itself: artwork layers, text and motion on ${docBeatId ? `beat "${docBeatId}"` : 'a fresh createBeat'}.`;
        setStatusLabel('Correcting the draft…');
        continue;
      }
      if (!progressed) {
        pausePlanForBeat(n, 'pending', `Beat ${n} produced no change. Plan paused.`);
        setPlanRetryBeat(n);
        fail(g, `Beat ${n} came back empty, so the plan is paused rather than ticking off work that isn't there. Retry this beat, or revise the plan.`);
        return 'halted';
      }
      if (vision()) await reviewCommitted(g, beat.title, result.changedLayerIds, 'build', outcome, system);
      else await judgeGateCommitted(g, beat.title, result.changedLayerIds, 'build', outcome, system);
      return 'committed';
    }
    pausePlanForBeat(n, 'pending', `Beat ${n} exceeded its correction budget. Plan paused.`);
    setPlanRetryBeat(n);
    fail(g, `Beat ${n} could not be completed, so the plan is paused. Retry this beat, or revise the plan.`);
    return 'halted';
  };

  /** Drive the plan from beat `fromN`: one beat (Manual) or sequentially to the end (Auto) — never more than one beat per turn. `sequenceAll` is the owner's one-off "complete all beats" instruction: it runs the remaining beats back-to-back without changing their saved Manual/Auto mode. */
  const runPlanDriver = async (fromN: number, opts?: { sequenceAll?: boolean }) => {
    const startProject = state().activeProject;
    if (!startProject?.implementationPlan || generationRef.current) return;
    // Un-wedge first: a beat left 'building' by an interruption whose work
    // is on the canvas becomes awaiting-owner (Manual) or done (Auto).
    syncPlanAfterExternalCommit();
    const reconciled = state().activeProject?.implementationPlan;
    if (!opts?.sequenceAll && (startProject.buildMode ?? 'manual') === 'manual' && reconciled && awaitingBeat(reconciled)) return;
    const g = begin(`Build the approved plan: ${startProject.implementationPlan.title}`, false);
    let lastBuiltN = fromN;
    try {
      let n: number | undefined = fromN;
      while (n !== undefined) {
        // A beat the owner already has on the canvas (ticked by the
        // reconcile above) is never rebuilt — skip to the next pending one.
        const liveNow = state().activeProject!.implementationPlan!;
        if (liveNow.beats.find((beat) => beat.n === n)?.status === 'done') {
          const nx = nextPendingBeat(liveNow);
          if (!nx) {
            if (liveNow.status !== 'complete') state().setImplementationPlan(withPlanStatus(liveNow, 'complete'), { summary: 'Implementation plan complete: every beat is on the canvas.' });
            state().appendRailMessage('agent', `✓ The film is built — all ${liveNow.beats.length} beats, one at a time.\n\n${formatPlanChecklist(liveNow.status === 'complete' ? liveNow : { ...liveNow, status: 'complete' })}\n\nPlay it from the top, export it, or ask me for edits beat by beat.`);
            return;
          }
          n = nx.n;
          continue;
        }
        lastBuiltN = n;
        const built = await buildOnePlanBeat(g, n);
        if (built !== 'committed') return;
        // Driver liveness is "not stopped, not superseded, same project" —
        // never transaction currency: a beat commit closes the transaction
        // by design, so the old current(g) gate read every successful beat
        // as a cancellation and Auto halted silently after beat 1 (owner
        // report, Wisp export). Re-base on the committed canvas and go on.
        if (!current(g, false)) return;
        const committedProject = state().activeProject!;
        g.project = committedProject;
        g.transactionId = state().beginAgentStageStream() ?? g.transactionId;
        g.signature = JSON.stringify(committedProject.doc);
        const fresh = state().activeProject!;
        const livePlan = fresh.implementationPlan!;
        const docBeatNow = fresh.doc.beats[n - 1];
        const modeNow = opts?.sequenceAll ? 'auto' : fresh.buildMode ?? 'manual';
        const advanced = advancePlanAfterCommit(livePlan, n, modeNow, docBeatNow?.id);
        state().setImplementationPlan(advanced.plan, { summary: `Beat ${n} of ${livePlan.beats.length} committed: ${livePlan.beats.find((beat) => beat.n === n)?.title ?? ''}.` });
        if (advanced.outcome === 'complete') {
          state().appendRailMessage('agent', `✓ The film is built — all ${advanced.plan.beats.length} beats, one at a time.\n\n${formatPlanChecklist(advanced.plan)}\n\nPlay it from the top, export it, or ask me for edits beat by beat.`);
          return;
        }
        if (advanced.outcome === 'awaiting-owner') {
          const beatTitle = advanced.plan.beats.find((beat) => beat.n === n)?.title ?? '';
          state().appendRailMessage('agent', `Beat ${n} of ${advanced.plan.beats.length} is on the canvas: "${beatTitle}". Satisfied? Say "continue" for beat ${n + 1}, or tell me what to change on this beat — we stay on this beat until you're happy with it.`);
          return;
        }
        const next = nextPendingBeat(advanced.plan);
        if (!next) return;
        n = next.n;
        g.project = state().activeProject!;
        g.transactionId = state().beginAgentStageStream() ?? g.transactionId;
        g.signature = JSON.stringify(g.project.doc);
      }
    } catch (error) {
      const plan = state().activeProject?.implementationPlan;
      if (plan && plan.status === 'building') pausePlanForBeat(lastBuiltN, 'pending', 'Plan paused after an interruption.');
      if (current(g, false)) fail(g, error instanceof Error ? error.message : 'The plan build stopped safely. The plan is paused; nothing half-built was applied.');
    } finally {
      finish(g);
      // Keep the canvas on the beat just built (finish() returns to beat 1
      // after commits; in Manual the owner is reviewing THIS beat).
      const project = state().activeProject;
      const plan = project?.implementationPlan;
      const awaiting = plan ? awaitingBeat(plan) : undefined;
      const target = awaiting?.beatId ?? project?.doc.beats[lastBuiltN - 1]?.id;
      if (project && target) state().selectBeat(target);
    }
  };

  const approvePlan = () => {
    const project = state().activeProject;
    const plan = project?.implementationPlan;
    if (!plan || plan.status !== 'draft' || isStreaming) return;
    state().setProjectBlueprint({ approved: true, shotsSummary: planSummaryText(plan) });
    const building = withPlanStatus(plan, 'building');
    state().setImplementationPlan(building, { summary: `Implementation plan approved: ${plan.title} (${plan.beats.length} beats). Building one beat at a time.`, source: 'user' });
    setPlanExpanded(false); // approved -> the panel minimises for the build (owner directive)
    const awaiting = awaitingBeat(building);
    if (awaiting) { state().appendRailMessage('agent', `Plan approved. Beat ${awaiting.n} is still waiting for your review — say "continue" when you're satisfied, or tell me what to change.`); return; }
    const next = nextPendingBeat(building);
    if (next) void runPlanDriver(next.n);
    else state().appendRailMessage('agent', 'Plan approved — every beat is already built.');
  };

  const rejectPlan = () => {
    const plan = state().activeProject?.implementationPlan;
    if (!plan || isStreaming) return;
    state().setImplementationPlan(withPlanStatus(plan, 'rejected'), { summary: `Implementation plan rejected by owner: ${plan.title}.`, source: 'user' });
    state().appendRailMessage('agent', 'Plan rejected — nothing was built from it. Tell me a different direction and I\'ll draft a new plan.');
  };

  const continuePlan = () => {
    const project = state().activeProject;
    let plan = project?.implementationPlan;
    if (!plan || isStreaming) return;
    // Never decide from a stale plan: tick whatever the canvas already proves.
    syncPlanAfterExternalCommit();
    plan = state().activeProject?.implementationPlan ?? plan;
    if (plan.status === 'complete') { state().appendRailMessage('agent', '✓ The film is complete — every planned beat is built. Play it from the top or ask me for edits.'); return; }
    const awaiting = awaitingBeat(plan);
    if (awaiting) {
      const ticked = tickAwaitingBeat(plan);
      state().setImplementationPlan(ticked.plan, { summary: `Beat ${awaiting.n} approved by owner ✓ (${awaiting.title}).`, source: 'user' });
      if (ticked.next) void runPlanDriver(ticked.next.n);
      else state().appendRailMessage('agent', '✓ That was the final beat — the film is complete. Play it from the top or ask me for edits.');
      return;
    }
    if (plan.status === 'paused') { resumePlan(); return; }
    if (plan.status === 'building') { const next = nextPendingBeat(plan); if (next) void runPlanDriver(next.n); }
  };

  const resumePlan = () => {
    const plan = state().activeProject?.implementationPlan;
    if (!plan || isStreaming) return;
    const stuck = plan.beats.find((beat) => beat.status === 'needs-change');
    if (stuck) { state().appendRailMessage('agent', `Beat ${stuck.n} is waiting on a plan decision. Revise the plan, or choose "Keep plan & retry beat ${stuck.n}" in the plan panel.`); return; }
    const next = nextPendingBeat(plan) ?? plan.beats.find((beat) => beat.status === 'building');
    if (next) { state().setImplementationPlan(withPlanStatus(plan, 'building'), { summary: 'Plan resumed by owner.', source: 'user' }); void runPlanDriver(next.n); }
  };

  const retryPlanBeatNow = (n: number) => {
    const plan = state().activeProject?.implementationPlan;
    if (!plan || isStreaming) return;
    setPlanRetryBeat(null);
    const cleared = withPlanStatus(withBeatStatus(plan, n, 'pending'), 'building');
    state().setImplementationPlan(cleared, { summary: `Retrying beat ${n} with the same model.`, source: 'user' });
    void runPlanDriver(n);
  };

  /**
   * Flipping to Auto mid-plan means "run it" (owner report: after two Manual
   * beats, switching to Auto did nothing and nothing ticked). Tick any beat
   * waiting on review and drive the rest without stopping. A draft still
   * needs explicit approval — Auto is not an approval.
   */
  const switchBuildMode = (mode: 'manual' | 'auto') => {
    state().setBuildMode(mode);
    if (mode !== 'auto' || isStreaming) return;
    const plan = state().activeProject?.implementationPlan;
    if (plan && (plan.status === 'building' || plan.status === 'paused')) continuePlan();
  };

  /** "Complete all beats": tick the beat under review, then build the rest back-to-back (the saved Manual/Auto preference is untouched). */
  const finishPlanNow = () => {
    const project = state().activeProject;
    const plan = project?.implementationPlan;
    if (!plan || isStreaming) return;
    syncPlanAfterExternalCommit();
    const live = state().activeProject?.implementationPlan ?? plan;
    const awaiting = awaitingBeat(live);
    let working = live;
    if (awaiting) {
      const ticked = tickAwaitingBeat(live);
      state().setImplementationPlan(ticked.plan, { summary: `Beat ${awaiting.n} approved by owner ✓ (${awaiting.title}).`, source: 'user' });
      working = ticked.plan;
    }
    const next = nextPendingBeat(working);
    if (next) void runPlanDriver(next.n, { sequenceAll: true });
    else state().appendRailMessage('agent', '✓ The film is complete — every planned beat is built. Play it from the top or ask me for edits.');
  };

  const reviseCurrentPlan = async (notes: string, echo: boolean) => {
    const plan = state().activeProject?.implementationPlan;
    if (!plan) return;
    await draftPlan(echo ? notes : `Revise plan: ${notes}`, { revisionNotes: notes, basePlan: plan, displayPrompt: echo ? notes : `Revise plan: ${notes}` });
  };

  const runDirectorTurn = async (text: string) => {
    // Plan mode (three-mode shell): conversation, storyboard and plan drafting
    // only — NOTHING builds here, whatever the wording. Build intent is
    // answered with direction to switch to Build mode.
    if (planOnly) {
      if (isConversationOnlyPrompt(text)) { state().appendRailMessage('user', text); state().appendRailMessage('agent', conversationOnlyReply(text)); return; }
      if (planInputMode === 'paste') { setPlanInputMode(null); await draftPlan(text, { ownerPlanText: text, displayPrompt: 'Here is my own plan — structure it, don\'t build yet.' }); return; }
      if (planInputMode === 'revise') { setPlanInputMode(null); await reviseCurrentPlan(text, true); return; }
      if (/\b(storyboard|blueprint)\b/i.test(text)) { await run(text, 'storyboard'); return; }
      const buildIntent = /\b(build|make|create|render|animate)(?:\s+\w+){0,6}\s+(film|beat|video|animation|movie|scene|it|this)\b/i.test(text) || /^(make|build|create)\b/i.test(text.trim());
      if (buildIntent) {
        state().appendRailMessage('user', text);
        state().appendRailMessage('agent', 'We\'re in Plan mode — I can brainstorm the film, draft and revise the implementation plan, pick visual directions and skills, and review uploads here, but I don\'t build anything in Plan mode. When the plan feels right, switch to Build (top of screen) and say "build it" — or tell me what to adjust in the plan first.');
        return;
      }
      // Default Plan behavior: draft/revise a plan from the brief, or converse.
      const projectNow = state().activeProject!;
      if (!projectNow.implementationPlan || projectNow.implementationPlan.status === 'complete') { await draftPlan(text); return; }
      await run(text, 'conversation');
      return;
    }
    const pending = state().agentStageTransaction;
    if (pending?.pending && isPendingEditConfirmation(text)) { state().appendRailMessage('user', text); const result = state().confirmAgentStageStream(pending.id); state().appendRailMessage('agent', result ? plainCommitMessage(result) : 'The proposal expired; please request it again.'); return; }
    if (isClearScreenCommand(text)) { const g = begin(text); try { await apply(g, applyClearScreenReset(g.project.doc), text); } finally { finish(g); } return; }
    const utility = runKeylessCoDirectorTurn({ userPrompt: text, doc: state().activeProject!.doc, selectedBeatId, hasKey: canStream });
    if (utility.actionKind === 'stage' && utility.mutatedDoc) { const g = begin(text); try { await apply(g, utility.mutatedDoc, 'Explicit owner audio control'); } finally { finish(g); } return; }
    const ratio = text.trim().match(/^(?:(?:switch|change|set)(?: the)?(?: canvas| aspect ratio)?(?: to)?\s+|to\s+)?(\d+:\d+|square|widescreen|landscape|vertical)[.!\s]*$/i);
    // Orientation is locked at project creation (owner directive): switching
    // mid-project scatters the composed layout, so chat switches are refused
    // in plain words — a different orientation means a new project.
    if (ratio) { state().appendRailMessage('user', text); state().appendRailMessage('agent', `This project is locked to ${state().activeProject!.doc.format.aspectRatio} — the orientation is chosen once when a project is created and can't be switched afterwards, so nothing you've composed gets scattered. For a different orientation, start a new project and pick it there.`); return; }
    if (/^(?:fit safe zone|fit all into safe zone)$/i.test(text.trim())) { state().appendRailMessage('user', text); state().appendRailMessage('agent', 'Safe-zone fitting is retired - layers are never auto-shrunk into a margin. Move/resize layers manually, or ask me to reposition specific layers.'); return; }
    if (/\b(trace|vectori[sz]e)\b/i.test(text) && /\b(logo|image|raster|png|jpe?g|webp)\b/i.test(text)) {
      const g = begin(text);
      try {
        const selected = g.project.doc.beats.flatMap((beat) => beat.layers).find((layer) => layer.id === selectedLayerId);
        if (!selected?.logoDataUrl) throw new Error('Select an uploaded logo layer first.');
        const traced = await traceLogoDataUrl(selected.logoDataUrl, { mode: /monochrome/i.test(text) ? 'monochrome' : 'color', colors: 6, fidelity: 0.82, backgroundIsolation: true });
        const groupId = `trace-${crypto.randomUUID()}`;
        const doc = { ...g.project.doc, beats: g.project.doc.beats.map((beat) => ({ ...beat, layers: [...beat.layers, ...(beat.layers.some((layer) => layer.id === selected.id) ? traced.paths.map((item) => ({ ...selected, id: crypto.randomUUID(), kind: 'vector' as const, name: item.semanticName, groupId, logoDataUrl: '', vectorPrimitive: 'path' as const, vectorPathData: item.pathData, vectorViewBox: `0 0 ${traced.width} ${traced.height}`, vectorFill: { ...selected.vectorFill, kind: 'solid' as const, color: item.color }, vectorStroke: { ...selected.vectorStroke, kind: 'none' as const }, vectorSemanticParts: [item.semanticName] })) : [])] })) };
        await apply(g, doc, 'Traced uploaded logo into editable paths; original asset retained.');
      } catch (error) { fail(g, error instanceof Error ? error.message : 'Trace failed safely.'); } finally { finish(g); } return;
    }
    // Conversation gate (export 12): greetings, small talk and meta-chat are
    // answered locally. No provider call, no Creative Brief, no canvas change,
    // no voice synthesis — "Hey" must never become a film again.
    if (isConversationOnlyPrompt(text)) {
      state().appendRailMessage('user', text);
      state().appendRailMessage('agent', conversationOnlyReply(text));
      return;
    }
    // Implementation Plan composer modes (set from the plan panel): the next
    // message is the owner's own plan text, or revision notes — never a build.
    if (planInputMode === 'paste') { setPlanInputMode(null); await draftPlan(text, { ownerPlanText: text, displayPrompt: 'Here is my own plan — structure it, don\'t build yet.' }); return; }
    if (planInputMode === 'revise') { setPlanInputMode(null); await reviseCurrentPlan(text, true); return; }
    const projectNow = state().activeProject!;
    const plan = projectNow.implementationPlan;
    const isQuestion = /\?\s*$/.test(text.trim()) || /^(why|what|how|when|who|can you|could you|should|is it|do you)\b/i.test(text.trim());
    // A draft plan is waiting for a decision: plain composer text revises it
    // (the panel says so); questions about it stay conversation.
    if (plan?.status === 'draft' && !isQuestion) { await reviseCurrentPlan(text, true); return; }
    // Building: "continue" ticks the awaiting beat (Manual) or resumes a
    // paused plan; anything else is chat or a scoped edit on the current beat.
    if (plan && (plan.status === 'building' || plan.status === 'paused') && isContinueRequest(text)) { state().appendRailMessage('user', text); continuePlan(); return; }
    // "Complete all beats" / "finish the rest": finish the approved plan now,
    // one beat per turn back-to-back — never a wholesale off-plan build.
    if (plan && (plan.status === 'building' || plan.status === 'paused') && isCompletePlanRequest(text)) { state().appendRailMessage('user', text); finishPlanNow(); return; }
    // Plan-first law: build requests draft a plan. Small edits to an existing
    // film go straight to the edit path (owner decision, 2026-12-02).
    if (canStream && isBuildRequest(text, projectNow.doc)) { await draftPlan(text); return; }
    await run(text);
  };

  const onCardAction = (entryId: string, code: string, event: { type: string; params: Record<string, unknown>; humanFriendlyMessage: string }) => {
    if (isStreaming) return;
    if (event.type === 'approve_storyboard') {
      // Legacy storyboard cards become Implementation Plans: approval starts
      // the plan driver (one beat per turn), never a whole-film build.
      try {
        const plan = planFromStoryboardCode(code, { sourcePrompt: 'Approved storyboard card', source: 'agent' });
        state().updateRailCard(entryId, { cardState: 'approved' });
        state().setProjectBlueprint({ approved: true, shotsSummary: String(event.params.shotsSummary ?? event.params.title ?? planSummaryText(plan)) });
        state().setImplementationPlan(withPlanStatus(plan, 'building'), { summary: `Implementation plan approved from storyboard card: ${plan.title} (${plan.beats.length} beats).`, source: 'user' });
        setPlanExpanded(false); // approved -> panel minimises for the build
        const next = nextPendingBeat(plan);
        if (next) void runPlanDriver(next.n);
      } catch (error) { state().appendRailMessage('agent', error instanceof Error ? error.message : 'Invalid storyboard.'); }
    } else if (event.type === 'revise_storyboard') {
      state().updateRailCard(entryId, { cardState: 'notes_requested' });
      const note = String(event.params.note ?? '');
      const existing = state().activeProject?.implementationPlan;
      if (existing) void draftPlan(note, { revisionNotes: note, basePlan: existing, displayPrompt: `Revise plan: ${note}` });
      else {
        try { const plan = planFromStoryboardCode(code, { sourcePrompt: 'Storyboard card', source: 'agent' }); state().setImplementationPlan(plan, { summary: `Implementation plan drafted from storyboard card: ${plan.title}.` }); void draftPlan(note, { revisionNotes: note, basePlan: plan, displayPrompt: `Revise plan: ${note}` }); }
        catch (error) { state().appendRailMessage('agent', error instanceof Error ? error.message : 'Invalid storyboard.'); }
      }
    }
    else if (event.type === 'pick_direction') {
      const g = begin(`Apply selected direction: ${String(event.params.label ?? '')}`);
      try { const patch = event.params.settings ? JSON.parse(String(event.params.settings)) : { renderMode: event.params.renderMode, background: { stageMood: event.params.stageMood }, typography: { archetype: event.params.typeArchetype } }; const doc = applyStudioEdits(g.project.doc, [{ operation: 'patchProject', targetIds: [], options: { patch } }]); void apply(g, doc, 'Applied owner-selected design direction').finally(() => finish(g)); } catch (error) { fail(g, error instanceof Error ? error.message : 'Invalid direction.'); finish(g); }
    } else if (event.type === 'clarify_answer') void runDirectorTurn(String(event.params.promptText ?? event.params.label ?? ''));
    else if (event.type === 'auto_heal_qa') { const before = JSON.stringify(state().activeProject?.doc); state().autoFixReadTimeFloors(); state().appendRailMessage('agent', before !== JSON.stringify(state().activeProject?.doc) ? 'Updated estimated reading-time floors as explicitly requested. No artistic layout rewrite was performed.' : `No reading-time change was applied. ${state().vectorError || 'The current timing was retained.'}`); }
  };

  // Stable card-action dispatcher so memoized rail entries never re-render
  // just because this component did (see RailEntryView).
  const onCardActionRef = useRef(onCardAction);
  onCardActionRef.current = onCardAction;
  const stableCardAction = useCallback((entryId: string, code: string, event: RailCardAction) => { onCardActionRef.current(entryId, code, event); }, []);

  const referenceUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
    const g = begin(`Analyze reference video: ${file.name}`);
    try {
      const analysis = await analyzeReferenceVideoFile(file); if (!current(g)) return;
      state().cancelAgentStageStream(g.transactionId);
      const shotSummary = analysis.detectedShots
        .map((shot) => `Shot ${shot.shotNumber}: ${shot.startSec}s-${shot.endSec}s (${shot.durationSec}s)`)
        .join(' · ');
      state().updateRailCard(g.replyId, {
        text: `Analyzed **${file.name}** (${analysis.durationSec}s · ${analysis.inferredAspect} · ${analysis.isDarkMood ? 'Dark' : 'Light'} stage · ${analysis.detectedShots.length} cuts).\n${shotSummary}`,
        openUiCode: canStream ? '' : buildStoryboardFromReferenceAnalysis(analysis),
        cardKind: canStream ? 'info' : 'storyboard',
        cardState: canStream ? 'completed' : 'pending',
      });
      if (canStream) {
        finish(g);
        await draftPlan(
          buildReferenceCloneDecompositionPrompt(analysis, { visionEnabled: vision() }),
          { image: vision() ? analysis.contactSheetDataUrl : undefined, displayPrompt: `Clone pacing from ${file.name}` }
        );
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

  const activeBeat = activeProject.doc.beats.find((b) => b.id === selectedBeatId) ?? activeProject.doc.beats[0];
  const orthogonalTakes = activeBeat ? generateOrthogonalBeatVariations(activeBeat) : [];

  const applyOrthogonalTake = (take: OrthogonalBeatVariation) => {
    if (!activeBeat) return;
    const beatIdx = activeProject.doc.beats.findIndex((b) => b.id === activeBeat.id);
    state().mutateDoc('motion_dna_take', `Applied ${take.label} take to Beat ${beatIdx + 1}`, (doc) => ({
      ...doc,
      beats: doc.beats.map((b) => (b.id === activeBeat.id ? take.beat : b)),
    }));
    setActiveTakeId(take.id);
    setStatusLabel(`Applied "${take.label}" motion take to Beat ${beatIdx + 1}.`);
    window.setTimeout(() => setStatusLabel(''), 2200);
  };

  const runVerifySheet = () => {
    const project = state().activeProject;
    if (!project) return;
    const report = buildVerificationTelemetryReport(project.doc);
    const dataUrl = renderVerificationContactSheetDataUrl(project.doc);
    void navigator.clipboard?.writeText(report.summaryMarkdown).catch(() => undefined);
    try {
      const ext = dataUrl.startsWith('data:image/png') ? 'png' : 'svg';
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `${(project.doc.title || 'm2m-project').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-verify-sheet.${ext}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      // Ignore download errors in headless environments
    }
    state().appendRailCard({
      role: 'card',
      text: `Verification Contact Sheet downloaded & Telemetry Diff Prompt copied (QA **${report.qaScore}/100** · ${report.issueCount} issue${report.issueCount === 1 ? '' : 's'}).`,
      openUiCode: '',
      cardKind: 'context_packet',
      cardState: 'pending',
      contextPayload: report.summaryMarkdown,
    });
  };

  const runCritique = async () => {
    const project = state().activeProject;
    if (!project || isStreaming) return;
    const doc = project.doc;
    const report = buildVerificationTelemetryReport(doc);
    const frameDescriptions = doc.beats.map((beat, idx) => {
      const mood = beat.backgroundOverride?.enabled ? beat.backgroundOverride.stageMood : doc.background.stageMood;
      const layerDesc = beat.layers
        .slice(0, 8)
        .map((l) => (l.kind === 'text' && l.text ? `text("${l.text.slice(0, 48)}")` : `${l.kind}(${l.name || l.id})`))
        .join(', ');
      return `Beat ${idx + 1} (${beat.role}, ${beat.durationSec}s, mood: ${mood}): ${layerDesc || 'empty canvas'}`;
    });

    if (!canStream) {
      state().appendRailMessage(
        'agent',
        `### Telemetry Critique (Offline)\n- **QA Score**: ${report.qaScore}/100 · **Issues**: ${report.issueCount}\n- Connect an AI key to run the blind Art-Director judge on top of deterministic telemetry.\n\n${report.summaryMarkdown}`
      );
      return;
    }

    setStatusLabel('Running blind Art-Director critique…');
    try {
      const transport: JudgeTransport = async (system, user) => {
        const liveByok = state().byok;
        const enriched = enrichDiscoveredModel(liveByok.providerId, { id: liveByok.model, label: liveByok.model, supportsStructuredOutput: discovered?.supportsStructuredOutput });
        const wantStructured = enriched.supportsStructuredOutput === true && !structuredOutputRejected(liveByok.providerId, liveByok.model);
        let outcome = await streamByokOpenUI({ byok: liveByok, system, userPrompt: user, temperature: 0.2, maxOutputTokens: 512, ...(wantStructured ? { structuredContract: JUDGE_VERDICT_CONTRACT } : {}) });
        if (wantStructured && !outcome.ok) {
          noteStructuredOutputRejected(liveByok.providerId, liveByok.model);
          outcome = await streamByokOpenUI({ byok: liveByok, system, userPrompt: user, temperature: 0.2, maxOutputTokens: 512 });
        }
        return outcome.rawText;
      };
      const verdict = await runBlindJudge(transport, frameDescriptions, project.creativeBrief);
      if (verdict) {
        const intendedKind = project.creativeBrief?.subjectKind ?? 'general';
        const passed = judgePasses(verdict, intendedKind);
        const issueBullets = verdict.issues.length
          ? verdict.issues.map((item) => `- ${item}`).join('\n')
          : '- No major composition issues flagged.';
        state().appendRailMessage(
          'agent',
          `### Art-Director Blind Critique — **${verdict.score}/10** (${passed ? 'Pass ✓' : 'Needs Revision'})\n- **Blind Subject Guess**: ${verdict.subjectGuess || 'Unspecified'}\n- **Telemetry QA**: ${report.qaScore}/100 (${report.issueCount} technical issue${report.issueCount === 1 ? '' : 's'})\n\n**Notes**\n${issueBullets}`
        );
      } else {
        state().appendRailMessage(
          'agent',
          `### Telemetry Critique\n- Blind judge returned no structured verdict. Technical QA: **${report.qaScore}/100** (${report.issueCount} issues).`
        );
      }
    } catch (error) {
      state().appendRailMessage(
        'agent',
        `Critique failed: ${error instanceof Error ? error.message : 'Unknown error'}. Technical QA: **${report.qaScore}/100**.`
      );
    } finally {
      setStatusLabel('');
    }
  };

  const plan = activeProject.implementationPlan;
  const buildMode = activeProject.buildMode ?? 'manual';
  const planAwaiting = plan ? awaitingBeat(plan) : undefined;
  const planStuck = plan?.beats.find((beat) => beat.status === 'needs-change');
  const showPlanPanel = Boolean(plan && plan.status !== 'rejected' && plan.status !== 'superseded');
  const fromUrl = async (overrideUrl?: string) => {
    const rawUrl = (overrideUrl ?? brandUrlDraft).trim();
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      state().appendRailMessage('agent', 'Enter a valid https:// or http:// URL to extract brand context.');
      return;
    }
    setUrlBarOpen(false);
    setStatusLabel('Extracting brand from URL…');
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
      setStatusLabel('');
    }
  };

  return <div className="m2m-agent-rail">
    <input ref={videoRef} type="file" accept="video/mp4,video/webm,video/quicktime" hidden onChange={referenceUpload} />
    <header className="m2m-agent-header"><span><Bot size={15} /> Co-Director</span><span style={{ display: 'inline-flex', gap: '5px', minWidth: 0, maxWidth: '100%', flexWrap: 'wrap' }}><button type="button" className="m2m-btn" title="Send a provider-agnostic handover context card to chat with Copy & Send buttons" onClick={() => { const project = state().activeProject; if (!project) return; const packet = buildHandoverPacket(project); state().appendRailCard({ role: 'card', text: 'Project Context Packet — copy to any provider or send straight into this chat:', openUiCode: '', cardKind: 'context_packet', cardState: 'pending', contextPayload: packet }); }}>Share Context</button><button type="button" className="m2m-btn" style={{ maxWidth: '160px', minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap' }} title={canStream ? `${provider.id} - ${byok.model}` : 'Configure AI provider'} onClick={() => state().setProviderModalOpen(true)}><KeyRound size={12} style={{ flexShrink: 0 }} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{canStream ? `${provider.id} - ${byok.model.split('/').pop()}` : 'AI Key'}</span></button></span></header>
    <div className="m2m-agent-modebar" role="group" aria-label="Build mode">
      <span>Build mode</span>
      <button type="button" className={buildMode === 'manual' ? 'm2m-btn m2m-btn-primary' : 'm2m-btn'} aria-pressed={buildMode === 'manual'} onClick={() => switchBuildMode('manual')}>Manual</button>
      <button type="button" className={buildMode === 'auto' ? 'm2m-btn m2m-btn-primary' : 'm2m-btn'} aria-pressed={buildMode === 'auto'} onClick={() => switchBuildMode('auto')}>Auto</button>
      <small>{buildMode === 'manual' ? 'Plan first — I stop after each beat for your approval.' : 'Plan first — then I build every beat back-to-back, one at a time.'}</small>
    </div>
    <div className="m2m-agent-actions"><button className="m2m-btn" type="button" disabled={isStreaming} onClick={() => void draftPlan(prompt.trim() || `Draft a film plan about ${activeProject.doc.title}`)}><Clapperboard size={12} />Plan Film</button><button className="m2m-btn" type="button" disabled={isStreaming} onClick={() => setUrlBarOpen((v) => !v)}><Wand2 size={12} />From URL</button><button className="m2m-btn" type="button" disabled={isStreaming} onClick={() => videoRef.current?.click()}><Film size={12} />Clone .mp4</button><button className="m2m-btn" type="button" disabled={isStreaming} onClick={() => void runCritique()} title="Run blind Art-Director critique + telemetry audit"><Eye size={12} />Critique</button><button className={takesBarOpen ? 'm2m-btn m2m-btn-primary' : 'm2m-btn'} type="button" disabled={isStreaming || !activeBeat} onClick={() => setTakesBarOpen((v) => !v)} title="Preview and apply 4 orthogonal Motion DNA takes on the active beat"><Layers size={12} />4 Takes</button><button className="m2m-btn" type="button" disabled={isStreaming} onClick={runVerifySheet} title="Download Verification Contact Sheet & copy Telemetry Diff Prompt"><ClipboardCheck size={12} />Verify Sheet</button><button className="m2m-btn" type="button" disabled={isStreaming} onClick={() => void backdrop()}><ImagePlus size={12} />AI Backdrop</button><button className="m2m-btn" type="button" disabled={isStreaming} onClick={() => void run('Discuss original aesthetic directions for this project without changing the canvas.')}><Wand2 size={12} />Style Ideas</button></div>
    {takesBarOpen && activeBeat && (
      <div
        role="region"
        aria-label="Orthogonal Motion DNA Takes"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          padding: '8px 10px',
          borderBottom: '1px solid var(--m2m-border-subtle)',
          background: 'var(--m2m-bg-inset)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: 'var(--m2m-text-secondary)' }}>
          <span>Motion DNA Takes · {activeBeat.displayName || activeBeat.id}</span>
          <button type="button" className="m2m-btn" style={{ fontSize: '10px', padding: '2px 7px' }} onClick={() => setTakesBarOpen(false)}>Close</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '6px' }}>
          {orthogonalTakes.map((take) => (
            <button
              key={take.id}
              type="button"
              className={activeTakeId === take.id ? 'm2m-btn m2m-btn-primary' : 'm2m-btn'}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                textAlign: 'left',
                padding: '6px 8px',
                gap: '2px',
              }}
              onClick={() => applyOrthogonalTake(take)}
            >
              <strong style={{ fontSize: '11px' }}>{take.label}</strong>
              <span style={{ fontSize: '10px', opacity: 0.82, lineHeight: 1.3 }}>{take.description}</span>
            </button>
          ))}
        </div>
      </div>
    )}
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
    {(isStreaming || statusLabel) && <div className="m2m-agent-status" role="status"><span>{statusLabel || 'Working…'}</span>{isStreaming && <button className="m2m-btn" type="button" onClick={() => stop()}><Square size={10} />Stop</button>}</div>}
    {showPlanPanel && plan && <section className="m2m-agent-plan" aria-label="Implementation plan">
      <button type="button" className="m2m-agent-plan-head" aria-expanded={planExpanded} onClick={() => setPlanExpanded((value) => !value)} title={planExpanded ? 'Minimise the plan' : 'Expand the plan'}>
        {planExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <strong>Implementation plan</strong><span>{plan.title}</span><small>{plan.status === 'draft' ? 'Waiting for your decision — nothing is built yet.' : plan.status === 'complete' ? 'Complete ✓' : plan.status === 'paused' ? 'Paused' : `${plan.beats.filter((beat) => beat.status === 'done').length}/${plan.beats.length} beats done`}</small>
      </button>
      {planExpanded && <>
      {plan.promise && <p className="m2m-agent-plan-promise">{plan.promise}</p>}
      <div className="m2m-agent-plan-beats">{plan.beats.map((beat) => <button type="button" key={beat.n} className={`m2m-agent-plan-beat is-${beat.status}`} disabled={!beat.beatId} onClick={() => beat.beatId && state().selectBeat(beat.beatId)} title={beat.idea || beat.title}><span>{beat.status === 'done' ? '✓' : beat.status === 'building' ? '▶' : beat.status === 'awaiting-owner' ? '⏸' : beat.status === 'needs-change' ? '⚠' : '○'}</span> Beat {beat.n} — {beat.title}</button>)}</div>
      {plan.status === 'draft' && <div className="m2m-agent-plan-actions">
        <button type="button" className="m2m-btn m2m-btn-primary" disabled={isStreaming} onClick={approvePlan}>Approve &amp; build</button>
        <button type="button" className="m2m-btn" disabled={isStreaming} onClick={() => setPlanInputMode('revise')}>Revise</button>
        <button type="button" className="m2m-btn" disabled={isStreaming} onClick={() => setPlanInputMode('paste')}>Paste my own plan</button>
        <button type="button" className="m2m-btn" disabled={isStreaming} onClick={rejectPlan}>Reject</button>
        <small>Approving builds beat 1 only{buildMode === 'manual' ? ', then stops for your review' : ', then continues beat by beat'}. Or just type changes below to revise the plan.</small>
      </div>}
      {plan.status === 'building' && planAwaiting && <div className="m2m-agent-plan-actions">
        <button type="button" className="m2m-btn m2m-btn-primary" disabled={isStreaming} onClick={continuePlan}>{plan.beats.some((beat) => beat.status === 'pending') ? `Continue to beat ${planAwaiting.n + 1}` : 'Finish the film ✓'}</button>
        <button type="button" className="m2m-btn" disabled={isStreaming} onClick={() => setPlanInputMode('revise')}>Revise plan</button>
        <small>Beat {planAwaiting.n} is waiting for you. Edit it in chat or on the canvas — building stays here until you continue.</small>
      </div>}
      {plan.status === 'paused' && <div className="m2m-agent-plan-actions">
        {planStuck ? <>
          <button type="button" className="m2m-btn m2m-btn-primary" disabled={isStreaming} onClick={() => setPlanInputMode('revise')}>Revise plan</button>
          <button type="button" className="m2m-btn" disabled={isStreaming} onClick={() => retryPlanBeatNow(planStuck.n)}>Keep plan &amp; retry beat {planStuck.n}</button>
          <small>Beat {planStuck.n} needs a plan decision. Only you can change the plan.</small>
        </> : <>
          <button type="button" className="m2m-btn m2m-btn-primary" disabled={isStreaming} onClick={continuePlan}>Resume building</button>
          <button type="button" className="m2m-btn" disabled={isStreaming} onClick={() => setPlanInputMode('revise')}>Revise plan</button>
          <small>The plan is paused. Nothing builds until you say so.</small>
        </>}
      </div>}
      {plan.status === 'complete' && <div className="m2m-agent-plan-actions">
        <button type="button" className="m2m-btn" disabled={isStreaming} onClick={() => state().setImplementationPlan(undefined)}>Start a new plan</button>
        <small>Every beat was built one at a time from this plan.</small>
      </div>}
      </>}
    </section>}
    {planInputMode && <div className="m2m-agent-planmode" role="status"><span>{planInputMode === 'paste' ? 'Paste your own plan below and send it — I\'ll structure it and show it back for your approval. Nothing builds yet.' : 'Type your revision notes below and send them — I\'ll update the plan only. Nothing builds until you approve.'}</span><button type="button" className="m2m-btn" onClick={() => setPlanInputMode(null)}>Cancel</button></div>}
    {transaction?.pending && <div className="m2m-agent-confirm" role="status"><strong>Replacement preview, not applied</strong><p>{receipt ? plainCommitMessage(receipt) : 'A preview is waiting for your decision.'}</p><button type="button" className="m2m-btn m2m-btn-primary" onClick={() => { const result = state().confirmAgentStageStream(transaction.id); state().appendRailMessage('agent', result ? plainCommitMessage(result) : 'The proposal expired.'); }}>Apply Replacement</button><button type="button" className="m2m-btn" onClick={() => { state().cancelAgentStageStream(transaction.id); state().appendRailMessage('agent', 'Proposal discarded. Your original document is unchanged.'); }}>Keep Current</button></div>}
    <div ref={feedRef} className="m2m-scroll m2m-agent-feed">{activeProject.rail.map((entry) => <RailEntryView key={entry.id} entry={entry} onAction={stableCardAction} onSendContext={(payload) => void run(payload)} />)}{isStreaming && <div data-testid="director-thinking-bubble" className="m2m-agent-message" role="status"><span className="m2m-director-dots" aria-label="AI Director is working"><span /><span /><span /><span /></span>{statusLabel || 'Working...'}</div>}{planRetryBeat !== null && !isStreaming && <button type="button" className="m2m-btn" onClick={() => retryPlanBeatNow(planRetryBeat)}>Retry beat {planRetryBeat} (same model)</button>}{retryPrompt && !isStreaming && <button type="button" className="m2m-btn" onClick={() => void run(retryPrompt)}>Retry Provider Request</button>}{planAwaiting && plan?.status === 'building' && !isStreaming && (() => { const upcoming = plan.beats.find((beat) => beat.status === 'pending'); return <div className="m2m-agent-nextcard" role="status"><strong>✓ Beat {planAwaiting.n} of {plan.beats.length} — "{planAwaiting.title}" is on the canvas.</strong><div className="m2m-agent-nextcard-actions"><button type="button" className="m2m-btn m2m-btn-primary" onClick={continuePlan}>{upcoming ? `Next: build beat ${upcoming.n}` : 'Finish the film ✓'}</button><button type="button" className="m2m-btn" onClick={() => setPlanInputMode('revise')}>Revise plan</button></div><small>Happy with this beat? Go next — or type a correction below and we stay on this beat until you're happy with it.</small></div>; })()}</div>
    <form className="m2m-agent-input" onSubmit={(event) => { event.preventDefault(); const text = prompt.trim(); if (!text || isStreaming) return; setPrompt(''); void runDirectorTurn(text); }}><textarea className="m2m-input" rows={2} value={prompt} onChange={(event) => setPrompt(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder={planInputMode === 'paste' ? 'Paste your plan here...' : planInputMode === 'revise' ? 'What should change in the plan?' : plan?.status === 'draft' ? 'Type changes to revise the plan, or approve it above...' : 'Describe an idea, inspect a beat, or request a precise edit...'} ></textarea><button type="submit" className="m2m-btn m2m-btn-primary" disabled={isStreaming} aria-label="Send direction"><Send size={14} /></button></form>
  </div>;
};
