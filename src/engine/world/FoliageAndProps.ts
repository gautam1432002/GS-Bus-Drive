import * as THREE from 'three';
import { ROAD_CLASS_SPECS } from '../../store/constants';
import { TimeOfDay } from '../../types/game';
import { applyFoliageWindShader, FoliageTimeUniform } from '../shaders/FoliageShader';
import { BUS_BAYS } from './BusBayBuilder';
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

const SIGN_TEX_CACHE = new Map<string, THREE.CanvasTexture>();

function getSpeedSignTexture(mph: string): THREE.CanvasTexture {
  const key = `speed_${mph}`;
  const existing = SIGN_TEX_CACHE.get(key);
  if (existing) return existing;
  const cv = document.createElement('canvas');
  cv.width = 160;
  cv.height = 200;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 160, 200);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 148, 188);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 26px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SPEED', 80, 44);
  ctx.fillText('LIMIT', 80, 72);
  ctx.font = 'bold 82px Inter, Arial, sans-serif';
  ctx.fillText(mph, 80, 162);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  SIGN_TEX_CACHE.set(key, tex);
  return tex;
}

function getWarningDiamondTexture(kind: 'curve' | 'merge'): THREE.CanvasTexture {
  const key = `warn_${kind}`;
  const existing = SIGN_TEX_CACHE.get(key);
  if (existing) return existing;
  const cv = document.createElement('canvas');
  cv.width = 160;
  cv.height = 160;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 0, 160, 160);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 148, 148);
  ctx.strokeStyle = '#0f172a';
  ctx.fillStyle = '#0f172a';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  if (kind === 'curve') {
    ctx.beginPath();
    ctx.moveTo(64, 128);
    ctx.lineTo(64, 78);
    ctx.quadraticCurveTo(64, 46, 108, 46);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(126, 46);
    ctx.lineTo(94, 24);
    ctx.lineTo(94, 68);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(76, 130);
    ctx.lineTo(76, 36);
    ctx.moveTo(120, 114);
    ctx.lineTo(78, 66);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(76, 20);
    ctx.lineTo(96, 50);
    ctx.lineTo(56, 50);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  SIGN_TEX_CACHE.set(key, tex);
  return tex;
}

function getBusStopSignTexture(): THREE.CanvasTexture {
  const key = 'bus_stop_sign';
  const existing = SIGN_TEX_CACHE.get(key);
  if (existing) return existing;
  const cv = document.createElement('canvas');
  cv.width = 160;
  cv.height = 200;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, 0, 160, 200);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 148, 188);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(40, 26, 80, 54);
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(48, 36, 64, 24);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('BUS', 80, 128);
  ctx.fillText('STOP', 80, 162);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  SIGN_TEX_CACHE.set(key, tex);
  return tex;
}

function getInterstateGantryTexture(routeNum: string, exitTag: string, destination: string): THREE.CanvasTexture {
  const key = `interstate_${routeNum}_${exitTag}_${destination}`;
  const existing = SIGN_TEX_CACHE.get(key);
  if (existing) return existing;

  const cv = document.createElement('canvas');
  cv.width = 768;
  cv.height = 256;
  const ctx = cv.getContext('2d')!;

  ctx.fillStyle = '#065f46';
  ctx.fillRect(0, 0, 768, 256);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 748, 236);

  // Top yellow/white Exit tab
  if (exitTag) {
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(520, 10, 238, 52);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 28px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(exitTag, 639, 45);
  }

  // Interstate Route Shield
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(36, 30, 104, 26);
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(36, 56, 104, 72);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.strokeRect(36, 30, 104, 98);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(routeNum, 88, 106);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 42px Inter, Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(destination, 166, 108, 560);

  // Downward MUTCD lane arrows
  for (const ax of [260, 510]) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(ax - 8, 154, 16, 42);
    ctx.beginPath();
    ctx.moveTo(ax, 224);
    ctx.lineTo(ax - 24, 192);
    ctx.lineTo(ax + 24, 192);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  SIGN_TEX_CACHE.set(key, tex);
  return tex;
}

