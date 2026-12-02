import React, { useEffect, useRef, useState } from 'react';
import { Bot, Clapperboard, Film, ImagePlus, KeyRound, Send, Sparkles, Square, Wand2 } from 'lucide-react';
import { createParser, isElementNode } from '@openuidev/lang-core';
import { z } from 'zod/v3';
import { generateStudioBackgroundPlate } from '../ai/bgGenerator';
import { applyClearScreenReset, buildCoDirectorSystemPrompt, buildDurationPacingContract, buildSceneAwarenessSnapshot, conversationOnlyReply, formatCommittedBeatsSummary, formatRecentRailHistory, isClearScreenCommand, isConversationOnlyPrompt, parseCoDirectorStream, parseRequestedBeatCount, parseRequestedFilmDurationSec, runKeylessCoDirectorTurn } from '../ai/coDirectorBrain';
import { describeDocChange, isPendingEditConfirmation, type AgentChangeReceipt } from '../ai/changeReceipt';
import { analyzeReferenceVideoFile, buildStoryboardFromReferenceAnalysis } from '../ai/referenceVideoCloner';
import { streamByokOpenUI, type StreamOpenUIOutcome } from '../ai/streamClient';
import { chatRailLibrary, buildStoryboardSystemPrompt, OpenUIRailCardRenderer } from '../openui/chatRailLibrary';
import { compileOpenUILangToDoc, type OpenUICompileResult } from '../openui/motionStageLibrary';
import { applyStudioEdits } from '../ai/studioEdits';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import { analyzeDesignRichness, analyzeLayoutOverlaps, repairLayoutOverlaps } from '../ops/layoutGuard';
import { searchOpenverseCc0Audio, fetchCachedAudioBytes, resolveCuratedCc0MusicLoop } from '../audio/openverseAudioClient';
import { isVisionCapableModel, markEndpointTextOnly } from '../stage/captureStageSnapshot';
import { useStudioStore, type ByokConfig } from '../store/studioStore';
import { traceLogoDataUrl } from '../vector/logoDnaEngine';
import { AI_PROVIDER_PRESETS, aspectRatioSchema, ensureIntentLedger, isDarkStageMood, type AIFlightEntry, type AspectRatio, type DiscoveredModel, type MotionDoc, type ProjectRecord } from '../types/motionDoc';
import { extractOwnerDecision, guardFinishedBeats, isRetryableProviderError, buildHandoverPacket } from '../ai/continuity';
import { briefCopyIssues, draftCreativeBrief, enforceBriefTokens } from '../ai/creativeBrief';
import { dealMusicBed, describeSoundPlan, ensureSoundPlan } from '../ai/soundPlan';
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

export function buildFirstBeatInstruction(original: string, totalBeats?: number, targetSec?: number): string {
  return `Build this film ONE beat at a time. In THIS response emit only: (1) any patchProject setup (format, background, audio) and (2) the FIRST beat, complete — createBeat with a fresh ID (or patchBeat on beat 1) with its full artwork, rig casting, motion and voiceoverLine. Do NOT emit the remaining beats in this response: the app commits this beat, shows it on the canvas, and then asks you for the next beat automatically until the film is complete (${totalBeats ? `about ${totalBeats} beats` : 'the planned beat count'}${targetSec ? `, about ${targetSec} seconds in total` : ''}). Keep each response small and complete. Original request: ${original}`;
}

export function buildTruncationRetryPrompt(original: string): string {
  return `Your previous response was cut off by the provider output limit and nothing was applied. Rebuild in small parts: emit ONLY the first beat (or the first scoped change) for this request now — complete and valid. Do not emit the remaining beats in this response; the build continues automatically from what commits, and the owner can also say "continue". If a later message reports a validation error, fix exactly that field and re-emit the COMPLETE corrected batch for the original request — never shrink the build into a one-beat patch. Original request: ${original}`;
}

/** Historical API retained for callers; missing scenes are never fabricated. */
export function enforceVectorSequencePostcondition(candidate: MotionDoc, _base: MotionDoc, _prompt: string): MotionDoc { return candidate; }

interface Generation { id: string; project: ProjectRecord; signature: string; controller: AbortController; transactionId: string; replyId: string; attempt: number; committing: boolean; loggedRequests: Set<string>; prompt: string; failoverNote?: string; chunkedRebuild?: boolean; replyText?: string; committedAny?: boolean; lastAttempt?: { outcome: StreamOpenUIOutcome; system: string } }
const inspectSchema = z.object({ beatId: z.string(), frameProgress: z.number().min(0).max(1).default(0.55) }).strict();
const digest = (value: string) => { let hash = 2166136261; for (const character of value) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619); return `fnv1a_${(hash >>> 0).toString(16)}`; };

