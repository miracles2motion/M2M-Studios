import * as THREE from 'three';

/**
 * Alien-3D roadmap feedback loop (Phase 7), building block only: deterministic bounding-box telemetry
 * for a procedural foreground group. It reads geometry and never renders, so it is safe to call from
 * Stage, export and tests alike. The headless snapshot API is not built here (see REMAINING-WORK R5).
 */
export interface ForegroundTelemetry {
  meshCount: number;
  vertexCount: number;
  bounds: { min: [number, number, number]; max: [number, number, number]; size: [number, number, number] } | null;
  longestSide: number;
}

const round = (n: number) => Math.round(n * 1e4) / 1e4;

export function foregroundTelemetry(group: THREE.Object3D): ForegroundTelemetry {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3();
  let meshCount = 0;
  let vertexCount = 0;
  group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    meshCount += 1;
    const position = mesh.geometry.getAttribute('position');
    vertexCount += position?.count ?? 0;
    mesh.geometry.computeBoundingBox();
    if (mesh.geometry.boundingBox) {
      const local = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
      box.union(local);
    }
  });
  if (box.isEmpty()) return { meshCount, vertexCount, bounds: null, longestSide: 0 };
  const size = box.getSize(new THREE.Vector3());
  return {
    meshCount,
    vertexCount,
    bounds: {
      min: [round(box.min.x), round(box.min.y), round(box.min.z)],
      max: [round(box.max.x), round(box.max.y), round(box.max.z)],
      size: [round(size.x), round(size.y), round(size.z)],
    },
    longestSide: round(Math.max(size.x, size.y, size.z)),
  };
}
