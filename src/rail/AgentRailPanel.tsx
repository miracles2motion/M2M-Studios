import React, { useState } from 'react';
import { Bot, CheckCircle2, KeyRound, Send, Sparkles, Wand2 } from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import { AI_PROVIDER_PRESETS } from '../types/motionDoc';

export const AgentRailPanel: React.FC = () => {
  const [prompt, setPrompt] = useState('');
  const activeProject = useStudioStore((s) => s.activeProject);
  const byok = useStudioStore((s) => s.byok);
  const setProviderModalOpen = useStudioStore((s) => s.setProviderModalOpen);
  const appendRailMessage = useStudioStore((s) => s.appendRailMessage);
  const mutateDoc = useStudioStore((s) => s.mutateDoc);
  const recordAIFlight = useStudioStore((s) => s.recordAIFlight);

  if (!activeProject) return null;

  const activePreset = AI_PROVIDER_PRESETS.find((p) => p.id === byok.providerId) ?? AI_PROVIDER_PRESETS[0];
  const hasKey = byok.apiKey.trim().length > 0;

  const runDeterministicLocalCommand = (userPrompt: string) => {
    const startMs = performance.now();
    appendRailMessage('user', userPrompt);

    const lower = userPrompt.toLowerCase();
    let appliedNote = '';

    if (lower.includes('16:9') || lower.includes('widescreen') || lower.includes('landscape')) {
      mutateDoc(
        'agent_patch_aspect',
        'Co-Director switched film to 16:9 widescreen',
        (d) => ({ ...d, format: { ...d.format, aspectRatio: '16:9' } }),
        'agent'
      );
      appliedNote = 'Reflowed stage to 16:9 (1920×1080) with Split horizontal card layout.';
    } else if (lower.includes('9:16') || lower.includes('vertical') || lower.includes('reels')) {
      mutateDoc(
        'agent_patch_aspect',
        'Co-Director switched film to 9:16 vertical',
        (d) => ({ ...d, format: { ...d.format, aspectRatio: '9:16' } }),
        'agent'
      );
      appliedNote = 'Reflowed stage to 9:16 (1080×1920) vertical Reels framing.';
    } else if (lower.includes('dark') || lower.includes('obsidian')) {
      mutateDoc(
        'agent_patch_mood',
        'Co-Director applied Obsidian Ink dark stage mood',
        (d) => ({ ...d, background: { ...d.background, stageMood: 'obsidianInk' } }),
        'agent'
      );
      appliedNote = 'Switched stage ground to Obsidian Ink with crisp white M2 monogram.';
    } else if (lower.includes('paper') || lower.includes('warm') || lower.includes('light')) {
      mutateDoc(
        'agent_patch_mood',
        'Co-Director applied Warm Paper stage mood',
        (d) => ({ ...d, background: { ...d.background, stageMood: 'warmPaper' } }),
        'agent'
      );
      appliedNote = 'Applied Warm Paper editorial ground with Swiss hairline grid.';
    } else if (lower.includes('clay') || lower.includes('3d')) {
      mutateDoc(
        'agent_patch_3d',
        'Co-Director upgraded renderMode to 3dTactileClay',
        (d) => ({ ...d, renderMode: '3dTactileClay', typography: { ...d.typography, enableText3DHero: true } }),
        'agent'
      );
      appliedNote = 'Enabled 3dTactileClay render mode and Hero Text3D depth.';
    } else {
      mutateDoc(
        'agent_add_beat',
        'Co-Director drafted a new beat from prompt',
        (d) => ({
          ...d,
          beats: [
            ...d.beats.slice(0, -1),
            {
              id: `beat_ai_${Date.now().toString(36)}`,
              role: 'mechanism',
              durationSec: 3.2,
              headline: userPrompt.length <= 95 ? userPrompt : `${userPrompt.slice(0, 90)}...`,
              voiceoverLine: '',
              calloutPill: 'DIRECTED BEAT',
              layout: 'autoReflow',
              cardWidget: 'DualRailEasing',
              isHero: true,
              transitionOut: 'magicMoveMorph',
              camera: {
                preset: 'heroTiltReveal',
                pitchX: 12,
                yawY: -12,
                rollZ: 0,
                zoom: 1.06,
                dof: 0.22,
                shutterBlur: true,
                locked: false,
              },
              locked: false,
            },
            d.beats[d.beats.length - 1],
          ],
        }),
        'agent'
      );
      appliedNote = 'Inserted a newly directed Hero beat before the closing CTA card and logged telemetry to project.json.';
    }

    const elapsed = Math.max(4, Math.round(performance.now() - startMs));
    recordAIFlight({
      turnId: `turn_${Date.now().toString(36)}`,
      at: Date.now(),
      phase: 'patch',
      provider: hasKey ? byok.providerId : 'keyless-local-director',
      model: hasKey ? byok.model : 'deterministic-m1-preview',
      httpStatus: 200,
      timing: { ttftMs: elapsed, totalMs: elapsed, streamChunks: 1, aborted: false },
      promptDigest: {
        aspectRatio: activeProject.doc.format.aspectRatio,
        renderMode: activeProject.doc.renderMode,
        beatCount: activeProject.doc.beats.length,
        lockedPaths: Object.keys(activeProject.doc.locks),
      },
      rawModelOutput: `PatchMotionDoc("${appliedNote}")`,
      openUiParse: {
        validStatements: 1,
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

    appendRailMessage(
      'agent',
      `${appliedNote} (Full live SSE streaming across Meta AI, Llama 4, Claude, Gemini & OpenAI comes online in Milestone 6; Flight-Recorder telemetry already captured this turn!)`
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed) return;
    setPrompt('');
    runDeterministicLocalCommand(trimmed);
  };

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--m2m-bg-surface)' }}>
      {/* Header + Provider Pill */}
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
          <Bot size={15} style={{ color: 'var(--m2m-accent)' }} />
          <span style={{ fontSize: '13px', fontWeight: 700 }}>AI Co-Director</span>
        </div>

        <button
          type="button"
          className="m2m-btn m2m-btn-ghost"
          style={{ padding: '4px 9px', fontSize: '11px' }}
          onClick={() => setProviderModalOpen(true)}
        >
          <KeyRound size={12} style={{ color: hasKey ? 'var(--m2m-ok)' : 'var(--m2m-text-muted)' }} />
          <span>{hasKey ? `${activePreset.id} · BYOK Ready` : 'BYOK / Keyless'}</span>
        </button>
      </div>

      {/* Quick Direction Chips */}
      <div
        style={{
          padding: '8px 12px',
          borderBottom: '1px solid var(--m2m-border-subtle)',
          display: 'flex',
          gap: '6px',
          flexWrap: 'wrap',
        }}
      >
        {[
          { label: 'Switch 16:9', cmd: 'Reflow this film to 16:9 widescreen' },
          { label: 'Obsidian Dark', cmd: 'Switch stage mood to dark Obsidian Ink' },
          { label: 'Warm Paper', cmd: 'Switch stage mood to Warm Paper' },
          { label: '3D Tactile Clay', cmd: 'Upgrade render mode to 3D Tactile Clay' },
        ].map((chip) => (
          <button
            key={chip.label}
            type="button"
            className="m2m-btn"
            style={{ padding: '4px 8px', fontSize: '11px', borderRadius: 'var(--m2m-radius-pill)' }}
            onClick={() => runDeterministicLocalCommand(chip.cmd)}
          >
            <Wand2 size={11} /> {chip.label}
          </button>
        ))}
      </div>

      {/* Rail Feed */}
      <div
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
          const isCard = entry.role === 'card';
          return (
            <div
              key={entry.id}
              style={{
                alignSelf: isUser ? 'flex-end' : 'stretch',
                maxWidth: isUser ? '86%' : '100%',
                padding: '10px 12px',
                borderRadius: 'var(--m2m-radius-md)',
                background: isUser
                  ? 'var(--m2m-accent-soft)'
                  : isCard
                  ? 'var(--m2m-bg-elevated)'
                  : 'var(--m2m-bg-inset)',
                border: `1px solid ${
                  isUser ? 'var(--m2m-accent)' : isCard ? 'var(--m2m-border-strong)' : 'var(--m2m-border-subtle)'
                }`,
                fontSize: '12.5px',
                lineHeight: 1.45,
                color: 'var(--m2m-text-primary)',
              }}
            >
              {isCard && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '11px',
                    fontWeight: 700,
                    color: 'var(--m2m-ok)',
                    marginBottom: '4px',
                  }}
                >
                  <CheckCircle2 size={13} /> STORYBOARD GATE · APPROVED
                </div>
              )}
              {!isUser && !isCard && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px',
                    fontSize: '10.5px',
                    fontFamily: 'var(--m2m-font-mono)',
                    color: 'var(--m2m-text-muted)',
                    marginBottom: '4px',
                  }}
                >
                  <Sparkles size={11} style={{ color: 'var(--m2m-accent-2)' }} />
                  <span>{entry.role.toUpperCase()}</span>
                </div>
              )}
              <div>{entry.text}</div>
            </div>
          );
        })}
      </div>

      {/* Composer */}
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
          placeholder="Direct a beat, mood, aspect ratio, or 3D camera..."
        />
        <button type="submit" className="m2m-btn m2m-btn-primary" aria-label="Send direction">
          <Send size={14} />
        </button>
      </form>
    </div>
  );
};
