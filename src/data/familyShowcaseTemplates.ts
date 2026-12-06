import { buildRigLayers, BUILTIN_RIGS } from '../ai/rigLibrary';
import { fitDocToSafeZone } from '../ops/safeZoneEngine';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';
import type { StarterTemplate } from './starterProjects';

function parseFamilyDoc(raw: unknown): MotionDoc {
  return fitDocToSafeZone(motionDocSchema.parse(raw), {
    allowResize: true,
    respectLocks: false,
    decollide: true,
  }).doc;
}

function makeFamily1SaasDemo(): StarterTemplate {
  return {
    id: 'family-saas-25d-demo',
    label: 'Family 1 · SaaS & 2.5D UI Demo',
    tagline: '16:9 · PromptSearchBar · camera2dPath Pan-Zoom · BrowserFrame · Particle Burst',
    doc: parseFamilyDoc({
      title: 'Family 1 — SaaS & 2.5D UI Demo',
      templateId: 'family-saas-25d-demo',
      format: { aspectRatio: '16:9', fps: 30 },
      renderMode: '2.5dSpatial',
      background: { stageMood: 'alabasterGrid', family: 'grid', preset: 'swissHairlineGrid' },
      typography: { archetype: 'geometricModern' },
      audio: { soundPack: 'cleanGlass', bpm: 120, voiceoverEnabled: false },
      beats: [
        {
          id: 'f1-b1',
          role: 'hook',
          displayName: '01 · PromptBar & Highlight',
          durationSec: 3.4,
          layers: [
            { id: 'f1-h1', kind: 'text', textRole: 'hero', text: 'Ship ==smarter== workflows', x: 50, y: 34, widthPct: 76, fontSizeMu: 8.6, entrance: 'wordFocusDim' },
            { id: 'f1-p1', kind: 'widget', widgetKind: 'PromptSearchBar', x: 50, y: 66, widthPct: 58, entrance: 'wordBlurRise', delaySec: 0.25, widgetData: { primaryText: 'Automate release notes & deploy...', secondaryText: 'Generate' } },
          ],
        },
        {
          id: 'f1-b2',
          role: 'mechanism',
          displayName: '02 · camera2dPath Focus + Cursor',
          durationSec: 4.0,
          camera: {
            camera2dPath: [
              { atPct: 0, zoom: 1, panXPct: 0, panYPct: 0, easing: 'easeInOut' },
              { atPct: 0.45, zoom: 1.45, panXPct: -8, panYPct: 6, rotYDeg: 3, easing: 'easeInOut' },
              { atPct: 1, zoom: 1.08, panXPct: 6, panYPct: -4, rotYDeg: -2, easing: 'easeInOut' },
            ],
          },
          layers: [
            { id: 'f1-card', kind: 'widget', widgetKind: 'SparklineTrend', x: 50, y: 50, widthPct: 52, entrance: 'popSpring', glassmorphic: { enabled: true, blurPx: 18, tintOpacity: 0.22, borderOpacity: 0.45, cornerRadius: 20 }, widgetData: { primaryText: '$48,920', secondaryText: 'Monthly Recurring', values: [22, 31, 29, 44, 58, 72] } },
            { id: 'f1-cur', kind: 'cursor', x: 58, y: 56, widthPct: 6, targetLayerId: 'f1-card', clickAtSec: 1.8 },
          ],
        },
        {
          id: 'f1-b3',
          role: 'rule',
          displayName: '03 · Browser + CodeCollab + Connector',
          durationSec: 3.8,
          layers: [
            { id: 'f1-br', kind: 'widget', widgetKind: 'BrowserFrame', x: 28, y: 50, widthPct: 38, entrance: 'wordBlurRise', widgetData: { primaryText: 'app.studio.dev/live', secondaryText: 'Live Preview Ready' } },
            { id: 'f1-cc', kind: 'widget', widgetKind: 'CodeCollabWindow', x: 72, y: 50, widthPct: 38, entrance: 'wordBlurRise', delaySec: 0.2, widgetData: { primaryText: 'const v = await render(doc);', secondaryText: 'Maya, Leo' } },
            { id: 'f1-cn', kind: 'connector', x: 50, y: 50, widthPct: 14, connectorFromLayerId: 'f1-br', connectorToLayerId: 'f1-cc', connectorPulse: true },
          ],
        },
        {
          id: 'f1-b4',
          role: 'cta',
          displayName: '04 · AutoLayout Grid + Particle Burst',
          durationSec: 3.4,
          layers: [
            { id: 'f1-grid', kind: 'shape', shapeKind: 'highlightBlock', x: 50, y: 50, widthPct: 68, heightScale: 1.25, fillMode: 'glass', autoLayout: { mode: 'grid', columns: 2, gapPct: 3, paddingPct: 3, sizing: 'fixed' } },
            { id: 'f1-t1', kind: 'text', textRole: 'subtitle', text: '1:1 Stage & MP4', layoutParentId: 'f1-grid', fontSizeMu: 4.2, colorTone: 'primary' },
            { id: 'f1-t2', kind: 'text', textRole: 'subtitle', text: 'Deterministic 60fps', layoutParentId: 'f1-grid', fontSizeMu: 4.2, colorTone: 'accent' },
            { id: 'f1-pt', kind: 'shape', shapeKind: 'particleBurst', x: 50, y: 48, widthPct: 48, heightScale: 1, colorTone: 'accent', particleConfig: { preset: 'confettiPop', count: 32, seed: 11, spread: 1.25, triggerAtPct: 0.12, gravity: 0.3 } },
          ],
        },
      ],
    }),
  };
}

