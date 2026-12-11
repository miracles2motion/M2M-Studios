import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { stageLayerSchema } from '../types/motionDoc';
import { getDefaultWidgetData } from '../stage/widgets/MotionWidgets';

const pal = fs.readFileSync(path.join(process.cwd(), 'src/inspector/ComponentPalette.tsx'), 'utf8');
const insp = fs.readFileSync(path.join(process.cwd(), 'src/inspector/InspectorPanel.tsx'), 'utf8');

describe('Add-tab critique fixes: every palette item is editable in Properties', () => {
  it('palette Add actions land on Properties with seeded data (widgets carry widgetData defaults)', () => {
    expect(pal).toContain('getDefaultWidgetData(widgetKind)');
    expect(pal).toContain("setInspectorTab('properties')");
    for (const kind of ['TimelineKeyframes', 'DonutRingChart', 'BrowserFrame'] as const) {
      const data = getDefaultWidgetData(kind);
      expect(data).toBeTypeOf('object');
    }
  });

  it('custom blank section offers duplicator/icon/cursor/connector/shader/group starting points', () => {
    expect(pal).toContain('palette-custom-section');
    for (const kind of ["kind: 'duplicator'", "kind: 'icon'", "kind: 'cursor'", "kind: 'connector'", "kind: 'model3d'"]) {
      expect(pal).toContain(kind);
    }
    expect(pal).toContain('duplicatorDistribution');
  });

  it('inspector covers duplicator/icon/cursor/connector kinds (previously props-silent)', () => {
    expect(insp).toContain('primitive-layer-inspector');
    expect(insp).toContain('Duplicator columns');
    expect(insp).toContain('Icon Slug');
    expect(insp).toContain('cursorArriveSec');
    expect(insp).toContain('connectorWidthPx');
    expect(insp).toContain('duplicatorPathOrient');
  });

  it('GLSL shader stage controls are not Pro-gated', () => {
    expect(insp).not.toContain("proMode && selectedLayer.assembly3d === 'ShaderStage3D'");
    expect(insp).toContain('GLSL SHADER STAGE');
  });

  it('custom starting points parse through the layer schema', () => {
    expect(stageLayerSchema.parse({ id: 'c1', kind: 'duplicator', duplicatorDistribution: 'path', duplicatorPathLoop: true, duplicatorItems: [{ label: 'A' }] }).kind).toBe('duplicator');
    expect(stageLayerSchema.parse({ id: 'c2', kind: 'icon', iconSlug: 'lucide:sparkles' }).kind).toBe('icon');
    expect(stageLayerSchema.parse({ id: 'c3', kind: 'model3d', assembly3d: 'ShaderStage3D', shaderPreset: 'liquidChrome' }).assembly3d).toBe('ShaderStage3D');
  });
});
