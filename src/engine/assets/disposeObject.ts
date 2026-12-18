import * as THREE from 'three';

/**
 * Recursively disposes geometries, materials, and non-cached textures inside an Object3D subtree.
 */
export function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !mesh.geometry.userData?.shared) {
      mesh.geometry.dispose();
    }
    const matOrArr = mesh.material;
    if (Array.isArray(matOrArr)) {
      matOrArr.forEach(disposeMaterial);
    } else if (matOrArr) {
      disposeMaterial(matOrArr);
    }
  });
}

function disposeMaterial(mat: THREE.Material): void {
  if (mat.userData?.shared) return;
  const std = mat as THREE.MeshStandardMaterial;
  if (std.map && !std.map.userData?.shared) std.map.dispose();
  if (std.bumpMap && !std.bumpMap.userData?.shared) std.bumpMap.dispose();
  if (std.roughnessMap && !std.roughnessMap.userData?.shared) std.roughnessMap.dispose();
  if (std.emissiveMap && !std.emissiveMap.userData?.shared) std.emissiveMap.dispose();
  mat.dispose();
}
