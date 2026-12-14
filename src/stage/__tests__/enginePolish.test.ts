import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { motionDocSchema, resolveAutoLayoutDoc, stageLayerSchema, type StageLayer } from '../../types/motionDoc';
import { serializeDocForAi } from '../../ai/coDirectorBrain';
import { resolveBeatEffectiveDoc } from '../stageContrast';
import { measureTextBox, resolveTextLineHeight } from '../textMeasure';
import { unscaledLayerBoxPx } from '../../types/layerBoxModel';
import { estimateLayoutHeightPct } from '../../types/layoutContainers';
import { computeParticles2D, particle2dGlyphGeometry, particle2dPalette, particle2dSizeScale } from '../particle2dEngine';
import { above3dShadowPlan } from '../three/above3dShadow';
import { applyEnvironmentToGroup, getProceduralStudioEnvMap, layerReflectionPreset, reflectionEnvKey, resolveEnvBounce } from '../three/materials3d';
import { proceduralForegroundSignature } from '../three/proceduralForeground3d';
import { isolateUploadedGlbMaterials } from '../three/uploadedGlb';

const layer = (patch: Record<string, unknown> = {}) => stageLayerSchema.parse({ id: 'layer', kind: 'text', text: 'One / Two', ...patch });
const doc = (background: Record<string, unknown> = {}, layers: StageLayer[] = [], override?: Record<string, unknown>) => motionDocSchema.parse({
  title: 'Engine polish', format: { aspectRatio: '16:9' }, background,
  beats: [{ id: 'beat', durationSec: 4, layers, ...(override ? { backgroundOverride: override } : {}) }],
});

const pixel = (texture: THREE.DataTexture, u: number, v: number) => {
  const x = Math.round(u * (texture.image.width - 1));
  const y = Math.round((1 - v) * (texture.image.height - 1));
  const offset = (y * texture.image.width + x) * 4;
  return Array.from(texture.image.data!.slice(offset, offset + 4)) as number[];
};

describe('targeted engine polish schema and compatibility', () => {
  it('accepts exact bounds and rejects invalid hex/ranges without inventing legacy fields', () => {
    for (const value of [0, 0.6, 2]) expect(layer({ kind: 'model3d', envBounceIntensity: value }).envBounceIntensity).toBe(value);
    for (const value of [-0.01, 2.01]) expect(stageLayerSchema.safeParse({ id: 'x', kind: 'model3d', envBounceIntensity: value }).success).toBe(false);
    for (const value of ['#abc', '#1234567', 'red', '#GG0000']) expect(stageLayerSchema.safeParse({ id: 'x', kind: 'model3d', envBounceColor: value }).success).toBe(false);
    for (const value of [0.7, 1.0, 2.4]) expect(layer({ lineHeight: value }).lineHeight).toBe(value);
    for (const value of [0.69, 2.41]) expect(stageLayerSchema.safeParse({ id: 'x', kind: 'text', lineHeight: value }).success).toBe(false);
    const config = { preset: 'confettiPop', colors: ['#00FFAA', '#abcdef'], sizeScale: 3 };
    expect(layer({ kind: 'shape', shapeKind: 'particleBurst', particleConfig: config }).particleConfig).toMatchObject(config);
    for (const colors of [[], Array(9).fill('#123456'), ['#abc'], ['#1234567'], ['red']]) expect(stageLayerSchema.safeParse({ id: 'x', kind: 'shape', particleConfig: { colors } }).success).toBe(false);
    for (const sizeScale of [0.49, 3.01]) expect(stageLayerSchema.safeParse({ id: 'x', kind: 'shape', particleConfig: { sizeScale } }).success).toBe(false);
    expect(layer({ kind: 'shape', particleConfig: {} }).particleConfig?.sizeScale).toBe(1);
    expect(layer({ kind: 'shape', particleConfig: {} }).particleConfig?.colors).toBeUndefined();
    expect(layer().lineHeight).toBeUndefined();
    expect(doc().background.envBounceColor).toBeUndefined();
    expect(doc().background.envBounceIntensity).toBeUndefined();
    expect(motionDocSchema.safeParse({ title: 'bad', background: { envBounceColor: '#abc' } }).success).toBe(false);
    expect(motionDocSchema.safeParse({ title: 'bad', beats: [{ id: 'b', backgroundOverride: { envBounceIntensity: 3 } }] }).success).toBe(false);
  });

  it('inherits bounce color and intensity independently across document, beat and layer', () => {
    const base = doc({ envPreset: 'highContrastChrome', envBounceColor: '#AABBCC', envBounceIntensity: 1.4 }, [], { enabled: true, envBounceColor: '#112233' });
    const effective = resolveBeatEffectiveDoc(base, base.beats[0]);
    expect(effective.background.envBounceColor).toBe('#112233');
    expect(effective.background.envBounceIntensity).toBe(1.4);
    const disabled = { ...base.beats[0], backgroundOverride: { ...base.beats[0].backgroundOverride!, enabled: false } };
    expect(resolveBeatEffectiveDoc(base, disabled).background.envBounceColor).toBe('#AABBCC');
    expect(resolveEnvBounce(effective.background, { envBounceColor: '#FF0000' })).toEqual({ envBounceColor: '#FF0000', envBounceIntensity: 1.4 });
    expect(resolveEnvBounce(effective.background, { envBounceIntensity: 0 })).toEqual({ envBounceColor: '#112233', envBounceIntensity: 0 });
    expect(resolveEnvBounce({ envBounceColor: '#abcdef' })).toEqual({ envBounceColor: '#ABCDEF', envBounceIntensity: 0.6 });
    expect(resolveEnvBounce({ envBounceColor: '#ABCDEF', envBounceIntensity: 9 })).toEqual({ envBounceColor: '#ABCDEF', envBounceIntensity: 2 });
    expect(layerReflectionPreset({}, {})).toBeUndefined();
    expect(layerReflectionPreset({}, { envBounceColor: '#123456' })).toBe('studio');
    expect(layerReflectionPreset({ envPreset: 'warmEditorial' }, { reflectionEnv: 'none' })).toBe('warmEditorial');
  });
});

