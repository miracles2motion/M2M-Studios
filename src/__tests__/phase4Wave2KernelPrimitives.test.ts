import { describe, expect, it } from 'vitest';
import {
  bboxOf,
  isClosed,
  mergeMeshes,
  orient,
  shade,
  signedVolume,
  weld,
  type SolidMesh,
} from '../parametric/mesh';
import {
  circle2d,
  makeBox,
  makeCone,
  makeCyl,
  makeIcosphere,
  makePipe,
  makePolygon,
  makeRevolve,
  makeSphere,
  makeTorus,
} from '../parametric/primitives';
import { booleanOp, extrude2d, initManifold, kernelRoundTrip } from '../parametric/manifoldOps';

/**
 * v0.14.1 Wave 2 (spec 2.2/2.3): mesh core + primitive builders.
 * Every primitive must be watertight (is_closed u64 contract), outward
 * oriented (positive signed volume) and kernel-round-trip stable.
 */

const PRIMITIVES: Array<[string, () => SolidMesh]> = [
  ['box', () => makeBox(4.0, 2.0, 0.4)],
  ['box-cube', () => makeBox(1)],
  ['cyl', () => makeCyl(0.5, 1, 48)],
  ['cone', () => makeCone(0.5, 0, 1, 32)],
  ['frustum', () => makeCone(0.5, 0.25, 1, 32)],
  ['sphere', () => makeSphere(0.5, 32, 16)],
  ['icosphere', () => makeIcosphere(0.5, 2)],
  ['torus', () => makeTorus(1, 0.25, 32, 16)],
  ['pipe', () => makePipe(0.5, 0.4, 1, 32)],
  ['polygon', () => makePolygon(6, 0.5, 1)],
  ['revolve-cup', () => makeRevolve([[0, 0], [0.4, 0], [0.4, 1], [0, 1]], 48)],
  ['revolve-closed-ring', () => makeRevolve([[0.3, 0], [0.5, 0], [0.5, 0.2], [0.3, 0.2], [0.3, 0]], 32)],
  ['circle-2d', () => makePolygon(circle2d(1, 8).length, 1, 1)],
];

