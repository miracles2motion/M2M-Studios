import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  FileText,
  Globe,
  Mic,
  MicOff,
  Music,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import {
  computeVoiceoverAutoSyncDoc,
  estimateVoiceoverDurationSec,
  restoreVisualTimingOnVoiceOff,
} from '../audio/eventsBus';
import {
  auditionLayerSoundCue,
  auditionSoundPack,
  auditionStudioVoice,
  decodeAudioDataUrlToPcm,
  getSharedAudioContext,
  loadActiveSndSpriteForPack,
  playDataUrlPreview,
  requestAllBeatsTtsVoiceover,
  requestBeatTtsVoiceover,
  stopPreviewAudioUrl,
  togglePreviewAudioUrl,
} from '../audio/liveStudioAudioPlayer';
import {
  computeWaveformPeaks,
  generateBpmMusicPrompts,
  verifyAudioSyncAudit,
} from '../audio/musicAndMixEngine';
import {
  loadAndDecodeRealAudioClip,
  resolveCuratedCc0MusicLoop,
  searchOpenverseCc0Audio,
  type OpenverseAudioHit,
  type OpenverseSearchCategory,
} from '../audio/openverseAudioClient';
import {
  STUDIO_VOICE_CATALOG,
  STUDIO_VOICE_GROUPS,
  recommendStudioVoiceForDoc,
  resolveStudioVoiceProfile,
} from '../audio/voiceCatalog';
import { countCleanWords } from '../ops/lintMotionDoc';
import { sanitizeNarrationLine } from '../ops/narrationIntegrity';
import { mergeAutoVoiceoverClips, remainingVoiceoverBeatIds } from '../audio/voiceoverState';
import { useStudioStore } from '../store/studioStore';
import {
  type LayerSoundCue,
  type SoundPack,
  type TtsEngineMode,
  type TtsVoiceId,
  type VoiceStyle,
} from '../types/motionDoc';
import { ScriptTranscriptEditor } from './ScriptTranscriptEditor';

const LAYER_SOUND_CUE_LABELS: Record<LayerSoundCue, string> = {
  auto: 'Auto (By Layer Type)',
  none: 'None (Muted)',
  tactileTap: 'Tactile Tap',
  glassSelect: 'Glass Select',
  mechanicalClick: 'Mechanical Click',
  softWhoosh: 'Soft Whoosh',
  counterTicks: 'Counter Ticks (×4)',
  successChime: 'Success Chime',
  warningPulse: 'Warning Pulse',
  notifyBell: 'Notify Bell',
  riserUp: 'Riser Up',
  dropDown: 'Drop Down',
};

const SOUND_PACK_LABELS: Record<SoundPack, string> = {
  silent: 'Silent (0 KB — Off)',
  warmTactile: 'SND01 · Modern Tactile (99 KB)',
  cleanGlass: 'SND02 · Acoustic Piano (230 KB)',
  editorialAnalog: 'SND03 · Industrial Analog (150 KB)',
};

