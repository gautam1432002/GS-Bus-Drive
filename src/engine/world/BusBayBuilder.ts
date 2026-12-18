import * as THREE from 'three';
import { ROAD_CLASS_SPECS } from '../../store/constants';
import { BusBayDef, CustomBusStopSpec, DistrictId } from '../../types/game';
import { MaterialLibrary } from '../materials/MaterialLibrary';
import { getBusBayMarkingTexture } from '../materials/PBRTextureForge';
import { createLabelSprite } from './DistrictBuildings';
import { Terrain, getRiverCenterX } from './TerrainBuilder';
import { EDGE_MAP, WORLD_EDGES, getEdgeSpline } from './WorldGraph';

export interface BayPlacementSpec {
  id: string;
  name: string;
  edgeId: string;
  side: 1 | -1;
  tCenter: number;
  categoryHint: 'city' | 'intercity' | 'both';
  isCustom?: boolean;
}

export const BUILTIN_BAY_PLACEMENTS: BayPlacementSpec[] = [
  // Metro City Paired Directional Bays (right-hand curbside for both travel directions)
  { id: 'bay_clk_n_r', name: 'Civic Tower Northbound', edgeId: 'e_clk_n', side: 1, tCenter: 0.48, categoryHint: 'city' },
  { id: 'bay_clk_n_l', name: 'Civic Tower Southbound', edgeId: 'e_clk_n', side: -1, tCenter: 0.52, categoryHint: 'city' },
  { id: 'bay_clk_s_r', name: 'Metro Mall Southbound', edgeId: 'e_clk_s', side: 1, tCenter: 0.5, categoryHint: 'city' },
  { id: 'bay_clk_s_l', name: 'Metro Mall Northbound', edgeId: 'e_clk_s', side: -1, tCenter: 0.5, categoryHint: 'city' },
  { id: 'bay_clk_mkt_r', name: 'Old Exchange Market', edgeId: 'e_clk_mkt', side: 1, tCenter: 0.52, categoryHint: 'city' },
  { id: 'bay_clk_mkt_l', name: 'Exchange Plaza East', edgeId: 'e_clk_mkt', side: -1, tCenter: 0.48, categoryHint: 'city' },
  { id: 'bay_tech_r', name: 'Tech Innovation Campus', edgeId: 'e_tech_net', side: 1, tCenter: 0.5, categoryHint: 'city' },
  { id: 'bay_tech_l', name: 'Tech Innovation West', edgeId: 'e_tech_net', side: -1, tCenter: 0.5, categoryHint: 'city' },
  { id: 'bay_tech_riv', name: 'Science Park Avenue', edgeId: 'e_tech_riv', side: 1, tCenter: 0.5, categoryHint: 'city' },
  { id: 'bay_tech_riv_l', name: 'Science Park Northbound', edgeId: 'e_tech_riv', side: -1, tCenter: 0.5, categoryHint: 'city' },
  { id: 'bay_park_r', name: 'Central Park Lakeside', edgeId: 'e_wp_pe', side: 1, tCenter: 0.5, categoryHint: 'city' },
  { id: 'bay_park_l', name: 'Botanical Gardens Stop', edgeId: 'e_wp_pe', side: -1, tCenter: 0.5, categoryHint: 'city' },
  { id: 'bay_hosp_r', name: 'City General Hospital', edgeId: 'e_mkt_wp', side: 1, tCenter: 0.5, categoryHint: 'city' },
  { id: 'bay_hosp_l', name: 'Hospital Northbound', edgeId: 'e_mkt_wp', side: -1, tCenter: 0.5, categoryHint: 'city' },
  { id: 'bay_res_r', name: 'Oakwood Residences', edgeId: 'e_mkt_nw', side: 1, tCenter: 0.5, categoryHint: 'city' },
  { id: 'bay_res_l', name: 'Oakwood Eastbound', edgeId: 'e_mkt_nw', side: -1, tCenter: 0.5, categoryHint: 'city' },
  { id: 'bay_ind_r', name: 'Logistics Hub East', edgeId: 'e_riv_eind', side: 1, tCenter: 0.5, categoryHint: 'city' },
  { id: 'bay_ind_l', name: 'Logistics Hub West', edgeId: 'e_riv_eind', side: -1, tCenter: 0.5, categoryHint: 'city' },
  { id: 'bay_sub_r', name: 'Westfield High School', edgeId: 'e_wp_sw', side: 1, tCenter: 0.5, categoryHint: 'city' },
  { id: 'bay_sub_l', name: 'Westfield Northbound', edgeId: 'e_wp_sw', side: -1, tCenter: 0.5, categoryHint: 'city' },
  { id: 'bay_sw_sub', name: 'Suburban Belt Arcade', edgeId: 'e_sw_sc', side: 1, tCenter: 0.5, categoryHint: 'city' },

  // Paired Regional & Village Bays (both outbound & inbound right-hand curbside for Intercity Mini-Buses)
  { id: 'bay_gv_main', name: 'Greenvale Village Square', edgeId: 'e_reg_gv_nw', side: 1, tCenter: 0.72, categoryHint: 'intercity' },
  { id: 'bay_gv_main_l', name: 'Greenvale Southbound', edgeId: 'e_reg_gv_nw', side: -1, tCenter: 0.72, categoryHint: 'intercity' },
  { id: 'bay_gv_north', name: 'Greenvale North Gate', edgeId: 'e_reg_gv_tn', side: -1, tCenter: 0.74, categoryHint: 'intercity' },
  { id: 'bay_gv_north_r', name: 'Greenvale West Gate', edgeId: 'e_reg_gv_tn', side: 1, tCenter: 0.74, categoryHint: 'intercity' },
  { id: 'bay_rb_main', name: 'Riverbend Town Centre', edgeId: 'e_reg_rb_tw', side: 1, tCenter: 0.7, categoryHint: 'intercity' },
  { id: 'bay_rb_main_l', name: 'Riverbend Eastbound', edgeId: 'e_reg_rb_tw', side: -1, tCenter: 0.7, categoryHint: 'intercity' },
  { id: 'bay_hc_main', name: 'Hillcrest Lookout Stop', edgeId: 'e_reg_hc_ne', side: 1, tCenter: 0.72, categoryHint: 'intercity' },
  { id: 'bay_hc_main_l', name: 'Hillcrest Westbound', edgeId: 'e_reg_hc_ne', side: -1, tCenter: 0.72, categoryHint: 'intercity' },
  { id: 'bay_mb_main', name: 'Meadowbrook East Halt', edgeId: 'e_reg_mb_se', side: -1, tCenter: 0.72, categoryHint: 'intercity' },
  { id: 'bay_mb_main_r', name: 'Meadowbrook Town Inbound', edgeId: 'e_reg_mb_se', side: 1, tCenter: 0.72, categoryHint: 'intercity' },
  { id: 'bay_mb_south', name: 'Meadowbrook Market Halt', edgeId: 'e_reg_mb_ts', side: 1, tCenter: 0.72, categoryHint: 'intercity' },
  { id: 'bay_mb_south_l', name: 'Meadowbrook Southbound', edgeId: 'e_reg_mb_ts', side: -1, tCenter: 0.72, categoryHint: 'intercity' },
  { id: 'bay_pc_main', name: 'Pinecrest Hollow Square', edgeId: 'e_reg_pc_tn', side: 1, tCenter: 0.74, categoryHint: 'intercity' },
  { id: 'bay_pc_main_l', name: 'Pinecrest Southbound', edgeId: 'e_reg_pc_tn', side: -1, tCenter: 0.74, categoryHint: 'intercity' },
  { id: 'bay_or_main', name: 'Oakridge Crossing Center', edgeId: 'e_reg_or_ts', side: 1, tCenter: 0.74, categoryHint: 'intercity' },
  { id: 'bay_or_main_l', name: 'Oakridge Northbound', edgeId: 'e_reg_or_ts', side: -1, tCenter: 0.74, categoryHint: 'intercity' },
];

