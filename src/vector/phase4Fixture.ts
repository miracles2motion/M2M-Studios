import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

export function createPhase4WorkbenchFixture(): MotionDoc {
  const vector = (
    id: string,
    primitive: string,
    x: number,
    extra: Record<string, unknown> = {}
  ) => ({
    id,
    kind: 'vector',
    name: id.replace('p4-', '').replace(/-/g, ' '),
    vectorPrimitive: primitive,
    x,
    y: 56,
    z: 0,
    widthPct: 26,
    scale: 1,
    entrance: 'none',
    vectorFill: { kind: 'solid', color: '#F26D50' },
    vectorStroke: { kind: 'solid', color: '#F7E9D0' },
    vectorStrokeWidth: 1.5,
    ...extra,
  });
  const curve = 'M 10 70 C 20 0 80 0 90 70 L 50 90 Z';
  const beats = [
    {
      id: 'p4-construction',
      title: 'Construct. Combine. Keep the curves.',
      voice: 'Select the square first and the circle second to explore every Boolean operation.',
      layers: [
        vector('p4-square', 'rectangle', 43, { groupId: 'p4-boolean-construction' }),
        vector('p4-circle', 'circle', 57, {
          groupId: 'p4-boolean-construction',
          vectorFill: { kind: 'solid', color: '#55C1B5', opacity: 0.8 },
        }),
      ],
    },
    {
      id: 'p4-nodes',
      title: 'Every anchor is yours.',
      voice:
        'Move anchors and paired handles, split curves, simplify traces, and round selected corners.',
      layers: [
        vector('p4-curve', 'path', 35, { vectorPathData: curve }),
        vector('p4-open-path', 'path', 68, {
          vectorPathData: 'M 8 65 C 22 8 55 95 90 30',
          vectorFill: { kind: 'none' },
          vectorStrokeWidth: 4,
        }),
      ],
    },
    {
      id: 'p4-compound',
      title: 'Negative space stays editable.',
      voice:
        'Compound paths preserve counters and islands, while outlines remain genuine vector geometry.',
      layers: [
        vector('p4-ring', 'ring', 35, { vectorInnerRadius: 0.6 }),
        vector('p4-star', 'star', 68, {
          vectorPoints: 7,
          vectorInnerRadius: 0.45,
          vectorCornerRadius: 2,
        }),
      ],
    },
    {
      id: 'p4-masks',
      title: 'Clip. Fade. Reveal. Invert.',
      voice:
        'These four editable paths demonstrate clipping, alpha, luminance, and inverted masks.',
      layers: ['clip', 'alpha', 'luminance', 'inverted'].map((mode, i) =>
        vector(`p4-mask-${mode}`, 'rectangle', 20 + i * 20, {
          widthPct: 16,
          vectorMaskMode: mode,
          vectorClipPathData: 'M 5 5 L 70 5 L 70 95 L 5 95 Z',
          vectorMaskOpacity: mode === 'alpha' ? 0.55 : 1,
          vectorMaskPaint: {
            kind: mode === 'clip' ? 'solid' : 'linearGradient',
            color: '#FFFFFF',
            secondaryColor: '#000000',
            stops: [
              { offset: 0, color: '#FFFFFF', opacity: 0.25 },
              { offset: 1, color: '#000000', opacity: 1 },
            ],
          },
        })
      ),
    },
    {
      id: 'p4-gradients',
      title: 'Color has direction and depth.',
      voice:
        'Drag gradient handles and edit the position, color, and opacity of every fill and stroke stop.',
      layers: [
        vector('p4-gradient-fill', 'path', 35, {
          vectorPathData: curve,
          vectorFill: {
            kind: 'linearGradient',
            startX: 0.1,
            startY: 0.2,
            endX: 0.9,
            endY: 0.8,
            stops: [
              { offset: 0, color: '#F26D50', opacity: 0.1 },
              { offset: 0.5, color: '#F5CA75', opacity: 0.8 },
              { offset: 1, color: '#55C1B5', opacity: 1 },
            ],
          },
        }),
        vector('p4-gradient-stroke', 'wave', 68, {
          vectorFill: { kind: 'none' },
          vectorStrokeWidth: 7,
          vectorStroke: {
            kind: 'radialGradient',
            color: '#55C1B5',
            secondaryColor: '#F26D50',
            stops: [
              { offset: 0, color: '#55C1B5', opacity: 1 },
              { offset: 1, color: '#F26D50', opacity: 0.1 },
            ],
          },
        }),
      ],
    },
    {
      id: 'p4-symbols',
      title: 'One master. A living family.',
      voice:
        'Edit any linked instance to update the master, then detach one to make it independent.',
      layers: [
        vector('p4-master', 'star', 27, {
          widthPct: 18,
          vectorSymbolId: 'p4-signal-symbol',
          vectorPoints: 6,
        }),
        vector('p4-instance-a', 'star', 50, {
          widthPct: 18,
          vectorSymbolSourceId: 'p4-signal-symbol',
          vectorPoints: 6,
          rotationDeg: 20,
        }),
        vector('p4-instance-b', 'star', 73, {
          widthPct: 18,
          vectorSymbolSourceId: 'p4-signal-symbol',
          vectorPoints: 6,
          rotationDeg: -20,
        }),
      ],
    },
  ];
  return motionDocSchema.parse({
    title: 'Vector Workbench Lab',
    templateId: 'phase4-workbench-lab',
    renderMode: '2dMinimal',
    format: { aspectRatio: '16:9' },
    background: { family: 'grid', preset: 'crosshairLedger', stageMood: 'obsidianInk' },
    audio: { soundPack: 'cleanGlass', musicBed: 'analogGroove', voiceoverEnabled: false },
    brandKit: { name: 'Vector Workbench', accent: '#F26D50', secondary: '#55C1B5' },
    beats: beats.map((beat, i) => ({
      id: beat.id,
      role: i === 0 ? 'hook' : i === 5 ? 'cta' : 'mechanism',
      durationSec: 5,
      voiceoverLine: beat.voice,
      camera: { preset: 'frontClean', pitchX: 0, yawY: 0, zoom: 1 },
      layers: [
        ...beat.layers,
        {
          id: `${beat.id}-title`,
          kind: 'text',
          name: 'Construction Title',
          text: beat.title,
          textRole: 'title',
          // Editorial title composition varies per beat: the hook and CTA keep
          // a centered hero title while mechanism beats alternate left/right.
          // This is genuine horizontal variety across reading layers, which the
          // spatial linter requires (totem-pole centering gate).
          ...(i === 0 || i === beats.length - 1
            ? { x: 50, widthPct: 80, align: 'center' as const }
            : i % 2 === 1
              ? { x: 35, widthPct: 54, align: 'left' as const }
              : { x: 65, widthPct: 54, align: 'right' as const }),
          y: 18,
          fontSizeMu: 3.8,
          entrance: 'none',
        },
      ],
    })),
  });
}
