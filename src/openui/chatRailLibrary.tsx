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
import type { AspectRatio, MotionDoc, RenderMode } from '../types/motionDoc';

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
    'One numbered shot in StoryboardBlueprint. Include shotNumber (1..10), role ("hook"|"premise"|"mechanism"|"rule"|"consequence"|"cta"), durationSec (2.4..4.5), headline, voiceoverLine (spoken narration ~2.2 words/sec), whatMovesAndCamera (3D/UI choreography + camera angle), and morphToNext (how this shot shape-morphs into the next shot).',
  props: z.object({
    shotNumber: z.number(),
    role: z.string(),
    durationSec: z.number(),
    headline: z.string(),
    voiceoverLine: z.string(),
    whatMovesAndCamera: z.string(),
    morphToNext: z.string().optional(),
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
        <span className="m2m-mono" style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--m2m-text-brand)' }}>
          SHOT {String(props.shotNumber).padStart(2, '0')} · {props.role.toUpperCase()}
        </span>
        <span className="m2m-badge m2m-mono" style={{ fontSize: '10px' }}>
          {Number(props.durationSec || 3).toFixed(1)}s
        </span>
      </div>

      <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--m2m-text-primary)', lineHeight: 1.35 }}>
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
            fontSize: '10.5px',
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
    'Mandatory Pre-Build Numbered Storyboard Gate. Presents 4-9 timed shots for user approval before heavy stage compilation.',
  props: z.object({
    title: z.string(),
    aspectRatio: z.string(),
    renderMode: z.string(),
    totalSeconds: z.number(),
    shots: z.array(BeatRowComp.ref),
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
              <div className="m2m-mono" style={{ fontSize: '10.5px', color: 'var(--m2m-text-muted)' }}>
                {shotList.length} shots · {computedTotal.toFixed(1)}s · {props.aspectRatio} · {props.renderMode}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="m2m-btn m2m-btn-ghost"
            style={{ height: '24px', padding: '0 7px', fontSize: '10.5px' }}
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
            <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--m2m-text-primary)' }}>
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
                style={{ fontSize: '11.5px' }}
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
                  placeholder="e.g. Make Shot 3 a 3D Domino Chain & tighten to 5 shots..."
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
          <span className="m2m-badge m2m-mono" style={{ fontSize: '9.5px' }}>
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
        style={{ height: '27px', padding: '0 10px', fontSize: '11.5px', borderRadius: 'var(--m2m-radius-pill)' }}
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
      <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--m2m-text-primary)' }}>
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
            fontSize: '10.5px',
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
        'You are the M2M Studio Creative Director. Output ONLY pure OpenUI Lang defining `root = StoryboardBlueprint(...)` with 5-9 `BeatRow(...)` shots. No prose outside OpenUI Lang.',
      additionalRules: [
        `Default aspectRatio="${opts.aspectRatio}" and renderMode="${opts.renderMode}" unless user prompt specifies otherwise (e.g. "3D Pixar" -> "3dTactileClay" or "hybridCinema"; "30s" -> 8-9 beats averaging ~3.3s each, NEVER slow 6s slides!).`,
        'Cast ONE cohesive hero visual metaphor that evolves across the shots (object permanence) rather than unrelated clip-art nouns.',
        'Every BeatRow must specify: (1) crisp punchy headline with *accent* word, (2) spoken voiceoverLine (~2.2 words/sec), (3) whatMovesAndCamera (specific widget/3D assembly + camera preset), and (4) morphToNext (how Shot k transforms into Shot k+1).',
        'Never invent fake statistics or M2M Studio self-promo copy.',
      ],
      examples: [
        [
          's1 = BeatRow(1, "hook", 3.0, "Context switching steals *23 minutes*.", "Every single notification steals twenty-three minutes of deep focus.", "FocusCoreDome levitates on obsidian stage; heroTiltReveal 1.04x", "floodShapeMorph into domino chain")',
          's2 = BeatRow(2, "mechanism", 3.4, "One ping triggers a *chain reaction*.", "One tiny interruption topples your entire mental stack.", "ClayDominoChain topples left-to-right; isometricLeft 1.12x", "magicMoveMorph to glass shield")',
          's3 = BeatRow(3, "rule", 3.2, "Batch checks into *two windows*.", "Batch messages into two intentional windows each day.", "ToggleChoice flips ON with crisp settle; gentleDrift", "blurCrossfade to clean CTA")',
          's4 = BeatRow(4, "cta", 2.8, "Guard your *first 90 minutes*.", "", "Clean centered end card; frontClean locked 0 deg", "End hold")',
          'root = StoryboardBlueprint("Why Multitasking Breaks Deep Work", "9:16", "hybridCinema", 12.4, [s1, s2, s3, s4])',
        ].join('\n'),
      ],
    },
  });

  if (opts.previousSummary) {
    return `${base}\n\n## Previous Storyboard to Revise\n${opts.previousSummary}`;
  }
  return base;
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
    `root = QAReportCard(${opts.qa.score}, ${opts.qa.totalDurationSec}, "Stage Compiled & Verified", [${refs}])`,
  ].join('\n');
}

