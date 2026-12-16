import React, { createContext, useContext, useState } from 'react';
import {
  Renderer,
  createLibrary,
  defineComponent,
  generateSystemPrompt,
  useIsStreaming,
  useTriggerAction,
} from '@openuidev/react-lang';
import {
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Film,
  Mic,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { z } from 'zod/v4';
import type { QAReport } from '../ops/lintMotionDoc';
import type { AspectRatio, RenderMode } from '../types/motionDoc';

/* ==========================================================================
   Card Status Context (collapses approved Storyboard cards into crisp receipts!)
   ========================================================================== */

export interface RailCardRuntimeContextValue {
  cardState?: 'pending' | 'approved' | 'notes_requested' | 'completed';
}

export const RailCardRuntimeContext = createContext<RailCardRuntimeContextValue>({
  cardState: 'pending',
});

/* ==========================================================================
   1. Interactive OpenUI Chat Rail Components (`@openuidev/react-lang`)
   ========================================================================== */

export const BeatRowComp = defineComponent({
  name: 'BeatRow',
  description:
    'One numbered shot (1..128). Include narrative role, durationSec (1..30), meaningful copy/narration, whatMovesAndCamera (specific original editable construction, composition and choreography), and an implementable transition. Do not name a stock object as a substitute for the requested concept.',
  props: z.object({
    shotNumber: z.number().int().min(1).max(128),
    role: z.enum(['hook', 'premise', 'mechanism', 'rule', 'consequence', 'cta']),
    durationSec: z.number().min(1).max(30),
    headline: z.string(),
    voiceoverLine: z.string(),
    whatMovesAndCamera: z.string(),
    morphToNext: z.string().optional(),
    plateId: z.string().optional(),
    colorMode: z.enum(['dark', 'light', 'accent']).optional(),
    componentRefs: z.array(z.string()).max(3).optional(),
    componentSlots: z.record(z.string(), z.record(z.string(), z.string())).optional(),
    heroMedium: z.enum(['3d-primitive', '3d-swarm', '3d-group', 'widget', 'metric', 'vector-schematic', 'interactive-ui', 'kinetic-type']).optional(),
    morphAnchors: z.array(z.string()).max(12).optional(),
    estimatedVoSec: z.number().optional(),
  }),
  component: ({ props }) => (
    <div
      style={{
        padding: '9px 10px',
        borderRadius: 'var(--m2m-radius-sm)',
        background: 'var(--m2m-bg-surface)',
        border: '1px solid var(--m2m-border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: '5px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
        }}
      >
        <span className="m2m-mono" style={{ fontSize: 'var(--m2m-font-sm)', fontWeight: 700, color: 'var(--m2m-text-brand)' }}>
          SHOT {String(props.shotNumber).padStart(2, '0')} · {props.role.toUpperCase()}
        </span>
        <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>
          {Number(props.durationSec || 3).toFixed(1)}s
        </span>
      </div>

      <div style={{ fontSize: 'var(--m2m-font-base)', fontWeight: 700, color: 'var(--m2m-text-primary)', lineHeight: 1.35 }}>
        {props.headline}
      </div>

      {props.voiceoverLine && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '5px',
            fontSize: '11px',
            color: 'var(--m2m-accent-2)',
            lineHeight: 1.35,
          }}
        >
          <Mic size={11} style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>
            <strong>VO:</strong> &ldquo;{props.voiceoverLine}&rdquo;
          </span>
        </div>
      )}

      {props.whatMovesAndCamera && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '5px',
            fontSize: '11px',
            color: 'var(--m2m-warn)',
            lineHeight: 1.35,
          }}
        >
          <Camera size={11} style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>
            <strong>Move &amp; Cam:</strong> {props.whatMovesAndCamera}
          </span>
        </div>
      )}

      {props.morphToNext && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '5px',
            fontSize: 'var(--m2m-font-sm)',
            color: 'var(--m2m-ok)',
            lineHeight: 1.35,
          }}
        >
          <ArrowRight size={11} style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>
            <strong>Morph -&gt; Next:</strong> {props.morphToNext}
          </span>
        </div>
      )}
    </div>
  ),
});

