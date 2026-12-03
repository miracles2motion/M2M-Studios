import * as THREE from 'three';
import { z } from 'zod';
import { hex, num, oneOf } from '../clamp';
import type { SdfOp } from '../sdf';
import { netsToGeometry } from '../surfaceNets';
import { cachedNets } from '../sdfCache';
import type { Generator, Tier } from '../types';

/**
 * Chibi character (organic spec section 3). Each body part is its own SDF mesh parented to a joint. No skinning.
 * The outline hides the seams. Pose and blink use film time through the shared update hook.
 */

export const CHARACTER_RES: Record<Tier, number> = { low: 32, mid: 40, high: 48 };
/** Upper bound per part: surface nets emits about 2 triangles per surface cell. Verified by tests on fuzz params. */
export const PART_COUNT = 8;

export const characterSchema = z.object({
  height: num(0.5, 1.5, 1),
  headScale: num(0.8, 2.2, 1.9),
  build: num(0, 1, 0.5),
  hair: oneOf(['bob', 'ponytail', 'none'] as const, 'bob'),
  hairColor: hex('#2B1B17'),
  skin: hex('#FFD9C0'),
  outfit: oneOf(['tee', 'hoodie', 'dress'] as const, 'tee'),
  outfitColor: hex('#FF4F81'),
  pose: oneOf(['idle', 'wave'] as const, 'wave'),
});
export type CharacterParams = z.infer<typeof characterSchema>;

interface Part { ops: SdfOp[]; colour: 'skin' | 'hair' | 'outfit' | 'ink' }

function parts(p: CharacterParams): { name: string; joint: 'root' | 'armR' | 'armL'; part: Part }[] {
  const rh = 0.23 * p.headScale;            // head radius grows with headScale (chibi ~1.9, hero ~1.0)
  const headY = 0.95;
  const bodyW = 0.16 + 0.1 * p.build;       // build widens torso and limbs
  const head: Part = { colour: 'skin', ops: [{ op: 'ellipsoid', c: [0, headY, 0], r: [rh, rh * 0.95, rh * 0.9] }] };
  const hairOps: SdfOp[] = [];
  if (p.hair === 'bob') hairOps.push({ op: 'sphere', c: [0, headY + rh * 0.22, -rh * 0.05], r: rh * 1.05, blend: 0.05 });
  if (p.hair === 'ponytail') hairOps.push({ op: 'capsule', a: [0, headY + rh * 0.3, -rh * 0.7], b: [0, headY - rh * 0.4, -rh * 1.1], r: rh * 0.28 });
  const hair: Part = { colour: 'hair', ops: hairOps };
  // Torso ends at y 0.46, clear of the head bottom (about 0.53). Overlapping hulls would show ink through the outfit.
  const outfit: Part = { colour: 'outfit', ops: [{ op: 'capsule', a: [0, 0.14, 0], b: [0, 0.22, 0], r: bodyW + 0.03, blend: 0.08 }] };
  const legs: Part = { colour: 'outfit', ops: [
    { op: 'capsule', a: [-0.09, 0.16, 0], b: [-0.1, -0.02, 0], r: 0.085 + 0.02 * p.build },
    { op: 'capsule', a: [0.09, 0.16, 0], b: [0.1, -0.02, 0], r: 0.085 + 0.02 * p.build },
  ] };
  const armR: Part = { colour: 'skin', ops: [
    { op: 'capsule', a: [0, 0, 0], b: [0.24, -0.22, 0], r: 0.065 + 0.02 * p.build, blend: 0.04 },
    { op: 'sphere', c: [0.27, -0.27, 0.03], r: 0.085, blend: 0.03 }, // mitten hand
  ] };
  const armL: Part = { colour: 'skin', ops: [
    { op: 'capsule', a: [0, 0, 0], b: [-0.24, -0.22, 0], r: 0.065 + 0.02 * p.build, blend: 0.04 },
    { op: 'sphere', c: [-0.27, -0.27, 0.03], r: 0.085, blend: 0.03 },
  ] };
  const eyes: Part = { colour: 'ink', ops: [
    { op: 'sphere', c: [-rh * 0.38, headY + rh * 0.05, rh * 0.82], r: rh * 0.13 },
    { op: 'sphere', c: [rh * 0.38, headY + rh * 0.05, rh * 0.82], r: rh * 0.13 },
  ] };
  const out: { name: string; joint: 'root' | 'armR' | 'armL'; part: Part }[] = [
    { name: 'head', joint: 'root', part: head },
    { name: 'hair', joint: 'root', part: hair },
    { name: 'outfit', joint: 'root', part: outfit },
    { name: 'legs', joint: 'root', part: legs },
    { name: 'eyes', joint: 'root', part: eyes },
    { name: 'armR', joint: 'armR', part: armR },
    { name: 'armL', joint: 'armL', part: armL },
  ];
  return out;
}

