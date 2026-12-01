import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { STARTER_TEMPLATES } from '../data/starterProjects';
import { compileOpenUILangToDoc, docToOpenUILang } from '../openui/motionStageLibrary';
import { StageLayerVisual } from '../stage/StageViewport';
import { DraftNumberInput } from '../inspector/InspectorPanel';
import { enforceVectorSequencePostcondition } from '../rail/AgentRailPanel';
import { measureSvgPathLength } from '../export/videoExportEngine';
import { motionDocSchema, stageLayerSchema } from '../types/motionDoc';

describe('M2 Vector foundation and 13+ beat showcase films', () => {
  it('ships three distinct 13+ beat templates composed from editable vectors', () => {
    const vectorTemplates = STARTER_TEMPLATES.filter((t) => t.id.startsWith('m2-vector-'));
    expect(vectorTemplates).toHaveLength(3);
    expect(new Set(vectorTemplates.map((t) => t.doc.format.aspectRatio)).size).toBe(3);
    for (const template of vectorTemplates) {
      expect(template.doc.beats.length).toBeGreaterThan(12);
      expect(template.doc.beats.every((b) => b.layers.some((l) => l.kind === 'vector'))).toBe(true);
      expect(() => motionDocSchema.parse(template.doc)).not.toThrow();
    }
  });

  it('renders editable gradient, trim-path and repeater vector geometry', () => {
    const layer = stageLayerSchema.parse({
      id: 'vector-proof', kind: 'vector', name: 'Eight-point signal', vectorPrimitive: 'star',
      vectorPoints: 8, vectorRepeaterCopies: 6, vectorRepeaterRotation: 21, vectorRepeaterScale: 0.94,
      vectorFill: { kind: 'linearGradient', color: '#FF5B5B', secondaryColor: '#56D9E8', angleDeg: 35 },
      vectorStroke: { kind: 'solid', color: '#FFFFFF' }, vectorStrokeWidth: 2,
      vectorTrimAnimated: true,
    });
    const { container } = render(<StageLayerVisual layer={layer} palette={{ bg: '#000', fg: '#fff', fgSoft: '#aaa', fgAccent: '#f55', accent: '#f55', secondary: '#5de' } as never} mu={8} localProgress={0.5} localTimeSec={1} isPlaying={true} isEditing={false} doc={{ format: { aspectRatio: '16:9' } } as never} />);
    expect(container.querySelector('svg')).toBeTruthy();
    expect(container.querySelectorAll('path')).toHaveLength(6);
    expect(container.querySelector('linearGradient')).toBeTruthy();
    expect(container.querySelector('path')?.getAttribute('stroke-dasharray')).toBeTruthy();
  });

  it('keeps the transparent `none` sentinel transparent even when an imported paint says gradient', () => {
    const layer = stageLayerSchema.parse({
      id: 'transparent-vector', kind: 'vector', name: 'Transparent wave', vectorPrimitive: 'wave',
      vectorFill: { kind: 'linearGradient', color: 'none', secondaryColor: 'none', angleDeg: 0, opacity: 1 },
      vectorStroke: { kind: 'solid', color: '#7C5CFF' }, vectorStrokeWidth: 2,
    });
    const { container } = render(<StageLayerVisual layer={layer} palette={{ bg: '#000', fg: '#fff', fgSoft: '#aaa', fgAccent: '#f55', accent: '#f55', secondary: '#5de' } as never} mu={8} localProgress={1} localTimeSec={1} isPlaying={false} isEditing={false} doc={{ format: { aspectRatio: '9:16' } } as never} />);
    expect(container.querySelector('path')?.getAttribute('fill')).toBe('none');
  });

  it('allows numeric property fields to be cleared before typing a replacement', () => {
    let committed = 64;
    const { getByLabelText } = render(<DraftNumberInput ariaLabel="Points" value={64} min={3} max={64} step={1} onCommit={(value) => { committed = value; }} />);
    const input = getByLabelText('Points') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
    expect(committed).toBe(64);
    fireEvent.change(input, { target: { value: '48' } });
    expect(input.value).toBe('48');
    fireEvent.blur(input);
    expect(committed).toBe(48);
  });

  it('rejects a short film instead of fabricating the same blob/star/spiral fallback', () => {
    const base = STARTER_TEMPLATES.find((t) => t.id === 'm2-vector-signal-story-16x9')!.doc;
    const oneBeat = { ...base, beats: [base.beats[0]] };
    const repaired = enforceVectorSequencePostcondition(oneBeat, oneBeat, 'Create three beats with editable vector blob, star and spiral art');
    expect(repaired).toEqual(oneBeat);
    const rejected = compileOpenUILangToDoc({ rawModelOutput: docToOpenUILang(oneBeat), baseDoc: oneBeat, expectedBeatCount: 3 });
    expect(rejected.ok).toBe(false); expect(rejected.doc).toBeNull();
  });

  it('normalizes Canvas trim animation against the real path length instead of an arbitrary 100 units', () => {
    expect(measureSvgPathLength('M 0 0 L 300 0')).toBeCloseTo(300, 4);
    expect(measureSvgPathLength('M 0 0 L 300 0 L 300 400')).toBeCloseTo(700, 4);
  });

  it('gives the Co-Director a round-trip VectorLayer grammar', () => {
    const base = STARTER_TEMPLATES.find((t) => t.id === 'm2-vector-signal-story-16x9')!.doc;
    // The deterministic serializer emits VectorLayer statements referenced by their Beat nodes,
    // proving the same typed grammar is available to the Co-Director and survives compilation.
    const program = docToOpenUILang(base);
    const full = compileOpenUILangToDoc({ rawModelOutput: program, baseDoc: base });
    expect(program).toContain('Layer(');
    expect(program).toContain('vectorPrimitive');
    expect(full.ok).toBe(true);
    expect(full.doc!.beats[0].layers.some((l) => l.kind === 'vector')).toBe(true);
  });

  it('persists and renders editable vector clipping paths', () => {
    const layer = stageLayerSchema.parse({ id: 'clip', kind: 'vector', name: 'Clipped vector', vectorPrimitive: 'path', vectorPathData: 'M 0 0 L 100 0 L 100 100 Z', vectorClipPathData: 'M 0 0 L 50 0 L 50 50 Z', vectorMaskMode: 'clip' });
    expect(layer.vectorClipPathData).toContain('L 50');
    const { container } = render(<StageLayerVisual layer={layer} palette={{ bg: '#000', fg: '#fff', fgSoft: '#aaa', fgAccent: '#f55', accent: '#f55', secondary: '#5de' } as never} mu={8} localProgress={1} localTimeSec={1} isPlaying={false} isEditing={false} doc={{ format: { aspectRatio: '9:16' } } as never} />);
    expect(container.querySelector('clipPath path')?.getAttribute('d')).toBe(layer.vectorClipPathData);
    expect(container.querySelector('svg > path')?.getAttribute('clip-path')).toContain('-clip');
  });

});