describe('brand bounce HDRI', () => {
  it('keeps legacy textures identical, keys variants deterministically and tints a rear/lower card', () => {
    const base = getProceduralStudioEnvMap('highContrastChrome');
    expect(getProceduralStudioEnvMap('highContrastChrome', { envBounceIntensity: 2 })).toBe(base);
    expect(getProceduralStudioEnvMap('highContrastChrome', { envBounceColor: '#FF0000', envBounceIntensity: 0 })).toBe(base);
    const red = getProceduralStudioEnvMap('highContrastChrome', { envBounceColor: '#FF0000' });
    const blue = getProceduralStudioEnvMap('highContrastChrome', { envBounceColor: '#0000FF' });
    expect(getProceduralStudioEnvMap('highContrastChrome', { envBounceColor: '#ff0000', envBounceIntensity: 0.6 })).toBe(red);
    expect(reflectionEnvKey('studioSoftbox')).toBe(reflectionEnvKey('studio'));
    expect(red).not.toBe(base); expect(blue).not.toBe(red);
    expect(pixel(red, 0.53, 0.28)[0]).toBeGreaterThan(pixel(base, 0.53, 0.28)[0] + 2);
    expect(pixel(blue, 0.53, 0.28)[2]).toBeGreaterThan(pixel(base, 0.53, 0.28)[2] + 2);
    expect(pixel(red, 0.05, 0.95)).toEqual(pixel(base, 0.05, 0.95));
    const strong = getProceduralStudioEnvMap('highContrastChrome', { envBounceColor: '#FF0000', envBounceIntensity: 1.2 });
    expect(pixel(strong, 0.53, 0.28)[0] - pixel(base, 0.53, 0.28)[0]).toBeCloseTo(2 * (pixel(red, 0.53, 0.28)[0] - pixel(base, 0.53, 0.28)[0]), 6);
  });

  it('isolates cached GLB material instances without cloning shared geometry or textures', () => {
    const geometry = new THREE.BoxGeometry();
    const material = new THREE.MeshStandardMaterial({ color: '#FFFFFF', envMapIntensity: 0.7 });
    const second = new THREE.MeshStandardMaterial({ color: '#000000' });
    const root = new THREE.Group(); root.add(new THREE.Mesh(geometry, material), new THREE.Mesh(geometry, [material, second]));
    const cloneA = root.clone(true); const cloneB = root.clone(true);
    isolateUploadedGlbMaterials(cloneA); isolateUploadedGlbMaterials(cloneB);
    const a = cloneA.children[0] as THREE.Mesh; const b = cloneB.children[0] as THREE.Mesh;
    const a2 = cloneA.children[1] as THREE.Mesh;
    expect(a.material).not.toBe(material); expect(a.material).not.toBe(b.material);
    expect((a2.material as THREE.Material[])[0]).toBe(a.material);
    expect((a2.material as THREE.Material[])[1]).not.toBe(second);
    expect(a.geometry).toBe(geometry); expect(geometry.userData.sharedGeometry).toBe(true);
    applyEnvironmentToGroup(cloneA, 'highContrastChrome', 1.5, { envBounceColor: '#00FF00' });
    expect((a.material as THREE.MeshStandardMaterial).envMap).not.toBe((b.material as THREE.MeshStandardMaterial).envMap);
    expect(material.envMap).toBeNull(); expect(material.envMapIntensity).toBe(0.7);
  });

  it('updates material maps and restores material baselines when a bounce is removed', () => {
    const baseline = getProceduralStudioEnvMap('studio');
    const material = new THREE.MeshPhysicalMaterial({ envMap: baseline, envMapIntensity: 0.7 });
    const group = new THREE.Group(); group.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
    applyEnvironmentToGroup(group, 'highContrastChrome', 1.5, resolveEnvBounce({ envBounceColor: '#00FF00' }));
    expect(material.envMap).toBe(getProceduralStudioEnvMap('highContrastChrome', { envBounceColor: '#00FF00' }));
    expect(material.envMapIntensity).toBeCloseTo(1.05);
    applyEnvironmentToGroup(group, undefined, undefined);
    expect(material.envMap).toBe(baseline); expect(material.envMapIntensity).toBe(0.7);
    const authored = layer({ kind: 'model3d', assembly3d: 'Primitive3D', envBounceColor: '#00FF00' });
    expect(proceduralForegroundSignature(authored)).not.toBe(proceduralForegroundSignature({ ...authored, envBounceIntensity: 1 }));
  });
});

