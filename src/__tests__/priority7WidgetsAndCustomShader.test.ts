import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildProceduralForegroundGroup,
  proceduralForegroundSignature,
  updateProceduralForegroundGroup,
} from '../stage/three/proceduralForeground3d';
import { decomposeWidgetToLayers } from '../stage/widgets/widgetDecompose';
import { motionDocSchema, normalizeMotionDoc, stageLayerSchema } from '../types/motionDoc';

describe('Priority 7 — Dynamic Decomposable Widgets & Open Custom GLSL', () => {
  it('supports frameless cardChrome: none and explicit widget reveal timing fields', () => {
    const widget = stageLayerSchema.parse({
      id: 'w-frameless',
      kind: 'widget',
      name: 'Frameless Flow',
      widgetKind: 'ProcessFlow',
      cardChrome: 'none',
      widgetData: {
        items: ['Prompt', 'Shaders', '60fps'],
        itemColors: ['#00F5D4', '#3B82F6', '#FF4D8D'],
        revealStartSec: 0.4,
        revealDurationSec: 1.5,
        itemStaggerSec: 0.2,
      },
    });
    expect(widget.cardChrome).toBe('none');
    expect(widget.widgetData?.revealStartSec).toBe(0.4);
    expect(widget.widgetData?.revealDurationSec).toBe(1.5);
    expect(widget.widgetData?.itemColors).toHaveLength(3);
  });

  it('decomposes ProcessFlow and BarGrowth widgets into individually editable autoLayout + text/shape layers', () => {
    const flow = stageLayerSchema.parse({
      id: 'w-flow',
      kind: 'widget',
      name: 'Pipeline',
      widgetKind: 'ProcessFlow',
      x: 50,
      y: 50,
      widthPct: 70,
      widgetData: { items: ['Ingest', 'Synthesize', 'Export'], itemStaggerSec: 0.15 },
    });
    const decomposedFlow = decomposeWidgetToLayers(flow);
    expect(decomposedFlow.length).toBe(4);
    expect(decomposedFlow[0].autoLayout?.sizing).toBe('hug');
    expect(decomposedFlow[1].kind).toBe('text');
    expect(decomposedFlow[1].boxStyle?.radiusPx).toBe(999);
    expect(decomposedFlow[2].inSec).toBeCloseTo(0.15, 3);

    const bars = stageLayerSchema.parse({
      id: 'w-bars',
      kind: 'widget',
      name: 'Growth',
      widgetKind: 'BarGrowth',
      x: 50,
      y: 50,
      widthPct: 60,
      widgetData: { values: [25, 50, 85], itemColors: ['#00F5D4', '#38BDF8', '#FF4D8D'] },
    });
    const decomposedBars = decomposeWidgetToLayers(bars);
    expect(decomposedBars.length).toBe(4);
    expect(decomposedBars[1].customColor).toBe('#00F5D4');
    expect(decomposedBars[3].heightScale).toBeGreaterThan(decomposedBars[1].heightScale ?? 0);

    const doc = normalizeMotionDoc(motionDocSchema.parse({
      title: 'Detached Check',
      beats: [{ id: 'b1', layers: decomposedFlow }],
    }));
    expect(doc.beats[0].layers).toHaveLength(4);
  });

  it('compiles and updates open custom GLSL fragmentShader layers on ShaderStage3D', () => {
    const customGlsl = `
      void main() {
        float pulse = 0.5 + 0.5 * sin(vUv.x * 12.0 + uTime);
        gl_FragColor = vec4(mix(uAccent, uSecondary, pulse), 1.0);
      }
    `;
    const layer = stageLayerSchema.parse({
      id: 'sh-custom',
      kind: 'model3d',
      name: 'Custom GLSL',
      assembly3d: 'ShaderStage3D',
      shaderPreset: 'custom',
      customFragmentShader: customGlsl,
      primitiveColor: '#00F5D4',
      emissiveColor: '#FF4D8D',
    });

    expect(proceduralForegroundSignature(layer)).toContain('sin(vUv.x');
    const group = buildProceduralForegroundGroup(layer);
    const mesh = group.getObjectByName('shader-stage-mesh') as THREE.Mesh;
    const mat = mesh.material as THREE.ShaderMaterial;
    expect(mat.isShaderMaterial).toBe(true);
    expect(mat.fragmentShader).toContain('uniform float uTime');
    updateProceduralForegroundGroup(group, layer, 2.5, { filmTimeSec: 2.5, bpm: 120 });
    expect(mat.uniforms.uTime.value).toBeCloseTo(2.5, 4);
  });

  it('attaches deform3d vertex deformation to Lathe3D, Tube3D, and Primitive3D (not only plane/Extrude3D)', () => {
    const tube = stageLayerSchema.parse({
      id: 'tube-def',
      kind: 'model3d',
      name: 'Waving Tube',
      assembly3d: 'Tube3D',
      tubePoints: [{ x: 0, y: 0, z: 0 }, { x: 0, y: -0.5, z: 0 }, { x: 0, y: -0.9, z: 0 }],
      deform3d: { windStrength: 0.75, windSpeed: 1.4, anchor: 'top' },
    });
    const sphere = stageLayerSchema.parse({
      id: 'sphere-def',
      kind: 'model3d',
      name: 'Twisting Sphere',
      assembly3d: 'Primitive3D',
      primitiveShape: 'sphere',
      deform3d: { twist: 0.6, bend: 0.3, anchor: 'bottom' },
    });
    const tubeGroup = buildProceduralForegroundGroup(tube);
    const sphereGroup = buildProceduralForegroundGroup(sphere);
    expect(typeof tubeGroup.userData.update).toBe('function');
    expect(typeof sphereGroup.userData.update).toBe('function');
  });
});
