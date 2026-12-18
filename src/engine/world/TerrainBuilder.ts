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

const CELL_SIZE = 120;

class TerrainSystem {
  private capsules: FlattenCapsule[] = [];
  private discs: FlattenDisc[] = [];
  private bayDiscs: FlattenDisc[] = [];
  private capGrid = new Map<string, FlattenCapsule[]>();
  private discGrid = new Map<string, FlattenDisc[]>();
  private bayGrid = new Map<string, FlattenDisc[]>();

  public resetGrading(): void {
    this.capsules = [];
    this.discs = [];
    this.bayDiscs = [];
    this.capGrid.clear();
    this.discGrid.clear();
    this.bayGrid.clear();
  }

  private insertIntoGrid<T>(grid: Map<string, T[]>, minX: number, maxX: number, minZ: number, maxZ: number, item: T) {
    const cx0 = Math.floor(minX / CELL_SIZE);
    const cx1 = Math.floor(maxX / CELL_SIZE);
    const cz0 = Math.floor(minZ / CELL_SIZE);
    const cz1 = Math.floor(maxZ / CELL_SIZE);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const key = `${cx},${cz}`;
        let arr = grid.get(key);
        if (!arr) {
          arr = [];
          grid.set(key, arr);
        }
        arr.push(item);
      }
    }
  }

  public addCapsule(cap: FlattenCapsule): void {
    this.capsules.push(cap);
    const pad = cap.halfWidth + cap.blendWidth;
    this.insertIntoGrid(
      this.capGrid,
      Math.min(cap.ax, cap.bx) - pad,
      Math.max(cap.ax, cap.bx) + pad,
      Math.min(cap.az, cap.bz) - pad,
      Math.max(cap.az, cap.bz) + pad,
      cap
    );
  }

  public addDisc(disc: FlattenDisc): void {
    this.discs.push(disc);
    const pad = disc.radius + disc.blendWidth;
    this.insertIntoGrid(
      this.discGrid,
      disc.x - pad,
      disc.x + pad,
      disc.z - pad,
      disc.z + pad,
      disc
    );
  }

  public addBayDisc(disc: FlattenDisc): void {
    this.bayDiscs.push(disc);
    const pad = disc.radius + disc.blendWidth;
    this.insertIntoGrid(
      this.bayGrid,
      disc.x - pad,
      disc.x + pad,
      disc.z - pad,
      disc.z + pad,
      disc
    );
  }

  /**
   * Deterministic natural elevation before road/plot grading.
   */
  public getNaturalHeight(x: number, z: number): number {
    const radial = Math.hypot(x, z);

    const riverDx = Math.abs(x - getRiverCenterX(z));
    if (riverDx < 44) {
      const t = Math.max(0, 1 - riverDx / 44);
      const bank = THREE.MathUtils.smoothstep(t, 0, 1);
      return -3.5 * bank;
    }

    const lakeD = Math.hypot(
      (x - PARK_LAKE_CENTER.x) / PARK_LAKE_CENTER.rx,
      (z - PARK_LAKE_CENTER.z) / PARK_LAKE_CENTER.rz
    );
    if (lakeD < 1.18) {
      const bank = 1 - THREE.MathUtils.smoothstep(lakeD, 0.72, 1.18);
      return -2.8 * bank;
    }

    const metroMask = Math.max(
      0,
      Math.min(1, (Math.max(Math.abs(x) / 920, Math.abs(z) / 820) - 0.92) / 0.28)
    );

    const hills =
      (Math.sin(x * 0.0034) * Math.cos(z * 0.0031) + 1.0) * 6.5 +
      (Math.sin(x * 0.0072 + 1.2) * Math.sin(z * 0.0062) + 1.0) * 3.8;

    const rimT = THREE.MathUtils.smoothstep(radial, 2050, 2650);
    const ridges =
      rimT *
      (38 +
        20 * (0.5 + 0.5 * Math.sin(Math.atan2(z, x) * 5.0 + x * 0.0025)) +
        18 * (0.5 + 0.5 * Math.cos(x * 0.004 - z * 0.0035)));

    return metroMask * hills + ridges;
  }

  /**
   * O(1) spatial-hashed terrain height query with smooth road/node corridor grading.
   */
  public getTerrainHeightWithWeight(x: number, z: number): { height: number; gradedWeight: number } {
    const nat = this.getNaturalHeight(x, z);
    const key = `${Math.floor(x / CELL_SIZE)},${Math.floor(z / CELL_SIZE)}`;

    let bestWeight = 0;
    let bestTarget = nat;

    // Priority 1: Recessed Bus Bay & shelter shelves (prevents hillside burial)
    const localBays = this.bayGrid.get(key);
    if (localBays) {
      for (let i = 0; i < localBays.length; i++) {
        const d = localBays[i];
        const dist = Math.hypot(x - d.x, z - d.z);
        const outer = d.radius + d.blendWidth;
        if (dist < outer) {
          const w = dist <= d.radius ? 1 : 1 - THREE.MathUtils.smoothstep(dist, d.radius, outer);
          if (w > bestWeight) {
            bestWeight = w;
            bestTarget = d.targetY;
            if (w >= 0.999) return { height: bestTarget, gradedWeight: 1 };
          }
        }
      }
    }

    // Priority 2: Road corridor capsules (carve cleanly along sloped rural highways & embankments)
    const localCaps = this.capGrid.get(key);
    if (localCaps) {
      for (let i = 0; i < localCaps.length; i++) {
        const c = localCaps[i];
        const abx = c.bx - c.ax;
        const abz = c.bz - c.az;
        const lenSq = abx * abx + abz * abz;
        const t =
          lenSq > 0.001
            ? Math.max(0, Math.min(1, ((x - c.ax) * abx + (z - c.az) * abz) / lenSq))
            : 0;
        const px = c.ax + abx * t;
        const pz = c.az + abz * t;
        const dist = Math.hypot(x - px, z - pz);
        const outer = c.halfWidth + c.blendWidth;
        if (dist < outer) {
          const w = dist <= c.halfWidth ? 1 : 1 - THREE.MathUtils.smoothstep(dist, c.halfWidth, outer);
          if (w > bestWeight) {
            bestWeight = w;
            bestTarget = c.targetY;
            if (w >= 0.999) return { height: bestTarget, gradedWeight: 1 };
          }
        }
      }
    }

    // Priority 3: Node plazas, terminals & village hubs
    const localDiscs = this.discGrid.get(key);
    if (localDiscs) {
      for (let i = 0; i < localDiscs.length; i++) {
        const d = localDiscs[i];
        const dist = Math.hypot(x - d.x, z - d.z);
        const outer = d.radius + d.blendWidth;
        if (dist < outer) {
          const w = dist <= d.radius ? 1 : 1 - THREE.MathUtils.smoothstep(dist, d.radius, outer);
          if (w > bestWeight) {
            bestWeight = w;
            bestTarget = d.targetY;
            if (w >= 0.999) return { height: bestTarget, gradedWeight: 1 };
          }
        }
      }
    }

    return {
      height: THREE.MathUtils.lerp(nat, bestTarget, bestWeight),
      gradedWeight: bestWeight,
    };
  }

  public getTerrainHeight(x: number, z: number): number {
    return this.getTerrainHeightWithWeight(x, z).height;
  }

  public buildTerrainMesh(): THREE.Mesh {
    const segs = 300;
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const col = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const { height, gradedWeight } = this.getTerrainHeightWithWeight(x, z);
      let y = height;

      // Drop visual terrain cleanly -0.30m underneath road corridors & plazas so coarse triangles never poke through
      const riverDx = Math.abs(x - getRiverCenterX(z));
      if (riverDx >= 44 && gradedWeight > 0.01) {
        y -= 0.3 * gradedWeight;
      }
      pos.setY(i, y);

      // Natural multi-biome coloring: urban stone/concrete basin, Central Park lawn, rocky riverbanks & rolling hills
      const inPark = x > -460 && x < -40 && z > 20 && z < 390;
      const metroEdge = Math.max(Math.abs(x) / 860, Math.abs(z) / 760);
      const urbanMask = inPark ? 0 : 1 - THREE.MathUtils.smoothstep(metroEdge, 0.88, 1.06);

      if (riverDx < 48) {
        // Rocky sandy shingle riverbanks blending smoothly from riverbed (-3.5m) to bank edge
        const bankT = THREE.MathUtils.smoothstep(riverDx, 26, 48);
        col.setHex(0x6e6858).lerp(new THREE.Color(0x5b7245), bankT);
      } else if (y < -0.45) {
        col.setHex(0x8a7f66);
      } else if (y < 4) {
        const grassCol = inPark ? 0x3b6d37 : 0x4b743c;
        const urbanSlabCol = 0x7a7e84;
        col.setHex(grassCol).lerp(new THREE.Color(urbanSlabCol), urbanMask * 0.82);
      } else if (y < 20) {
        const t = (y - 4) / 16;
        col.setHex(0x4b743c).lerp(new THREE.Color(0x617a40), t);
      } else {
        const t = Math.min(1, (y - 20) / 38);
        col.setHex(0x617a40).lerp(new THREE.Color(0x666259), t);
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
