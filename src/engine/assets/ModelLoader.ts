import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export interface LoadedModel {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

/**
 * ModelLoader provides a production pipeline for loading external .glb/.gltf
 * Blender assets with Draco + Meshopt compression and instance caching.
 * Currently paired with procedural multi-part builders so the app runs 100% offline.
 */
class ModelLoaderService {
  private gltfLoader: GLTFLoader;
  private dracoLoader: DRACOLoader;
  private cache = new Map<string, Promise<GLTF>>();

  constructor() {
    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath('/draco/');

    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
    this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  }

  async load(url: string): Promise<LoadedModel> {
    let pending = this.cache.get(url);
    if (!pending) {
      pending = new Promise<GLTF>((resolve, reject) => {
        this.gltfLoader.load(url, resolve, undefined, reject);
      });
      this.cache.set(url, pending);
    }

    const gltf = await pending;
    const cloned = gltf.scene.clone(true);
    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    return {
      scene: cloned,
      animations: gltf.animations,
    };
  }

  preload(urls: string[]): void {
    urls.forEach((u) => {
      this.load(u).catch(() => {
        // Optional external asset not yet placed in /public/models
      });
    });
  }

  clearCache(): void {
    this.cache.clear();
  }
}

export const ModelLoader = new ModelLoaderService();
