import * as THREE from 'three';
import { KERB_HEIGHT, ROAD_CLASS_SPECS } from '../../store/constants';
import { MaterialLibrary } from '../materials/MaterialLibrary';
import { getRiverCenterX } from './TerrainBuilder';
import { NODE_MAP, WORLD_EDGES, getEdgeSpline } from './WorldGraph';

function createLoftedRibbon(
  samples: { x: number; y: number; z: number; nx: number; nz: number; s: number }[],
  halfLeft: number,
  halfRight: number,
  yOffset: number,
  uvScaleU: number,
  uvScaleV: number
): THREE.BufferGeometry {
  const n = samples.length;
  const positions = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i < n; i++) {
    const sp = samples[i];
    const lx = sp.x - sp.nx * halfLeft;
    const lz = sp.z - sp.nz * halfLeft;
    const rx = sp.x + sp.nx * halfRight;
    const rz = sp.z + sp.nz * halfRight;

    const base = i * 6;
    positions[base] = lx;
    positions[base + 1] = sp.y + yOffset;
    positions[base + 2] = lz;
    positions[base + 3] = rx;
    positions[base + 4] = sp.y + yOffset;
    positions[base + 5] = rz;

    const uvBase = i * 4;
    uvs[uvBase] = 0;
    uvs[uvBase + 1] = sp.s * uvScaleV;
    uvs[uvBase + 2] = uvScaleU;
    uvs[uvBase + 3] = sp.s * uvScaleV;

    if (i < n - 1) {
      const v0 = i * 2;
      const v1 = v0 + 1;
      const v2 = v0 + 2;
      const v3 = v0 + 3;
      indices.push(v0, v2, v1, v1, v2, v3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildRoadNetworkMeshes(): THREE.Group {
  const group = new THREE.Group();

  const urbanAsphaltMat = MaterialLibrary.getRoadMaterial('urban', 1, 1);
  const highwayAsphaltMat = MaterialLibrary.getRoadMaterial('highway', 1, 1);
  const sidewalkMat = MaterialLibrary.getConcreteMaterial(1, 1, 0xc7c3b8);
  const kerbMat = new THREE.MeshStandardMaterial({ color: 0xa7a399, roughness: 0.82 });
  const medianGrassMat = new THREE.MeshStandardMaterial({ color: 0x4b7d40, roughness: 0.9 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.42, metalness: 0.72 });
  const bridgeConcreteMat = new THREE.MeshStandardMaterial({ color: 0x8d9399, roughness: 0.76 });

  const whiteMarkMat = new THREE.MeshBasicMaterial({
    color: 0xf4f2ea,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const yellowMarkMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const dashMatricesWhite: THREE.Matrix4[] = [];
  const dashMatricesYellow: THREE.Matrix4[] = [];
  const guardrailMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  for (const edge of WORLD_EDGES) {
    const spec = ROAD_CLASS_SPECS[edge.roadClass];
    const { samples, length } = getEdgeSpline(edge.id);

    const nodeA = NODE_MAP.get(edge.from)!;
    const nodeB = NODE_MAP.get(edge.to)!;
    const trimStart = nodeA.kind === 'square' ? (nodeA.squareRadius || 28) - 2 : 8;
    const trimEnd = nodeB.kind === 'square' ? (nodeB.squareRadius || 28) - 2 : 8;

    const trimmed = samples.filter((s) => s.s >= trimStart && s.s <= length - trimEnd);
    const activeSamples = trimmed.length >= 2 ? trimmed : samples;

    const roadHalfW = (spec.lanes * spec.laneWidth + spec.medianWidth) * 0.5;
    const isHighway = edge.roadClass === 'highway4' || edge.roadClass === 'rural2';

    // 1. Main asphalt ribbon (strictly at roadY + 0.00m)
    const roadGeo = createLoftedRibbon(
      activeSamples,
      roadHalfW,
      roadHalfW,
      0.0,
      spec.lanes * 0.5,
      0.06
    );
    const roadMesh = new THREE.Mesh(roadGeo, isHighway ? highwayAsphaltMat : urbanAsphaltMat);
    roadMesh.receiveShadow = true;
    group.add(roadMesh);

    // 2. Divided planted median for 6-lane boulevards & 4-lane highways (roadY + 0.16m)
    if (spec.medianWidth > 0.6) {
      const mHalf = spec.medianWidth * 0.5;
      const medGeo = createLoftedRibbon(activeSamples, mHalf, mHalf, KERB_HEIGHT, 1, 0.08);
      const medMesh = new THREE.Mesh(
        medGeo,
        edge.roadClass === 'boulevard6' ? medianGrassMat : kerbMat
      );
      medMesh.receiveShadow = true;
      group.add(medMesh);
    }

    // 3. Raised concrete kerbs & textured sidewalks on urban streets (roadY + 0.16m)
    if (spec.sidewalk > 0) {
      for (const side of [-1, 1] as const) {
        const inner = roadHalfW;
        const outer = roadHalfW + spec.sidewalk;
        const swGeo = createLoftedRibbon(
          activeSamples,
          side < 0 ? outer : -inner,
          side < 0 ? -inner : outer,
          KERB_HEIGHT,
          1,
          0.08
        );
        const swMesh = new THREE.Mesh(swGeo, sidewalkMat);
        swMesh.receiveShadow = true;
        group.add(swMesh);

        // Raised kerb vertical curb face + top cap
        const kOuter = roadHalfW + 0.28;
        const kerbGeo = createLoftedRibbon(
          activeSamples,
          side < 0 ? kOuter : -inner,
          side < 0 ? -inner : kOuter,
          KERB_HEIGHT + 0.015,
          1,
          0.05
        );
        group.add(new THREE.Mesh(kerbGeo, kerbMat));
      }
    } else if (edge.roadClass === 'highway4') {
      // W-beam guardrails along outer shoulders
      for (let i = 1; i < activeSamples.length - 1; i += 2) {
        const sp = activeSamples[i];
        const yaw = Math.atan2(sp.tx, sp.tz);
        for (const side of [-1, 1]) {
          dummy.position.set(
            sp.x + sp.nx * side * (roadHalfW + 0.7),
            sp.y + 0.55,
            sp.z + sp.nz * side * (roadHalfW + 0.7)
          );
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(0.18, 0.45, 16);
          dummy.updateMatrix();
          guardrailMatrices.push(dummy.matrix.clone());
        }
      }
    }

    // 4. Bridge parapets & piers over river crossings
    if (edge.isBridge) {
      for (let i = 1; i < activeSamples.length - 1; i++) {
        const sp = activeSamples[i];
        if (Math.abs(sp.x - getRiverCenterX(sp.z)) < 48) {
          const yaw = Math.atan2(sp.tx, sp.tz);
          for (const side of [-1, 1]) {
            dummy.position.set(
              sp.x + sp.nx * side * (roadHalfW + 0.4),
              sp.y + 0.65,
              sp.z + sp.nz * side * (roadHalfW + 0.4)
            );
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(0.42, 1.15, 9.0);
            dummy.updateMatrix();
            guardrailMatrices.push(dummy.matrix.clone());
          }
          if (i % 3 === 0) {
            const pier = new THREE.Mesh(new THREE.BoxGeometry(roadHalfW * 1.4, 5.5, 2.2), bridgeConcreteMat);
            pier.position.set(sp.x, sp.y - 2.6, sp.z);
            pier.rotation.y = yaw;
            group.add(pier);
          }
        }
      }
    }

    // 5. Crisp lane dashes & centerlines
    const lanesPerSide = spec.lanes / 2;
    for (let i = 1; i < activeSamples.length - 1; i++) {
      const sp = activeSamples[i];
      const yaw = Math.atan2(sp.tx, sp.tz);

      // Centerline (double yellow if no median) at roadY + 0.045m
      if (spec.medianWidth < 0.2) {
        dummy.position.set(sp.x, sp.y + 0.045, sp.z);
        dummy.rotation.set(-Math.PI / 2, 0, yaw);
        dummy.scale.set(0.22, i % 2 === 0 ? 5.2 : 0.01, 1);
        dummy.updateMatrix();
        if (i % 2 === 0) dashMatricesYellow.push(dummy.matrix.clone());
      }

      // Multi-lane divider dashes at roadY + 0.045m
      if (lanesPerSide > 1 && i % 2 === 0) {
        for (const side of [-1, 1]) {
          for (let l = 1; l < lanesPerSide; l++) {
            const lat = spec.medianWidth * 0.5 + l * spec.laneWidth;
            dummy.position.set(sp.x + sp.nx * side * lat, sp.y + 0.045, sp.z + sp.nz * side * lat);
            dummy.rotation.set(-Math.PI / 2, 0, yaw);
            dummy.scale.set(0.18, 4.4, 1);
            dummy.updateMatrix();
            dashMatricesWhite.push(dummy.matrix.clone());
          }
        }
      }
    }
  }

  if (dashMatricesWhite.length > 0) {
    const instW = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), whiteMarkMat, dashMatricesWhite.length);
    dashMatricesWhite.forEach((m, i) => instW.setMatrixAt(i, m));
    instW.frustumCulled = false;
    group.add(instW);
  }
  if (dashMatricesYellow.length > 0) {
    const instY = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), yellowMarkMat, dashMatricesYellow.length);
    dashMatricesYellow.forEach((m, i) => instY.setMatrixAt(i, m));
    instY.frustumCulled = false;
    group.add(instY);
  }
  if (guardrailMatrices.length > 0) {
    const instR = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), railMat, guardrailMatrices.length);
    guardrailMatrices.forEach((m, i) => instR.setMatrixAt(i, m));
    instR.castShadow = true;
    instR.frustumCulled = false;
    group.add(instR);
  }

  return group;
}