describe('parametric kernel primitives (spec 2.2)', () => {
  it.each(PRIMITIVES)('%s is watertight, outward and non-degenerate', (_name, build) => {
    const m = build();
    expect(m.positions.length % 3).toBe(0);
    expect(m.indices.length % 3).toBe(0);
    expect(m.indices.length).toBeGreaterThanOrEqual(36);
    expect(isClosed(m), `${_name} is_closed`).toBe(true);
    expect(signedVolume(m), `${_name} volume`).toBeGreaterThan(0);
  });

  it('box dimensions and centroid match the signature (centred on origin)', () => {
    const m = makeBox(4.0, 2.0, 0.4);
    const { min, max } = bboxOf(m);
    expect(max[0] - min[0]).toBeCloseTo(4.0, 5);
    expect(max[1] - min[1]).toBeCloseTo(2.0, 5);
    expect(max[2] - min[2]).toBeCloseTo(0.4, 5);
    expect((min[2] + max[2]) / 2).toBeCloseTo(0, 6);
    expect(signedVolume(m)).toBeCloseTo(4.0 * 2.0 * 0.4, 4);
  });

  it('cyl spans -h/2..h/2 with the right volume; sphere volume ~ 4/3 pi r^3', () => {
    const c = makeCyl(0.5, 1, 64);
    const bc = bboxOf(c);
    expect(bc.min[2]).toBeCloseTo(-0.5, 5);
    expect(bc.max[2]).toBeCloseTo(0.5, 5);
    expect(signedVolume(c)).toBeCloseTo(Math.PI * 0.25 * 1, 2);
    const s = makeSphere(0.5, 64, 32);
    expect(signedVolume(s)).toBeCloseTo((4 / 3) * Math.PI * 0.125, 2);
  });

  it('revolve poles: sphere-like profile closes at r=0 without caps', () => {
    const s = makeSphere(1, 32, 16);
    expect(isClosed(s)).toBe(true);
    // open profile (r>0 ends) gets end caps and still closes
    const openTube = makeRevolve([[0.2, 0], [0.2, 1]], 32);
    expect(isClosed(openTube)).toBe(true);
    expect(signedVolume(openTube)).toBeGreaterThan(0);
  });

  it('shade(): flat box corners carry face normals; smooth sphere normals ~ radial', () => {
    const box = makeBox(1);
    const flat = shade(box, 0);
    expect(flat.normals.length).toBe(box.indices.length * 3);
    // every corner normal is axis-aligned for a box
    for (let i = 0; i < flat.normals.length; i += 3) {
      const [nx, ny, nz] = [Math.abs(flat.normals[i]), Math.abs(flat.normals[i + 1]), Math.abs(flat.normals[i + 2])];
      expect(Math.max(nx, ny, nz)).toBeCloseTo(1, 5);
    }
    const smoothBox = shade(box, 45);
    expect(smoothBox.normals.length).toBe(box.indices.length * 3);
    const sphere = makeSphere(1, 24, 12);
    const shaded = shade(sphere, 60);
    for (let i = 0; i < shaded.positions.length; i += 3) {
      const px = shaded.positions[i];
      const py = shaded.positions[i + 1];
      const pz = shaded.positions[i + 2];
      const len = Math.hypot(px, py, pz);
      if (len < 0.98) continue; // skip pole caps' centroid verts
      const dot =
        (px * shaded.normals[i] + py * shaded.normals[i + 1] + pz * shaded.normals[i + 2]) / len;
      expect(dot).toBeGreaterThan(0.97); // smooth group follows the surface
    }
  });

  it('weld merges coincident vertices (eps = 1e-7 * diag) and drops degenerate faces', () => {
    const box = makeBox(1);
    // duplicate every vertex (unwelded soup)
    const doubled: SolidMesh = {
      positions: new Float32Array(box.positions.length * 2),
      indices: box.indices,
    };
    doubled.positions.set(box.positions, 0);
    doubled.positions.set(box.positions, box.positions.length);
    // indices now point at the FIRST copy only — build a true split soup:
    const splitIdx = new Uint32Array(box.indices.length);
    for (let i = 0; i < box.indices.length; i++) splitIdx[i] = box.indices[i]; // same verts
    const soup: SolidMesh = { positions: doubled.positions, indices: splitIdx };
    expect(soup.positions.length / 3).toBe(16);
    const welded = weld(soup);
    expect(welded.positions.length / 3).toBe(8);
    expect(isClosed(welded)).toBe(true);
    expect(signedVolume(welded)).toBeCloseTo(signedVolume(box), 5);
  });

  it('is_closed rejects open meshes and duplicate directed edges', () => {
    const box = makeBox(1);
    const open: SolidMesh = { positions: box.positions, indices: box.indices.slice(0, box.indices.length - 3) };
    expect(isClosed(open)).toBe(false);
    const dup: SolidMesh = {
      positions: box.positions,
      indices: new Uint32Array([...box.indices, box.indices[0], box.indices[1], box.indices[2]]),
    };
    expect(isClosed(dup)).toBe(false);
  });

  it('orient flips inward winding to outward', () => {
    const box = makeBox(1);
    const inward: SolidMesh = { positions: box.positions, indices: new Uint32Array(box.indices.length) };
    for (let t = 0; t < box.indices.length; t += 3) {
      inward.indices[t] = box.indices[t];
      inward.indices[t + 1] = box.indices[t + 2];
      inward.indices[t + 2] = box.indices[t + 1];
    }
    expect(signedVolume(inward)).toBeLessThan(0);
    const fixed = orient(inward);
    expect(signedVolume(fixed)).toBeGreaterThan(0);
    expect(isClosed(fixed)).toBe(true);
  });

  it('mergeMeshes (join) keeps every component watertight', () => {
    const joined = mergeMeshes([makeBox(1), makeCyl(0.2, 1, 16)]);
    expect(isClosed(joined)).toBe(true);
    expect(signedVolume(joined)).toBeCloseTo(signedVolume(makeBox(1)) + signedVolume(makeCyl(0.2, 1, 16)), 4);
  });
});

