import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Clapperboard,
  Film,
  ImagePlus,
  KeyRound,
  Send,
  Sparkles,
  Square,
  Wand2,
} from 'lucide-react';
import { generateStudioBackgroundPlate } from '../ai/bgGenerator';
import {
  applyClearScreenReset,
  buildCoDirectorSystemPrompt,
  buildDurationPacingContract,
  enforceFreshBackgroundIfNeeded,
  formatRecentRailHistory,
  isClearScreenCommand,
  parseCoDirectorStream,
  parseRequestedDurationSec,
  pickFreshArtDirections,
  runKeylessCoDirectorTurn,
} from '../ai/coDirectorBrain';
import {
  analyzeReferenceVideoFile,
  buildStoryboardFromReferenceAnalysis,
} from '../ai/referenceVideoCloner';
import { streamByokOpenUI } from '../ai/streamClient';
import {
  buildQAReportOpenUICode,
  buildStoryboardSystemPrompt,
  OpenUIRailCardRenderer,
  synthesizeOfflineDirectionPickerOpenUI,
  synthesizeOfflineStageFromStoryboard,
  synthesizeOfflineStoryboardOpenUI,
} from '../openui/chatRailLibrary';
import {
  buildMotionStageSystemPrompt,
  compileOpenUILangToDoc,
  docToOpenUILang,
  extractOpenUICodeAndReasoning,
} from '../openui/motionStageLibrary';
import { ensureActiveDocAudio, userPromptRequestsAudioSilence } from '../audio/eventsBus';
import {
  getSharedAudioContext,
  loadActiveSndSpriteForPack,
  requestAllBeatsTtsVoiceover,
} from '../audio/liveStudioAudioPlayer';
import { resolveStudioVoiceProfile } from '../audio/voiceCatalog';
import { lintMotionDoc } from '../ops/lintMotionDoc';
import {
  fetchCachedAudioBytes,
  resolveCuratedCc0MusicLoop,
  searchOpenverseCc0Audio,
} from '../audio/openverseAudioClient';
import {
  captureBeatStageVisionSnapshot,
  isVisionCapableModel,
  markEndpointTextOnly,
} from '../stage/captureStageSnapshot';
import { useStudioStore } from '../store/studioStore';
import { ChatMarkdown } from './ChatMarkdown';
import { traceLogoDataUrl } from '../vector/logoDnaEngine';
import {
  AI_PROVIDER_PRESETS,
  aspectRatioSchema,
  ensureUniqueStageIds,
  isDarkStageMood,
  musicBedSchema,
  resolvePixelDimensions,
  type AspectRatio,
  type MotionDoc,
  type RenderMode,
  type StageMood,
  type TypographyArchetype,
} from '../types/motionDoc';

export function verifyAgentGeometryFulfillment(candidate: MotionDoc, base: MotionDoc, prompt: string): { doc: MotionDoc; rejected: boolean; reason: string } {
  if (!/\b(scale|resize|larger|bigger|smaller|shrink|enlarge|largest)\b/i.test(prompt)) return { doc: candidate, rejected: false, reason: '' };
  const baseLayers = base.beats.flatMap((beat) => beat.layers);
  const candidateLayers = candidate.beats.flatMap((beat) => beat.layers);
  const target = baseLayers.filter((layer) => layer.kind === 'logo').length === 1
    ? baseLayers.find((layer) => layer.kind === 'logo')
    : baseLayers[0];
  if (!target) return { doc: candidate, rejected: false, reason: '' };
  const next = candidateLayers.find((layer) => layer.id === target.id);
  if (!next) return { doc: base, rejected: true, reason: `I could not verify the requested resize because ${target.name} was missing from the proposed result.` };
  const before = target.widthPct * target.scale;
  const after = next.widthPct * next.scale;
  const expectsSmaller = /\b(smaller|shrink|reduce|decrease|divide)\b/i.test(prompt);
  const expectsLarger = /\b(larger|bigger|enlarge|largest|scale again|multiply)\b/i.test(prompt) && !expectsSmaller;
  const fulfilled = expectsSmaller ? after < before - 0.01 : expectsLarger ? after > before + 0.01 : Math.abs(after - before) > 0.01;
  return fulfilled
    ? { doc: candidate, rejected: false, reason: '' }
    : { doc: base, rejected: true, reason: `The agent response did not actually ${expectsSmaller ? 'reduce' : 'increase'} ${target.name}; I preserved the previous stage instead of reporting false success.` };
}

export function enforceNonDestructivePatch(candidate: MotionDoc, base: MotionDoc, prompt: string): { doc: MotionDoc; rejected: boolean; reason: string } {
  const destructiveIntent = /\b(delete|remove|discard|clear|replace|start over|wipe)\b/i.test(prompt);
  if (destructiveIntent) return { doc: candidate, rejected: false, reason: '' };
  const candidateIds = new Set(candidate.beats.flatMap((beat) => beat.layers.map((layer) => layer.id)));
  const missing = base.beats.flatMap((beat) => beat.layers.filter((layer) => !candidateIds.has(layer.id)));
  if (missing.length === 0) return { doc: candidate, rejected: false, reason: '' };
  const vectorIntent = /\b(union|unite|subtract|intersect|exclude|xor|divide|trim|merge|compound|join|mask|clip|combine|cut|punch|hole|weld)\b/i.test(prompt);
  const consumed = new Set(candidate.beats.flatMap((beat) => beat.layers.flatMap((layer) => layer.vectorSourceIds ?? [])));
  if (vectorIntent && missing.every((layer) => layer.kind === 'vector' && !layer.locked && consumed.has(layer.id))) return { doc: candidate, rejected: false, reason: '' };
  const protectedMissing = missing.filter((layer) => layer.kind === 'logo' || layer.kind === 'vector' || Boolean(layer.groupId));
  const names = (protectedMissing.length > 0 ? protectedMissing : missing).slice(0, 3).map((layer) => layer.name).join(', ');
  return {
    doc: base,
    rejected: true,
    reason: `The proposed patch would remove ${missing.length} existing layer${missing.length === 1 ? '' : 's'}${names ? ` (${names})` : ''}. I preserved the current stage instead.`,
  };
}

export function enforceVectorSequencePostcondition(candidate: MotionDoc, base: MotionDoc, prompt: string): MotionDoc {
  const asksThree = /\b(?:3|three)\s*(?:distinct\s*)?beats?\b/i.test(prompt);
  const asksVectorSequence = /\bvector\b/i.test(prompt) && /\b(?:morph|blob|star|spiral|different arts?|separate editable)\b/i.test(prompt);
  if (!asksThree || !asksVectorSequence || candidate.beats.length >= 3) return candidate;

  const sourceBeat = candidate.beats[0] ?? base.beats[0];
  const specs = [
    { primitive: 'blob' as const, name: 'Organic Blob', rotationDeg: -8 },
    { primitive: 'star' as const, name: 'Geometric Star', rotationDeg: 8 },
    { primitive: 'spiral' as const, name: 'Flowing Spiral', rotationDeg: -6 },
  ];
  const existingVector = sourceBeat.layers.find((layer) => layer.kind === 'vector');
  const beats = specs.map((spec, index) => ({
    ...sourceBeat,
    id: `beat-vector-${index + 1}-${Date.now().toString(36)}`,
    role: (index === 0 ? 'hook' : index === 1 ? 'mechanism' : 'cta') as typeof sourceBeat.role,
    durationSec: Math.max(2.6, sourceBeat.durationSec || 3.2),
    transitionOut: index < 2 ? 'blurCrossfade' as const : 'blurCrossfade' as const,
    morphId: 'vector-triptych',
    layers: [{
      ...(existingVector ?? sourceBeat.layers[0]),
      id: `vector-triptych-${index + 1}`,
      kind: 'vector' as const,
      name: spec.name,
      vectorPrimitive: spec.primitive,
      vectorPathData: '',
      vectorPoints: spec.primitive === 'star' ? 5 : 48,
      x: 50, y: 50, widthPct: 64, scale: 1,
      rotationDeg: spec.rotationDeg,
      entrance: index === 1 ? 'scaleSnapLock' as const : 'popSpring' as const,
      vectorFill: existingVector?.vectorFill ?? { kind: 'none' as const, color: 'none', secondaryColor: 'none', angleDeg: 0, opacity: 1 },
      vectorStroke: existingVector?.vectorStroke ?? { kind: 'solid' as const, color: base.brandKit.accent, secondaryColor: base.brandKit.secondary, angleDeg: 0, opacity: 1 },
      vectorStrokeWidth: existingVector?.vectorStrokeWidth ?? 2.5,
    }],
  }));
  return { ...candidate, title: 'Vector Morph Triptych', beats };
}

function hashPromptDigest(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `fnv1a_${(h >>> 0).toString(16).padStart(8, '0')}`;
}

