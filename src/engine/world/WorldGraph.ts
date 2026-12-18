import * as THREE from 'three';
import { ROAD_CLASS_SPECS } from '../../store/constants';
import { DistrictId, RoadClass, WorldEdge, WorldNode } from '../../types/game';
import { Terrain, getRiverCenterX } from './TerrainBuilder';

export interface NodeWithElev extends WorldNode {
  y: number;
}

export const WORLD_NODES: NodeWithElev[] = [
  // 4 Iconic Grand Dynamic Squares
  { id: 'sq_clock', name: 'Central Clock Plaza', x: 0, z: 0, y: 0, kind: 'square', district: 'downtown', squareRadius: 32, squareTheme: 'clock' },
  { id: 'sq_tech', name: 'Tech Metro Square', x: 320, z: -240, y: 0, kind: 'square', district: 'tech', squareRadius: 28, squareTheme: 'arch' },
  { id: 'sq_river', name: 'Riverside Fountain Chowk', x: 250, z: 150, y: 0, kind: 'square', district: 'waterfront', squareRadius: 30, squareTheme: 'fountain' },
  { id: 'sq_market', name: 'Commercial Grand Circle', x: -290, z: -190, y: 0, kind: 'square', district: 'commercial', squareRadius: 28, squareTheme: 'spire' },

  // 7 Major Arterial Signalized Junctions
  { id: 'sig_north_core', name: 'North Civic Junction', x: 0, z: -330, y: 0, kind: 'signal', district: 'downtown' },
  { id: 'sig_south_core', name: 'South Metro Crossing', x: 0, z: 310, y: 0, kind: 'signal', district: 'commercial' },
  { id: 'sig_west_park', name: 'Lakeside Avenue Junction', x: -340, z: 150, y: 0, kind: 'signal', district: 'waterfront' },
  { id: 'sig_east_ind', name: 'Logistics Park Signal', x: 520, z: 150, y: 0, kind: 'signal', district: 'industrial' },
  { id: 'sig_ne_tech', name: 'Innovation East Gate', x: 540, z: -240, y: 0, kind: 'signal', district: 'tech' },
  { id: 'sig_nw_res', name: 'Oakwood Boulevard', x: -540, z: -220, y: 0, kind: 'signal', district: 'residential' },
  { id: 'sig_sw_sub', name: 'Westfield Crossing', x: -450, z: 420, y: 0, kind: 'signal', district: 'suburban' },

  // 4 Enlarged American Bus Terminals (City Gateways with generous clearance)
  { id: 'term_north', name: 'North Gateway Transit Center', x: 20, z: -760, y: 0, kind: 'terminal', district: 'tech', terminalId: 'north' },
  { id: 'term_west', name: 'West Metro Transit Hub', x: -820, z: -30, y: 0, kind: 'terminal', district: 'residential', terminalId: 'west' },
  { id: 'term_south', name: 'South Regional Transit Center', x: -90, z: 750, y: 0, kind: 'terminal', district: 'commercial', terminalId: 'south' },
  { id: 'term_east', name: 'East Bypass Transit Hub', x: 830, z: -30, y: 0, kind: 'terminal', district: 'industrial', terminalId: 'east' },

  // Unsignalized Local & Ring Bypass Interchanges
  { id: 'bp_nw', name: 'NW Ring Interchange', x: -760, z: -640, y: 0, kind: 'unsignalized', district: 'suburban' },
  { id: 'bp_ne', name: 'NE Ring Interchange', x: 760, z: -640, y: 0, kind: 'unsignalized', district: 'tech' },
  { id: 'bp_se', name: 'SE Ring Interchange', x: 760, z: 640, y: 0, kind: 'unsignalized', district: 'industrial' },
  { id: 'bp_sw', name: 'SW Ring Interchange', x: -760, z: 640, y: 0, kind: 'unsignalized', district: 'suburban' },
  { id: 'loc_park_e', name: 'Park East Promenade', x: -110, z: 150, y: 0, kind: 'unsignalized', district: 'waterfront' },
  { id: 'loc_res_w', name: 'Maple Grove Street', x: -540, z: 40, y: 0, kind: 'unsignalized', district: 'residential' },
  { id: 'loc_ind_s', name: 'Foundry Road', x: 420, z: 420, y: 0, kind: 'unsignalized', district: 'industrial' },
  { id: 'loc_com_n', name: 'Old Market Lane', x: -290, z: -430, y: 0, kind: 'unsignalized', district: 'commercial' },

  // 6 Outlying Towns & Rural Settlements across the 5.4 km Countryside
  { id: 'vil_greenvale', name: 'Greenvale Village', x: -1580, z: -1380, y: 7.5, kind: 'village', district: 'greenvale' },
  { id: 'vil_riverbend', name: 'Riverbend Town', x: -1740, z: 320, y: 5.5, kind: 'village', district: 'riverbend' },
  { id: 'vil_hillcrest', name: 'Hillcrest Settlement', x: 1560, z: -1120, y: 11.5, kind: 'village', district: 'hillcrest' },
  { id: 'vil_meadowbrook', name: 'Meadowbrook Market', x: 1480, z: 1340, y: 6.5, kind: 'village', district: 'meadowbrook' },
  { id: 'vil_pinecrest', name: 'Pinecrest Hollow', x: -360, z: -1720, y: 9.0, kind: 'village', district: 'pinecrest' },
  { id: 'vil_oakridge', name: 'Oakridge Crossing', x: 340, z: 1700, y: 6.0, kind: 'village', district: 'oakridge' },
];