describe('above-2D alpha shadow planning', () => {
  it('ignores behind/missing models and groups only equal resolved shadows', () => {
    const above = (id: string, shadow?: StageLayer['shadow'], extra: Record<string, unknown> = {}) => layer({ id, kind: 'model3d', assembly3d: 'Primitive3D', renderPlane: 'above2d', shadow, ...extra });
    const plan = above3dShadowPlan([
      above('a', 'elevated'), above('b', { x: 0, y: 16, blur: 40, color: '#000000', opacity: 0.32 }),
      above('c', 'elevated', { renderPlane: 'behind2d' }), above('d', 'glowAccent'),
      above('e', 'elevated', { assembly3d: 'CustomGlb' }), above('f', 'none'), above('g', { x: 4, y: 8, blur: 20, color: 'accent', opacity: 0.4 }),
    ], undefined, '#ABCDEF');
    expect(plan.aboveCount).toBe(5);
    expect(plan.groups.map((g) => g.ids)).toEqual([['a', 'b'], ['d'], ['g']]);
    expect(plan.groups[1].shadow.color).toBe('#ABCDEF');
    expect(plan.groups[2].shadow).toEqual({ x: 4, y: 8, blur: 20, color: '#ABCDEF', opacity: 0.4 });
    expect(above3dShadowPlan([above('implicit', 'elevated', { renderPlane: undefined, z: 20 })], 10, '#ABCDEF').groups[0].ids).toEqual(['implicit']);
  });
});

