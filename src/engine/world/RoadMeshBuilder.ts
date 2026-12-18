import * as THREE from 'three';
import { KERB_HEIGHT, ROAD_CLASS_SPECS } from '../../store/constants';
import { MaterialLibrary } from '../materials/MaterialLibrary';
import { Terrain, getRiverCenterX } from './TerrainBuilder';
import { EdgeSplineSample, NODE_MAP, WORLD_EDGES, getEdgeSpline } from './WorldGraph';

/**
 * Builds an upward-facing (+Y normal, CCW) lofted ribbon along spline samples.
 * Requires offsetLeft < offsetRight along sp.nx/nz = (-tz, tx).
 * Cross check: (v1 - v0) = +N * width, (v2 - v0) = +T * step => (+N) x (+T) = +Y.
 */
function createLoftedRibbon(
  samples: EdgeSplineSample[],
  offsetLeft: number,
  offsetRight: number,
  yLeft: number,
  yRight: number,
  uvScaleU: number,
  uvScaleV: number
): THREE.BufferGeometry {
  const n = samples.length;
  const positions = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i < n; i++) {
    const sp = samples[i];
    const base = i * 6;
    positions[base] = sp.x + sp.nx * offsetLeft;
    positions[base + 1] = sp.y + yLeft;
    positions[base + 2] = sp.z + sp.nz * offsetLeft;
    positions[base + 3] = sp.x + sp.nx * offsetRight;
    positions[base + 4] = sp.y + yRight;
    positions[base + 5] = sp.z + sp.nz * offsetRight;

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
      indices.push(v0, v1, v2, v1, v3, v2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an extruded 3D structural strip with closed top, left wall, right wall, and optional bottom,
 * used for 3D curbs, concrete Jersey barriers, and bridge/flyover box-girder spines.
 */
function createExtrudedProfileAlongSpline(
  samples: EdgeSplineSample[],
  profile: [number, number][], // closed loop of [lateralOffset, yOffsetRelativeToSample]
  uvScaleV = 0.08
): THREE.BufferGeometry {
  const n = samples.length;
  const pLen = profile.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let sideIdx = 0; sideIdx < pLen; sideIdx++) {
    const [lat0, dy0] = profile[sideIdx];
    const [lat1, dy1] = profile[(sideIdx + 1) % pLen];
    const segStartVertex = positions.length / 3;

    for (let i = 0; i < n; i++) {
      const sp = samples[i];
      positions.push(
        sp.x + sp.nx * lat0,
        sp.y + dy0,
        sp.z + sp.nz * lat0,
        sp.x + sp.nx * lat1,
        sp.y + dy1,
        sp.z + sp.nz * lat1
      );
      uvs.push(0, sp.s * uvScaleV, 1, sp.s * uvScaleV);

      if (i < n - 1) {
        const v0 = segStartVertex + i * 2;
        const v1 = v0 + 1;
        const v2 = v0 + 2;
        const v3 = v0 + 3;
        indices.push(v0, v1, v2, v1, v3, v2);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildRoadNetworkMeshes(): THREE.Group {
  const group = new THREE.Group();

  const urbanAsphaltMat = MaterialLibrary.getRoadMaterial('urban', 1, 1);
  const highwayAsphaltMat = MaterialLibrary.getRoadMaterial('highway', 1, 1);
  const sidewalkMat = MaterialLibrary.getConcreteMaterial(1, 1, 0xc7c3b8);
  const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x52565c, roughness: 0.92, metalness: 0.03 });
  const kerbMat = new THREE.MeshStandardMaterial({ color: 0xa49f94, roughness: 0.82 });
  const medianGrassMat = new THREE.MeshStandardMaterial({ color: 0x45783c, roughness: 0.9 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.38, metalness: 0.76 });
  const girderConcreteMat = new THREE.MeshStandardMaterial({ color: 0x969ba1, roughness: 0.78, metalness: 0.05 });
  const pierConcreteMat = new THREE.MeshStandardMaterial({ color: 0x82888f, roughness: 0.82, metalness: 0.04 });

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
  const bridgePostMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  // Pre-collect ground road samples so elevated flyover piers never block lower traffic lanes
  const groundRoadSamples: { x: number; z: number; clearR: number }[] = [];
  for (const e of WORLD_EDGES) {
    if (e.isFlyover) continue;
    const spec = ROAD_CLASS_SPECS[e.roadClass];
    const clearR = (spec.lanes * spec.laneWidth + spec.medianWidth) * 0.5 + 5.5;
    const { samples } = getEdgeSpline(e.id);
    for (let i = 0; i < samples.length; i += 2) {
      groundRoadSamples.push({ x: samples[i].x, z: samples[i].z, clearR });
    }
  }

  const isPierClearOfLowerRoads = (px: number, pz: number): boolean => {
    for (let i = 0; i < groundRoadSamples.length; i++) {
      const gs = groundRoadSamples[i];
      if (Math.hypot(px - gs.x, pz - gs.z) < gs.clearR) return false;
    }
    return true;
  };

  for (const edge of WORLD_EDGES) {
    const spec = ROAD_CLASS_SPECS[edge.roadClass];
    const { samples, length } = getEdgeSpline(edge.id);

    const nodeA = NODE_MAP.get(edge.from)!;
    const nodeB = NODE_MAP.get(edge.to)!;
    const trimStart = nodeA.kind === 'square' ? (nodeA.squareRadius || 28) - 4 : 6;
    const trimEnd = nodeB.kind === 'square' ? (nodeB.squareRadius || 28) - 4 : 6;

    const trimmed = samples.filter((s) => s.s >= trimStart && s.s <= length - trimEnd);
    const activeSamples = trimmed.length >= 2 ? trimmed : samples;

    const roadHalfW = (spec.lanes * spec.laneWidth + spec.medianWidth) * 0.5;
    const isHighway = edge.roadClass === 'highway4' || edge.roadClass === 'rural2';

    // 1. Solid Upward-Facing (+Y) Main Asphalt Road Deck + 3D Curb / Shoulder Skirts
    const roadGeo = createLoftedRibbon(
      activeSamples,
      -roadHalfW,
      roadHalfW,
      0.0,
      0.0,
      spec.lanes * 0.5,
      0.06
    );
    const roadMesh = new THREE.Mesh(roadGeo, isHighway ? highwayAsphaltMat : urbanAsphaltMat);
    roadMesh.receiveShadow = true;
    group.add(roadMesh);

    // Underside/Shoulder thickness so ground roads seal into terrain cleanly without gaps
    if (spec.sidewalk === 0) {
      for (const side of [-1, 1] as const) {
        const inner = side * roadHalfW;
        const outer = side * (roadHalfW + 1.35);
        const sGeo = createLoftedRibbon(
          activeSamples,
          Math.min(inner, outer),
          Math.max(inner, outer),
          side < 0 ? -0.4 : 0.0,
          side < 0 ? 0.0 : -0.4,
          1,
          0.08
        );
        const sMesh = new THREE.Mesh(sGeo, shoulderMat);
        sMesh.receiveShadow = true;
        group.add(sMesh);
      }
    }

    // 2. Divided Planted Median (3D extruded raised kerb island for 6-lane boulevards & 4-lane highways)
    if (spec.medianWidth > 0.6) {
      const mHalf = spec.medianWidth * 0.5;
      const medGeo = createExtrudedProfileAlongSpline(
        activeSamples,
        [
          [-mHalf, -0.02],
          [-mHalf + 0.14, KERB_HEIGHT],
          [mHalf - 0.14, KERB_HEIGHT],
          [mHalf, -0.02],
        ],
        0.08
      );
      const medMesh = new THREE.Mesh(
        medGeo,
        edge.roadClass === 'boulevard6' ? medianGrassMat : kerbMat
      );
      medMesh.receiveShadow = true;
      group.add(medMesh);
    }

    // 3. Raised 3D Concrete Sidewalks & Vertical Curbs on Urban Streets
    if (spec.sidewalk > 0) {
      for (const side of [-1, 1] as const) {
        const inner = roadHalfW;
        const outer = roadHalfW + spec.sidewalk;
        const swGeo = createExtrudedProfileAlongSpline(
          activeSamples,
          side < 0
            ? [
                [-outer, -0.42],
                [-outer, KERB_HEIGHT],
                [-inner, KERB_HEIGHT],
                [-inner, -0.04],
              ]
            : [
                [inner, -0.04],
                [inner, KERB_HEIGHT],
                [outer, KERB_HEIGHT],
                [outer, -0.42],
              ],
          0.08
        );
        const swMesh = new THREE.Mesh(swGeo, sidewalkMat);
        swMesh.receiveShadow = true;
        group.add(swMesh);
      }
    } else if (edge.roadClass === 'highway4' && !edge.isFlyover) {
      // W-beam guardrails along ground bypass shoulders
      for (let i = 1; i < activeSamples.length - 1; i += 2) {
        const sp = activeSamples[i];
        const yaw = Math.atan2(sp.tx, sp.tz);
        for (const side of [-1, 1]) {
          dummy.position.set(
            sp.x + sp.nx * side * (roadHalfW + 0.65),
            sp.y + 0.52,
            sp.z + sp.nz * side * (roadHalfW + 0.65)
          );
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(0.18, 0.45, 16);
          dummy.updateMatrix();
          guardrailMatrices.push(dummy.matrix.clone());
        }
      }
    }

    // 4. Multi-Span River Bridges (Solid Box-Girder Deck, Jersey Barriers, Railings, Piers in Riverbed & Abutments)
    if (edge.isBridge) {
      const bridgeSpan = activeSamples.filter(
        (sp) => Math.abs(sp.x - getRiverCenterX(sp.z)) < 94
      );
      if (bridgeSpan.length >= 2) {
        const deckW = roadHalfW + (spec.sidewalk > 0 ? spec.sidewalk : 1.0);
        // Sculpted concrete box-girder underside soffit + cantilevers (clockwise in (lat,dy) = outward normals)
        const girderProfile: [number, number][] = [
          [-deckW - 0.35, 0.02],
          [deckW + 0.35, 0.02],
          [deckW + 0.35, -0.32],
          [roadHalfW * 0.78, -1.15],
          [-roadHalfW * 0.78, -1.15],
          [-deckW - 0.35, -0.32],
        ];
        const girderMesh = new THREE.Mesh(
          createExtrudedProfileAlongSpline(bridgeSpan, girderProfile, 0.05),
          girderConcreteMat
        );
        girderMesh.castShadow = true;
        girderMesh.receiveShadow = true;
        group.add(girderMesh);

        // Twin Concrete Jersey Crash Barriers + Steel Top Pedestrian Rails
        for (const side of [-1, 1] as const) {
          const bx = side * (deckW + 0.08);
          const barrierProfile: [number, number][] = [
            [bx - 0.24, 0.0],
            [bx - 0.16, 0.92],
            [bx + 0.16, 0.92],
            [bx + 0.24, 0.0],
          ];
          const bMesh = new THREE.Mesh(
            createExtrudedProfileAlongSpline(bridgeSpan, barrierProfile, 0.08),
            girderConcreteMat
          );
          bMesh.castShadow = true;
          group.add(bMesh);

          // Steel handrail ribbon atop concrete barrier
          const railProfile: [number, number][] = [
            [bx - 0.06, 1.24],
            [bx - 0.06, 1.32],
            [bx + 0.06, 1.32],
            [bx + 0.06, 1.24],
          ];
          group.add(new THREE.Mesh(createExtrudedProfileAlongSpline(bridgeSpan, railProfile, 0.1), railMat));
        }

        // Steel handrail posts & Concrete Riverbed Pier Bents + Bank Abutments
        let lastPierS = -999;
        for (let i = 0; i < bridgeSpan.length; i++) {
          const sp = bridgeSpan[i];
          const yaw = Math.atan2(sp.tx, sp.tz);
          const rDx = Math.abs(sp.x - getRiverCenterX(sp.z));

          // Vertical steel rail stanchions
          for (const side of [-1, 1]) {
            dummy.position.set(
              sp.x + sp.nx * side * (deckW + 0.08),
              sp.y + 1.08,
              sp.z + sp.nz * side * (deckW + 0.08)
            );
            dummy.rotation.set(0, yaw, 0);
            dummy.scale.set(0.08, 0.42, 0.08);
            dummy.updateMatrix();
            bridgePostMatrices.push(dummy.matrix.clone());
          }

          // River channel concrete pier bents grounded at y = -4.2m
          if (rDx < 52 && sp.s - lastPierS >= 24) {
            lastPierS = sp.s;
            const soffitY = sp.y - 1.1;
            const footY = -4.2;
            const colH = Math.max(1.5, soffitY - footY);

            const pierCap = new THREE.Mesh(
              new THREE.BoxGeometry(roadHalfW * 1.68, 0.72, 1.8),
              pierConcreteMat
            );
            pierCap.position.set(sp.x, soffitY - 0.3, sp.z);
            pierCap.rotation.y = yaw;
            pierCap.castShadow = true;
            group.add(pierCap);

            for (const pSide of [-0.46, 0.46]) {
              const col = new THREE.Mesh(
                new THREE.CylinderGeometry(0.68, 0.8, colH, 12),
                pierConcreteMat
              );
              col.position.set(
                sp.x + sp.nx * roadHalfW * pSide,
                footY + colH * 0.5,
                sp.z + sp.nz * roadHalfW * pSide
              );
              col.castShadow = true;
              group.add(col);
            }
          } else if (rDx >= 54 && rDx <= 64 && sp.s - lastPierS >= 18) {
            // Solid concrete bank abutment wall
            lastPierS = sp.s;
            const abH = Math.max(2.5, sp.y + 2.2);
            const abut = new THREE.Mesh(new THREE.BoxGeometry(deckW * 2.05, abH, 2.2), pierConcreteMat);
            abut.position.set(sp.x, sp.y - abH * 0.5 - 0.25, sp.z);
            abut.rotation.y = yaw;
            abut.castShadow = true;
            group.add(abut);
          }
        }
      }
    }

    // 5. Elevated Highway Flyovers (Box-Girder Viaduct, Jersey Barriers, Ramp Abutments & Tall Pier Bents)
    if (edge.isFlyover) {
      const flyDeckW = roadHalfW + 1.1;
      const liftedSpan = activeSamples.filter((sp) => sp.y > 0.45);
      if (liftedSpan.length >= 2) {
        // Trapezoidal Precast Concrete Box-Girder Viaduct Spine (clockwise in (lat,dy) = outward normals)
        const viaductProfile: [number, number][] = [
          [-flyDeckW - 0.3, 0.02],
          [flyDeckW + 0.3, 0.02],
          [flyDeckW + 0.3, -0.35],
          [roadHalfW * 0.72, -1.28],
          [-roadHalfW * 0.72, -1.28],
          [-flyDeckW - 0.3, -0.35],
        ];
        const viaductMesh = new THREE.Mesh(
          createExtrudedProfileAlongSpline(liftedSpan, viaductProfile, 0.05),
          girderConcreteMat
        );
        viaductMesh.castShadow = true;
        viaductMesh.receiveShadow = true;
        group.add(viaductMesh);

        // Twin Outer Concrete New Jersey Crash Barriers
        for (const side of [-1, 1] as const) {
          const bx = side * (flyDeckW + 0.05);
          const njProfile: [number, number][] = [
            [bx - 0.26, 0.0],
            [bx - 0.16, 0.98],
            [bx + 0.16, 0.98],
            [bx + 0.26, 0.0],
          ];
          const bMesh = new THREE.Mesh(
            createExtrudedProfileAlongSpline(liftedSpan, njProfile, 0.08),
            girderConcreteMat
          );
          bMesh.castShadow = true;
          group.add(bMesh);
        }

        // Support Pier Bents & Hammerhead T-Caps (strictly clear of crossing lower lanes!) + Approach Abutments
        let lastPierS = -999;
        for (let i = 0; i < liftedSpan.length; i++) {
          const sp = liftedSpan[i];
          const yaw = Math.atan2(sp.tx, sp.tz);
          const groundY = Terrain.getTerrainHeight(sp.x, sp.z);
          const clearance = sp.y - groundY;

          if (clearance > 0.6 && clearance <= 2.4 && sp.s - lastPierS >= 14) {
            lastPierS = sp.s;
            const wallH = clearance + 1.2;
            const wall = new THREE.Mesh(
              new THREE.BoxGeometry(flyDeckW * 1.9, wallH, 11.5),
              pierConcreteMat
            );
            wall.position.set(sp.x, sp.y - wallH * 0.5 - 0.1, sp.z);
            wall.rotation.y = yaw;
            wall.castShadow = true;
            wall.receiveShadow = true;
            group.add(wall);
          } else if (clearance > 2.4 && sp.s - lastPierS >= 34) {
            if (!isPierClearOfLowerRoads(sp.x, sp.z)) continue;
            lastPierS = sp.s;
            const soffitY = sp.y - 1.25;
            const footY = Math.min(groundY - 0.6, -2.5);
            const colH = Math.max(1.8, soffitY - footY);

            // Wide tapered hammerhead pier cap
            const cap = new THREE.Mesh(
              new THREE.BoxGeometry(roadHalfW * 1.65, 0.95, 2.2),
              pierConcreteMat
            );
            cap.position.set(sp.x, soffitY - 0.42, sp.z);
            cap.rotation.y = yaw;
            cap.castShadow = true;
            group.add(cap);

            // Twin cylindrical columns for 4-lane viaduct stability
            for (const pSide of [-0.45, 0.45]) {
              const colX = sp.x + sp.nx * roadHalfW * pSide;
              const colZ = sp.z + sp.nz * roadHalfW * pSide;
              if (!isPierClearOfLowerRoads(colX, colZ)) continue;
              const col = new THREE.Mesh(
                new THREE.CylinderGeometry(0.75, 0.9, colH, 14),
                pierConcreteMat
              );
              col.position.set(colX, footY + colH * 0.5, colZ);
              col.castShadow = true;
              group.add(col);
            }
          }
        }
      }
    }

    // 6. American MUTCD Road Markings (Double Yellow Centerline, Divided Yellow Median Edge, White Outer Edge & 3m/9m Dashes)
    if (spec.medianWidth < 0.2) {
      // Double solid yellow centerline separating opposing traffic
      for (const sOff of [-0.16, 0.16]) {
        const yLine = createLoftedRibbon(activeSamples, sOff - 0.065, sOff + 0.065, 0.045, 0.045, 1, 0.1);
        group.add(new THREE.Mesh(yLine, yellowMarkMat));
      }
    } else {
      // Continuous yellow left-edge line flanking divided medians
      for (const side of [-1, 1]) {
        const lat = side * (spec.medianWidth * 0.5 + 0.18);
        const yEdge = createLoftedRibbon(activeSamples, lat - 0.075, lat + 0.075, 0.045, 0.045, 1, 0.1);
        group.add(new THREE.Mesh(yEdge, yellowMarkMat));
      }
    }

    // Solid white outer shoulder/edge lines along both outer road margins
    for (const side of [-1, 1]) {
      const edgeLat = side * (roadHalfW - 0.18);
      const wEdge = createLoftedRibbon(activeSamples, edgeLat - 0.07, edgeLat + 0.07, 0.045, 0.045, 1, 0.1);
      group.add(new THREE.Mesh(wEdge, whiteMarkMat));
    }

    // White dashed lane dividers (3m dash / 9m gap = 12m arc period)
    const lanesPerSide = spec.lanes / 2;
    if (lanesPerSide > 1) {
      let nextDashS = 0;
      for (let i = 1; i < activeSamples.length - 1; i++) {
        const sp = activeSamples[i];
        if (sp.s < nextDashS) continue;
        nextDashS = sp.s + 12.0; // 3m dash + 9m gap
        const yaw = Math.atan2(sp.tx, sp.tz);
        for (const side of [-1, 1]) {
          for (let l = 1; l < lanesPerSide; l++) {
            const lat = spec.medianWidth * 0.5 + l * spec.laneWidth;
            dummy.position.set(sp.x + sp.nx * side * lat, sp.y + 0.045, sp.z + sp.nz * side * lat);
            dummy.rotation.set(-Math.PI / 2, 0, yaw);
            dummy.scale.set(0.16, 3.0, 1);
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
  if (bridgePostMatrices.length > 0) {
    const instP = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), railMat, bridgePostMatrices.length);
    bridgePostMatrices.forEach((m, i) => instP.setMatrixAt(i, m));
    instP.frustumCulled = false;
    group.add(instP);
  }

  return group;
}
