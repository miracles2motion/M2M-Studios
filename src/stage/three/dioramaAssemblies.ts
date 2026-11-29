import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { DioramaAssemblyKind, Material3DPreset } from '../../types/motionDoc';
import { clamp, easeOutQuint, springEval } from '../physics';
import { applyVolumePreservingSquash, createStudio3DMaterial } from './materials3d';
import { getCachedSdfGeometry } from './sdfMesh';
import { getBeveledText3DGeometry } from './text3dGeometry';

const glbCache = new Map<string, THREE.Group>();
const glbPending = new Set<string>();

export interface AssemblyBuildParams {
  assembly: DioramaAssemblyKind;
  materialPreset: Material3DPreset;
  primaryHex: string;
  secondaryHex: string;
  rimTintHex?: string;
  roughness?: number;
  metalness?: number;
  extrudeDepth?: number;
  bevelSize?: number;
  text3dContent?: string;
  glbDataUrl?: string;
  castShadow?: boolean;
  opacity?: number;
  silhouetteState: 'normal' | 'flashNegative' | 'flatSilhouette';
}

function makeRoundedBoxGeometry(w: number, h: number, d: number, bevel = 0.07): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const hw = Math.max(0.05, w / 2 - bevel);
  const hh = Math.max(0.05, h / 2 - bevel);
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.04, d - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
  });
  geo.center();
  return geo;
}

/**
 * Constructs a Three.js Group for any of the 19 Volumetric 3D Diorama, SDF Hardware,
 * Extruded Text3D, or Custom .glb Assemblies!
 */
