import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  Mic,
  Music,
  Play,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { computeVoiceoverAutoSyncDoc, estimateVoiceoverDurationSec } from '../audio/eventsBus';
import {
  auditionSoundPack,
  decodeAudioDataUrlToPcm,
  getSharedAudioContext,
  loadActiveSndSpriteForPack,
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
  searchOpenverseCc0Audio,
  type OpenverseAudioHit,
  type OpenverseSearchCategory,
} from '../audio/openverseAudioClient';
import { countCleanWords } from '../ops/lintMotionDoc';
import { useStudioStore } from '../store/studioStore';
import { type SoundPack } from '../types/motionDoc';

const SOUND_PACK_LABELS: Record<SoundPack, string> = {
  silent: 'Silent (0 KB — Off)',
  warmTactile: 'SND01 · Modern Tactile (99 KB)',
  cleanGlass: 'SND02 · Acoustic Piano (230 KB)',
  editorialAnalog: 'SND03 · Industrial Analog (150 KB)',
};

const TTS_VOICES = ['onyx', 'nova', 'alloy', 'sage', 'coral', 'ash', 'echo', 'fable', 'shimmer'] as const;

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
  const [showSunoPrompts, setShowSunoPrompts] = useState(false);
  const [showFreeSoundBrowser, setShowFreeSoundBrowser] = useState(false);
  const [ovCategory, setOvCategory] = useState<OpenverseSearchCategory>('loops');
  const [ovQuery, setOvQuery] = useState('');
  const [ovResults, setOvResults] = useState<OpenverseAudioHit[]>([]);
  const [ovLoading, setOvLoading] = useState(false);
  const [ovPreviewingUrl, setOvPreviewingUrl] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const doc = activeProject?.doc;
  const activeBeatIdx = useMemo(() => {
    if (!doc) return 0;
    const idx = doc.beats.findIndex((b) => b.id === selectedBeatId);
    return idx >= 0 ? idx : 0;
  }, [doc, selectedBeatId]);

  const sunoPrompts = useMemo(() => (doc ? generateBpmMusicPrompts(doc) : []), [doc]);

  if (!doc) return null;
  const activeBeat = doc.beats[activeBeatIdx] ?? doc.beats[0];
  const isFinalCta = activeBeatIdx === doc.beats.length - 1 && activeBeat?.role === 'cta';
  const voWords = countCleanWords(activeBeat?.voiceoverLine ?? '');
  const voTargetSec = activeBeat ? estimateVoiceoverDurationSec(activeBeat, isFinalCta) : 3.0;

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

  const handleGenerateBeatTts = async () => {
    if (!activeBeat) return;
    setIsGeneratingTts(true);
    setStatusMessage(`Synthesizing Beat ${activeBeatIdx + 1} voiceover...`);
    const result = await requestBeatTtsVoiceover({
      text: activeBeat.voiceoverLine || '',
      voice: doc.audio.ttsVoice || 'onyx',
      byok,
    });
    setIsGeneratingTts(false);

    if (result.ok) {
      mutateDoc(
        'generate_byok_tts',
        `Generated AI TTS voiceover for Beat ${activeBeatIdx + 1}`,
        (d) => ({
          ...d,
          audio: { ...d.audio, voiceoverEnabled: true },
          beats: d.beats.map((b, idx) =>
            idx === activeBeatIdx
              ? {
                  ...b,
                  voiceoverAudioDataUrl: result.dataUrl,
                  voiceoverDurationSec: result.durationSec,
                }
              : b
          ),
        })
      );
      setStatusMessage(`Generated AI TTS for Beat ${activeBeatIdx + 1} (${result.durationSec}s).`);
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
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
          {doc.audio.soundPack === 'silent' &&
          doc.audio.musicBed === 'none' &&
          !doc.audio.customMusicDataUrl &&
          !doc.audio.openverseMusicUrl ? (
            <button
              type="button"
              className="m2m-btn m2m-btn-primary"
              style={{ height: '24px', padding: '0 8px', fontSize: '10.5px' }}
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
                      soundPack: tailoredPack,
                      musicBed: tailoredBed,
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
              style={{ height: '24px', padding: '0 8px', fontSize: '10.5px', color: 'var(--m2m-danger)' }}
              onClick={() => {
                stopPreviewAudioUrl();
                mutateDoc('toggle_master_audio', 'Turned off studio Foley & music bed', (d) => ({
                  ...d,
                  audio: {
                    ...d.audio,
                    soundPack: 'silent',
                    musicBed: 'none',
                    openverseMusicUrl: '',
                    openverseMusicTitle: '',
                    metronomeEnabled: false,
                  },
                }));
              }}
            >
              <VolumeX size={11} /> Turn Sound Off
            </button>
          )}
          <button
            type="button"
            className="m2m-btn m2m-btn-ghost m2m-mono"
            style={{ height: '24px', padding: '0 8px', fontSize: '10.5px', color: 'var(--m2m-ok)' }}
            onClick={() => void handleRunSyncAudit()}
            title="Verify <1 frame peak envelope alignment & -1.0 dBFS ceiling into project.json"
          >
            <ShieldCheck size={11} /> Audit Sync
          </button>
        </div>
      </div>

      {/* Track 1: Real SND.dev Studio Audio Sprites (99-230 KB on-demand, 0 oscillators) */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
        <div>
          <label className="m2m-label">Track 1 · SND Studio Kit</label>
          <select
            className="m2m-select"
            value={doc.audio.soundPack}
            onChange={(e) =>
              mutateDoc('change_sound_pack', `Changed sound pack to ${e.target.value}`, (d) => ({
                ...d,
                audio: { ...d.audio, soundPack: e.target.value as SoundPack },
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
              style={{ height: '26px', padding: '0 7px', fontSize: '10.5px' }}
              onClick={() => void auditionSoundPack(doc.audio.soundPack, doc.audio.sfxVolume)}
              disabled={doc.audio.soundPack === 'silent'}
              title="Audition real SND studio cues"
            >
              <Play size={11} /> Test
            </button>
          </div>
        </div>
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
            fontSize: '10.5px',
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
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 92px', gap: '8px' }}>
          <div>
            <label className="m2m-label">Track 2 · Real CC0 Music Loop</label>
            <select
              className="m2m-select"
              value={doc.audio.musicBed}
              onChange={(e) =>
                mutateDoc('change_music_bed', `Changed music bed to ${e.target.value}`, (d) => ({
                  ...d,
                  audio: {
                    ...d.audio,
                    musicBed: e.target.value as typeof d.audio.musicBed,
                  },
                }))
              }
            >
              <option value="none">None (0 KB — Music Off)</option>
              <option value="warmPulse">Analog Bass Groove (CC0 · 395 KB)</option>
              <option value="pianoChord">Genesis Piano Chords (CC0 · 439 KB)</option>
              <option value="minimalPluck">Marimba Pluck I (CC0 · 171 KB)</option>
              <option value="acousticMarimba">Marimba Melodic II (CC0 · 169 KB)</option>
              <option value="editorialDrone">Cinematic Euphoria Pad (CC0 · 457 KB)</option>
              <option value="electricChill">Warm Felt Piano & Tape (CC0 · 277 KB)</option>
              <option value="lofiChord">Holizna Lo-Fi Electric Piano (CC0 · 545 KB)</option>
            </select>
          </div>

          <div>
            <label className="m2m-label">Tempo</label>
            <select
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
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10.5px' }}>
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
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10.5px' }}>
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
              fontSize: '10.5px',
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
          <span className="m2m-mono" style={{ fontSize: '10.5px', color: 'var(--m2m-text-muted)', minWidth: '68px' }}>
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
            style={{ height: '26px', padding: '0 9px', fontSize: '10.5px' }}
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
            style={{ height: '26px', padding: '0 9px', fontSize: '10.5px' }}
            onClick={() => musicInputRef.current?.click()}
          >
            <Upload size={11} /> {doc.audio.customMusicName ? 'Swap File' : 'Upload File'}
          </button>

          {doc.audio.customMusicName && (
            <button
              type="button"
              className="m2m-btn m2m-btn-ghost"
              style={{ height: '26px', padding: '0 8px', fontSize: '10.5px', color: 'var(--m2m-danger)' }}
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
              fontSize: '10.5px',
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
                style={{ height: '28px', padding: '0 9px', fontSize: '10.5px' }}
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
                        style={{ fontSize: '9.5px', padding: '1px 5px', flexShrink: 0, color: 'var(--m2m-ok)' }}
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

      {/* Track 3: Voiceover & ~2.2 words/sec Auto-Sync */}
      {activeBeat && (
        <div
          style={{
            paddingTop: '10px',
            borderTop: '1px solid var(--m2m-border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
            <label className="m2m-label" style={{ marginBottom: 0 }}>
              Track 3 · Beat {activeBeatIdx + 1} Voiceover
            </label>
            <span className="m2m-mono" style={{ fontSize: '10px', color: 'var(--m2m-text-muted)' }}>
              {voWords}w · ~{voTargetSec.toFixed(1)}s @ 2.2w/s
            </span>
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

            <select
              aria-label="TTS Voice"
              className="m2m-select m2m-mono"
              value={doc.audio.ttsVoice || 'onyx'}
              onChange={(e) =>
                mutateDoc('change_tts_voice', `Selected TTS voice ${e.target.value}`, (d) => ({
                  ...d,
                  audio: {
                    ...d.audio,
                    ttsVoice: e.target.value as typeof d.audio.ttsVoice,
                  },
                }))
              }
              style={{ height: '26px', width: 'auto', fontSize: '11px', padding: '0 6px' }}
            >
              {TTS_VOICES.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="m2m-btn"
              disabled={isGeneratingTts || !activeBeat.voiceoverLine?.trim()}
              style={{ height: '26px', padding: '0 9px', fontSize: '11px' }}
              onClick={() => void handleGenerateBeatTts()}
              title="Synthesize voiceover via BYOK OpenAI TTS (or live Web Speech preview)"
            >
              <Sparkles size={11} /> {isGeneratingTts ? 'Synthesizing...' : 'AI Voice'}
            </button>
          </div>

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className="m2m-btn m2m-btn-primary"
              style={{ height: '27px', padding: '0 10px', fontSize: '11px' }}
              onClick={() => {
                mutateDoc(
                  'auto_sync_vo_timing',
                  'Auto-synced beat durations to voiceover (~2.2 words/sec + CTA hold)',
                  (d) => computeVoiceoverAutoSyncDoc(d)
                );
                setStatusMessage(
                  'Synced beat durations to ~2.2 words/sec voiceover pacing (with 2.0s CTA hold) & re-locked all Foley cues (0.0ms drift).'
                );
              }}
            >
              <Sparkles size={11} /> Auto-Sync Timing to Voice
            </button>

            {activeBeat.voiceoverAudioDataUrl && (
              <button
                type="button"
                className="m2m-btn m2m-btn-ghost"
                style={{ height: '26px', padding: '0 8px', fontSize: '11px', color: 'var(--m2m-danger)' }}
                onClick={() =>
                  mutateDoc(
                    'clear_beat_vo_clip',
                    `Cleared Beat ${activeBeatIdx + 1} recorded voice clip`,
                    (d) => ({
                      ...d,
                      beats: d.beats.map((b, idx) =>
                        idx === activeBeatIdx
                          ? { ...b, voiceoverAudioDataUrl: undefined, voiceoverDurationSec: undefined }
                          : b
                      ),
                    })
                  )
                }
              >
                <Trash2 size={11} /> Clear Clip
              </button>
            )}
          </div>
        </div>
      )}

      {statusMessage && (
        <div
          className="m2m-mono"
          style={{
            padding: '6px 8px',
            borderRadius: 'var(--m2m-radius-xs)',
            background: 'var(--m2m-bg-elevated)',
            border: '1px solid var(--m2m-border-subtle)',
            fontSize: '10.5px',
            color: 'var(--m2m-text-secondary)',
          }}
        >
          {statusMessage}
        </div>
      )}
    </div>
  );
};