function computeBayDef(spec: BayPlacementSpec): BusBayDef {
  const edge = EDGE_MAP.get(spec.edgeId)!;
  const roadSpec = ROAD_CLASS_SPECS[edge.roadClass];
  const { curve, length } = getEdgeSpline(spec.edgeId);

  const minMarginU = Math.min(0.42, 36 / Math.max(80, length));
  const uCenter = Math.max(minMarginU, Math.min(1 - minMarginU, spec.tCenter));
  // Generous 12m entry taper + 22m standing pocket + 12m exit merge = 46m total bay span
  const halfBaySpan = 23 / Math.max(50, length);
  const uStart = Math.max(0.08, uCenter - halfBaySpan);
  const uEnd = Math.min(0.92, uCenter + halfBaySpan);

  // Sample spline orientation along travel direction (+1 = edge.from->edge.to, -1 = edge.to->edge.from)
  const travelDir = spec.side;
  const pC = curve.getPointAt(uCenter);
  const tanRaw = curve.getTangentAt(uCenter);
  const lenXZ = Math.hypot(tanRaw.x, tanRaw.z) || 1;
  const tx = (tanRaw.x / lenXZ) * travelDir;
  const tz = (tanRaw.z / lenXZ) * travelDir;
  // Right-hand curbside perpendicular for travelDir
  const rx = -tz;
  const rz = tx;

  // Outermost transit lane center & 3.6m deep recessed bay pocket completely off live traffic lane
  const roadHalfW = (roadSpec.lanes * roadSpec.laneWidth + roadSpec.medianWidth) * 0.5;
  const laneCenterOffset = roadHalfW - roadSpec.laneWidth * 0.5;
  const bayPocketOffset = roadHalfW + 1.95;

  const uEntry = travelDir > 0 ? uStart : uEnd;
  const uExit = travelDir > 0 ? uEnd : uStart;

  const sampleAt = (u: number, latOffset: number): [number, number, number] => {
    const pt = curve.getPointAt(u);
    const tg = curve.getTangentAt(u);
    const l = Math.hypot(tg.x, tg.z) || 1;
    const fX = (tg.x / l) * travelDir;
    const fZ = (tg.z / l) * travelDir;
    const rX = -fZ;
    const rZ = fX;
    return [pt.x + rX * latOffset, pt.y, pt.z + rZ * latOffset];
  };

  const entryPoint = sampleAt(uEntry, laneCenterOffset);
  const exitPoint = sampleAt(uExit, laneCenterOffset);

  const dockX = pC.x + rx * bayPocketOffset;
  const dockZ = pC.z + rz * bayPocketOffset;
  const dockYaw = Math.atan2(-tx, -tz);

  // Smooth 12m entry deceleration taper & 12m exit merge taper curves
  const entryCurve: [number, number][] = [];
  const exitCurve: [number, number][] = [];
  const uDockIn = uEntry + travelDir * (12 / length);
  const uDockOut = uExit - travelDir * (12 / length);

  for (let i = 0; i <= 6; i++) {
    const alpha = i / 6;
    const smooth = alpha * alpha * (3 - 2 * alpha);
    const u1 = THREE.MathUtils.lerp(uEntry, uDockIn, alpha);
    const pt1 = sampleAt(u1, THREE.MathUtils.lerp(laneCenterOffset, bayPocketOffset, smooth));
    entryCurve.push([pt1[0], pt1[2]]);

    const u2 = THREE.MathUtils.lerp(uDockOut, uExit, alpha);
    const pt2 = sampleAt(u2, THREE.MathUtils.lerp(bayPocketOffset, laneCenterOffset, smooth));
    exitCurve.push([pt2[0], pt2[2]]);
  }

  return {
    id: spec.id,
    name: spec.name,
    edgeId: spec.edgeId,
    side: spec.side,
    tCenter: uCenter,
    district: edge.district as DistrictId,
    categoryHint: spec.categoryHint,
    isCustom: spec.isCustom,
    entryPoint,
    entryTangent: [tx, tz],
    dockPose: { x: dockX, y: pC.y, z: dockZ, yaw: dockYaw },
    exitPoint,
    exitTangent: [tx, tz],
    entryCurve,
    exitCurve,
  };
}