export function buildDioramaAssemblyGroup(params: AssemblyBuildParams): THREE.Group {
  const group = new THREE.Group();

  const matPrimary = createStudio3DMaterial({
    preset: params.materialPreset,
    colorHex: params.primaryHex,
    roughnessOverride: params.roughness,
    metalnessOverride: params.metalness,
    rimTintHex: params.rimTintHex,
    opacity: params.opacity,
    silhouetteState: params.silhouetteState,
  });

  const matSecondary = createStudio3DMaterial({
    preset: params.materialPreset === 'frostedGlass' ? 'pixarSoftClay' : params.materialPreset,
    colorHex: params.secondaryHex,
    roughnessOverride: params.roughness,
    metalnessOverride: params.metalness,
    rimTintHex: params.rimTintHex,
    opacity: params.opacity,
    silhouetteState: params.silhouetteState,
    isAccentSubpart: true,
  });

  const matGlass = createStudio3DMaterial({
    preset: 'frostedGlass',
    colorHex: params.secondaryHex,
    opacity: params.opacity,
    silhouetteState: params.silhouetteState,
  });

  const matDarkEye = createStudio3DMaterial({
    preset: 'glossyVinylToy',
    colorHex: '#10121A',
    roughnessOverride: 0.1,
    silhouetteState: params.silhouetteState,
    isAccentSubpart: true,
  });

  const enableShadows = (obj: THREE.Object3D) => {
    obj.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.castShadow = Boolean(params.castShadow);
        child.receiveShadow = true;
      }
    });
  };

  switch (params.assembly) {
    case 'FocusCoreDome': {
      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.18, 0.24, 36), matSecondary);
      pedestal.position.y = -0.82;
      group.add(pedestal);

      const core = new THREE.Mesh(new THREE.SphereGeometry(0.52, 36, 36), matPrimary);
      core.name = 'focusCore';
      core.position.y = -0.08;
      group.add(core);

      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.98, 36, 28, 0, Math.PI * 2, 0, Math.PI * 0.58),
        matGlass
      );
      dome.name = 'glassDome';
      dome.position.y = -0.7;
      group.add(dome);

      for (let i = 0; i < 4; i++) {
        const cube = new THREE.Mesh(makeRoundedBoxGeometry(0.24, 0.24, 0.24, 0.04), matSecondary);
        cube.name = `orbiter_${i}`;
        group.add(cube);
      }
      break;
    }

    case 'ClayDominoChain': {
      for (let i = 0; i < 5; i++) {
        const pivot = new THREE.Group();
        pivot.name = `domino_${i}`;
        pivot.position.set(-1.1 + i * 0.55, -0.75, 0);
        const slab = new THREE.Mesh(
          makeRoundedBoxGeometry(0.24, 1.32, 0.62, 0.05),
          i % 2 === 0 ? matPrimary : matSecondary
        );
        slab.position.set(0, 0.66, 0);
        pivot.add(slab);
        group.add(pivot);
      }
      break;
    }

    case 'ExpressiveClayOrb': {
      const bodyGroup = new THREE.Group();
      bodyGroup.name = 'mascotBody';
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.86, 40, 40), matPrimary);
      bodyGroup.add(sphere);

      const eyeL = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.14, 8, 12), matDarkEye);
      eyeL.name = 'eyeL';
      eyeL.position.set(-0.24, 0.14, 0.78);
      bodyGroup.add(eyeL);

      const eyeR = eyeL.clone();
      eyeR.name = 'eyeR';
      eyeR.position.set(0.24, 0.14, 0.78);
      bodyGroup.add(eyeR);

      const antenna = new THREE.Mesh(new THREE.SphereGeometry(0.16, 18, 18), matSecondary);
      antenna.name = 'antenna';
      antenna.position.set(0, 1.05, 0);
      bodyGroup.add(antenna);

      group.add(bodyGroup);
      break;
    }

    case 'SdfHardwarePod': {
      const podMesh = new THREE.Mesh(getCachedSdfGeometry('hardwarePod'), matPrimary);
      podMesh.name = 'sdfHull';
      group.add(podMesh);

      // Recessed inner speaker mesh accent (stays black in flatSilhouette mode!)
      const grille = new THREE.Mesh(new THREE.SphereGeometry(0.32, 24, 24), matSecondary);
      grille.position.set(0, -0.12, 0.34);
      grille.scale.set(1, 1, 0.35);
      group.add(grille);
      break;
    }

    case 'SdfMetaballSculpture': {
      const meta = new THREE.Mesh(getCachedSdfGeometry('metaballSculpture'), matPrimary);
      meta.name = 'sdfHull';
      group.add(meta);
      break;
    }

    case 'SdfMonolithDevice': {
      const mono = new THREE.Mesh(getCachedSdfGeometry('monolithDevice'), matPrimary);
      mono.name = 'sdfHull';
      group.add(mono);

      const screen = new THREE.Mesh(makeRoundedBoxGeometry(0.82, 1.38, 0.05, 0.02), matSecondary);
      screen.position.set(0, 0.04, 0.14);
      group.add(screen);
      break;
    }

    case 'Tower3DBars': {
      const heights = [0.65, 1.05, 0.88, 1.48, 1.88];
      heights.forEach((h, i) => {
        const col = new THREE.Mesh(
          makeRoundedBoxGeometry(0.36, h, 0.36, 0.05),
          i === heights.length - 1 ? matPrimary : matSecondary
        );
        col.name = `bar3d_${i}`;
        col.userData.targetH = h;
        col.position.set(-1.0 + i * 0.5, -0.85 + h / 2, 0);
        group.add(col);
      });
      break;
    }

    case 'BouncingMarblesScatter': {
      for (let i = 0; i < 6; i++) {
        const m = new THREE.Mesh(
          new THREE.SphereGeometry(0.28 + (i % 3) * 0.06, 28, 28),
          i % 2 === 0 ? matPrimary : matSecondary
        );
        m.name = `marble_${i}`;
        group.add(m);
      }
      break;
    }

    case 'Vault3DSafe': {
      const frame = new THREE.Mesh(makeRoundedBoxGeometry(1.75, 1.75, 0.55, 0.12), matPrimary);
      group.add(frame);
      const wheel = new THREE.Group();
      wheel.name = 'vaultWheel';
      wheel.position.z = 0.34;
      const torus = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.07, 16, 36), matSecondary);
      wheel.add(torus);
      for (let s = 0; s < 3; s++) {
        const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.9, 12), matSecondary);
        spoke.rotation.z = (s * Math.PI) / 3;
        wheel.add(spoke);
      }
      group.add(wheel);
      break;
    }

    case 'BalanceScale3D': {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 1.6, 20), matSecondary);
      pillar.position.y = -0.15;
      group.add(pillar);
      const beam = new THREE.Group();
      beam.name = 'scaleBeam';
      beam.position.y = 0.55;
      const bar = new THREE.Mesh(makeRoundedBoxGeometry(2.1, 0.12, 0.14, 0.03), matPrimary);
      beam.add(bar);
      const panL = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.28, 0.14, 24), matPrimary);
      panL.position.set(-0.92, -0.48, 0);
      const panR = panL.clone();
      panR.position.set(0.92, -0.48, 0);
      beam.add(panL, panR);
      group.add(beam);
      break;
    }

    case 'MagnetAttract3D': {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.22, 20, 36, Math.PI), matPrimary);
      arch.rotation.z = Math.PI / 2;
      arch.position.x = -0.35;
      group.add(arch);
      for (let i = 0; i < 3; i++) {
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.19, 20, 20), matSecondary);
        ball.name = `magBall_${i}`;
        group.add(ball);
      }
      break;
    }

    case 'RocketStage3D': {
      const rocket = new THREE.Group();
      rocket.name = 'rocketRoot';
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, 1.15, 28), matPrimary);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.62, 28), matSecondary);
      nose.position.y = 0.88;
      rocket.add(body, nose);
      for (let f = 0; f < 3; f++) {
        const fin = new THREE.Mesh(makeRoundedBoxGeometry(0.12, 0.45, 0.36, 0.03), matSecondary);
        const a = (f * Math.PI * 2) / 3;
        fin.position.set(Math.cos(a) * 0.44, -0.4, Math.sin(a) * 0.44);
        fin.rotation.y = -a;
        rocket.add(fin);
      }
      group.add(rocket);
      break;
    }

    case 'ClockworkGears3D': {
      const makeGear = (radius: number, teeth: number, mat: THREE.Material) => {
        const g = new THREE.Group();
        g.add(new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.22, 28), mat));
        for (let t = 0; t < teeth; t++) {
          const tooth = new THREE.Mesh(makeRoundedBoxGeometry(0.18, 0.22, 0.22, 0.03), mat);
          const a = (t / teeth) * Math.PI * 2;
          tooth.position.set(Math.cos(a) * (radius + 0.08), 0, Math.sin(a) * (radius + 0.08));
          tooth.rotation.y = -a;
          g.add(tooth);
        }
        g.rotation.x = Math.PI / 2;
        return g;
      };
      const g1 = makeGear(0.62, 10, matPrimary);
      g1.name = 'gear1';
      g1.position.set(-0.54, 0.12, 0);
      const g2 = makeGear(0.45, 8, matSecondary);
      g2.name = 'gear2';
      g2.position.set(0.62, -0.18, 0);
      group.add(g1, g2);
      break;
    }

    case 'CoinStack3D': {
      for (let i = 0; i < 5; i++) {
        const coin = new THREE.Mesh(
          new THREE.CylinderGeometry(0.68, 0.68, 0.2, 32),
          i === 4 ? matPrimary : matSecondary
        );
        coin.name = `coin_${i}`;
        group.add(coin);
      }
      break;
    }

    case 'FunnelDrop3D': {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.15, 32, 1, true), matGlass);
      cone.rotation.x = Math.PI;
      cone.position.y = 0.22;
      group.add(cone);
      const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.55, 24), matPrimary);
      spout.position.y = -0.52;
      group.add(spout);
      const drop = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 24), matSecondary);
      drop.name = 'funnelDrop';
      group.add(drop);
      break;
    }

    case 'ToggleSwitch3D': {
      const track = new THREE.Mesh(makeRoundedBoxGeometry(1.9, 0.88, 0.34, 0.16), matSecondary);
      group.add(track);
      const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.36, 28, 28), matPrimary);
      thumb.name = 'toggleThumb';
      thumb.position.z = 0.2;
      group.add(thumb);
      break;
    }

    case 'FloatingIslandPedestal': {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.85, 0.42, 8), matPrimary);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.05, 14, 64), matSecondary);
      ring.name = 'pedestalRing';
      ring.rotation.x = 1.35;
      group.add(top, ring);
      break;
    }

    case 'ExtrudedText3D': {
      const textGeo = getBeveledText3DGeometry(
        params.text3dContent || '3D CLAY',
        params.extrudeDepth ?? 0.7,
        params.bevelSize ?? 0.12
      );
      const textMesh = new THREE.Mesh(textGeo, matPrimary);
      textMesh.name = 'extrudedText';
      group.add(textMesh);
      break;
    }

    case 'CustomGlb': {
      const url = params.glbDataUrl;
      if (url && glbCache.has(url)) {
        group.add(glbCache.get(url)!.clone(true));
      } else if (url && !glbPending.has(url)) {
        glbPending.add(url);
        const loader = new GLTFLoader();
        loader.load(
          url,
          (gltf) => {
            const root = gltf.scene;
            const box = new THREE.Box3().setFromObject(root);
            const center = new THREE.Vector3();
            const size = new THREE.Vector3();
            box.getCenter(center);
            box.getSize(size);
            const maxDim = Math.max(0.001, size.x, size.y, size.z);
            const normScale = 1.9 / maxDim;
            const wrapper = new THREE.Group();
            root.position.sub(center);
            wrapper.add(root);
            wrapper.scale.setScalar(normScale);
            glbCache.set(url, wrapper);
            glbPending.delete(url);
          },
          undefined,
          () => {
            glbPending.delete(url);
          }
        );
        // Temporary smooth placeholder while async GLB parses
        group.add(new THREE.Mesh(getCachedSdfGeometry('hardwarePod'), matPrimary));
      } else {
        group.add(new THREE.Mesh(getCachedSdfGeometry('hardwarePod'), matPrimary));
      }
      break;
    }
  }

  enableShadows(group);
  return group;
}