const INTERSTATE_EXIT_SIGNS: { edgeId: string; u: number; route: string; exitTag: string; dest: string }[] = [
  { edgeId: 'e_ring_nw_tn', u: 0.72, route: 'I-10', exitTag: 'EXIT 2B', dest: 'NORTH GATEWAY' },
  { edgeId: 'e_ring_tn_ne', u: 0.72, route: 'I-10', exitTag: 'NEXT 0.9 KM', dest: 'HILLCREST LOOKOUT' },
  { edgeId: 'e_ring_se_ts', u: 0.72, route: 'I-10', exitTag: 'EXIT 4A', dest: 'SOUTH TERMINAL' },
  { edgeId: 'e_ring_ts_sw', u: 0.68, route: 'I-10', exitTag: 'BYPASS WEST', dest: 'WEST METRO HUB' },
  { edgeId: 'e_fly_nw_ne', u: 0.14, route: 'I-95', exitTag: 'VIADUCT', dest: 'EAST TECH EXPRESS' },
  { edgeId: 'e_fly_sw_se', u: 0.14, route: 'I-95', exitTag: 'VIADUCT', dest: 'MEADOWBROOK / EAST' },
  { edgeId: 'e_reg_mb_ts', u: 0.62, route: 'RT-7', exitTag: '1.2 KM', dest: 'MEADOWBROOK MARKET' },
  { edgeId: 'e_reg_gv_nw', u: 0.52, route: 'RT-3', exitTag: '1.1 KM', dest: 'GREENVALE VILLAGE' },
];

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
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.42, metalness: 0.74 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4, metalness: 0.76 });
  const streetLampMaterial = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    emissive: new THREE.Color(0xffe0a3),
    emissiveIntensity: timeOfDay === 2 ? 2.8 : timeOfDay === 1 ? 1.4 : 0.0,
    toneMapped: false,
  });
  const delineatorMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: new THREE.Color(0xf59e0b),
    emissiveIntensity: 0.9,
    toneMapped: false,
  });

  // Global spatial de-duplication so poles, signs, shelters & signal gantries NEVER collide or bunch
  const occupiedPoles: { x: number; z: number }[] = [];
  for (const n of WORLD_NODES) {
    occupiedPoles.push({ x: n.x, z: n.z });
  }
  const isClearPole = (x: number, z: number, minDist = 14): boolean => {
    for (const n of WORLD_NODES) {
      const nMin = n.kind === 'square' ? (n.squareRadius || 28) + 18 : n.kind === 'terminal' ? 68 : 24;
      if (Math.hypot(x - n.x, z - n.z) < nMin) return false;
    }
    for (const bay of BUS_BAYS) {
      if (Math.hypot(x - bay.dockPose.x, z - bay.dockPose.z) < 22) return false;
    }
    for (const p of occupiedPoles) {
      if (Math.hypot(x - p.x, z - p.z) < minDist) return false;
    }
    return true;
  };
  const reservePole = (x: number, z: number) => occupiedPoles.push({ x, z });

  const roadSamples: { x: number; y: number; z: number }[] = [];
  const lampMatrices: THREE.Matrix4[] = [];
  const lampArmMatrices: THREE.Matrix4[] = [];
  const bulbMatrices: THREE.Matrix4[] = [];
  const signPostMatrices: THREE.Matrix4[] = [];
  const speed35Matrices: THREE.Matrix4[] = [];
  const speed55Matrices: THREE.Matrix4[] = [];
  const speed65Matrices: THREE.Matrix4[] = [];
  const warnCurveMatrices: THREE.Matrix4[] = [];
  const warnMergeMatrices: THREE.Matrix4[] = [];
  const busStopMatrices: THREE.Matrix4[] = [];
  const delineatorMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  // 1. Spaced Streetlights (44–48m spacing; dual-arm median on divided boulevards/highways, alternating curb otherwise)
  for (const edge of WORLD_EDGES) {
    const spec = ROAD_CLASS_SPECS[edge.roadClass];
    const { samples, length } = getEdgeSpline(edge.id);
    const roadHalfW = (spec.lanes * spec.laneWidth + spec.medianWidth) * 0.5;
    const isDividedMedian = spec.medianWidth >= 2.2 && !edge.isFlyover;
    let nextLampS = 36;
    let altSide = 1;

    for (let i = 2; i < samples.length - 2; i++) {
      const sp = samples[i];
      roadSamples.push(sp);

      // Reflector delineators along rural & highway embankments every 90m
      if ((edge.roadClass === 'rural2' || edge.roadClass === 'highway4') && !edge.isFlyover && i % 11 === 0) {
        for (const side of [-1, 1]) {
          const rx = sp.x + sp.nx * side * (roadHalfW + 0.9);
          const rz = sp.z + sp.nz * side * (roadHalfW + 0.9);
          dummy.position.set(rx, sp.y + 0.5, rz);
          dummy.rotation.set(0, Math.atan2(sp.tx, sp.tz), 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          delineatorMatrices.push(dummy.matrix.clone());
        }
      }

      if (edge.roadClass === 'rural2' || sp.s < nextLampS || sp.s > length - 36) continue;
      nextLampS = sp.s + 46; // strict 46m streetlight interval

      if (isDividedMedian) {
        if (!isClearPole(sp.x, sp.z, 18)) continue;
        reservePole(sp.x, sp.z);
        const yaw = Math.atan2(sp.tx, sp.tz);

        dummy.position.set(sp.x, sp.y + 4.1, sp.z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        lampMatrices.push(dummy.matrix.clone());

        for (const armSide of [-1, 1]) {
          dummy.position.set(sp.x + sp.nx * armSide * 0.85, sp.y + 8.0, sp.z + sp.nz * armSide * 0.85);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(1.7, 0.14, 0.14);
          dummy.updateMatrix();
          lampArmMatrices.push(dummy.matrix.clone());

          dummy.position.set(sp.x + sp.nx * armSide * 1.65, sp.y + 7.9, sp.z + sp.nz * armSide * 1.65);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          bulbMatrices.push(dummy.matrix.clone());
        }
      } else {
        altSide *= -1;
        const lat = roadHalfW + (spec.sidewalk > 0 ? 1.35 : 1.1);
        const lx = sp.x + sp.nx * altSide * lat;
        const lz = sp.z + sp.nz * altSide * lat;
        if (!isClearPole(lx, lz, 18)) continue;
        reservePole(lx, lz);
        const armDirX = -sp.nx * altSide;
        const armDirZ = -sp.nz * altSide;
        const yaw = Math.atan2(sp.tx, sp.tz);

        dummy.position.set(lx, sp.y + 4.0, lz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        lampMatrices.push(dummy.matrix.clone());

        dummy.position.set(lx + armDirX * 0.8, sp.y + 7.8, lz + armDirZ * 0.8);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1.6, 0.14, 0.14);
        dummy.updateMatrix();
        lampArmMatrices.push(dummy.matrix.clone());

        dummy.position.set(lx + armDirX * 1.5, sp.y + 7.7, lz + armDirZ * 1.5);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bulbMatrices.push(dummy.matrix.clone());
      }
    }

    // 2. MUTCD Speed Limit & Curve/Merge Warning Signs (spaced cleanly away from intersections/bays)
    if (length > 160 && !edge.isBridge) {
      const spSample = samples[Math.floor(samples.length * 0.28)];
      const lat = roadHalfW + (spec.sidewalk > 0 ? 1.45 : 1.8);
      const sx = spSample.x + spSample.nx * lat;
      const sz = spSample.z + spSample.nz * lat;
      if (isClearPole(sx, sz, 14)) {
        reservePole(sx, sz);
        const yaw = Math.atan2(-spSample.tx, -spSample.tz);
        dummy.position.set(sx, spSample.y + 1.5, sz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        signPostMatrices.push(dummy.matrix.clone());

        dummy.position.set(sx, spSample.y + 2.85, sz);
        dummy.rotation.set(0, yaw, 0);
        dummy.updateMatrix();
        if (edge.roadClass === 'highway4') speed65Matrices.push(dummy.matrix.clone());
        else if (edge.roadClass === 'rural2') speed55Matrices.push(dummy.matrix.clone());
        else speed35Matrices.push(dummy.matrix.clone());
      }

      if (edge.roadClass === 'rural2' || edge.isFlyover) {
        const wSample = samples[Math.floor(samples.length * 0.72)];
        const wx = wSample.x + wSample.nx * lat;
        const wz = wSample.z + wSample.nz * lat;
        if (isClearPole(wx, wz, 14)) {
          reservePole(wx, wz);
          const yaw = Math.atan2(-wSample.tx, -wSample.tz);
          dummy.position.set(wx, wSample.y + 1.5, wz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          signPostMatrices.push(dummy.matrix.clone());

          dummy.position.set(wx, wSample.y + 2.85, wz);
          dummy.rotation.set(0, yaw, Math.PI / 4);
          dummy.updateMatrix();
          if (edge.isFlyover) warnMergeMatrices.push(dummy.matrix.clone());
          else warnCurveMatrices.push(dummy.matrix.clone());
        }
      }
    }
  }

  // 3. Blue-and-White BUS STOP Totem Signs 26m upstream of each Recessed Bus Bay
  for (const bay of BUS_BAYS) {
    const [ex, ey, ez] = bay.entryPoint;
    const [tx, tz] = bay.entryTangent;
    const rx = -tz;
    const rz = tx;
    const sx = ex - tx * 10 + rx * 2.5;
    const sz = ez - tz * 10 + rz * 2.5;
    const yaw = Math.atan2(-tx, -tz);
    dummy.position.set(sx, ey + 1.45, sz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    signPostMatrices.push(dummy.matrix.clone());

    dummy.position.set(sx, ey + 2.75, sz);
    dummy.rotation.set(0, yaw, 0);
    dummy.updateMatrix();
    busStopMatrices.push(dummy.matrix.clone());
  }

  // 4. Overhead Interstate-Style Green Exit Gantries before Bypass Interchanges & Flyovers
  for (const cfg of INTERSTATE_EXIT_SIGNS) {
    const { samples } = getEdgeSpline(cfg.edgeId);
    const sp = samples[Math.min(samples.length - 1, Math.floor(samples.length * cfg.u))];
    if (!sp) continue;
    const spec = ROAD_CLASS_SPECS['highway4'];
    const span = (spec.lanes * spec.laneWidth + spec.medianWidth) + 2.6;
    const yaw = Math.atan2(-sp.tx, -sp.tz);

    const gGroup = new THREE.Group();
    gGroup.position.set(sp.x, sp.y, sp.z);
    gGroup.rotation.y = yaw;
    [-span * 0.5, span * 0.5].forEach((px) => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 7.6, 10), steelMat);
      col.position.set(px, 3.8, 0);
      col.castShadow = true;
      gGroup.add(col);
    });
    const truss = new THREE.Mesh(new THREE.BoxGeometry(span + 0.8, 0.55, 0.45), steelMat);
    truss.position.set(0, 7.35, 0);
    truss.castShadow = true;
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(7.8, 2.55),
      new THREE.MeshBasicMaterial({
        map: getInterstateGantryTexture(cfg.route, cfg.exitTag, cfg.dest),
        toneMapped: false,
      })
    );
    board.position.set(-2.4, 6.2, 0.28);
    const boardBack = new THREE.Mesh(new THREE.BoxGeometry(7.9, 2.65, 0.14), steelMat);
    boardBack.position.set(-2.4, 6.2, 0.18);
    gGroup.add(truss, board, boardBack);
    group.add(gGroup);
  }

  const addInst = (geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], cast = false) => {
    if (mats.length === 0) return;
    const inst = new THREE.InstancedMesh(geo, mat, mats.length);
    mats.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.castShadow = cast;
    inst.frustumCulled = false;
    group.add(inst);
  };

  addInst(new THREE.CylinderGeometry(0.11, 0.17, 8.0, 8), poleMat, lampMatrices);
  addInst(new THREE.BoxGeometry(1, 1, 1), poleMat, lampArmMatrices);
  addInst(new THREE.BoxGeometry(0.85, 0.22, 0.42), streetLampMaterial, bulbMatrices);
  addInst(new THREE.CylinderGeometry(0.055, 0.065, 3.0, 8), steelMat, signPostMatrices, true);
  addInst(new THREE.PlaneGeometry(0.95, 1.18), new THREE.MeshBasicMaterial({ map: getSpeedSignTexture('35'), side: THREE.DoubleSide }), speed35Matrices);
  addInst(new THREE.PlaneGeometry(0.95, 1.18), new THREE.MeshBasicMaterial({ map: getSpeedSignTexture('55'), side: THREE.DoubleSide }), speed55Matrices);
  addInst(new THREE.PlaneGeometry(0.95, 1.18), new THREE.MeshBasicMaterial({ map: getSpeedSignTexture('65'), side: THREE.DoubleSide }), speed65Matrices);
  addInst(new THREE.PlaneGeometry(1.05, 1.05), new THREE.MeshBasicMaterial({ map: getWarningDiamondTexture('curve'), side: THREE.DoubleSide }), warnCurveMatrices);
  addInst(new THREE.PlaneGeometry(1.05, 1.05), new THREE.MeshBasicMaterial({ map: getWarningDiamondTexture('merge'), side: THREE.DoubleSide }), warnMergeMatrices);
  addInst(new THREE.PlaneGeometry(0.75, 0.95), new THREE.MeshBasicMaterial({ map: getBusStopSignTexture(), side: THREE.DoubleSide }), busStopMatrices);
  addInst(new THREE.BoxGeometry(0.14, 1.0, 0.14), delineatorMat, delineatorMatrices);

  // 5. Organic Multi-Species Instanced Trees (Broadleaf Oak/Maple + 3-Tier Pine + Hedgerows)
  const rand = seededRand(8899);
  const broadleafTrees: { x: number; y: number; z: number; scale: number; rot: number; tint: number }[] = [];
  const pineTrees: { x: number; y: number; z: number; scale: number; rot: number }[] = [];

  const canPlaceTree = (x: number, z: number): boolean => {
    if (Math.abs(x - getRiverCenterX(z)) < 38) return false;
    if (Math.hypot((x - PARK_LAKE_CENTER.x) / PARK_LAKE_CENTER.rx, (z - PARK_LAKE_CENTER.z) / PARK_LAKE_CENTER.rz) < 1.05) {
      return false;
    }
    for (const n of WORLD_NODES) {
      const r = n.kind === 'square' ? (n.squareRadius || 30) + 12 : n.kind === 'terminal' ? 76 : 22;
      if (Math.hypot(x - n.x, z - n.z) < r) return false;
    }
    for (let i = 0; i < roadSamples.length; i += 2) {
      if (Math.hypot(x - roadSamples[i].x, z - roadSamples[i].z) < 17) return false;
    }
    return true;
  };

  for (let i = 0; i < 180; i++) {
    const x = -420 + rand() * 340;
    const z = 40 + rand() * 320;
    if (!canPlaceTree(x, z)) continue;
    broadleafTrees.push({
      x,
      y: Terrain.getTerrainHeight(x, z),
      z,
      scale: 0.88 + rand() * 0.65,
      rot: rand() * Math.PI * 2,
      tint: rand(),
    });
  }

  for (let i = 0; i < 540; i++) {
    const x = (rand() - 0.5) * 3150;
    const z = (rand() - 0.5) * 3150;
    if (Math.abs(x) < 220 && Math.abs(z) < 220 && rand() < 0.72) continue;
    if (!canPlaceTree(x, z)) continue;
    const y = Terrain.getTerrainHeight(x, z);
    if (y > 6 || rand() < 0.36) {
      pineTrees.push({ x, y, z, scale: 0.95 + rand() * 0.85, rot: rand() * Math.PI * 2 });
    } else {
      broadleafTrees.push({ x, y, z, scale: 0.9 + rand() * 0.8, rot: rand() * Math.PI * 2, tint: rand() });
    }
  }

  if (broadleafTrees.length > 0) {
    const n = broadleafTrees.length;
    const trunkInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.42, 3.2, 8), trunkMat, n);
    const lobeAInst = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.15, 1), leafDarkMat, n);
    const lobeBInst = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.72, 1), leafMidMat, n);
    const lobeCInst = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.52, 1), leafMidMat, n);

    const col = new THREE.Color();
    broadleafTrees.forEach((tr, i) => {
      const s = tr.scale;
      dummy.position.set(tr.x, tr.y + 1.55 * s, tr.z);
      dummy.rotation.set(0, tr.rot, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tr.x, tr.y + 3.9 * s, tr.z);
      dummy.scale.set(s * 1.12, s * 0.88, s * 1.05);
      dummy.updateMatrix();
      lobeAInst.setMatrixAt(i, dummy.matrix);

      const cx1 = tr.x + Math.cos(tr.rot) * 1.15 * s;
      const cz1 = tr.z + Math.sin(tr.rot) * 1.15 * s;
      dummy.position.set(cx1, tr.y + 4.7 * s, cz1);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      lobeBInst.setMatrixAt(i, dummy.matrix);

      const cx2 = tr.x - Math.cos(tr.rot + 1.2) * 1.0 * s;
      const cz2 = tr.z - Math.sin(tr.rot + 1.2) * 1.0 * s;
      dummy.position.set(cx2, tr.y + 5.3 * s, cz2);
      dummy.scale.setScalar(s * 0.92);
      dummy.updateMatrix();
      lobeCInst.setMatrixAt(i, dummy.matrix);

      col.setHSL(0.28 + (tr.tint - 0.5) * 0.05, 0.38, 0.42 + tr.tint * 0.14);
      lobeAInst.setColorAt(i, col);
      lobeBInst.setColorAt(i, col);
      lobeCInst.setColorAt(i, col);
    });

    trunkInst.castShadow = lobeAInst.castShadow = lobeBInst.castShadow = true;
    trunkInst.frustumCulled = lobeAInst.frustumCulled = lobeBInst.frustumCulled = lobeCInst.frustumCulled = false;
    group.add(trunkInst, lobeAInst, lobeBInst, lobeCInst);
  }

  if (pineTrees.length > 0) {
    const n = pineTrees.length;
    const pineLeafMat = applyFoliageWindShader(
      new THREE.MeshStandardMaterial({ color: 0x224c30, roughness: 0.88 }),
      foliageTimeUniform,
      0.16
    );
    const trunkInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.34, 3.6, 7), trunkMat, n);
    const tier1Inst = new THREE.InstancedMesh(new THREE.ConeGeometry(2.2, 3.4, 8), pineLeafMat, n);
    const tier2Inst = new THREE.InstancedMesh(new THREE.ConeGeometry(1.75, 3.0, 8), pineLeafMat, n);
    const tier3Inst = new THREE.InstancedMesh(new THREE.ConeGeometry(1.2, 2.5, 8), pineLeafMat, n);

    pineTrees.forEach((tr, i) => {
      const s = tr.scale;
      dummy.position.set(tr.x, tr.y + 1.8 * s, tr.z);
      dummy.rotation.set(0, tr.rot, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tr.x, tr.y + 4.1 * s, tr.z);
      dummy.updateMatrix();
      tier1Inst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tr.x, tr.y + 5.9 * s, tr.z);
      dummy.updateMatrix();
      tier2Inst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tr.x, tr.y + 7.5 * s, tr.z);
      dummy.updateMatrix();
      tier3Inst.setMatrixAt(i, dummy.matrix);
    });

    trunkInst.castShadow = tier1Inst.castShadow = tier2Inst.castShadow = true;
    trunkInst.frustumCulled = tier1Inst.frustumCulled = tier2Inst.frustumCulled = tier3Inst.frustumCulled = false;
    group.add(trunkInst, tier1Inst, tier2Inst, tier3Inst);
  }

  return { group, foliageTimeUniform, streetLampMaterial };
}
