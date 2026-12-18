import * as THREE from 'three';
import { MaterialLibrary } from '../materials/MaterialLibrary';
import { WORLD_EDGES, WORLD_NODES, getEdgeSpline } from './WorldGraph';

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
  });

  const zebraMatrices: THREE.Matrix4[] = [];
  const stopMatrices: THREE.Matrix4[] = [];
  const bollardMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  for (const node of WORLD_NODES) {
    if (node.kind === 'square') continue; // Handled by GrandSquares.ts with monumental plazas

    // Wide bus-scale fillet junction apron (11..15m radius)
    const radius = node.kind === 'signal' ? 14.5 : node.kind === 'terminal' ? 16 : 11.5;

    const apron = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius + 0.5, 0.02, 32), asphaltMat);
    apron.position.set(node.x, node.y - 0.004, node.z); // top cleanly at node.y + 0.006
    apron.receiveShadow = true;
    group.add(apron);

    // Corner pedestrian refuge/bollard markers for urban intersections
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

    // Approach crosswalks & stop bars aligned to incoming edges
    const connected = WORLD_EDGES.filter((e) => e.from === node.id || e.to === node.id);
    for (const edge of connected) {
      const isFrom = edge.from === node.id;
      const { samples } = getEdgeSpline(edge.id);
      const sp = isFrom ? samples[1] : samples[samples.length - 2];
      const tx = isFrom ? sp.tx : -sp.tx;
      const tz = isFrom ? sp.tz : -sp.tz;
      const nx = -tz;
      const nz = tx;
      const yaw = Math.atan2(tx, tz);

      const distFromCenter = radius + 1.8;
      const cx = node.x + tx * distFromCenter;
      const cz = node.z + tz * distFromCenter;

      if (edge.hasSidewalk) {
        // Zebra stripes across approach at roadY + 0.045m
        for (let k = -2; k <= 2; k++) {
          dummy.position.set(cx + nx * k * 2.3, node.y + 0.045, cz + nz * k * 2.3);
          dummy.rotation.set(-Math.PI / 2, 0, yaw);
          dummy.scale.set(0.95, 2.8, 1);
          dummy.updateMatrix();
          zebraMatrices.push(dummy.matrix.clone());
        }
      }

      // Stop bar for signalized junctions at roadY + 0.045m
      if (node.kind === 'signal') {
        const sx = node.x + tx * (distFromCenter + 2.8) + nx * 3.8;
        const sz = node.z + tz * (distFromCenter + 2.8) + nz * 3.8;
        dummy.position.set(sx, node.y + 0.045, sz);
        dummy.rotation.set(-Math.PI / 2, 0, yaw);
        dummy.scale.set(5.4, 0.45, 1);
        dummy.updateMatrix();
        stopMatrices.push(dummy.matrix.clone());
      }
    }

    // Village stone plaza circle
    if (node.kind === 'village') {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(18, 18.5, 0.02, 28), concreteMat);
      pad.position.set(node.x, node.y + 0.002, node.z);
      pad.receiveShadow = true;
      group.add(pad);
    }
  }

  if (zebraMatrices.length > 0) {
    const instZ = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), zebraMat, zebraMatrices.length);
    zebraMatrices.forEach((m, i) => instZ.setMatrixAt(i, m));
    instZ.frustumCulled = false;
    group.add(instZ);
  }
  if (stopMatrices.length > 0) {
    const instS = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), stopBarMat, stopMatrices.length);
    stopMatrices.forEach((m, i) => instS.setMatrixAt(i, m));
    instS.frustumCulled = false;
    group.add(instS);
  }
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
