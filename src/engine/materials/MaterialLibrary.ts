import * as THREE from 'three';
import { BuildingTheme, RimFinish } from '../../types/game';
import {
  FacadeStyle,
  getAsphaltTextures,
  getConcreteTextures,
  getContactShadowTexture,
  getFacadeTextures,
} from './PBRTextureForge';

class MaterialLibraryService {
  private facadeCache = new Map<string, THREE.MeshStandardMaterial>();
  private rimCache = new Map<RimFinish, THREE.MeshStandardMaterial>();
  private sharedCache = new Map<string, THREE.Material>();

  getRoadMaterial(variant: 'urban' | 'highway', repeatU = 1, repeatV = 1): THREE.MeshStandardMaterial {
    const tex = getAsphaltTextures(variant);
    const map = tex.map.clone();
    const bumpMap = tex.bumpMap.clone();
    const roughnessMap = tex.roughnessMap.clone();
    map.needsUpdate = bumpMap.needsUpdate = roughnessMap.needsUpdate = true;
    map.repeat.set(repeatU, repeatV);
    bumpMap.repeat.set(repeatU, repeatV);
    roughnessMap.repeat.set(repeatU, repeatV);

    return new THREE.MeshStandardMaterial({
      map,
      bumpMap,
      bumpScale: 0.04,
      roughnessMap,
      roughness: 0.9,
      metalness: 0.04,
    });
  }

  getConcreteMaterial(repeatU = 1, repeatV = 1, tintHex = 0xffffff): THREE.MeshStandardMaterial {
    const tex = getConcreteTextures();
    const map = tex.map.clone();
    const bumpMap = tex.bumpMap.clone();
    const roughnessMap = tex.roughnessMap.clone();
    map.needsUpdate = bumpMap.needsUpdate = roughnessMap.needsUpdate = true;
    map.repeat.set(repeatU, repeatV);
    bumpMap.repeat.set(repeatU, repeatV);
    roughnessMap.repeat.set(repeatU, repeatV);

    return new THREE.MeshStandardMaterial({
      color: tintHex,
      map,
      bumpMap,
      bumpScale: 0.03,
      roughnessMap,
      roughness: 0.88,
      metalness: 0.03,
    });
  }

  getFacadeMaterial(
    style: FacadeStyle,
    theme: BuildingTheme,
    repeatX: number,
    repeatY: number,
    emissiveIntensity: number
  ): THREE.MeshStandardMaterial {
    const rx = Math.max(1, Math.round(repeatX));
    const ry = Math.max(1, Math.round(repeatY));
    const key = `${style}_${theme}_${rx}_${ry}`;
    const existing = this.facadeCache.get(key);
    if (existing) {
      existing.emissiveIntensity = emissiveIntensity;
      return existing;
    }

    const tex = getFacadeTextures(style, theme);
    const map = tex.map.clone();
    const bumpMap = tex.bumpMap.clone();
    const roughnessMap = tex.roughnessMap.clone();
    const emissiveMap = tex.emissiveMap!.clone();
    map.needsUpdate = bumpMap.needsUpdate = roughnessMap.needsUpdate = emissiveMap.needsUpdate = true;
    map.repeat.set(rx, ry);
    bumpMap.repeat.set(rx, ry);
    roughnessMap.repeat.set(rx, ry);
    emissiveMap.repeat.set(rx, ry);

    const mat = new THREE.MeshStandardMaterial({
      map,
      bumpMap,
      bumpScale: 0.04,
      roughnessMap,
      roughness: style === 'curtainGlass' ? 0.38 : 0.82,
      metalness: style === 'curtainGlass' ? 0.48 : 0.08,
      emissiveMap,
      emissive: new THREE.Color(0xffd27a),
      emissiveIntensity,
      envMapIntensity: style === 'curtainGlass' ? 1.45 : 0.65,
    });
    mat.userData.isFacade = true;
    mat.userData.shared = true;
    this.facadeCache.set(key, mat);
    return mat;
  }

  updateAllFacadeThemeOrEmissive(emissiveIntensity: number): void {
    this.facadeCache.forEach((m) => {
      m.emissiveIntensity = emissiveIntensity;
    });
  }

  clearFacadeCache(): void {
    this.facadeCache.forEach((m) => {
      m.map?.dispose();
      m.bumpMap?.dispose();
      m.roughnessMap?.dispose();
      m.emissiveMap?.dispose();
      m.dispose();
    });
    this.facadeCache.clear();
  }

  createAutomotivePaint(hex: string): THREE.MeshPhysicalMaterial {
    return new THREE.MeshPhysicalMaterial({
      color: hex,
      roughness: 0.22,
      metalness: 0.26,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      reflectivity: 0.92,
      envMapIntensity: 1.45,
    });
  }

  getRimMaterial(finish: RimFinish): THREE.MeshStandardMaterial {
    const existing = this.rimCache.get(finish);
    if (existing) return existing;

    const specs: Record<RimFinish, { color: number; roughness: number; metalness: number }> = {
      silver: { color: 0xc2c8d1, roughness: 0.28, metalness: 0.78 },
      gunmetal: { color: 0x3b424c, roughness: 0.32, metalness: 0.72 },
      chrome: { color: 0xf1f5f9, roughness: 0.08, metalness: 0.98 },
      gold: { color: 0xd9a426, roughness: 0.22, metalness: 0.88 },
    };
    const sp = specs[finish] || specs.silver;
    const mat = new THREE.MeshStandardMaterial({
      color: sp.color,
      roughness: sp.roughness,
      metalness: sp.metalness,
      envMapIntensity: 1.5,
    });
    mat.userData.shared = true;
    this.rimCache.set(finish, mat);
    return mat;
  }

  getTireRubberMaterial(): THREE.MeshStandardMaterial {
    const key = 'tire_rubber';
    let mat = this.sharedCache.get(key) as THREE.MeshStandardMaterial | undefined;
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        color: 0x141619,
        roughness: 0.9,
        metalness: 0.04,
      });
      mat.userData.shared = true;
      this.sharedCache.set(key, mat);
    }
    return mat;
  }

  getContactShadowMaterial(): THREE.MeshBasicMaterial {
    const key = 'contact_shadow_mat';
    let mat = this.sharedCache.get(key) as THREE.MeshBasicMaterial | undefined;
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        map: getContactShadowTexture(),
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -6,
        polygonOffsetUnits: -6,
      });
      mat.userData.shared = true;
      this.sharedCache.set(key, mat);
    }
    return mat;
  }
}

export const MaterialLibrary = new MaterialLibraryService();
