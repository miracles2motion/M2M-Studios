import * as THREE from 'three';
import type { BackgroundPreset } from '../../types/motionDoc';
import type { AccessibleStagePalette } from '../stageContrast';
import { disposeObject3dResources } from './dispose3d';

const dummyObj = new THREE.Object3D();

/**
 * Builds & deterministically animates featherweight GPU-Instanced (`THREE.InstancedMesh`)
 * 3D background worlds in <0.8ms GPU time per frame (single draw call per mesh!).
 */
export function buildAndUpdateInstancedWorld(
  container: THREE.Group,
  preset: BackgroundPreset,
  timeSec: number,
  palette: AccessibleStagePalette
): void {
  const accentCol = new THREE.Color(palette.fgAccent);
  const secCol = new THREE.Color(palette.fgAccent2);

  // Rebuild instanced mesh only if preset or theme polarity changed
  if (container.userData.builtPreset !== preset || container.userData.builtAccent !== palette.fgAccent) {
    while (container.children.length > 0) {
      const ch = container.children.pop()!;
      container.remove(ch);
      disposeObject3dResources(ch);
    }
    container.userData.builtPreset = preset;
    container.userData.builtAccent = palette.fgAccent;

    if (preset === 'dottedGlobe3D') {
      const count = 420;
      const geo = new THREE.SphereGeometry(0.055, 8, 8);
      const mat = new THREE.MeshStandardMaterial({
        color: accentCol,
        roughness: 0.35,
        metalness: 0.2,
        transparent: true,
        opacity: 0.62,
      });
      const inst = new THREE.InstancedMesh(geo, mat, count);
      inst.name = 'globeDots';
      container.add(inst);

      const ringGeo = new THREE.TorusGeometry(3.15, 0.022, 12, 96);
      const ringMat = new THREE.MeshBasicMaterial({ color: secCol, transparent: true, opacity: 0.42 });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.name = 'globeRing';
      ring.rotation.x = 1.12;
      ring.rotation.y = -0.25;
      container.add(ring);
    } else if (preset === 'dotTerrainWave') {
      const gridN = 22;
      const geo = new THREE.SphereGeometry(0.06, 8, 8);
      const mat = new THREE.MeshStandardMaterial({
        color: accentCol,
        roughness: 0.4,
        transparent: true,
        opacity: 0.58,
      });
      const inst = new THREE.InstancedMesh(geo, mat, gridN * gridN);
      inst.name = 'terrainDots';
      container.add(inst);
    } else if (preset === 'kineticMonoliths3D' || preset === 'painterlyRidgelines') {
      const count = 14;
      const geo = new THREE.BoxGeometry(0.55, 2.2, 0.38);
      const mat = new THREE.MeshPhysicalMaterial({
        color: palette.isDarkStage ? '#1E2436' : '#DCE2EE',
        roughness: 0.32,
        metalness: 0.25,
        clearcoat: 0.4,
      });
      const inst = new THREE.InstancedMesh(geo, mat, count);
      inst.name = 'monoliths';
      container.add(inst);
    } else if (preset === 'orbitalRings3D') {
      for (let i = 0; i < 4; i++) {
        const rGeo = new THREE.TorusGeometry(1.6 + i * 0.68, 0.035, 14, 96);
        const rMat = new THREE.MeshStandardMaterial({
          color: i % 2 === 0 ? accentCol : secCol,
          roughness: 0.25,
          metalness: 0.65,
          transparent: true,
          opacity: 0.55,
        });
        const rMesh = new THREE.Mesh(rGeo, rMat);
        rMesh.name = `orbit_${i}`;
        container.add(rMesh);
      }
    } else if (preset === 'voxelSteps') {
      const gridN = 9;
      const geo = new THREE.BoxGeometry(0.54, 0.54, 0.54);
      const mat = new THREE.MeshStandardMaterial({
        color: accentCol,
        roughness: 0.5,
        metalness: 0.1,
        transparent: true,
        opacity: 0.34,
      });
      const inst = new THREE.InstancedMesh(geo, mat, gridN * gridN);
      inst.name = 'voxels';
      container.add(inst);
    } else if (preset === 'architecturalSunlitBlinds') {
      const count = 11;
      const geo = new THREE.BoxGeometry(9.0, 0.16, 0.08);
      const mat = new THREE.MeshBasicMaterial({
        color: palette.isDarkStage ? '#FFFFFF' : '#0B0D14',
        transparent: true,
        opacity: 0.1,
      });
      const inst = new THREE.InstancedMesh(geo, mat, count);
      inst.name = 'blinds';
      container.add(inst);
    }
  }

  // Deterministic timestamp evaluation (pure function of `timeSec`)
  if (preset === 'dottedGlobe3D') {
    const inst = container.getObjectByName('globeDots') as THREE.InstancedMesh | undefined;
    if (inst) {
      const count = inst.count;
      const golden = Math.PI * (3 - Math.sqrt(5));
      const rotY = timeSec * 0.32;
      for (let i = 0; i < count; i++) {
        const y = 1 - (i / (count - 1)) * 2;
        const rad = Math.sqrt(Math.max(0, 1 - y * y));
        const theta = golden * i + rotY;
        const radius = 2.65;
        dummyObj.position.set(Math.cos(theta) * rad * radius, y * radius, Math.sin(theta) * rad * radius - 2.6);
        const pulse = 0.85 + 0.3 * Math.sin(timeSec * 2 + i * 0.15);
        dummyObj.scale.setScalar(pulse);
        dummyObj.updateMatrix();
        inst.setMatrixAt(i, dummyObj.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
    }
    const ring = container.getObjectByName('globeRing');
    if (ring) {
      ring.position.set(0, 0, -2.6);
      ring.rotation.z = timeSec * 0.25;
    }
  } else if (preset === 'dotTerrainWave') {
    const inst = container.getObjectByName('terrainDots') as THREE.InstancedMesh | undefined;
    if (inst) {
      const gridN = 22;
      let idx = 0;
      for (let gz = 0; gz < gridN; gz++) {
        for (let gx = 0; gx < gridN; gx++) {
          const wx = (gx - gridN / 2) * 0.48;
          const wz = -1.5 - gz * 0.44;
          const wy =
            -2.1 +
            Math.sin(wx * 0.9 + timeSec * 1.6) * 0.32 +
            Math.cos(gz * 0.45 - timeSec * 1.2) * 0.26;
          dummyObj.position.set(wx, wy, wz);
          dummyObj.scale.setScalar(1);
          dummyObj.updateMatrix();
          inst.setMatrixAt(idx++, dummyObj.matrix);
        }
      }
      inst.instanceMatrix.needsUpdate = true;
    }
  } else if (preset === 'kineticMonoliths3D' || preset === 'painterlyRidgelines') {
    const inst = container.getObjectByName('monoliths') as THREE.InstancedMesh | undefined;
    if (inst) {
      for (let i = 0; i < inst.count; i++) {
        const angle = (i / inst.count) * Math.PI * 2 + timeSec * 0.12;
        const r = 3.2 + (i % 3) * 0.7;
        dummyObj.position.set(
          Math.cos(angle) * r,
          Math.sin(timeSec * 0.9 + i * 1.1) * 0.55,
          -3.4 + Math.sin(angle) * 1.4
        );
        dummyObj.rotation.set(0.12 * Math.sin(timeSec + i), angle * 0.5, 0.08);
        dummyObj.scale.setScalar(0.8 + (i % 4) * 0.18);
        dummyObj.updateMatrix();
        inst.setMatrixAt(i, dummyObj.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
    }
  } else if (preset === 'orbitalRings3D') {
    for (let i = 0; i < 4; i++) {
      const ring = container.getObjectByName(`orbit_${i}`);
      if (ring) {
        ring.position.set(0, 0, -2.8);
        ring.rotation.x = 0.7 + i * 0.35 + Math.sin(timeSec * 0.6 + i) * 0.25;
        ring.rotation.y = timeSec * (0.28 + i * 0.09) * (i % 2 === 0 ? 1 : -1);
      }
    }
  } else if (preset === 'voxelSteps') {
    const inst = container.getObjectByName('voxels') as THREE.InstancedMesh | undefined;
    if (inst) {
      const gridN = 9;
      let idx = 0;
      for (let gz = 0; gz < gridN; gz++) {
        for (let gx = 0; gx < gridN; gx++) {
          const dist = Math.hypot(gx - 4, gz - 4);
          const h = 0.6 + 0.6 * Math.sin(timeSec * 1.8 - dist * 0.75);
          dummyObj.position.set((gx - 4) * 0.62, -2.4 + h * 0.35, -2.5 - gz * 0.55);
          dummyObj.rotation.set(0.35, 0.55, 0);
          dummyObj.scale.set(1, Math.max(0.25, h), 1);
          dummyObj.updateMatrix();
          inst.setMatrixAt(idx++, dummyObj.matrix);
        }
      }
      inst.instanceMatrix.needsUpdate = true;
    }
  } else if (preset === 'architecturalSunlitBlinds') {
    const inst = container.getObjectByName('blinds') as THREE.InstancedMesh | undefined;
    if (inst) {
      for (let i = 0; i < inst.count; i++) {
        const y = -3.0 + i * 0.62 + ((timeSec * 0.22) % 0.62);
        dummyObj.position.set(0, y, -2.4);
        dummyObj.rotation.set(0.35, 0, -0.18);
        dummyObj.scale.setScalar(1);
        dummyObj.updateMatrix();
        inst.setMatrixAt(i, dummyObj.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
    }
  }
}