function extractShotsFromStoryboardOpenUI(blueprintOpenUI: string): {
  title: string;
  aspectRatio: string;
  renderMode: string;
  shots: Array<Record<string, unknown>>;
} {
  const titleMatch = blueprintOpenUI.match(/StoryboardBlueprint\(\s*"([^"]+)"/);
  const aspectMatch = blueprintOpenUI.match(
    /StoryboardBlueprint\(\s*"[^"]+"\s*,\s*"([^"]+)"/
  );
  const modeMatch = blueprintOpenUI.match(
    /StoryboardBlueprint\(\s*"[^"]+"\s*,\s*"[^"]+"\s*,\s*"([^"]+)"/
  );

  const beatRows = Array.from(
    blueprintOpenUI.matchAll(
      /BeatRow\(\s*(\d+)\s*,\s*"([^"]+)"\s*,\s*([\d.]+)\s*,\s*"((?:[^"\\]|\\.)*)"\s*,\s*"((?:[^"\\]|\\.)*)"\s*,\s*"((?:[^"\\]|\\.)*)"\s*,\s*"((?:[^"\\]|\\.)*)"\s*\)/g
    )
  ).map((m) => ({
    shotNumber: Number(m[1]),
    role: m[2],
    durationSec: Number(m[3]),
    headline: m[4].replace(/\\"/g, '"'),
    voiceoverLine: m[5].replace(/\\"/g, '"'),
    whatMovesAndCamera: m[6].replace(/\\"/g, '"'),
    morphToNext: m[7].replace(/\\"/g, '"'),
  }));

  return {
    title: titleMatch?.[1] ?? 'Directed Motion Film',
    aspectRatio: aspectMatch?.[1] ?? '9:16',
    renderMode: modeMatch?.[1] ?? 'hybridCinema',
    shots: beatRows,
  };
}

export const AgentRailPanel: React.FC = () => {
  const [prompt, setPrompt] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('prompt')?.trim() ?? '';
  });
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingCardId, setStreamingCardId] = useState<string | null>(null);
  const [statusLabel, setStatusLabel] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.has('prompt')) {
      const incoming = params.get('prompt')?.trim() ?? '';
      if (incoming) setPrompt(incoming);
      params.delete('prompt');
      const cleanQuery = params.toString();
      const nextUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  const abortRef = useRef<AbortController | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const chatFeedRef = useRef<HTMLDivElement | null>(null);

  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const selectedLayerId = useStudioStore((s) => s.selectedLayerId);
  const byok = useStudioStore((s) => s.byok);
  const setProviderModalOpen = useStudioStore((s) => s.setProviderModalOpen);
  const appendRailMessage = useStudioStore((s) => s.appendRailMessage);
  const appendRailCard = useStudioStore((s) => s.appendRailCard);
  const updateRailCard = useStudioStore((s) => s.updateRailCard);
  const setProjectBlueprint = useStudioStore((s) => s.setProjectBlueprint);
  const beginAgentStageStream = useStudioStore((s) => s.beginAgentStageStream);
  const updateAgentStageStreamLive = useStudioStore((s) => s.updateAgentStageStreamLive);
  const commitAgentStageStream = useStudioStore((s) => s.commitAgentStageStream);
  const mutateDoc = useStudioStore((s) => s.mutateDoc);
  const autoFixReadTimeFloors = useStudioStore((s) => s.autoFixReadTimeFloors);
  const setProjectAspectRatio = useStudioStore((s) => s.setProjectAspectRatio);
  const selectAllSceneLayers = useStudioStore((s) => s.selectAllSceneLayers);
  const centralizeSelectedLayers = useStudioStore((s) => s.centralizeSelectedLayers);
  const recordAIFlight = useStudioStore((s) => s.recordAIFlight);

  const railLen = activeProject?.rail.length ?? 0;
  useEffect(() => {
    const el = chatFeedRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [railLen, isStreaming]);

  if (!activeProject) return null;

  const activePreset =
    AI_PROVIDER_PRESETS.find((p) => p.id === byok.providerId) ?? AI_PROVIDER_PRESETS[0];
  const isLocalProvider = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(
    byok.baseUrl.trim()
  );
  const hasKey = byok.apiKey.trim().length > 0;
  const canStreamLiveByok = (hasKey || isLocalProvider) && byok.model.trim().length > 0;

  const handleStopGenerating = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setStreamingCardId(null);
    setStatusLabel('Generation stopped by user.');
  };

  const rejectedAudioUrlsRef = useRef<Set<string>>(new Set());

  /**
   * Resolves AI-requested Openverse CC0 music/SFX search queries AND guarantees that
   * when a user dislikes or asks to swap the current sound/music, the AI never repeats
   * the exact same audio URL or preset!
   */
  const resolveAiAudioSearchAndAntiRepeat = async (opts: {
    candidateDoc: MotionDoc;
    baseDoc: MotionDoc;
    userPrompt: string;
  }): Promise<{ doc: MotionDoc; audioNote: string }> => {
    let nextDoc = opts.candidateDoc;
    const lowerPrompt = opts.userPrompt.toLowerCase();
    const userDislikedOrAskedNewSound =
      /\b(don'?t\s+like|dislike|hate|bad|annoying|wrong|change|different|another|swap|replace|new|fresh|search|find)\b/i.test(
        lowerPrompt
      ) && /\b(sound|music|audio|track|beat|loop|song|sfx|melody|vibe)\b/i.test(lowerPrompt);

    const prevCurated = resolveCuratedCc0MusicLoop(opts.baseDoc.audio.musicBed);
    const prevActiveUrl = opts.baseDoc.audio.openverseMusicUrl || prevCurated?.url || '';

    if (userDislikedOrAskedNewSound && prevActiveUrl) {
      rejectedAudioUrlsRef.current.add(prevActiveUrl);
    }

    const explicitQuery = (nextDoc.audio.musicSearchQuery || '').trim();
    const queryChanged =
      explicitQuery.length > 0 &&
      explicitQuery !== (opts.baseDoc.audio.musicSearchQuery || '').trim();

    // Derive a smart live CC0 search query if the user asked for a new/different sound AND either
    // the model supplied `musicSearchQuery` OR lazily repeated the old preset!
    const repeatedSameTrackOnComplaint =
      userDislikedOrAskedNewSound &&
      nextDoc.audio.musicBed !== 'none' &&
      nextDoc.audio.musicBed === opts.baseDoc.audio.musicBed &&
      !queryChanged;

    let searchTerm = queryChanged ? explicitQuery : '';
    if (!searchTerm && repeatedSameTrackOnComplaint) {
      const cleanedTopic = lowerPrompt
        .replace(
          /\b(i|don'?t|do|not|like|the|this|current|sound|music|audio|track|change|it|to|something|give|me|a|an|please|find|search|for|try|another|different)\b/g,
          ' '
        )
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      searchTerm = cleanedTopic.length >= 3 ? `${cleanedTopic} loop` : 'synth loop';
    }

    const notes: string[] = [];

    if (searchTerm) {
      setStatusLabel(`Searching Openverse CC0 catalog for "${searchTerm}"...`);
      try {
        const hits = await searchOpenverseCc0Audio({
          category: 'loops',
          query: searchTerm,
          pageSize: 12,
        });

        const freshHit = hits.find(
          (h) =>
            h.audioUrl &&
            h.audioUrl !== prevActiveUrl &&
            !rejectedAudioUrlsRef.current.has(h.audioUrl)
        );

        if (freshHit) {
          await fetchCachedAudioBytes(freshHit.audioUrl);
          const ensuredBed =
            nextDoc.audio.musicBed === 'none' ? 'warmPulse' : nextDoc.audio.musicBed;
          nextDoc = {
            ...nextDoc,
            audio: {
              ...nextDoc.audio,
              musicBed: ensuredBed,
              musicSearchQuery: searchTerm,
              openverseMusicUrl: freshHit.audioUrl,
              openverseMusicTitle: `${freshHit.title} · ${freshHit.creator}`,
            },
          };
          notes.push(
            `Loaded fresh CC0 music track: "${freshHit.title}" by ${freshHit.creator} (${freshHit.sizeLabel})`
          );
        }
      } catch {
        // Offline or Openverse timeout — fall through to curated non-repeating preset rotation below
      }

      if (notes.length === 0 && repeatedSameTrackOnComplaint) {
        const allPresets = musicBedSchema.options.filter(
          (p): p is Exclude<MotionDoc['audio']['musicBed'], 'none'> => p !== 'none'
        );
        const curIdx = Math.max(
          0,
          allPresets.findIndex((p) => p === opts.baseDoc.audio.musicBed)
        );
        const nextPreset =
          allPresets.find((p) => {
            const loop = resolveCuratedCc0MusicLoop(p);
            return (
              p !== opts.baseDoc.audio.musicBed &&
              loop &&
              !rejectedAudioUrlsRef.current.has(loop.url)
            );
          }) ?? allPresets[(curIdx + 1) % allPresets.length];
        const fallbackLoop = resolveCuratedCc0MusicLoop(nextPreset);
        if (fallbackLoop) {
          await fetchCachedAudioBytes(fallbackLoop.url);
        }
        nextDoc = {
          ...nextDoc,
          audio: {
            ...nextDoc.audio,
            musicBed: nextPreset,
            openverseMusicUrl: '',
            openverseMusicTitle: '',
          },
        };
        notes.push(`Switched music bed to "${fallbackLoop?.title ?? nextPreset}"`);
      }
    }

    const sfxQuery = (nextDoc.audio.sfxSearchQuery || '').trim();
    if (sfxQuery && sfxQuery !== (opts.baseDoc.audio.sfxSearchQuery || '').trim()) {
      try {
        const sfxHits = await searchOpenverseCc0Audio({
          category: 'whoosh',
          query: sfxQuery,
          pageSize: 8,
        });
        const prevSfxUrl = opts.baseDoc.audio.customTransitionSfxUrl || '';
        const freshSfx = sfxHits.find(
          (h) =>
            h.audioUrl &&
            h.audioUrl !== prevSfxUrl &&
            !rejectedAudioUrlsRef.current.has(h.audioUrl)
        );
        if (freshSfx) {
          await fetchCachedAudioBytes(freshSfx.audioUrl);
          nextDoc = {
            ...nextDoc,
            audio: {
              ...nextDoc.audio,
              soundPack:
                nextDoc.audio.soundPack === 'silent' ? 'cleanGlass' : nextDoc.audio.soundPack,
              customTransitionSfxUrl: freshSfx.audioUrl,
              customTransitionSfxTitle: `${freshSfx.title} · ${freshSfx.creator}`,
            },
          };
          notes.push(`Loaded fresh CC0 transition SFX: "${freshSfx.title}"`);
        }
      } catch {
        // Keep existing transition SFX if offline
      }
    }

    // Guarantee sound & music stay active on agent builds/patches unless user explicitly asked for silence
    nextDoc = ensureActiveDocAudio(nextDoc, opts.userPrompt);
    getSharedAudioContext();
    if (nextDoc.audio.soundPack !== 'silent') {
      void loadActiveSndSpriteForPack(nextDoc.audio.soundPack);
    }

    // If Co-Director enabled voiceover or changed narrator/prosody on scripted beats, synthesize Studio Neural VO & lock timing!
    const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
    const voTurnedOn = nextDoc.audio.voiceoverEnabled && !opts.baseDoc.audio.voiceoverEnabled;
    const voProsodyChanged =
      nextDoc.audio.voiceoverEnabled &&
      (nextDoc.audio.ttsVoice !== opts.baseDoc.audio.ttsVoice ||
        Math.abs((nextDoc.audio.voiceRate ?? 1.0) - (opts.baseDoc.audio.voiceRate ?? 1.0)) > 0.01 ||
        Math.abs((nextDoc.audio.voicePitch ?? 0) - (opts.baseDoc.audio.voicePitch ?? 0)) > 0.05);
    const hasScriptedBeats = nextDoc.beats.some((b) => Boolean(b.voiceoverLine?.trim()));

    if (!isJsdom && hasScriptedBeats && (voTurnedOn || voProsodyChanged)) {
      const voiceProfile = resolveStudioVoiceProfile(nextDoc.audio.ttsVoice);
      setStatusLabel(`Synthesizing ${voiceProfile.name} studio voiceover & syncing beats...`);
      try {
        const batch = await requestAllBeatsTtsVoiceover({
          doc: nextDoc,
          byok,
          autoSyncTiming: true,
        });
        nextDoc = batch.doc;
        if (batch.synthesizedCount > 0) {
          notes.push(
            `Synthesized ${batch.synthesizedCount} beat(s) with ${voiceProfile.label} (${(
              nextDoc.audio.voiceRate ?? 1.0
            ).toFixed(2)}x, ${(nextDoc.audio.voicePitch ?? 0) >= 0 ? '+' : ''}${(
              nextDoc.audio.voicePitch ?? 0
            ).toFixed(1)} st) & locked final-beat sync`
          );
        }
      } catch {
        // Keep estimated auto-sync timing if offline
      }
    }

    return { doc: nextDoc, audioNote: notes.join(' · ') };
  };

  /**
   * Phase 1: Stream an interactive OpenUI `StoryboardBlueprint` card into the Chat Rail!
   */
  const runStoryboardFlow = async (
    topicPrompt: string,
    opts?: {
      revisionNotes?: string;
      previousSummary?: string;
      imageDataUrl?: string;
      skipUserEcho?: boolean;
      flightPhase?: 'storyboard' | 'vision_ref';
    }
  ) => {
    if (!opts?.skipUserEcho) {
      appendRailMessage('user', topicPrompt);
    }

    const rawDoc = useStudioStore.getState().activeProject?.doc ?? activeProject.doc;
    if (!userPromptRequestsAudioSilence(topicPrompt)) {
      const withAudio = ensureActiveDocAudio(rawDoc, topicPrompt);
      if (withAudio !== rawDoc) {
        mutateDoc(
          'agent_activate_audio',
          'Activated studio sound & music as Co-Director started working',
          (d) => ensureActiveDocAudio(d, topicPrompt),
          'agent'
        );
      }
      getSharedAudioContext();
      if (withAudio.audio.soundPack !== 'silent') {
        void loadActiveSndSpriteForPack(withAudio.audio.soundPack);
      }
    }
    const doc = useStudioStore.getState().activeProject?.doc ?? rawDoc;
    const durationDirective = buildDurationPacingContract(parseRequestedDurationSec(topicPrompt));
    const systemPrompt = buildStoryboardSystemPrompt({
      aspectRatio: doc.format.aspectRatio,
      renderMode: doc.renderMode,
      previousSummary: opts?.previousSummary,
      durationDirective,
    });
    const fullUserPrompt = opts?.revisionNotes
      ? `Original creative brief: ${topicPrompt}\nDirector revision notes to incorporate: ${opts.revisionNotes}\nEmit the updated StoryboardBlueprint.`
      : `Create a numbered StoryboardBlueprint for: ${topicPrompt}`;

    const cardId = appendRailCard({
      role: 'agent',
      text: opts?.revisionNotes
        ? 'Updated storyboard blueprint — review shots or click Approve & Build Stage:'
        : 'Proposed storyboard blueprint — review numbered shots, VO & transitions before building:',
      openUiCode: '',
      cardKind: 'storyboard',
      cardState: 'pending',
    });

    setIsStreaming(true);
    setStreamingCardId(cardId);
    setStatusLabel(
      canStreamLiveByok
        ? `Streaming storyboard via ${activePreset.name} (${byok.model})...`
        : 'Composing OpenUI StoryboardBlueprint...'
    );

    if (canStreamLiveByok) {
      const controller = new AbortController();
      abortRef.current = controller;
      let lastFlush = 0;

      const outcome = await streamByokOpenUI({
        byok,
        system: systemPrompt,
        userPrompt: fullUserPrompt,
        imageDataUrl: opts?.imageDataUrl,
        temperature: 0.35,
        signal: controller.signal,
        onText: (acc) => {
          const now = performance.now();
          if (now - lastFlush > 65) {
            lastFlush = now;
            const extracted = extractOpenUICodeAndReasoning(acc);
            updateRailCard(cardId, { openUiCode: extracted.code });
          }
        },
      });

      const extracted = extractOpenUICodeAndReasoning(outcome.rawText);
      const finalCode = extracted.code.includes('StoryboardBlueprint')
        ? extracted.code
        : synthesizeOfflineStoryboardOpenUI(topicPrompt, doc, opts?.revisionNotes);

      updateRailCard(cardId, { openUiCode: finalCode });

      recordAIFlight({
        turnId: `turn_${Date.now().toString(36)}`,
        at: Date.now(),
        phase: opts?.flightPhase ?? 'storyboard',
        provider: byok.providerId,
        model: byok.model,
        httpStatus: outcome.httpStatus,
        timing: {
          ttftMs: outcome.ttftMs,
          totalMs: outcome.totalMs,
          streamChunks: outcome.streamChunks,
          aborted: outcome.aborted,
        },
        usage: {
          promptTokens: outcome.promptTokens,
          completionTokens: outcome.completionTokens,
          reasoningCharsStripped:
            outcome.reasoningCharsStripped + extracted.reasoningCharsStripped,
        },
        promptDigest: {
          systemPromptHash: hashPromptDigest(systemPrompt),
          aspectRatio: doc.format.aspectRatio,
          renderMode: doc.renderMode,
          beatCount: doc.beats.length,
          lockedPaths: Object.keys(doc.locks),
        },
        rawModelOutput: outcome.rawText || finalCode,
        openUiParse: {
          validStatements: finalCode.split('\n').filter((l: string) => l.includes('=')).length,
          recoveredStatements: outcome.ok ? 0 : 1,
          syntaxWarnings: outcome.error ? [outcome.error.message] : [],
          unknownComponents: [],
        },
        linterReactions: {
          autoHealed: [],
          rejectedOps: [],
          autoRetryTriggered: false,
        },
        error: outcome.error,
      });

      setIsStreaming(false);
      setStreamingCardId(null);
      setStatusLabel(null);
      return;
    }

    // Keyless OpenUI Lang Storyboard synthesizer (uses exact same `<Renderer>` approval card!)
    const startMs = performance.now();
    const syntheticOpenUI = synthesizeOfflineStoryboardOpenUI(
      topicPrompt,
      doc,
      opts?.revisionNotes
    );
    updateRailCard(cardId, { openUiCode: syntheticOpenUI });

    const elapsed = Math.max(6, Math.round(performance.now() - startMs));
    recordAIFlight({
      turnId: `turn_${Date.now().toString(36)}`,
      at: Date.now(),
      phase: opts?.flightPhase ?? 'storyboard',
      provider: hasKey ? `${byok.providerId} (select model in Vault)` : 'keyless-openui-director',
      model: byok.model || 'openui-deterministic-storyboard-v1',
      httpStatus: 200,
      timing: { ttftMs: elapsed, totalMs: elapsed, streamChunks: 1, aborted: false },
      promptDigest: {
        systemPromptHash: hashPromptDigest(systemPrompt),
        aspectRatio: doc.format.aspectRatio,
        renderMode: doc.renderMode,
        beatCount: doc.beats.length,
        lockedPaths: Object.keys(doc.locks),
      },
      rawModelOutput: syntheticOpenUI,
      openUiParse: {
        validStatements: syntheticOpenUI.split('\n').filter((l: string) => l.includes('=')).length,
        recoveredStatements: 0,
        syntaxWarnings: [],
        unknownComponents: [],
      },
      linterReactions: {
        autoHealed: [],
        rejectedOps: [],
        autoRetryTriggered: false,
      },
    });

    setIsStreaming(false);
    setStreamingCardId(null);
    setStatusLabel(null);
  };

  /**
   * Phase 2: Build full MotionDoc stage progressively from an approved StoryboardBlueprint (or patch existing stage)!
   */
  const runStageGenerationOrPatch = async (opts: {
    phase: 'build' | 'patch';
    instruction: string;
    approvedBlueprintCode?: string;
    approvedShots?: Array<Record<string, unknown>>;
    approvedTitle?: string;
    approvedAspect?: string;
    approvedRenderMode?: string;
    isPatch?: boolean;
  }) => {
    const currentProj = useStudioStore.getState().activeProject ?? activeProject;
    const baseDoc = currentProj.doc;
    const currentProgram = docToOpenUILang(baseDoc);
    const lockedSummary = Object.keys(baseDoc.locks).filter((k) => baseDoc.locks[k]);

    const freshDirs = pickFreshArtDirections(
      `${opts.approvedTitle ?? ''} ${opts.instruction} ${baseDoc.title}`,
      baseDoc.background,
      `${currentProj.id}_${currentProj.rail.length}`
    );
    const artDirectionDirective = freshDirs[0]
      ? `Recommended non-repeating Studio Atmosphere for this film: stageMood="${freshDirs[0].stageMood}", bgFamily="${freshDirs[0].bgFamily}", bgPreset="${freshDirs[0].bgPreset}", typeArchetype="${freshDirs[0].typeArchetype}" (${freshDirs[0].label}). Avoid repeating "${baseDoc.background.preset}".`
      : undefined;
    const durationDirective = buildDurationPacingContract(
      parseRequestedDurationSec(`${opts.approvedTitle ?? ''} ${opts.instruction}`)
    );

    const systemPrompt = buildMotionStageSystemPrompt({
      editMode: Boolean(opts.isPatch),
      currentOpenUiProgram: currentProgram,
      approvedStoryboardSummary: opts.approvedBlueprintCode,
      artDirectionDirective,
      durationDirective,
      lockedSummary,
    });

    const userPrompt = opts.approvedBlueprintCode
      ? `Approved StoryboardBlueprint:\n${opts.approvedBlueprintCode}\n\nCompile EVERY SINGLE BEAT of this approved storyboard into a complete MotionVideo OpenUI stage with expressive freeform layers, camera shots, and kinetic entrances. Put \`root = MotionVideo(...)\` and \`cfg = StageConfig(...)\` FIRST.`
      : opts.instruction;

    beginAgentStageStream();
    setIsStreaming(true);
    setStatusLabel(
      canStreamLiveByok
        ? `Streaming OpenUI Stage via ${activePreset.name}...`
        : 'Compiling OpenUI Stage & running QA Auto-Healer...'
    );

    if (canStreamLiveByok) {
      const controller = new AbortController();
      abortRef.current = controller;
      let lastStageFlush = 0;

      const outcome = await streamByokOpenUI({
        byok,
        system: systemPrompt,
        userPrompt,
        temperature: 0.25,
        signal: controller.signal,
        onReasoning: (chars) => {
          if (chars > 120) {
            setStatusLabel(
              `Reasoning (${chars.toLocaleString()} chars) via ${activePreset.name}...`
            );
          }
        },
        onText: (acc) => {
          const now = performance.now();
          if (now - lastStageFlush > 85) {
            lastStageFlush = now;
            setStatusLabel(`Streaming OpenUI Stage via ${activePreset.name}...`);
            const preview = compileOpenUILangToDoc({
              rawModelOutput: acc,
              baseDoc,
              isPatch: opts.isPatch,
              streaming: true,
            });
            if (preview.ok && preview.doc) {
              const previewSafety = opts.isPatch ? enforceNonDestructivePatch(preview.doc, baseDoc, opts.instruction) : { doc: preview.doc, rejected: false, reason: '' };
              if (!previewSafety.rejected) updateAgentStageStreamLive(previewSafety.doc);
            }
          }
        },
      });

      let compiled = compileOpenUILangToDoc({
        rawModelOutput: outcome.rawText,
        baseDoc,
        isPatch: opts.isPatch,
        streaming: false,
      });

      let autoRetryTriggered = false;
      const hasCriticalError =
        !compiled.ok ||
        !compiled.doc ||
        (compiled.qa?.checks.some((c) => c.severity === 'error') ?? false);

      // 1-shot automatic self-healing retry if critical QA error or 0 valid OpenUI statements
      if (!outcome.aborted && hasCriticalError) {
        autoRetryTriggered = true;
        setStatusLabel('Auto-healing OpenUI statements via 1-shot QA retry...');
        const defectNote = !compiled.ok
          ? 'Previous output contained no valid MotionVideo root. Emit ONLY OpenUI Lang assignments ending with root = MotionVideo(...).'
          : `Fix these QA defects: ${(compiled.qa?.checks ?? [])
              .filter((c) => c.severity !== 'pass')
              .map((c) => c.message)
              .join('; ')}`;

        const retryOutcome = await streamByokOpenUI({
          byok,
          system: systemPrompt,
          userPrompt: `${userPrompt}\n\nIMPORTANT SELF-HEAL NOTE: ${defectNote}`,
          temperature: 0.2,
          signal: controller.signal,
        });
        if (retryOutcome.ok) {
          compiled = compileOpenUILangToDoc({
            rawModelOutput: retryOutcome.rawText,
            baseDoc,
            isPatch: opts.isPatch,
            streaming: false,
          });
        }
      }

      // Deterministic OpenUI fallback & Partial-Build Beat Completion Guarantee!
      // If an approved Storyboard has N shots (e.g. 9 or 14 shots) and the LLM failed OR stopped early (e.g. built only 2 beats),
      // guarantee 100% of approved Storyboard shots are built on the timeline!
      if (opts.approvedBlueprintCode) {
        const parsedBlueprint = extractShotsFromStoryboardOpenUI(opts.approvedBlueprintCode);
        const expectedShots =
          opts.approvedShots && opts.approvedShots.length > 0
            ? opts.approvedShots
            : parsedBlueprint.shots;

        if (!compiled.ok || !compiled.doc || compiled.doc.beats.length < expectedShots.length) {
          const fallbackCode = synthesizeOfflineStageFromStoryboard({
            title: opts.approvedTitle || parsedBlueprint.title,
            aspectRatio: opts.approvedAspect || parsedBlueprint.aspectRatio,
            renderMode: opts.approvedRenderMode || parsedBlueprint.renderMode,
            shots: expectedShots,
            artDirection: freshDirs[0]
              ? {
                  stageMood: freshDirs[0].stageMood,
                  bgFamily: freshDirs[0].bgFamily,
                  bgPreset: freshDirs[0].bgPreset,
                  typeArchetype: freshDirs[0].typeArchetype,
                }
              : undefined,
          });
          const fullFallback = compileOpenUILangToDoc({
            rawModelOutput: fallbackCode,
            baseDoc,
            streaming: false,
          });

          if (!compiled.ok || !compiled.doc) {
            compiled = fullFallback;
          } else if (fullFallback.ok && fullFallback.doc) {
            const missingBeats = fullFallback.doc.beats.slice(compiled.doc.beats.length);
            const mergedDoc = ensureUniqueStageIds({
              ...compiled.doc,
              beats: [...compiled.doc.beats, ...missingBeats],
            });
            compiled = {
              ...compiled,
              doc: mergedDoc,
              qa: lintMotionDoc(mergedDoc),
            };
          }
        }
      }

      const rawBuiltDoc = compiled.doc ?? baseDoc;
      const patchSafety = opts.phase === 'patch' ? enforceNonDestructivePatch(rawBuiltDoc, baseDoc, opts.instruction) : { doc: rawBuiltDoc, rejected: false, reason: '' };
      const bgAdjustedDoc = ensureUniqueStageIds(
        enforceFreshBackgroundIfNeeded({
          compiledDoc: patchSafety.doc,
          baseDoc,
          userPrompt: `${opts.approvedTitle ?? ''} ${opts.instruction}`,
          turnSalt: String(currentProj.rail.length),
        })
      );
      const buildPrompt = `${opts.approvedTitle ?? ''} ${opts.instruction}`;
      const buildHasAudioIntent = /\b(audio|music|sound|sfx|voice|voiceover|narrat|mute|volume|track|beat sync|metronome)\b/i.test(buildPrompt);
      const { doc: finalDoc } = buildHasAudioIntent || opts.phase === 'build'
        ? await resolveAiAudioSearchAndAntiRepeat({ candidateDoc: bgAdjustedDoc, baseDoc, userPrompt: buildPrompt })
        : { doc: { ...bgAdjustedDoc, audio: baseDoc.audio } };
      const finalQa = lintMotionDoc(finalDoc);

      commitAgentStageStream(
        opts.phase === 'build' ? 'openui_build_stage' : 'openui_patch_stage',
        opts.phase === 'build'
          ? `Built ${finalDoc.beats.length}-beat film from approved StoryboardBlueprint`
          : patchSafety.rejected ? patchSafety.reason : `Patched stage via OpenUI mergeStatements`,
        finalDoc
      );

      appendRailCard({
        role: 'agent',
        text: patchSafety.rejected ? patchSafety.reason : `Stage compiled (${finalDoc.beats.length} beats · QA ${finalQa.score}/100):`,
        openUiCode: buildQAReportOpenUICode({
          qa: finalQa,
          validStatements: compiled.telemetry.validStatements,
          autoHealed: compiled.telemetry.autoHealed,
          rejectedOps: compiled.telemetry.rejectedOps,
        }),
        cardKind: 'qa_report',
        cardState: 'completed',
      });

      recordAIFlight({
        turnId: `turn_${Date.now().toString(36)}`,
        at: Date.now(),
        phase: opts.phase,
        provider: byok.providerId,
        model: byok.model,
        httpStatus: outcome.httpStatus,
        timing: {
          ttftMs: outcome.ttftMs,
          totalMs: outcome.totalMs,
          streamChunks: outcome.streamChunks,
          aborted: outcome.aborted,
        },
        usage: {
          promptTokens: outcome.promptTokens,
          completionTokens: outcome.completionTokens,
          reasoningCharsStripped:
            outcome.reasoningCharsStripped + compiled.telemetry.reasoningCharsStripped,
        },
        promptDigest: {
          systemPromptHash: hashPromptDigest(systemPrompt),
          aspectRatio: finalDoc.format.aspectRatio,
          renderMode: finalDoc.renderMode,
          beatCount: finalDoc.beats.length,
          lockedPaths: lockedSummary,
        },
        rawModelOutput: outcome.rawText || compiled.mergedSource,
        openUiParse: {
          validStatements: compiled.telemetry.validStatements,
          recoveredStatements: compiled.telemetry.recoveredStatements,
          syntaxWarnings: compiled.telemetry.syntaxWarnings,
          unknownComponents: compiled.telemetry.unknownComponents,
        },
        linterReactions: {
          autoHealed: compiled.telemetry.autoHealed,
          rejectedOps: compiled.telemetry.rejectedOps,
          autoRetryTriggered,
        },
        error: outcome.error,
      });

      setIsStreaming(false);
      setStatusLabel(null);
      return;
    }

    // Keyless OpenUI Lang Stage Compiler path
    const startMs = performance.now();
    const parsedBp = opts.approvedBlueprintCode
      ? extractShotsFromStoryboardOpenUI(opts.approvedBlueprintCode)
      : null;

    const syntheticStageOpenUI = parsedBp
      ? synthesizeOfflineStageFromStoryboard({
          title: opts.approvedTitle || parsedBp.title,
          aspectRatio: opts.approvedAspect || parsedBp.aspectRatio,
          renderMode: opts.approvedRenderMode || parsedBp.renderMode,
          shots:
            opts.approvedShots && opts.approvedShots.length > 0
              ? opts.approvedShots
              : parsedBp.shots,
        })
      : currentProgram;

    const compiled = compileOpenUILangToDoc({
      rawModelOutput: syntheticStageOpenUI,
      baseDoc,
      isPatch: opts.isPatch,
      streaming: false,
    });

    const finalDoc = compiled.doc ?? baseDoc;
    const finalQa = compiled.qa ?? lintMotionDoc(finalDoc);

    commitAgentStageStream(
      'openui_build_stage',
      `Built ${finalDoc.beats.length}-beat film via OpenUI Stage Compiler`,
      finalDoc
    );

    appendRailCard({
      role: 'agent',
      text: `Stage compiled (${finalDoc.beats.length} beats · QA ${finalQa.score}/100):`,
      openUiCode: buildQAReportOpenUICode({
        qa: finalQa,
        validStatements: compiled.telemetry.validStatements,
        autoHealed: compiled.telemetry.autoHealed,
        rejectedOps: compiled.telemetry.rejectedOps,
      }),
      cardKind: 'qa_report',
      cardState: 'completed',
    });

    const elapsed = Math.max(8, Math.round(performance.now() - startMs));
    recordAIFlight({
      turnId: `turn_${Date.now().toString(36)}`,
      at: Date.now(),
      phase: opts.phase,
      provider: 'keyless-openui-director',
      model: 'openui-stage-compiler-v1',
      httpStatus: 200,
      timing: { ttftMs: elapsed, totalMs: elapsed, streamChunks: 1, aborted: false },
      promptDigest: {
        systemPromptHash: hashPromptDigest(systemPrompt),
        aspectRatio: finalDoc.format.aspectRatio,
        renderMode: finalDoc.renderMode,
        beatCount: finalDoc.beats.length,
        lockedPaths: lockedSummary,
      },
      rawModelOutput: syntheticStageOpenUI,
      openUiParse: {
        validStatements: compiled.telemetry.validStatements,
        recoveredStatements: compiled.telemetry.recoveredStatements,
        syntaxWarnings: compiled.telemetry.syntaxWarnings,
        unknownComponents: compiled.telemetry.unknownComponents,
      },
      linterReactions: {
        autoHealed: compiled.telemetry.autoHealed,
        rejectedOps: compiled.telemetry.rejectedOps,
        autoRetryTriggered: false,
      },
    });

    setIsStreaming(false);
    setStatusLabel(null);
  };

  /**
   * Handles interactive OpenUI `<Renderer onAction={...}>` events from Chat Rail cards!
   */
  const handleRailCardAction = (
    entryId: string,
    entryOpenUI: string,
    event: { type: string; params: Record<string, unknown>; humanFriendlyMessage: string }
  ) => {
    const params = event.params;

    if (event.type === 'approve_storyboard') {
      const title = String(params.title || 'Approved Blueprint');
      const shots = Array.isArray(params.shots)
        ? (params.shots as Array<Record<string, unknown>>)
        : [];
      const shotsSummary = String(
        params.shotsSummary || `${title} (${shots.length || 5} approved shots)`
      );
      updateRailCard(entryId, { cardState: 'approved' });
      setProjectBlueprint({
        shotsSummary,
        approved: true,
      });
      void runStageGenerationOrPatch({
        phase: 'build',
        instruction: `Build approved storyboard: ${title}`,
        approvedBlueprintCode: entryOpenUI,
        approvedShots: shots,
        approvedTitle: title,
        approvedAspect: typeof params.aspectRatio === 'string' ? params.aspectRatio : undefined,
        approvedRenderMode:
          typeof params.renderMode === 'string' ? params.renderMode : undefined,
      });
      return;
    }

    if (event.type === 'revise_storyboard') {
      const note = String(params.note || 'Tighten pacing and sharpen hook.');
      const previousSummary =
        typeof params.previousSummary === 'string' ? params.previousSummary : undefined;
      updateRailCard(entryId, { cardState: 'notes_requested' });
      appendRailMessage('user', `Blueprint revision notes: ${note}`);
      void runStoryboardFlow(activeProject.doc.title, {
        revisionNotes: note,
        previousSummary,
        skipUserEcho: true,
      });
      return;
    }

    if (event.type === 'pick_direction') {
      const label = String(params.label || 'Midnight Pulse Cinema');
      const stageMood = (params.stageMood as StageMood) || 'midnightNavy';
      const renderMode = (params.renderMode as RenderMode) || 'hybridCinema';
      const typeArchetype =
        (params.typeArchetype as TypographyArchetype) || 'geometricModern';
      const presetByMood: Record<string, { family: 'grid' | 'shader' | 'materialStock'; preset: string }> = {
        midnightNavy: { family: 'grid', preset: 'gridPulseBeams' },
        espressoVelvet: { family: 'shader', preset: 'lineEngraving' },
        crimsonNoir: { family: 'shader', preset: 'waterCaustics' },
        studioCyclorama: { family: 'materialStock', preset: 'cottonRagWatercolor' },
        emeraldNocturne: { family: 'grid', preset: 'concentricArcs' },
        cyberViolet: { family: 'shader', preset: 'auroraCurtains' },
      };
      const pickedGround = presetByMood[stageMood] ?? {
        family: isDarkStageMood(stageMood) ? 'shader' : 'materialStock',
        preset: isDarkStageMood(stageMood) ? 'flutedGlassRefraction' : 'japaneseWashiBacklit',
      };
      updateRailCard(entryId, { cardState: 'completed' });
      mutateDoc(
        'agent_apply_direction',
        `Applied "${label}" direction (${renderMode} · ${stageMood})`,
        (d) => ({
          ...d,
          renderMode,
          background: {
            ...d.background,
            stageMood,
            family: pickedGround.family,
            preset: pickedGround.preset as typeof d.background.preset,
          },
          typography: {
            ...d.typography,
            archetype: typeArchetype,
          },
        }),
        'agent'
      );
      appendRailMessage('agent', `Locked aesthetic direction to "${label}".`);
      return;
    }

    if (event.type === 'clarify_answer') {
      const promptText = String(params.promptText || params.label || '');
      if (promptText) {
        updateRailCard(entryId, { cardState: 'completed' });
        void runDirectorTurn(promptText);
      }
      return;
    }

    if (event.type === 'auto_heal_qa') {
      autoFixReadTimeFloors();
      appendRailMessage(
        'agent',
        'Auto-healed read-time floors, spatial margins & camera readability clamps.'
      );
    }
  };

  /**
   * Reference `.mp4` Cinematography Cloner handler
   */
  const handleReferenceVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsStreaming(true);
    setStatusLabel(`Sampling 4×3 contact sheet & cut timings from "${file.name}"...`);
    appendRailMessage('user', `Clone pacing & camera arc from reference video: ${file.name}`);

    try {
      const analysis = await analyzeReferenceVideoFile(file);
      setProjectAspectRatio(analysis.inferredAspect, 'agent');

      if (canStreamLiveByok) {
        await runStoryboardFlow(
          `Clone the visual pacing, cut rhythm (${analysis.detectedShots
            .map((s) => `${s.durationSec}s`)
            .join(', ')}), and ${
            analysis.isDarkMood ? 'dark cinema' : 'bright editorial'
          } camera energy from this 4x3 reference contact sheet (${analysis.durationSec}s total).`,
          {
            imageDataUrl: analysis.contactSheetDataUrl,
            skipUserEcho: true,
            flightPhase: 'vision_ref',
          }
        );
      } else {
        const clonedOpenUI = buildStoryboardFromReferenceAnalysis(analysis);
        appendRailCard({
          role: 'agent',
          text: `Cloned ${analysis.detectedShots.length} shot cuts (${analysis.durationSec}s · ${analysis.inferredAspect}) from "${file.name}" — review & click Approve & Build Stage:`,
          openUiCode: clonedOpenUI,
          cardKind: 'storyboard',
          cardState: 'pending',
        });
        recordAIFlight({
          turnId: `turn_${Date.now().toString(36)}`,
          at: Date.now(),
          phase: 'vision_ref',
          provider: 'reference-video-cloner',
          model: 'client-luma-cut-detector-v1',
          httpStatus: 200,
          timing: { ttftMs: 42, totalMs: 120, streamChunks: 1, aborted: false },
          promptDigest: {
            aspectRatio: analysis.inferredAspect,
            renderMode: activeProject.doc.renderMode,
            beatCount: analysis.detectedShots.length,
            lockedPaths: Object.keys(activeProject.doc.locks),
          },
          rawModelOutput: clonedOpenUI,
          openUiParse: {
            validStatements: clonedOpenUI.split('\n').filter((l: string) => l.includes('=')).length,
            recoveredStatements: 0,
            syntaxWarnings: [],
            unknownComponents: [],
          },
          linterReactions: { autoHealed: [], rejectedOps: [], autoRetryTriggered: false },
        });
      }
    } catch (err) {
      appendRailMessage(
        'system',
        err instanceof Error ? err.message : 'Failed to analyze reference video.'
      );
    } finally {
      setIsStreaming(false);
      setStatusLabel(null);
    }
  };

  /**
   * BYOK AI Studio Background Plate Generator
   */
  const handleGenerateAIBackdrop = async () => {
    const currentDoc = useStudioStore.getState().activeProject?.doc ?? activeProject.doc;
    const bgPrompt =
      prompt.trim() || `${currentDoc.title} minimal architectural studio backdrop`;
    setPrompt('');
    setIsStreaming(true);
    setStatusLabel('Generating Studio Backdrop Plate + WCAG clear-mask scrim...');
    appendRailMessage('user', `Generate AI Studio Backdrop: "${bgPrompt}"`);

    const isDark = isDarkStageMood(currentDoc.background.stageMood);

    const res = await generateStudioBackgroundPlate({
      prompt: bgPrompt,
      byok,
      accentHex: currentDoc.brandKit.accent,
      secondaryHex: currentDoc.brandKit.secondary,
      isDarkStage: isDark,
    });

    mutateDoc(
      'agent_ai_backdrop',
      `Applied AI Studio Backdrop (${res.source}) with WCAG textZoneClearMask`,
      (d) => ({
        ...d,
        brandKit: {
          ...d.brandKit,
          customBgPhotoDataUrl: res.dataUrl,
        },
        background: {
          ...d.background,
          family: 'photo',
          preset: 'aiGeneratedPhoto',
          textZoneClearMask: true,
        },
      }),
      'agent'
    );

    recordAIFlight({
      turnId: `turn_${Date.now().toString(36)}`,
      at: Date.now(),
      phase: 'bg_gen',
      provider: res.source === 'byok-image-api' ? byok.providerId : 'procedural-studio-backdrop',
      model: res.source === 'byok-image-api' ? 'gpt-image-1' : 'studio-plate-synthesizer-v1',
      httpStatus: 200,
      timing: { ttftMs: res.ms, totalMs: res.ms, streamChunks: 1, aborted: false },
      promptDigest: {
        aspectRatio: currentDoc.format.aspectRatio,
        renderMode: currentDoc.renderMode,
        beatCount: currentDoc.beats.length,
        lockedPaths: Object.keys(currentDoc.locks),
      },
      rawModelOutput: `StageConfig("${currentDoc.format.aspectRatio}", "${currentDoc.renderMode}", "${currentDoc.background.stageMood}", "photo", "aiGeneratedPhoto", "${currentDoc.typography.archetype}")`,
      openUiParse: {
        validStatements: 1,
        recoveredStatements: 0,
        syntaxWarnings: [],
        unknownComponents: [],
      },
      linterReactions: {
        autoHealed: ['Enforced WCAG textZoneClearMask scrim over aiGeneratedPhoto plate.'],
        rejectedOps: [],
        autoRetryTriggered: false,
      },
    });

    appendRailMessage('agent', res.note);
    setIsStreaming(false);
    setStatusLabel(null);
  };

  /**
   * Smart Co-Director Command Dispatcher:
   *  - Aspect ratio & deterministic stage utilities execute immediately (never creating unwanted beats!)
   *  - Full film / storyboard briefs open the interactive `StoryboardBlueprint` approval gate!
   *  - Follow-up edits when BYOK is active stream incremental `mergeStatements` OpenUI stage patches!
   */
  const runDirectorTurn = async (userPrompt: string) => {
    const trimmed = userPrompt.trim();
    const lower = trimmed.toLowerCase();

    // Deterministic Logo DNA authority: the Co-Director invokes the same tracer as the human UI.
    if (/\b(trace|vectori[sz]e|convert)\b/i.test(trimmed) && /\b(logo|image|raster|png|jpe?g|webp)\b/i.test(trimmed)) {
      const selected = activeProject.doc.beats.flatMap((b) => b.layers).find((l) => l.id === selectedLayerId);
      if (selected?.kind === 'logo' && selected.logoDataUrl) {
        appendRailMessage('user', userPrompt);
        appendRailMessage('agent', 'Tracing the selected logo into editable Logo DNA vectors…');
        try {
          const result = await traceLogoDataUrl(selected.logoDataUrl, { mode: /monochrome|single.?colou?r/i.test(trimmed) ? 'monochrome' : 'color', colors: 6, fidelity: 0.82, backgroundIsolation: true });
          const traceGroupId = `logo-dna-${Date.now().toString(36)}`;
          const traceDims = resolvePixelDimensions(activeProject.doc.format.aspectRatio, '1080p');
          const traceWidthPct = Math.min(selected.widthPct, 14 * (Math.min(traceDims.width, traceDims.height) / traceDims.width) * (result.width / result.height) * (selected.heightScale ?? 1));
          mutateDoc('agent_trace_logo_dna', `Co-Director traced logo at ${result.similarity}% similarity`, (d) => ({ ...d, beats: d.beats.map((beat) => ({ ...beat, layers: [...beat.layers.map((layer) => layer.id === selected.id ? { ...layer, opacity: 0 } : layer), ...(beat.layers.some((l) => l.id === selected.id) ? result.paths.map((path, i) => ({ ...selected, id: `agent-logo-trace-${Date.now().toString(36)}-${i}`, kind: 'vector' as const, name: path.semanticName, groupId: traceGroupId, widthPct: traceWidthPct, logoDataUrl: '', vectorPrimitive: 'path' as const, vectorPathData: path.pathData, vectorViewBox: `0 0 ${result.width} ${result.height}`, vectorFill: { kind: 'solid' as const, color: path.color, secondaryColor: path.color, angleDeg: 0, opacity: 1 }, vectorStroke: { kind: 'none' as const, color: 'none', secondaryColor: 'none', angleDeg: 0, opacity: 1 }, vectorStrokeWidth: 0, vectorSemanticParts: [path.semanticName] })) : [])] })) }), 'agent');
          appendRailMessage('agent', `Logo DNA trace complete: ${result.paths.length} editable color layers, ${result.similarity}% measured similarity, ${result.complexity} path runs. I preserved the original raster for approval.`);
        } catch (error) { appendRailMessage('agent', `Logo tracing failed safely: ${error instanceof Error ? error.message : 'Image could not be decoded.'}`); }
      } else {
        appendRailMessage('user', userPrompt); appendRailMessage('agent', 'Select an uploaded Logo layer first, then ask me to trace or vectorize it.');
      }
      return;
    }

    // 1. Standalone N:M aspect ratio switch (fast deterministic reflow + natural reply)
    const ratioMatch = lower.match(/\b(\d+)\s*[:x/]\s*(\d+)\b/);
    if (ratioMatch && trimmed.split(/\s+/).length <= 8) {
      appendRailMessage('user', userPrompt);
      const n = parseInt(ratioMatch[1], 10);
      const m = parseInt(ratioMatch[2], 10);
      const rawRatio = `${n}:${m}`;
      let appliedNote = '';
      if (n > 0 && n === m) {
        setProjectAspectRatio('1:1', 'agent');
        appliedNote =
          rawRatio === '1:1'
            ? 'Switched your canvas to 1:1 Square (1080×1080).'
            : `Switched your canvas to 1:1 Square (1080×1080 — equivalent to ${rawRatio}).`;
      } else if ((aspectRatioSchema.options as readonly string[]).includes(rawRatio)) {
        setProjectAspectRatio(rawRatio as AspectRatio, 'agent');
        appliedNote = `Switched your canvas to ${rawRatio} and reflowed the layout.`;
      } else {
        appliedNote = `Orientation "${rawRatio}" isn't supported yet — available formats in the Top Toolbar are 9:16, 16:9, 1:1 (4:4), 4:5, 5:4, and 4:3. I left your current beats untouched.`;
      }
      appendRailMessage('agent', appliedNote);
      return;
    }

    if (
      lower === 'square' ||
      lower === 'to square' ||
      lower === 'widescreen' ||
      lower === 'landscape' ||
      (lower.includes('vertical') && lower.includes('reflow'))
    ) {
      appendRailMessage('user', userPrompt);
      if (lower.includes('square')) {
        setProjectAspectRatio('1:1', 'agent');
        appendRailMessage('agent', 'Switched your canvas to 1:1 Square (1080×1080).');
      } else if (lower.includes('widescreen') || lower.includes('landscape')) {
        setProjectAspectRatio('16:9', 'agent');
        appendRailMessage('agent', 'Switched your canvas to 16:9 Widescreen (1920×1080).');
      } else {
        setProjectAspectRatio('9:16', 'agent');
        appendRailMessage('agent', 'Switched your canvas to 9:16 Vertical (1080×1920).');
      }
      return;
    }

    if (
      lower === 'centralise' ||
      lower === 'centralize' ||
      lower === 'center all' ||
      lower === 'centre all'
    ) {
      appendRailMessage('user', userPrompt);
      selectAllSceneLayers();
      centralizeSelectedLayers();
      appendRailMessage(
        'agent',
        'Centralised all layers on this beat cleanly without overlapping.'
      );
      return;
    }

    if (isClearScreenCommand(trimmed)) {
      appendRailMessage('user', userPrompt);
      mutateDoc(
        'agent_clear_screen',
        'Cleared stage down to 1 empty beat',
        (d) => applyClearScreenReset(d),
        'agent'
      );
      appendRailMessage(
        'agent',
        'Cleared your stage down to 1 clean, empty beat — zero text or leftover elements on screen.'
      );
      return;
    }

    if (lower === 'choose aesthetic direction for this film') {
      appendRailMessage('user', userPrompt);
      appendRailCard({
        role: 'agent',
        text: 'Pick a visual direction below and I will apply its mood, lighting, and typography to your stage:',
        openUiCode: synthesizeOfflineDirectionPickerOpenUI(userPrompt),
        cardKind: 'direction',
        cardState: 'pending',
      });
      return;
    }

    // Capture history BEFORE appending the new turn so the transcript has no duplicate tail
    if (!userPromptRequestsAudioSilence(trimmed)) {
      const preProj = useStudioStore.getState().activeProject ?? activeProject;
      const preAudioDoc = ensureActiveDocAudio(preProj.doc, trimmed);
      if (preAudioDoc !== preProj.doc) {
        mutateDoc(
          'agent_activate_audio',
          'Activated studio sound & music as Co-Director started working',
          (d) => ensureActiveDocAudio(d, trimmed),
          'agent'
        );
      }
      getSharedAudioContext();
      if (preAudioDoc.audio.soundPack !== 'silent') {
        void loadActiveSndSpriteForPack(preAudioDoc.audio.soundPack);
      }
    }
    const currentProj = useStudioStore.getState().activeProject ?? activeProject;
    const baseDoc = currentProj.doc;
    const historyTranscript = formatRecentRailHistory(currentProj, 10);

    appendRailMessage('user', userPrompt);

    // 2. Live BYOK Conversational + OpenUI Co-Director Brain!
    if (canStreamLiveByok) {
      const replyEntryId = appendRailCard({
        role: 'agent',
        text: '',
      });

      const shouldAttachVision =
        isVisionCapableModel(byok.providerId, byok.model) &&
        baseDoc.beats.some((b) => b.layers.length > 0);
      const visionImageDataUrl = shouldAttachVision
        ? captureBeatStageVisionSnapshot(baseDoc, selectedBeatId)
        : null;

      const systemPrompt = buildCoDirectorSystemPrompt({
        project: currentProj,
        selectedBeatId,
        selectedLayerId,
        userPrompt: trimmed,
        hasVisionImageAttached: Boolean(visionImageDataUrl),
      });

      const contextualUserPrompt = [
        '## RECENT CONVERSATION HISTORY',
        historyTranscript,
        '',
        '## CURRENT USER MESSAGE',
        trimmed,
      ].join('\n');

      setIsStreaming(true);
      setStreamingCardId(replyEntryId);
      setStatusLabel(
        visionImageDataUrl
          ? `Inspecting live stage vision + thinking via ${activePreset.name} (${byok.model})...`
          : `Thinking via ${activePreset.name} (${byok.model})...`
      );

      const controller = new AbortController();
      abortRef.current = controller;
      let lastUiFlush = 0;
      let stageStreamStarted = false;
      let latestAcc = '';
      let receivedVisibleText = false;
      const streamStartedAt = Date.now();

      const flushParsedStream = (acc: string, force = false) => {
        latestAcc = acc;
        const now = performance.now();
        if (!force && now - lastUiFlush < 65) return;
        lastUiFlush = now;
        if (acc.trim().length > 0) {
          receivedVisibleText = true;
        }

        const parsed = parseCoDirectorStream(acc);
        if (parsed.actionKind === 'storyboard' || parsed.actionKind === 'directions') {
          setStatusLabel('Drafting interactive blueprint card...');
          updateRailCard(replyEntryId, {
            text:
              parsed.replyText ||
              'Here is a proposed blueprint — review below or click Approve & Build Stage:',
            openUiCode: parsed.openUiCode,
            cardKind: parsed.actionKind === 'storyboard' ? 'storyboard' : 'direction',
            cardState: 'pending',
          });
        } else if (parsed.actionKind === 'stage') {
          setStatusLabel('Applying surgical update to your stage...');
          if (!stageStreamStarted) {
            stageStreamStarted = true;
            beginAgentStageStream();
          }
          updateRailCard(replyEntryId, {
            text: parsed.replyText || 'Updating your stage...',
          });
          if (parsed.openUiCode) {
            const preview = compileOpenUILangToDoc({
              rawModelOutput: parsed.openUiCode,
              baseDoc,
              isPatch: true,
              streaming: true,
            });
            if (preview.ok && preview.doc) {
              const previewSafety = enforceNonDestructivePatch(preview.doc, baseDoc, trimmed);
              if (!previewSafety.rejected) updateAgentStageStreamLive(previewSafety.doc);
              else setStatusLabel('Validating patch — existing layers are protected…');
            }
          }
        } else {
          setStatusLabel('Replying...');
          updateRailCard(replyEntryId, {
            text: parsed.replyText,
          });
        }
      };

      const handleStreamText = (acc: string) => flushParsedStream(acc, false);

      // Tab-wake & silent-thinking resilience: immediately flush buffered SSE text when
      // returning to the browser tab, and tick elapsed seconds during deep reasoning turns!
      const onVisibilityWake = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible' && latestAcc) {
          flushParsedStream(latestAcc, true);
        }
      };
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', onVisibilityWake);
      }
      const heartbeatTimer = setInterval(() => {
        if (receivedVisibleText) return;
        const sec = Math.max(1, Math.round((Date.now() - streamStartedAt) / 1000));
        setStatusLabel(`Thinking (${sec}s) via ${activePreset.name} (${byok.model})...`);
      }, 1000);

      let outcome;
      let autoRetryTriggered = false;
      try {
        outcome = await streamByokOpenUI({
          byok,
          system: systemPrompt,
          userPrompt: contextualUserPrompt,
          imageDataUrl: visionImageDataUrl ?? undefined,
          temperature: 0.35,
          timeoutMs: 30_000,
          signal: controller.signal,
          onReasoning: (chars) => {
            if (chars > 120) {
              const sec = Math.max(1, Math.round((Date.now() - streamStartedAt) / 1000));
              setStatusLabel(
                `Reasoning (${chars.toLocaleString()} chars · ${sec}s) via ${activePreset.name}...`
              );
            }
          },
          onText: handleStreamText,
        });

        // Automatic Vision -> Text-Only fallback if a provider endpoint rejects multimodal image_url (400 / 415 / 422)
        if (
          !outcome.ok &&
          !outcome.aborted &&
          !controller.signal.aborted &&
          visionImageDataUrl &&
          (outcome.httpStatus === 400 || outcome.httpStatus === 415 || outcome.httpStatus === 422)
        ) {
          markEndpointTextOnly(byok.providerId, byok.model);
          setStatusLabel(`Switching ${byok.model} to 2D spatial radar mode...`);
          outcome = await streamByokOpenUI({
            byok,
            system: buildCoDirectorSystemPrompt({
              project: currentProj,
              selectedBeatId,
              selectedLayerId,
              userPrompt: trimmed,
              hasVisionImageAttached: false,
            }),
            userPrompt: contextualUserPrompt,
            temperature: 0.35,
            signal: controller.signal,
            onText: handleStreamText,
          });
        }

        // Automatic concise-delta recovery if a heavy reasoning model hit empty_stream or transient 502/503/504
        if (
          !outcome.ok &&
          !outcome.aborted &&
          !controller.signal.aborted &&
          (outcome.error?.code === 'empty_stream' ||
            outcome.error?.code === 'stream_timeout' ||
            outcome.httpStatus === 502 ||
            outcome.httpStatus === 503 ||
            outcome.httpStatus === 504)
        ) {
          autoRetryTriggered = true;
          setStatusLabel(`Provider stalled — retrying a concise agent patch via ${activePreset.name}...`);
          outcome = await streamByokOpenUI({
            byok,
            system: `detailed thinking off\n\n${systemPrompt}`,
            userPrompt: `${contextualUserPrompt}\n\nIMPORTANT: Skip long internal thinking and stream your concise reply immediately. If updating the stage, emit ONLY the modified OpenUI statements inside \`\`\`openui-stage (surgical delta — do NOT re-emit unchanged beats or cameras!).`,
            temperature: 0.25,
            timeoutMs: 15_000,
            signal: controller.signal,
            onText: handleStreamText,
          });
        }
      } finally {
        clearInterval(heartbeatTimer);
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', onVisibilityWake);
        }
      }

      const finalParsed = parseCoDirectorStream(outcome.rawText);
      const lockedSummary = Object.keys(baseDoc.locks).filter((k) => baseDoc.locks[k]);

      if (!outcome.ok && !finalParsed.replyText && !finalParsed.openUiCode) {
        updateRailCard(replyEntryId, {
          text: `Provider error (${outcome.error?.code ?? 'HTTP'}): ${
            outcome.error?.message ?? 'Could not reach model.'
          }`,
        });
      } else if (finalParsed.actionKind === 'storyboard') {
        const sbCode = finalParsed.openUiCode.includes('StoryboardBlueprint')
          ? finalParsed.openUiCode
          : synthesizeOfflineStoryboardOpenUI(trimmed, baseDoc);
        updateRailCard(replyEntryId, {
          text:
            finalParsed.replyText ||
            'Here is a shot-by-shot blueprint — review the scenes or click Approve & Build Stage:',
          openUiCode: sbCode,
          cardKind: 'storyboard',
          cardState: 'pending',
        });
      } else if (finalParsed.actionKind === 'directions') {
        const dirCode = finalParsed.openUiCode.includes('DirectionPicker')
          ? finalParsed.openUiCode
          : synthesizeOfflineDirectionPickerOpenUI(trimmed);
        updateRailCard(replyEntryId, {
          text: finalParsed.replyText || 'Pick a visual direction below:',
          openUiCode: dirCode,
          cardKind: 'direction',
          cardState: 'pending',
        });
      } else if (finalParsed.actionKind === 'stage' && finalParsed.openUiCode) {
        if (!stageStreamStarted) {
          beginAgentStageStream();
        }
        const compiled = compileOpenUILangToDoc({
          rawModelOutput: finalParsed.openUiCode,
          baseDoc,
          isPatch: true,
          streaming: false,
        });

        let finalDoc = compiled.doc ?? baseDoc;
        const patchSafety = enforceNonDestructivePatch(finalDoc, baseDoc, trimmed);
        finalDoc = patchSafety.doc;
        const fulfillment = patchSafety.rejected ? { doc: finalDoc, rejected: false, reason: '' } : verifyAgentGeometryFulfillment(finalDoc, baseDoc, trimmed);
        finalDoc = fulfillment.doc;

        // Non-Destructive Guardrail 1: Never explode a 1-beat canvas into multiple beats unless explicitly requested!
        const userAskedMultiBeat =
          Boolean(parseRequestedDurationSec(trimmed)) ||
          /\b(\d+\s*beats?|add .*beat|new beat|more beats|extra beat|scenes|storyboard|video|film|reel|explainer|launch|promo|trailer|expand)\b/i.test(
            trimmed
          );
        if (baseDoc.beats.length === 1 && !userAskedMultiBeat && finalDoc.beats.length > 1) {
          finalDoc = {
            ...finalDoc,
            beats: [finalDoc.beats[0]],
          };
        }

        // Non-Destructive Guardrail 2: If Beat 1 had NO text and user only asked to drop/place a 3D prop without asking for copy, strip unsolicited headlines!
        const hadNoTextOnBeat1 =
          baseDoc.beats.length === 1 && baseDoc.beats[0].layers.every((l) => l.kind !== 'text');
        const askedOnlyFor3DProp =
          /\b(drop|place|put|add|generate|spawn)\b/i.test(trimmed) &&
          /\b(3d|sdf|hardware|pod|piggy|wallet|coin|stack|vault|domino|gear|rocket|orb|dome)\b/i.test(
            trimmed
          ) &&
          !/\b(text|headline|title|copy|caption|words|quote)\b/i.test(trimmed);

        if (
          hadNoTextOnBeat1 &&
          askedOnlyFor3DProp &&
          finalDoc.beats[0]?.layers.some((l) => l.kind === 'model3d')
        ) {
          finalDoc = {
            ...finalDoc,
            beats: [
              {
                ...finalDoc.beats[0],
                layers: finalDoc.beats[0].layers
                  .filter((l) => l.kind !== 'text')
                  .map((l) => (l.kind === 'model3d' ? { ...l, x: 50, y: 52 } : l)),
              },
              ...finalDoc.beats.slice(1),
            ],
          };
        }

        // Requested-output postcondition: never report success for a three-beat vector sequence after compiling only one partial beat.
        finalDoc = enforceVectorSequencePostcondition(finalDoc, baseDoc, trimmed);

        // Variety Guardrail 3: Guarantee fresh non-repeating background when user asks for a different background or builds a new multi-beat film!
        finalDoc = ensureUniqueStageIds(
          enforceFreshBackgroundIfNeeded({
            compiledDoc: finalDoc,
            baseDoc,
            userPrompt: trimmed,
            turnSalt: String(currentProj.rail.length),
          })
        );

        // Live Audio Search & Anti-Repeat Guardrail 4: Execute CC0 audio search + never repeat disliked tracks!
        const hasAudioIntent = /\b(audio|music|sound|sfx|voice|voiceover|narrat|mute|volume|track|beat sync|metronome)\b/i.test(trimmed);
        const audioResolved = hasAudioIntent
          ? await resolveAiAudioSearchAndAntiRepeat({ candidateDoc: finalDoc, baseDoc, userPrompt: trimmed })
          : { doc: { ...finalDoc, audio: baseDoc.audio }, audioNote: '' };
        finalDoc = audioResolved.doc;

        const finalQa = lintMotionDoc(finalDoc);
        commitAgentStageStream(
          'openui_patch_stage',
          patchSafety.rejected ? patchSafety.reason : fulfillment.rejected ? fulfillment.reason : (finalParsed.replyText.slice(0, 96) || 'Updated stage via Co-Director'),
          finalDoc
        );

        const humanReply =
          patchSafety.rejected ? patchSafety.reason : fulfillment.rejected ? fulfillment.reason : finalParsed.replyText ||
          `Updated your stage (${finalDoc.beats.length} beat${
            finalDoc.beats.length > 1 ? 's' : ''
          }).`;
        const audioSuffix = audioResolved.audioNote ? `\n✓ ${audioResolved.audioNote}` : '';
        updateRailCard(replyEntryId, {
          text: `${humanReply}${audioSuffix}\n\n✓ Applied to stage · ${finalDoc.beats.length} beat${
            finalDoc.beats.length > 1 ? 's' : ''
          } · QA ${finalQa.score}/100`,
        });
      } else {
        // Pure conversational turn — keep canvas 100% untouched!
        updateRailCard(replyEntryId, {
          text:
            finalParsed.replyText ||
            "I'm right here looking at your stage — tell me what you'd like to inspect, tweak, or animate!",
        });
      }

      recordAIFlight({
        turnId: `turn_${Date.now().toString(36)}`,
        at: Date.now(),
        phase: finalParsed.actionKind === 'storyboard' ? 'storyboard' : 'patch',
        provider: byok.providerId,
        model: byok.model,
        httpStatus: outcome.httpStatus,
        timing: {
          ttftMs: outcome.ttftMs,
          totalMs: outcome.totalMs,
          streamChunks: outcome.streamChunks,
          aborted: outcome.aborted,
        },
        usage: {
          promptTokens: outcome.promptTokens,
          completionTokens: outcome.completionTokens,
          reasoningCharsStripped:
            outcome.reasoningCharsStripped + finalParsed.reasoningCharsStripped,
        },
        promptDigest: {
          systemPromptHash: hashPromptDigest(systemPrompt),
          aspectRatio: baseDoc.format.aspectRatio,
          renderMode: baseDoc.renderMode,
          beatCount: baseDoc.beats.length,
          lockedPaths: lockedSummary,
        },
        rawModelOutput: outcome.rawText,
        openUiParse: {
          validStatements: finalParsed.openUiCode
            ? finalParsed.openUiCode.split('\n').filter((l) => l.includes('=')).length
            : 0,
          recoveredStatements: 0,
          syntaxWarnings: outcome.error ? [outcome.error.message] : [],
          unknownComponents: [],
        },
        linterReactions: {
          autoHealed: [],
          rejectedOps: [],
          autoRetryTriggered,
        },
        error: outcome.error,
      });

      setIsStreaming(false);
      setStreamingCardId(null);
      setStatusLabel(null);
      return;
    }

    // 3. Keyless / Offline Intelligent Co-Director Brain Fallback (still talks naturally & edits surgically!)
    const startMs = performance.now();
    const offline = runKeylessCoDirectorTurn({
      userPrompt: trimmed,
      doc: baseDoc,
      selectedBeatId,
      hasKey,
    });

    if (offline.actionKind === 'storyboard' && offline.openUiCardCode) {
      appendRailCard({
        role: 'agent',
        text: offline.replyText,
        openUiCode: offline.openUiCardCode,
        cardKind: 'storyboard',
        cardState: 'pending',
      });
    } else if (offline.actionKind === 'directions' && offline.openUiCardCode) {
      appendRailCard({
        role: 'agent',
        text: offline.replyText,
        openUiCode: offline.openUiCardCode,
        cardKind: 'direction',
        cardState: 'pending',
      });
    } else if (offline.actionKind === 'stage' && offline.mutatedDoc) {
      beginAgentStageStream();
      const nextQa = lintMotionDoc(offline.mutatedDoc);
      commitAgentStageStream(
        'agent_surgical_edit',
        offline.replyText.slice(0, 90),
        offline.mutatedDoc
      );
      appendRailMessage(
        'agent',
        `${offline.replyText}\n\n✓ Applied to stage · ${offline.mutatedDoc.beats.length} beat${
          offline.mutatedDoc.beats.length > 1 ? 's' : ''
        } · QA ${nextQa.score}/100`
      );

      // Background Studio Neural synthesis when keyless Co-Director turns ON or changes voiceover!
      const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
      const offlineVoActivatedOrChanged =
        offline.mutatedDoc.audio.voiceoverEnabled &&
        (!baseDoc.audio.voiceoverEnabled ||
          offline.mutatedDoc.audio.ttsVoice !== baseDoc.audio.ttsVoice ||
          offline.mutatedDoc.audio.voiceRate !== baseDoc.audio.voiceRate ||
          offline.mutatedDoc.audio.voicePitch !== baseDoc.audio.voicePitch);
      if (!isJsdom && offlineVoActivatedOrChanged) {
        const targetSnapshot = offline.mutatedDoc;
        void requestAllBeatsTtsVoiceover({
          doc: targetSnapshot,
          byok,
          autoSyncTiming: true,
        }).then((batch) => {
          if (batch.synthesizedCount > 0) {
            mutateDoc(
              'agent_synthesize_vo',
              `Synthesized ${batch.synthesizedCount} studio voiceover clip(s) & locked timing`,
              () => batch.doc,
              'agent'
            );
          }
        });
      }
    } else {
      appendRailMessage('agent', offline.replyText);
    }

    const elapsed = Math.max(4, Math.round(performance.now() - startMs));
    recordAIFlight({
      turnId: `turn_${Date.now().toString(36)}`,
      at: Date.now(),
      phase: offline.actionKind === 'storyboard' ? 'storyboard' : 'patch',
      provider: 'keyless-openui-director',
      model: 'co-director-conversational-v2',
      httpStatus: 200,
      timing: { ttftMs: elapsed, totalMs: elapsed, streamChunks: 1, aborted: false },
      promptDigest: {
        aspectRatio: baseDoc.format.aspectRatio,
        renderMode: baseDoc.renderMode,
        beatCount: baseDoc.beats.length,
        lockedPaths: Object.keys(baseDoc.locks),
      },
      rawModelOutput: offline.replyText,
      openUiParse: {
        validStatements: offline.openUiCardCode
          ? offline.openUiCardCode.split('\n').filter((l) => l.includes('=')).length
          : 0,
        recoveredStatements: 0,
        syntaxWarnings: [],
        unknownComponents: [],
      },
      linterReactions: {
        autoHealed: [],
        rejectedOps: [],
        autoRetryTriggered: false,
      },
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || isStreaming) return;
    setPrompt('');
    void runDirectorTurn(trimmed);
  };

  return (
    <div
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--m2m-bg-surface)',
      }}
    >
      {/* Hidden Reference Video Input */}
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        style={{ display: 'none' }}
        onChange={handleReferenceVideoUpload}
      />

      {/* Co-Director Header + Live BYOK Vault Status */}
      <div
        style={{
          padding: '10px 14px',
          borderBottom: '1px solid var(--m2m-border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
          <Bot size={15} style={{ color: 'var(--m2m-text-brand)' }} />
          <span style={{ fontSize: '13px', fontWeight: 700 }}>AI Co-Director</span>
          <span
            style={{
              fontSize: '9.5px',
              padding: '1px 6px',
              borderRadius: 'var(--m2m-radius-pill)',
              background: 'var(--m2m-accent-soft)',
              color: 'var(--m2m-text-brand)',
              fontFamily: 'var(--m2m-font-mono)',
            }}
          >
            OpenUI
          </span>
        </div>

        <button
          type="button"
          className="m2m-btn m2m-btn-ghost"
          style={{ height: '26px', padding: '0 8px', fontSize: '11px' }}
          onClick={() => setProviderModalOpen(true)}
          title="Configure BYOK Provider & Live Model"
        >
          <KeyRound
            size={12}
            style={{
              color: canStreamLiveByok
                ? 'var(--m2m-ok)'
                : hasKey
                ? 'var(--m2m-warn)'
                : 'var(--m2m-text-muted)',
            }}
          />
          <span>
            {canStreamLiveByok
              ? `${activePreset.id} · ${byok.model.split('/').pop()?.slice(0, 16)}`
              : hasKey
              ? `${activePreset.id} · Pick Model`
              : 'BYOK Vault'}
          </span>
        </button>
      </div>

      {/* Co-Director Studio Action Bar: Storyboard Gate, Reference .mp4 Cloner, AI Backdrop & Quick Actions */}
      <div
        style={{
          padding: '8px 12px',
          borderBottom: '1px solid var(--m2m-border-subtle)',
          display: 'flex',
          gap: '6px',
          flexWrap: 'wrap',
        }}
      >
        <button
          type="button"
          className="m2m-btn"
          disabled={isStreaming}
          style={{
            height: '26px',
            padding: '0 9px',
            fontSize: '11px',
            borderRadius: 'var(--m2m-radius-pill)',
            borderColor: 'var(--m2m-border-accent)',
          }}
          onClick={() =>
            void runStoryboardFlow(
              prompt.trim() || `${activeProject.doc.title} — high-retention 5-beat studio film`
            )
          }
        >
          <Clapperboard size={11} /> Storyboard Film
        </button>

        <button
          type="button"
          className="m2m-btn"
          disabled={isStreaming}
          style={{
            height: '26px',
            padding: '0 9px',
            fontSize: '11px',
            borderRadius: 'var(--m2m-radius-pill)',
          }}
          onClick={() => videoInputRef.current?.click()}
          title="Upload a 5–30s reference .mp4/.webm to clone its shot pacing & camera energy"
        >
          <Film size={11} /> Clone .mp4
        </button>

        <button
          type="button"
          className="m2m-btn"
          disabled={isStreaming}
          style={{
            height: '26px',
            padding: '0 9px',
            fontSize: '11px',
            borderRadius: 'var(--m2m-radius-pill)',
          }}
          onClick={() => void handleGenerateAIBackdrop()}
          title="Generate an AI studio background plate with automatic WCAG clear-mask scrim"
        >
          <ImagePlus size={11} /> AI Backdrop
        </button>

        <button
          type="button"
          className="m2m-btn"
          disabled={isStreaming}
          style={{
            height: '26px',
            padding: '0 9px',
            fontSize: '11px',
            borderRadius: 'var(--m2m-radius-pill)',
          }}
          onClick={() => void runDirectorTurn('Choose aesthetic direction for this film')}
        >
          <Wand2 size={11} /> Directions
        </button>

        <button
          type="button"
          className="m2m-btn"
          disabled={isStreaming}
          style={{
            height: '26px',
            padding: '0 9px',
            fontSize: '11px',
            borderRadius: 'var(--m2m-radius-pill)',
          }}
          onClick={() => void runDirectorTurn('Drop 3D SDF Hardware Pod on stage')}
        >
          <Wand2 size={11} /> + 3D SDF Pod
        </button>
      </div>

      {/* Live Streaming Banner + Stop Generating Control */}
      {(isStreaming || statusLabel) && (
        <div
          style={{
            padding: '7px 12px',
            borderBottom: '1px solid var(--m2m-border-accent)',
            background: 'var(--m2m-accent-soft)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            fontSize: '11px',
            color: 'var(--m2m-text-primary)',
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {isStreaming && (
              <span className="m2m-director-dots" aria-hidden="true">
                <span className="m2m-director-dot" />
                <span className="m2m-director-dot" />
                <span className="m2m-director-dot" />
                <span className="m2m-director-dot" />
              </span>
            )}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {statusLabel || 'Streaming OpenUI Lang...'}
            </span>
          </span>
          {isStreaming && (
            <button
              type="button"
              className="m2m-btn"
              onClick={handleStopGenerating}
              style={{
                height: '24px',
                padding: '0 8px',
                fontSize: '10.5px',
                background: 'var(--m2m-danger-soft)',
                color: 'var(--m2m-danger)',
                borderColor: 'var(--m2m-danger)',
                flexShrink: 0,
              }}
            >
              <Square size={10} /> Stop
            </button>
          )}
        </div>
      )}

      {/* Conversation + Interactive OpenUI `<Renderer>` Cards */}
      <div
        ref={chatFeedRef}
        className="m2m-scroll"
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '12px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        {activeProject.rail.map((entry) => {
          const isUser = entry.role === 'user';
          const hasOpenUICard = Boolean(entry.openUiCode && entry.openUiCode.trim().length > 0);
          const isThisCardWaitingFirstToken =
            isStreaming && streamingCardId === entry.id && !entry.text && !hasOpenUICard;
          return (
            <div
              key={entry.id}
              style={{
                alignSelf: isUser ? 'flex-end' : 'stretch',
                maxWidth: isUser ? '86%' : '100%',
                padding: '10px 12px',
                borderRadius: 'var(--m2m-radius-md)',
                background: isUser ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-inset)',
                border: `1px solid ${
                  isUser ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)'
                }`,
                fontSize: '12.5px',
                lineHeight: 1.45,
                color: 'var(--m2m-text-primary)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              {!isUser && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '5px',
                    fontSize: '10.5px',
                    fontFamily: 'var(--m2m-font-mono)',
                    color: 'var(--m2m-text-muted)',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <Sparkles size={11} style={{ color: 'var(--m2m-accent-2)' }} />
                    <span>{entry.role === 'agent' ? 'CO-DIRECTOR' : entry.role.toUpperCase()}</span>
                  </span>
                  {entry.cardKind && (
                    <span style={{ color: 'var(--m2m-text-brand)' }}>
                      {entry.cardKind.toUpperCase()}
                    </span>
                  )}
                </div>
              )}

              {entry.text && <ChatMarkdown text={entry.text} isUser={isUser} />}

              {isThisCardWaitingFirstToken && (
                <div
                  role="status"
                  aria-live="polite"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '9px',
                    padding: '8px 10px',
                    borderRadius: 'var(--m2m-radius-sm)',
                    background: 'var(--m2m-bg-elevated)',
                    border: '1px solid var(--m2m-border-accent)',
                    fontSize: '11.5px',
                    color: 'var(--m2m-text-secondary)',
                  }}
                >
                  <span className="m2m-director-dots" aria-label="AI Director is thinking">
                    <span className="m2m-director-dot" />
                    <span className="m2m-director-dot" />
                    <span className="m2m-director-dot" />
                    <span className="m2m-director-dot" />
                  </span>
                  <span>{statusLabel || 'Thinking...'}</span>
                </div>
              )}

              {hasOpenUICard && entry.openUiCode && (
                <OpenUIRailCardRenderer
                  openUiCode={entry.openUiCode}
                  isStreaming={isStreaming && streamingCardId === entry.id}
                  cardState={entry.cardState}
                  onAction={(ev) => handleRailCardAction(entry.id, entry.openUiCode!, ev)}
                />
              )}
            </div>
          );
        })}

        {/* Dedicated Live Director Working Bubble (Stage Build, Vision Analysis, Backdrop, Direct Edits) */}
        {isStreaming && !streamingCardId && (
          <div
            role="status"
            aria-live="polite"
            data-testid="director-thinking-bubble"
            style={{
              alignSelf: 'stretch',
              padding: '10px 12px',
              borderRadius: 'var(--m2m-radius-md)',
              background: 'var(--m2m-bg-inset)',
              border: '1px solid var(--m2m-border-accent)',
              display: 'flex',
              flexDirection: 'column',
              gap: '7px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '10.5px',
                fontFamily: 'var(--m2m-font-mono)',
                color: 'var(--m2m-text-brand)',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Sparkles size={11} style={{ color: 'var(--m2m-accent-2)' }} />
                <span>DIRECTOR WORKING</span>
              </span>
              <span className="m2m-director-dots" aria-label="AI Director is working">
                <span className="m2m-director-dot" />
                <span className="m2m-director-dot" />
                <span className="m2m-director-dot" />
                <span className="m2m-director-dot" />
              </span>
            </div>
            <div style={{ fontSize: '12px', color: 'var(--m2m-text-secondary)' }}>
              {statusLabel || 'Choreographing stage layers, camera & transitions...'}
            </div>
          </div>
        )}
      </div>

      {/* Prompt Input */}
      <form
        onSubmit={handleSubmit}
        style={{
          padding: '10px 12px',
          borderTop: '1px solid var(--m2m-border-subtle)',
          display: 'flex',
          gap: '8px',
        }}
      >
        <input
          className="m2m-input"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={
            canStreamLiveByok
              ? 'Chat with Co-Director, ask about your screen, or describe an edit...'
              : 'Chat with Co-Director, tweak your stage, or storyboard a film...'
          }
        />
        <button
          type="submit"
          className="m2m-btn m2m-btn-primary"
          disabled={isStreaming}
          aria-label="Send direction"
        >
          <Send size={14} />
        </button>
      </form>
    </div>
  );
};
