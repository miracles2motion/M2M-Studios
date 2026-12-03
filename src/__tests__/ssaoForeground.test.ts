import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { motionDocSchema } from '../types/motionDoc';
import { ssaoDiskSamples, ssaoPlan, renderForegroundPass, SSAO_MAX_SAMPLES } from '../stage/three/ssao3d';

function fakeRenderer() {
  return {
    autoClear: true,
    render: vi.fn(),
    clear: vi.fn(),
    getRenderTarget: vi.fn(() => null),
    setRenderTarget: vi.fn(),
    getSize: vi.fn(() => new THREE.Vector2(640, 360)),
  };
}

describe('SSAO foreground pass', () => {
  it('no plan at strength 0, and plan values grow with strength within limits', () => {
    expect(ssaoPlan(0)).toBeNull();
    expect(ssaoPlan(-1)).toBeNull();
    expect(ssaoPlan(Number.NaN)).toBeNull();
    const weak = ssaoPlan(0.2)!;
    const strong = ssaoPlan(1)!;
    expect(strong.radiusUv).toBeGreaterThan(weak.radiusUv);
    expect(strong.intensity).toBeGreaterThan(weak.intensity);
    expect(strong.sampleCount).toBeLessThanOrEqual(SSAO_MAX_SAMPLES);
  });

  it('disk samples are deterministic, inside the unit disk, and distinct', () => {
    const a = ssaoDiskSamples(12);
    expect(ssaoDiskSamples(12)).toEqual(a);
    expect(a).toHaveLength(12);
    for (const [x, y] of a) expect(Math.hypot(x, y)).toBeLessThanOrEqual(1);
    expect(new Set(a.map(([x, y]) => `${x.toFixed(6)},${y.toFixed(6)}`)).size).toBe(12);
    expect(ssaoDiskSamples(999)).toHaveLength(SSAO_MAX_SAMPLES);
  });

  it('strength 0 is exactly one foreground render: the same path Stage and export had before', () => {
    const r = fakeRenderer();
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
    const cam = new THREE.PerspectiveCamera();
    renderForegroundPass(r as unknown as THREE.WebGLRenderer, scene, cam, 0);
    expect(r.render).toHaveBeenCalledTimes(1);
    expect(r.render).toHaveBeenCalledWith(scene, cam);
    expect(r.setRenderTarget).not.toHaveBeenCalled();
  });

  it('strength above 0 adds the depth pass and the occlusion quad, and leaves the scene override cleared', () => {
    const r = fakeRenderer();
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
    const cam = new THREE.PerspectiveCamera();
    renderForegroundPass(r as unknown as THREE.WebGLRenderer, scene, cam, 0.6);
    expect(r.render).toHaveBeenCalledTimes(3);
    expect(r.setRenderTarget.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(scene.overrideMaterial).toBeNull();
    expect(r.autoClear).toBe(true);
  });

  it('schema: background.postFx.ssao is 0..1 with default 0', () => {
    const doc = (ssao: number | undefined) => motionDocSchema.safeParse({
      id: 'q', title: 'Q', renderMode: '2dMinimal', format: { aspectRatio: '16:9', fps: 30, posterizeFps: 0 },
      typography: { archetype: 'precisionGrotesk' }, brandKit: {}, audio: {},
      background: { postFx: ssao === undefined ? {} : { ssao } },
      beats: [{ id: 'b1', displayName: 'b1', role: 'premise', durationSec: 2, layers: [{ id: 't', kind: 'text', name: 'T', text: 'Hi', x: 50, y: 50, widthPct: 30 }] }],
    });
    expect(doc(0.5).success).toBe(true);
    expect(doc(1.5).success).toBe(false);
    const parsed = doc(undefined);
    expect(parsed.success && parsed.data.background.postFx?.ssao).toBe(0);
  });
});