/* ==========================================================================
   3. Keyless Local OpenUI Storyboard & Stage Synthesizer (100% Real OpenUI Lang!)
   ========================================================================== */

export function synthesizeOfflineStoryboardOpenUI(
  userPrompt: string,
  doc: MotionDoc,
  revisionNote?: string
): string {
  const combined = `${userPrompt} ${revisionNote ?? ''}`.trim();
  const lower = combined.toLowerCase();

  const wants3D =
    lower.includes('3d') ||
    lower.includes('pixar') ||
    lower.includes('clay') ||
    lower.includes('sdf') ||
    lower.includes('hardware') ||
    doc.renderMode === '3dTactileClay' ||
    doc.renderMode === 'hybridCinema';

  const renderMode: RenderMode = wants3D ? 'hybridCinema' : doc.renderMode;
  const aspect: AspectRatio = lower.includes('16:9') || lower.includes('widescreen')
    ? '16:9'
    : lower.includes('1:1') || lower.includes('square')
    ? '1:1'
    : doc.format.aspectRatio;

  // Detect explicit duration limit (e.g. "30-second", "30s") -> add more ~3.3s beats, NEVER stretch to 6s!
  const secMatch = lower.match(/\b(\d{2})\s*(?:-\s*)?(?:sec|second|s)\b/);
  const targetSec = secMatch ? Math.max(12, Math.min(45, parseInt(secMatch[1], 10))) : 16.5;
  const shotCount = targetSec >= 26 ? 8 : targetSec >= 20 ? 6 : 5;

  const cleanTopic = userPrompt
    .replace(/^(create|make|build|generate|i want|a|an)\s+/gi, '')
    .replace(/\.$/, '')
    .trim()
    .slice(0, 56) || doc.title;

  const title = cleanTopic.charAt(0).toUpperCase() + cleanTopic.slice(1);

  const templates = [
    {
      role: 'hook',
      dur: 3.0,
      headline: `Why *${title.split(' ').slice(0, 3).join(' ')}* changes everything`,
      vo: `Here is what most teams miss about ${cleanTopic.toLowerCase()}.`,
      move: wants3D
        ? 'FocusCoreDome levitates under studio rim light · heroTiltReveal 1.05x'
        : 'Bold kinetic hero statement · wordBlurRise + gentleDrift',
      morph: 'floodShapeMorph into core premise',
    },
    {
      role: 'premise',
      dur: 3.2,
      headline: 'Speed without *clarity* creates friction.',
      vo: 'Moving fast without structural clarity only multiplies hidden friction.',
      move: wants3D
        ? 'ClayDominoChain begins sequential lean · isometricLeft 1.1x'
        : 'DualRailEasing compares chaotic vs intentional pacing · isometricLeft',
      morph: 'magicMoveMorph into mechanism card',
    },
    {
      role: 'mechanism',
      dur: 3.5,
      headline: 'Track how attention *compounds* step by step.',
      vo: 'Watch how deliberate structure compounds focus across every step.',
      move: 'SparklineTrend draws smooth curve with live delta · gentleDrift',
      morph: 'whipPanDirectional to practical rule',
    },
    {
      role: 'consequence',
      dur: 3.2,
      headline: 'Fragmented workflows ~bleed momentum~.',
      vo: 'Fragmented handoffs quietly drain momentum before results land.',
      move: wants3D
        ? 'BouncingMarblesScatter disperses across studio floor · dutchEditorial'
        : 'JitterGrid highlights unstable handoffs · dutchEditorial',
      morph: 'irisOriginReveal into clean rule',
    },
    {
      role: 'rule',
      dur: 3.3,
      headline: 'Lock *one system* from brief to delivery.',
      vo: 'Anchor one unified system from initial brief straight to final delivery.',
      move: wants3D
        ? 'SdfHardwarePod locks into crisp studio lighting · isometricRight'
        : 'ProcessFlow connects 3 deterministic stages · topDownTabletop',
      morph: 'softScaleThrough to end signoff',
    },
    {
      role: 'mechanism',
      dur: 3.2,
      headline: 'Every revision stays *non-destructive*.',
      vo: 'Every single refinement stays surgical and non-destructive.',
      move: 'BeforeAfterWipe sweeps across raw vs refined state · frontClean',
      morph: 'magicMoveMorph to proof metric',
    },
    {
      role: 'rule',
      dur: 3.1,
      headline: '*Zero* wasted rebuilds across formats.',
      vo: 'Reflow across vertical, square, and widescreen with zero rebuilds.',
      move: wants3D
        ? 'Tower3DBars rises in harmonic steps · isometricLeft'
        : 'BentoRevealGrid frames multi-format output · gentleDrift',
      morph: 'blurCrossfade into final CTA',
    },
    {
      role: 'cta',
      dur: 2.9,
      headline: 'Start building with *precision* today.',
      vo: '',
      move: 'Centered payoff statement · frontClean locked at 0°',
      morph: 'Clean end hold',
    },
  ];

  const picked =
    shotCount >= 8
      ? templates
      : shotCount === 6
      ? [templates[0], templates[1], templates[2], templates[3], templates[4], templates[7]]
      : [templates[0], templates[1], templates[2], templates[4], templates[7]];

  const totalSec = picked.reduce((a, b) => a + b.dur, 0);
  const lines = picked.map(
    (s, i) =>
      `s${i + 1} = BeatRow(${i + 1}, ${JSON.stringify(s.role)}, ${s.dur}, ${JSON.stringify(
        s.headline
      )}, ${JSON.stringify(s.vo)}, ${JSON.stringify(s.move)}, ${JSON.stringify(s.morph)})`
  );
  const refs = picked.map((_, i) => `s${i + 1}`).join(', ');
  lines.push(
    `root = StoryboardBlueprint(${JSON.stringify(title)}, ${JSON.stringify(
      aspect
    )}, ${JSON.stringify(renderMode)}, ${Number(totalSec.toFixed(1))}, [${refs}])`
  );
  return lines.join('\n');
}