export const AgentRailPanel: React.FC = () => {
  const [prompt, setPrompt] = useState(() => typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('prompt') ?? '');
  const [isStreaming, setIsStreaming] = useState(false);
  const [statusLabel, setStatusLabel] = useState('');
  const [retryPrompt, setRetryPrompt] = useState('');
  const generationRef = useRef<Generation | null>(null);
  const videoRef = useRef<HTMLInputElement>(null); const feedRef = useRef<HTMLDivElement>(null);
  const activeProject = useStudioStore((state) => state.activeProject);
  const selectedBeatId = useStudioStore((state) => state.selectedBeatId);
  const selectedLayerId = useStudioStore((state) => state.selectedLayerId);
  const byok = useStudioStore((state) => state.byok);
  const profiles = useStudioStore((state) => state.byokProfiles);
  const transaction = useStudioStore((state) => state.agentStageTransaction);
  const receipt = useStudioStore((state) => state.agentLastReceipt);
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
  useEffect(() => useStudioStore.subscribe((next) => {
    const g = generationRef.current;
    if (g && !g.committing && (next.activeProject?.id !== g.project.id || JSON.stringify(next.activeProject.doc) !== g.signature)) stop('The project changed. Generation was cancelled without overwriting your work.');
  }), []);
  useEffect(() => { const el = feedRef.current; if (el) el.scrollTop = el.scrollHeight; }, [activeProject?.rail.length, isStreaming]);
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
    generationRef.current = g; setIsStreaming(true); setRetryPrompt(''); setStatusLabel('Looking at your project…');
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
    const safeMessage = sanitizeOwnerText(message);
    if (state().activeProject?.id === g.project.id) state().updateRailCard(g.replyId, { text: safeMessage, openUiCode: '', cardState: 'notes_requested' });
    if (originalPrompt && generationRef.current?.id === g.id) setRetryPrompt(originalPrompt);
  };
  const log = (g: Generation, outcome: StreamOpenUIOutcome, system: string, phase: AIFlightEntry['phase'], execution: NonNullable<AIFlightEntry['execution']>, compiled?: OpenUICompileResult, snapshot?: AIFlightEntry['snapshot']) => {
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
      linterReactions: { autoHealed: compiled?.telemetry.autoHealed ?? [], rejectedOps: compiled?.telemetry.rejectedOps ?? [], autoRetryTriggered: false }, error: outcome.error, execution }, g.project.id);
  };
  const request = async (g: Generation, system: string, text: string, imageDataUrl?: string, creative = false, override?: { byok: ByokConfig; discoveredModel?: DiscoveredModel }) => {
    const activeByok = override?.byok ?? byok;
    const activeDiscovered = override ? override.discoveredModel : discovered;
    const activeProvider = AI_PROVIDER_PRESETS.find((item) => item.id === activeByok.providerId) ?? provider;
    const available = activeDiscovered?.contextLength && activeDiscovered.contextLength > 0 ? activeDiscovered.contextLength - Math.ceil((system.length + text.length) / 3) - 512 : 24000;
    const outcome: StreamOpenUIOutcome = available < 512 ? { ok: false, httpStatus: null, rawText: '', ttftMs: null, totalMs: 0, streamChunks: 0, aborted: false, completed: false, requestId: crypto.randomUUID(), reasoningCharsStripped: 0, error: { code: 'context_budget_exceeded', message: 'This project context exceeds the selected model budget. Inspect a smaller scope or select a larger-context model; no context was silently discarded.' } } : await streamByokOpenUI({ byok: activeByok, system, userPrompt: text, imageDataUrl, temperature: creative ? 0.7 : 0.35, maxOutputTokens: Math.max(512, Math.min(activeDiscovered?.maxOutputTokens ?? 16384, 24000, available)), signal: g.controller.signal,
    onProgress: (_ms) => { if (current(g)) setStatusLabel(`Waiting for ${activeProvider.name}…`); },
    onReasoning: (_chars) => { if (current(g)) setStatusLabel('Thinking…'); },
    onText: (text) => { if (!current(g)) return; const parsed = parseCoDirectorStream(text); const activity = activityForStreamText(text); if (activity) setStatusLabel(activity); else if (parsed.actionKind !== 'none') setStatusLabel('Composing…'); // Live activity bar: what the stream is doing right now.
      // Preserve the model's markdown prose as it writes; only fall back to a
      // neutral line before any prose exists (v0.08.02).
      state().updateRailCard(g.replyId, { text: parsed.replyText?.trim() ? sanitizeOwnerText(parsed.replyText) : 'Preparing a proposal. No changes have been applied yet.' }); },
    });
    g.lastAttempt = { outcome, system };
    return outcome;
  };


  const requestWithFailover = async (g: Generation, system: string, text: string, imageDataUrl?: string, creative = false) => {
    const first = await request(g, system, text, imageDataUrl, creative);
    if (first.ok || !current(g) || !isRetryableProviderError(first)) return first;
    const failedId = byok.providerId;
    const candidate = state().failoverProvider(failedId);
    if (!candidate) return first;
    const fresh = state();
    const profile = fresh.byokProfiles[candidate.providerId];
    const discoveredModel = profile?.discoveredModels.find((model) => model.id === candidate.model);
    const failedName = AI_PROVIDER_PRESETS.find((item) => item.id === failedId)?.name ?? failedId;
    const nextName = AI_PROVIDER_PRESETS.find((item) => item.id === candidate.providerId)?.name ?? candidate.providerId;
    g.failoverNote = `Provider failover: ${failedName} failed (${first.error?.code ?? `HTTP ${first.httpStatus ?? '?'}`}); this turn continued with ${nextName} (${candidate.model}). Project context is provider-agnostic, so no work was lost.`;
    if (current(g)) setStatusLabel(`Switching to ${nextName}…`);
    const second = await request(g, system, text, imageDataUrl, creative, { byok: fresh.byok, discoveredModel });
    return second;
  };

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

  const apply = async (g: Generation, candidate: MotionDoc, summary: string, audio = false, extraNote = ''): Promise<AgentChangeReceipt> => {
    let note = ''; let doc = candidate;
    // Live activity (v0.08.02): the purple bar tracks the real commit phases.
    const phase = (label: string) => { if (current(g, false)) setStatusLabel(label); };
    phase(audio ? 'Finding music & sounds…' : 'Directing the scene…');
    if (audio) try { const resolved = await resolveAudio(g, candidate); doc = resolved.doc; note = resolved.note; } catch (error) { if (!current(g)) throw error; doc = { ...candidate, audio: g.project.doc.audio }; note = 'Audio lookup failed; existing audio was preserved.'; }
    phase('Directing the motion…');
    if (extraNote) note = note ? `${note} ${extraNote}` : extraNote;
    // Phase 6 executor boundary: spend Creative Brief tokens; off-brief paints map to the nearest token, disclosed.
    const brief = g.project.creativeBrief;
    if (brief) {
      const enforced = enforceBriefTokens(doc, brief);
      if (enforced.mappings.length) { doc = enforced.doc; note = `${note ? `${note} ` : ''}Creative Brief token mapping (${enforced.mappings.length}): ${enforced.mappings.slice(0, 4).join('; ')}${enforced.mappings.length > 4 ? '…' : ''}.`; }
    }
    // Motion floor: deal the brief's moment + entrance/transition variety into beats the
    // model left on defaults. Model-authored motion is never overwritten; all disclosed.
    if (brief) {
      const floor = applyMotionFloor(doc, brief);
      if (floor.momentsApplied.length || floor.entrancesVaried || floor.transitionsVaried || floor.cameraMovesDealt) {
        doc = floor.doc;
        note = `${note ? `${note} ` : ''}Motion floor (dealt, since the draft had none): moments on ${floor.momentsApplied.length} beat(s)${floor.momentsApplied.length ? ` (${floor.momentsApplied.slice(0, 3).join('; ')}${floor.momentsApplied.length > 3 ? '…' : ''})` : ''}${floor.entrancesVaried ? `, entrance variety on ${floor.entrancesVaried} beat(s)` : ''}${floor.transitionsVaried ? `, varied transitions` : ''}${floor.cameraMovesDealt ? `, camera moves on ${floor.cameraMovesDealt} beat(s)` : ''}.`;
      }
    }
    // Launch-film floor: narration-timed type (estimated, disclosed) + dealt celebration.
    if (brief) {
      const launch = applyLaunchFloor(doc, brief);
      if (launch.wordSyncedBeats || launch.particlesDealt) {
        doc = launch.doc;
        note = `${note ? `${note} ` : ''}Launch floor (dealt): ${launch.wordSyncedBeats ? `narration-timed word reveals on ${launch.wordSyncedBeats} beat(s) (estimated word timing)` : ''}${launch.wordSyncedBeats && launch.particlesDealt ? '; ' : ''}${launch.particlesDealt ? 'confetti celebration on the CTA' : ''}.`;
      }
    }
    // Music dealer + background floor for fresh builds (catalogs exist; habit is not a choice).
    if (brief) {
      const bgFloor = applyBackgroundFloor(doc, g.project.doc, brief);
      if (bgFloor.dealt) { doc = bgFloor.doc; note = `${note ? `${note} ` : ''}Background: dealt ${bgFloor.dealt} from the brief (the draft kept the blank-canvas background).`; }
      const music = dealMusicBed(doc, g.project.doc, brief);
      if (music.notes.length) { doc = music.doc; note = `${note ? `${note} ` : ''}${music.notes.join(' ')}`; }
    }
    // Sound-plan guarantee: never commit narration-lines-with-voice-off (a silent film) undisclosed.
    const sound = ensureSoundPlan(doc, g.project.doc);
    if (sound.notes.length) { doc = sound.doc; note = `${note ? `${note} ` : ''}${sound.notes.join(' ')}`; }
    // Honest voice readiness: committed script lines without synthesized clips are NOT a finished voiceover.
    if (doc.audio.voiceoverEnabled) {
      const pendingVoice = doc.beats.filter((beat) => beat.voiceoverLine?.trim() && !beat.voiceoverAudioDataUrl).length;
      if (pendingVoice) note = `${note ? `${note} ` : ''}Voiceover: ${pendingVoice} clip(s) still need synthesis — the final voice is not ready yet. Wait for synthesis to finish before playing or exporting, or the voice will be incomplete.`;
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
    if (guard.blockedBeatIds.length && result.status === 'pending-confirmation') note = `${note ? `${note} ` : ''}Continuity guard: this would wholesale-rebuild finished beat(s) ${guard.blockedBeatNames.join(', ')}, so it is held as a proposal — confirm only if you want those beats rebuilt.`;
    if (g.chunkedRebuild && result.status === 'committed') { for (const beat of doc.beats) if (beat.id !== doc.beats[0]?.id) state().setBeatProgress(beat.id, 'in-progress', 'Chunked build in progress.'); note = `${note ? `${note} ` : ''}Chunked build (the full response hit the provider output limit): ${doc.beats.length} beat(s) committed so far; the build continues automatically, or say "continue" if any beats are still missing.`; }
    if (result.status === 'committed') note = `${note ? `${note} ` : ''}Sound: ${describeSoundPlan(doc)}.`;
    if (brief && result.status === 'committed') { const design = scoreDesign(doc, brief); const copy = briefCopyIssues(doc); note = `${note ? `${note} ` : ''}Creative QA${g.chunkedRebuild ? ' (committed beats only — film still building)' : ''}: ${design.score}/100 (${Object.entries(design.breakdown).map(([k, v]) => `${k} ${v}`).join(', ')}).${design.notes.length ? ` ${design.notes.join(' ')}` : ''}${copy.length ? ` Copy-lint: ${copy.slice(0, 3).join('; ')}.` : ''}`; }
    if (state().activeProject?.id === g.project.id) {
      phase('Reviewing the film…');
      const qa = lintMotionDoc(doc);
      // The model's markdown reply is preserved at the top; the app receipt
      // (plain language, sanitized) follows it — never replaces it (v0.08.02).
      const receipt = sanitizeOwnerText(`${result.message}${note ? `\n${note}` : ''}${result.status === 'committed' ? `\nTechnical advisory: ${qa.score}/100. Visual quality is not certified by this score.` : ''}`);
      const reply = g.replyText?.trim() ? sanitizeOwnerText(g.replyText) : '';
      state().updateRailCard(g.replyId, { text: reply ? `${reply}\n\n${receipt}` : receipt, openUiCode: '', cardState: result.status === 'committed' ? 'completed' : 'pending' });
    }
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

  const run = async (text: string, mode: 'conversation' | 'storyboard' | 'build' = 'conversation', blueprint?: { code: string; count: number }, referenceImage?: string) => {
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
    const conversationOnly = mode === 'conversation' && !blueprint && isConversationOnlyPrompt(text);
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
        const system = mode === 'storyboard' ? buildStoryboardSystemPrompt({ aspectRatio: g.project.doc.format.aspectRatio, renderMode: g.project.doc.renderMode, durationDirective: buildDurationPacingContract(parseRequestedFilmDurationSec(text)) })
          : buildCoDirectorSystemPrompt({ project: g.project, selectedBeatId, selectedLayerId, userPrompt: text, hasVisionImageAttached: Boolean(image), snapshotDescription: snapshot?.source === 'canonical-renderer' ? `Beat ID ${snapshot.beatId}, frame progress ${snapshot.frameProgress}.` : undefined });
        // Foundation audit §4.4: continuation rounds of a chunked build carry
        // the compact committed-beats summary, not the full rail history.
        const history = g.chunkedRebuild && round > 0 ? formatCommittedBeatsSummary(g.project.doc) : formatRecentRailHistory(g.project);
        const instruction = [history, round === scopedRound ? (truncationRetried ? buildTruncationRetryPrompt(text) : buildFirstBeatInstruction(text, plannedBeatTotal, targetDurationSec ?? undefined)) : `Current owner request: ${text}`, blueprint ? `Approved storyboard (${blueprint.count} shots). Construct these exact concepts as editable artwork; preserve the plan's count, timings and meaning:\n${blueprint.code}` : '', inspection, expected && round !== scopedRound ? `Required final complete beat count: ${expected}.` : ''].filter(Boolean).join('\n\n');
        let outcome = await requestWithFailover(g, system, instruction, image, mode !== 'conversation');
        if (!outcome.ok && image && [400, 415, 422].includes(outcome.httpStatus ?? 0) && current(g)) {
          log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: 'failed', message: 'Image input was rejected. Retrying once with structured facts only.' }, undefined, snapshot);
          markEndpointTextOnly(byok.providerId, byok.model); image = undefined; snapshot = snapshot ? { ...snapshot, source: 'none', hash: undefined } : undefined;
          const textSystem = buildCoDirectorSystemPrompt({ project: g.project, selectedBeatId, selectedLayerId, userPrompt: text, hasVisionImageAttached: false });
          outcome = await requestWithFailover(g, textSystem, instruction, undefined, mode !== 'conversation');
        }
        // F2 (export-failure fixes): a truncated stream is SALVAGED, not discarded.
        // Complete beats already emitted are compiled and committed, the build is
        // marked chunked, and the bounded auto-continue below finishes the film.
        let salvaged = false;
        if (!outcome.ok && outcome.error?.code === 'output_truncated' && current(g) && outcome.rawText) {
          const partial = parseCoDirectorStream(outcome.rawText);
          // F10 (export 10): try the MotionVideo salvager first, then the
          // EditBatch salvager — complete StudioEdit statements extracted from
          // the truncated stream, rebuilt into a clean batch. Smaller models
          // speak EditBatch; both dialects now yield committed chunks.
          let recovered: ReturnType<typeof compileOpenUILangToDoc> | undefined;
          if (partial.actionKind === 'stage' && partial.openUiCode && countCompleteBeatStatements(partial.openUiCode) > 0) {
            try { recovered = compileOpenUILangToDoc({ rawModelOutput: partial.openUiCode, baseDoc: g.project.doc, isPatch: true }); } catch { recovered = undefined; }
          }
          if ((!recovered?.ok || !recovered.doc) && partial.openUiCode) {
            const statements = extractCompleteEditStatements(partial.openUiCode);
            if (statements.length) {
              try { recovered = compileOpenUILangToDoc({ rawModelOutput: buildSalvageBatchCode(statements), baseDoc: g.project.doc, isPatch: true }); } catch { recovered = undefined; }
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
                const result = await apply(g, recovered.doc, text, true, 'Recovered complete beats from a truncated provider response; the build continues automatically.');
                log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: result.status, message: result.message, changedFields: result.changedFields, changedLayerIds: result.changedLayerIds }, recovered, snapshot);
                const freshProject = state().activeProject;
                if (result.status === 'committed' && freshProject && freshProject.id === g.project.id && shouldAutoContinueChunks({ chunked: true, committed: true, chunksUsed, beatsNow: freshProject.doc.beats.length, beatsGrew: freshProject.doc.beats.length > beatsBeforeSalvage, targetBeats: Math.max(expected ?? 0, statedBeats ?? 0, plannedBeatTotal ?? 0, 5), maxChunks: chunkBudget })) {
                  chunksUsed++; committedChunks++;
                  g.project = freshProject;
                  g.transactionId = state().beginAgentStageStream() ?? g.transactionId;
                  g.signature = JSON.stringify(freshProject.doc);
                  image = undefined;
                  inspection = `Chunk committed (${freshProject.doc.beats.length} beat(s) so far of about ${Math.max(expected ?? 0, 5)}). Emit ONLY the next beat now (beat ${freshProject.doc.beats.length + 1}) via createBeat with a fresh ID, continuing the same film: same palette, background world and illustration style, its own grouped illustration, dealt motion and voiceoverLine. Do not repeat or rebuild earlier beats.`;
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
        // is nothing to salvage or scope. Fail over once, then fall through
        // to the scoped retry if the second provider also truncates.
        if (!outcome.ok && outcome.error?.code === 'output_truncated' && !invisibleBurnRetried && current(g) && !(outcome.rawText ?? '').trim() && (outcome.completionTokens ?? 0) >= 8000) {
          invisibleBurnRetried = true;
          const candidate = state().failoverProvider(byok.providerId);
          if (candidate) {
            const freshState = state();
            const profile = freshState.byokProfiles[candidate.providerId];
            const discoveredModel = profile?.discoveredModels.find((model) => model.id === candidate.model);
            const nextName = AI_PROVIDER_PRESETS.find((item) => item.id === candidate.providerId)?.name ?? candidate.providerId;
            g.failoverNote = `Provider failover: the first provider hit its output limit without delivering visible content (the budget was burned before any film text arrived); this turn continued with ${nextName} (${candidate.model}). No work was lost.`;
            log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: 'failed', message: 'Provider output hit its limit with no visible content (the budget was burned before any film text arrived). Failing over to the next configured provider.' }, undefined, snapshot);
            if (current(g)) setStatusLabel(`Switching to ${nextName}…`);
            outcome = await request(g, system, instruction, image, mode !== 'conversation', { byok: freshState.byok, discoveredModel });
          }
        }
        if (!outcome.ok && outcome.error?.code === 'output_truncated' && !truncationRetried && current(g)) {
          truncationRetried = true; scopedRound = round; g.chunkedRebuild = true;
          log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: 'failed', message: 'Provider output hit its limit; retrying once with a scoped first-part instruction. Nothing was applied from the truncated response.' }, undefined, snapshot);
          if (current(g)) setStatusLabel('Retrying in smaller parts…');
          continue;
        }
        if (!outcome.ok || !current(g)) {
          const message = outcome.aborted || g.controller.signal.aborted ? 'Generation cancelled. No partial changes were applied.' : outcome.error?.code === 'output_truncated' ? 'The provider hit its output limit twice, so no partial work was applied. Ask for a beat-by-beat rebuild (e.g. "rebuild beat 1"), then say "continue" for each next beat.' : outcome.error?.code === 'provider_rate_limited' ? 'The provider is rate-limited right now. No changes were applied — give it a moment, or switch provider or model and try again.' : outcome.error?.code === 'provider_upstream_5xx' ? 'The provider is temporarily unavailable. No changes were applied — try again in a moment, or switch provider or model.' : 'The provider request did not complete. No changes were applied — try again, or switch provider or model.';
          log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: outcome.aborted ? 'cancelled' : 'failed', message }, undefined, snapshot); fail(g, message, text); return;
        }
        const parsed = parseCoDirectorStream(outcome.rawText);
        if (parsed.validationError || parsed.inCodeBlock) { const message = parsed.validationError ?? 'The action block was not complete. No partial changes were applied.'; log(g, outcome, system, 'patch', { status: 'rejected', message }); fail(g, message, text); return; }
        if (conversationOnly && parsed.actionKind !== 'none') {
          state().cancelAgentStageStream(g.transactionId);
          state().updateRailCard(g.replyId, { text: `${sanitizeOwnerText(parsed.replyText.trim() || conversationOnlyReply(text))}\n\nNo document changes were applied.`, openUiCode: '' });
          log(g, outcome, system, 'patch', { status: 'reply', message: 'Conversation-only prompt; provider action suppressed; document unchanged.' }, undefined, snapshot);
          return;
        }
        if (parsed.actionKind === 'inspect') {
          const target = inspectSchema.parse(JSON.parse(parsed.openUiCode));
          if (!g.project.doc.beats.some((beat) => beat.id === target.beatId)) throw new Error('Inspection targeted an unknown beat ID.');
          log(g, outcome, system, 'patch', { status: 'reply', message: 'Read-only inspection requested.' }, undefined, snapshot);
          inspection = `Inspection of ${target.beatId}:\n${buildSceneAwarenessSnapshot(g.project.doc, target.beatId, null)}`;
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
          const compiled = compileOpenUILangToDoc({ rawModelOutput: parsed.openUiCode, baseDoc: g.project.doc, isPatch: true, expectedBeatCount: expectedBeatCountForCompile({ chunked: Boolean(g.chunkedRebuild || plannedChunks), expected }) });
          if (!compiled.ok || !compiled.doc) {
            const reason = compiled.telemetry.rejectedOps.join('; ') || compiled.telemetry.syntaxWarnings.join('; ') || 'Invalid action.';
            const message = `Edit rejected: ${humanizeRejection(reason)}`;
            log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: 'rejected', message }, compiled, snapshot);
            if (corrections < 2 && current(g)) {
              // Self-correction: return the exact validation error to the model and let it re-emit
              // the complete transaction in canonical form instead of dead-ending the turn.
              corrections++;
              inspection = (g.chunkedRebuild || plannedChunks)
                ? `Your previous EditBatch was rejected and NOTHING was applied. Reason: ${reason}\nThis is a beat-by-beat build: re-emit ONLY the corrected current chunk (the single beat you were just asked for), complete and valid — do NOT emit the whole film in this response; the app commits this beat and then asks for the next one.`
                : `Your previous EditBatch was rejected and NOTHING was applied. Reason: ${reason}\nRe-emit the COMPLETE corrected EditBatch for the original request. Canonical shapes: patches are {"patch":{...}} (deep partials); paints are objects {"kind":"solid","color":"#RRGGBB"} or {"kind":"none"} (never bare hex strings); text colors use customColor as a plain hex string with colorTone "custom"; widthPct is 8..96 (full-bleed background: x 50, y 50, widthPct 96); beat role is exactly hook|premise|mechanism|rule|consequence|cta; reference only beat/layer IDs that already exist (use createBeat/createLayer for new ones with fresh IDs).`;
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
                durationNote = `Duration normalized: the draft totalled ${rescaled.fromSec.toFixed(1)}s; beat durations were rescaled proportionally to the requested ${targetDuration}s (pacing proportions preserved).`;
              } else if (decision.action === 'commit-and-continue') {
                g.chunkedRebuild = true; chunkCommit = true;
                durationNote = `Building toward ${targetDuration}s in parts: ${decision.reason}; the build continues automatically.`;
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
          // Foundation audit §4.3: only measured overlaps buy a refinement
          // round (max one); richness issues are advisory — the deterministic
          // repairer below handles placement, and notes disclose the rest.
          if (shouldRefineLayout({ overlapCount: overlaps.length, alreadyRefined: layoutRefined }) && current(g)) {
            layoutRefined = true;
            const facts = [...overlaps.slice(0, 6).map((o) => `- ${o.message}`), ...richness.issues.slice(0, 3).map((issue) => `- ${issue}`)].join('\n');
            inspection = `Your previous EditBatch was applied, but a measured layout audit found reading-area collisions:\n${facts}\nRe-emit the COMPLETE corrected EditBatch: move artwork or labels so nothing covers or crosses text (labels ON their own card are fine), keep groups grouped, vary shape vocabulary, use soft fills instead of heavy dark outlines, and keep every text clear.`;
            if (state().activeProject?.id === g.project.id) state().updateRailCard(g.replyId, { text: 'Composition check found overlaps. Asking the model to refine…', openUiCode: '', cardState: 'notes_requested' });
            setStatusLabel('Refining the layout…');
            continue;
          }
          const repaired = repairLayoutOverlaps(finalDoc);
          if (repaired.movedLayerIds.length) designNote = `Layout guard moved ${repaired.movedLayerIds.length} artwork layer(s) clear of text.`;
          finalDoc = repaired.doc;
          overlaps = analyzeLayoutOverlaps(finalDoc);
          richness = analyzeDesignRichness(finalDoc);
          if (overlaps.length) designNote = `${designNote ? `${designNote} ` : ''}${overlaps.length} overlap(s) could not be auto-repaired — adjust those layers manually.`;
          if (richness.issues.length) designNote = `${designNote ? `${designNote} ` : ''}Design notes: ${richness.issues.slice(0, 2).join(' ')}`;
          const beatsBefore = g.project.doc.beats.length;
          const layersBefore = g.project.doc.beats.reduce((sum, beat) => sum + beat.layers.length, 0);
          const totalSecBefore = g.project.doc.beats.reduce((sum, beat) => sum + beat.durationSec, 0);
          const result = await apply(g, finalDoc, text, true, designNote);
          log(g, outcome, system, mode === 'build' ? 'build' : 'patch', { status: result.status, message: result.message, changedFields: result.changedFields, changedLayerIds: result.changedLayerIds }, compiled, snapshot);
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
              ? `Chunk committed: the film is ${freshTotalSec.toFixed(1)}s of the requested ${targetDuration}s across ${freshProject.doc.beats.length} beat(s), with about ${remainingSec}s still to build. Emit ONLY the next beat now via createBeat with a fresh ID (2–30s, sized from the remaining ${remainingSec}s), continuing the same film: same palette, background world and illustration style, its own grouped illustration, dealt motion and voiceoverLine. Do not repeat or rebuild earlier beats.`
              : `Chunk committed (${freshProject.doc.beats.length} beat(s) so far of about ${targetBeats}). Emit ONLY the next beat now (beat ${freshProject.doc.beats.length + 1}) via createBeat with a fresh ID, continuing the same film: same palette, background world and illustration style, its own grouped illustration, dealt motion and voiceoverLine. Do not repeat or rebuild earlier beats.`;
            if (current(g)) setStatusLabel(`Building beat ${freshProject.doc.beats.length + 1} of the film…`);
            continue;
          }
          return;
        }
        if (mode === 'build') { const message = 'The provider did not return a complete build action. The approved storyboard and document were preserved.'; log(g, outcome, system, 'build', { status: 'rejected', message }); fail(g, message, text); return; }
        state().cancelAgentStageStream(g.transactionId); state().updateRailCard(g.replyId, { text: `${sanitizeOwnerText(parsed.replyText || 'The provider returned no actionable reply.')}\n\nNo document changes were applied.`, openUiCode: '' }); log(g, outcome, system, 'patch', { status: 'reply', message: 'Conversation only; document unchanged.' }, undefined, snapshot); return;
      }
      if (committedChunks) { state().updateRailCard(g.replyId, { text: `Build paused after ${state().activeProject?.doc.beats.length ?? 0} beat(s) (request budget reached). Say "continue" to keep building — nothing is lost.`, openUiCode: '', cardState: 'pending' }); }
      else fail(g, 'The bounded inspection sequence ended without a complete action. No changes were applied.', text);
    } catch (error) { const message = error instanceof Error ? error.message : 'Generation failed safely.'; if (g.lastAttempt) log(g, g.lastAttempt.outcome, g.lastAttempt.system, mode === 'build' ? 'build' : 'patch', { status: g.controller.signal.aborted ? 'cancelled' : 'rejected', message }, undefined, snapshot); fail(g, message, text); }
    finally { finish(g); }
  };

  const runDirectorTurn = async (text: string) => {
    const pending = state().agentStageTransaction;
    if (pending?.pending && isPendingEditConfirmation(text)) { state().appendRailMessage('user', text); const result = state().confirmAgentStageStream(pending.id); state().appendRailMessage('agent', result?.message ?? 'The proposal expired; please request it again.'); return; }
    if (isClearScreenCommand(text)) { const g = begin(text); try { await apply(g, applyClearScreenReset(g.project.doc), text); } finally { finish(g); } return; }
    const utility = runKeylessCoDirectorTurn({ userPrompt: text, doc: state().activeProject!.doc, selectedBeatId, hasKey: canStream });
    if (utility.actionKind === 'stage' && utility.mutatedDoc) { const g = begin(text); try { await apply(g, utility.mutatedDoc, 'Explicit owner audio control'); } finally { finish(g); } return; }
    const ratio = text.trim().match(/^(?:(?:switch|change|set)(?: the)?(?: canvas| aspect ratio)?(?: to)?\s+|to\s+)?(\d+:\d+|square|widescreen|landscape|vertical)[.!\s]*$/i);
    if (ratio) { const value = ratio[1].toLowerCase(); const aspect = value === 'square' ? '1:1' : /widescreen|landscape/.test(value) ? '16:9' : value === 'vertical' ? '9:16' : value; if (aspectRatioSchema.options.includes(aspect as AspectRatio)) { state().appendRailMessage('user', text); state().setProjectAspectRatio(aspect as AspectRatio, 'user'); state().appendRailMessage('agent', `Canvas changed to ${aspect}. Review the reflowed composition.`); return; } }
    if (/^(?:fit safe zone|fit all into safe zone)$/i.test(text.trim())) { state().appendRailMessage('user', text); const result = state().fitSafeZone('all', true); state().appendRailMessage('agent', `Adjusted ${result.changedLayers} layer(s). Inspect reading areas and intentional overlaps.`); return; }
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
    await run(text);
  };

  const onCardAction = (entryId: string, code: string, event: { type: string; params: Record<string, unknown>; humanFriendlyMessage: string }) => {
    if (isStreaming) return;
    if (event.type === 'approve_storyboard') {
      try { const count = validateStoryboard(code); state().updateRailCard(entryId, { cardState: 'approved' }); state().setProjectBlueprint({ approved: true, shotsSummary: String(event.params.shotsSummary ?? event.params.title ?? 'Owner-approved storyboard') }); void run(`Build the approved ${count}-beat storyboard${typeof event.params.totalSeconds === 'number' ? ` with total duration ${event.params.totalSeconds} seconds` : ''}: ${String(event.params.title ?? '')}`, 'build', { code, count }); } catch (error) { state().appendRailMessage('agent', error instanceof Error ? error.message : 'Invalid storyboard.'); }
    } else if (event.type === 'revise_storyboard') { state().updateRailCard(entryId, { cardState: 'notes_requested' }); void run(`Revise this storyboard: ${code}\nOwner notes: ${String(event.params.note ?? '')}`, 'storyboard'); }
    else if (event.type === 'pick_direction') {
      const g = begin(`Apply selected direction: ${String(event.params.label ?? '')}`);
      try { const patch = event.params.settings ? JSON.parse(String(event.params.settings)) : { renderMode: event.params.renderMode, background: { stageMood: event.params.stageMood }, typography: { archetype: event.params.typeArchetype } }; const doc = applyStudioEdits(g.project.doc, [{ operation: 'patchProject', targetIds: [], options: { patch } }]); void apply(g, doc, 'Applied owner-selected design direction').finally(() => finish(g)); } catch (error) { fail(g, error instanceof Error ? error.message : 'Invalid direction.'); finish(g); }
    } else if (event.type === 'clarify_answer') void runDirectorTurn(String(event.params.promptText ?? event.params.label ?? ''));
    else if (event.type === 'auto_heal_qa') { const before = JSON.stringify(state().activeProject?.doc); state().autoFixReadTimeFloors(); state().appendRailMessage('agent', before !== JSON.stringify(state().activeProject?.doc) ? 'Updated estimated reading-time floors as explicitly requested. No artistic layout rewrite was performed.' : `No reading-time change was applied. ${state().vectorError || 'The current timing was retained.'}`); }
  };

  const referenceUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
    const g = begin(`Analyze reference video: ${file.name}`);
    try {
      const analysis = await analyzeReferenceVideoFile(file); if (!current(g)) return;
      state().cancelAgentStageStream(g.transactionId);
      if (canStream) { finish(g); await run(`Propose an original storyboard informed by these measured reference cuts: ${analysis.detectedShots.map((shot) => shot.durationSec).join(', ')} seconds. Aspect ${analysis.inferredAspect}, total ${analysis.durationSec}s. Do not claim visual observation if no image was attached.`, 'storyboard', undefined, vision() ? analysis.contactSheetDataUrl : undefined); }
      else state().updateRailCard(g.replyId, { text: 'Measured reference cut plan (not AI-authored creative content). Connect a provider before building original artwork.', openUiCode: buildStoryboardFromReferenceAnalysis(analysis), cardKind: 'storyboard', cardState: 'pending' });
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
      state().updateRailCard(g.replyId, { text: `${result.note}\n${resultReceipt.message}` });
    } catch (error) { fail(g, error instanceof Error ? error.message : 'Backdrop generation failed.'); } finally { finish(g); }
  };

  return <div className="m2m-agent-rail">
    <input ref={videoRef} type="file" accept="video/mp4,video/webm,video/quicktime" hidden onChange={referenceUpload} />
    <header className="m2m-agent-header"><span><Bot size={15} /> AI Co-Director <small>OpenUI</small></span><span style={{ display: 'inline-flex', gap: '6px' }}><button type="button" className="m2m-btn" title="Copy a provider-agnostic handover packet (ledger, snapshot, history digest) — paste it into any provider to resume this project" onClick={() => { const project = state().activeProject; if (!project) return; const packet = buildHandoverPacket(project); void navigator.clipboard?.writeText(packet).catch(() => undefined); state().appendRailMessage('agent', `Handover packet copied to clipboard (also shown here). Paste it into any provider session to resume "${project.doc.title}" with full continuity:\n\n${packet}`); }}>Handover</button><button type="button" className="m2m-btn" onClick={() => state().setProviderModalOpen(true)}><KeyRound size={12} />{canStream ? `${provider.id} - ${byok.model.split('/').pop()}` : 'BYOK Vault'}</button></span></header>
    <div className="m2m-agent-actions"><button className="m2m-btn" type="button" disabled={isStreaming} onClick={() => void run(prompt.trim() || `Propose an original film about ${activeProject.doc.title}`, 'storyboard')}><Clapperboard size={12} />Storyboard Film</button><button className="m2m-btn" type="button" disabled={isStreaming} onClick={() => videoRef.current?.click()}><Film size={12} />Clone .mp4</button><button className="m2m-btn" type="button" disabled={isStreaming} onClick={() => void backdrop()}><ImagePlus size={12} />AI Backdrop</button><button className="m2m-btn" type="button" disabled={isStreaming} onClick={() => void run('Discuss original aesthetic directions for this project without changing the canvas.')}><Wand2 size={12} />Directions</button></div>
    {(isStreaming || statusLabel) && <div className="m2m-agent-status" role="status"><span>{statusLabel || 'Working…'}</span>{isStreaming && <button className="m2m-btn" type="button" onClick={() => stop()}><Square size={10} />Stop</button>}</div>}
    {transaction?.pending && <div className="m2m-agent-confirm" role="status"><strong>Replacement preview, not applied</strong><p>{receipt?.message}</p><button type="button" className="m2m-btn m2m-btn-primary" onClick={() => { const result = state().confirmAgentStageStream(transaction.id); state().appendRailMessage('agent', result?.message ?? 'The proposal expired.'); }}>Apply Replacement</button><button type="button" className="m2m-btn" onClick={() => { state().cancelAgentStageStream(transaction.id); state().appendRailMessage('agent', 'Proposal discarded. Your original document is unchanged.'); }}>Keep Current</button></div>}
    <div ref={feedRef} className="m2m-scroll m2m-agent-feed">{activeProject.rail.map((entry) => <article className={`m2m-agent-message ${entry.role === 'user' ? 'm2m-agent-user' : ''}`} key={entry.id}>{entry.role !== 'user' && <small><Sparkles size={11} />{entry.role === 'agent' ? 'CO-DIRECTOR' : 'SYSTEM'}</small>}{entry.text && <ChatMarkdown text={entry.text} isUser={entry.role === 'user'} />}{entry.openUiCode && <OpenUIRailCardRenderer openUiCode={entry.openUiCode} isStreaming={false} cardState={entry.cardState} onAction={(event) => onCardAction(entry.id, entry.openUiCode!, event)} />}</article>)}{isStreaming && <div data-testid="director-thinking-bubble" className="m2m-agent-message" role="status"><span className="m2m-director-dots" aria-label="AI Director is working"><span /><span /><span /><span /></span>{statusLabel || 'Working...'}</div>}{retryPrompt && !isStreaming && <button type="button" className="m2m-btn" onClick={() => void run(retryPrompt)}>Retry Provider Request</button>}</div>
    <form className="m2m-agent-input" onSubmit={(event) => { event.preventDefault(); const text = prompt.trim(); if (!text || isStreaming) return; setPrompt(''); void runDirectorTurn(text); }}><input className="m2m-input" value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Describe an idea, inspect a beat, or request a precise edit..." /><button type="submit" className="m2m-btn m2m-btn-primary" disabled={isStreaming} aria-label="Send direction"><Send size={14} /></button></form>
  </div>;
};