export const NODE_MAP = new Map<string, NodeWithElev>(WORLD_NODES.map((n) => [n.id, n]));

function makeEdge(
  id: string,
  from: string,
  to: string,
  roadClass: RoadClass,
  district: DistrictId,
  mids: [number, number][] = [],
  opts: { isBridge?: boolean; isFlyover?: boolean; flyoverHeight?: number } = {}
): WorldEdge {
  const a = NODE_MAP.get(from)!;
  const b = NODE_MAP.get(to)!;
  const spec = ROAD_CLASS_SPECS[roadClass];
  return {
    id,
    from,
    to,
    roadClass,
    lanes: spec.lanes,
    laneWidth: spec.laneWidth,
    medianWidth: spec.medianWidth,
    speedLimit: spec.speedLimit,
    controlPoints: [[a.x, a.z], ...mids, [b.x, b.z]],
    hasSidewalk: spec.sidewalk > 0,
    isBridge: opts.isBridge,
    isFlyover: opts.isFlyover,
    flyoverHeight: opts.flyoverHeight,
    district,
  };
}

export const WORLD_EDGES: WorldEdge[] = [
  // Primary 6-Lane Downtown & Grand Square Boulevards
  makeEdge('e_clk_n', 'sq_clock', 'sig_north_core', 'boulevard6', 'downtown', [[12, -165]]),
  makeEdge('e_clk_s', 'sq_clock', 'sig_south_core', 'boulevard6', 'downtown', [[-10, 155]]),
  makeEdge('e_clk_mkt', 'sq_clock', 'sq_market', 'boulevard6', 'commercial', [[-155, -80]]),
  makeEdge('e_clk_tech', 'sq_clock', 'sq_tech', 'boulevard6', 'tech', [[165, -105]], { isBridge: true }),
  makeEdge('e_clk_riv', 'sq_clock', 'sq_river', 'boulevard6', 'waterfront', [[125, 70]], { isBridge: true }),

  // 4-Lane Arterials & 2-Lane Collectors
  makeEdge('e_ncore_tn', 'sig_north_core', 'term_north', 'arterial4', 'downtown', [[10, -500]]),
  makeEdge('e_ncore_tech', 'sig_north_core', 'sq_tech', 'arterial4', 'tech', [[160, -310]], { isBridge: true }),
  makeEdge('e_ncore_com', 'sig_north_core', 'loc_com_n', 'collector2', 'commercial'),
  makeEdge('e_com_mkt', 'loc_com_n', 'sq_market', 'collector2', 'commercial'),
  makeEdge('e_mkt_nw', 'sq_market', 'sig_nw_res', 'arterial4', 'residential'),
  makeEdge('e_nw_tw', 'sig_nw_res', 'term_west', 'arterial4', 'residential', [[-650, -135]]),
  makeEdge('e_nw_bp', 'sig_nw_res', 'bp_nw', 'collector2', 'suburban'),
  makeEdge('e_mkt_wp', 'sq_market', 'sig_west_park', 'arterial4', 'waterfront', [[-330, -15]]),
  makeEdge('e_wp_pe', 'sig_west_park', 'loc_park_e', 'arterial4', 'waterfront', [[-220, 125]]),
  makeEdge('e_pe_riv', 'loc_park_e', 'sq_river', 'arterial4', 'waterfront', [[70, 165]], { isBridge: true }),
  makeEdge('e_pe_sc', 'loc_park_e', 'sig_south_core', 'collector2', 'waterfront'),
  makeEdge('e_sc_ts', 'sig_south_core', 'term_south', 'arterial4', 'commercial', [[-45, 485]]),
  makeEdge('e_wp_sw', 'sig_west_park', 'sig_sw_sub', 'arterial4', 'suburban', [[-410, 290]]),
  makeEdge('e_sw_sc', 'sig_sw_sub', 'sig_south_core', 'collector2', 'suburban', [[-225, 395]]),
  makeEdge('e_sw_bpsw', 'sig_sw_sub', 'bp_sw', 'collector2', 'suburban'),
  makeEdge('e_tech_net', 'sq_tech', 'sig_ne_tech', 'arterial4', 'tech'),
  makeEdge('e_tech_riv', 'sq_tech', 'sq_river', 'arterial4', 'tech', [[310, -45]]),
  makeEdge('e_riv_eind', 'sq_river', 'sig_east_ind', 'arterial4', 'industrial'),
  makeEdge('e_net_te', 'sig_ne_tech', 'term_east', 'arterial4', 'tech', [[645, -140]]),
  makeEdge('e_eind_te', 'sig_east_ind', 'term_east', 'arterial4', 'industrial', [[645, 65]]),
  makeEdge('e_eind_inds', 'sig_east_ind', 'loc_ind_s', 'collector2', 'industrial'),
  makeEdge('e_inds_sc', 'loc_ind_s', 'sig_south_core', 'collector2', 'industrial', [[210, 390]], { isBridge: true }),
  makeEdge('e_inds_bpse', 'loc_ind_s', 'bp_se', 'collector2', 'industrial'),
  makeEdge('e_wp_resw', 'sig_west_park', 'loc_res_w', 'collector2', 'residential', [[-450, 100]]),
  makeEdge('e_resw_nw', 'loc_res_w', 'sig_nw_res', 'collector2', 'residential'),
  makeEdge('e_resw_tw', 'loc_res_w', 'term_west', 'collector2', 'residential'),

  // 4-Lane Perimeter Ring Bypass Expressway & Slip Connections
  makeEdge('e_ring_nw_tn', 'bp_nw', 'term_north', 'highway4', 'suburban', [[-410, -730]]),
  makeEdge('e_ring_tn_ne', 'term_north', 'bp_ne', 'highway4', 'tech', [[420, -730]], { isBridge: true }),
  makeEdge('e_ring_ne_te', 'bp_ne', 'term_east', 'highway4', 'tech', [[835, -350]]),
  makeEdge('e_ring_te_se', 'term_east', 'bp_se', 'highway4', 'industrial', [[835, 330]]),
  makeEdge('e_ring_se_ts', 'bp_se', 'term_south', 'highway4', 'industrial', [[360, 740]], { isBridge: true }),
  makeEdge('e_ring_ts_sw', 'term_south', 'bp_sw', 'highway4', 'suburban', [[-450, 735]]),
  makeEdge('e_ring_sw_tw', 'bp_sw', 'term_west', 'highway4', 'suburban', [[-835, 320]]),
  makeEdge('e_ring_tw_nw', 'term_west', 'bp_nw', 'highway4', 'residential', [[-835, -350]]),

  // 3 Grade-Separated Elevated Highway Flyovers (7.5m deck clearance over crossing arterials & river)
  makeEdge('e_fly_nw_ne', 'bp_nw', 'bp_ne', 'highway4', 'tech', [[0, -610]], {
    isFlyover: true,
    flyoverHeight: 7.6,
  }),
  makeEdge('e_fly_sw_se', 'bp_sw', 'bp_se', 'highway4', 'industrial', [[-20, 540]], {
    isFlyover: true,
    flyoverHeight: 7.6,
  }),
  makeEdge('e_fly_tech_ind', 'sig_ne_tech', 'sig_east_ind', 'highway4', 'industrial', [[648, -32]], {
    isFlyover: true,
    flyoverHeight: 7.4,
  }),

  // Winding Regional Highways to the 6 Outlying Towns & Settlements (5.4 km Horizon Network)
  makeEdge('e_reg_gv_nw', 'bp_nw', 'vil_greenvale', 'rural2', 'greenvale', [[-1060, -900], [-1340, -1140]]),
  makeEdge('e_reg_gv_tn', 'term_north', 'vil_greenvale', 'rural2', 'greenvale', [[-340, -840], [-960, -1210]]),
  makeEdge('e_reg_rb_tw', 'term_west', 'vil_riverbend', 'rural2', 'riverbend', [[-1140, 80], [-1460, 220]]),
  makeEdge('e_reg_gv_rb', 'vil_greenvale', 'vil_riverbend', 'rural2', 'riverbend', [[-1780, -760], [-1820, -190]]),
  makeEdge('e_reg_hc_ne', 'bp_ne', 'vil_hillcrest', 'rural2', 'hillcrest', [[1060, -780], [1340, -960]]),
  makeEdge('e_reg_hc_te', 'term_east', 'vil_hillcrest', 'rural2', 'hillcrest', [[1160, -320], [1420, -720]]),
  makeEdge('e_reg_mb_se', 'bp_se', 'vil_meadowbrook', 'rural2', 'meadowbrook', [[1050, 860], [1290, 1140]]),
  makeEdge('e_reg_mb_ts', 'term_south', 'vil_meadowbrook', 'rural2', 'meadowbrook', [[360, 1080], [920, 1260]], {
    isBridge: true,
  }),
  makeEdge('e_reg_pc_tn', 'term_north', 'vil_pinecrest', 'rural2', 'pinecrest', [[-60, -1120], [-220, -1450]]),
  makeEdge('e_reg_pc_gv', 'vil_pinecrest', 'vil_greenvale', 'rural2', 'pinecrest', [[-880, -1680], [-1280, -1540]]),
  makeEdge('e_reg_pc_hc', 'vil_pinecrest', 'vil_hillcrest', 'rural2', 'hillcrest', [[480, -1620], [1120, -1380]], {
    isBridge: true,
  }),
  makeEdge('e_reg_or_ts', 'term_south', 'vil_oakridge', 'rural2', 'oakridge', [[40, 1160], [190, 1460]], {
    isBridge: true,
  }),
  makeEdge('e_reg_or_mb', 'vil_oakridge', 'vil_meadowbrook', 'rural2', 'meadowbrook', [[760, 1660], [1180, 1520]]),
  makeEdge('e_reg_or_rb', 'vil_oakridge', 'vil_riverbend', 'rural2', 'riverbend', [[-560, 1560], [-1380, 1040]]),
];

