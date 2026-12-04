import * as THREE from 'three';

/**
 * Safely disposes geometries, materials, and owned CanvasTextures beneath an Object3D subtree.
 * Never touches shared scene environment maps (`envMap`).
 */
export function disposeObject3dResources(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry && !mesh.geometry.userData?.sharedGeometry) {
      geometries.add(mesh.geometry);
    }
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of list) {
      if (mat && !mat.userData?.sharedMaterial) {
        materials.add(mat);
      }
    }
  });

  for (const geo of geometries) {
    geo.dispose();
  }
  for (const mat of materials) {
    const map = (mat as THREE.MeshBasicMaterial).map;
    if (map instanceof THREE.CanvasTexture) {
      map.dispose();
    }
    mat.dispose();
  }
}