describe('explicit text leading', () => {
  it('takes precedence over legacy leading and heightScale, while absent leading remains unchanged', () => {
    expect(resolveTextLineHeight({ lineHeight: 0.7, lineHeightOverride: 2.5, heightScale: 1.6 }, 1.1)).toBe(0.7);
    expect(resolveTextLineHeight({ lineHeight: 2.4 }, 1.1)).toBe(2.4);
    expect(resolveTextLineHeight({}, 1.1)).toBe(1.25);
    expect(resolveTextLineHeight({ heightScale: 1.4 }, 1.38)).toBeCloseTo(1.932);
    expect(resolveTextLineHeight({ lineHeightOverride: 1.6 }, 1.1)).toBe(1.6);
    const tight = measureTextBox({ text: 'One / Two', fontSizePx: 50, lineHeight: 0.7, maxWidthPx: 600, mu: 10 });
    const loose = measureTextBox({ text: 'One / Two', fontSizePx: 50, lineHeight: 2.4, maxWidthPx: 600, mu: 10 });
    expect(tight.lineCount).toBe(2); expect(loose.lineCount).toBe(2);
    expect(tight.contentHeightPx).toBe(70); expect(loose.contentHeightPx).toBe(240);
    expect(loose.heightPx - tight.heightPx).toBe(170);
  });

  it('feeds intrinsic measurement, auto-layout and AI serialization without changing legacy layout', () => {
    const tight = layer({ lineHeight: 0.7, widthPct: 40, fontSizeMu: 5 });
    const loose = { ...tight, lineHeight: 2.4 };
    const aspect = { width: 1920, height: 1080 };
    expect(unscaledLayerBoxPx(loose, aspect.width, aspect.height).heightPx - unscaledLayerBoxPx(tight, aspect.width, aspect.height).heightPx).toBeCloseTo(2 * 54 * 1.7, 6);
    expect(estimateLayoutHeightPct(loose, aspect)).toBeGreaterThan(estimateLayoutHeightPct(tight, aspect));
    const makeDoc = (leading: number) => motionDocSchema.parse({ title: 'Layout', format: { aspectRatio: '16:9' }, beats: [{ id: 'b', layers: [
      { id: 'container', kind: 'shape', shapeKind: 'highlightBlock', widthPct: 50, heightScale: 2, autoLayout: { mode: 'column', gapPct: 2, paddingPct: 2, sizing: 'hug' } },
      { id: 'a', kind: 'text', text: 'One / Two', lineHeight: leading, layoutParentId: 'container', widthPct: 40, fontSizeMu: 5 },
      { id: 'b', kind: 'text', text: 'Three / Four', lineHeight: leading, layoutParentId: 'container', widthPct: 40, fontSizeMu: 5 },
    ] }] });
    const tightDoc = resolveAutoLayoutDoc(makeDoc(0.7)); const looseDoc = resolveAutoLayoutDoc(makeDoc(2.4));
    expect(looseDoc.beats[0].layers[0].heightScale).toBeGreaterThan(tightDoc.beats[0].layers[0].heightScale);
    expect(looseDoc.beats[0].layers[1].lineHeight).toBe(2.4);
    expect((serializeDocForAi(makeDoc(0.7), '2d').beats as Array<{ layers: StageLayer[] }>)[0].layers[1].lineHeight).toBe(0.7);
  });
});

describe('brand confetti and burst ticks', () => {
  it('preserves legacy seeded output and adds palette/size without changing positions or RNG', () => {
    const config = { preset: 'confettiPop' as const, count: 12, seed: 42 };
    const legacy = layer({ kind: 'shape', shapeKind: 'particleBurst', particleConfig: config });
    const branded = layer({ kind: 'shape', shapeKind: 'particleBurst', particleConfig: { ...config, colors: ['#FF0000', '#00FF00', '#0000FF'], sizeScale: 2 } });
    const a = computeParticles2D(legacy, 0.6, 3, 300, 220); const b = computeParticles2D(branded, 0.6, 3, 300, 220);
    expect(a).toEqual(computeParticles2D(legacy, 0.6, 3, 300, 220));
    expect(a.some((p) => p.glyph === 'circle')).toBe(true); expect(a.every((p) => p.color === undefined && p.crisp === undefined)).toBe(true);
    expect(b.every((p) => p.glyph === 'rect' && p.crisp)).toBe(true);
    expect(b.map((p) => p.color)).toEqual(Array.from({ length: 12 }, (_, i) => ['#FF0000', '#00FF00', '#0000FF'][i % 3]));
    expect(b.map((p) => [p.x, p.y, p.rotDeg, p.opacity])).toEqual(a.map((p) => [p.x, p.y, p.rotDeg, p.opacity]));
    expect(b.every((p, i) => p.r === a[i].r * 2)).toBe(true);
    expect(particle2dGlyphGeometry(b[0]).radius).toBe(0); expect(particle2dGlyphGeometry(b[0]).width / particle2dGlyphGeometry(b[0]).height).toBeCloseTo(1 / 0.42);
    expect(particle2dPalette({ ...legacy.particleConfig!, colors: [] })).toBeUndefined();
    expect(particle2dSizeScale(legacy.particleConfig)).toBe(1);
  });

  it('uses crisp radial ticks for sparkRing and preserves ambient/dust fallback geometry', () => {
    const spark = layer({ kind: 'shape', particleConfig: { preset: 'sparkRing', colors: ['#ABCDEF'], sizeScale: 0.5 } });
    const parts = computeParticles2D(spark, 0.4, 3, 300, 220);
    expect(parts.every((p) => p.glyph === 'streak' && p.color === '#ABCDEF' && p.crisp)).toBe(true);
    expect(particle2dGlyphGeometry(parts[0]).lineCap).toBe('butt');
    for (const preset of ['dustPuff', 'ambientMotes'] as const) {
      const l = layer({ kind: 'shape', particleConfig: { preset, colors: ['#123456'] } });
      expect(computeParticles2D(l, 0.4, 3, 300, 220).every((p) => p.glyph === 'circle' && p.color === '#123456')).toBe(true);
    }
  });
});