export const BUS_BAYS: BusBayDef[] = BUILTIN_BAY_PLACEMENTS.map(computeBayDef);
export const BUS_BAY_MAP = new Map<string, BusBayDef>(BUS_BAYS.map((b) => [b.id, b]));

/**
 * Merges custom / repositioned stop placements with built-in bays in place so all
 * route compilers, tactical map views, and 3D builders stay synchronized.
 */
export function syncBusBays(customSpecs: CustomBusStopSpec[]): void {
  const overrideMap = new Map<string, CustomBusStopSpec>();
  const addedSpecs: CustomBusStopSpec[] = [];
  for (const cs of customSpecs) {
    if (!EDGE_MAP.has(cs.edgeId)) continue;
    if (cs.isOverrideForId) {
      overrideMap.set(cs.isOverrideForId, cs);
    } else {
      addedSpecs.push(cs);
    }
  }

  const merged: BusBayDef[] = [];
  for (const base of BUILTIN_BAY_PLACEMENTS) {
    const ov = overrideMap.get(base.id);
    if (ov) {
      merged.push(
        computeBayDef({
          id: base.id,
          name: ov.name || base.name,
          edgeId: ov.edgeId,
          side: ov.side,
          tCenter: ov.tCenter,
          categoryHint: ov.categoryHint || base.categoryHint,
          isCustom: true,
        })
      );
    } else {
      merged.push(computeBayDef(base));
    }
  }

  for (const add of addedSpecs) {
    if (merged.some((b) => b.id === add.id)) continue;
    merged.push(
      computeBayDef({
        id: add.id,
        name: add.name,
        edgeId: add.edgeId,
        side: add.side,
        tCenter: add.tCenter,
        categoryHint: add.categoryHint,
        isCustom: true,
      })
    );
  }

  BUS_BAYS.length = 0;
  BUS_BAYS.push(...merged);
  BUS_BAY_MAP.clear();
  for (const b of merged) BUS_BAY_MAP.set(b.id, b);
}

