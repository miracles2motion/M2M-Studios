import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildProceduralForegroundGroup,
  proceduralForegroundSignature,
  updateProceduralForegroundGroup,
} from '../stage/three/proceduralForeground3d';
import { decomposeWidgetToLayers } from '../stage/widgets/widgetDecompose';
import { isRetiredAsset } from '../ops/creationPolicy';
import { importProjectJson } from '../export/projectJson';
import { normalizeLayerDialect } from '../ai/studioEdits';
import { createStudio3DMaterial } from '../stage/three/materials3d';
import { patchFresnelGlassFragment, patchFresnelGlassVertex } from '../stage/three/fresnelGlass';
import { patchDeformVertex } from '../stage/three/deform3d';
import { buildTubeGeometry } from '../stage/three/proceduralGeometry3d';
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

  it('builds Group3D assemblies in shared 3D space with parentPartId, deform3d, and transparency', () => {
    const layer = stageLayerSchema.parse({
      id: 'jelly-group',
      kind: 'model3d',
      name: 'Shared Space Creature',
      assembly3d: 'Group3D',
      parts3d: [
        {
          id: 'bell',
          kind: 'Lathe3D',
          latheProfile: [{ r: 0, y: 0.4 }, { r: 0.5, y: 0 }, { r: 0, y: 0.1 }],
          opacity: 0.6,
          doubleSided: true,
          deform3d: { cup: 0.25, windStrength: 0.5, windSpeed: 1.2, anchor: 'top' },
        },
        {
          id: 'tentacle-1',
          parentPartId: 'bell',
          kind: 'Tube3D',
          position: [0.35, 0, 0.2],
          tubePoints: [{ x: 0, y: 0, z: 0 }, { x: 0.05, y: -0.6, z: 0.05 }, { x: -0.05, y: -1.2, z: 0 }],
          tubeRadius: 0.025,
          deform3d: { windStrength: 0.9, windSpeed: 1.1, anchor: 'top' },
        },
      ],
    });
    const group = buildProceduralForegroundGroup(layer);
    expect(isRetiredAsset(layer)).toBe(false);
    expect(group.userData.proceduralKind).toBe('Group3D');
    expect(typeof group.userData.update).toBe('function');
    expect(() => updateProceduralForegroundGroup(group, layer, 1.25, { filmTimeSec: 1.25, bpm: 120 })).not.toThrow();
    const imported = importProjectJson(JSON.stringify({ title: 'Group3D Test', beats: [{ id: 'b1', layers: [layer] }] }));
    expect(imported.doc.beats[0].layers[0].assembly3d).toBe('Group3D');
  });

  it('resolves Group3D partTemplates3d with per-part position, color, and deform3d overrides', () => {
    const layer = stageLayerSchema.parse({
      id: 'jelly-templated',
      kind: 'model3d',
      name: 'Templated Creature',
      assembly3d: 'Group3D',
      partTemplates3d: {
        leg: {
          kind: 'Tube3D',
          tubePoints: [{ x: 0, y: 0, z: 0 }, { x: 0.1, y: -0.5, z: 0 }, { x: 0, y: -1, z: 0 }],
          tubeRadius: 0.02,
          material3d: 'glossyVinylToy',
          primitiveColor: '#00F5D4',
          emissiveColor: '#00F5D4',
          emissiveIntensity: 1.2,
          deform3d: { windStrength: 0.9, windSpeed: 1.0, anchor: 'top' },
        },
      },
      parts3d: [
        { id: 'leg-a', templateId: 'leg', position: [0.4, 0, 0] },
        { id: 'leg-b', templateId: 'leg', position: [-0.4, 0, 0], primitiveColor: '#FF4D8D', deform3d: { windStrength: 0.95, windSpeed: 1.5, anchor: 'top' } },
      ],
    });
    const group = buildProceduralForegroundGroup(layer);
    expect(group.userData.proceduralKind).toBe('Group3D');
    expect(group.getObjectByName('group3d-part-leg-a')).toBeTruthy();
    expect(group.getObjectByName('group3d-part-leg-b')).toBeTruthy();
    expect(() => updateProceduralForegroundGroup(group, layer, 1.0, { filmTimeSec: 1.0, bpm: 120 })).not.toThrow();
  });

  it('supports fresnelGlass material, Tube3D tubeTaper, Group3D renderOrder, and deform3d radialPulse', () => {
    const mat = createStudio3DMaterial({ preset: 'fresnelGlass', colorHex: '#00F5D4', opacity: 0.7 });
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.customProgramCacheKey()).toContain('fresnelGlass-v2');
    const fragPatched = patchFresnelGlassFragment('#include <common>\nvoid main() {\n#include <opaque_fragment>\n}');
    expect(fragPatched).toContain('uFresnelRimColor');

    const vertPatched = patchDeformVertex('#include <common>\nvoid main() {\n#include <beginnormal_vertex>\n#include <begin_vertex>\n}');
    expect(vertPatched).toContain('uDfRadial');

    const tapered = buildTubeGeometry(
      [{ x: 0, y: 0, z: 0 }, { x: 0, y: -0.5, z: 0 }, { x: 0, y: -1, z: 0 }],
      0.1,
      16,
      (g) => g,
      0.9,
    );
    const pos = tapered.getAttribute('position');
    const firstRingRadius = Math.hypot(pos.getX(0), pos.getZ(0));
    const lastRingIdx = pos.count - 1;
    const lastRingRadius = Math.hypot(pos.getX(lastRingIdx), pos.getZ(lastRingIdx));
    expect(lastRingRadius).toBeLessThan(firstRingRadius * 0.3);

    const layer = stageLayerSchema.parse({
      id: 'v3-upgrades',
      kind: 'model3d',
      assembly3d: 'Group3D',
      parts3d: [
        {
          id: 'core',
          kind: 'Primitive3D',
          primitiveShape: 'sphere',
          renderOrder: 1,
        },
        {
          id: 'shell',
          kind: 'Lathe3D',
          latheProfile: [{ r: 0, y: 0.4 }, { r: 0.5, y: 0 }, { r: 0, y: 0.1 }],
          material3d: 'fresnelGlass',
          opacity: 0.65,
          renderOrder: 3,
          deform3d: { radialPulse: 0.8, windSpeed: 1.2, anchor: 'top' },
        },
      ],
    });
    const group = buildProceduralForegroundGroup(layer);
    const corePart = group.getObjectByName('group3d-part-core');
    const shellPart = group.getObjectByName('group3d-part-shell');
    const coreMesh = corePart?.children[0] as THREE.Mesh;
    const shellMesh = shellPart?.children[0] as THREE.Mesh;
    expect(coreMesh.renderOrder).toBe(1);
    expect(shellMesh.renderOrder).toBe(3);
    expect(() => updateProceduralForegroundGroup(group, layer, 1.5, { filmTimeSec: 1.5, bpm: 120 })).not.toThrow();
  });

  it('supports Group3D radialArray, oscillate, fresnelGlass tipFade, and deform3d travelingWave + phaseOffset', () => {
    const vertGlass = patchFresnelGlassVertex('#include <common>\nvoid main() {\n#include <begin_vertex>\n}');
    expect(vertGlass).toContain('vFresnelUv = uv');
    const fragGlass = patchFresnelGlassFragment('#include <common>\nvoid main() {\n#include <opaque_fragment>\n}');
    expect(fragGlass).toContain('uFresnelTipFade');

    const vertDeform = patchDeformVertex('#include <common>\nvoid main() {\n#include <beginnormal_vertex>\n#include <begin_vertex>\n}');
    expect(vertDeform).toContain('uDfTravel');
    expect(vertDeform).toContain('uDfPhase');

    const layer = stageLayerSchema.parse({
      id: 'radial-jelly',
      kind: 'model3d',
      assembly3d: 'Group3D',
      parts3d: [
        {
          id: 'bell',
          kind: 'Lathe3D',
          latheProfile: [{ r: 0, y: 0.4 }, { r: 0.5, y: 0 }, { r: 0, y: 0.1 }],
          material3d: 'fresnelGlass',
          oscillate: { ampY: 0.08, ampScale: 0.04, speed: 1.4, phaseOffset: 0 },
          deform3d: { radialPulse: 0.85, windSpeed: 1.4, anchor: 'top' },
        },
        {
          id: 'tentacle-ring',
          parentPartId: 'bell',
          kind: 'Tube3D',
          tubePoints: [{ x: 0, y: 0, z: 0 }, { x: 0.08, y: -0.5, z: 0 }, { x: 0, y: -1.1, z: 0 }],
          tubeRadius: 0.02,
          tubeTaper: 0.9,
          material3d: 'fresnelGlass',
          tipFade: 0.85,
          radialArray: { count: 16, radius: 0.44, phaseStep: 0.25, yOffset: -0.02, tiltOutDeg: 10, jitterSeed: 42 },
          deform3d: { travelingWave: 0.9, windSpeed: 1.4, anchor: 'top' },
        },
      ],
    });
    const group = buildProceduralForegroundGroup(layer);
    expect(group.getObjectByName('group3d-part-tentacle-ring-0')).toBeTruthy();
    expect(group.getObjectByName('group3d-part-tentacle-ring-15')).toBeTruthy();
    expect(() => updateProceduralForegroundGroup(group, layer, 2.0, { filmTimeSec: 2.0, bpm: 120 })).not.toThrow();
  });

  it('infers Group3D part kind from geometry fields when kind is omitted', () => {
    const layer = stageLayerSchema.parse({
      id: 'inferred-group',
      kind: 'model3d',
      assembly3d: 'Group3D',
      parts3d: [
        {
          id: 'dome',
          latheProfile: [{ r: 0, y: 0.4 }, { r: 0.5, y: 0 }, { r: 0, y: 0.1 }],
        },
        {
          id: 'stem',
          tubePoints: [{ x: 0, y: 0, z: 0 }, { x: 0, y: -0.8, z: 0 }],
        },
      ],
    });
    const group = buildProceduralForegroundGroup(layer);
    const domeMesh = group.getObjectByName('group3d-part-dome')?.children[0] as THREE.Mesh;
    const stemMesh = group.getObjectByName('group3d-part-stem')?.children[0] as THREE.Mesh;
    expect(domeMesh.geometry.type).toBe('LatheGeometry');
    expect(stemMesh.geometry.type).toBe('TubeGeometry');
  });

  it('heals nested assembly3d objects, missing part ids, color alias, emissiveIntensity, and degree phaseStep in normalizeLayerDialect', () => {
    const normalized = normalizeLayerDialect({
      id: 'healed-group',
      kind: 'model3d',
      assembly3d: {
        kind: 'Group3D',
        parts3d: [
          {
            color: '#00F5D4',
            emissiveIntensity: 2.5,
            tubeRadius: 0.9,
            tubeTaper: 1.5,
            tipFade: 1.4,
            opacity: 1.2,
            renderOrder: 99,
            tubePoints: [{ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }],
            radialArray: { count: 80, radius: 5, phaseStep: 45 },
            oscillate: { ampY: 2, ampScale: 1, speed: 9 },
            deform3d: { radialPulse: 2, travelingWave: 1.5, windSpeed: 5, anchor: 'top' },
          },
        ],
      },
    });
    const parsed = stageLayerSchema.parse(normalized);
    expect(parsed.assembly3d).toBe('Group3D');
    expect(parsed.parts3d?.[0].id).toBe('part-1');
    expect(parsed.parts3d?.[0].primitiveColor).toBe('#00F5D4');
    expect(parsed.parts3d?.[0].emissiveIntensity).toBe(2);
    expect(parsed.parts3d?.[0].tubeRadius).toBe(0.3);
    expect(parsed.parts3d?.[0].tubeTaper).toBe(1);
    expect(parsed.parts3d?.[0].tipFade).toBe(1);
    expect(parsed.parts3d?.[0].opacity).toBe(1);
    expect(parsed.parts3d?.[0].renderOrder).toBe(50);
    expect(parsed.parts3d?.[0].radialArray?.count).toBe(48);
    expect(parsed.parts3d?.[0].radialArray?.radius).toBe(3);
    expect(parsed.parts3d?.[0].radialArray?.phaseStep).toBeCloseTo(Math.PI / 4, 4);
    expect(parsed.parts3d?.[0].oscillate?.ampScale).toBe(0.5);
    expect(parsed.parts3d?.[0].deform3d?.radialPulse).toBe(1);
    expect(parsed.parts3d?.[0].deform3d?.windSpeed).toBe(3);
  });

  it('inherits layer material3d, tipFade, and deform3d onto Group3D parts when omitted', () => {
    const layer = stageLayerSchema.parse({
      id: 'inherit-group',
      kind: 'model3d',
      assembly3d: 'Group3D',
      material3d: 'fresnelGlass',
      tipFade: 0.75,
      deform3d: { radialPulse: 0.6, windSpeed: 1.2, anchor: 'top' },
      parts3d: [
        {
          id: 'inherited-part',
          kind: 'Primitive3D',
          primitiveShape: 'sphere',
        },
      ],
    });
    const group = buildProceduralForegroundGroup(layer);
    const mesh = group.getObjectByName('group3d-part-inherited-part')?.children[0] as THREE.Mesh;
    const mat = mesh.material as THREE.MeshPhysicalMaterial;
    expect(mat.customProgramCacheKey()).toContain('fresnelGlass-v2');
    expect(mat.customProgramCacheKey()).toContain('deform3d');
    expect(mat.userData.fresnelUniforms.uFresnelTipFade.value).toBeCloseTo(0.75, 4);
    expect(typeof group.userData.update).toBe('function');
  });
});