export const EDGE_MAP = new Map<string, WorldEdge>(WORLD_EDGES.map((e) => [e.id, e]));

export interface EdgeSplineSample {
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  nx: number; // right-hand perpendicular in XZ: (-tz, tx)
  nz: number;
  s: number; // arc length from start
}

const EDGE_CURVES_CACHE = new Map<string, { curve: THREE.CatmullRomCurve3; length: number; samples: EdgeSplineSample[] }>();

/**
 * Computes exact road elevation along a 2D XZ curve sample, smoothly ramping river bridges
 * to +5.0m deck height and elevated highway flyovers to +7.5m grade-separated clearance.
 */
function computeSplinePointElevation(
  edge: WorldEdge,
  nodeA: NodeWithElev,
  nodeB: NodeWithElev,
  x: number,
  z: number,
  u: number
): number {
  const smoothT = u * u * (3 - 2 * u);
  let y = THREE.MathUtils.lerp(nodeA.y, nodeB.y, smoothT);

  if (edge.isBridge) {
    const riverDx = Math.abs(x - getRiverCenterX(z));
    if (riverDx < 96) {
      // Smooth <= 5.2% bank approach ramps (96m..36m) rising cleanly to +5.0m deck above -1.6m water
      const lift = THREE.MathUtils.smoothstep(96 - riverDx, 0, 60) * 5.0;
      y = Math.max(y, lift);
    }
  }

  if (edge.isFlyover) {
    const targetH = edge.flyoverHeight ?? 7.5;
    const up = THREE.MathUtils.smoothstep(u, 0.08, 0.3);
    const dn = 1 - THREE.MathUtils.smoothstep(u, 0.7, 0.92);
    y += Math.min(up, dn) * targetH;
  }

  return y;
}