export const AudioStudioSection: React.FC = () => {
  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const byok = useStudioStore((s) => s.byok);
  const mutateDoc = useStudioStore((s) => s.mutateDoc);
  const recordRenderDiagnostic = useStudioStore((s) => s.recordRenderDiagnostic);

  const musicInputRef = useRef<HTMLInputElement | null>(null);
  const voInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  const [isRecordingMic, setIsRecordingMic] = useState(false);
  const [isGeneratingTts, setIsGeneratingTts] = useState(false);
  const [isGeneratingAllTts, setIsGeneratingAllTts] = useState(false);
  const [isAuditioningVoice, setIsAuditioningVoice] = useState(false);
  const [playingClipKey, setPlayingClipKey] = useState<string | null>(null);
  const [showElementCuesList, setShowElementCuesList] = useState(false);
  const [ttsBatchProgress, setTtsBatchProgress] = useState<string | null>(null);
  const [showSunoPrompts, setShowSunoPrompts] = useState(false);
  const [showFreeSoundBrowser, setShowFreeSoundBrowser] = useState(false);
  const [ovCategory, setOvCategory] = useState<OpenverseSearchCategory>('loops');
  const [ovQuery, setOvQuery] = useState('');
  const [ovResults, setOvResults] = useState<OpenverseAudioHit[]>([]);
  const [ovLoading, setOvLoading] = useState(false);
  const [ovPreviewingUrl, setOvPreviewingUrl] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [showScriptEditor, setShowScriptEditor] = useState(false);

  const doc = activeProject?.doc;
  const activeBeatIdx = useMemo(() => {
    if (!doc) return 0;
    const idx = doc.beats.findIndex((b) => b.id === selectedBeatId);
    return idx >= 0 ? idx : 0;
  }, [doc, selectedBeatId]);

  const sunoPrompts = useMemo(() => (doc ? generateBpmMusicPrompts(doc) : []), [doc]);

  if (!doc) return null;
  const activeBeat = doc.beats[activeBeatIdx] ?? doc.beats[0];
  const isFinalBeat = activeBeatIdx === doc.beats.length - 1;
  const isFinalCta = isFinalBeat && activeBeat?.role === 'cta';
  const voWords = countCleanWords(activeBeat?.voiceoverLine ?? '');
  const voTargetSec = activeBeat
    ? estimateVoiceoverDurationSec(activeBeat, {
        isFinalBeat,
        isFinalCta,
        voiceRate: doc.audio.voiceRate ?? 1.0,
        beatIndex: activeBeatIdx,
        totalBeats: doc.beats.length,
        breathPause: doc.audio.voiceBreathPause ?? 0.45,
      })
    : 3.0;
  const activeVoiceProfile = resolveStudioVoiceProfile(
    activeBeat?.beatVoice || doc.audio.ttsVoice || 'onyx'
  );
  const scriptedBeatCount = doc.beats.filter((b) => Boolean(sanitizeNarrationLine(b.voiceoverLine))).length;
  const synthesizedClipCount = doc.beats.filter((b) => Boolean(b.voiceoverAudioDataUrl)).length;

  // Collect every layer across the film that has an explicit `soundCue` (e.g. baked onto starter templates!)
  const explicitElementCues = doc.beats.flatMap((b, bIdx) =>
    b.layers
      .filter((l) => l.soundCue && l.soundCue !== 'auto' && l.soundCue !== 'none')
      .map((l) => ({
        beatId: b.id,
        beatNumber: bIdx + 1,
        layerId: l.id,
        layerLabel:
          (l.text || l.metricValue || l.widgetKind || l.assembly3d || l.kind)
            .toString()
            .trim()
            .slice(0, 24) || l.kind,
        layerKind: l.kind,
        soundCue: l.soundCue as LayerSoundCue,
        soundVolume: l.soundVolume ?? 1,
        soundPitch: l.soundPitch ?? 1,
      }))
  );
  const totalFilmSec = doc.beats.reduce((s, b) => s + b.durationSec, 0);
  const visualBaselineSec = doc.beats.reduce(
    (s, b) => s + (typeof b.visualDurationSec === 'number' ? b.visualDurationSec : b.durationSec),
    0
  );

  const handleRunSyncAudit = async () => {
    const spriteClip =
      doc.audio.soundPack !== 'silent'
        ? await loadActiveSndSpriteForPack(doc.audio.soundPack)
        : null;
    const audit = verifyAudioSyncAudit(doc, 48000, spriteClip);
    recordRenderDiagnostic(audit.diagnosticEntry);
    setStatusMessage(
      audit.passed
        ? `Sync Audit PASS: ${audit.eventCount} real cues · worst offset ${audit.worstOffsetMs.toFixed(
            2
          )}ms (< ${audit.frameBudgetMs}ms frame) · peak ${audit.peakDbfs} dBFS`
        : `Sync Audit Note: ${audit.diagnosticEntry.warnings.join(' ')}`
    );
  };

  const runOpenverseSearch = async (cat: OpenverseSearchCategory, customQ?: string) => {
    setOvLoading(true);
    setStatusMessage(null);
    try {
      const hits = await searchOpenverseCc0Audio({
        category: cat,
        query: customQ ?? ovQuery,
        pageSize: 12,
      });
      setOvResults(hits);
      if (hits.length === 0) {
        setStatusMessage('No CC0 clips matched that query — try a broader keyword.');
      }
    } catch {
      setStatusMessage('Could not reach Openverse CC0 catalog — check connection and retry.');
    } finally {
      setOvLoading(false);
    }
  };

  const handleApplyOpenverseMusic = async (hit: OpenverseAudioHit) => {
    stopPreviewAudioUrl();
    setOvPreviewingUrl(null);
    const ctx = getSharedAudioContext();
    let peaks: number[] = [];
    if (ctx) {
      const clip = await loadAndDecodeRealAudioClip(ctx, hit.audioUrl);
      if (clip) {
        peaks = computeWaveformPeaks(clip.left, clip.right, 64);
      }
    }
    const label = `${hit.title} · ${hit.creator} (${hit.sizeLabel})`;
    mutateDoc('set_openverse_music', `Selected CC0 music "${hit.title}"`, (d) => ({
      ...d,
      audio: {
        ...d.audio,
        openverseMusicUrl: hit.audioUrl,
        openverseMusicTitle: label,
        customMusicName: '',
        customMusicDataUrl: '',
        customMusicPeaks: peaks,
      },
    }));
    setStatusMessage(`Applied CC0 Music Loop: "${hit.title}" (${hit.sizeLabel}, cached locally).`);
  };

  const handleApplyOpenverseWhoosh = async (hit: OpenverseAudioHit) => {
    stopPreviewAudioUrl();
    setOvPreviewingUrl(null);
    const ctx = getSharedAudioContext();
    if (ctx) {
      await loadAndDecodeRealAudioClip(ctx, hit.audioUrl);
    }
    const label = `${hit.title} (${hit.sizeLabel})`;
    mutateDoc('set_openverse_whoosh', `Selected CC0 transition SFX "${hit.title}"`, (d) => ({
      ...d,
      audio: {
        ...d.audio,
        soundPack: d.audio.soundPack === 'silent' ? 'warmTactile' : d.audio.soundPack,
        customTransitionSfxUrl: hit.audioUrl,
        customTransitionSfxTitle: label,
      },
    }));
    setStatusMessage(`Applied CC0 Transition SFX: "${hit.title}" (${hit.sizeLabel}, cached locally).`);
  };

  const handleCustomMusicUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read audio file'));
      reader.readAsDataURL(file);
    });

    const decoded = await decodeAudioDataUrlToPcm(dataUrl);
    mutateDoc(
      'upload_custom_music',
      `Uploaded custom soundtrack "${file.name}"`,
      (d) => ({
        ...d,
        audio: {
          ...d.audio,
          customMusicName: file.name,
          customMusicDataUrl: dataUrl,
          customMusicPeaks: decoded?.peaks ?? [],
        },
      })
    );
    setStatusMessage(
      `Loaded "${file.name}" (${decoded ? `${decoded.durationSec}s` : 'ready'}) with -8 dB VO auto-ducking & CTA S-curve fade.`
    );
  };

  const handleVoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeBeat) return;

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read voice file'));
      reader.readAsDataURL(file);
    });

    const decoded = await decodeAudioDataUrlToPcm(dataUrl);
    mutateDoc(
      'upload_beat_vo',
      `Imported voiceover clip for Beat ${activeBeatIdx + 1}`,
      (d) => ({
        ...d,
        audio: { ...d.audio, voiceoverEnabled: true },
        beats: d.beats.map((b, idx) =>
          idx === activeBeatIdx
            ? {
                ...b,
                voiceoverAudioDataUrl: dataUrl,
                voiceoverDurationSec: decoded?.durationSec,
              }
            : b
        ),
      })
    );
    setStatusMessage(
      `Attached voice clip to Beat ${activeBeatIdx + 1}${
        decoded ? ` (${decoded.durationSec}s)` : ''
      }.`
    );
  };

  const handleToggleMicRecord = async () => {
    if (!activeBeat) return;
    if (isRecordingMic) {
      mediaRecorderRef.current?.stop();
      setIsRecordingMic(false);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setStatusMessage('Microphone recording is not available in this browser context.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordedChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const dataUrl = await new Promise<string>((resolve) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result || ''));
          r.readAsDataURL(blob);
        });
        const decoded = await decodeAudioDataUrlToPcm(dataUrl);
        mutateDoc(
          'record_beat_vo',
          `Recorded studio voiceover for Beat ${activeBeatIdx + 1}`,
          (d) => ({
            ...d,
            audio: { ...d.audio, voiceoverEnabled: true },
            beats: d.beats.map((b, idx) =>
              idx === activeBeatIdx
                ? {
                    ...b,
                    voiceoverAudioDataUrl: dataUrl,
                    voiceoverDurationSec: decoded?.durationSec,
                  }
                : b
            ),
          })
        );
        setStatusMessage(
          `Saved mic recording on Beat ${activeBeatIdx + 1}${
            decoded ? ` (${decoded.durationSec}s)` : ''
          }.`
        );
      };

      recorder.start();
      setIsRecordingMic(true);
      setStatusMessage(`Recording Beat ${activeBeatIdx + 1} voiceover... Click Stop when done.`);
    } catch {
      setStatusMessage('Microphone permission denied or unavailable.');
    }
  };

  const stopAnyAudioPreview = () => {
    stopPreviewAudioUrl();
    setPlayingClipKey(null);
    setOvPreviewingUrl(null);
    setIsAuditioningVoice(false);
  };

  const syncMissingOrStaleNeuralVoicesInBackground = async () => {
    const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
    const projectId = useStudioStore.getState().activeProject?.id;
    const latestDoc = useStudioStore.getState().activeProject?.doc ?? doc;
    if (
      isJsdom ||
      isGeneratingAllTts ||
      !latestDoc.audio.voiceoverEnabled ||
      (latestDoc.audio.ttsEngine ?? 'auto') === 'browserSystem'
    ) {
      return;
    }

    if (!remainingVoiceoverBeatIds(latestDoc).length) return;

    setIsGeneratingAllTts(true);
    const batch = await requestAllBeatsTtsVoiceover({
      doc: latestDoc,
      byok,
      autoSyncTiming: latestDoc.audio.voiceAutoSyncEnabled !== false && !latestDoc.constraints,
      allowBrowserFallback: false,
      onProgress: (done, total) => setTtsBatchProgress(`${done}/${total}`),
    });
    setIsGeneratingAllTts(false);
    setTtsBatchProgress(null);

    const currentProject = useStudioStore.getState().activeProject;
    const current = currentProject?.doc;
    if (currentProject?.id === projectId && current?.audio.voiceoverEnabled && batch.synthesizedCount > 0) {
      const merged = mergeAutoVoiceoverClips(current, batch.doc);
      if (merged.appliedCount) mutateDoc('auto_prepare_neural_vo', `Synthesized ${merged.appliedCount} Studio Neural voice clip(s) & synced beat breathing`, (d) => mergeAutoVoiceoverClips(d, batch.doc).doc, 'system');
      setStatusMessage(merged.overflowedIndices.length ? `Voiceover exceeded fixed timing on Beat(s) ${merged.overflowedIndices.join(', ')}; those clips were not applied.` : merged.appliedCount ? `Voiceover ready · ${merged.appliedCount} Studio Neural clip(s) synced with natural breathing pauses & export-ready 48kHz audio.` : 'Voiceover clips were not applied; the script or owner timing changed.');
    }
  };

  const handleToggleVoiceoverEnabled = (nextEnabled?: boolean) => {
    const target = typeof nextEnabled === 'boolean' ? nextEnabled : !doc.audio.voiceoverEnabled;
    if (!target) {
      stopAnyAudioPreview();
      mutateDoc(
        'toggle_voiceover_enabled',
        'Turned Voiceover OFF (restored visual timing; scripts & clips preserved)',
        (d) => restoreVisualTimingOnVoiceOff(d)
      );
      setStatusMessage(
        'Voiceover OFF — narration muted and tight visual beat timing restored (scripts & clips preserved).'
      );
      return;
    }

    mutateDoc(
      'toggle_voiceover_enabled',
      'Turned Voiceover ON & matched beat timing to voice',
      (d) =>
        d.audio.voiceAutoSyncEnabled !== false
          ? computeVoiceoverAutoSyncDoc({
              ...d,
              audio: { ...d.audio, voiceoverEnabled: true },
            })
          : {
              ...d,
              audio: { ...d.audio, voiceoverEnabled: true },
            }
    );
    setStatusMessage(
      `Voiceover ON · ${activeVoiceProfile.label} (${(doc.audio.voiceRate ?? 1.0).toFixed(
        2
      )}x) — syncing neural voice & breathing pauses...`
    );
    void syncMissingOrStaleNeuralVoicesInBackground();
  };

  const handleToggleMusicLoopPreview = async () => {
    if (playingClipKey === 'track2_loop') {
      stopAnyAudioPreview();
      return;
    }
    if (doc.audio.customMusicDataUrl) {
      setPlayingClipKey('track2_loop');
      const started = await playDataUrlPreview(
        doc.audio.customMusicDataUrl,
        doc.audio.musicVolume ?? 0.45,
        () => setPlayingClipKey(null)
      );
      if (!started) setPlayingClipKey(null);
      return;
    }
    const remoteUrl =
      doc.audio.openverseMusicUrl ||
      (doc.audio.musicBed !== 'none'
        ? resolveCuratedCc0MusicLoop(doc.audio.musicBed, doc.background.stageMood)?.url
        : undefined);
    if (!remoteUrl) return;
    setPlayingClipKey('track2_loop');
    const started = await togglePreviewAudioUrl(remoteUrl, () => setPlayingClipKey(null));
    if (!started) setPlayingClipKey(null);
  };

  const handleAuditionVoice = async () => {
    if (isAuditioningVoice || playingClipKey === 'voice_audition') {
      stopAnyAudioPreview();
      return;
    }
    setIsAuditioningVoice(true);
    setPlayingClipKey('voice_audition');
    const sample = sanitizeNarrationLine(activeBeat?.voiceoverLine) || undefined;
    const res = await auditionStudioVoice({
      voice: activeBeat?.beatVoice || doc.audio.ttsVoice || 'onyx',
      byok,
      engine: doc.audio.ttsEngine ?? 'auto',
      rate: doc.audio.voiceRate ?? 1.0,
      pitch: doc.audio.voicePitch ?? 0,
      style: doc.audio.voiceStyle ?? 'natural',
      volume: doc.audio.voiceoverVolume ?? 0.95,
      sampleText: sample,
    });
    setIsAuditioningVoice(false);
    setPlayingClipKey(null);
    setStatusMessage(res.message);
  };

  const handleMatchVoiceToMood = () => {
    const rec = recommendStudioVoiceForDoc(doc, '', doc.audio.ttsVoice);
    mutateDoc(
      'match_voice_to_mood',
      `Cast ${rec.voice.label} (${rec.voiceRate}x, ${rec.voicePitch}st) for film mood`,
      (d) => {
        const next: typeof d = {
          ...d,
          audio: {
            ...d.audio,
            voiceoverEnabled: true,
            ttsVoice: rec.voice.id,
            voiceRate: rec.voiceRate,
            voicePitch: rec.voicePitch,
            voiceStyle: rec.voiceStyle,
          },
        };
        return next.audio.voiceAutoSyncEnabled !== false
          ? computeVoiceoverAutoSyncDoc(next)
          : next;
      }
    );
    setStatusMessage(
      `Cast ${rec.voice.label} (${rec.voiceRate.toFixed(2)}x, ${
        rec.voicePitch >= 0 ? `+${rec.voicePitch}` : rec.voicePitch
      } st) to match ${doc.background.stageMood}.`
    );
    void syncMissingOrStaleNeuralVoicesInBackground();
  };

  const handleGenerateBeatTts = async () => {
    if (!activeBeat) return;
    const projectId = useStudioStore.getState().activeProject?.id;
    setIsGeneratingTts(true);
    const chosenVoice = activeBeat.beatVoice || doc.audio.ttsVoice || 'onyx';
    const profile = resolveStudioVoiceProfile(chosenVoice);
    setStatusMessage(`Synthesizing Beat ${activeBeatIdx + 1} with ${profile.name}...`);
    const result = await requestBeatTtsVoiceover({
      text: sanitizeNarrationLine(activeBeat.voiceoverLine),
      voice: chosenVoice,
      byok,
      engine: doc.audio.ttsEngine ?? 'auto',
      rate: doc.audio.voiceRate ?? 1.0,
      pitch: doc.audio.voicePitch ?? 0,
      style: doc.audio.voiceStyle ?? 'natural',
      volume: doc.audio.voiceoverVolume ?? 0.95,
    });
    setIsGeneratingTts(false);

    if (result.ok) {
      const currentProject = useStudioStore.getState().activeProject;
      const latest = currentProject?.doc;
      if (currentProject?.id !== projectId) return;
      if (!latest || doc.audio.voiceoverEnabled && !latest.audio.voiceoverEnabled) { setStatusMessage('Voiceover was turned off; no clip was applied.'); return; }
      const generated = { ...latest, beats: latest.beats.map((beat) => beat.id === activeBeat.id ? { ...beat, voiceoverLine: activeBeat.voiceoverLine, voiceoverAudioDataUrl: result.dataUrl, voiceoverDurationSec: result.durationSec, voiceoverClipSig: result.clipSig } : beat) };
      const merged = mergeAutoVoiceoverClips(latest, generated);
      if (!merged.appliedCount) { setStatusMessage(merged.overflowedIndices.length ? `Voiceover exceeded fixed timing on Beat ${activeBeatIdx + 1}; the clip was not applied.` : 'Voiceover was not applied; the script changed or an owner recording is already attached.'); return; }
      mutateDoc('generate_byok_tts', `Synthesized ${profile.name} voiceover for Beat ${activeBeatIdx + 1}`, (d) => ({ ...mergeAutoVoiceoverClips(d, generated).doc, audio: { ...d.audio, voiceoverEnabled: true } }));
      setPlayingClipKey(`beat_vo_${activeBeat.id}`);
      void playDataUrlPreview(result.dataUrl, latest.audio.voiceoverVolume ?? 0.95, () => setPlayingClipKey(null));
      setStatusMessage(`Synthesized Beat ${activeBeatIdx + 1} with ${profile.label} (${result.durationSec}s · ${result.engineUsed}).`);
    } else {
      if (result.usedBrowserPreview) {
        mutateDoc(
          'enable_vo_preview',
          'Enabled live studio voiceover narration',
          (d) => ({ ...d, audio: { ...d.audio, voiceoverEnabled: true } })
        );
      }
      setStatusMessage(result.message);
    }
  };

  const handleGenerateAllBeatsTts = async () => {
    const projectId = useStudioStore.getState().activeProject?.id;
    setIsGeneratingAllTts(true);
    const profile = resolveStudioVoiceProfile(doc.audio.ttsVoice || 'onyx');
    setTtsBatchProgress(`0/${scriptedBeatCount}`);
    setStatusMessage(`Synthesizing all ${scriptedBeatCount} beat(s) with ${profile.name}...`);

    const batch = await requestAllBeatsTtsVoiceover({
      doc,
      byok,
      autoSyncTiming: doc.audio.voiceAutoSyncEnabled !== false && !doc.constraints,
      forceRegenerate: true,
      onProgress: (done, total) => setTtsBatchProgress(`${done}/${total}`),
    });

    setIsGeneratingAllTts(false);
    setTtsBatchProgress(null);

    const currentProject = useStudioStore.getState().activeProject;
    const latest = currentProject?.doc;
    if (currentProject?.id !== projectId) return;
    if (!latest || doc.audio.voiceoverEnabled && !latest.audio.voiceoverEnabled) { setStatusMessage('Voiceover was turned off; no clips were applied.'); return; }
    const merged = mergeAutoVoiceoverClips(latest, batch.doc);
    if (merged.appliedCount) mutateDoc('generate_all_beats_tts', `Synthesized ${merged.appliedCount} beat voiceover(s) with ${profile.name} & auto-synced timing`, (d) => ({ ...mergeAutoVoiceoverClips(d, batch.doc).doc, audio: { ...d.audio, voiceoverEnabled: true } }));
    setStatusMessage(merged.overflowedIndices.length ? `Voiceover exceeded fixed timing on Beat(s) ${merged.overflowedIndices.join(', ')}; ${merged.appliedCount} fitting clip(s) applied.` : merged.appliedCount ? `Synthesized ${merged.appliedCount}/${scriptedBeatCount} beat(s) with ${profile.label} & matched unlocked timing.` : 'No new voiceover clips were applied; owner recordings or changed scripts were preserved.');
  };

  const handleAutoSyncVoiceTiming = async () => {
    // 1. Immediately sync beat durations (accounting for voiceRate, spoken numbers, and final-beat completion hold!)
    mutateDoc(
      'auto_sync_vo_timing',
      'Auto-synced beat durations to voiceover (with final-beat completion hold)',
      (d) => computeVoiceoverAutoSyncDoc(d)
    );

    const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
    const projectId = useStudioStore.getState().activeProject?.id;
    const latestDoc = useStudioStore.getState().activeProject?.doc ?? doc;
    const missingClips = latestDoc.beats.some(
      (b) => Boolean(sanitizeNarrationLine(b.voiceoverLine)) && !b.voiceoverAudioDataUrl
    );

    if (
      !isJsdom &&
      missingClips &&
      (latestDoc.audio.ttsEngine ?? 'auto') !== 'browserSystem' &&
      !isGeneratingAllTts
    ) {
      setIsGeneratingAllTts(true);
      setStatusMessage(
        'Synced beat durations & synthesizing neural voice clips to lock exact end-of-beat timing...'
      );
      const batch = await requestAllBeatsTtsVoiceover({
        doc: latestDoc,
        byok,
        autoSyncTiming: latestDoc.audio.voiceAutoSyncEnabled !== false && !latestDoc.constraints,
        onProgress: (done, total) => setTtsBatchProgress(`${done}/${total}`),
      });
      setIsGeneratingAllTts(false);
      setTtsBatchProgress(null);
      if (batch.synthesizedCount > 0) {
        const currentProject = useStudioStore.getState().activeProject;
        const current = currentProject?.doc;
        if (currentProject?.id !== projectId || !current?.audio.voiceoverEnabled) return;
        const merged = mergeAutoVoiceoverClips(current, batch.doc);
        if (merged.appliedCount) mutateDoc('auto_sync_vo_exact_clips', `Matched measured neural voiceover durations across ${merged.appliedCount} beat(s)`, (d) => mergeAutoVoiceoverClips(d, batch.doc).doc, 'system');
        setStatusMessage(merged.overflowedIndices.length ? `Voiceover exceeded fixed timing on Beat(s) ${merged.overflowedIndices.join(', ')}; ${merged.appliedCount} fitting clip(s) applied.` : `Synced ${merged.appliedCount} neural voice clip(s); explicit timing was preserved.`);
        return;
      }
    }

    setStatusMessage(
      `Synced all beat durations to ${(doc.audio.voiceRate ?? 1.0).toFixed(
        2
      )}x voice pacing with full final-beat completion hold & 0.0ms Foley lock.`
    );
  };

  return (
    <div
      style={{
        padding: '12px',
        borderRadius: 'var(--m2m-radius-md)',
        background: 'var(--m2m-bg-inset)',
        border: '1px solid var(--m2m-border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <span className="m2m-label" style={{ marginBottom: 0 }}>
          <Volume2 size={12} style={{ verticalAlign: 'middle' }} /> REAL STUDIO SOUND & VOICEOVER
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
          {(doc.audio.sfxEnabled === false ||
            (doc.audio.soundPack === 'silent' && explicitElementCues.length === 0)) &&
          (doc.audio.musicEnabled === false ||
            (doc.audio.musicBed === 'none' &&
              !doc.audio.customMusicDataUrl &&
              !doc.audio.openverseMusicUrl)) &&
          !doc.audio.voiceoverEnabled &&
          !doc.audio.metronomeEnabled ? (
            <button
              type="button"
              className="m2m-btn m2m-btn-primary"
              style={{ height: '24px', padding: '0 8px', fontSize: 'var(--m2m-font-sm)' }}
              onClick={() =>
                mutateDoc('toggle_master_audio', 'Enabled real SND studio sound & CC0 loop', (d) => {
                  const mood = d.background.stageMood;
                  const tailoredPack: SoundPack =
                    mood === 'espressoVelvet' || mood === 'editorialIvory' || mood === 'warmPaper'
                      ? 'editorialAnalog'
                      : mood === 'midnightNavy' || mood === 'cyberViolet' || mood === 'alabasterGrid'
                      ? 'cleanGlass'
                      : 'warmTactile';
                  const tailoredBed =
                    mood === 'espressoVelvet' || mood === 'editorialIvory'
                      ? 'editorialDrone'
                      : mood === 'midnightNavy' || mood === 'cyberViolet'
                      ? 'minimalPluck'
                      : mood === 'crimsonNoir' || mood === 'studioCyclorama'
                      ? 'lofiChord'
                      : 'warmPulse';
                  return {
                    ...d,
                    audio: {
                      ...d.audio,
                      sfxEnabled: true,
                      soundPack: d.audio.soundPack === 'silent' ? tailoredPack : d.audio.soundPack,
                      musicEnabled: true,
                      musicBed: d.audio.musicBed === 'none' ? tailoredBed : d.audio.musicBed,
                    },
                  };
                })
              }
            >
              <Volume2 size={11} /> Enable Sound
            </button>
          ) : (
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ height: '24px', padding: '0 8px', fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-danger)' }}
              onClick={() => {
                stopAnyAudioPreview();
                mutateDoc('toggle_master_audio', 'Turned off all studio tracks (Foley, element cues, music & voiceover)', (d) => {
                  const voRestored = d.audio.voiceoverEnabled ? restoreVisualTimingOnVoiceOff(d) : d;
                  return {
                    ...voRestored,
                    audio: {
                      ...voRestored.audio,
                      sfxEnabled: false,
                      soundPack: 'silent',
                      musicEnabled: false,
                      musicBed: 'none',
                      openverseMusicUrl: '',
                      openverseMusicTitle: '',
                      voiceoverEnabled: false,
                      metronomeEnabled: false,
                    },
                  };
                });
              }}
            >
              <VolumeX size={11} /> Turn Sound Off
            </button>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(doc.audio.voiceoverEnabled)}
            aria-label="Voiceover Master Switch"
            className={doc.audio.voiceoverEnabled ? 'm2m-btn m2m-btn-primary m2m-mono' : 'm2m-btn m2m-mono'}
            style={{ height: '24px', padding: '0 8px', fontSize: 'var(--m2m-font-sm)' }}
            onClick={() => handleToggleVoiceoverEnabled()}
            title="Toggle Track 3 Voiceover ON or OFF without deleting scripts or clips"
          >
            {doc.audio.voiceoverEnabled ? <Mic size={11} /> : <MicOff size={11} />}
            {doc.audio.voiceoverEnabled ? 'Voice ON' : 'Voice OFF'}
          </button>
          {playingClipKey && (
            <button
              type="button"
              className="m2m-btn m2m-mono"
              style={{ height: '24px', padding: '0 8px', fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-danger)' }}
              onClick={stopAnyAudioPreview}
              title="Stop active audio preview"
            >
              <Square size={10} /> Stop Preview
            </button>
          )}
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost m2m-mono"
            style={{ height: '24px', padding: '0 8px', fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-ok)' }}
            onClick={() => void handleRunSyncAudit()}
            title="Verify <1 frame peak envelope alignment & -1.0 dBFS ceiling into project.json"
          >
            <ShieldCheck size={11} /> Audit Sync
          </button>
          <button
            type="button"
            aria-pressed={showScriptEditor}
            className={showScriptEditor ? 'm2m-btn m2m-btn-primary m2m-mono' : 'm2m-btn m2m-btn-ghost m2m-mono'}
            style={{ height: '24px', padding: '0 8px', fontSize: 'var(--m2m-font-sm)' }}
            onClick={() => setShowScriptEditor((prev) => !prev)}
            title="Switch between Audio Mix controls and the whole-film Script-First Storyboard Editor"
          >
            <FileText size={11} /> Script Editor
          </button>
        </div>
      </div>

      {showScriptEditor ? (
        <ScriptTranscriptEditor />
      ) : (
        <>
      {/* Track 1: Real SND.dev Studio Audio Sprites + Transitions + Template Element Cues */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <label className="m2m-label" style={{ marginBottom: 0 }}>
              Track 1 · Studio Foley &amp; Scene SFX
            </label>
            <button
              type="button"
              role="switch"
              aria-checked={doc.audio.sfxEnabled !== false}
              aria-label="Toggle Sound FX"
              className={doc.audio.sfxEnabled !== false ? 'm2m-btn m2m-btn-primary m2m-mono' : 'm2m-btn m2m-mono'}
              style={{ height: '21px', padding: '0 7px', fontSize: 'var(--m2m-font-xs)' }}
              onClick={() =>
                mutateDoc(
                  'toggle_sfx_enabled',
                  doc.audio.sfxEnabled === false ? 'Turned Track 1 SFX ON' : 'Turned Track 1 SFX OFF (including element cues)',
                  (d) => ({
                    ...d,
                    audio: {
                      ...d.audio,
                      sfxEnabled: d.audio.sfxEnabled === false,
                    },
                  })
                )
              }
              title="Turn ALL Track 1 sound effects (kit, transitions & element cues) ON or OFF"
            >
              {doc.audio.sfxEnabled !== false ? 'ON' : 'OFF'}
            </button>
          </div>
          <span className="m2m-mono" style={{ fontSize: '10px', color: 'var(--m2m-text-muted)' }}>
            {explicitElementCues.length} element cue{explicitElementCues.length === 1 ? '' : 's'}
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '8px',
            opacity: doc.audio.sfxEnabled === false ? 0.55 : 1,
          }}
        >
          <div>
            <label className="m2m-label">SND Studio Kit</label>
            <select
              aria-label="Track 1 Sound Kit"
              className="m2m-select"
              value={doc.audio.soundPack}
              onChange={(e) =>
                mutateDoc('change_sound_pack', `Changed sound pack to ${e.target.value}`, (d) => ({
                  ...d,
                  audio: {
                    ...d.audio,
                    sfxEnabled: true,
                    soundPack: e.target.value as SoundPack,
                  },
                }))
              }
            >
              {(['silent', 'warmTactile', 'cleanGlass', 'editorialAnalog'] as const).map((sp) => (
                <option key={sp} value={sp}>
                  {SOUND_PACK_LABELS[sp]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="m2m-label">SFX Level ({Math.round(doc.audio.sfxVolume * 100)}%)</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input
                aria-label="SFX Volume"
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={doc.audio.sfxVolume}
                onChange={(e) =>
                  mutateDoc('change_sfx_vol', 'Adjusted Foley SFX volume', (d) => ({
                    ...d,
                    audio: { ...d.audio, sfxVolume: Number(e.target.value) },
                  }))
                }
                style={{ flex: 1 }}
              />
              <button
                type="button"
                className="m2m-btn"
                style={{ height: '26px', padding: '0 7px', fontSize: 'var(--m2m-font-sm)' }}
                onClick={() => {
                  if (playingClipKey === 'pack_test') {
                    stopAnyAudioPreview();
                    return;
                  }
                  setPlayingClipKey('pack_test');
                  void auditionSoundPack(doc.audio.soundPack, doc.audio.sfxVolume).finally(() => {
                    setTimeout(() => setPlayingClipKey((k) => (k === 'pack_test' ? null : k)), 1400);
                  });
                }}
                disabled={doc.audio.soundPack === 'silent' || doc.audio.sfxEnabled === false}
                title="Audition or stop real SND studio cues"
              >
                {playingClipKey === 'pack_test' ? <Square size={10} /> : <Play size={11} />}
                {playingClipKey === 'pack_test' ? 'Stop' : 'Test'}
              </button>
            </div>
          </div>
        </div>

        {/* Granular Sub-Layer SFX Toggles so NO sound is ever hidden or uncontrollable */}
        <div
          style={{
            display: 'flex',
            gap: '5px',
            flexWrap: 'wrap',
            alignItems: 'center',
            opacity: doc.audio.sfxEnabled === false ? 0.55 : 1,
          }}
        >
          <button
            type="button"
            role="switch"
            aria-checked={doc.audio.transitionSfxEnabled !== false}
            aria-label="Toggle Transition Whoosh SFX"
            className="m2m-btn m2m-mono"
            style={{
              height: '22px',
              padding: '0 7px',
              fontSize: '10px',
              background:
                doc.audio.transitionSfxEnabled !== false ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-elevated)',
              borderColor:
                doc.audio.transitionSfxEnabled !== false ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)',
            }}
            onClick={() =>
              mutateDoc(
                'toggle_transition_sfx',
                'Toggled beat-cut transition whoosh/pop SFX',
                (d) => ({
                  ...d,
                  audio: {
                    ...d.audio,
                    transitionSfxEnabled: d.audio.transitionSfxEnabled === false,
                  },
                })
              )
            }
          >
            Transitions: {doc.audio.transitionSfxEnabled !== false ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={doc.audio.autoLayerSfxEnabled !== false}
            aria-label="Toggle Auto Motion SFX"
            className="m2m-btn m2m-mono"
            style={{
              height: '22px',
              padding: '0 7px',
              fontSize: '10px',
              background:
                doc.audio.autoLayerSfxEnabled !== false ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-elevated)',
              borderColor:
                doc.audio.autoLayerSfxEnabled !== false ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)',
            }}
            onClick={() =>
              mutateDoc(
                'toggle_auto_layer_sfx',
                'Toggled automatic card/counter/text motion SFX',
                (d) => ({
                  ...d,
                  audio: {
                    ...d.audio,
                    autoLayerSfxEnabled: d.audio.autoLayerSfxEnabled === false,
                  },
                })
              )
            }
          >
            Auto Motion: {doc.audio.autoLayerSfxEnabled !== false ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={doc.audio.elementSfxEnabled !== false}
            aria-label="Toggle Element Sound Cues"
            className="m2m-btn m2m-mono"
            style={{
              height: '22px',
              padding: '0 7px',
              fontSize: '10px',
              background:
                doc.audio.elementSfxEnabled !== false ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-elevated)',
              borderColor:
                doc.audio.elementSfxEnabled !== false ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)',
            }}
            onClick={() =>
              mutateDoc(
                'toggle_element_sfx',
                'Toggled per-element assigned sound cues',
                (d) => ({
                  ...d,
                  audio: {
                    ...d.audio,
                    elementSfxEnabled: d.audio.elementSfxEnabled === false,
                  },
                })
              )
            }
          >
            Element Cues ({explicitElementCues.length}): {doc.audio.elementSfxEnabled !== false ? 'ON' : 'OFF'}
          </button>

          {explicitElementCues.length > 0 && (
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost m2m-mono"
              style={{ height: '22px', padding: '0 7px', fontSize: '10px' }}
              onClick={() => setShowElementCuesList((v) => !v)}
            >
              {showElementCuesList ? 'Hide Cues' : `Inspect Cues (${explicitElementCues.length})`}
            </button>
          )}
        </div>

        {/* Full Visibility & Control Over Every Assigned Element Sound Cue on Templates */}
        {showElementCuesList && explicitElementCues.length > 0 && (
          <div
            style={{
              padding: '8px',
              borderRadius: 'var(--m2m-radius-sm)',
              background: 'var(--m2m-bg-elevated)',
              border: '1px solid var(--m2m-border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              maxHeight: '190px',
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
              <span className="m2m-mono" style={{ fontSize: '10px', color: 'var(--m2m-text-secondary)' }}>
                ASSIGNED ELEMENT SOUND CUES ({explicitElementCues.length})
              </span>
              <button
                type="button"
                className="m2m-btn m2m-btn-ghost m2m-mono"
                style={{ height: '20px', padding: '0 6px', fontSize: 'var(--m2m-font-xs)', color: 'var(--m2m-danger)' }}
                onClick={() =>
                  mutateDoc(
                    'clear_all_element_cues',
                    `Removed all ${explicitElementCues.length} per-element sound cues`,
                    (d) => ({
                      ...d,
                      beats: d.beats.map((b) => ({
                        ...b,
                        layers: b.layers.map((l) =>
                          l.soundCue && l.soundCue !== 'auto' ? { ...l, soundCue: 'none' } : l
                        ),
                      })),
                    })
                  )
                }
              >
                <Trash2 size={9} /> Remove All
              </button>
            </div>

            {explicitElementCues.map((item) => {
              const rowKey = `cue_${item.beatId}_${item.layerId}`;
              const isPlayingThis = playingClipKey === rowKey;
              return (
                <div
                  key={rowKey}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '5px',
                    padding: '4px 6px',
                    borderRadius: 'var(--m2m-radius-xs)',
                    background: 'var(--m2m-bg-inset)',
                    border: '1px solid var(--m2m-border-subtle)',
                    fontSize: '10px',
                  }}
                >
                  <span
                    className="m2m-mono"
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      flex: 1,
                      minWidth: 0,
                    }}
                    title={`Beat ${item.beatNumber} · ${item.layerLabel}`}
                  >
                    B{item.beatNumber} · {item.layerLabel}
                  </span>
                  <select
                    aria-label={`Beat ${item.beatNumber} ${item.layerLabel} Sound Cue`}
                    className="m2m-select m2m-mono"
                    value={item.soundCue}
                    onChange={(e) => {
                      const nextCue = e.target.value as LayerSoundCue;
                      mutateDoc(
                        'change_element_cue',
                        `Updated Beat ${item.beatNumber} layer sound cue to ${nextCue}`,
                        (d) => ({
                          ...d,
                          beats: d.beats.map((b) =>
                            b.id !== item.beatId
                              ? b
                              : {
                                  ...b,
                                  layers: b.layers.map((l) =>
                                    l.id === item.layerId ? { ...l, soundCue: nextCue } : l
                                  ),
                                }
                          ),
                        })
                      );
                    }}
                    style={{ height: '22px', width: '112px', fontSize: 'var(--m2m-font-xs)', padding: '0 4px' }}
                  >
                    {(Object.keys(LAYER_SOUND_CUE_LABELS) as LayerSoundCue[]).map((cueKey) => (
                      <option key={cueKey} value={cueKey}>
                        {LAYER_SOUND_CUE_LABELS[cueKey]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="m2m-btn m2m-mono"
                    style={{ height: '22px', padding: '0 6px', fontSize: 'var(--m2m-font-xs)' }}
                    onClick={() => {
                      if (isPlayingThis) {
                        stopAnyAudioPreview();
                        return;
                      }
                      setPlayingClipKey(rowKey);
                      void auditionLayerSoundCue({
                        pack: doc.audio.soundPack,
                        cue: item.soundCue,
                        layerKind: item.layerKind,
                        pitch: item.soundPitch,
                        volume: item.soundVolume,
                      }).finally(() => {
                        setTimeout(() => setPlayingClipKey((k) => (k === rowKey ? null : k)), 1000);
                      });
                    }}
                    title="Audition or stop this element sound cue"
                  >
                    {isPlayingThis ? <Square size={9} /> : <Play size={9} />}
                  </button>
                  <button
                    type="button"
                    className="m2m-btn m2m-btn-ghost"
                    style={{ height: '22px', padding: '0 5px', color: 'var(--m2m-danger)' }}
                    onClick={() =>
                      mutateDoc(
                        'remove_element_cue',
                        `Muted sound cue on Beat ${item.beatNumber} (${item.layerLabel})`,
                        (d) => ({
                          ...d,
                          beats: d.beats.map((b) =>
                            b.id !== item.beatId
                              ? b
                              : {
                                  ...b,
                                  layers: b.layers.map((l) =>
                                    l.id === item.layerId ? { ...l, soundCue: 'none' } : l
                                  ),
                                }
                          ),
                        })
                      )
                    }
                    title="Mute/remove this element cue"
                  >
                    <Trash2 size={9} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {doc.audio.customTransitionSfxTitle && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '6px',
            padding: '5px 8px',
            borderRadius: 'var(--m2m-radius-xs)',
            background: 'var(--m2m-bg-elevated)',
            border: '1px solid var(--m2m-border-subtle)',
            fontSize: 'var(--m2m-font-sm)',
          }}
        >
          <span className="m2m-mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            Whoosh: {doc.audio.customTransitionSfxTitle}
          </span>
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ height: '20px', padding: '0 6px', fontSize: '10px', color: 'var(--m2m-danger)' }}
            onClick={() =>
              mutateDoc('clear_openverse_whoosh', 'Reset transition whoosh to default CC0', (d) => ({
                ...d,
                audio: { ...d.audio, customTransitionSfxUrl: '', customTransitionSfxTitle: '' },
              }))
            }
          >
            <Trash2 size={10} />
          </button>
        </div>
      )}

      {/* Track 2: Real CC0 Loops, Openverse Free Sound Browser, Custom Upload & Suno Prompts */}
      <div
        style={{
          paddingTop: '10px',
          borderTop: '1px solid var(--m2m-border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <label className="m2m-label" style={{ marginBottom: 0 }}>
              Track 2 · Real CC0 Music Loop
            </label>
            <button
              type="button"
              role="switch"
              aria-checked={doc.audio.musicEnabled !== false}
              aria-label="Toggle Music Bed"
              className={doc.audio.musicEnabled !== false ? 'm2m-btn m2m-btn-primary m2m-mono' : 'm2m-btn m2m-mono'}
              style={{ height: '21px', padding: '0 7px', fontSize: 'var(--m2m-font-xs)' }}
              onClick={() => {
                if (doc.audio.musicEnabled !== false && playingClipKey === 'track2_loop') {
                  stopAnyAudioPreview();
                }
                mutateDoc(
                  'toggle_music_enabled',
                  doc.audio.musicEnabled === false ? 'Turned Track 2 Music ON' : 'Turned Track 2 Music OFF (loop preserved)',
                  (d) => ({
                    ...d,
                    audio: {
                      ...d.audio,
                      musicEnabled: d.audio.musicEnabled === false,
                    },
                  })
                );
              }}
              title="Mute or unmute Track 2 Music without losing your selected loop or uploaded file"
            >
              {doc.audio.musicEnabled !== false ? 'ON' : 'OFF'}
            </button>
          </div>

          <button
            type="button"
            className="m2m-btn m2m-mono"
            style={{ height: '22px', padding: '0 7px', fontSize: '10px' }}
            disabled={
              doc.audio.musicBed === 'none' &&
              !doc.audio.openverseMusicUrl &&
              !doc.audio.customMusicDataUrl
            }
            onClick={() => void handleToggleMusicLoopPreview()}
            title="Preview or pause active Track 2 music loop"
          >
            {playingClipKey === 'track2_loop' ? <Square size={9} /> : <Play size={9} />}
            {playingClipKey === 'track2_loop' ? 'Stop Loop' : 'Preview Loop'}
          </button>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 92px',
            gap: '8px',
            opacity: doc.audio.musicEnabled === false ? 0.55 : 1,
          }}
        >
          <div>
            <select
              aria-label="Track 2 Music Preset"
              className="m2m-select"
              value={doc.audio.musicBed}
              onChange={(e) =>
                mutateDoc('change_music_bed', `Changed music bed to ${e.target.value}`, (d) => ({
                  ...d,
                  audio: {
                    ...d.audio,
                    musicEnabled: true,
                    musicBed: e.target.value as typeof d.audio.musicBed,
                  },
                }))
              }
            >
              <option value="none">None (0 KB — Music Off)</option>
              <option value="warmPulse">Analog Bass Groove (CC0 · 395 KB)</option>
              <option value="analogGroove">Warm Analog Synth Groove (CC0 · 395 KB)</option>
              <option value="pianoChord">Genesis Piano Chords (CC0 · 439 KB)</option>
              <option value="minimalPluck">Marimba Pluck I (CC0 · 171 KB)</option>
              <option value="acousticMarimba">Marimba Melodic II (CC0 · 169 KB)</option>
              <option value="editorialDrone">Cinematic Euphoria Pad (CC0 · 457 KB)</option>
              <option value="electricChill">Warm Felt Piano &amp; Tape (CC0 · 277 KB)</option>
              <option value="lofiChord">Holizna Lo-Fi Electric Piano (CC0 · 545 KB)</option>
            </select>
          </div>

          <div>
            <select
              aria-label="Tempo BPM"
              className="m2m-select m2m-mono"
              value={doc.audio.bpm}
              onChange={(e) =>
                mutateDoc('change_bpm', `Changed tempo to ${e.target.value} BPM`, (d) => ({
                  ...d,
                  audio: { ...d.audio, bpm: Number(e.target.value) as 97 | 110 | 120 | 128 },
                }))
              }
            >
              {[97, 110, 120, 128].map((b) => (
                <option key={b} value={b}>
                  {b} BPM
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Music Transitions: Fade-In, Fade-Out, Envelope Curve & Beat-Cut Swell/Dip */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '8px',
            padding: '7px 8px',
            borderRadius: 'var(--m2m-radius-xs)',
            background: 'var(--m2m-bg-inset)',
            border: '1px solid var(--m2m-border-subtle)',
          }}
        >
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--m2m-font-sm)' }}>
              <span style={{ color: 'var(--m2m-text-secondary)' }}>Music Fade-In</span>
              <span className="m2m-mono">{(doc.audio.musicFadeInSec ?? 0.8).toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min={0}
              max={5}
              step={0.1}
              value={doc.audio.musicFadeInSec ?? 0.8}
              onChange={(e) =>
                mutateDoc('change_music_fade_in', 'Adjusted music fade-in duration', (d) => ({
                  ...d,
                  audio: { ...d.audio, musicFadeInSec: Number(e.target.value) },
                }))
              }
              style={{ width: '100%' }}
            />
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--m2m-font-sm)' }}>
              <span style={{ color: 'var(--m2m-text-secondary)' }}>Music Fade-Out</span>
              <span className="m2m-mono">{(doc.audio.musicFadeOutSec ?? 1.6).toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min={0}
              max={6}
              step={0.1}
              value={doc.audio.musicFadeOutSec ?? 1.6}
              onChange={(e) =>
                mutateDoc('change_music_fade_out', 'Adjusted music fade-out duration', (d) => ({
                  ...d,
                  audio: { ...d.audio, musicFadeOutSec: Number(e.target.value) },
                }))
              }
              style={{ width: '100%' }}
            />
          </div>

          <div>
            <label className="m2m-label">Fade Curve</label>
            <select
              className="m2m-select"
              value={doc.audio.musicFadeCurve ?? 'sCurve'}
              onChange={(e) =>
                mutateDoc('change_music_fade_curve', `Changed music fade curve to ${e.target.value}`, (d) => ({
                  ...d,
                  audio: {
                    ...d.audio,
                    musicFadeCurve: e.target.value as 'sCurve' | 'linear' | 'cinematicSwell',
                  },
                }))
              }
            >
              <option value="sCurve">Smooth S-Curve</option>
              <option value="cinematicSwell">Cinematic Slow Swell</option>
              <option value="linear">Linear Ramp</option>
            </select>
          </div>

          <div>
            <label className="m2m-label">Cut Transition</label>
            <select
              className="m2m-select"
              value={doc.audio.beatTransitionStyle ?? 'subtleDip'}
              onChange={(e) =>
                mutateDoc('change_music_cut_trans', `Changed music cut transition to ${e.target.value}`, (d) => ({
                  ...d,
                  audio: {
                    ...d.audio,
                    beatTransitionStyle: e.target.value as 'none' | 'subtleDip' | 'riserSwell',
                  },
                }))
              }
            >
              <option value="subtleDip">Subtle Cut Dip (-18%)</option>
              <option value="riserSwell">Cinematic Cut Swell (+16%)</option>
              <option value="none">Flat Continuous</option>
            </select>
          </div>
        </div>

        {doc.audio.openverseMusicTitle && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '6px',
              padding: '5px 8px',
              borderRadius: 'var(--m2m-radius-xs)',
              background: 'var(--m2m-accent-soft)',
              border: '1px solid var(--m2m-border-accent)',
              fontSize: 'var(--m2m-font-sm)',
            }}
          >
            <span className="m2m-mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              CC0 Track: {doc.audio.openverseMusicTitle}
            </span>
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ height: '20px', padding: '0 6px', fontSize: '10px', color: 'var(--m2m-danger)' }}
              onClick={() =>
                mutateDoc('clear_openverse_music', 'Cleared selected Openverse CC0 track', (d) => ({
                  ...d,
                  audio: {
                    ...d.audio,
                    openverseMusicUrl: '',
                    openverseMusicTitle: '',
                    customMusicPeaks: [],
                  },
                }))
              }
            >
              <Trash2 size={10} />
            </button>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className="m2m-mono" style={{ fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-text-muted)', minWidth: '68px' }}>
            Bed {Math.round(doc.audio.musicVolume * 100)}%
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={doc.audio.musicVolume}
            onChange={(e) =>
              mutateDoc('change_music_vol', 'Adjusted Music Bed volume', (d) => ({
                ...d,
                audio: { ...d.audio, musicVolume: Number(e.target.value) },
              }))
            }
            style={{ flex: 1 }}
          />
        </div>

        <input
          ref={musicInputRef}
          type="file"
          accept="audio/*"
          style={{ display: 'none' }}
          onChange={(e) => void handleCustomMusicUpload(e)}
        />

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="m2m-btn m2m-btn-primary"
            style={{ height: '26px', padding: '0 9px', fontSize: 'var(--m2m-font-sm)' }}
            onClick={() => {
              const next = !showFreeSoundBrowser;
              setShowFreeSoundBrowser(next);
              if (next && ovResults.length === 0) {
                void runOpenverseSearch(ovCategory);
              }
              if (!next) {
                stopPreviewAudioUrl();
                setOvPreviewingUrl(null);
              }
            }}
          >
            <Globe size={11} /> {showFreeSoundBrowser ? 'Close Free Catalog' : 'Browse Free Sounds (CC0)'}
          </button>

          <button
            type="button"
            className="m2m-btn"
            style={{ height: '26px', padding: '0 9px', fontSize: 'var(--m2m-font-sm)' }}
            onClick={() => musicInputRef.current?.click()}
          >
            <Upload size={11} /> {doc.audio.customMusicName ? 'Swap File' : 'Upload File'}
          </button>

          {doc.audio.customMusicName && (
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ height: '26px', padding: '0 8px', fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-danger)' }}
              onClick={() =>
                mutateDoc('clear_custom_music', 'Removed custom uploaded soundtrack', (d) => ({
                  ...d,
                  audio: {
                    ...d.audio,
                    customMusicName: '',
                    customMusicDataUrl: '',
                    customMusicPeaks: [],
                  },
                }))
              }
              title={`Remove ${doc.audio.customMusicName}`}
            >
              <Trash2 size={11} /> {doc.audio.customMusicName.slice(0, 14)}
            </button>
          )}

          <button
            type="button"
            className="m2m-btn"
            style={{
              height: '26px',
              padding: '0 8px',
              fontSize: 'var(--m2m-font-sm)',
              borderColor: showSunoPrompts ? 'var(--m2m-border-accent)' : undefined,
            }}
            onClick={() => setShowSunoPrompts((v) => !v)}
          >
            <Music size={11} /> Suno Prompts
          </button>
        </div>

        {/* Openverse CC0 Free Studio Sound & Loop Browser (~5 KB search JSON, exact KB badges!) */}
        {showFreeSoundBrowser && (
          <div
            style={{
              padding: '8px',
              borderRadius: 'var(--m2m-radius-sm)',
              background: 'var(--m2m-bg-elevated)',
              border: '1px solid var(--m2m-border-accent)',
              display: 'flex',
              flexDirection: 'column',
              gap: '7px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
              <span className="m2m-mono" style={{ fontSize: '10px', color: 'var(--m2m-text-brand)' }}>
                OPENVERSE CC0 · 100% FREE PUBLIC DOMAIN · 0 API KEY
              </span>
            </div>

            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
              {(
                [
                  { id: 'loops', label: 'Music Loops' },
                  { id: 'whoosh', label: 'Whooshes' },
                  { id: 'ui', label: 'Clicks / Shutter' },
                  { id: 'impact', label: 'Impacts' },
                  { id: 'ambient', label: 'Ambient' },
                ] as const
              ).map((pill) => {
                const active = ovCategory === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    className="m2m-btn"
                    style={{
                      height: '22px',
                      padding: '0 7px',
                      fontSize: '10px',
                      background: active ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-inset)',
                      borderColor: active ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)',
                    }}
                    onClick={() => {
                      setOvCategory(pill.id);
                      setOvQuery('');
                      void runOpenverseSearch(pill.id, '');
                    }}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runOpenverseSearch(ovCategory, ovQuery);
              }}
              style={{ display: 'flex', gap: '5px' }}
            >
              <input
                type="text"
                className="m2m-input"
                placeholder="Search free CC0 loops, whooshes, piano, drums..."
                value={ovQuery}
                onChange={(e) => setOvQuery(e.target.value)}
                style={{ flex: 1, height: '28px', fontSize: '11px' }}
              />
              <button
                type="submit"
                className="m2m-btn"
                disabled={ovLoading}
                style={{ height: '28px', padding: '0 9px', fontSize: 'var(--m2m-font-sm)' }}
              >
                <Search size={11} /> {ovLoading ? '...' : 'Find'}
              </button>
            </form>

            <div
              style={{
                maxHeight: '210px',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '5px',
              }}
            >
              {ovResults.map((hit) => {
                const isPreviewing = ovPreviewingUrl === hit.audioUrl;
                return (
                  <div
                    key={hit.id}
                    style={{
                      padding: '6px 7px',
                      borderRadius: 'var(--m2m-radius-xs)',
                      background: 'var(--m2m-bg-inset)',
                      border: '1px solid var(--m2m-border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                      <strong
                        style={{
                          fontSize: '11px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                        title={`${hit.title} — ${hit.creator}`}
                      >
                        {hit.title}
                      </strong>
                      <span
                        className="m2m-badge m2m-mono"
                        style={{ fontSize: 'var(--m2m-font-xs)', padding: '1px 5px', flexShrink: 0, color: 'var(--m2m-ok)' }}
                        title="Exact audio download size (cached locally after 1st play)"
                      >
                        {hit.sizeLabel} · CC0
                      </span>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                      <span className="m2m-mono" style={{ fontSize: '10px', color: 'var(--m2m-text-muted)' }}>
                        by {hit.creator.slice(0, 18)}
                        {hit.durationSec ? ` · ${hit.durationSec}s` : ''}
                      </span>

                      <div style={{ display: 'flex', gap: '4px' }}>
                        <button
                          type="button"
                          className="m2m-btn"
                          style={{ height: '22px', padding: '0 7px', fontSize: '10px' }}
                          onClick={async () => {
                            const started = await togglePreviewAudioUrl(hit.audioUrl, () =>
                              setOvPreviewingUrl(null)
                            );
                            setOvPreviewingUrl(started ? hit.audioUrl : null);
                          }}
                          title={`Preview (${hit.sizeLabel})`}
                        >
                          {isPreviewing ? <Square size={9} /> : <Play size={9} />}
                          {isPreviewing ? 'Stop' : 'Play'}
                        </button>

                        <button
                          type="button"
                          className="m2m-btn m2m-btn-primary"
                          style={{ height: '22px', padding: '0 7px', fontSize: '10px' }}
                          onClick={() => void handleApplyOpenverseMusic(hit)}
                          title="Use as Track 2 Music Loop"
                        >
                          Set Music
                        </button>

                        <button
                          type="button"
                          className="m2m-btn"
                          style={{ height: '22px', padding: '0 7px', fontSize: '10px' }}
                          onClick={() => void handleApplyOpenverseWhoosh(hit)}
                          title="Use as real Transition SFX on spatial cuts"
                        >
                          Set SFX
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {showSunoPrompts && (
          <div
            style={{
              padding: '8px',
              borderRadius: 'var(--m2m-radius-sm)',
              background: 'var(--m2m-bg-elevated)',
              border: '1px solid var(--m2m-border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            {sunoPrompts.map((sp) => (
              <div
                key={sp.id}
                style={{
                  padding: '7px',
                  borderRadius: 'var(--m2m-radius-xs)',
                  background: 'var(--m2m-bg-inset)',
                  border: '1px solid var(--m2m-border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  <strong style={{ fontSize: '11px' }}>{sp.title}</strong>
                  <button
                    type="button"
                    className="m2m-btn m2m-mono"
                    style={{ height: '22px', padding: '0 7px', fontSize: '10px' }}
                    onClick={() => {
                      const full = `Style: ${sp.styleTags}\n\n${sp.structurePrompt}`;
                      void navigator.clipboard?.writeText(full);
                      setCopiedId(sp.id);
                      setTimeout(() => setCopiedId(null), 1600);
                    }}
                  >
                    {copiedId === sp.id ? <Check size={10} /> : <Copy size={10} />}
                    {copiedId === sp.id ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="m2m-mono" style={{ fontSize: '10px', color: 'var(--m2m-text-brand)' }}>
                  {sp.styleTags}
                </div>
                <div
                  className="m2m-mono"
                  style={{ fontSize: '10px', color: 'var(--m2m-text-secondary)', whiteSpace: 'pre-wrap' }}
                >
                  {sp.structurePrompt}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Track 3: Multi-Voice Studio Neural TTS, Prosody & Final-Beat Auto-Sync */}
      {activeBeat && (
        <div
          style={{
            paddingTop: '10px',
            borderTop: '1px solid var(--m2m-border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '9px',
          }}
        >
          {/* Header Row + Non-Destructive Voiceover ON / OFF Switch */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <label className="m2m-label" style={{ marginBottom: 0 }}>
                Track 3 · Beat {activeBeatIdx + 1} Voiceover
              </label>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(doc.audio.voiceoverEnabled)}
                aria-label="Toggle Voiceover"
                className={doc.audio.voiceoverEnabled ? 'm2m-btn m2m-btn-primary m2m-mono' : 'm2m-btn m2m-mono'}
                style={{ height: '22px', padding: '0 8px', fontSize: '10px' }}
                onClick={() => handleToggleVoiceoverEnabled()}
                title={
                  doc.audio.voiceoverEnabled
                    ? 'Click to turn Voiceover OFF (keeps scripts & clips)'
                    : 'Click to turn Voiceover ON'
                }
              >
                {doc.audio.voiceoverEnabled ? <Mic size={10} /> : <MicOff size={10} />}
                {doc.audio.voiceoverEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
            <span className="m2m-mono" style={{ fontSize: '10px', color: 'var(--m2m-text-muted)' }}>
              {voWords}w · {activeBeat.voiceoverDurationSec ? `${activeBeat.voiceoverDurationSec.toFixed(1)}s clip` : `~${voTargetSec.toFixed(1)}s`}{' '}
              {isFinalBeat ? '· final hold' : ''}
            </span>
          </div>

          {!doc.audio.voiceoverEnabled && (scriptedBeatCount > 0 || synthesizedClipCount > 0) && (
            <div
              className="m2m-mono"
              style={{
                padding: '5px 8px',
                borderRadius: 'var(--m2m-radius-xs)',
                background: 'var(--m2m-bg-elevated)',
                border: '1px solid var(--m2m-border-subtle)',
                fontSize: '10px',
                color: 'var(--m2m-text-muted)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span>
                Voiceover is OFF ({scriptedBeatCount} scripted · {synthesizedClipCount} clip
                {synthesizedClipCount === 1 ? '' : 's'} preserved)
              </span>
              <button
                type="button"
                className="m2m-btn m2m-mono"
                style={{ height: '20px', padding: '0 7px', fontSize: 'var(--m2m-font-xs)' }}
                onClick={() => handleToggleVoiceoverEnabled(true)}
              >
                Turn ON
              </button>
            </div>
          )}

          {/* Smart Video-to-Voice Timing Lock Toggle */}
          <div
            className="m2m-mono"
            style={{
              padding: '5px 8px',
              borderRadius: 'var(--m2m-radius-xs)',
              background: 'var(--m2m-bg-elevated)',
              border: '1px solid var(--m2m-border-subtle)',
              fontSize: '10px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '6px',
              flexWrap: 'wrap',
            }}
          >
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={doc.audio.voiceAutoSyncEnabled !== false}
                onChange={(e) => {
                  const checked = e.target.checked;
                  mutateDoc(
                    'toggle_voice_auto_sync_mode',
                    checked
                      ? 'Enabled automatic video-to-voice timing sync'
                      : 'Disabled automatic beat expansion (manual beat timing)',
                    (d) => {
                      const next = {
                        ...d,
                        audio: { ...d.audio, voiceAutoSyncEnabled: checked },
                      };
                      return checked && d.audio.voiceoverEnabled
                        ? computeVoiceoverAutoSyncDoc(next)
                        : next;
                    }
                  );
                }}
              />
              <span>Auto-Match Video Timing</span>
            </label>
            <span style={{ color: 'var(--m2m-text-muted)' }}>
              {doc.audio.voiceoverEnabled
                ? `Film: ${totalFilmSec.toFixed(1)}s (visual ${visualBaselineSec.toFixed(1)}s)`
                : `Visual Cut: ${totalFilmSec.toFixed(1)}s`}
            </span>
          </div>

          {/* 16-Voice Studio Neural Picker + Engine + Mood Cast + Audition */}
          <div
            style={{
              padding: '8px',
              borderRadius: 'var(--m2m-radius-sm)',
              background: 'var(--m2m-bg-elevated)',
              border: '1px solid var(--m2m-border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '7px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <span className="m2m-mono" style={{ fontSize: '10px', color: 'var(--m2m-text-secondary)' }}>
                STUDIO NARRATOR (16 NEURAL VOICES)
              </span>
              <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                <button
                  type="button"
                  className="m2m-btn m2m-mono"
                  style={{ height: '22px', padding: '0 7px', fontSize: '10px' }}
                  onClick={handleMatchVoiceToMood}
                  title="Auto-cast the ideal voice, speed & pitch for this film's mood"
                >
                  <Wand2 size={10} /> Match Mood
                </button>
                <button
                  type="button"
                  className="m2m-btn m2m-mono"
                  style={{ height: '22px', padding: '0 7px', fontSize: '10px' }}
                  onClick={() => void handleAuditionVoice()}
                  title="Audition or stop selected narrator at current speed & pitch"
                >
                  {isAuditioningVoice || playingClipKey === 'voice_audition' ? (
                    <Square size={9} />
                  ) : (
                    <Play size={10} />
                  )}
                  {isAuditioningVoice || playingClipKey === 'voice_audition' ? 'Stop' : 'Audition'}
                </button>
              </div>
            </div>

            <select
              aria-label="TTS Voice"
              className="m2m-select m2m-mono"
              value={doc.audio.ttsVoice || 'onyx'}
              onChange={(e) => {
                const nextVoice = e.target.value as TtsVoiceId;
                const prof = resolveStudioVoiceProfile(nextVoice);
                mutateDoc('change_tts_voice', `Selected Studio Voice ${prof.label}`, (d) => ({
                  ...d,
                  audio: {
                    ...d.audio,
                    ttsVoice: nextVoice,
                  },
                }));
                setStatusMessage(
                  doc.audio.voiceoverEnabled
                    ? `Switched narrator to ${prof.label} — refreshing neural clips...`
                    : `Selected ${prof.label} — flip Voice ON or click "AI Voice · All" to synthesize.`
                );
                if (doc.audio.voiceoverEnabled) {
                  void syncMissingOrStaleNeuralVoicesInBackground();
                }
              }}
              style={{ height: '28px', width: '100%', fontSize: '11px', padding: '0 6px' }}
            >
              {STUDIO_VOICE_GROUPS.map((groupName) => (
                <optgroup key={groupName} label={groupName}>
                  {STUDIO_VOICE_CATALOG.filter((v) => v.group === groupName).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
              <div>
                <span className="m2m-mono" style={{ fontSize: 'var(--m2m-font-xs)', color: 'var(--m2m-text-muted)', display: 'block', marginBottom: '2px' }}>
                  Voice Engine
                </span>
                <select
                  aria-label="TTS Engine"
                  className="m2m-select m2m-mono"
                  value={doc.audio.ttsEngine ?? 'auto'}
                  onChange={(e) =>
                    mutateDoc(
                      'change_tts_engine',
                      `Switched TTS engine to ${e.target.value}`,
                      (d) => ({
                        ...d,
                        audio: {
                          ...d.audio,
                          ttsEngine: e.target.value as TtsEngineMode,
                        },
                      })
                    )
                  }
                  style={{ height: '25px', width: '100%', fontSize: 'var(--m2m-font-sm)', padding: '0 5px' }}
                >
                  <option value="auto">Auto · Studio Neural</option>
                  <option value="studioNeural">Studio Neural (MP3)</option>
                  <option value="browserSystem">Browser System Voices</option>
                  <option value="byokCloud">BYOK OpenAI Cloud</option>
                </select>
              </div>

              <div>
                <span className="m2m-mono" style={{ fontSize: 'var(--m2m-font-xs)', color: 'var(--m2m-text-muted)', display: 'block', marginBottom: '2px' }}>
                  Delivery Style
                </span>
                <select
                  aria-label="Voice Delivery Style"
                  className="m2m-select m2m-mono"
                  value={doc.audio.voiceStyle ?? 'natural'}
                  onChange={(e) => {
                    const nextStyle = e.target.value as VoiceStyle;
                    mutateDoc(
                      'change_voice_style',
                      `Set voice delivery style to ${nextStyle}`,
                      (d) => ({
                        ...d,
                        audio: {
                          ...d.audio,
                          voiceStyle: nextStyle,
                        },
                      })
                    );
                    if (doc.audio.voiceoverEnabled) {
                      void syncMissingOrStaleNeuralVoicesInBackground();
                    }
                  }}
                  style={{ height: '25px', width: '100%', fontSize: 'var(--m2m-font-sm)', padding: '0 5px' }}
                >
                  <option value="natural">Natural Studio</option>
                  <option value="cinematic">Cinematic Trailer</option>
                  <option value="documentary">Documentary</option>
                  <option value="energetic">Energetic Creator</option>
                  <option value="calm">Calm Editorial</option>
                </select>
              </div>
            </div>

            {/* Speed, Pitch & Breathing Gap Controls */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '7px', paddingTop: '2px' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px' }} className="m2m-mono">
                  <span style={{ color: 'var(--m2m-text-muted)' }}>Speed</span>
                  <span style={{ color: 'var(--m2m-text-primary)' }}>
                    {(doc.audio.voiceRate ?? 1.0).toFixed(2)}x
                  </span>
                </div>
                <input
                  aria-label="Voice Speed"
                  type="range"
                  min={0.65}
                  max={1.45}
                  step={0.05}
                  value={doc.audio.voiceRate ?? 1.0}
                  onChange={(e) => {
                    const nextRate = Number(e.target.value);
                    mutateDoc(
                      'change_voice_rate',
                      `Set voice speed to ${nextRate.toFixed(2)}x`,
                      (d) => {
                        const updated = {
                          ...d,
                          audio: {
                            ...d.audio,
                            voiceRate: nextRate,
                          },
                        };
                        return d.audio.voiceoverEnabled && d.audio.voiceAutoSyncEnabled !== false
                          ? computeVoiceoverAutoSyncDoc(updated)
                          : updated;
                      }
                    );
                  }}
                  style={{ width: '100%' }}
                />
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px' }} className="m2m-mono">
                  <span style={{ color: 'var(--m2m-text-muted)' }}>Pitch</span>
                  <span style={{ color: 'var(--m2m-text-primary)' }}>
                    {(doc.audio.voicePitch ?? 0) >= 0 ? '+' : ''}
                    {(doc.audio.voicePitch ?? 0).toFixed(1)} st
                  </span>
                </div>
                <input
                  aria-label="Voice Pitch"
                  type="range"
                  min={-6}
                  max={6}
                  step={0.5}
                  value={doc.audio.voicePitch ?? 0}
                  onChange={(e) =>
                    mutateDoc(
                      'change_voice_pitch',
                      `Set voice pitch to ${Number(e.target.value).toFixed(1)} semitones`,
                      (d) => ({
                        ...d,
                        audio: {
                          ...d.audio,
                          voicePitch: Number(e.target.value),
                        },
                      })
                    )
                  }
                  style={{ width: '100%' }}
                />
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px' }} className="m2m-mono">
                  <span style={{ color: 'var(--m2m-text-muted)' }}>Breath</span>
                  <span style={{ color: 'var(--m2m-text-primary)' }}>
                    {(doc.audio.voiceBreathPause ?? 0.45).toFixed(2)}x
                  </span>
                </div>
                <input
                  aria-label="Breathing Gap"
                  type="range"
                  min={0.4}
                  max={1.6}
                  step={0.05}
                  value={doc.audio.voiceBreathPause ?? 0.45}
                  onChange={(e) => {
                    const nextBreath = Number(e.target.value);
                    mutateDoc(
                      'change_voice_breath',
                      `Adjusted inter-beat breathing pause to ${nextBreath.toFixed(2)}x`,
                      (d) => {
                        const updated = {
                          ...d,
                          audio: {
                            ...d.audio,
                            voiceBreathPause: nextBreath,
                          },
                        };
                        return d.audio.voiceoverEnabled && d.audio.voiceAutoSyncEnabled !== false
                          ? computeVoiceoverAutoSyncDoc(updated)
                          : updated;
                      }
                    );
                  }}
                  title="Natural breathing & dramatic silence between beats (0.4x tight .. 1.6x spacious)"
                  style={{ width: '100%' }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="m2m-mono" style={{ fontSize: '10px', color: 'var(--m2m-text-muted)', whiteSpace: 'nowrap' }}>
                VO Gain {Math.round((doc.audio.voiceoverVolume ?? 0.95) * 100)}%
              </span>
              <input
                aria-label="Voiceover Volume"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={doc.audio.voiceoverVolume ?? 0.95}
                onChange={(e) =>
                  mutateDoc(
                    'change_vo_volume',
                    `Set voiceover volume to ${Math.round(Number(e.target.value) * 100)}%`,
                    (d) => ({
                      ...d,
                      audio: {
                        ...d.audio,
                        voiceoverVolume: Number(e.target.value),
                      },
                    })
                  )
                }
                style={{ flex: 1 }}
              />
              {(Math.abs((doc.audio.voiceRate ?? 1.0) - 1.0) > 0.01 ||
                Math.abs(doc.audio.voicePitch ?? 0) > 0.05 ||
                Math.abs((doc.audio.voiceBreathPause ?? 0.45) - 0.45) > 0.01) && (
                <button
                  type="button"
                  className="m2m-btn m2m-btn-ghost m2m-mono"
                  style={{ height: '20px', padding: '0 6px', fontSize: 'var(--m2m-font-xs)' }}
                  onClick={() =>
                    mutateDoc('reset_voice_prosody', 'Reset voice speed, pitch & breath to neutral', (d) => {
                      const next = {
                        ...d,
                        audio: {
                          ...d.audio,
                          voiceRate: 1.0,
                          voicePitch: 0,
                          voiceBreathPause: 0.45,
                          voiceStyle: 'natural' as const,
                        },
                      };
                      return d.audio.voiceoverEnabled && d.audio.voiceAutoSyncEnabled !== false
                        ? computeVoiceoverAutoSyncDoc(next)
                        : next;
                    })
                  }
                  title="Reset speed to 1.00x, pitch to 0.0 st, and breath to 0.45x"
                >
                  <RotateCcw size={9} /> Reset
                </button>
              )}
            </div>

            {/* Optional Per-Beat Character / Narrator Override */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
              <span className="m2m-mono" style={{ fontSize: 'var(--m2m-font-xs)', color: 'var(--m2m-text-muted)' }}>
                Beat {activeBeatIdx + 1} Narrator:
              </span>
              <select
                aria-label="Beat Voice Override"
                className="m2m-select m2m-mono"
                value={activeBeat.beatVoice ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  mutateDoc(
                    'change_beat_voice',
                    val
                      ? `Set Beat ${activeBeatIdx + 1} narrator override to ${val}`
                      : `Cleared Beat ${activeBeatIdx + 1} narrator override`,
                    (d) => ({
                      ...d,
                      beats: d.beats.map((b, idx) =>
                        idx === activeBeatIdx
                          ? { ...b, beatVoice: val ? (val as TtsVoiceId) : undefined }
                          : b
                      ),
                    })
                  );
                }}
                style={{ height: '23px', width: 'auto', maxWidth: '185px', fontSize: '10px', padding: '0 5px' }}
              >
                <option value="">Same as Film ({resolveStudioVoiceProfile(doc.audio.ttsVoice).name})</option>
                {STUDIO_VOICE_CATALOG.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.accent} {v.gender === 'female' ? 'F' : 'M'})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <textarea
            className="m2m-textarea"
            rows={2}
            placeholder="Spoken narration for this beat (ducks music -8 dB automatically)..."
            value={activeBeat.voiceoverLine ?? ''}
            onChange={(e) =>
              mutateDoc(
                'edit_beat_vo',
                `Updated Beat ${activeBeatIdx + 1} voiceover script`,
                (d) => ({
                  ...d,
                  beats: d.beats.map((b, idx) =>
                    idx === activeBeatIdx ? { ...b, voiceoverLine: e.target.value } : b
                  ),
                })
              )
            }
            style={{ fontSize: '12px', minHeight: '52px' }}
          />

          <input
            ref={voInputRef}
            type="file"
            accept="audio/*"
            style={{ display: 'none' }}
            onChange={(e) => void handleVoFileUpload(e)}
          />

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className="m2m-btn"
              disabled={isGeneratingTts || isGeneratingAllTts || !activeBeat.voiceoverLine?.trim()}
              style={{ height: '26px', padding: '0 9px', fontSize: '11px' }}
              onClick={() => void handleGenerateBeatTts()}
              title="Synthesize neural voiceover for this beat at current voice, speed & pitch"
            >
              <Sparkles size={11} />{' '}
              {isGeneratingTts ? 'Synthesizing...' : `AI Voice (Beat ${activeBeatIdx + 1})`}
            </button>

            <button
              type="button"
              className="m2m-btn"
              disabled={isGeneratingAllTts || isGeneratingTts || scriptedBeatCount === 0}
              style={{ height: '26px', padding: '0 9px', fontSize: '11px' }}
              onClick={() => void handleGenerateAllBeatsTts()}
              title="Synthesize Studio Neural voiceover across ALL scripted beats & auto-sync timing"
            >
              <Sparkles size={11} />{' '}
              {isGeneratingAllTts
                ? `Synthesizing ${ttsBatchProgress ?? '...'}`
                : `AI Voice · All (${scriptedBeatCount})`}
            </button>

            <button
              type="button"
              className="m2m-btn"
              style={{
                height: '26px',
                padding: '0 9px',
                fontSize: '11px',
                color: isRecordingMic ? 'var(--m2m-danger)' : undefined,
                borderColor: isRecordingMic ? 'var(--m2m-danger)' : undefined,
              }}
              onClick={() => void handleToggleMicRecord()}
            >
              {isRecordingMic ? <Square size={10} /> : <Mic size={11} />}
              {isRecordingMic ? 'Stop Mic' : 'Record Mic'}
            </button>

            <button
              type="button"
              className="m2m-btn"
              style={{ height: '26px', padding: '0 8px', fontSize: '11px' }}
              onClick={() => voInputRef.current?.click()}
            >
              <Upload size={11} /> Import VO
            </button>
          </div>

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className="m2m-btn m2m-btn-primary"
              disabled={isGeneratingAllTts}
              style={{ height: '27px', padding: '0 10px', fontSize: '11px' }}
              onClick={() => void handleAutoSyncVoiceTiming()}
            >
              <Sparkles size={11} /> Auto-Sync Timing to Voice
            </button>

            {activeBeat.voiceoverAudioDataUrl && (
              <>
                <button
                  type="button"
                  className="m2m-btn m2m-mono"
                  style={{ height: '26px', padding: '0 8px', fontSize: 'var(--m2m-font-sm)' }}
                  onClick={() => {
                    const clipKey = `beat_vo_${activeBeat.id}`;
                    if (playingClipKey === clipKey) {
                      stopAnyAudioPreview();
                      return;
                    }
                    setPlayingClipKey(clipKey);
                    void playDataUrlPreview(
                      activeBeat.voiceoverAudioDataUrl!,
                      doc.audio.voiceoverVolume ?? 0.95,
                      () => setPlayingClipKey(null)
                    );
                  }}
                  title="Preview or stop Beat voiceover clip"
                >
                  {playingClipKey === `beat_vo_${activeBeat.id}` ? (
                    <Square size={9} />
                  ) : (
                    <Play size={10} />
                  )}
                  {playingClipKey === `beat_vo_${activeBeat.id}` ? 'Stop Clip' : 'Play Clip'}
                </button>
                <button
                  type="button"
                  className="m2m-btn m2m-btn-ghost"
                  style={{ height: '26px', padding: '0 8px', fontSize: '11px', color: 'var(--m2m-danger)' }}
                  onClick={() => {
                    if (playingClipKey === `beat_vo_${activeBeat.id}`) {
                      stopAnyAudioPreview();
                    }
                    mutateDoc(
                      'clear_beat_vo_clip',
                      `Cleared Beat ${activeBeatIdx + 1} voice clip`,
                      (d) => ({
                        ...d,
                        beats: d.beats.map((b, idx) =>
                          idx === activeBeatIdx
                            ? {
                                ...b,
                                voiceoverAudioDataUrl: undefined,
                                voiceoverDurationSec: undefined,
                                voiceoverClipSig: undefined,
                              }
                            : b
                        ),
                      })
                    );
                  }}
                >
                  <Trash2 size={11} /> Clear Clip
                </button>
              </>
            )}

            {synthesizedClipCount > 1 && (
              <button
                type="button"
                className="m2m-btn m2m-btn-ghost"
                style={{ height: '26px', padding: '0 8px', fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-danger)' }}
                onClick={() => {
                  stopAnyAudioPreview();
                  mutateDoc(
                    'clear_all_vo_clips',
                    `Cleared all ${synthesizedClipCount} synthesized voiceover clips`,
                    (d) => ({
                      ...d,
                      beats: d.beats.map((b) => ({
                        ...b,
                        voiceoverAudioDataUrl: undefined,
                        voiceoverDurationSec: undefined,
                        voiceoverClipSig: undefined,
                      })),
                    })
                  );
                }}
                title="Remove all synthesized/recorded voice audio clips while keeping script text"
              >
                <Trash2 size={10} /> Clear All Clips ({synthesizedClipCount})
              </button>
            )}
          </div>
        </div>
      )}

      {/* Track 4: Beat-Grid Click / Metronome (Explicitly Visible & Toggleable) */}
      <div
        style={{
          paddingTop: '8px',
          borderTop: '1px solid var(--m2m-border-subtle)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
        }}
      >
        <div>
          <div className="m2m-label" style={{ marginBottom: '1px' }}>
            Track 4 · Beat-Grid Metronome Click
          </div>
          <div className="m2m-mono" style={{ fontSize: 'var(--m2m-font-xs)', color: 'var(--m2m-text-muted)' }}>
            {doc.audio.bpm} BPM timing guide · Studio preview only (never exported)
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={Boolean(doc.audio.metronomeEnabled)}
          aria-label="Toggle Metronome Click"
          className={doc.audio.metronomeEnabled ? 'm2m-btn m2m-btn-primary m2m-mono' : 'm2m-btn m2m-mono'}
          style={{ height: '23px', padding: '0 9px', fontSize: '10px' }}
          onClick={() =>
            mutateDoc(
              'toggle_metronome_click',
              doc.audio.metronomeEnabled ? 'Turned Beat-Grid Click OFF' : 'Turned Beat-Grid Click ON',
              (d) => ({
                ...d,
                audio: {
                  ...d.audio,
                  metronomeEnabled: !d.audio.metronomeEnabled,
                },
              })
            )
          }
        >
          {doc.audio.metronomeEnabled ? 'ON' : 'OFF'}
        </button>
      </div>
        </>
      )}

      {statusMessage && (
        <div
          className="m2m-mono"
          style={{
            padding: '6px 8px',
            borderRadius: 'var(--m2m-radius-xs)',
            background: 'var(--m2m-bg-elevated)',
            border: '1px solid var(--m2m-border-subtle)',
            fontSize: 'var(--m2m-font-sm)',
            color: 'var(--m2m-text-secondary)',
          }}
        >
          {statusMessage}
        </div>
      )}
    </div>
  );
};
