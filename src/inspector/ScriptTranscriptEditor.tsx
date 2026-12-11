import React, { useRef, useState } from 'react';
import { ArrowUpToLine, FileText, Scissors } from 'lucide-react';
import { estimateVoiceoverDurationSec } from '../audio/eventsBus';
import { useStudioStore } from '../store/studioStore';
import type { BeatNode, MotionDoc, StageLayer } from '../types/motionDoc';

/* ==========================================================================
   Pure Helpers (Exported for Deterministic Unit Testing & Reuse)
   ========================================================================== */

export function splitTranscriptWords(line: string): string[] {
  return line
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Evenly distributes word timestamps across the beat's speaking window.
 */
export function computeEstimatedWordTimings(
  line: string,
  speakingWindowSec: number
): number[] {
  const words = splitTranscriptWords(line);
  if (words.length === 0) return [];
  const windowSec = Math.max(0.3, Math.min(30, Number.isFinite(speakingWindowSec) ? speakingWindowSec : 2.5));
  return words.map((_, idx) => Number(((idx / words.length) * windowSec).toFixed(3)));
}

function applyWordTimingsToBeatLayers(
  layers: StageLayer[],
  line: string,
  durationSec: number
): StageLayer[] {
  const speakingWindow = Math.max(0.4, durationSec * 0.9);
  const timings = computeEstimatedWordTimings(line, speakingWindow);
  const hasTimedTextLayer = layers.some(
    (l) => l.kind === 'text' && Array.isArray(l.wordTimingsSec) && l.wordTimingsSec.length > 0
  );
  let appliedToFirstText = false;

  return layers.map((layer) => {
    if (layer.kind !== 'text') return layer;
    if (hasTimedTextLayer) {
      if (Array.isArray(layer.wordTimingsSec) && layer.wordTimingsSec.length > 0) {
        return {
          ...layer,
          wordTimingsSec: timings,
          wordTimingSource: 'estimated' as const,
        };
      }
      return layer;
    }
    if (!appliedToFirstText) {
      appliedToFirstText = true;
      return {
        ...layer,
        wordTimingsSec: timings,
        wordTimingSource: 'estimated' as const,
      };
    }
    return layer;
  });
}

function createUniqueBeatId(existingIds: ReadonlySet<string>, baseId: string): string {
  let suffix = 2;
  let candidate = `${baseId}_split_${suffix}`;
  while (existingIds.has(candidate)) {
    suffix++;
    candidate = `${baseId}_split_${suffix}`;
  }
  return candidate;
}

function cloneLayersForSplitBeat(
  layers: StageLayer[],
  idSuffix: string,
  rightLine: string,
  rightDurationSec: number
): StageLayer[] {
  const idMap = new Map<string, string>();
  for (const layer of layers) {
    idMap.set(layer.id, `${layer.id}_${idSuffix}`);
  }

  const cloned = layers.map((layer): StageLayer => {
    const nextLayer: StageLayer = {
      ...layer,
      id: idMap.get(layer.id) ?? `${layer.id}_${idSuffix}`,
      parentLayerId: layer.parentLayerId ? idMap.get(layer.parentLayerId) : undefined,
      pathMotion: layer.pathMotion
        ? {
            ...layer.pathMotion,
            pathLayerId: idMap.get(layer.pathMotion.pathLayerId) ?? layer.pathMotion.pathLayerId,
          }
        : undefined,
    };
    return nextLayer;
  });

  return applyWordTimingsToBeatLayers(cloned, rightLine, rightDurationSec);
}

/**
 * Updates a beat's voiceoverLine and recalculates estimated wordTimingsSec evenly
 * across the beat's speaking window.
 */
export function updateBeatTranscriptLine(
  doc: MotionDoc,
  beatIndex: number,
  nextLine: string
): MotionDoc {
  if (beatIndex < 0 || beatIndex >= doc.beats.length) return doc;
  const clampedLine = nextLine.slice(0, 320);

  return {
    ...doc,
    beats: doc.beats.map((beat, idx) => {
      if (idx !== beatIndex) return beat;
      return {
        ...beat,
        voiceoverLine: clampedLine,
        voiceoverAudioDataUrl: undefined,
        voiceoverClipSig: undefined,
        voiceoverDurationSec: undefined,
        layers: applyWordTimingsToBeatLayers(beat.layers, clampedLine, beat.durationSec),
      };
    }),
  };
}

/**
 * Splits beat `beatIndex` at `cursorOffset` inside `beat.voiceoverLine`:
 * - Updates beat 1 with the left half and recalculated `wordTimingsSec`
 * - Inserts a new beat right after with the right half and recalculated `wordTimingsSec`
 */
export function splitBeatTranscriptAtOffset(
  doc: MotionDoc,
  beatIndex: number,
  cursorOffset: number
): MotionDoc {
  if (beatIndex < 0 || beatIndex >= doc.beats.length) return doc;
  const beat = doc.beats[beatIndex];
  const raw = beat.voiceoverLine ?? '';
  const safeOffset = Math.max(0, Math.min(raw.length, Math.round(cursorOffset)));

  const left = raw.slice(0, safeOffset).trim();
  const right = raw.slice(safeOffset).trim();
  if (!left || !right) return doc;

  const leftWords = Math.max(1, splitTranscriptWords(left).length);
  const rightWords = Math.max(1, splitTranscriptWords(right).length);
  const totalWords = leftWords + rightWords;

  const totalDur = Math.max(1.6, beat.durationSec);
  const leftDur = Number(
    Math.max(0.8, Math.min(totalDur - 0.8, (totalDur * leftWords) / totalWords)).toFixed(2)
  );
  const rightDur = Number(Math.max(0.8, totalDur - leftDur).toFixed(2));

  const existingIds = new Set(doc.beats.map((b) => b.id));
  const newBeatId = createUniqueBeatId(existingIds, beat.id);
  const layerSuffix = `s${doc.beats.length + 1}`;

  const updatedFirst: BeatNode = {
    ...beat,
    voiceoverLine: left,
    durationSec: leftDur,
    voiceoverAudioDataUrl: undefined,
    voiceoverClipSig: undefined,
    voiceoverDurationSec: undefined,
    layers: applyWordTimingsToBeatLayers(beat.layers, left, leftDur),
  };

  const insertedSecond: BeatNode = {
    ...beat,
    id: newBeatId,
    displayName: beat.displayName ? `${beat.displayName} (Part 2)` : '',
    voiceoverLine: right,
    durationSec: rightDur,
    voiceoverAudioDataUrl: undefined,
    voiceoverClipSig: undefined,
    voiceoverDurationSec: undefined,
    layers: cloneLayersForSplitBeat(beat.layers, layerSuffix, right, rightDur),
  };

  return {
    ...doc,
    beats: [
      ...doc.beats.slice(0, beatIndex),
      updatedFirst,
      insertedSecond,
      ...doc.beats.slice(beatIndex + 1),
    ],
  };
}

/**
 * Merges beat `beatIndex`'s narration into the previous beat (`beatIndex - 1`)
 * and removes the merged beat cleanly.
 */
export function mergeBeatTranscriptUp(doc: MotionDoc, beatIndex: number): MotionDoc {
  if (beatIndex <= 0 || beatIndex >= doc.beats.length) return doc;

  const prev = doc.beats[beatIndex - 1];
  const curr = doc.beats[beatIndex];
  const prevLine = (prev.voiceoverLine ?? '').trim();
  const currLine = (curr.voiceoverLine ?? '').trim();
  const mergedLine = [prevLine, currLine].filter(Boolean).join(' ').slice(0, 320);
  const mergedDur = Number(Math.min(30, prev.durationSec + curr.durationSec).toFixed(2));

  const mergedPrev: BeatNode = {
    ...prev,
    voiceoverLine: mergedLine,
    durationSec: mergedDur,
    voiceoverAudioDataUrl: undefined,
    voiceoverClipSig: undefined,
    voiceoverDurationSec: undefined,
    layers: applyWordTimingsToBeatLayers(prev.layers, mergedLine, mergedDur),
  };

  return {
    ...doc,
    beats: [
      ...doc.beats.slice(0, beatIndex - 1),
      mergedPrev,
      ...doc.beats.slice(beatIndex + 1),
    ],
  };
}

/* ==========================================================================
   Script-First Storyboard Editor Component (100% Tokenized)
   ========================================================================== */

export interface ScriptTranscriptEditorProps {
  doc?: MotionDoc;
  selectedBeatId?: string | null;
  onChangeDoc?: (nextDoc: MotionDoc, summary: string) => void;
  onSelectBeat?: (beatId: string) => void;
}

export const ScriptTranscriptEditor: React.FC<ScriptTranscriptEditorProps> = ({
  doc: docProp,
  selectedBeatId: selectedBeatIdProp,
  onChangeDoc,
  onSelectBeat,
}) => {
  const storeProject = useStudioStore((s) => s.activeProject);
  const storeSelectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const storeMutateDoc = useStudioStore((s) => s.mutateDoc);
  const storeSelectBeat = useStudioStore((s) => s.selectBeat);

  const doc = docProp ?? storeProject?.doc;
  const selectedBeatId = selectedBeatIdProp !== undefined ? selectedBeatIdProp : storeSelectedBeatId;

  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const [cursorOffsets, setCursorOffsets] = useState<Record<string, number>>({});

  if (!doc) return null;

  const commitDoc = (action: string, summary: string, transform: (d: MotionDoc) => MotionDoc) => {
    if (onChangeDoc) {
      onChangeDoc(transform(doc), summary);
    } else {
      storeMutateDoc(action, summary, transform);
    }
  };

  const handleSelectBeat = (beatId: string) => {
    if (onSelectBeat) onSelectBeat(beatId);
    else storeSelectBeat(beatId);
  };

  const handleSplit = (beatIdx: number, beat: BeatNode) => {
    const el = textareaRefs.current[beat.id];
    const line = beat.voiceoverLine ?? '';
    const fallbackMid = Math.floor(line.length / 2);
    const offset =
      el && typeof el.selectionStart === 'number'
        ? el.selectionStart
        : cursorOffsets[beat.id] ?? fallbackMid;
    const effectiveOffset = offset > 0 && offset < line.length ? offset : fallbackMid;

    commitDoc(
      'split_beat_transcript',
      `Split Beat ${beatIdx + 1} transcript into two beats`,
      (d) => splitBeatTranscriptAtOffset(d, beatIdx, effectiveOffset)
    );
  };

  const handleMergeUp = (beatIdx: number) => {
    if (beatIdx <= 0) return;
    commitDoc(
      'merge_beat_transcript_up',
      `Merged Beat ${beatIdx + 1} narration into Beat ${beatIdx}`,
      (d) => mergeBeatTranscriptUp(d, beatIdx)
    );
  };

  const totalWords = doc.beats.reduce(
    (sum, b) => sum + splitTranscriptWords(b.voiceoverLine ?? '').length,
    0
  );
  const totalSec = doc.beats.reduce((sum, b) => sum + b.durationSec, 0);

  return (
    <div
      data-testid="script-transcript-editor"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          flexWrap: 'wrap',
          padding: '8px 10px',
          borderRadius: 'var(--m2m-radius-sm)',
          background: 'var(--m2m-bg-surface)',
          border: '1px solid var(--m2m-border-subtle)',
        }}
      >
        <span
          className="m2m-label"
          style={{ marginBottom: 0, display: 'inline-flex', alignItems: 'center', gap: '6px' }}
        >
          <FileText size={12} /> SCRIPT-FIRST STORYBOARD ({doc.beats.length} beats)
        </span>
        <span
          className="m2m-mono"
          style={{
            fontSize: 'var(--m2m-font-sm)',
            color: 'var(--m2m-text-secondary)',
          }}
        >
          {totalWords}w · {totalSec.toFixed(1)}s · Ctrl+Enter to split
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {doc.beats.map((beat, idx) => {
          const isSelected = beat.id === selectedBeatId;
          const line = beat.voiceoverLine ?? '';
          const words = splitTranscriptWords(line);
          const estSec = estimateVoiceoverDurationSec(beat, {
            isFinalBeat: idx === doc.beats.length - 1,
            isFinalCta: idx === doc.beats.length - 1 && beat.role === 'cta',
            voiceRate: doc.audio.voiceRate ?? 1.0,
            beatIndex: idx,
            totalBeats: doc.beats.length,
            breathPause: doc.audio.voiceBreathPause ?? 1.0,
          });
          const wordTimings = computeEstimatedWordTimings(line, Math.max(0.4, beat.durationSec * 0.9));

          return (
            <div
              key={beat.id}
              data-testid={`transcript-beat-row-${idx}`}
              style={{
                padding: '10px',
                borderRadius: 'var(--m2m-radius-md)',
                background: isSelected ? 'var(--m2m-bg-elevated)' : 'var(--m2m-bg-surface)',
                border: isSelected
                  ? '1px solid var(--m2m-accent)'
                  : '1px solid var(--m2m-border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              {/* Row header: Beat badge + word count/duration pill + actions */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '6px',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={isSelected ? 'm2m-btn m2m-btn-primary m2m-mono' : 'm2m-btn m2m-mono'}
                    style={{ height: '22px', padding: '0 7px', fontSize: '10px' }}
                    onClick={() => handleSelectBeat(beat.id)}
                  >
                    B{idx + 1} · {beat.durationSec.toFixed(1)}s
                  </button>
                  <span
                    className="m2m-mono"
                    style={{
                      fontSize: '10px',
                      padding: '2px 7px',
                      borderRadius: 'var(--m2m-radius-sm)',
                      background: 'var(--m2m-bg-inset)',
                      border: '1px solid var(--m2m-border-subtle)',
                      color: 'var(--m2m-text-secondary)',
                    }}
                  >
                    {words.length}w · ~{estSec.toFixed(1)}s
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <button
                    type="button"
                    className="m2m-btn m2m-btn-ghost m2m-mono"
                    style={{ height: '22px', padding: '0 7px', fontSize: '10px' }}
                    disabled={words.length < 2}
                    title="Split beat at cursor position (Ctrl+Enter)"
                    onClick={() => handleSplit(idx, beat)}
                  >
                    <Scissors size={10} /> Split Beat
                  </button>
                  {idx > 0 && (
                    <button
                      type="button"
                      className="m2m-btn m2m-btn-ghost m2m-mono"
                      style={{ height: '22px', padding: '0 7px', fontSize: '10px' }}
                      title="Merge this beat's narration into the previous beat"
                      onClick={() => handleMergeUp(idx)}
                    >
                      <ArrowUpToLine size={10} /> Merge Up
                    </button>
                  )}
                </div>
              </div>

              {/* Editable narration textarea */}
              <textarea
                ref={(el) => {
                  textareaRefs.current[beat.id] = el;
                }}
                aria-label={`Beat ${idx + 1} narration script`}
                className="m2m-input"
                rows={2}
                value={line}
                placeholder={`Write narration for Beat ${idx + 1}...`}
                style={{
                  width: '100%',
                  resize: 'vertical',
                  fontSize: '12px',
                  lineHeight: 1.45,
                  color: 'var(--m2m-text-primary)',
                  background: 'var(--m2m-bg-inset)',
                  border: '1px solid var(--m2m-border-subtle)',
                  borderRadius: 'var(--m2m-radius-sm)',
                  padding: '7px 9px',
                }}
                onFocus={() => handleSelectBeat(beat.id)}
                onSelect={(e) => {
                  const pos = e.currentTarget.selectionStart;
                  setCursorOffsets((prev) => ({ ...prev, [beat.id]: pos }));
                }}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  const pos = e.target.selectionStart;
                  setCursorOffsets((prev) => ({ ...prev, [beat.id]: pos }));
                  commitDoc(
                    'edit_beat_transcript',
                    `Edited Beat ${idx + 1} script transcript`,
                    (d) => updateBeatTranscriptLine(d, idx, nextVal)
                  );
                }}
                onKeyDown={(e) => {
                  if (e.ctrlKey && e.key === 'Enter') {
                    e.preventDefault();
                    handleSplit(idx, beat);
                  }
                }}
              />

              {/* Synchronized word pills preview */}
              {words.length > 0 && (
                <div
                  aria-label={`Beat ${idx + 1} synchronized word timings`}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '4px',
                  }}
                >
                  {words.map((word, wIdx) => (
                    <span
                      key={`${beat.id}_w_${wIdx}`}
                      className="m2m-mono"
                      style={{
                        fontSize: 'var(--m2m-font-xs)',
                        padding: '1px 6px',
                        borderRadius: 'var(--m2m-radius-sm)',
                        background: 'var(--m2m-bg-inset)',
                        border: '1px solid var(--m2m-border-subtle)',
                        color: 'var(--m2m-text-secondary)',
                      }}
                    >
                      {word}{' '}
                      <span style={{ color: 'var(--m2m-text-muted)' }}>
                        {(wordTimings[wIdx] ?? 0).toFixed(1)}s
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
