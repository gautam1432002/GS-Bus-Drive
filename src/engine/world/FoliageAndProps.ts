import * as THREE from 'three';
import { ROAD_CLASS_SPECS } from '../../store/constants';
import { TimeOfDay } from '../../types/game';
import { applyFoliageWindShader, FoliageTimeUniform } from '../shaders/FoliageShader';
import { PARK_LAKE_CENTER, Terrain, getRiverCenterX } from './TerrainBuilder';
import { WORLD_EDGES, WORLD_NODES, getEdgeSpline } from './WorldGraph';

export interface FoliagePropsResult {
  group: THREE.Group;
  foliageTimeUniform: FoliageTimeUniform;
  streetLampMaterial: THREE.MeshStandardMaterial;
}

function seededRand(seed: number): () => number {
  let s = (seed || 1) % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function buildFoliageAndProps(timeOfDay: TimeOfDay): FoliagePropsResult {
  const group = new THREE.Group();
  const foliageTimeUniform: FoliageTimeUniform = { value: 0 };

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x563d28, roughness: 0.92 });
  const leafDarkMat = applyFoliageWindShader(
    new THREE.MeshStandardMaterial({ color: 0x2f6138, roughness: 0.85 }),
    foliageTimeUniform,
    0.2
  );
  const leafMidMat = applyFoliageWindShader(
    new THREE.MeshStandardMaterial({ color: 0x457c46, roughness: 0.82 }),
    foliageTimeUniform,
    0.25
  );
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x242a32, roughness: 0.45, metalness: 0.7 });
  const streetLampMaterial = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    emissive: new THREE.Color(0xffe0a3),
    emissiveIntensity: timeOfDay === 2 ? 2.8 : timeOfDay === 1 ? 1.4 : 0.0,
    toneMapped: false,
  });

  // Collect road samples for exclusion & streetlights
  const roadSamples: { x: number; y: number; z: number }[] = [];
  const lampMatrices: THREE.Matrix4[] = [];
  const bulbMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  for (const edge of WORLD_EDGES) {
    const spec = ROAD_CLASS_SPECS[edge.roadClass];
    const { samples } = getEdgeSpline(edge.id);
    const roadHalfW = (spec.lanes * spec.laneWidth + spec.medianWidth) * 0.5;
    const step = edge.roadClass === 'rural2' ? 8 : 5;

    for (let i = 2; i < samples.length - 2; i++) {
      roadSamples.push(samples[i]);
      if (i % step === 0 && edge.roadClass !== 'rural2') {
        const sp = samples[i];
        const side = (i / step) % 2 === 0 ? 1 : -1;
        const lat = roadHalfW + (spec.sidewalk > 0 ? 1.4 : 1.2);
        const lx = sp.x + sp.nx * side * lat;
        const lz = sp.z + sp.nz * side * lat;
        const yaw = Math.atan2(sp.nx * -side, sp.nz * -side);

        dummy.position.set(lx, sp.y + 3.8, lz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        lampMatrices.push(dummy.matrix.clone());

        dummy.position.set(lx + sp.nx * -side * 1.1, sp.y + 7.4, lz + sp.nz * -side * 1.1);
        dummy.updateMatrix();
        bulbMatrices.push(dummy.matrix.clone());
      }
    }
  }

  if (lampMatrices.length > 0) {
    const poleInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.16, 7.6, 8), poleMat, lampMatrices.length);
    const bulbInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.85, 0.24, 0.42), streetLampMaterial, bulbMatrices.length);
    lampMatrices.forEach((m, i) => poleInst.setMatrixAt(i, m));
    bulbMatrices.forEach((m, i) => bulbInst.setMatrixAt(i, m));
    poleInst.frustumCulled = bulbInst.frustumCulled = false;
    group.add(poleInst, bulbInst);
  }

  // Scatter multi-layered instanced trees across Park, Riverbanks, Suburban Hills & Countryside
  const rand = seededRand(8899);
  const treeTransforms: { x: number; y: number; z: number; scale: number; rot: number }[] = [];

  const canPlaceTree = (x: number, z: number): boolean => {
    if (Math.abs(x - getRiverCenterX(z)) < 36) return false;
    if (Math.hypot((x - PARK_LAKE_CENTER.x) / PARK_LAKE_CENTER.rx, (z - PARK_LAKE_CENTER.z) / PARK_LAKE_CENTER.rz) < 1.04) {
      return false;
    }
    for (const n of WORLD_NODES) {
      const r = n.kind === 'square' ? (n.squareRadius || 30) + 12 : n.kind === 'terminal' ? 72 : 20;
      if (Math.hypot(x - n.x, z - n.z) < r) return false;
    }
    for (let i = 0; i < roadSamples.length; i += 2) {
      if (Math.hypot(x - roadSamples[i].x, z - roadSamples[i].z) < 16) return false;
    }
    return true;
  };

  // Dense Central Park grove
  for (let i = 0; i < 160; i++) {
    const x = -420 + rand() * 340;
    const z = 40 + rand() * 320;
    if (!canPlaceTree(x, z)) continue;
    treeTransforms.push({ x, y: Terrain.getTerrainHeight(x, z), z, scale: 0.85 + rand() * 0.65, rot: rand() * Math.PI * 2 });
  }

  // Regional countryside & hillside forests
  for (let i = 0; i < 480; i++) {
    const x = (rand() - 0.5) * 3100;
    const z = (rand() - 0.5) * 3100;
    // Keep dense downtown core relatively clear except avenues
    if (Math.abs(x) < 220 && Math.abs(z) < 220 && rand() < 0.7) continue;
    if (!canPlaceTree(x, z)) continue;
    treeTransforms.push({ x, y: Terrain.getTerrainHeight(x, z), z, scale: 0.9 + rand() * 0.9, rot: rand() * Math.PI * 2 });
  }

  if (treeTransforms.length > 0) {
    const count = treeTransforms.length;
    const trunkInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.24, 0.36, 3.0, 7), trunkMat, count);
    const crown1Inst = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(2.3, 1), leafDarkMat, count);
    const crown2Inst = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1.75, 1), leafMidMat, count);

    treeTransforms.forEach((tr, i) => {
      dummy.position.set(tr.x, tr.y + 1.5 * tr.scale, tr.z);
      dummy.rotation.set(0, tr.rot, 0);
      dummy.scale.setScalar(tr.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tr.x, tr.y + 4.1 * tr.scale, tr.z);
      dummy.updateMatrix();
      crown1Inst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tr.x + 0.55 * tr.scale, tr.y + 5.3 * tr.scale, tr.z - 0.35 * tr.scale);
      dummy.updateMatrix();
      crown2Inst.setMatrixAt(i, dummy.matrix);
    });

    trunkInst.castShadow = true;
    crown1Inst.castShadow = true;
    crown2Inst.castShadow = true;
    trunkInst.frustumCulled = crown1Inst.frustumCulled = crown2Inst.frustumCulled = false;
    group.add(trunkInst, crown1Inst, crown2Inst);
  }

  return { group, foliageTimeUniform, streetLampMaterial };
}
