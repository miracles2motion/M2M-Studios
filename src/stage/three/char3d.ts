/**
 * Parametric 3D character rig (Layer 2, v0.14.20) — `char3dRig`.
 *
 * A self-contained, pure-JSON stylized human built from sculpted Three.js
 * geometry (lathe head, tapered capsules + joint spheres, layered 360° hair,
 * fitted outfit shells) and posed every frame by the pure `rigMath`
 * kinematics — no external assets, no second loader. One module drives the
 * live Stage, the offscreen export rig and the headless CLI identically:
 * hosts build/cache via `createChar3dRig3d`, position the root group like any
 * 3D rig group, and call `handle.update(t, state)` per frame.
 *
 * Coordinate contract (§4.1): metres, ground at `y = 0`, character forward
 * `+X`, up `+Y`, character-left `−Z`. Joint rotations are about `+Z` (CCW
 * `+θ` swings a downward bone forward) exactly as `rigMath` tables it.
 * Sphere `phi = 0` sits at `−X` (back of head) and `phi = π` at `+X` (front
 * face) — the hair back shell therefore spans `phi ∈ [−0.46π, +0.46π]` so
 * the face stays 100% unobstructed from any orbit angle.
 *
 * Determinism: seeded variation comes only from `mulberry32(spec.seed)`;
 * `update` is a closed-form function of `(spec, t, faceState)` — scrubbing
 * to any `t` reproduces the identical pose. Outlines use the shared ink
 * passes; the face3d shell carries `skipOutline`.
 */
import * as THREE from 'three';
import type {
  ActorLocomotion,
  CanonicalBoneName,
  Char3dRigSpec,
  InkShortProfile,
  RigFaceConfig,
  StageLayer,
  VisemeShape,
} from '../../types/motionDoc';
import { locomotionPoseAt, type LegDims } from './rigMath';
import { createFace3dShell, createFace3dTexture, getFaceCueAt, type Face3dHandle } from './face3d';
import { createStyledToonMaterial } from './toon3d';
import { addInkOutlines } from './inkLookPresets';
import { disposeObject3dResources } from './dispose3d';
import { mulberry32 } from './seededRng';

const DEG = Math.PI / 180;
const TWO_PI = Math.PI * 2;

export interface Char3dUpdateState {
  mouthShape: VisemeShape;
  blink: boolean;
  /** Per-frame layer opacity (0..1); rides materials, never rebuilds the rig. */
  opacity?: number;
}

export interface CreateChar3dRigOpts {
  faceRig?: RigFaceConfig;
  inkShortProfile?: InkShortProfile;
  /** Initial layer opacity baked into the materials. */
  opacity?: number;
}

export interface Char3dHandle {
  /** Root group (origin at the ground contact point): hosts position/scale it. */
  group: THREE.Group;
  /** Canonical bone pivots by name (`pelvis`, `leftThigh`, `coatTailBack`, …). */
  bones: Partial<Record<CanonicalBoneName, THREE.Object3D>>;
  /** Builds synchronously; kept for host parity with the cut-out rig. */
  ready: Promise<void>;
  spec: Char3dRigSpec;
  update: (timeSec: number, state: Char3dUpdateState) => void;
  dispose: () => void;
}

/** Cache signature for a char3d layer (rig spec + face track + profile), RAW layer. */
export function char3dLayerSignature(layer: StageLayer, profile?: InkShortProfile | null): string {
  return ['char3d', JSON.stringify(layer.char3dRig ?? {}), JSON.stringify(layer.faceRig ?? {}), profile ? JSON.stringify(profile) : ''].join('|');
}

/** Rig width in metres at build scale (shoulders + hanging arms + coat flare). */
export function char3dRigWidthMeters(spec: Char3dRigSpec): number {
  const w = spec.proportions?.shoulderWidth ?? 0.44;
  return Math.max(0.1, w * 1.4);
}

/**
 * Root scale for a char3d layer, shared verbatim by Stage/Export/camera
 * anchor: `widthPct` of the visible frustum width, layer scale clamped like
 * `computeStage3dBaseScale` (0.35…1.65) — mirrors `computeCutoutRigScale`.
 */