/**
 * Generates smooth 3D spline samples for an edge with accurate bridge & flyover vertical curves.
 */
export function getEdgeSpline(edgeId: string): {
  curve: THREE.CatmullRomCurve3;
  length: number;
  samples: EdgeSplineSample[];
} {
  const cached = EDGE_CURVES_CACHE.get(edgeId);
  if (cached) return cached;

  const edge = EDGE_MAP.get(edgeId)!;
  const nodeA = NODE_MAP.get(edge.from)!;
  const nodeB = NODE_MAP.get(edge.to)!;

  // Stage 1: fit flat XZ spline first so arc-parameter u & river proximity are sampled densely
  const flatPts = edge.controlPoints.map(([px, pz]) => new THREE.Vector3(px, 0, pz));
  const xzCurve = new THREE.CatmullRomCurve3(flatPts, false, 'catmullrom', 0.35);
  const xzLen = xzCurve.getLength();
  const ctrlSteps = Math.max(24, Math.ceil(xzLen / 18));

  const pts3: THREE.Vector3[] = [];
  for (let i = 0; i <= ctrlSteps; i++) {
    const u = i / ctrlSteps;
    const p = xzCurve.getPointAt(u);
    const y = computeSplinePointElevation(edge, nodeA, nodeB, p.x, p.z, u);
    pts3.push(new THREE.Vector3(p.x, y, p.z));
  }

  const curve = new THREE.CatmullRomCurve3(pts3, false, 'catmullrom', 0.35);
  const length = curve.getLength();
  const count = Math.max(28, Math.ceil(length / 8));
  const samples: EdgeSplineSample[] = [];

  for (let i = 0; i <= count; i++) {
    const u = i / count;
    const p = curve.getPointAt(u);
    const tan = curve.getTangentAt(u);
    const lenXZ = Math.hypot(tan.x, tan.z) || 1;
    const tx = tan.x / lenXZ;
    const tz = tan.z / lenXZ;
    samples.push({
      x: p.x,
      y: p.y,
      z: p.z,
      tx,
      tz,
      nx: -tz, // right-hand lateral vector when facing (tx, tz)
      nz: tx,
      s: u * length,
    });
  }

  const res = { curve, length, samples };
  EDGE_CURVES_CACHE.set(edgeId, res);
  return res;
}