function makeFamily2LiquidGlass(): StarterTemplate {
  return {
    id: 'family-liquid-glass',
    label: 'Family 2 · Liquid Glass & Soft Aurora',
    tagline: '16:9 · liquidGlass GLSL · Optical Frosted Cards · Rack Focus · OrbitRing',
    doc: parseFamilyDoc({
      title: 'Family 2 — Liquid Glass & Soft Aurora',
      templateId: 'family-liquid-glass',
      format: { aspectRatio: '16:9', fps: 30 },
      renderMode: 'hybridCinema',
      background: { stageMood: 'studioCycloramaWhite', family: 'shader', preset: 'softAuroraEdge' },
      typography: { archetype: 'precisionGrotesk' },
      audio: { soundPack: 'cleanGlass', bpm: 110, voiceoverEnabled: false },
      beats: [
        {
          id: 'f2-b1',
          role: 'hook',
          displayName: '01 · liquidGlass GLSL Lens',
          durationSec: 3.6,
          layers: [
            { id: 'f2-sh', kind: 'model3d', assembly3d: 'ShaderStage3D', shaderPreset: 'liquidGlass', shaderIntensity: 1.15, x: 50, y: 50, widthPct: 44, z: 4 },
            { id: 'f2-h1', kind: 'text', textRole: 'hero', text: 'Refractive *Liquid Glass*', x: 50, y: 50, widthPct: 68, z: 14, fontSizeMu: 7.8, entrance: 'focusPull' },
          ],
        },
        {
          id: 'f2-b2',
          role: 'mechanism',
          displayName: '02 · Frosted Cards & Rack Focus',
          durationSec: 3.8,
          camera: { dof: 0.45, focusAnchorA: 'f2-bg-pill', focusAnchorB: 'f2-fg-ring', focusRackSec: 2.2 },
          layers: [
            { id: 'f2-bg-pill', kind: 'shape', shapeKind: 'circleOrb', x: 24, y: 42, widthPct: 24, z: -40, colorTone: 'accent' },
            { id: 'f2-fg-ring', kind: 'widget', widgetKind: 'DonutRingChart', x: 50, y: 50, widthPct: 42, z: 18, glassmorphic: { enabled: true, blurPx: 20, tintOpacity: 0.28, borderOpacity: 0.55, cornerRadius: 24 }, widgetData: { primaryText: '94%', secondaryText: 'Optical Clarity', values: [94] } },
          ],
        },
        {
          id: 'f2-b3',
          role: 'cta',
          displayName: '03 · OrbitRing + Candlestick',
          durationSec: 3.8,
          layers: [
            { id: 'f2-orb', kind: 'duplicator', duplicatorDistribution: 'orbitRing', x: 28, y: 50, widthPct: 36, duplicatorRadiusPct: 22, duplicatorItems: [{ label: 'SOL' }, { label: 'BTC' }, { label: 'ETH' }, { label: 'USDC' }] },
            { id: 'f2-ch', kind: 'widget', widgetKind: 'CandlestickChart', x: 68, y: 50, widthPct: 44, glassmorphic: { enabled: true, blurPx: 16, tintOpacity: 0.24, borderOpacity: 0.48, cornerRadius: 20 }, widgetData: { primaryText: 'BTC / USD', secondaryText: '+8.4%', values: [62, 65, 63, 69, 74, 79] } },
          ],
        },
      ],
    }),
  };
}