export function computeChar3dRigScale(widthPct: number, layerScale: number, frustumHalfW: number, rigWidthM: number): number {
  const clampedScale = Number.isFinite(layerScale) ? Math.min(1.65, Math.max(0.35, layerScale)) : 1;
  const halfW = Number.isFinite(frustumHalfW) && frustumHalfW > 0 ? frustumHalfW : 1;
  const width = Number.isFinite(rigWidthM) && rigWidthM > 0 ? rigWidthM : 0.6;
  const pct = Number.isFinite(widthPct) ? Math.max(0, widthPct) : 0;
  return Math.max(0.001, ((pct / 100) * 2 * halfW) / width) * clampedScale;
}

const IDLE_LOCOMOTION: ActorLocomotion = {
  startPos: [0, 0, 0],
  endPos: [0, 0, 0],
  speedMps: 0,
  facing: [1, 0, 0],
  strideLengthRatio: 0.58,
  pelvisBobAmp: 0.034,
  headLagRad: -0.55,
  coatBillowGain: 1,
  idleBreathHz: 0.25,
};

export function createChar3dRig3d(specInput: Char3dRigSpec, opts: CreateChar3dRigOpts = {}): Char3dHandle {
  const spec = specInput ?? ({} as Char3dRigSpec);
  const P = spec.proportions;
  const profile = opts.inkShortProfile ?? null;
  const faceRig = opts.faceRig;
  const rng = mulberry32(Number.isFinite(spec.seed) ? spec.seed : 42);

  const H = P.height;
  const headSize = P.headSize;
  // Segment lengths are authored in metres for the 1.88 m reference hero;
  // they scale with `height` relative to that baseline (exact at defaults),
  // so changing `height` alone always rescales the whole body coherently.
  const segScale = H / 1.88;
  const torsoLen = P.torsoLen * segScale;
  const legLen = P.legLen * segScale;
  const armLen = P.armLen * segScale;
  const thighLen = legLen * 0.52;
  const shinLen = legLen * 0.48;
  const footSole = Math.max(0.02, H * 0.024);
  const upperArmLen = armLen * 0.44;
  const foreArmLen = armLen * 0.52;
  const hipY = footSole + legLen;
  const legDims: LegDims = { thighLen, shinLen, footSole, height: H };
  const headRadius = headSize * 0.40;

  const outfit = spec.outfit;
  const skinHex = faceRig?.skinColor ?? '#EFC39B';
  const coatHex = outfit.coatColorHex ?? '#232936';
  const shirtHex = outfit.shirtColorHex;
  const apronHex = outfit.apronColorHex ?? '#6B5B4A';
  const pantsHex = outfit.pantsColorHex;
  const bootHex = outfit.bootColorHex;

  const styledMats = new Set<THREE.MeshToonMaterial>();
  const styled = (hex: string): THREE.MeshToonMaterial => {
    const m = createStyledToonMaterial(hex, profile);
    styledMats.add(m);
    return m;
  };
  const skinMat = styled(skinHex);
  const hairMat = styled(spec.hair.colorHex);
  const hairHiMat = spec.hair.highlightHex ? styled(spec.hair.highlightHex) : hairMat;
  const coatMat = styled(outfit.style === 'jacket' ? (outfit.coatColorHex ?? '#2B3446') : coatHex);
  const shirtMat = styled(shirtHex);
  const apronMat = styled(apronHex);
  const pantsMat = styled(pantsHex);
  const bootMat = styled(bootHex);
  const sleeveMat = outfit.style === 'apronShirt' ? shirtMat : coatMat;
  let trimMat: THREE.MeshBasicMaterial | null = null;

  let currentOpacity = typeof opts.opacity === 'number' && Number.isFinite(opts.opacity) ? Math.min(1, Math.max(0, opts.opacity)) : 1;
  const applyOpacity = (mat: THREE.Material, next: number): void => {
    const m = mat as THREE.MeshToonMaterial;
    if (next < 1) {
      if (!m.transparent) { m.transparent = true; m.needsUpdate = true; }
      m.opacity = next;
      m.depthWrite = false;
    } else {
      m.opacity = 1;
      if (m.transparent) { m.transparent = false; m.needsUpdate = true; }
      m.depthWrite = true;
    }
  };
  if (currentOpacity < 1) for (const m of styledMats) applyOpacity(m, currentOpacity);

  const group = new THREE.Group();
  group.name = 'char3d-rig';
  group.userData.char3dRig = true;
  const rigRoot = new THREE.Group();
  rigRoot.name = 'char3d-root';
  group.add(rigRoot);

  const bones: Partial<Record<CanonicalBoneName, THREE.Object3D>> = {};
  const reg = (name: CanonicalBoneName, obj: THREE.Object3D): THREE.Object3D => {
    bones[name] = obj;
    obj.name = name;
    return obj;
  };

  const capsuleAlongDown = (radius: number, len: number, mat: THREE.Material): THREE.Mesh => {
    // CapsuleGeometry axis is Y; centre it so the mesh spans [−len, 0] from its pivot.
    const geo = new THREE.CapsuleGeometry(radius, Math.max(0.01, len - radius * 1.2), 4, 12);
    geo.translate(0, -len / 2, 0);
    const mesh = new THREE.Mesh(geo, mat);
    return mesh;
  };
  const jointBall = (radius: number, mat: THREE.Material, squashY = 1): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 14, 10), mat);
    mesh.scale.y = squashY;
    return mesh;
  };

  /* ---------------- legs ---------------- */
  const makeLeg = (side: 'left' | 'right'): { hip: THREE.Group } => {
    const sideSign = side === 'left' ? -1 : 1; // −Z is character-left
    const hip = reg(side === 'left' ? 'leftHip' : 'rightHip', new THREE.Group()) as THREE.Group;
    // Canonical aliases: the thigh/shin segment rotates with the hip/knee pivot.
    reg(side === 'left' ? 'leftThigh' : 'rightThigh', hip);
    hip.position.set(0, 0, sideSign * P.hipWidth * 0.28);
    const thighR = Math.max(0.035, P.hipWidth * 0.30);
    hip.add(capsuleAlongDown(thighR, thighLen, pantsMat));
    const knee = reg(side === 'left' ? 'leftKnee' : 'rightKnee', new THREE.Group()) as THREE.Group;
    reg(side === 'left' ? 'leftShin' : 'rightShin', knee);
    knee.position.y = -thighLen;
    knee.add(jointBall(thighR * 0.92, pantsMat));
    hip.add(knee);
    const shinR = thighR * 0.78;
    knee.add(capsuleAlongDown(shinR, shinLen, pantsMat));
    const ankle = reg(side === 'left' ? 'leftAnkle' : 'rightAnkle', new THREE.Group()) as THREE.Group;
    ankle.position.y = -shinLen;
    knee.add(ankle);
    // foot: squashed capsule pointing +X from the ankle, sole at −footSole
    const footGeo = new THREE.CapsuleGeometry(shinR * 0.85, H * 0.11, 4, 10);
    footGeo.rotateZ(Math.PI / 2); // axis → +X
    footGeo.translate(H * 0.045, -footSole + shinR * 0.85 * 0.62, 0);
    const foot = new THREE.Mesh(footGeo, bootMat);
    foot.scale.y = 0.62;
    reg(side === 'left' ? 'leftFoot' : 'rightFoot', foot);
    ankle.add(foot);
    return { hip };
  };

  /* ---------------- pelvis / spine / chest ---------------- */
  const pelvisG = reg('pelvis', new THREE.Group()) as THREE.Group;
  pelvisG.position.y = hipY;
  rigRoot.add(pelvisG);
  const pelvisMesh = jointBall(P.hipWidth * 0.52, pantsMat, 0.78);
  pelvisMesh.scale.x = P.chestDepth / Math.max(0.05, P.hipWidth) * 0.9;
  pelvisMesh.position.y = 0.02;
  pelvisG.add(pelvisMesh);

  const legL = makeLeg('left');
  const legR = makeLeg('right');
  pelvisG.add(legL.hip, legR.hip);

  const spineG = reg('spine', new THREE.Group()) as THREE.Group;
  spineG.position.y = torsoLen * 0.45;
  pelvisG.add(spineG);
  const chestG = reg('chest', new THREE.Group()) as THREE.Group;
  chestG.position.y = torsoLen * 0.35;
  spineG.add(chestG);
  const neckBaseY = torsoLen * 0.20; // chest-local

  const torsoShell = (radiusTop: number, radiusBottom: number, len: number, mat: THREE.Material, depthScale: number): THREE.Mesh => {
    const geo = new THREE.CylinderGeometry(radiusTop, radiusBottom, len, 18, 1, false);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.scale.x = depthScale;
    return mesh;
  };
  const waistR = Math.max(0.07, P.waistWidth * 0.5);
  const chestR = Math.max(0.08, P.shoulderWidth * 0.5);
  const depthScale = Math.min(0.9, Math.max(0.45, P.chestDepth / Math.max(0.1, P.shoulderWidth) * 1.15));

  // Undershirt core (pelvis→neck) under every shell, so overlaps between
  // shell segments never show hollow see-through gaps at any joint angle.
  const core = torsoShell(chestR * 0.9, waistR * 0.94, torsoLen * 1.02, shirtMat, depthScale);
  core.position.y = torsoLen * 0.5;
  pelvisG.add(core);
  // Overlapping outfit shells (pelvis-relative spans noted): waist [-0.05T, 0.30T],
  // mid [0.18T, 0.58T], main [0.50T, 0.98T] — top stops at the neck base.
  const waistShell = torsoShell(waistR * 1.04, P.hipWidth * 0.54, torsoLen * 0.35, pantsMat, depthScale);
  waistShell.position.y = torsoLen * 0.125;
  pelvisG.add(waistShell);
  const torsoMain = torsoShell(chestR * 1.02, waistR * 1.08, torsoLen * 0.48, outfit.style === 'apronShirt' || outfit.style === 'tunic' ? shirtMat : coatMat, depthScale);
  torsoMain.position.y = torsoLen * 0.74;
  chestG.add(torsoMain);
  const torsoMid = torsoShell(waistR * 1.08, waistR * 1.02, torsoLen * 0.4, outfit.style === 'apronShirt' || outfit.style === 'tunic' ? shirtMat : coatMat, depthScale);
  torsoMid.position.y = torsoLen * 0.38;
  spineG.add(torsoMid);

  if (outfit.style === 'apronShirt') {
    // apron front panel hugging the chest front (+X)
    const apron = new THREE.Mesh(new THREE.BoxGeometry(P.chestDepth * 0.22, torsoLen * 0.78, P.waistWidth * 0.85), apronMat);
    apron.position.set(P.chestDepth * 0.52, -torsoLen * 0.14, 0);
    chestG.add(apron);
  }
  if (outfit.style === 'tunic') {
    // tunic hem skirts the pelvis
    const hem = torsoShell(P.hipWidth * 0.56, P.hipWidth * 0.68, legLen * 0.3, shirtMat, depthScale);
    hem.position.y = -legLen * 0.12;
    pelvisG.add(hem);
  }
  if (outfit.style === 'trenchCoat' && outfit.trimColorHex) {
    trimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(outfit.trimColorHex), toneMapped: false });
    styledMats.add(trimMat as unknown as THREE.MeshToonMaterial);
    for (const zi of [-P.chestDepth * 0.28, P.chestDepth * 0.28]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.012, torsoLen * 0.55, 0.02), trimMat);
      bar.position.set(P.chestDepth * 0.56, -torsoLen * 0.05, zi);
      chestG.add(bar);
    }
  }
  if (outfit.style === 'trenchCoat' && outfit.highCollar) {
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(headRadius * 0.95, chestR * 0.72, headSize * 0.5, 18, 1, true), coatMat);
    collar.scale.set(depthScale, 1, 1);
    collar.position.y = neckBaseY + headSize * 0.12;
    chestG.add(collar);
  }

  // coat tails (3 pivots at the pelvis back/sides), animated in update()
  const coatTailPivots: THREE.Object3D[] = [];
  if (outfit.style === 'trenchCoat' && outfit.coatTails) {
    const mkTail = (name: CanonicalBoneName, hingeX: number, hingeZ: number, w: number): void => {
      const pivot = reg(name, new THREE.Group()) as THREE.Group;
      pivot.position.set(hingeX, 0.03, hingeZ);
      const tailLen = legLen * 0.62;
      const geo = new THREE.CylinderGeometry(w * 0.5, w * 0.34, tailLen, 10, 1, false);
      geo.translate(0, -tailLen / 2, 0);
      const mesh = new THREE.Mesh(geo, coatMat);
      mesh.scale.x = 0.45;
      pivot.add(mesh);
      pelvisG.add(pivot);
      coatTailPivots.push(pivot);
    };
    mkTail('coatTailBack', -P.chestDepth * 0.42, 0, P.hipWidth * 0.62);
    mkTail('coatTailL', -P.chestDepth * 0.3, -P.hipWidth * 0.34, P.hipWidth * 0.4);
    mkTail('coatTailR', -P.chestDepth * 0.3, P.hipWidth * 0.34, P.hipWidth * 0.4);
  }

  /* ---------------- arms ---------------- */
  const makeArm = (side: 'left' | 'right'): THREE.Group => {
    const sideSign = side === 'left' ? -1 : 1;
    const shoulder = reg(side === 'left' ? 'leftShoulder' : 'rightShoulder', new THREE.Group()) as THREE.Group;
    shoulder.position.set(0, neckBaseY - headSize * 0.22, sideSign * (P.shoulderWidth / 2 - 0.015));
    chestG.add(shoulder);
    shoulder.add(jointBall(Math.max(0.045, P.shoulderWidth * 0.16), sleeveMat));
    const upperR = Math.max(0.032, P.shoulderWidth * 0.13);
    const upperArmBone = reg(side === 'left' ? 'leftUpperArm' : 'rightUpperArm', shoulder);
    void upperArmBone;
    shoulder.add(capsuleAlongDown(upperR, upperArmLen, sleeveMat));
    const elbow = reg(side === 'left' ? 'leftElbow' : 'rightElbow', new THREE.Group()) as THREE.Group;
    elbow.position.y = -upperArmLen;
    elbow.add(jointBall(upperR * 0.85, sleeveMat));
    shoulder.add(elbow);
    const foreR = upperR * 0.8;
    const foreMat = outfit.style === 'apronShirt' ? skinMat : sleeveMat;
    reg(side === 'left' ? 'leftForearm' : 'rightForearm', elbow);
    elbow.add(capsuleAlongDown(foreR, foreArmLen, foreMat));
    const wrist = reg(side === 'left' ? 'leftWrist' : 'rightWrist', new THREE.Group()) as THREE.Group;
    wrist.position.y = -foreArmLen;
    elbow.add(wrist);
    const hand = jointBall(foreR * 0.95, skinMat, 1.25);
    hand.position.y = -foreR * 0.7;
    reg(side === 'left' ? 'leftHand' : 'rightHand', hand);
    wrist.add(hand);
    return shoulder;
  };
  makeArm('left');
  makeArm('right');

  /* ---------------- neck / head / face ---------------- */
  const neckG = reg('neck', new THREE.Group()) as THREE.Group;
  neckG.position.y = neckBaseY;
  chestG.add(neckG);
  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(headRadius * 0.42, headRadius * 0.55, headSize * 0.4, 12), skinMat);
  neckMesh.position.y = headSize * 0.1;
  neckG.add(neckMesh);

  const headG = reg('head', new THREE.Group()) as THREE.Group;
  headG.position.y = headSize * 0.22;
  neckG.add(headG);
  const headCenterY = headSize * 0.52;

  const headProfile = (style: 'animeSharp' | 'ligneClaire'): THREE.Vector2[] => {
    // (radius, y) lathe profile, chin → crown; y in [0, headSize]
    const pts: Array<[number, number]> = style === 'animeSharp'
      ? [[0.02, 0.0], [0.42, 0.03], [0.62, 0.12], [0.78, 0.26], [0.9, 0.42], [0.97, 0.58], [0.94, 0.72], [0.8, 0.86], [0.55, 0.95], [0.24, 1.0], [0.02, 1.02]]
      : [[0.02, 0.0], [0.5, 0.03], [0.74, 0.14], [0.88, 0.3], [0.97, 0.48], [0.99, 0.64], [0.9, 0.8], [0.72, 0.92], [0.45, 0.99], [0.18, 1.02], [0.02, 1.03]];
    return pts.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r * headRadius * 1.12), y * headSize));
  };
  const headStyle = faceRig?.style ?? 'animeSharp';
  const headMesh = new THREE.Mesh(new THREE.LatheGeometry(headProfile(headStyle), 26), skinMat);
  headMesh.scale.set(0.96, 1, 0.88);
  headMesh.position.y = headCenterY - headSize * 0.5;
  headG.add(headMesh);

  const cue0 = getFaceCueAt(faceRig, 0);
  const faceHandle: Face3dHandle = createFace3dTexture({
    style: headStyle,
    mouthShape: 'rest',
    blink: false,
    expression: cue0.expression,
    lookX: cue0.lookX,
    lookY: cue0.lookY,
    skinColor: faceRig?.skinColor,
    skinShadow: faceRig?.skinShadow,
    eyeColor: faceRig?.eyeColor,
    browColor: faceRig?.browColor,
    scleraColor: faceRig?.scleraColor,
    blush: faceRig?.blush,
    freckles: faceRig?.freckles,
    hatching: faceRig?.hatching,
  });
  const faceShell = createFace3dShell(headRadius * 1.14, faceHandle, { preserveFlatColor: profile?.preserveFlatColor ?? true });
  faceShell.name = 'char3d-face';
  faceShell.position.set(headRadius * 0.06, headCenterY, 0);
  faceShell.scale.set(0.96, 1, 0.9);
  headG.add(faceShell);

  const hatG = reg('hat', new THREE.Group()) as THREE.Group;
  hatG.position.set(0, headSize * 0.86, 0);
  headG.add(hatG);

  /* ---------------- hair (360° shell system) ---------------- */
  const hair = spec.hair;
  const hairG = new THREE.Group();
  hairG.name = 'char3d-hair';
  hairG.position.set(-headRadius * 0.08, headCenterY + headSize * 0.04, 0);
  headG.add(hairG);
  const dome = (phiStart: number, phiLength: number, thetaLength: number, mat: THREE.Material, rMul = 1.14): THREE.Mesh => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(headRadius * rMul, 22, 14, phiStart, phiLength, 0, thetaLength), mat);
    m.name = 'char3d-hair-dome';
    return m;
  };
  // phi ∈ [−0.46π, +0.46π] around −X (back): the +X face stays 100% open (§4.1)
  const BACK_PHI = 0.46 * Math.PI;
  if (hair.style === 'spikyAnime' || hair.style === 'shortCrop') {
    hairG.add(dome(-BACK_PHI, BACK_PHI * 2, hair.style === 'spikyAnime' ? 0.52 * Math.PI : 0.44 * Math.PI, hairMat));
    // crown/front fringe band so extreme close-ups never show a bare tall forehead
    const fringe = dome(Math.PI - 0.62, 1.24, hair.style === 'spikyAnime' ? 0.34 * Math.PI : 0.26 * Math.PI, hairMat, 1.12);
    fringe.position.y = headRadius * 0.1;
    hairG.add(fringe);
  }
  if (hair.style === 'bob') {
    hairG.add(dome(-BACK_PHI, BACK_PHI * 2, 0.7 * Math.PI, hairMat));
    for (const phiC of [Math.PI / 2, -Math.PI / 2]) {
      const side = dome(phiC - 0.38, 0.76, 0.64 * Math.PI, hairMat, 1.16);
      hairG.add(side);
    }
    const fringe = dome(Math.PI - 0.58, 1.16, 0.3 * Math.PI, hairMat, 1.12);
    fringe.position.y = headRadius * 0.08;
    hairG.add(fringe);
  }
  if (hair.style === 'brimmedCap') {
    const capMat = styled(hair.capColorHex ?? hair.colorHex);
    const crown = dome(-Math.PI, Math.PI * 2, 0.46 * Math.PI, capMat, 1.18);
    crown.scale.y = 0.72;
    hairG.add(crown);
    const brimMat = styled(hair.brimColorHex ?? hair.capColorHex ?? hair.colorHex);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(headRadius * 1.5, headRadius * 1.62, headRadius * 0.16, 20), brimMat);
    brim.name = 'char3d-hair-brim';
    brim.position.set(headRadius * 0.62, headRadius * 0.52, 0);
    brim.rotation.z = -0.12;
    hairG.add(brim);
    hairG.add(dome(-BACK_PHI, BACK_PHI * 2, 0.5 * Math.PI, hairMat, 1.1));
  }
  if (hair.style === 'spikyAnime') {
    const spikeCount = Math.max(4, Math.round(hair.spikes));
    for (let i = 0; i < spikeCount; i++) {
      const theta = (0.12 + rng() * 0.5) * Math.PI; // upper dome
      const phi = (rng() - 0.5) * Math.PI * 1.7; // biased to back/sides, sparse at front crown
      const dir = new THREE.Vector3(
        -Math.cos(phi) * Math.sin(theta),
        Math.cos(theta),
        Math.sin(phi) * Math.sin(theta),
      ).normalize();
      const len = headSize * (0.3 + rng() * 0.22);
      const spike = new THREE.Mesh(new THREE.ConeGeometry(headRadius * 0.3, len, 7), rng() < 0.22 ? hairHiMat : hairMat);
      spike.name = 'char3d-hair-spike';
      spike.position.copy(dir.clone().multiplyScalar(headRadius * 1.02)).add(new THREE.Vector3(0, len * 0.3, 0));
      spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      hairG.add(spike);
    }
  }

  /* ---------------- accessories ---------------- */
  const boneAnchor = (name: CanonicalBoneName): THREE.Object3D => bones[name] ?? rigRoot;
  for (const acc of spec.accessories ?? []) {
    const parent = boneAnchor(acc.attachBone);
    const holder = new THREE.Group();
    holder.name = `char3d-acc-${acc.kind}`;
    holder.position.set(acc.offset[0], acc.offset[1], acc.offset[2]);
    holder.scale.setScalar(Math.max(0.05, acc.scale));
    const accMat = styled(acc.colorHex);
    switch (acc.kind) {
      case 'belt': {
        const belt = new THREE.Mesh(new THREE.TorusGeometry(P.waistWidth * 0.54, 0.018, 8, 24), accMat);
        belt.rotation.x = Math.PI / 2;
        belt.scale.set(depthScale, 1, 1);
        holder.add(belt);
        break;
      }
      case 'scarf': {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(headRadius * 0.85, headRadius * 0.3, 10, 20), accMat);
        ring.rotation.x = Math.PI / 2;
        holder.add(ring);
        const tail = new THREE.Mesh(new THREE.BoxGeometry(0.02, headSize * 1.1, headRadius * 0.55), accMat);
        tail.position.set(P.chestDepth * 0.5, -headSize * 0.5, headRadius * 0.4);
        holder.add(tail);
        break;
      }
      case 'badge': {
        const badge = new THREE.Mesh(new THREE.CylinderGeometry(headRadius * 0.34, headRadius * 0.34, 0.014, 14), accMat);
        badge.rotation.z = Math.PI / 2;
        holder.add(badge);
        break;
      }
      case 'satchel': {
        const bag = new THREE.Mesh(new THREE.BoxGeometry(P.chestDepth * 0.7, headSize * 0.7, headSize * 0.42), accMat);
        bag.position.y = -headSize * 0.3;
        holder.add(bag);
        break;
      }
      case 'sheath': {
        const sheath = new THREE.Mesh(new THREE.BoxGeometry(0.03, armLen * 0.62, 0.055), accMat);
        sheath.position.y = -armLen * 0.2;
        sheath.rotation.z = 0.5;
        holder.add(sheath);
        break;
      }
      case 'glasses': {
        for (const s of [-1, 1]) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(headRadius * 0.34, 0.008, 8, 20), accMat);
          ring.rotation.y = Math.PI / 2;
          ring.position.set(headRadius * 0.95, headSize * 0.06, s * headRadius * 0.44);
          holder.add(ring);
        }
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, headRadius * 0.5), accMat);
        bridge.position.set(headRadius * 0.95, headSize * 0.08, 0);
        holder.add(bridge);
        break;
      }
      case 'hat': {
        const top = new THREE.Mesh(new THREE.CylinderGeometry(headRadius * 0.78, headRadius * 0.86, headSize * 0.42, 16), accMat);
        top.position.y = headSize * 0.18;
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(headRadius * 1.35, headRadius * 1.42, 0.014, 20), accMat);
        holder.add(top, brim);
        break;
      }
    }
    parent.add(holder);
  }

  // Ink outlines over the whole rig (face shell + hair spikes are NOT exempt
  // here — hair spikes are solid geometry and take hulls like the body; the
  // face decal is skipped via skipOutline). Deterministic: same group in,
  // same hulls in Stage/Export/CLI.
  addInkOutlines(group, profile);

  const loc = spec.locomotion ?? IDLE_LOCOMOTION;
  const coatBillow = Number.isFinite(loc.coatBillowGain) ? loc.coatBillowGain : 1;
  let disposed = false;

  const update = (timeSec: number, state: Char3dUpdateState): void => {
    if (disposed) return;
    const t = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
    const pose = locomotionPoseAt(loc, t, legDims);
    rigRoot.position.set(pose.position[0], pose.position[1], pose.position[2]);
    rigRoot.rotation.y = pose.yawRad;
    pelvisG.position.y = pose.pelvisY;
    pelvisG.scale.set(pose.scaleX, pose.scaleY, 1);
    spineG.position.y = torsoLen * 0.45 + pose.spineY;
    const spineRotZ = -pose.spineTiltDeg * DEG;
    spineG.rotation.z = spineRotZ;
    chestG.rotation.z = spineRotZ * 0.5;
    neckG.rotation.z = spineRotZ * 0.25;
    headG.rotation.z = Math.sin(TWO_PI * pose.phase) * pose.headLagRad * 0.32 - (spineRotZ * 1.75) * 0.3;

    const L = pose.left;
    const R = pose.right;
    const hipL = bones.leftHip as THREE.Group;
    const hipR = bones.rightHip as THREE.Group;
    const kneeL = bones.leftKnee as THREE.Group;
    const kneeR = bones.rightKnee as THREE.Group;
    const ankleL = bones.leftAnkle as THREE.Group;
    const ankleR = bones.rightAnkle as THREE.Group;
    hipL.rotation.z = L.thighDeg * DEG;
    kneeL.rotation.z = L.kneeDeg * DEG;
    ankleL.rotation.z = L.ankleDeg * DEG;
    hipR.rotation.z = R.thighDeg * DEG;
    kneeR.rotation.z = R.kneeDeg * DEG;
    ankleR.rotation.z = R.ankleDeg * DEG;

    const shL = bones.leftShoulder as THREE.Group;
    const shR = bones.rightShoulder as THREE.Group;
    const elL = bones.leftElbow as THREE.Group;
    const elR = bones.rightElbow as THREE.Group;
    shL.rotation.z = L.upperArmDeg * DEG;
    elL.rotation.z = L.elbowDeg * DEG;
    shR.rotation.z = R.upperArmDeg * DEG;
    elR.rotation.z = R.elbowDeg * DEG;

    // Coat tails: drag + billow secondary motion, phase-lagged behind the walk.
    const w = pose.moveWeight;
    const billow = (0.12 + 0.3 * w * coatBillow) * (0.6 + 0.4 * Math.sin(TWO_PI * pose.phase - 1.1));
    const idleSway = Math.sin(t * 1.7) * 0.03 * (1 - w);
    for (let i = 0; i < coatTailPivots.length; i++) {
      const pivot = coatTailPivots[i];
      pivot.rotation.z = -billow - idleSway * (1 + i * 0.4);
      pivot.rotation.x = Math.sin(TWO_PI * pose.phase - 0.8 + i * 0.9) * 0.1 * w * coatBillow;
    }

    if (state?.opacity !== undefined && Number.isFinite(state.opacity)) {
      const next = Math.min(1, Math.max(0, state.opacity));
      if (next !== currentOpacity) {
        currentOpacity = next;
        for (const m of styledMats) applyOpacity(m, next);
        if (trimMat) applyOpacity(trimMat, next);
      }
    }

    const cue = getFaceCueAt(faceRig, t);
    faceHandle.update({
      style: headStyle,
      mouthShape: state?.mouthShape ?? 'rest',
      blink: cue.blinkOverride ?? state?.blink ?? false,
      expression: cue.expression,
      lookX: cue.lookX,
      lookY: cue.lookY,
      skinColor: faceRig?.skinColor,
      skinShadow: faceRig?.skinShadow,
      eyeColor: faceRig?.eyeColor,
      browColor: faceRig?.browColor,
      scleraColor: faceRig?.scleraColor,
      blush: faceRig?.blush,
      freckles: faceRig?.freckles,
      hatching: faceRig?.hatching,
    });
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    faceHandle.dispose();
    styledMats.clear();
    disposeObject3dResources(group);
  };

  const ready: Promise<void> = Promise.resolve();
  return { group, bones, ready, spec, update, dispose };
}
