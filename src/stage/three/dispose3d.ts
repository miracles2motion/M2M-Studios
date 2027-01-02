import * as THREE from 'three';

/**
 * Safely disposes geometries, materials, and owned CanvasTextures beneath an Object3D subtree.
 * Never touches shared scene environment maps (`envMap`).
 */
export function disposeObject3dResources(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  // v0.17 PR4: InstancedMesh instance buffers must be released explicitly.
  const instancedMeshes: THREE.InstancedMesh[] = [];

  root.traverse((object) => {
    if ((object as THREE.InstancedMesh).isInstancedMesh) instancedMeshes.push(object as THREE.InstancedMesh);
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
  for (const im of instancedMeshes) im.dispose();
  for (const mat of materials) {
    // Slice C2b: dispose owned procedural PBR CanvasTextures (map/roughness/bump)
    // alongside the legacy decal map. Shared scene env maps are DataTextures,
    // never CanvasTextures, so they are never touched here.
    const physical = mat as THREE.MeshStandardMaterial;
    for (const tex of [physical.map, physical.roughnessMap, physical.bumpMap]) {
      if (tex instanceof THREE.CanvasTexture && !tex.userData?.m2mSharedProceduralPbr && !tex.userData?.m2mBoundedLru && !tex.userData?.m2mSurfaceCache) {
        tex.dispose();
      }
    }
    mat.dispose();
  }
}