export interface RoadStopSnapResult {
  edgeId: string;
  side: 1 | -1;
  tCenter: number;
  dockPose: { x: number; y: number; z: number; yaw: number };
  district: DistrictId;
  valid: boolean;
  reason?: string;
}

export function validateBayPlacement(edgeId: string, tCenter: number): { valid: boolean; reason?: string } {
  const edge = EDGE_MAP.get(edgeId);
  if (!edge) return { valid: false, reason: 'Road edge not found.' };
  const { curve, length } = getEdgeSpline(edge.id);
  if (length < 95) {
    return { valid: false, reason: 'Road segment too short (< 95 m) to clear intersections by 35 m.' };
  }
  const distFromEnd = Math.min(tCenter, 1 - tCenter) * length;
  if (distFromEnd < 35) {
    return { valid: false, reason: 'Too close (< 35 m) to intersection.' };
  }
  const pt = curve.getPointAt(tCenter);
  if (edge.isFlyover && pt.y > 0.65) {
    return { valid: false, reason: 'Cannot place roadside stop on elevated flyover span.' };
  }
  if (edge.isBridge && Math.abs(pt.x - getRiverCenterX(pt.z)) < 64) {
    return { valid: false, reason: 'Cannot place roadside stop on river bridge span.' };
  }
  return { valid: true };
}

export function findClosestNavigableBaySnap(
  worldX: number,
  worldZ: number,
  preferredSide?: 1 | -1
): RoadStopSnapResult | null {
  let bestDistSq = Infinity;
  let bestEdgeId = '';
  let bestU = 0.5;
  let bestSide: 1 | -1 = 1;

  for (const edge of WORLD_EDGES) {
    const { samples, length } = getEdgeSpline(edge.id);
    if (length < 70) continue;
    for (let i = 1; i < samples.length - 1; i++) {
      const sp = samples[i];
      const dx = worldX - sp.x;
      const dz = worldZ - sp.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestEdgeId = edge.id;
        bestU = sp.s / Math.max(1, length);
        const dotRight = dx * sp.nx + dz * sp.nz;
        bestSide = preferredSide ?? (dotRight >= 0 ? 1 : -1);
      }
    }
  }

  if (!bestEdgeId || bestDistSq > 95 * 95) return null;
  const edge = EDGE_MAP.get(bestEdgeId)!;
  const { length } = getEdgeSpline(bestEdgeId);
  const minU = Math.min(0.45, 36 / Math.max(80, length));
  const clampedU = Math.max(minU, Math.min(1 - minU, bestU));

  const tempDef = computeBayDef({
    id: '__snap_preview',
    name: 'Snap Preview',
    edgeId: bestEdgeId,
    side: bestSide,
    tCenter: clampedU,
    categoryHint: 'both',
  });
  const check = validateBayPlacement(bestEdgeId, clampedU);
  return {
    edgeId: bestEdgeId,
    side: bestSide,
    tCenter: clampedU,
    dockPose: tempDef.dockPose,
    district: edge.district as DistrictId,
    valid: check.valid,
    reason: check.reason,
  };
}

export function findOppositeDirectionalBay(bayId: string): BusBayDef | undefined {
  const b = BUS_BAY_MAP.get(bayId);
  if (!b) return undefined;
  return BUS_BAYS.find(
    (other) =>
      other.id !== b.id &&
      other.edgeId === b.edgeId &&
      other.side === -b.side &&
      Math.abs(other.tCenter - b.tCenter) < 0.12
  );
}