// Spatial index for fast O(1) multi-level driveable surface Y queries (ground + bridges + flyovers)
interface SurfaceSeg {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  halfWidth: number;
}
interface SurfaceDisc {
  x: number;
  y: number;
  z: number;
  radius: number;
}
const SURFACE_CELL = 100;
const surfaceSegGrid = new Map<string, SurfaceSeg[]>();
const surfaceDiscGrid = new Map<string, SurfaceDisc[]>();

function addSurfaceSeg(seg: SurfaceSeg) {
  const minX = Math.floor((Math.min(seg.ax, seg.bx) - seg.halfWidth) / SURFACE_CELL);
  const maxX = Math.floor((Math.max(seg.ax, seg.bx) + seg.halfWidth) / SURFACE_CELL);
  const minZ = Math.floor((Math.min(seg.az, seg.bz) - seg.halfWidth) / SURFACE_CELL);
  const maxZ = Math.floor((Math.max(seg.az, seg.bz) + seg.halfWidth) / SURFACE_CELL);
  for (let cx = minX; cx <= maxX; cx++) {
    for (let cz = minZ; cz <= maxZ; cz++) {
      const k = `${cx},${cz}`;
      let list = surfaceSegGrid.get(k);
      if (!list) {
        list = [];
        surfaceSegGrid.set(k, list);
      }
      list.push(seg);
    }
  }
}