function makeFamily3PointCloudAnd3D(): StarterTemplate {
  return {
    id: 'family-3d-pointcloud-glsl',
    label: 'Family 3 · 3D Clay, Stipple & GLSL',
    tagline: '16:9 · VoxelSwarm3D Stipple · Group3D + Lathe3D · ShaderStage3D + CSG3D',
    doc: parseFamilyDoc({
      title: 'Family 3 — 3D Clay, Stipple & GLSL',
      templateId: 'family-3d-pointcloud-glsl',
      format: { aspectRatio: '16:9', fps: 30 },
      renderMode: '3dTactileClay',
      background: { stageMood: 'studioCycloramaWhite', family: 'grid', preset: 'swissHairlineGrid', lightingRig: 'flatCatalog' },
      typography: { archetype: 'swissKinetic' },
      audio: { soundPack: 'warmTactile', bpm: 120, voiceoverEnabled: false },
      beats: [
        {
          id: 'f3-b1',
          role: 'hook',
          displayName: '01 · Stipple Point-Cloud Globe',
          durationSec: 3.6,
          layers: [
            { id: 'f3-sw', kind: 'model3d', assembly3d: 'VoxelSwarm3D', swarmSource: 'earthContinents', pointSamplingMode: 'poisson', particleTier: 'massive', particleCount: 900, depthFade: 0.6, x: 34, y: 52, widthPct: 38 },
            { id: 'f3-t1', kind: 'text', textRole: 'hero', text: 'Deterministic *Point Clouds*', x: 70, y: 50, widthPct: 36, fontSizeMu: 6.4, align: 'left', entrance: 'wordBlurRise' },
          ],
        },
        {
          id: 'f3-b2',
          role: 'mechanism',
          displayName: '02 · Group3D + RadialArray + SplineCam',
          durationSec: 3.8,
          camera: { splinePoints: [{ x: 0, y: 0.4, z: 5.5 }, { x: 1.6, y: 0.9, z: 4.8 }, { x: -0.6, y: 0.3, z: 5.2 }] },
          layers: [
            {
              id: 'f3-grp', kind: 'model3d', assembly3d: 'Group3D', x: 50, y: 52, widthPct: 46,
              parts3d: [
                { id: 'core', kind: 'Lathe3D', primitiveColor: '#3B82F6', latheProfile: [{ r: 0.1, y: -0.9 }, { r: 0.7, y: -0.3 }, { r: 0.5, y: 0.5 }, { r: 0.15, y: 0.9 }] },
                { id: 'petals', kind: 'Primitive3D', primitiveShape: 'capsule', primitiveColor: '#F59E0B', position: [0, 0, 0], scale: [0.22, 0.55, 0.22], radialArray: { count: 8, radius: 1.25, phaseStep: 0.78, yOffset: 0, tiltOutDeg: 25, jitterSeed: 3 } },
              ],
            },
          ],
        },
        {
          id: 'f3-b3',
          role: 'cta',
          displayName: '03 · LiquidChrome & CSG3D',
          durationSec: 3.4,
          backgroundOverride: { enabled: true, stageMood: 'obsidianInk', family: 'shader', preset: 'auroraCurtains' },
          layers: [
            { id: 'f3-lc', kind: 'model3d', assembly3d: 'ShaderStage3D', shaderPreset: 'liquidChrome', x: 34, y: 50, widthPct: 34 },
            { id: 'f3-csg', kind: 'model3d', assembly3d: 'CSG3D', csgOperation: 'subtract', csgBaseShape: 'box', csgToolShape: 'sphere', x: 68, y: 50, widthPct: 32 },
          ],
        },
      ],
    }),
  };
}

