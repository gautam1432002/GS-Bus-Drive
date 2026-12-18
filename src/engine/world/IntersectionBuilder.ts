import * as THREE from 'three';
import { ROAD_CLASS_SPECS } from '../../store/constants';
import { MaterialLibrary } from '../materials/MaterialLibrary';
import { WORLD_EDGES, WORLD_NODES, getEdgeSpline } from './WorldGraph';

let ARROW_STRAIGHT_TEX: THREE.CanvasTexture | null = null;
let ARROW_LEFT_TEX: THREE.CanvasTexture | null = null;
let ARROW_RIGHT_TEX: THREE.CanvasTexture | null = null;
let GORE_CHEVRON_TEX: THREE.CanvasTexture | null = null;
let STOP_SIGN_TEX: THREE.CanvasTexture | null = null;
let YIELD_SIGN_TEX: THREE.CanvasTexture | null = null;

function getArrowTexture(kind: 'straight' | 'left' | 'right'): THREE.CanvasTexture {
  if (kind === 'straight' && ARROW_STRAIGHT_TEX) return ARROW_STRAIGHT_TEX;
  if (kind === 'left' && ARROW_LEFT_TEX) return ARROW_LEFT_TEX;
  if (kind === 'right' && ARROW_RIGHT_TEX) return ARROW_RIGHT_TEX;

  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 256;
  const ctx = cv.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 256);
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (kind === 'straight') {
    ctx.fillRect(54, 72, 20, 160);
    ctx.beginPath();
    ctx.moveTo(64, 16);
    ctx.lineTo(104, 84);
    ctx.lineTo(24, 84);
    ctx.closePath();
    ctx.fill();
  } else {
    const dir = kind === 'left' ? -1 : 1;
    ctx.beginPath();
    ctx.moveTo(64, 232);
    ctx.lineTo(64, 118);
    ctx.quadraticCurveTo(64, 74, 64 + dir * 36, 74);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(64 + dir * 56, 74);
    ctx.lineTo(64 + dir * 20, 38);
    ctx.lineTo(64 + dir * 20, 110);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  if (kind === 'straight') ARROW_STRAIGHT_TEX = tex;
  else if (kind === 'left') ARROW_LEFT_TEX = tex;
  else ARROW_RIGHT_TEX = tex;
  return tex;
}

function getGoreChevronTexture(): THREE.CanvasTexture {
  if (GORE_CHEVRON_TEX) return GORE_CHEVRON_TEX;
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 512;
  const ctx = cv.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 512);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 14;
  // Side V edges
  ctx.beginPath();
  ctx.moveTo(128, 12);
  ctx.lineTo(18, 498);
  ctx.moveTo(128, 12);
  ctx.lineTo(238, 498);
  ctx.stroke();
  // Diagonal chevrons
  for (let y = 78; y < 480; y += 64) {
    const spread = ((y - 12) / 486) * 105;
    ctx.beginPath();
    ctx.moveTo(128 - spread, y + 26);
    ctx.lineTo(128, y - 16);
    ctx.lineTo(128 + spread, y + 26);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  GORE_CHEVRON_TEX = tex;
  return tex;
}

function getStopSignTexture(): THREE.CanvasTexture {
  if (STOP_SIGN_TEX) return STOP_SIGN_TEX;
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 128;
  const ctx = cv.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = '#dc2626';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 6;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const x = 64 + Math.cos(a) * 58;
    const y = 64 + Math.sin(a) * 58;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('STOP', 64, 66);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  STOP_SIGN_TEX = tex;
  return tex;
}

function getYieldSignTexture(): THREE.CanvasTexture {
  if (YIELD_SIGN_TEX) return YIELD_SIGN_TEX;
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 128;
  const ctx = cv.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(14, 18);
  ctx.lineTo(114, 18);
  ctx.lineTo(64, 110);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#dc2626';
  ctx.font = 'bold 20px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('YIELD', 64, 52);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  YIELD_SIGN_TEX = tex;
  return tex;
}