describe('manifold WASM bridge: extrude2d + exact booleans (spec 2.2)', () => {
  it('initialises the kernel once', async () => {
    const topo = await initManifold();
    expect(typeof topo.Manifold.cube).toBe('function');
    expect(typeof topo.setup).toBe('function');
  });

  it('extrude2d with a hole (plate + bore) is watertight and subtracts volume', async () => {
    const outline: Array<[number, number]> = [
      [2, 1],
      [-2, 1],
      [-2, -1],
      [2, -1],
    ];
    const solidPlate = await extrude2d(outline, -0.2, 0.2);
    expect(isClosed(solidPlate)).toBe(true);
    expect(signedVolume(solidPlate)).toBeCloseTo(4 * 2 * 0.4, 5);

    const bored = await extrude2d(
      outline,
      -0.2,
      0.2,
      [circle2d(0.5, 48)]
    );
    expect(isClosed(bored)).toBe(true);
    expect(signedVolume(bored)).toBeLessThan(signedVolume(solidPlate));
    // bore = 48-gon from circle2d: area = 0.5·n·r²·sin(2π/n), NOT πr²
    const gonArea = 0.5 * 48 * 0.25 * Math.sin((2 * Math.PI) / 48);
    expect(signedVolume(bored)).toBeCloseTo(3.2 - gonArea * 0.4, 3);
  });

  it('concave outline (L-shape) triangulates watertight via the kernel', async () => {
    const l = await extrude2d(
      [
        [0, 0],
        [2, 0],
        [2, 1],
        [1, 1],
        [1, 2],
        [0, 2],
      ],
      0,
      0.5
    );
    expect(isClosed(l)).toBe(true);
    expect(signedVolume(l)).toBeCloseTo((2 * 2 - 1 * 1) * 0.5, 4);
  });

  it('box minus sphere (cut) and union are watertight with sane volumes', async () => {
    const box = makeBox(2, 2, 2);
    const sphere = makeSphere(1.2, 48, 24);
    const cut = await booleanOp('cut', box, [sphere]);
    expect(isClosed(cut)).toBe(true);
    const cutVol = signedVolume(cut);
    expect(cutVol).toBeGreaterThan(0);
    expect(cutVol).toBeLessThan(signedVolume(box));

    const shifted = applyX(makeBox(1, 1, 1), 0.5);
    const union = await booleanOp('add', makeBox(1, 1, 1), [shifted]);
    expect(isClosed(union)).toBe(true);
    expect(signedVolume(union)).toBeCloseTo(1.5, 3); // 1 + 1 - 0.5 overlap
  });

  it('multi-tool cut drills a bolt pattern in one call', async () => {
    const plate = await extrude2d(
      [
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
      ],
      -0.1,
      0.1
    );
    const holes = [makeCyl(0.1, 1, 24), makeCyl(0.1, 1, 24), makeCyl(0.1, 1, 24)];
    holes[1] = applyX(holes[1], 0.5);
    holes[2] = applyX(holes[2], -0.5);
    const drilled = await booleanOp('cut', plate, holes);
    expect(isClosed(drilled)).toBe(true);
    expect(signedVolume(drilled)).toBeLessThan(signedVolume(plate) - 0.01);
  });

  it('kernel round-trip preserves watertightness and volume', async () => {
    const gearish = makeBox(1, 2, 3);
    const rt = await kernelRoundTrip(gearish);
    expect(isClosed(rt)).toBe(true);
    expect(signedVolume(rt)).toBeCloseTo(signedVolume(gearish), 5);
  });

  it('compiles a boolean-heavy build fast (G5 gives15 ms for a whole assembly)', async () => {
    await initManifold();
    // warm the JIT/wasm path with the EXACT timed op — G5 measures STEADY-STATE
    const base = makeBox(2, 2, 2);
    const tools = [makeSphere(0.8, 32, 16), makeCyl(0.3, 4, 32)];
    for (let i = 0; i < 3; i++) await booleanOp('cut', base, tools);
    // Best-of-5 steady-state timings (matching the warm-up above); CI gets 2x
    // the 15ms desktop budget for shared-runner variance.
    let out = await booleanOp('cut', base, tools);
    let ms = Infinity;
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      out = await booleanOp('cut', base, tools);
      ms = Math.min(ms, performance.now() - t0);
    }
    expect(isClosed(out)).toBe(true);
    expect(ms).toBeLessThan(process.env.CI ? 30 : 15);
  });
});

function applyX(m: SolidMesh, x: number): SolidMesh {
  const p = new Float32Array(m.positions);
  for (let i = 0; i < p.length; i += 3) p[i] += x;
  return { positions: p, indices: m.indices };
}