const INK = '#1B1530';

/**
 * Grid bound for a part: the farthest point any op reaches (centre or capsule end, plus radius), with a margin for
 * smooth blends. Surface nets clips at the bound, so a fixed bound flattened large heads.
 */
export function partBound(ops: SdfOp[]): number {
  let m = 0.3;
  for (const o of ops) {
    const reach = o.op === 'ellipsoid' ? Math.max(o.r[0], o.r[1], o.r[2]) : o.r;
    const pts = o.op === 'capsule' ? [o.a, o.b] : [o.c];
    for (const q of pts) m = Math.max(m, Math.max(Math.abs(q[0]), Math.abs(q[1]), Math.abs(q[2])) + reach + 0.15);
  }
  return m;
}
const SHOULDER_R: [number, number, number] = [0.2, 0.4, 0];
const SHOULDER_L: [number, number, number] = [-0.2, 0.4, 0];

const gen: Generator<CharacterParams> = {
  id: 'character',
  schema: characterSchema,
  // Measured worst case over 60 fuzz param sets: about 0.76 triangles per part per res^2 (per-part grid bounds made parts
  // finer). Budget uses 0.95, about a 1.25x margin.
  budget: (_p, tier) => ({ tris: Math.ceil(PART_COUNT * CHARACTER_RES[tier] * CHARACTER_RES[tier] * 0.95), instances: 0, drawCalls: PART_COUNT * 2 }),
  build(p, ctx) {
    const res = CHARACTER_RES[ctx.tier];
    const root = new THREE.Group();
    root.name = 'character';
    const armR = new THREE.Group(); armR.position.set(...SHOULDER_R);
    const armL = new THREE.Group(); armL.position.set(...SHOULDER_L);
    const joints = { root, armR, armL };
    const colourHex = { skin: p.skin, hair: p.hairColor, outfit: p.outfitColor, ink: INK };
    for (const { name, joint, part } of parts(p)) {
      if (part.ops.length === 0) continue; // e.g. hair: none
      const geo = netsToGeometry(cachedNets(part.ops, res, partBound(part.ops)));
      // Colour goes through ctx.material, so the layer's material3d preset applies in Stage and Export alike.
      const mat = part.colour === 'ink' ? ctx.material(INK) : ctx.material(colourHex[part.colour]);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = name;
      mesh.userData.sdfNormals = true; // outline hull keeps field-gradient normals
      joints[joint].add(mesh);
    }
    // Arm ops are written in shoulder-local space, so the arm meshes stay at the joint origin (no offset).
    root.add(armR, armL);
    // Outlines are added by the layer pass for toonInk and anime (proceduralForeground3d), not here.
    root.scale.setScalar(p.height);

    const update = (tSec: number) => {
      const wave = p.pose === 'wave';
      // The arm hangs down-right at -42 degrees. 1.09 rad (62 degrees) puts the hand about 20 degrees above horizontal,
      // clear of the head, so the wave reads. The sway is +/-0.25 rad.
      armR.rotation.z = wave ? 1.09 + Math.sin(tSec * Math.PI * 2 * 1.5) * 0.25 : Math.sin(tSec * Math.PI) * 0.08;
      armL.rotation.z = wave ? 0.12 : -Math.sin(tSec * Math.PI) * 0.06;
    };
    root.userData.update = update;
    update(0);
    return root;
  },
};
export default gen;
