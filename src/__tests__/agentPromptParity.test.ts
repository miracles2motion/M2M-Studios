import { describe, expect, it } from 'vitest';
import { buildMotionStageSystemPrompt } from '../openui/motionStageLibrary';
import { buildStoryboardSystemPrompt } from '../openui/chatRailLibrary';
import { buildStaticBuildContext } from '../ai/buildContext';
import {
  componentSlotSchema,
  lightingRigSchema,
  layerEasingSchema,
  envPresetSchema,
  material3dPresetSchema,
  primitive3dShapeSchema,
} from '../types/motionDoc';

describe('In-App Agent Prompt Parity with Engine Capabilities', () => {
  const prompt = buildMotionStageSystemPrompt({
    editMode: false,
    currentOpenUiProgram: 'root = MotionVideo()',
    lockedSummary: [],
  });

  it('exposes every material3dPreset, primitiveShape, lightingRig, and componentSlot field to the in-app agent', () => {
    for (const preset of material3dPresetSchema.options) expect(prompt).toContain(preset);
    for (const shape of primitive3dShapeSchema.options) expect(prompt).toContain(shape);
    for (const rig of lightingRigSchema.options) expect(prompt).toContain(rig);
    // envPreset must carry every value from envPresetSchema — including the
    // v0.14.4 physicalSky entry (UI prompt and schema stay in lockstep).
    for (const preset of envPresetSchema.options) expect(prompt).toContain(preset);
    for (const field of componentSlotSchema.shape.field.options) expect(prompt).toContain(field);
  });

  it('exposes all V2/V3 3D assemblies, deform3d modes, Group3D modifiers, and widget/postFx features', () => {
    const requiredFeatures = [
      'Group3D',
      'parts3d',
      'partTemplates3d',
      'radialArray',
      'oscillate',
      'renderOrder',
      'Lathe3D',
      'Tube3D',
      'tubeTaper',
      'Extrude3D',
      'CSG3D',
      'ShaderStage3D',
      'customFragmentShader',
      'VoxelSwarm3D',
      'particleSize',
      'swarmSource',
      'earthContinents',
      'colorGradient',
      'depthFade',
      'backfaceOpacity',
      'fresnelGlass',
      'tipFade',
      'deform3d',
      'radialPulse',
      'travelingWave',
      'phaseOffset',
      'splinePath3dPoints',
      'materialGraph',
      'postFx',
      'cardChrome',
      'widgetReveal',
    ];
    for (const token of requiredFeatures) {
      expect(prompt).toContain(token);
    }
  });

  it('keeps reference-video vision gating and honest planning in the in-app agent', () => {
    const storyboard = buildStoryboardSystemPrompt({ aspectRatio: '9:16', renderMode: '2.5dSpatial' });
    expect(storyboard).toContain('BYOK Vault');
    expect(storyboard).toContain('never invent a visual clone');
  });

  it('exposes native SVG, proportional ticks and every easing to both authoring prompts', () => {
    const director = buildStaticBuildContext().map((block) => block.text).join(' ');
    for (const easing of layerEasingSchema.options) { expect(prompt).toContain(easing); expect(director).toContain(easing); }
    expect(prompt).toContain('Native svg compiles to editable grouped vectors');
    expect(prompt).toContain('radialTicks fits radii proportionally');
    expect(director).toContain('motionSignature.easing');
    expect(director).toContain('reading-order stagger');
  });

  it('exposes Milestone B demo choreography (live frames, cursor waypoints, follow-zoom, recipes)', () => {
    const requiredFeatures = [
      'CursorLayer',
      'cursorChoreography',
      'waypoints',
      'keystroke',
      'cursorFollowZoom',
      'frameAssetLayerId',
      'stampShotRecipe',
      'hookReveal',
      'bentoProof',
      'uiZoomTour',
      'logoResolve',
    ];
    for (const token of requiredFeatures) {
      expect(prompt).toContain(token);
    }
  });
});