function addSurfaceDisc(disc: SurfaceDisc) {
  const minX = Math.floor((disc.x - disc.radius) / SURFACE_CELL);
  const maxX = Math.floor((disc.x + disc.radius) / SURFACE_CELL);
  const minZ = Math.floor((disc.z - disc.radius) / SURFACE_CELL);
  const maxZ = Math.floor((disc.z + disc.radius) / SURFACE_CELL);
  for (let cx = minX; cx <= maxX; cx++) {
    for (let cz = minZ; cz <= maxZ; cz++) {
      const k = `${cx},${cz}`;
      let list = surfaceDiscGrid.get(k);
      if (!list) {
        list = [];
        surfaceDiscGrid.set(k, list);
      }
      list.push(disc);
    }
  }
}

/**
 * Authoritative O(1) surface elevation lookup across ground roads, intersections,
 * river bridges, and grade-separated flyovers. Uses `preferredY` to stay on the
 * current deck when driving over or under a flyover.
 */
export function getDriveSurfaceHeight(x: number, z: number, preferredY?: number): number {
  const k = `${Math.floor(x / SURFACE_CELL)},${Math.floor(z / SURFACE_CELL)}`;
  const candidates: { y: number; dist: number }[] = [];

  const discs = surfaceDiscGrid.get(k);
  if (discs) {
    for (let i = 0; i < discs.length; i++) {
      const d = discs[i];
      const dist = Math.hypot(x - d.x, z - d.z);
      if (dist <= d.radius) {
        candidates.push({ y: d.y, dist });
      }
    }
  }

  const segs = surfaceSegGrid.get(k);
  if (segs) {
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const abx = s.bx - s.ax;
      const abz = s.bz - s.az;
      const lenSq = abx * abx + abz * abz;
      const t = lenSq > 0.001 ? Math.max(0, Math.min(1, ((x - s.ax) * abx + (z - s.az) * abz) / lenSq)) : 0;
      const px = s.ax + abx * t;
      const pz = s.az + abz * t;
      const dist = Math.hypot(x - px, z - pz);
      if (dist <= s.halfWidth) {
        candidates.push({ y: THREE.MathUtils.lerp(s.ay, s.by, t), dist });
      }
    }
  }

  if (candidates.length === 0) {
    return Terrain.getTerrainHeight(x, z);
  }

  if (preferredY !== undefined) {
    let best = candidates[0];
    let bestScore = Math.abs(best.y - preferredY) * 6 + best.dist * 0.15;
    for (let i = 1; i < candidates.length; i++) {
      const sc = Math.abs(candidates[i].y - preferredY) * 6 + candidates[i].dist * 0.15;
      if (sc < bestScore) {
        bestScore = sc;
        best = candidates[i];
      }
    }
    return best.y;
  }

  // Without preferredY, choose ground/lowest road surface
  let best = candidates[0];
  for (let i = 1; i < candidates.length; i++) {
    if (candidates[i].y < best.y) best = candidates[i];
  }
  return best.y;
}

/**
 * Registers smooth terrain flattening capsules & discs under all world nodes, terminals & ground roads,
 * plus builds the O(1) drive surface index for vehicles.
 */