/**
 * Deterministically evaluates sub-part choreography + Disney Volume-Preserving Squash
 * at exact timestamp `localTimeSec` (`0.0s .. beatDurationSec`).
 */
export function evaluateDioramaPose(
  group: THREE.Group,
  assembly: DioramaAssemblyKind,
  localTimeSec: number,
  localProgress: number,
  squashIntensity = 0.4,
  spinSpeed = 0.45
): void {
  const eased = easeOutQuint(clamp(localProgress * 1.35, 0, 1));
  const sp = springEval(localTimeSec, { stiffness: 210, damping: 17 });

  // Volume-preserving gentle breathing / landing squash
  const impactWave = 1 + Math.sin(localTimeSec * 4.2) * 0.06 * squashIntensity + (1 - sp) * 0.22 * squashIntensity;
  const [sx, sy, sz] = applyVolumePreservingSquash(impactWave);
  group.scale.multiply(new THREE.Vector3(sx, sy, sz));

  // Continuous turntable spin
  group.rotation.y += localTimeSec * spinSpeed;

  switch (assembly) {
    case 'FocusCoreDome': {
      const dome = group.getObjectByName('glassDome');
      if (dome) {
        dome.position.y = -0.7 + (1 - eased) * 1.1;
      }
      const core = group.getObjectByName('focusCore');
      if (core) {
        core.scale.setScalar(0.92 + Math.sin(localTimeSec * 3.5) * 0.08);
      }
      for (let i = 0; i < 4; i++) {
        const orb = group.getObjectByName(`orbiter_${i}`);
        if (orb) {
          const a = localTimeSec * 1.6 + (i * Math.PI) / 2;
          orb.position.set(Math.cos(a) * 1.32, Math.sin(a * 1.5) * 0.35, Math.sin(a) * 1.32);
          orb.rotation.set(a, a * 0.7, 0);
        }
      }
      break;
    }

    case 'ClayDominoChain': {
      for (let i = 0; i < 5; i++) {
        const dom = group.getObjectByName(`domino_${i}`);
        if (dom) {
          const tLocal = clamp((localProgress - i * 0.12) * 3.0, 0, 1);
          dom.rotation.z = -easeOutQuint(tLocal) * (i === 4 ? 1.32 : 0.64);
        }
      }
      break;
    }

    case 'ExpressiveClayOrb': {
      const body = group.getObjectByName('mascotBody');
      if (body) {
        const hop = Math.abs(Math.sin(localTimeSec * 3.4));
        body.position.y = hop * 0.36 - 0.15;
        body.rotation.z = Math.sin(localTimeSec * 2.2) * 0.12;
        const blink = Math.sin(localTimeSec * 3.1) > 0.94 ? 0.12 : 1;
        const eyeL = body.getObjectByName('eyeL');
        const eyeR = body.getObjectByName('eyeR');
        if (eyeL) eyeL.scale.y = blink;
        if (eyeR) eyeR.scale.y = blink;
      }
      break;
    }

    case 'Tower3DBars': {
      for (let i = 0; i < 5; i++) {
        const col = group.getObjectByName(`bar3d_${i}`);
        if (col) {
          const pBar = clamp((localProgress - i * 0.08) * 2.4, 0.08, 1);
          const s = easeOutQuint(pBar);
          const th = (col.userData.targetH as number) || 1;
          col.scale.y = s;
          col.position.y = -0.85 + (th * s) / 2;
        }
      }
      break;
    }

    case 'BouncingMarblesScatter': {
      for (let i = 0; i < 6; i++) {
        const m = group.getObjectByName(`marble_${i}`);
        if (m) {
          const a = (i / 6) * Math.PI * 2 + localTimeSec * 0.5;
          const bounce = Math.abs(Math.sin(localTimeSec * 3.8 + i * 0.9));
          m.position.set(Math.cos(a) * 0.85, -0.55 + bounce * 0.85, Math.sin(a) * 0.85);
        }
      }
      break;
    }

    case 'Vault3DSafe': {
      const wheel = group.getObjectByName('vaultWheel');
      if (wheel) wheel.rotation.z = eased * Math.PI * 1.5;
      break;
    }

    case 'BalanceScale3D': {
      const beam = group.getObjectByName('scaleBeam');
      if (beam) beam.rotation.z = Math.sin(localTimeSec * 3.2) * Math.exp(-localTimeSec * 0.9) * 0.35;
      break;
    }

    case 'MagnetAttract3D': {
      for (let i = 0; i < 3; i++) {
        const b = group.getObjectByName(`magBall_${i}`);
        if (b) {
          const startX = 1.25;
          b.position.set(startX - eased * 1.05, (i - 1) * 0.42, 0);
        }
      }
      break;
    }

    case 'RocketStage3D': {
      const r = group.getObjectByName('rocketRoot');
      if (r) {
        r.position.y = -0.35 + eased * 0.65 + Math.sin(localTimeSec * 8) * 0.025;
      }
      break;
    }

    case 'ClockworkGears3D': {
      const g1 = group.getObjectByName('gear1');
      const g2 = group.getObjectByName('gear2');
      if (g1) g1.rotation.z = localTimeSec * 1.2;
      if (g2) g2.rotation.z = -localTimeSec * 1.5;
      break;
    }

    case 'CoinStack3D': {
      for (let i = 0; i < 5; i++) {
        const c = group.getObjectByName(`coin_${i}`);
        if (c) {
          const drop = clamp((localProgress - i * 0.1) * 3.2, 0, 1);
          c.position.y = -0.65 + i * 0.24 + (1 - easeOutQuint(drop)) * 1.1;
        }
      }
      break;
    }

    case 'FunnelDrop3D': {
      const d = group.getObjectByName('funnelDrop');
      if (d) {
        const loopP = (localTimeSec * 0.85) % 1;
        d.position.y = 1.05 - loopP * 2.1;
      }
      break;
    }

    case 'ToggleSwitch3D': {
      const th = group.getObjectByName('toggleThumb');
      if (th) {
        th.position.x = -0.48 + eased * 0.96;
      }
      break;
    }

    case 'FloatingIslandPedestal': {
      const ring = group.getObjectByName('pedestalRing');
      if (ring) ring.rotation.z = localTimeSec * 0.9;
      break;
    }
  }
}
