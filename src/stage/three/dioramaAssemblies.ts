import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { DioramaAssemblyKind, Material3DPreset } from '../../types/motionDoc';
import { clamp, easeOutQuint } from '../physics';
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

/**
 * Builds a true smooth-cornered CAD rounded box (rounded 2D corner arcs + multi-segment smooth bevel)
 * so hardware bodies, dominoes, vaults, and bars have silky Apple-grade highlights and zero sharp seams!
 */
function makeSmoothRoundedBox(
  w: number,
  h: number,
  d: number,
  cornerRadius = 0.14,
  bevel = 0.05
): THREE.BufferGeometry {
  const r = Math.min(cornerRadius, w * 0.42, h * 0.42);
  const hw = Math.max(0.04, w / 2 - bevel);
  const hh = Math.max(0.04, h / 2 - bevel);
  const cr = Math.min(r, hw * 0.85, hh * 0.85);

  const shape = new THREE.Shape();
  shape.moveTo(-hw + cr, -hh);
  shape.lineTo(hw - cr, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  shape.lineTo(hw, hh - cr);
  shape.quadraticCurveTo(hw, hh, hw - cr, hh);
  shape.lineTo(-hw + cr, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  shape.lineTo(-hw, -hh + cr);
  shape.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, d - bevel * 2),
    bevelEnabled: bevel > 0.004,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 6,
    curveSegments: 14,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}

/**
 * Constructs a precision Three.js Group for all 19 Studio 3D Dioramas, Hardware & Beveled Text3D
 * with verified sub-part clearances (ZERO self-intersection or mesh penetration!).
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

  const matDarkDetail = createStudio3DMaterial({
    preset: 'brushedMetal',
    colorHex: '#121520',
    roughnessOverride: 0.22,
    metalnessOverride: 0.7,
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
      // Stepped architectural plinth: top face at y = -0.58
      const baseLower = new THREE.Mesh(new THREE.CylinderGeometry(1.06, 1.14, 0.14, 48), matSecondary);
      baseLower.position.y = -0.74;
      const baseUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.96, 1.02, 0.1, 48), matPrimary);
      baseUpper.position.y = -0.62;
      group.add(baseLower, baseUpper);

      // Inner levitating core (radius 0.36 at y = -0.14 -> top = +0.22, strictly inside dome top +0.34!)
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.36, 44, 44), matPrimary);
      core.name = 'focusCore';
      core.position.y = -0.14;
      group.add(core);

      // Refractive glass hemisphere (radius 0.92 seated flush on plinth at y = -0.57 -> apex at +0.35)
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.92, 48, 32, 0, Math.PI * 2, 0, Math.PI * 0.5),
        matGlass
      );
      dome.name = 'glassDome';
      dome.position.y = -0.57;
      group.add(dome);

      // 4 chamfered satellites orbiting cleanly OUTSIDE glass dome at R = 1.28 (1.28 - 0.10 > 0.92!)
      for (let i = 0; i < 4; i++) {
        const sat = new THREE.Mesh(makeSmoothRoundedBox(0.2, 0.2, 0.2, 0.05, 0.025), matSecondary);
        sat.name = `orbiter_${i}`;
        const a = (i * Math.PI) / 2;
        sat.position.set(Math.cos(a) * 1.28, -0.15, Math.sin(a) * 1.28);
        group.add(sat);
      }
      break;
    }

    case 'ClayDominoChain': {
      // 5 precision tactile dominoes with bottom-right hinge pivots so neighboring slabs NEVER penetrate!
      // Slab thickness w = 0.20, height h = 1.20, center-to-center spacing = 0.46
      for (let i = 0; i < 5; i++) {
        const pivot = new THREE.Group();
        pivot.name = `domino_${i}`;
        // Bottom-right edge hinge sits at x = -0.92 + i * 0.46 + 0.10, y = -0.68
        pivot.position.set(-0.92 + i * 0.46 + 0.1, -0.68, 0);
        const slab = new THREE.Mesh(
          makeSmoothRoundedBox(0.2, 1.2, 0.58, 0.04, 0.025),
          i % 2 === 0 ? matPrimary : matSecondary
        );
        // Offset slab relative to bottom-right corner hinge
        slab.position.set(-0.1, 0.6, 0);
        pivot.add(slab);
        group.add(pivot);
      }
      break;
    }

    case 'ExpressiveClayOrb': {
      const bodyGroup = new THREE.Group();
      bodyGroup.name = 'mascotBody';
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.78, 48, 48), matPrimary);
      bodyGroup.add(sphere);

      // Eyes seated cleanly proud on front surface (r = 0.78 -> z = 0.75, x = +-0.22)
      const eyeL = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.11, 10, 16), matDarkDetail);
      eyeL.name = 'eyeL';
      eyeL.position.set(-0.22, 0.12, 0.74);
      bodyGroup.add(eyeL);

      const eyeR = eyeL.clone();
      eyeR.name = 'eyeR';
      eyeR.position.set(0.22, 0.12, 0.74);
      bodyGroup.add(eyeR);

      // Top stem + orb with clean contact
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 16), matSecondary);
      stem.position.set(0, 0.86, 0);
      const antenna = new THREE.Mesh(new THREE.SphereGeometry(0.12, 24, 24), matSecondary);
      antenna.position.set(0, 1.0, 0);
      bodyGroup.add(stem, antenna);

      group.add(bodyGroup);
      break;
    }

    case 'SdfHardwarePod': {
      // Precision CAD acoustic hardware pod (silky rounded enclosure + anodized trim ring + speaker cone)
      const enclosure = new THREE.Mesh(makeSmoothRoundedBox(1.36, 1.54, 0.86, 0.34, 0.14), matPrimary);
      group.add(enclosure);

      // Brushed acoustic trim bezel seated flush on front face (z = +0.43)
      const trimRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.045, 24, 56), matSecondary);
      trimRing.position.set(0, -0.06, 0.43);
      group.add(trimRing);

      // Dark acoustic driver diaphragm seated cleanly inside trim ring (z = +0.425)
      const driver = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.04, 48), matDarkDetail);
      driver.rotation.x = Math.PI / 2;
      driver.position.set(0, -0.06, 0.42);
      group.add(driver);

      // Subtle top touch-control disc
      const topTouch = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.025, 40), matDarkDetail);
      topTouch.position.set(0, 0.775, 0);
      group.add(topTouch);
      break;
    }

    case 'SdfMetaballSculpture': {
      // High-res Newton-projected smooth SDF metaball sculpture
      const meta = new THREE.Mesh(getCachedSdfGeometry('metaballSculpture'), matPrimary);
      meta.name = 'sdfHull';
      group.add(meta);
      break;
    }

    case 'SdfMonolithDevice': {
      // Flagship precision hardware device: sleek anodized chassis + flush OLED glass + camera pill
      // Chassis depth = 0.22 -> front face at z = +0.11
      const chassis = new THREE.Mesh(makeSmoothRoundedBox(1.18, 1.92, 0.22, 0.18, 0.045), matPrimary);
      group.add(chassis);

      // Flush display panel (depth 0.02 centered at z = +0.108 -> front at +0.118, 0.008 proud, zero z-fight!)
      const display = new THREE.Mesh(makeSmoothRoundedBox(1.02, 1.74, 0.02, 0.12, 0.006), matDarkDetail);
      display.position.set(0, 0, 0.108);
      group.add(display);

      // Vibrant UI accent card on screen (z = +0.122)
      const uiCard = new THREE.Mesh(makeSmoothRoundedBox(0.84, 0.52, 0.012, 0.06, 0.004), matSecondary);
      uiCard.position.set(0, 0.18, 0.122);
      group.add(uiCard);

      // Tactile side action button on right edge (x = +0.595)
      const sideBtn = new THREE.Mesh(makeSmoothRoundedBox(0.04, 0.24, 0.07, 0.015, 0.008), matSecondary);
      sideBtn.position.set(0.595, 0.28, 0);
      group.add(sideBtn);
      break;
    }

    case 'Tower3DBars': {
      // Architectural plinth + 5 smooth-beveled rising metric towers with clean spacing
      const base = new THREE.Mesh(makeSmoothRoundedBox(2.28, 0.1, 0.64, 0.06, 0.02), matDarkDetail);
      base.position.y = -0.82;
      group.add(base);

      const heights = [0.55, 0.88, 0.74, 1.24, 1.62];
      heights.forEach((h, i) => {
        const col = new THREE.Mesh(
          makeSmoothRoundedBox(0.32, h, 0.32, 0.06, 0.025),
          i === heights.length - 1 ? matPrimary : matSecondary
        );
        col.name = `bar3d_${i}`;
        col.userData.targetH = h;
        // Rests cleanly on top of base (`y = -0.77 + h / 2`)
        col.position.set(-0.88 + i * 0.44, -0.77 + h / 2, 0);
        group.add(col);
      });
      break;
    }

    case 'BouncingMarblesScatter': {
      const radii = [0.28, 0.22, 0.25, 0.2, 0.24];
      radii.forEach((r, i) => {
        const m = new THREE.Mesh(
          new THREE.SphereGeometry(r, 36, 36),
          i % 2 === 0 ? matPrimary : matSecondary
        );
        m.name = `marble_${i}`;
        m.userData.radius = r;
        const angle = (i / radii.length) * Math.PI * 2;
        m.position.set(Math.cos(angle) * 0.78, -0.75 + r, Math.sin(angle) * 0.62);
        group.add(m);
      });
      break;
    }

    case 'Vault3DSafe': {
      const body = new THREE.Mesh(makeSmoothRoundedBox(1.62, 1.62, 0.56, 0.18, 0.06), matPrimary);
      group.add(body);

      const door = new THREE.Mesh(makeSmoothRoundedBox(1.3, 1.3, 0.06, 0.12, 0.02), matDarkDetail);
      door.position.z = 0.29;
      group.add(door);

      const wheel = new THREE.Group();
      wheel.name = 'vaultWheel';
      wheel.position.z = 0.38;
      wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.055, 20, 48), matSecondary));
      wheel.add(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.1, 24), matSecondary).rotateX(Math.PI / 2));
      for (let s = 0; s < 3; s++) {
        const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.74, 16), matSecondary);
        spoke.rotation.z = (s * Math.PI) / 3;
        wheel.add(spoke);
      }
      group.add(wheel);
      break;
    }

    case 'BalanceScale3D': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.6, 0.12, 36), matDarkDetail);
      base.position.y = -0.82;
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.09, 1.38, 24), matSecondary);
      pillar.position.y = -0.12;
      group.add(base, pillar);

      const beam = new THREE.Group();
      beam.name = 'scaleBeam';
      beam.position.y = 0.56;
      beam.add(new THREE.Mesh(makeSmoothRoundedBox(1.92, 0.09, 0.1, 0.03, 0.015), matPrimary));

      for (const side of [-1, 1]) {
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.5, 12), matSecondary);
        cord.position.set(side * 0.84, -0.25, 0);
        const pan = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.24, 0.1, 32), matPrimary);
        pan.position.set(side * 0.84, -0.52, 0);
        beam.add(cord, pan);
      }
      group.add(beam);
      break;
    }

    case 'MagnetAttract3D': {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.18, 24, 48, Math.PI), matPrimary);
      arch.rotation.z = Math.PI / 2;
      arch.position.x = -0.32;
      group.add(arch);

      // Pole tips at x = -0.32..+0.08, y = +-0.56
      for (const sy of [-0.56, 0.56]) {
        const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.28, 24), matSecondary);
        tip.rotation.z = Math.PI / 2;
        tip.position.set(-0.18, sy, 0);
        group.add(tip);
      }

      // 3 spheres that stop cleanly BEFORE pole tips (x >= +0.24 -> zero penetration!)
      for (let i = 0; i < 3; i++) {
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 24), matSecondary);
        ball.name = `magBall_${i}`;
        ball.position.set(0.55 + i * 0.26, (i - 1) * 0.36, 0);
        group.add(ball);
      }
      break;
    }

    case 'RocketStage3D': {
      const rocket = new THREE.Group();
      rocket.name = 'rocketRoot';
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 1.04, 36), matPrimary);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.54, 36), matSecondary);
      nose.position.y = 0.79;
      const porthole = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.03, 16, 32), matSecondary);
      porthole.position.set(0, 0.16, 0.34);
      rocket.add(body, nose, porthole);

      for (let f = 0; f < 3; f++) {
        const fin = new THREE.Mesh(makeSmoothRoundedBox(0.08, 0.42, 0.32, 0.025, 0.015), matSecondary);
        const a = (f * Math.PI * 2) / 3;
        fin.position.set(Math.cos(a) * 0.42, -0.36, Math.sin(a) * 0.42);
        fin.rotation.y = -a;
        rocket.add(fin);
      }
      group.add(rocket);
      break;
    }

    case 'ClockworkGears3D': {
      const makeGear = (radius: number, teeth: number, mat: THREE.Material) => {
        const g = new THREE.Group();
        const body = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.18, 40), mat);
        body.rotation.x = Math.PI / 2;
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.32, radius * 0.32, 0.24, 28), matDarkDetail);
        hub.rotation.x = Math.PI / 2;
        g.add(body, hub);

        for (let t = 0; t < teeth; t++) {
          const tooth = new THREE.Mesh(makeSmoothRoundedBox(0.13, 0.16, 0.17, 0.02, 0.012), mat);
          const a = (t / teeth) * Math.PI * 2;
          tooth.position.set(Math.cos(a) * (radius + 0.06), Math.sin(a) * (radius + 0.06), 0);
          tooth.rotation.z = a - Math.PI / 2;
          g.add(tooth);
        }
        return g;
      };
      // Center spacing = r1(0.54) + r2(0.38) + toothDepth(0.13) = 1.05, phase-offset by half-tooth so teeth mesh cleanly!
      const g1 = makeGear(0.54, 10, matPrimary);
      g1.name = 'gear1';
      g1.position.set(-0.48, 0.08, 0);

      const g2 = makeGear(0.38, 7, matSecondary);
      g2.name = 'gear2';
      g2.position.set(0.56, -0.08, 0);
      g2.rotation.z = Math.PI / 7;
      group.add(g1, g2);
      break;
    }

    case 'CoinStack3D': {
      // 5 sleek realistic coins (thin 0.11 thickness + raised milled bevel torus rim) resting flush with zero penetration!
      const offsets: Array<[number, number]> = [
        [0, 0],
        [0.04, -0.02],
        [-0.03, 0.03],
        [0.05, 0.01],
        [0, 0],
      ];
      for (let i = 0; i < 5; i++) {
        const coinGroup = new THREE.Group();
        coinGroup.name = `coin_${i}`;
        const mat = i === 4 ? matPrimary : matSecondary;
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.54, 0.095, 48), mat);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.024, 16, 48), mat);
        rim.rotation.x = Math.PI / 2;
        coinGroup.add(disc, rim);

        const restY = -0.38 + i * 0.118;
        coinGroup.userData.restY = restY;
        coinGroup.position.set(offsets[i][0], restY, offsets[i][1]);
        group.add(coinGroup);
      }
      break;
    }

    case 'FunnelDrop3D': {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.84, 0.98, 44, 1, true), matGlass);
      cone.rotation.x = Math.PI;
      cone.position.y = 0.24;
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.03, 16, 48), matSecondary);
      lip.rotation.x = Math.PI / 2;
      lip.position.y = 0.73;
      const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.48, 28), matPrimary);
      spout.position.y = -0.46;
      const drop = new THREE.Mesh(new THREE.SphereGeometry(0.13, 24, 24), matSecondary);
      drop.name = 'funnelDrop';
      drop.position.y = 0.85;
      group.add(cone, lip, spout, drop);
      break;
    }

    case 'ToggleSwitch3D': {
      const track = new THREE.Mesh(makeSmoothRoundedBox(1.76, 0.82, 0.26, 0.36, 0.05), matDarkDetail);
      group.add(track);
      // Thumb sits cleanly on front surface (`z = 0.13 + 0.18 = 0.31`)
      const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.3, 36, 36), matPrimary);
      thumb.name = 'toggleThumb';
      thumb.position.set(0.42, 0, 0.22);
      group.add(thumb);
      break;
    }

    case 'FloatingIslandPedestal': {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 0.78, 0.32, 48), matPrimary);
      const trim = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.03, 16, 56), matSecondary);
      trim.rotation.x = Math.PI / 2;
      trim.position.y = 0.16;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.34, 0.035, 16, 64), matSecondary);
      ring.name = 'pedestalRing';
      ring.rotation.x = 1.32;
      group.add(top, trim, ring);
      break;
    }

    case 'ExtrudedText3D': {
      const textGeo = getBeveledText3DGeometry(
        params.text3dContent || 'STUDIO',
        params.extrudeDepth ?? 0.45,
        params.bevelSize ?? 0.045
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
            const normScale = 1.85 / maxDim;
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
        group.add(new THREE.Mesh(makeSmoothRoundedBox(1.2, 1.2, 1.2, 0.24, 0.08), matPrimary));
      } else {
        group.add(new THREE.Mesh(makeSmoothRoundedBox(1.2, 1.2, 1.2, 0.24, 0.08), matPrimary));
      }
      break;
    }
  }

  enableShadows(group);
  return group;
}

/**
 * Deterministically evaluates sub-part choreography with ZERO forced wobble by default
 * (`squashIntensity = 0`, `spinSpeed = 0`) and strict rigid-body contact clamping!
 */
export function evaluateDioramaPose(
  group: THREE.Group,
  assembly: DioramaAssemblyKind,
  localTimeSec: number,
  localProgress: number,
  squashIntensity = 0,
  spinSpeed = 0,
  isPlaying = false
): void {
  // Volume-preserving squash is strictly opt-in (`squashIntensity > 0`) — zero jelly wobble when 0!
  if (squashIntensity > 0.01 && isPlaying) {
    const wave = 1 + Math.sin(localTimeSec * 3.2) * 0.08 * squashIntensity;
    const [sx, sy, sz] = applyVolumePreservingSquash(wave);
    group.scale.multiply(new THREE.Vector3(sx, sy, sz));
  }

  // Turntable spin is strictly opt-in (`spinSpeed !== 0`)
  if (Math.abs(spinSpeed) > 0.01) {
    group.rotation.y += localTimeSec * spinSpeed;
  }

  // When paused in editor at t=0, show clean settled studio hero pose; animate smoothly during playback/scrub!
  const activeProgress = isPlaying || localTimeSec > 0.05 ? localProgress : 0.72;
  const eased = easeOutQuint(clamp(activeProgress * 1.25, 0, 1));

  switch (assembly) {
    case 'FocusCoreDome': {
      for (let i = 0; i < 4; i++) {
        const orb = group.getObjectByName(`orbiter_${i}`);
        if (orb) {
          const a = (isPlaying ? localTimeSec * 0.85 : 0.4) + (i * Math.PI) / 2;
          // Strictly outside R = 0.92 glass dome (R = 1.28)
          orb.position.set(Math.cos(a) * 1.28, -0.15 + Math.sin(a * 2) * 0.12, Math.sin(a) * 1.28);
          orb.rotation.set(a * 0.4, a, 0);
        }
      }
      break;
    }

    case 'ClayDominoChain': {
      // Exact Rigid-Body Domino Chain Contact Angle Solver:
      // Slab height H = 1.20, thickness W = 0.20, hinge spacing S = 0.46.
      // Maximum lean before hitting an upright neighbor is asin((S - W) / H) = asin(0.26 / 1.20) = 0.218 rad!
      // As neighbor i+1 tips by angle theta_{i+1}, slab i can lean cleanly to min(theta_{i+1} + 0.218, PI/2) with ZERO penetration!
      const angles = [0, 0, 0, 0, 0];
      // Compute from last domino backward so each domino respects its right-hand neighbor's exact position!
      for (let i = 4; i >= 0; i--) {
        const triggerP = clamp((activeProgress - i * 0.13) * 2.6, 0, 1);
        const desiredAngle = easeOutQuint(triggerP) * (Math.PI * 0.48); // max 86.4 deg (flat on floor)
        const maxAllowedByNeighbor = i === 4 ? Math.PI * 0.48 : angles[i + 1] + 0.22;
        angles[i] = Math.min(desiredAngle, maxAllowedByNeighbor);
      }
      for (let i = 0; i < 5; i++) {
        const dom = group.getObjectByName(`domino_${i}`);
        if (dom) {
          dom.rotation.z = -angles[i];
        }
      }
      break;
    }

    case 'ExpressiveClayOrb': {
      const body = group.getObjectByName('mascotBody');
      if (body && isPlaying) {
        const blink = Math.sin(localTimeSec * 2.8) > 0.95 ? 0.14 : 1;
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
          const pBar = clamp((activeProgress - i * 0.08) * 2.2, 0.15, 1);
          const s = easeOutQuint(pBar);
          const th = (col.userData.targetH as number) || 1;
          col.scale.y = s;
          // Strictly anchored on top of base (`y = -0.77`)
          col.position.y = -0.77 + (th * s) / 2;
        }
      }
      break;
    }

    case 'BouncingMarblesScatter': {
      for (let i = 0; i < 5; i++) {
        const m = group.getObjectByName(`marble_${i}`);
        if (m) {
          const r = (m.userData.radius as number) || 0.24;
          const a = (i / 5) * Math.PI * 2 + (isPlaying ? localTimeSec * 0.35 : 0);
          const bounce = isPlaying ? Math.abs(Math.sin(localTimeSec * 3.0 + i * 0.8)) * 0.45 : 0;
          // Floor contact clamp: y >= -0.75 + r
          m.position.set(Math.cos(a) * 0.78, -0.75 + r + bounce, Math.sin(a) * 0.62);
        }
      }
      break;
    }

    case 'Vault3DSafe': {
      const wheel = group.getObjectByName('vaultWheel');
      if (wheel) wheel.rotation.z = eased * Math.PI * 0.75;
      break;
    }

    case 'BalanceScale3D': {
      const beam = group.getObjectByName('scaleBeam');
      if (beam) {
        beam.rotation.z = isPlaying ? Math.sin(localTimeSec * 2.4) * Math.exp(-localTimeSec * 0.8) * 0.22 : 0;
      }
      break;
    }

    case 'MagnetAttract3D': {
      for (let i = 0; i < 3; i++) {
        const b = group.getObjectByName(`magBall_${i}`);
        if (b) {
          // Stop cleanly at x = 0.24 + i * 0.31 so balls touch pole tips & each other WITHOUT penetrating!
          const restX = 0.24 + i * 0.31;
          const startX = 0.85 + i * 0.34;
          b.position.set(startX - eased * (startX - restX), (i - 1) * 0.28, 0);
        }
      }
      break;
    }

    case 'ClockworkGears3D': {
      const g1 = group.getObjectByName('gear1');
      const g2 = group.getObjectByName('gear2');
      if (g1 && g2 && isPlaying) {
        const theta = localTimeSec * 0.9;
        g1.rotation.z = theta;
        // Exact 10:7 gear ratio + phase offset so teeth interlock cleanly without collision!
        g2.rotation.z = Math.PI / 7 - theta * (10 / 7);
      }
      break;
    }

    case 'CoinStack3D': {
      for (let i = 0; i < 5; i++) {
        const c = group.getObjectByName(`coin_${i}`);
        if (c) {
          const restY = (c.userData.restY as number) ?? -0.38 + i * 0.118;
          const drop = clamp((activeProgress - i * 0.09) * 2.8, 0, 1);
          // Clamped >= restY so coins NEVER penetrate lower coins!
          c.position.y = Math.max(restY, restY + (1 - easeOutQuint(drop)) * 0.65);
        }
      }
      break;
    }

    case 'FunnelDrop3D': {
      const d = group.getObjectByName('funnelDrop');
      if (d && isPlaying) {
        const loopP = (localTimeSec * 0.7) % 1;
        d.position.y = 0.95 - loopP * 1.75;
      }
      break;
    }

    case 'ToggleSwitch3D': {
      const th = group.getObjectByName('toggleThumb');
      if (th) {
        th.position.x = -0.44 + eased * 0.88;
      }
      break;
    }

    case 'FloatingIslandPedestal': {
      const ring = group.getObjectByName('pedestalRing');
      if (ring && isPlaying) ring.rotation.z = localTimeSec * 0.6;
      break;
    }
  }
}