export function registerWorldTerrainGrading(): void {
  Terrain.resetGrading();
  EDGE_CURVES_CACHE.clear();
  surfaceSegGrid.clear();
  surfaceDiscGrid.clear();

  for (const node of WORLD_NODES) {
    const rad =
      node.kind === 'square'
        ? (node.squareRadius || 30) + 10
        : node.kind === 'terminal'
        ? 78
        : node.kind === 'village'
        ? 42
        : 26;
    Terrain.addDisc({
      x: node.x,
      z: node.z,
      radius: rad,
      blendWidth: node.kind === 'village' ? 42 : 24,
      targetY: node.y,
    });
    addSurfaceDisc({
      x: node.x,
      y: node.y,
      z: node.z,
      radius: node.kind === 'terminal' ? 68 : node.kind === 'square' ? (node.squareRadius || 28) + 4 : 24,
    });

    // Also add enlarged American Terminal offset apron surface disc (plazas sit 68m outside node)
    if (node.kind === 'terminal') {
      const offX = node.id === 'term_west' ? -68 : node.id === 'term_east' ? 68 : 0;
      const offZ = node.id === 'term_north' ? -68 : node.id === 'term_south' ? 68 : 0;
      Terrain.addDisc({
        x: node.x + offX,
        z: node.z + offZ,
        radius: 68,
        blendWidth: 28,
        targetY: node.y,
      });
      addSurfaceDisc({
        x: node.x + offX,
        y: node.y,
        z: node.z + offZ,
        radius: 64,
      });
    }
  }

  for (const edge of WORLD_EDGES) {
    const { samples } = getEdgeSpline(edge.id);
    const spec = ROAD_CLASS_SPECS[edge.roadClass];
    const roadHalfW = (spec.lanes * spec.laneWidth + spec.medianWidth) * 0.5;
    const gradeHalfW = roadHalfW + spec.sidewalk + 8.5;

    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];

      // Always register drivable deck segment (including elevated flyover & bridge spans)
      addSurfaceSeg({
        ax: a.x,
        ay: a.y,
        az: a.z,
        bx: b.x,
        by: b.y,
        bz: b.z,
        halfWidth: roadHalfW + 4.8,
      });

      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      const my = (a.y + b.y) * 0.5;

      // Skip terrain flattening under river bridge spans or elevated flyover spans (> 1.4m above grade)
      if (edge.isBridge && Math.abs(mx - getRiverCenterX(mz)) < 54) continue;
      if (edge.isFlyover && my > 1.4) continue;

      Terrain.addCapsule({
        ax: a.x,
        az: a.z,
        bx: b.x,
        bz: b.z,
        halfWidth: gradeHalfW,
        blendWidth: 24,
        targetY: my,
      });
    }
  }
}

export function findEdgeBetween(nodeA: string, nodeB: string): { edge: WorldEdge; forward: boolean } | null {
  for (const e of WORLD_EDGES) {
    if (e.from === nodeA && e.to === nodeB) return { edge: e, forward: true };
    if (e.to === nodeA && e.from === nodeB) return { edge: e, forward: false };
  }
  return null;
}

/**
 * Shortest-path Dijkstra on the road graph (auto-computes routes in Command Centre).
 */
export function findGraphPath(
  startNodeId: string,
  endNodeId: string,
  allowedClasses?: Set<RoadClass>
): { nodeIds: string[]; distanceMeters: number } | null {
  if (startNodeId === endNodeId) return { nodeIds: [startNodeId], distanceMeters: 0 };

  const dist = new Map<string, number>();
  const prev = new Map<string, string>();
  const unvisited = new Set<string>(WORLD_NODES.map((n) => n.id));

  WORLD_NODES.forEach((n) => dist.set(n.id, Infinity));
  dist.set(startNodeId, 0);

  while (unvisited.size > 0) {
    let curr: string | null = null;
    let bestD = Infinity;
    for (const id of unvisited) {
      const d = dist.get(id) ?? Infinity;
      if (d < bestD) {
        bestD = d;
        curr = id;
      }
    }
    if (!curr || bestD === Infinity) break;
    if (curr === endNodeId) break;
    unvisited.delete(curr);

    for (const edge of WORLD_EDGES) {
      if (allowedClasses && !allowedClasses.has(edge.roadClass)) continue;
      let neighbor: string | null = null;
      if (edge.from === curr) neighbor = edge.to;
      else if (edge.to === curr) neighbor = edge.from;
      if (!neighbor || !unvisited.has(neighbor)) continue;

      const edgeLen = getEdgeSpline(edge.id).length;
      const alt = bestD + edgeLen;
      if (alt < (dist.get(neighbor) ?? Infinity)) {
        dist.set(neighbor, alt);
        prev.set(neighbor, curr);
      }
    }
  }

  const endDist = dist.get(endNodeId) ?? Infinity;
  if (endDist === Infinity) return null;

  const nodeIds: string[] = [];
  let trace: string | undefined = endNodeId;
  while (trace) {
    nodeIds.unshift(trace);
    trace = prev.get(trace);
  }
  return { nodeIds, distanceMeters: Math.round(endDist) };
}
