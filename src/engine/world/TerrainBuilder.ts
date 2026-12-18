import * as THREE from 'three';
import { WORLD_SIZE } from '../../store/constants';
import { getTerrainDetailTexture } from '../materials/PBRTextureForge';

export interface FlattenCapsule {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfWidth: number;
  blendWidth: number;
  targetY: number;
}

export interface FlattenDisc {
  x: number;
  z: number;
  radius: number;
  blendWidth: number;
  targetY: number;
}

export function getRiverCenterX(z: number): number {
  return 110 + Math.sin(z * 0.0028) * 145 + Math.cos(z * 0.0014) * 45;
}

export const PARK_LAKE_CENTER = { x: -240, z: 210, rx: 115, rz: 82 };

class TerrainSystem {
  private capsules: FlattenCapsule[] = [];
  private discs: FlattenDisc[] = [];

  public resetGrading(): void {
    this.capsules = [];
    this.discs = [];
  }

  public addCapsule(cap: FlattenCapsule): void {
    this.capsules.push(cap);
  }

  public addDisc(disc: FlattenDisc): void {
    this.discs.push(disc);
  }

  /**
   * Deterministic natural elevation before road/plot grading.
   */
  public getNaturalHeight(x: number, z: number): number {
    const radial = Math.hypot(x, z);

    // River channel depression
    const riverDx = Math.abs(x - getRiverCenterX(z));
    if (riverDx < 42) {
      const t = Math.max(0, 1 - riverDx / 42);
      const bank = THREE.MathUtils.smoothstep(t, 0, 1);
      return -2.4 * bank;
    }

    // Central Park Lake basin
    const lakeD = Math.hypot((x - PARK_LAKE_CENTER.x) / PARK_LAKE_CENTER.rx, (z - PARK_LAKE_CENTER.z) / PARK_LAKE_CENTER.rz);
    if (lakeD < 1.15) {
      const bank = 1 - THREE.MathUtils.smoothstep(lakeD, 0.72, 1.15);
      return -1.8 * bank;
    }

    // Level metropolitan basin (~1600m x 1400m)
    const metroMask = Math.max(0, Math.min(1, (Math.max(Math.abs(x) / 800, Math.abs(z) / 700) - 0.92) / 0.28));

    // Gently undulating suburban/regional hills (2m..22m)
    const hills =
      (Math.sin(x * 0.0042) * Math.cos(z * 0.0038) + 1.0) * 6.5 +
      (Math.sin(x * 0.009 + 1.2) * Math.sin(z * 0.0075) + 1.0) * 3.8;

    // Soft scenic perimeter ridges (30m..75m) framing the horizon
    const rimT = THREE.MathUtils.smoothstep(radial, 1320, 1780);
    const ridges =
      rimT *
      (34 +
        18 * (0.5 + 0.5 * Math.sin(Math.atan2(z, x) * 5.0 + x * 0.003)) +
        16 * (0.5 + 0.5 * Math.cos(x * 0.005 - z * 0.004)));

    return metroMask * hills + ridges;
  }

  /**
   * Returns exact ground height including smooth flattening under roads, squares, terminals & villages.
   */
  public getTerrainHeight(x: number, z: number): number {
    const nat = this.getNaturalHeight(x, z);
    let bestWeight = 0;
    let bestTarget = nat;

    for (let i = 0; i < this.discs.length; i++) {
      const d = this.discs[i];
      const dist = Math.hypot(x - d.x, z - d.z);
      const outer = d.radius + d.blendWidth;
      if (dist < outer) {
        const w = dist <= d.radius ? 1 : 1 - THREE.MathUtils.smoothstep(dist, d.radius, outer);
        if (w > bestWeight) {
          bestWeight = w;
          bestTarget = d.targetY;
          if (w >= 0.999) return bestTarget;
        }
      }
    }

    for (let i = 0; i < this.capsules.length; i++) {
      const c = this.capsules[i];
      const abx = c.bx - c.ax;
      const abz = c.bz - c.az;
      const lenSq = abx * abx + abz * abz;
      const t = lenSq > 0.001 ? Math.max(0, Math.min(1, ((x - c.ax) * abx + (z - c.az) * abz) / lenSq)) : 0;
      const px = c.ax + abx * t;
      const pz = c.az + abz * t;
      const dist = Math.hypot(x - px, z - pz);
      const outer = c.halfWidth + c.blendWidth;
      if (dist < outer) {
        const w = dist <= c.halfWidth ? 1 : 1 - THREE.MathUtils.smoothstep(dist, c.halfWidth, outer);
        if (w > bestWeight) {
          bestWeight = w;
          bestTarget = c.targetY;
          if (w >= 0.999) return bestTarget;
        }
      }
    }

    return THREE.MathUtils.lerp(nat, bestTarget, bestWeight);
  }

  public buildTerrainMesh(): THREE.Mesh {
    const segs = 200;
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const col = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      let y = this.getTerrainHeight(x, z);

      // Keep terrain slightly below road surfaces inside metro/flattened corridors so zero z-fighting occurs
      const riverDx = Math.abs(x - getRiverCenterX(z));
      if (riverDx >= 42) {
        y -= 0.08;
      }
      pos.setY(i, y);

      // Multi-biome vertex color blending (grassland, soil, rock ridges, sandy river bank)
      if (y < -0.3) {
        col.setHex(0x8e846c); // sandy/silty riverbed & bank
      } else if (y < 4) {
        col.setHex(0x557e44); // lush basin grass
      } else if (y < 20) {
        const t = (y - 4) / 16;
        col.setHex(0x557e44).lerp(new THREE.Color(0x6b8348), t);
      } else {
        const t = Math.min(1, (y - 20) / 38);
        col.setHex(0x6b8348).lerp(new THREE.Color(0x6e6a61), t); // rocky ridge slopes
      }

      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      map: getTerrainDetailTexture(),
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.02,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    return mesh;
  }
}

export const Terrain = new TerrainSystem();