function makeFamily4EditorialVectorMedia(): StarterTemplate {
  return {
    id: 'family-editorial-vector-media',
    label: 'Family 4 · Editorial Type, Vectors & Media',
    tagline: '9:16 · WordFocusDim · Vector Trim + DustPuff · MasonryGrid + Shaped Media Slots',
    doc: parseFamilyDoc({
      title: 'Family 4 — Editorial Type, Vectors & Media',
      templateId: 'family-editorial-vector-media',
      format: { aspectRatio: '9:16', fps: 30 },
      renderMode: '2dMinimal',
      background: { stageMood: 'warmPaper', family: 'materialStock', preset: 'warmPaperClassic' },
      typography: { archetype: 'editorialAuthority' },
      audio: { soundPack: 'editorialAnalog', bpm: 97, voiceoverEnabled: false },
      beats: [
        {
          id: 'f4-b1',
          role: 'hook',
          displayName: '01 · WordFocusDim & Markup',
          durationSec: 3.4,
          layers: [
            { id: 'f4-h1', kind: 'text', textRole: 'hero', text: '~~Static slides~~ / *Living* / ==Typography==', x: 50, y: 46, widthPct: 82, fontSizeMu: 8.2, entrance: 'wordFocusDim' },
            { id: 'f4-sub', kind: 'text', textRole: 'subtitle', text: 'Typewriter caret + editorial rhythm', x: 50, y: 70, widthPct: 76, fontSizeMu: 3.8, entrance: 'typewriterCursor', delaySec: 0.4 },
          ],
        },
        {
          id: 'f4-b2',
          role: 'mechanism',
          displayName: '02 · Vector Trim + DustPuff',
          durationSec: 3.4,
          layers: [
            { id: 'f4-vec', kind: 'vector', vectorPrimitive: 'star', x: 50, y: 46, widthPct: 48, vectorStroke: { kind: 'solid', color: '#1E293B' }, vectorStrokeWidth: 5, vectorTrimEnd: 1, motionKeyframes: [{ id: 'f4-vk0', timeSec: 0, channel: 'vectorTrimEnd', value: 0, easing: 'easeInOut' }, { id: 'f4-vk1', timeSec: 1.6, channel: 'vectorTrimEnd', value: 1, easing: 'easeInOut' }] },
            { id: 'f4-dp', kind: 'shape', shapeKind: 'particleBurst', x: 50, y: 66, widthPct: 54, particleConfig: { preset: 'dustPuff', count: 18, seed: 5, spread: 1.1, triggerAtPct: 0.35, gravity: -0.15 } },
          ],
        },
        {
          id: 'f4-b3',
          role: 'cta',
          displayName: '03 · Shaped Media Slots & Masonry',
          durationSec: 3.6,
          layers: [
            { id: 'f4-m1', kind: 'media', mediaKind: 'placeholder', placeholderLabel: 'Hero Photo (Squircle)', mediaShape: 'squircle', mediaFit: 'cover', x: 32, y: 36, widthPct: 38, heightScale: 1.1 },
            { id: 'f4-m2', kind: 'media', mediaKind: 'placeholder', placeholderLabel: 'Portrait (Arch)', mediaShape: 'arch', mediaFit: 'cover', x: 68, y: 44, widthPct: 36, heightScale: 1.2 },
            { id: 'f4-dup', kind: 'duplicator', duplicatorDistribution: 'masonryGrid', x: 50, y: 74, widthPct: 78, duplicatorColumns: 3, duplicatorItems: [{ label: '01' }, { label: '02' }, { label: '03' }] },
          ],
        },
      ],
    }),
  };
}

function makeFamily5CharacterRigs(): StarterTemplate {
  const humanoid = BUILTIN_RIGS.find((r) => r.id === 'humanoid-editorial')!;
  const mecha = BUILTIN_RIGS.find((r) => r.id === 'mecha-bot')!;
  return {
    id: 'family-character-rigs',
    label: 'Family 5 · Character Rigs & Storytelling',
    tagline: '16:9 · SpringBones + FaceRig · Squash & Stretch · ChatThread',
    doc: parseFamilyDoc({
      title: 'Family 5 — Character Rigs & Storytelling',
      templateId: 'family-character-rigs',
      format: { aspectRatio: '16:9', fps: 30 },
      renderMode: '2dMinimal',
      background: { stageMood: 'editorialIvory', family: 'materialStock', preset: 'cottonRagWatercolor' },
      typography: { archetype: 'humanistCreator' },
      audio: { soundPack: 'warmTactile', bpm: 110, voiceoverEnabled: false },
      beats: [
        {
          id: 'f5-b1',
          role: 'hook',
          displayName: '01 · Editorial Rig (Spring + Blink)',
          durationSec: 3.8,
          layers: [
            ...buildRigLayers('f5-b1', humanoid, { x: 30, y: 54, widthPct: 24, aspectRatio: '16:9', clipId: 'wave' }),
            { id: 'f5-h1', kind: 'text', textRole: 'hero', text: 'Rigged *characters* / built from data', x: 68, y: 48, widthPct: 44, fontSizeMu: 6.4, align: 'left', entrance: 'wordBlurRise' },
          ],
        },
        {
          id: 'f5-b2',
          role: 'cta',
          displayName: '02 · Mecha Bot + ChatThread',
          durationSec: 3.8,
          layers: [
            ...buildRigLayers('f5-b2', mecha, { x: 28, y: 54, widthPct: 24, aspectRatio: '16:9', clipId: 'hover' }),
            { id: 'f5-ch', kind: 'widget', widgetKind: 'ChatSequence', x: 68, y: 50, widthPct: 44, entrance: 'wordBlurRise', widgetData: { primaryText: 'Ready to animate your script?', secondaryText: 'Spring physics & IK active!' } },
          ],
        },
      ],
    }),
  };
}

export const FAMILY_SHOWCASE_TEMPLATES: StarterTemplate[] = [
  makeFamily1SaasDemo(),
  makeFamily2LiquidGlass(),
  makeFamily3PointCloudAnd3D(),
  makeFamily4EditorialVectorMedia(),
  makeFamily5CharacterRigs(),
];

export const FAMILY_SHOWCASE_IDS = new Set(FAMILY_SHOWCASE_TEMPLATES.map((t) => t.id));