export function synthesizeOfflineStageFromStoryboard(opts: {
  title: string;
  aspectRatio: string;
  renderMode: string;
  shots: Array<Record<string, unknown>>;
}): string {
  const is3D = opts.renderMode === '3dTactileClay' || opts.renderMode === 'hybridCinema';
  const topicText = `${opts.title} ${opts.shots.map((s) => String(s.headline ?? '')).join(' ')}`.toLowerCase();
  const isSecurityOrWeb3 = /\b(web3|crypto|wallet|key|vault|security|ai|protocol|agent)\b/.test(topicText);
  const isEditorial = /\b(essay|story|creator|book|pacing|journal|calm|editorial)\b/.test(topicText);

  const mood = isEditorial ? 'warmPaper' : isSecurityOrWeb3 ? 'mineralSlate' : is3D ? 'obsidianInk' : 'warmPaper';
  const bgFamily = isEditorial ? 'grid' : isSecurityOrWeb3 ? 'grid' : is3D ? 'shader' : 'grid';
  const bgPreset = isEditorial
    ? 'swissHairlineGrid'
    : isSecurityOrWeb3
    ? 'isometricBlueprint'
    : is3D
    ? 'silkFolds'
    : 'swissHairlineGrid';
  const fontArch = isEditorial ? 'editorialAuthority' : isSecurityOrWeb3 ? 'systemsMono' : 'precisionGrotesk';
  const isWide = opts.aspectRatio === '16:9' || opts.aspectRatio === '4:3' || opts.aspectRatio === '5:4';

  const lines: string[] = [
    `cfg = StageConfig(${JSON.stringify(opts.aspectRatio)}, ${JSON.stringify(
      opts.renderMode
    )}, ${JSON.stringify(mood)}, ${JSON.stringify(bgFamily)}, ${JSON.stringify(
      bgPreset
    )}, ${JSON.stringify(fontArch)}, "cleanGlass", 120, false)`,
  ];

  const assemblies = ['SdfHardwarePod', 'ClayDominoChain', 'Vault3DSafe', 'Tower3DBars', 'ClockworkGears3D'];
  const widgets = ['CodeDiffWindow', 'SparklineTrend', 'LockSecurity', 'DualRailEasing', 'ProcessFlow'];
  const transitions = ['zPortalFlyThrough', 'whipPanDirectional', 'magicMoveMorph', 'focusRackDissolve', 'blurCrossfade'];

  const beatRefs: string[] = [];

  opts.shots.forEach((shot, i) => {
    const n = i + 1;
    const role = String(shot.role || (i === 0 ? 'hook' : i === opts.shots.length - 1 ? 'cta' : 'mechanism'));
    const dur = Number(shot.durationSec || 3.2);
    const headline = String(shot.headline || `Scene ${n}`);
    const vo = String(shot.voiceoverLine || '');
    const isCta = role === 'cta' || i === opts.shots.length - 1;

    const camPreset = isCta
      ? 'frontClean'
      : i === 0
      ? 'heroTiltReveal'
      : i % 2 === 1
      ? 'isometricLeft'
      : 'gentleDrift';
    const pitch = isCta ? 0 : i === 0 ? 8 : 6;
    const yaw = isCta ? 0 : i % 2 === 1 ? -12 : 8;

    lines.push(`c${n} = CameraShot(${JSON.stringify(camPreset)}, ${pitch}, ${yaw}, 0, 1.02, 0.16)`);

    if (isCta) {
      lines.push(
        `l${n}_1 = TextLayer(${JSON.stringify(headline)}, "hero", 50, 50, 80, "center", 6.2, "primary", "scaleSnapLock")`
      );
      lines.push(
        `b${n} = Beat("cta", ${dur}, [l${n}_1], "blurCrossfade", c${n}, ${JSON.stringify(vo)})`
      );
    } else {
      const txtX = isWide ? 31 : 50;
      const txtY = isWide ? 50 : 25;
      const txtW = isWide ? 44 : 82;
      const txtAlign = isWide ? 'left' : 'center';
      const propX = isWide ? 72 : 50;
      const propY = isWide ? 52 : 65;

      lines.push(
        `l${n}_1 = TextLayer(${JSON.stringify(headline)}, ${JSON.stringify(
          i === 0 ? 'hero' : 'title'
        )}, ${txtX}, ${txtY}, ${txtW}, ${JSON.stringify(txtAlign)}, ${i === 0 ? 6.2 : 5.4}, "primary", "wordBlurRise")`
      );

      if (is3D && i % 2 === 0) {
        const asm = assemblies[i % assemblies.length];
        lines.push(
          `l${n}_2 = Model3DLayer(${JSON.stringify(asm)}, "pixarSoftClay", "", ${propX}, ${propY}, ${
            isWide ? 42 : 56
          }, 1.0, "popSpring", "accent")`
        );
      } else {
        const wk = widgets[i % widgets.length];
        lines.push(
          `l${n}_2 = WidgetLayer(${JSON.stringify(wk)}, "", "", "", [], [], ${propX}, ${propY}, ${
            isWide ? 42 : 82
          }, ${JSON.stringify(isWide ? 'slideRight' : 'slideUp')})`
        );
      }

      const tr = transitions[i % transitions.length];
      lines.push(
        `b${n} = Beat(${JSON.stringify(role)}, ${dur}, [l${n}_1, l${n}_2], ${JSON.stringify(
          tr
        )}, c${n}, ${JSON.stringify(vo)})`
      );
    }
    beatRefs.push(`b${n}`);
  });

  lines.push(`root = MotionVideo(${JSON.stringify(opts.title || 'Motion Film')}, cfg, [${beatRefs.join(', ')}])`);
  return lines.join('\n');
}

export function synthesizeOfflineDirectionPickerOpenUI(promptSummary: string): string {
  const clean = promptSummary.trim().slice(0, 48) || 'Choose Studio Direction';
  return [
    'd1 = DirectionOption("dir_cinema", "Obsidian Hybrid Cinema", "hybridCinema", "obsidianInk", "geometricModern", "Volumetric Pixar-clay & SDF hardware over deep studio lighting.")',
    'd2 = DirectionOption("dir_editorial", "Warm Editorial Paper", "2.5dSpatial", "warmPaper", "editorialAuthority", "Tactile Swiss hairline ledger with crisp editorial typography.")',
    'd3 = DirectionOption("dir_clay", "3D Tactile Studio", "3dTactileClay", "mineralSlate", "precisionGrotesk", "Full soft-clay 3D assemblies with subtle parallax depth.")',
    `root = DirectionPicker(${JSON.stringify(clean)}, [d1, d2, d3])`,
  ].join('\n');
}