export function buildIntersections(): THREE.Group {
  const group = new THREE.Group();
  const asphaltMat = MaterialLibrary.getRoadMaterial('urban', 1.5, 1.5);
  asphaltMat.polygonOffset = true;
  asphaltMat.polygonOffsetFactor = -1;
  asphaltMat.polygonOffsetUnits = -1;
  const concreteMat = MaterialLibrary.getConcreteMaterial(1, 1, 0xbdb9ae);
  const zebraMat = new THREE.MeshBasicMaterial({
    color: 0xf4f2ea,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const stopBarMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.65 });
  const bollardCapMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: new THREE.Color(0xf59e0b),
    emissiveIntensity: 0.6,
    toneMapped: false,
  });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.45, metalness: 0.72 });

  const makeMarkMat = (tex: THREE.CanvasTexture) =>
    new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });

  const arrowStraightMat = makeMarkMat(getArrowTexture('straight'));
  const arrowLeftMat = makeMarkMat(getArrowTexture('left'));
  const arrowRightMat = makeMarkMat(getArrowTexture('right'));
  const goreMat = makeMarkMat(getGoreChevronTexture());

  const stopSignMat = new THREE.MeshBasicMaterial({ map: getStopSignTexture(), transparent: true, side: THREE.DoubleSide });
  const yieldSignMat = new THREE.MeshBasicMaterial({ map: getYieldSignTexture(), transparent: true, side: THREE.DoubleSide });

  const zebraMatrices: THREE.Matrix4[] = [];
  const stopMatrices: THREE.Matrix4[] = [];
  const bollardMatrices: THREE.Matrix4[] = [];
  const arrowStraightMatrices: THREE.Matrix4[] = [];
  const arrowLeftMatrices: THREE.Matrix4[] = [];
  const arrowRightMatrices: THREE.Matrix4[] = [];
  const goreMatrices: THREE.Matrix4[] = [];
  const stopPoleMatrices: THREE.Matrix4[] = [];
  const stopPlateMatrices: THREE.Matrix4[] = [];
  const yieldPlateMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  for (const node of WORLD_NODES) {
    // Grounded highway merge/diverge chevron gore markings where flyover ramps meet ring interchanges
    const connected = WORLD_EDGES.filter((e) => e.from === node.id || e.to === node.id);

    if (node.kind === 'square') {
      // Paint directional approach arrows before Grand Squares
      for (const edge of connected) {
        const spec = ROAD_CLASS_SPECS[edge.roadClass];
        const isFrom = edge.from === node.id;
        const { samples } = getEdgeSpline(edge.id);
        const sp = samples[isFrom ? 2 : samples.length - 3];
        if (!sp) continue;
        const outX = isFrom ? sp.tx : -sp.tx;
        const outZ = isFrom ? sp.tz : -sp.tz;
        const appYaw = Math.atan2(-outX, -outZ);
        const appNx = outZ;
        const appNz = -outX;
        const sqR = (node.squareRadius || 28) + 12;
        const laneOff = spec.medianWidth * 0.5 + spec.laneWidth * 0.5;
        dummy.position.set(node.x + outX * sqR + appNx * laneOff, node.y + 0.045, node.z + outZ * sqR + appNz * laneOff);
        dummy.rotation.set(-Math.PI / 2, 0, appYaw);
        dummy.scale.set(1.6, 3.8, 1);
        dummy.updateMatrix();
        arrowStraightMatrices.push(dummy.matrix.clone());
      }
      continue;
    }

    const radius = node.kind === 'signal' ? 15.5 : node.kind === 'terminal' ? 16 : 12.0;

    const apron = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius + 0.5, 0.02, 32), asphaltMat);
    apron.position.set(node.x, node.y - 0.004, node.z);
    apron.receiveShadow = true;
    group.add(apron);

    if (node.kind === 'signal' || node.kind === 'unsignalized') {
      for (const ang of [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75]) {
        const bx = node.x + Math.cos(ang) * (radius + 1.1);
        const bz = node.z + Math.sin(ang) * (radius + 1.1);
        dummy.position.set(bx, node.y + 0.45, bz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bollardMatrices.push(dummy.matrix.clone());
      }
    }

    for (const edge of connected) {
      const spec = ROAD_CLASS_SPECS[edge.roadClass];
      const isFrom = edge.from === node.id;
      const { samples } = getEdgeSpline(edge.id);
      const sp = isFrom ? samples[1] : samples[samples.length - 2];
      const outX = isFrom ? sp.tx : -sp.tx;
      const outZ = isFrom ? sp.tz : -sp.tz;
      const nx = -outZ;
      const nz = outX;
      const yaw = Math.atan2(outX, outZ);
      const appYaw = Math.atan2(-outX, -outZ);
      const roadHalfW = (spec.lanes * spec.laneWidth + spec.medianWidth) * 0.5;

      const distFromCenter = radius + 1.8;
      const cx = node.x + outX * distFromCenter;
      const cz = node.z + outZ * distFromCenter;

      if (edge.hasSidewalk) {
        // American Continental Zebra Crosswalk bars across full road width
        const barCount = Math.max(4, Math.floor((roadHalfW * 2) / 2.2));
        for (let k = -Math.floor(barCount / 2); k <= Math.floor(barCount / 2); k++) {
          dummy.position.set(cx + nx * k * 2.1, node.y + 0.045, cz + nz * k * 2.1);
          dummy.rotation.set(-Math.PI / 2, 0, yaw);
          dummy.scale.set(1.05, 3.1, 1);
          dummy.updateMatrix();
          zebraMatrices.push(dummy.matrix.clone());
        }
      }

      // Solid white MUTCD Stop Bar on approaching right-hand lanes
      if (node.kind === 'signal' || (node.kind === 'unsignalized' && edge.roadClass !== 'highway4')) {
        const barW = spec.lanes * spec.laneWidth * 0.5 - 0.4;
        const barCenter = -(spec.medianWidth * 0.5 + barW * 0.5 + 0.2);
        const sx = node.x + outX * (distFromCenter + 2.8) + nx * barCenter;
        const sz = node.z + outZ * (distFromCenter + 2.8) + nz * barCenter;
        dummy.position.set(sx, node.y + 0.045, sz);
        dummy.rotation.set(-Math.PI / 2, 0, yaw);
        dummy.scale.set(barW, 0.55, 1);
        dummy.updateMatrix();
        stopMatrices.push(dummy.matrix.clone());
      }

      // Painted directional turn-lane arrows on signalized multi-lane approaches
      if (node.kind === 'signal') {
        const arrowDist = distFromCenter + 11.5;
        const lanesPerSide = spec.lanes / 2;
        for (let l = 0; l < lanesPerSide; l++) {
          const lat = -(spec.medianWidth * 0.5 + (l + 0.5) * spec.laneWidth);
          dummy.position.set(node.x + outX * arrowDist + nx * lat, node.y + 0.045, node.z + outZ * arrowDist + nz * lat);
          dummy.rotation.set(-Math.PI / 2, 0, appYaw);
          dummy.scale.set(1.5, 3.6, 1);
          dummy.updateMatrix();
          if (l === 0 && lanesPerSide >= 2) arrowLeftMatrices.push(dummy.matrix.clone());
          else if (l === lanesPerSide - 1 && lanesPerSide >= 3) arrowRightMatrices.push(dummy.matrix.clone());
          else arrowStraightMatrices.push(dummy.matrix.clone());
        }
      }

      // Clean STOP / YIELD signs on unsignalized & village corners (no signal gantry clutter!)
      if (node.kind === 'unsignalized' || node.kind === 'village') {
        const signDist = distFromCenter + 2.6;
        const signLat = -(roadHalfW + 1.3);
        const sx = node.x + outX * signDist + nx * signLat;
        const sz = node.z + outZ * signDist + nz * signLat;

        dummy.position.set(sx, node.y + 1.5, sz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        stopPoleMatrices.push(dummy.matrix.clone());

        dummy.position.set(sx, node.y + 2.8, sz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        if (edge.roadClass === 'highway4') {
          yieldPlateMatrices.push(dummy.matrix.clone());
        } else {
          stopPlateMatrices.push(dummy.matrix.clone());
        }
      }

      // Painted V-Chevron Gore markings where Flyovers & Ring Expressways diverge at interchanges
      if (edge.isFlyover) {
        const goreSp = samples[isFrom ? 3 : samples.length - 4];
        if (goreSp) {
          dummy.position.set(goreSp.x - nx * 2.2, goreSp.y + 0.045, goreSp.z - nz * 2.2);
          dummy.rotation.set(-Math.PI / 2, 0, yaw);
          dummy.scale.set(3.2, 8.5, 1);
          dummy.updateMatrix();
          goreMatrices.push(dummy.matrix.clone());
        }
      }
    }

    if (node.kind === 'village') {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(18, 18.5, 0.02, 28), concreteMat);
      pad.position.set(node.x, node.y + 0.002, node.z);
      pad.receiveShadow = true;
      group.add(pad);
    }
  }

  const addInst = (geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], cast = false) => {
    if (mats.length === 0) return;
    const inst = new THREE.InstancedMesh(geo, mat, mats.length);
    mats.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.castShadow = cast;
    inst.frustumCulled = false;
    group.add(inst);
  };

  addInst(new THREE.PlaneGeometry(1, 1), zebraMat, zebraMatrices);
  addInst(new THREE.PlaneGeometry(1, 1), stopBarMat, stopMatrices);
  addInst(new THREE.PlaneGeometry(1, 1), arrowStraightMat, arrowStraightMatrices);
  addInst(new THREE.PlaneGeometry(1, 1), arrowLeftMat, arrowLeftMatrices);
  addInst(new THREE.PlaneGeometry(1, 1), arrowRightMat, arrowRightMatrices);
  addInst(new THREE.PlaneGeometry(1, 1), goreMat, goreMatrices);

  addInst(new THREE.CylinderGeometry(0.055, 0.065, 3.0, 8), postMat, stopPoleMatrices, true);
  addInst(new THREE.PlaneGeometry(0.95, 0.95), stopSignMat, stopPlateMatrices);
  addInst(new THREE.PlaneGeometry(0.98, 0.98), yieldSignMat, yieldPlateMatrices);

  if (bollardMatrices.length > 0) {
    const instB = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.16, 0.9, 8), bollardMat, bollardMatrices.length);
    const instCap = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.145, 0.145, 0.14, 8), bollardCapMat, bollardMatrices.length);
    bollardMatrices.forEach((m, i) => {
      instB.setMatrixAt(i, m);
      const capM = m.clone();
      capM.elements[13] += 0.42;
      instCap.setMatrixAt(i, capM);
    });
    instB.frustumCulled = instCap.frustumCulled = false;
    group.add(instB, instCap);
  }

  return group;
}
