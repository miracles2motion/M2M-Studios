import { describe, expect, it } from 'vitest';
import type { Object3D } from 'three';
import { stageLayerSchema } from '../types/motionDoc';
import {
  buildProceduralForegroundGroup,
  isProceduralForegroundAssembly,
  proceduralForegroundSignature,
  updateProceduralForegroundGroup,
} from '../stage/three/proceduralForeground3d';
import {
  buildParametricGroup,
  compileParametric,
  parametricCompileState,
} from '../parametric/sceneBridge';
import { exportParametricGlb, validateParametricGlb } from '../export/parametricGlb';

const NAMED_SCRIPT = `
A = box(1, 1, 1) | mat("steel", metallic=1, roughness=0.3)
B = box(0.5, 0.5, 2, at=(1.2, 0, 0)) | mat("copper", color=[0.8, 0.5, 0.2])
`;

const G5_INST_SCRIPT = `
_box = box(1, 2, 3, at=(1, 0, 0))
inst(_box, at=[(4 * i, i, -i) for i in range(4)], rot=[(20 * i, 30, 40) for i in range(4)], scale=[(1, 2, 3), (1, 1, 1), (2, 2, 2), (0.5, 1, 2)], name="b")
`;

function parametricLayer(overrides: Record<string, unknown> = {}) {
  return stageLayerSchema.parse({
    id: 'p1',
    kind: 'model3d',
    assembly3d: 'ParametricScript3D',
    parametricScript3d: NAMED_SCRIPT,
    ...overrides,
  });
}