export function registerBusBayTerrainGrading(): void {
  for (const bay of BUS_BAYS) {
    Terrain.addBayDisc({
      x: bay.dockPose.x,
      z: bay.dockPose.z,
      radius: 19,
      blendWidth: 20,
      targetY: bay.dockPose.y,
    });
  }
}

export function buildBusBayMeshes(): { group: THREE.Group; labels: THREE.Sprite[] } {
  const group = new THREE.Group();
  const labels: THREE.Sprite[] = [];

  const bayAsphaltMat = new THREE.MeshStandardMaterial({
    color: 0x313842,
    roughness: 0.86,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const concreteMat = MaterialLibrary.getConcreteMaterial(2, 1, 0xd4cfc4);
  const stencilMat = new THREE.MeshBasicMaterial({
    map: getBusBayMarkingTexture(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x93c5fd,
    transparent: true,
    opacity: 0.34,
    roughness: 0.1,
    metalness: 0.35,
    depthWrite: false,
  });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.7 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c5b3b, roughness: 0.78 });

  for (const bay of BUS_BAYS) {
    const bayGroup = new THREE.Group();
    bayGroup.position.set(bay.dockPose.x, bay.dockPose.y, bay.dockPose.z);
    bayGroup.rotation.y = bay.dockPose.yaw;

    // 22m standing pocket + 12m smooth curved entry/exit tapers, strictly clear of live lane
    const bayShape = new THREE.Shape();
    bayShape.moveTo(-1.85, -23);
    bayShape.bezierCurveTo(-1.85, -16, 1.95, -14.5, 1.95, -11);
    bayShape.lineTo(1.95, 11);
    bayShape.bezierCurveTo(1.95, 14.5, -1.85, 16, -1.85, 23);
    bayShape.closePath();

    const bayGeo = new THREE.ExtrudeGeometry(bayShape, { depth: 0.02, bevelEnabled: false, curveSegments: 10 });
    bayGeo.rotateX(Math.PI / 2);
    const pocket = new THREE.Mesh(bayGeo, bayAsphaltMat);
    pocket.position.set(0, 0.015, 0);
    pocket.receiveShadow = true;
    bayGroup.add(pocket);

    // "BUS BAY" pavement stencil cleanly at +0.045m
    const stencil = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 13.5), stencilMat);
    stencil.rotation.x = -Math.PI / 2;
    stencil.rotation.z = Math.PI / 2;
    stencil.position.set(0, 0.045, 0);
    bayGroup.add(stencil);

    // Tactile yellow kerb & raised 22m shelter platform (deep foundation skirt anchors into earth)
    const kerb = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.38, 22), accentMat);
    kerb.position.set(2.05, 0.03, 0);
    bayGroup.add(kerb);

    const platform = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.48, 22), concreteMat);
    platform.position.set(3.65, -0.06, 0);
    platform.receiveShadow = true;
    bayGroup.add(platform);

    // Modern Glass & Steel Shelter facing the road
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.14, 5.8), steelMat);
    roof.position.set(3.4, 3.25, 0);
    roof.castShadow = true;
    bayGroup.add(roof);

    const backGlass = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.3, 5.2), glassMat);
    backGlass.position.set(4.45, 1.95, 0);
    bayGroup.add(backGlass);

    [-2.6, 2.6].forEach((pz) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.15, 0.12), steelMat);
      post.position.set(4.45, 1.65, pz);
      bayGroup.add(post);
    });

    const bench = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.1, 3.0), woodMat);
    bench.position.set(3.95, 0.72, 0);
    bayGroup.add(bench);

    // Illuminated Bus Stop Totem
    const totemPole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.5, 8), steelMat);
    totemPole.position.set(2.5, 1.75, -5.2);
    const totemSign = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.72, 0.65),
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: new THREE.Color(0xf59e0b),
        emissiveIntensity: 1.4,
        toneMapped: false,
      })
    );
    totemSign.position.set(2.5, 3.2, -5.2);
    bayGroup.add(totemPole, totemSign);

    const lbl = createLabelSprite(bay.name, 7.5, '#f8fafc', '#0f172a');
    lbl.position.set(bay.dockPose.x, bay.dockPose.y + 4.8, bay.dockPose.z);
    group.add(lbl);
    labels.push(lbl);

    group.add(bayGroup);
  }

  return { group, labels };
}