export const StoryboardBlueprintComp = defineComponent({
  name: 'StoryboardBlueprint',
  description:
    'Mandatory Pre-Build Numbered Storyboard Gate — this IS the Implementation Plan draft. Presents timed shots for owner approval (approve / reject / revise / overwrite) before any stage compilation. Nothing builds from an unapproved blueprint.',
  props: z.object({
    title: z.string(),
    aspectRatio: z.string(),
    renderMode: z.string(),
    totalSeconds: z.number(),
    shots: z.array(BeatRowComp.ref),
    // Optional plan fields come AFTER shots: OpenUI Lang maps positional
    // arguments in schema order, and existing programs pass shots fifth.
    promise: z.string().optional().describe('One sentence: what this film promises the viewer.'),
    soundPlan: z.string().optional().describe('Intentional sound direction: voice casting, music direction, or deliberate silence.'),
    threeDMode: z.enum(['auto', '2d-only', '3d-featured']).optional().describe('Optional film preference; auto is subject-led, 2d-only forbids 3D, 3d-featured prefers relevant 3D.'),
  }),
  component: ({ props, renderNode }) => {
    const triggerAction = useTriggerAction();
    const isStreaming = useIsStreaming();
    const { cardState } = useContext(RailCardRuntimeContext);
    const isApproved = cardState === 'approved';
    const [expandedAfterApprove, setExpandedAfterApprove] = useState(false);
    const [showNotesBox, setShowNotesBox] = useState(false);
    const [revisionNote, setRevisionNote] = useState('');

    const shotList = Array.isArray(props.shots) ? props.shots : [];
    const computedTotal =
      shotList.reduce((acc, s) => acc + Number(s?.props?.durationSec || 3), 0) ||
      Number(props.totalSeconds || 18);

    const buildSummaryText = () =>
      shotList
        .map((s, idx) => {
          const sp = s.props;
          return `Shot ${sp.shotNumber ?? idx + 1} (${sp.role}, ${sp.durationSec}s): Headline="${sp.headline}" | VO="${sp.voiceoverLine}" | Move/Cam="${sp.whatMovesAndCamera}" | Morph="${sp.morphToNext ?? 'blurCrossfade'}"`;
        })
        .join('\n');

    // Compact receipt once approved (Museware Law #10)
    if (isApproved && !expandedAfterApprove) {
      return (
        <div
          style={{
            padding: '9px 11px',
            borderRadius: 'var(--m2m-radius-md)',
            background: 'var(--m2m-bg-surface)',
            border: '1px solid var(--m2m-border-accent)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
            <CheckCircle2 size={14} style={{ color: 'var(--m2m-ok)', flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  color: 'var(--m2m-text-primary)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                Approved Storyboard · {props.title}
              </div>
              <div className="m2m-mono" style={{ fontSize: 'var(--m2m-font-sm)', color: 'var(--m2m-text-muted)' }}>
                {shotList.length} shots · {computedTotal.toFixed(1)}s · {props.aspectRatio} · {props.renderMode}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ height: '24px', padding: '0 7px', fontSize: 'var(--m2m-font-sm)' }}
            onClick={() => setExpandedAfterApprove(true)}
          >
            <ChevronDown size={12} /> View
          </button>
        </div>
      );
    }

    return (
      <div
        style={{
          padding: '11px',
          borderRadius: 'var(--m2m-radius-md)',
          background: 'var(--m2m-bg-elevated)',
          border: '1px solid var(--m2m-border-accent)',
          display: 'flex',
          flexDirection: 'column',
          gap: '9px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Film size={14} style={{ color: 'var(--m2m-text-brand)' }} />
            <span style={{ fontSize: 'var(--m2m-font-base)', fontWeight: 700, color: 'var(--m2m-text-primary)' }}>
              {props.title || 'Storyboard Blueprint'}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
            <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>
              {props.aspectRatio}
            </span>
            <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>
              {props.renderMode}
            </span>
            <span className="m2m-badge m2m-mono" style={{ fontSize: '10px', color: 'var(--m2m-ok)' }}>
              {shotList.length} shots · {computedTotal.toFixed(1)}s
            </span>
            {isApproved && (
              <button
                type="button"
                className="m2m-icon-btn"
                style={{ width: '22px', height: '22px' }}
                onClick={() => setExpandedAfterApprove(false)}
                title="Collapse Storyboard Receipt"
              >
                <ChevronUp size={12} />
              </button>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {shotList.map((shot, idx) => (
            <React.Fragment key={idx}>{renderNode(shot)}</React.Fragment>
          ))}
        </div>

        {!isApproved && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', paddingTop: '4px' }}>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="m2m-btn m2m-btn-primary"
                disabled={isStreaming || shotList.length === 0}
                style={{ flex: 1, fontSize: '12px' }}
                onClick={() =>
                  void triggerAction('Approve & Build Stage', undefined, {
                    type: 'approve_storyboard',
                    params: {
                      title: props.title,
                      aspectRatio: props.aspectRatio,
                      renderMode: props.renderMode,
                      totalSeconds: computedTotal,
                      shotsSummary: buildSummaryText(),
                      shots: shotList.map((s) => s.props),
                    },
                  })
                }
              >
                <Check size={13} />
                <span>{isStreaming ? 'Streaming Storyboard...' : 'Approve & Build Stage'}</span>
              </button>

              <button
                type="button"
                className="m2m-btn"
                disabled={isStreaming}
                style={{ fontSize: 'var(--m2m-font-md)' }}
                onClick={() => setShowNotesBox((v) => !v)}
              >
                <Wand2 size={12} /> Revise
              </button>
            </div>

            {showNotesBox && (
              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  className="m2m-input"
                  value={revisionNote}
                  onChange={(e) => setRevisionNote(e.target.value)}
                  placeholder="Describe the intended subject, construction or pacing change..."
                />
                <button
                  type="button"
                  className="m2m-btn m2m-btn-primary"
                  disabled={!revisionNote.trim()}
                  onClick={() => {
                    const note = revisionNote.trim();
                    if (!note) return;
                    setRevisionNote('');
                    setShowNotesBox(false);
                    void triggerAction(`Revise Storyboard: ${note}`, undefined, {
                      type: 'revise_storyboard',
                      params: {
                        note,
                        previousSummary: buildSummaryText(),
                      },
                    });
                  }}
                >
                  Apply
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  },
});

export const DirectionOptionComp = defineComponent({
  name: 'DirectionOption',
  description:
    'One clickable art-direction option inside DirectionPicker (renderMode, stageMood, typeArchetype, pitch).',
  props: z.object({
    id: z.string(),
    label: z.string(),
    renderMode: z.string(),
    stageMood: z.string(),
    typeArchetype: z.string(),
    pitch: z.string(),
  }),
  component: ({ props }) => {
    const triggerAction = useTriggerAction();
    return (
      <button
        type="button"
        onClick={() =>
          void triggerAction(`Selected direction: ${props.label}`, undefined, {
            type: 'pick_direction',
            params: { ...props },
          })
        }
        style={{
          textAlign: 'left',
          padding: '8px 10px',
          borderRadius: 'var(--m2m-radius-sm)',
          background: 'var(--m2m-bg-surface)',
          border: '1px solid var(--m2m-border-subtle)',
          color: 'var(--m2m-text-primary)',
          cursor: 'pointer',
          display: 'flex',
          flexDirection: 'column',
          gap: '3px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '12px', fontWeight: 700 }}>{props.label}</span>
          <span className="m2m-badge m2m-mono" style={{ fontSize: 'var(--m2m-font-xs)' }}>
            {props.renderMode} · {props.stageMood}
          </span>
        </div>
        <div style={{ fontSize: '11px', color: 'var(--m2m-text-secondary)', lineHeight: 1.35 }}>
          {props.pitch}
        </div>
      </button>
    );
  },
});

export const DirectionPickerComp = defineComponent({
  name: 'DirectionPicker',
  description: 'Interactive art-direction selector presenting 2-3 curated visual + sound pairings.',
  props: z.object({
    promptSummary: z.string(),
    options: z.array(DirectionOptionComp.ref),
  }),
  component: ({ props, renderNode }) => (
    <div
      style={{
        padding: '10px',
        borderRadius: 'var(--m2m-radius-md)',
        background: 'var(--m2m-bg-elevated)',
        border: '1px solid var(--m2m-border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: '7px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700 }}>
        <Sparkles size={13} style={{ color: 'var(--m2m-accent-2)' }} />
        <span>{props.promptSummary || 'Choose Visual Direction'}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {(props.options ?? []).map((opt, idx) => (
          <React.Fragment key={idx}>{renderNode(opt)}</React.Fragment>
        ))}
      </div>
    </div>
  ),
});

export const ChoicePillComp = defineComponent({
  name: 'ChoicePill',
  description: 'Clickable answer pill inside ClarifyChoice.',
  props: z.object({
    label: z.string(),
    promptText: z.string(),
  }),
  component: ({ props }) => {
    const triggerAction = useTriggerAction();
    return (
      <button
        type="button"
        className="m2m-btn"
        style={{ height: '27px', padding: '0 10px', fontSize: 'var(--m2m-font-md)', borderRadius: 'var(--m2m-radius-pill)' }}
        onClick={() =>
          void triggerAction(props.label, undefined, {
            type: 'clarify_answer',
            params: { label: props.label, promptText: props.promptText },
          })
        }
      >
        {props.label}
      </button>
    );
  },
});

export const ClarifyChoiceComp = defineComponent({
  name: 'ClarifyChoice',
  description: 'Single crisp clarifying question card with 2-4 clickable ChoicePill options.',
  props: z.object({
    question: z.string(),
    choices: z.array(ChoicePillComp.ref),
  }),
  component: ({ props, renderNode }) => (
    <div
      style={{
        padding: '10px',
        borderRadius: 'var(--m2m-radius-md)',
        background: 'var(--m2m-bg-elevated)',
        border: '1px solid var(--m2m-border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      }}
    >
      <div style={{ fontSize: 'var(--m2m-font-base)', fontWeight: 600, color: 'var(--m2m-text-primary)' }}>
        {props.question}
      </div>
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        {(props.choices ?? []).map((c, idx) => (
          <React.Fragment key={idx}>{renderNode(c)}</React.Fragment>
        ))}
      </div>
    </div>
  ),
});

export const QACheckRowComp = defineComponent({
  name: 'QACheckRow',
  description: 'Single QA check receipt item ("pass"|"healed"|"warn").',
  props: z.object({
    status: z.string(),
    message: z.string(),
  }),
  component: ({ props }) => {
    const color =
      props.status === 'pass'
        ? 'var(--m2m-ok)'
        : props.status === 'healed'
        ? 'var(--m2m-accent-2)'
        : 'var(--m2m-warn)';
    return (
      <div style={{ display: 'flex', gap: '6px', alignItems: 'flex-start', fontSize: '11px', lineHeight: 1.35 }}>
        <span className="m2m-mono" style={{ color, fontWeight: 700, flexShrink: 0 }}>
          {props.status === 'pass' ? 'PASS' : props.status === 'healed' ? 'HEAL' : 'WARN'}
        </span>
        <span style={{ color: 'var(--m2m-text-secondary)' }}>{props.message}</span>
      </div>
    );
  },
});

export const QAReportCardComp = defineComponent({
  name: 'QAReportCard',
  description: 'Post-build QA verification receipt card showing score, duration, OpenUI parse count, and auto-heals.',
  props: z.object({
    score: z.number(),
    totalSeconds: z.number(),
    summary: z.string(),
    checks: z.array(QACheckRowComp.ref),
  }),
  component: ({ props, renderNode }) => (
    <div
      style={{
        padding: '10px',
        borderRadius: 'var(--m2m-radius-md)',
        background: 'var(--m2m-bg-surface)',
        border: '1px solid var(--m2m-border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: '7px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
        <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--m2m-text-primary)' }}>
          {props.summary}
        </span>
        <span
          className="m2m-badge m2m-mono"
          style={{
            color: Number(props.score) >= 92 ? 'var(--m2m-ok)' : 'var(--m2m-warn)',
            fontSize: 'var(--m2m-font-sm)',
          }}
        >
          QA {props.score}/100 · {Number(props.totalSeconds || 0).toFixed(1)}s
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        {(props.checks ?? []).map((chk, idx) => (
          <React.Fragment key={idx}>{renderNode(chk)}</React.Fragment>
        ))}
      </div>
    </div>
  ),
});

export const chatRailLibrary = createLibrary({
  id: 'm2m-chat-rail',
  components: [
    StoryboardBlueprintComp,
    BeatRowComp,
    DirectionPickerComp,
    DirectionOptionComp,
    ClarifyChoiceComp,
    ChoicePillComp,
    QAReportCardComp,
    QACheckRowComp,
  ],
});

/* ==========================================================================
   2. OpenUI Rail Card Renderer Wrapper + Storyboard Prompt & Receipt Builders
   ========================================================================== */

export const OpenUIRailCardRenderer: React.FC<{
  openUiCode: string;
  isStreaming?: boolean;
  cardState?: 'pending' | 'approved' | 'notes_requested' | 'completed';
  onAction?: (event: { type: string; params: Record<string, unknown>; humanFriendlyMessage: string }) => void;
}> = ({ openUiCode, isStreaming = false, cardState = 'pending', onAction }) => (
  <RailCardRuntimeContext.Provider value={{ cardState }}>
    <Renderer
      response={openUiCode}
      library={chatRailLibrary}
      isStreaming={isStreaming}
      publishObservability={false}
      onAction={(evt) => {
        onAction?.({
          type: String(evt.type),
          params: (evt.params ?? {}) as Record<string, unknown>,
          humanFriendlyMessage: evt.humanFriendlyMessage,
        });
      }}
    />
  </RailCardRuntimeContext.Provider>
);

export function buildStoryboardSystemPrompt(opts: {
  aspectRatio: AspectRatio;
  renderMode: RenderMode;
  previousSummary?: string;
  durationDirective?: string;
  skillPack?: string;
}): string {
  const base = generateSystemPrompt({
    library: chatRailLibrary.toSpec(),
    promptOptions: {
      editMode: false,
      inlineMode: false,
      toolCalls: false,
      bindings: false,
      builtinFunctions: false,
      preamble:
        'You are the M2M Studio Creative Director. Output ONLY pure OpenUI Lang defining `root = StoryboardBlueprint(...)` FIRST on line 1, followed by each `BeatRow(...)` shot. No prose outside OpenUI Lang.',
      additionalRules: [
        `Default aspectRatio="${opts.aspectRatio}" and renderMode="${opts.renderMode}" unless user prompt specifies otherwise. If the user asks for a specific duration (e.g. "60 seconds" -> 13-15 BeatRow shots at 4.0-4.6s each totaling ~60.0s; "30s" -> 8-9 shots at ~3.5s each), you MUST generate enough shots so their durations sum to the user's requested duration! NEVER write meta-commentary about beat durations — tell the actual story across all shots!`,
        'Number BeatRow shotNumber consecutively from 1 in the exact order of the StoryboardBlueprint shots array; never repeat or skip a number.',
        'Develop a subject-specific visual idea and explain how it is constructed with editable vector geometry, typography, layout and user assets. Cohesion is intentional, not a fixed universal metaphor or layout.',
        'Choose pacing, copy, palette, composition and sound to serve the story. Preserve actual user branding. Silence and text-free visual beats are valid. Foreground 3D is limited to schema-bounded procedural primitives, validated registered decals, deterministic voxel swarms, supported rigs, and user GLBs that are actually available.',
        'Use plateId, colorMode (dark|light|accent), componentRefs (exact Skill IDs, max 3), heroMedium (3d-primitive|3d-swarm|3d-group|widget|metric|vector-schematic|interactive-ui|kinetic-type), morphAnchors and estimatedVoSec on each row when a Skill is active. Preserve exact component IDs and slot names. Subject-Fit Rule: 2d forbids 3D; 2d+3d is subject-led (0% 3D is fully valid); 3d expects relevant 3D heroes across most beats. Declare a 3d-* medium only when a concrete topic-relevant object directly serves the narration; never stamp abstract Skill samples onto software/conceptual/business beats. 3D Mode auto is subject-led, 2d-only forbids it, 3d-featured prefers relevant 3D without inventing props. Use explicit components/plates when useful; never fill slots with sample placeholders. Do not repeat consecutive centered plates. For data/API/telemetry use a metric and a real widget when useful, never invent statistics. Follow ~60/30/10 primary/inverse/accent polarity across beats, never dual grounds in one frame.',
        'BeatRow voiceoverLine is spoken narration only. If the sound plan is music-only or silent, leave voiceoverLine empty and say so in soundPlan; never put "music only", "no voiceover", "on-screen text:" or any production direction in the narration field.',
        'Complete every requested shot and duration constraint. Do not invent statistics, promise unsupported mesh/path morphs, or claim a storyboard was applied to the canvas.',
        'Reference video: only claim observations visible in an attached image/contact sheet. If image input is unavailable, direct the owner to a vision model in BYOK Vault; never invent a visual clone or silently substitute a text-only plan.',
      ],
      examples: [],
    },
  });

  const sections = [base];
  if (opts.skillPack) sections.push(`\n## ACTIVE TASTE SKILL LOCK\n${opts.skillPack}`);
  if (opts.durationDirective) {
    sections.push(`\n## Mandatory Target Duration Contract\n${opts.durationDirective}`);
  }
  if (opts.previousSummary) {
    sections.push(`\n## Previous Storyboard to Revise\n${opts.previousSummary}`);
  }
  return sections.join('\n');
}

export function buildQAReportOpenUICode(opts: {
  qa: QAReport;
  validStatements: number;
  autoHealed: string[];
  rejectedOps: string[];
}): string {
  const rows: string[] = [];
  let idx = 1;

  rows.push(
    `r${idx} = QACheckRow("pass", ${JSON.stringify(
      `Compiled ${opts.validStatements} OpenUI Lang statements transactionally.`
    )})`
  );
  idx++;

  for (const healed of opts.autoHealed.slice(0, 4)) {
    rows.push(`r${idx} = QACheckRow("healed", ${JSON.stringify(healed)})`);
    idx++;
  }

  for (const rej of opts.rejectedOps.slice(0, 3)) {
    rows.push(`r${idx} = QACheckRow("warn", ${JSON.stringify(rej)})`);
    idx++;
  }

  for (const chk of opts.qa.checks.slice(0, 3)) {
    rows.push(
      `r${idx} = QACheckRow(${JSON.stringify(chk.severity === 'pass' ? 'pass' : 'warn')}, ${JSON.stringify(
        chk.message
      )})`
    );
    idx++;
  }

  const refs = Array.from({ length: idx - 1 }, (_, i) => `r${i + 1}`).join(', ');
  return [
    ...rows,
    `root = QAReportCard(${opts.qa.score}, ${opts.qa.totalDurationSec}, "Technical Checks - Visual Quality Not Certified", [${refs}])`,
  ].join('\n');
}