describe('G5 stage bridge + GLB export (spec 2.5)', () => {
  it('compiles to a group of named meshes (node name = part name)', async () => {
    const compiled = await compileParametric(NAMED_SCRIPT);
    expect(compiled.ok, compiled.errors[0]?.message ?? '').toBe(true);
    expect(compiled.parts.map((p) => p.name)).toEqual(['A', 'B']);
    const group = buildParametricGroup(compiled);
    const names = group.children.map((c) => c.name);
    expect(names).toEqual(['A', 'B']);
    for (const child of group.children) {
      const mesh = child as import('three').Mesh;
      expect(mesh.isMesh).toBe(true);
      expect((mesh.geometry.getAttribute('position')?.count ?? 0)).toBeGreaterThan(0);
      expect(mesh.geometry.getAttribute('normal')).toBeTruthy();
    }
    expect(group.userData.parametricParts).toEqual(['A', 'B']);
  });

  it('ParametricScript3D is a procedural foreground assembly with a stateful signature', async () => {
    expect(isProceduralForegroundAssembly('ParametricScript3D')).toBe(true);
    // pending before compile -> ready after: the signature flip rebuilds the Stage
    const pendingScript = `${NAMED_SCRIPT}C = sphere(0.4)`;
    const layerPending = parametricLayer({ parametricScript3d: pendingScript });
    expect(parametricCompileState(pendingScript)).toBe('pending');
    const sigPending = proceduralForegroundSignature(layerPending);
    await compileParametric(pendingScript);
    expect(parametricCompileState(pendingScript)).toBe('ready');
    const sigReady = proceduralForegroundSignature(layerPending);
    expect(sigReady).not.toBe(sigPending);
  });

  it('builds through buildProceduralForegroundGroup with the named nodes', async () => {
    await compileParametric(NAMED_SCRIPT);
    const layer = parametricLayer();
    const group = buildProceduralForegroundGroup(layer);
    expect(group.userData.proceduralKind).toBe('ParametricScript3D');
    expect(group.getObjectByName('A')).toBeTruthy();
    expect(group.getObjectByName('B')).toBeTruthy();
    expect(group.getObjectByName('missing')).toBeUndefined();
  });

  it('glbNodeOverrides explode/spin drive the named nodes deterministically (G5)', async () => {
    await compileParametric(NAMED_SCRIPT);
    const layer = parametricLayer({
      explodeProgress: 1,
      glbNodeOverrides: [
        { nodeName: 'A', explode: { offset: [2, 0, 0] } },
        { nodeName: 'B', spinAxis: 'y', spinSpeed: 4 },
      ],
    });
    const group = buildProceduralForegroundGroup(layer);
    const nodeA = group.getObjectByName('A')!;
    const nodeB = group.getObjectByName('B')!;
    const restA = nodeA.position.clone();
    const restB = nodeB.rotation.clone();
    // v0.14.14: authored part translations are measured against the fitted
    // unit-box, so the local delta is `offset / fit` (fit = the parametric
    // root's 1 / maxExtent tag). The stage-space displacement is therefore the
    // authored number, not the fit-shrunk one.
    let fit = 1;
    for (let o: Object3D | null = nodeA; o; o = o.parent) {
      const tagged = o.userData.m2mUnitFitScale;
      if (typeof tagged === 'number' && Number.isFinite(tagged) && tagged > 0) fit = tagged;
    }

    updateProceduralForegroundGroup(group, layer, 0);
    expect(nodeA.position.x).toBeCloseTo(restA.x + 2 / fit, 3); // explode at progress 1
    expect(nodeA.position.y).toBeCloseTo(restA.y, 3);
    const q0 = nodeB.quaternion.clone();

    updateProceduralForegroundGroup(group, layer, 1);
    expect(nodeA.position.x).toBeCloseTo(restA.x + 2 / fit, 3); // explode is time-invariant
    // spin accumulates with time AND stays on the y axis: q1 = Ry(d) · q0
    // (quaternions, not Euler angles — THREE's XYZ extraction of a >90°
    // y-spin is an equivalent x=±π decomposition, pure representation noise)
    const q1 = nodeB.quaternion.clone();
    expect(q1.angleTo(q0)).toBeGreaterThan(0.1);
    const delta = q1.clone().multiply(q0.clone().invert());
    expect(Math.abs(delta.x)).toBeLessThan(1e-6);
    expect(Math.abs(delta.z)).toBeLessThan(1e-6);
    expect(Math.abs(delta.y)).toBeGreaterThan(0.1);

    // seek back: rest-pose law keeps scrubs seek-identical
    updateProceduralForegroundGroup(group, layer, 0);
    expect(nodeB.quaternion.angleTo(q0)).toBeLessThan(1e-6);
    expect(nodeA.position.x).toBeCloseTo(restA.x + 2 / fit, 3);
    expect(nodeB.rotation.z).toBeCloseTo(restB.z, 5);
  });

  it('exports a valid .glb whose JSON chunk carries every part node (G5)', async () => {
    const { bytes, nodeNames } = await exportParametricGlb(NAMED_SCRIPT);
    expect(bytes.length).toBeGreaterThan(512);
    // container checks live in validateParametricGlb (export already ran it)
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(dv.getUint32(0, true)).toBe(0x46546c67); // 'glTF'
    expect(dv.getUint32(4, true)).toBe(2);
    expect(dv.getUint32(8, true)).toBe(bytes.length);
    expect(nodeNames).toEqual(expect.arrayContaining(['A', 'B']));
    // garbage must be rejected
    expect(() => validateParametricGlb(new Uint8Array(10), [])).toThrow(/too small/);
    expect(() => validateParametricGlb(bytes, ['not_a_node'])).toThrow(/missing node/);
  });

  it('exports a G5 matrix assembly (inst array) with all named copies', async () => {
    const { bytes, nodeNames } = await exportParametricGlb(G5_INST_SCRIPT);
    expect(bytes.length).toBeGreaterThan(1024);
    for (const name of ['b_0', 'b_1', 'b_2', 'b_3']) {
      expect(nodeNames, `node ${name}`).toContain(name);
    }
    expect(() => validateParametricGlb(bytes, ['b_0', 'b_1', 'b_2', 'b_3'])).not.toThrow();
  });

  it('a failing script exports nothing and reports the error', async () => {
    await expect(exportParametricGlb('X = box(1) | nope(2)')).rejects.toThrow(/compile failed/);
    const compiled = await compileParametric('X = box(1) | nope(2)');
    expect(compiled.ok).toBe(false);
    expect(compiled.errors[0].message).toContain('nope');
    expect(parametricCompileState('X = box(1) | nope(2)')).toBe('error');
  });
});
