import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

/** Small deterministic fixture for inspecting non-overlapping layer windows in Stage/export. */
export const LAYER_LIFESPAN_DEMO_DOC: MotionDoc = motionDocSchema.parse({
  title: 'Layer Lifespans — Timing Demo',
  format: { aspectRatio: '16:9', resolutionTier: '720p', fps: 30 },
  renderMode: '2dMinimal',
  beats: [{
    id: 'lifespan-demo',
    role: 'mechanism',
    displayName: 'Layer timing',
    durationSec: 6,
    layers: [
      {
        id: 'lifespan-title', kind: 'text', name: 'Layer timing', text: 'One stage, three moments',
        x: 50, y: 20, z: 20, widthPct: 78, fontSizeMu: 5, fontWeight: 700,
        align: 'center', entrance: 'none', inSec: 0, outSec: 6,
      },
      {
        id: 'lifespan-card', kind: 'vector', name: 'Shared timing slot',
        vectorPrimitive: 'roundedRectangle', vectorFill: { kind: 'solid', color: '#6C4CF1' },
        vectorStroke: { kind: 'none' }, x: 50, y: 54, z: 4, widthPct: 54,
        heightScale: 1.2, entrance: 'none', inSec: 0.5, outSec: 4.5,
      },
      {
        id: 'lifespan-first', kind: 'text', name: 'First moment', text: 'FIRST · 0.5–2.5s',
        x: 50, y: 54, z: 12, widthPct: 48, fontSizeMu: 4, fontWeight: 700,
        colorTone: 'custom', customColor: '#FFFFFF', align: 'center', entrance: 'none',
        inSec: 0.5, outSec: 2.5,
      },
      {
        id: 'lifespan-second', kind: 'text', name: 'Second moment', text: 'SECOND · 2.5–4.5s',
        x: 50, y: 54, z: 12, widthPct: 48, fontSizeMu: 4, fontWeight: 700,
        colorTone: 'custom', customColor: '#FFFFFF', align: 'center', entrance: 'none',
        inSec: 2.5, outSec: 4.5,
      },
      {
        id: 'lifespan-legacy', kind: 'text', name: 'Legacy start alias', text: 'LEGACY delaySec START · 4.75s',
        x: 50, y: 84, z: 12, widthPct: 78, fontSizeMu: 2.6, fontWeight: 600,
        align: 'center', entrance: 'none', delaySec: 4.75,
      },
    ],
  }],
});
