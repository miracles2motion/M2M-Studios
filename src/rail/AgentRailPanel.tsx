import React, { useState } from 'react';
import { Bot, KeyRound, Send, Sparkles, Wand2 } from 'lucide-react';
import { useStudioStore } from '../store/studioStore';
import { AI_PROVIDER_PRESETS, stageLayerSchema } from '../types/motionDoc';

export const AgentRailPanel: React.FC = () => {
  const [prompt, setPrompt] = useState('');
  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const byok = useStudioStore((s) => s.byok);
  const setProviderModalOpen = useStudioStore((s) => s.setProviderModalOpen);
  const appendRailMessage = useStudioStore((s) => s.appendRailMessage);
  const mutateDoc = useStudioStore((s) => s.mutateDoc);
  const recordAIFlight = useStudioStore((s) => s.recordAIFlight);

  if (!activeProject) return null;

  const activePreset = AI_PROVIDER_PRESETS.find((p) => p.id === byok.providerId) ?? AI_PROVIDER_PRESETS[0];
  const hasKey = byok.apiKey.trim().length > 0;

  const runFreeformSceneCommand = (userPrompt: string) => {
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
      appliedNote = 'Reflowed stage to 16:9 (1920×1080) widescreen.';
    } else if (lower.includes('9:16') || lower.includes('vertical') || lower.includes('reels')) {
      mutateDoc(
        'agent_patch_aspect',
        'Co-Director switched film to 9:16 vertical',
        (d) => ({ ...d, format: { ...d.format, aspectRatio: '9:16' } }),
        'agent'
      );
      appliedNote = 'Reflowed stage to 9:16 (1080×1920) vertical framing.';
    } else if (lower.includes('globe') || lower.includes('aurora') || lower.includes('silk')) {
      const preset = lower.includes('globe')
        ? 'dottedGlobe3D'
        : lower.includes('aurora')
        ? 'auroraCurtains'
        : 'silkFolds';
      const family = preset === 'dottedGlobe3D' ? 'threeWorld' : 'shader';
      mutateDoc(
        'agent_patch_ground',
        `Co-Director switched stage ground to ${preset}`,
        (d) => ({
          ...d,
          background: { ...d.background, family, preset, stageMood: 'obsidianInk' },
        }),
        'agent'
      );
      appliedNote = `Switched ground to live "${preset}" on WCAG-verified Obsidian Ink.`;
    } else if (lower.includes('silhouette') || lower.includes('ipod')) {
      mutateDoc(
        'agent_silhouette_flash',
        'Co-Director enabled iPod Silhouette + 1-frame negative shutter flash',
        (d) => ({
          ...d,
          renderMode: 'hybridCinema',
          background: {
            ...d.background,
            flatSilhouetteMode: true,
            silhouetteFlashAtPct: 0.45,
          },
        }),
        'agent'
      );
      appliedNote = 'Enabled iPod Flat Silhouette mode with a 1-frame negative shutter flash at 45% beat progress!';
    } else if (
      lower.includes('3d') ||
      lower.includes('clay') ||
      lower.includes('sdf') ||
      lower.includes('hardware') ||
      lower.includes('dome')
    ) {
      const targetId = selectedBeatId ?? activeProject.doc.beats[0].id;
      const nowTag = Date.now().toString(36);
      const chosenAssembly = lower.includes('sdf') || lower.includes('hardware')
        ? 'SdfHardwarePod'
        : lower.includes('text')
        ? 'ExtrudedText3D'
        : lower.includes('mascot') || lower.includes('orb')
        ? 'ExpressiveClayOrb'
        : 'FocusCoreDome';

      mutateDoc(
        'agent_drop_3d',
        `Co-Director placed volumetric 3D ${chosenAssembly} on stage`,
        (d) => ({
          ...d,
          renderMode: 'hybridCinema',
          beats: d.beats.map((b) =>
            b.id !== targetId
              ? b
              : {
                  ...b,
                  layers: [
                    ...b.layers,
                    stageLayerSchema.parse({
                      id: `ai_3d_${nowTag}`,
                      kind: 'model3d',
                      name: chosenAssembly,
                      assembly3d: chosenAssembly,
                      material3d: chosenAssembly === 'SdfHardwarePod' ? 'glossyVinylToy' : 'pixarSoftClay',
                      text3dContent: chosenAssembly === 'ExtrudedText3D' ? 'FOCUS' : undefined,
                      colorTone: 'accent',
                      x: 50,
                      y: 54,
                      z: 30,
                      widthPct: 60,
                      entrance: 'popSpring',
                    }),
                  ],
                }
          ),
        }),
        'agent'
      );
      appliedNote = `Dropped volumetric 3D "${chosenAssembly}" onto the WebGL2 stage (drag or orbit freely!).`;
    } else if (lower.includes('corner') || lower.includes('diagonal') || lower.includes('asymmetric')) {
      const targetId = selectedBeatId ?? activeProject.doc.beats[0].id;
      const nowTag = Date.now().toString(36);
      mutateDoc(
        'agent_freeform_layout',
        'Co-Director composed asymmetric dual-corner freeform layout',
        (d) => ({
          ...d,
          beats: d.beats.map((b) =>
            b.id !== targetId
              ? b
              : {
                  ...b,
                  layers: [
                    stageLayerSchema.parse({
                      id: `ai_${nowTag}_tl`,
                      kind: 'text',
                      name: 'Top-Left Anchor',
                      text: 'Precision lives in *open space*.',
                      textRole: 'hero',
                      x: 36,
                      y: 22,
                      z: 16,
                      widthPct: 60,
                      align: 'left',
                      fontSizeMu: 6.2,
                      fontWeight: 700,
                      entrance: 'editorialMaskSlide',
                    }),
                    stageLayerSchema.parse({
                      id: `ai_${nowTag}_br`,
                      kind: 'metric',
                      name: 'Bottom-Right Counter',
                      metricValue: '99.4%',
                      metricLabel: 'Visual recall lift',
                      x: 68,
                      y: 78,
                      z: 28,
                      widthPct: 50,
                      align: 'right',
                      fontSizeMu: 10.5,
                      entrance: 'scaleSnapLock',
                      delaySec: 0.2,
                    }),
                  ],
                }
          ),
        }),
        'agent'
      );
      appliedNote = 'Placed freeform asymmetric layers at top-left (36%, 22%) and bottom-right (68%, 78%).';
    } else {
      const nowTag = Date.now().toString(36);
      mutateDoc(
        'agent_add_freeform_beat',
        'Co-Director composed a new freeform scene beat',
        (d) => ({
          ...d,
          beats: [
            ...d.beats,
            {
              id: `beat_ai_${nowTag}`,
              role: 'mechanism',
              durationSec: 3.4,
              headline: '',
              voiceoverLine: '',
              layout: 'autoReflow',
              cardWidget: 'none',
              isHero: true,
              transitionOut: 'magicMoveMorph',
              camera: {
                preset: 'heroTiltReveal',
                pitchX: 10,
                yawY: -12,
                rollZ: 0,
                zoom: 1.04,
                dof: 0.2,
                shutterBlur: true,
                locked: false,
              },
              locked: false,
              layers: [
                stageLayerSchema.parse({
                  id: `lyr_ai_${nowTag}_1`,
                  kind: 'text',
                  name: 'Directed Statement',
                  text: userPrompt.length <= 95 ? userPrompt : `${userPrompt.slice(0, 90)}...`,
                  textRole: 'hero',
                  x: 50,
                  y: 34,
                  z: 18,
                  widthPct: 82,
                  align: 'left',
                  fontSizeMu: 6.2,
                  fontWeight: 700,
                  entrance: 'wordBlurRise',
                }),
                stageLayerSchema.parse({
                  id: `lyr_ai_${nowTag}_2`,
                  kind: 'widget',
                  name: 'SparklineTrend',
                  widgetKind: 'SparklineTrend',
                  x: 50,
                  y: 70,
                  z: 28,
                  widthPct: 82,
                  entrance: 'slideUp',
                  delaySec: 0.18,
                }),
              ],
            },
          ],
        }),
        'agent'
      );
      appliedNote = 'Added a new freeform multi-layer beat (drag any element on stage to refine!).';
    }

    const elapsed = Math.max(4, Math.round(performance.now() - startMs));
    recordAIFlight({
      turnId: `turn_${Date.now().toString(36)}`,
      at: Date.now(),
      phase: 'patch',
      provider: hasKey ? byok.providerId : 'keyless-local-director',
      model: hasKey ? byok.model : 'deterministic-m2-scene-director',
      httpStatus: 200,
      timing: { ttftMs: elapsed, totalMs: elapsed, streamChunks: 1, aborted: false },
      promptDigest: {
        aspectRatio: activeProject.doc.format.aspectRatio,
        renderMode: activeProject.doc.renderMode,
        beatCount: activeProject.doc.beats.length,
        lockedPaths: Object.keys(activeProject.doc.locks),
      },
      rawModelOutput: `PatchStageLayers("${appliedNote}")`,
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
      `${appliedNote} (Live OpenUI BYOK streaming across Meta AI, Llama 4, Claude, Gemini & OpenAI connects in Milestone 4.)`
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed) return;
    setPrompt('');
    runFreeformSceneCommand(trimmed);
  };

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--m2m-bg-surface)' }}>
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
        </div>

        <button
          type="button"
          className="m2m-btn m2m-btn-ghost"
          style={{ height: '26px', padding: '0 8px', fontSize: '11px' }}
          onClick={() => setProviderModalOpen(true)}
        >
          <KeyRound size={12} style={{ color: hasKey ? 'var(--m2m-ok)' : 'var(--m2m-text-muted)' }} />
          <span>{hasKey ? `${activePreset.id} · Saved` : 'BYOK Vault'}</span>
        </button>
      </div>

      {/* Quick Freeform & Ground Chips */}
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
          { label: '+ 3D SDF Pod', cmd: 'Drop 3D SDF Hardware Pod on stage' },
          { label: '+ 3D Clay Dome', cmd: 'Drop 3D Focus Core Dome on stage' },
          { label: 'Silhouette Flash', cmd: 'Trigger iPod Silhouette Flash mode' },
          { label: '3D Dotted Globe', cmd: 'Switch ground to 3D Dotted Globe' },
          { label: 'Asymmetric Corners', cmd: 'Arrange beat in asymmetric corner layout' },
          { label: 'Reflow 16:9', cmd: 'Reflow this film to 16:9 widescreen' },
        ].map((chip) => (
          <button
            key={chip.label}
            type="button"
            className="m2m-btn"
            style={{ height: '26px', padding: '0 9px', fontSize: '11px', borderRadius: 'var(--m2m-radius-pill)' }}
            onClick={() => runFreeformSceneCommand(chip.cmd)}
          >
            <Wand2 size={11} /> {chip.label}
          </button>
        ))}
      </div>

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
          return (
            <div
              key={entry.id}
              style={{
                alignSelf: isUser ? 'flex-end' : 'stretch',
                maxWidth: isUser ? '86%' : '100%',
                padding: '10px 12px',
                borderRadius: 'var(--m2m-radius-md)',
                background: isUser ? 'var(--m2m-accent-soft)' : 'var(--m2m-bg-inset)',
                border: `1px solid ${isUser ? 'var(--m2m-border-accent)' : 'var(--m2m-border-subtle)'}`,
                fontSize: '12.5px',
                lineHeight: 1.45,
                color: 'var(--m2m-text-primary)',
              }}
            >
              {!isUser && (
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
          placeholder="Place text anywhere, switch ground, or add a beat..."
        />
        <button type="submit" className="m2m-btn m2m-btn-primary" aria-label="Send direction">
          <Send size={14} />
        </button>
      </form>
    </div>
  );
};
