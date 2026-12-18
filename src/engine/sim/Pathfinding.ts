import * as THREE from 'three';
import { ROAD_CLASS_SPECS } from '../../store/constants';
import { BusBayDef, RouteDef, RouteStopRef } from '../../types/game';
import { BUS_BAYS, BUS_BAY_MAP, findOppositeDirectionalBay } from '../world/BusBayBuilder';
import { NODE_MAP, findEdgeBetween, getEdgeSpline } from '../world/WorldGraph';

export interface RouteWaypoint {
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  s: number; // cumulative arc length (m)
  nodeId?: string;
}

export interface DirectedStopTarget {
  stopIndex: number;
  stop: RouteStopRef;
  mainRoadS: number;
  entryS: number;
  exitS: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  tx: number;
  tz: number;
  isBay: boolean;
  isTerminal: boolean;
  haltSeconds?: number;
  bayDef?: BusBayDef;
}

export interface DirectedLanePath {
  waypoints: RouteWaypoint[];
  totalLength: number;
  stopArcPositions: DirectedStopTarget[];
}

export interface CompiledRouteTrajectory {
  outbound: DirectedLanePath;
  inbound: DirectedLanePath;
}

export interface TrajectorySample {
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  curvature: number;
}

const ROUTE_TRAJECTORY_CACHE = new Map<string, CompiledRouteTrajectory>();

export function clearRouteTrajectoryCache(): void {
  ROUTE_TRAJECTORY_CACHE.clear();
}

function getRouteCacheKey(route: RouteDef): string {
  const stopSig = route.stops
    .map((s) => `${s.kind}:${s.id}:${s.nodeId}:${s.enabled !== false ? '1' : '0'}:${s.haltSeconds ?? ''}`)
    .join('|');
  return `${route.id}::${route.category}::${route.directionMode || 'bidirectional'}::${route.fromTerminalId}->${route.toTerminalId}::${route.nodePath.join(',')}::${stopSig}`;
}

/**
 * Projects a world point (px, pz) forward along `waypoints` starting at `minS`,
 * preferring segments aligned with the bay's/stop's direction when provided.
 */
function projectStopOntoWaypoints(
  waypoints: RouteWaypoint[],
  px: number,
  pz: number,
  minS: number,
  preferredTx?: number,
  preferredTz?: number
): { s: number; tx: number; tz: number; y: number } | null {
  if (waypoints.length < 2) return null;

  let bestScore = Infinity;
  let bestS = minS;
  let bestTx = waypoints[0].tx;
  let bestTz = waypoints[0].tz;
  let bestY = waypoints[0].y;

  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    if (b.s < minS) continue;

    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const abLenSq = abx * abx + abz * abz;
    if (abLenSq < 1e-4) continue;

    const apx = px - a.x;
    const apz = pz - a.z;
    const t = Math.max(0, Math.min(1, (apx * abx + apz * abz) / abLenSq));
    const projS = a.s + t * (b.s - a.s);
    if (projS < minS) continue;

    const cx = a.x + abx * t;
    const cz = a.z + abz * t;
    const distSq = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);

    const segLen = Math.sqrt(abLenSq);
    const segTx = abx / segLen;
    const segTz = abz / segLen;

    let penalty = 0;
    if (preferredTx !== undefined && preferredTz !== undefined) {
      const dot = segTx * preferredTx + segTz * preferredTz;
      if (dot < 0.25) penalty += 10000;
    }

    const score = distSq + penalty;
    if (score < bestScore) {
      bestScore = score;
      bestS = projS;
      bestTx = segTx;
      bestTz = segTz;
      bestY = THREE.MathUtils.lerp(a.y, b.y, t);
    }
  }

  if (bestScore === Infinity) return null;
  return { s: bestS, tx: bestTx, tz: bestTz, y: bestY };
}

/**
 * Builds ONLY the clean, continuous right-hand main road lane polyline.
 * Zero bus-bay detours and zero terminal turnaround loop injections.
 */
function buildDirectedLeg(
  nodeIds: string[],
  stops: RouteStopRef[]
): DirectedLanePath {
  if (!nodeIds || nodeIds.length < 2) {
    return { waypoints: [], totalLength: 0, stopArcPositions: [] };
  }

  const rawPoints: {
    x: number;
    y: number;
    z: number;
    nodeId?: string;
  }[] = [];

  for (let idx = 0; idx < nodeIds.length - 1; idx++) {
    const aId = nodeIds[idx];
    const bId = nodeIds[idx + 1];
    const pair = findEdgeBetween(aId, bId);
    if (!pair) continue;

    const { edge, forward } = pair;
    const spec = ROAD_CLASS_SPECS[edge.roadClass];
    const { samples, length } = getEdgeSpline(edge.id);
    const nodeA = NODE_MAP.get(aId)!;
    const nodeB = NODE_MAP.get(bId)!;

    // Right-hand transit lane offset matches BusBayBuilder & RoadMeshBuilder
    const roadHalfW = (spec.lanes * spec.laneWidth + spec.medianWidth) * 0.5;
    const laneOffset = roadHalfW - spec.laneWidth * 0.5;

    const trimStart =
      idx === 0
        ? 6
        : nodeA.kind === 'square'
        ? (nodeA.squareRadius || 28) - 2
        : 10;
    const trimEnd =
      idx === nodeIds.length - 2
        ? 6
        : nodeB.kind === 'square'
        ? (nodeB.squareRadius || 28) - 2
        : 10;

    if (forward) {
      for (let i = 0; i < samples.length; i++) {
        const sp = samples[i];
        if (sp.s < trimStart || sp.s > length - trimEnd) continue;
        rawPoints.push({
          x: sp.x + sp.nx * laneOffset,
          y: sp.y,
          z: sp.z + sp.nz * laneOffset,
        });
      }
    } else {
      for (let i = samples.length - 1; i >= 0; i--) {
        const sp = samples[i];
        const sFromA = length - sp.s;
        if (sFromA < trimStart || sFromA > length - trimEnd) continue;
        // Reverse direction: right-hand normal becomes -sp.nx, -sp.nz
        rawPoints.push({
          x: sp.x - sp.nx * laneOffset,
          y: sp.y,
          z: sp.z - sp.nz * laneOffset,
        });
      }
    }

    // Smooth forward intersection / Grand Square transition into edge[idx + 1]
    if (idx < nodeIds.length - 2) {
      const nextId = nodeIds[idx + 2];
      const nextPair = findEdgeBetween(bId, nextId);
      if (nextPair) {
        const nextSamples = getEdgeSpline(nextPair.edge.id).samples;
        const nSp = nextPair.forward
          ? nextSamples[Math.min(1, nextSamples.length - 1)]
          : nextSamples[Math.max(0, nextSamples.length - 2)];
        const nextSpec = ROAD_CLASS_SPECS[nextPair.edge.roadClass];
        const nextRoadHalfW = (nextSpec.lanes * nextSpec.laneWidth + nextSpec.medianWidth) * 0.5;
        const nextLaneOff = nextRoadHalfW - nextSpec.laneWidth * 0.5;

        const inFx = forward ? samples[Math.max(0, samples.length - 2)].tx : -samples[Math.min(1, samples.length - 1)].tx;
        const inFz = forward ? samples[Math.max(0, samples.length - 2)].tz : -samples[Math.min(1, samples.length - 1)].tz;
        const outFx = nextPair.forward ? nSp.tx : -nSp.tx;
        const outFz = nextPair.forward ? nSp.tz : -nSp.tz;

        if (nodeB.kind === 'square') {
          const outerR = nodeB.squareRadius || 28;
          const ringR = Math.max(outerR * 0.58, outerR - 8.5);
          const pInX = -inFx * outerR + -inFz * laneOffset;
          const pInZ = -inFz * outerR + inFx * laneOffset;
          const pOutX = outFx * outerR + -outFz * nextLaneOff;
          const pOutZ = outFz * outerR + outFx * nextLaneOff;

          const ang0 = Math.atan2(pInZ, pInX);
          const ang1 = Math.atan2(pOutZ, pOutX);
          let dAng = -(((ang0 - ang1) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2));
          // Prevent a nearly-adjacent right turn from wrapping into a full 360-degree loop
          if (dAng < -Math.PI * 1.78) {
            dAng += Math.PI * 2;
          }

          const steps = 10;
          for (let k = 1; k < steps; k++) {
            const tt = k / steps;
            const ang = ang0 + dAng * tt;
            const blend = Math.sin(tt * Math.PI);
            const r = outerR * (1 - blend) + ringR * blend;
            rawPoints.push({
              x: nodeB.x + Math.cos(ang) * r,
              y: nodeB.y,
              z: nodeB.z + Math.sin(ang) * r,
              nodeId: k === Math.floor(steps / 2) ? nodeB.id : undefined,
            });
          }
        } else {
          const pLast = rawPoints[rawPoints.length - 1];
          const pOutX = nodeB.x + outFx * 10 + -outFz * nextLaneOff;
          const pOutZ = nodeB.z + outFz * 10 + outFx * nextLaneOff;
          if (pLast) {
            const sep = Math.hypot(pOutX - pLast.x, pOutZ - pLast.z);
            if (sep > 1.5) {
              const handle = Math.min(8, sep * 0.42);
              const c1x = pLast.x + inFx * handle;
              const c1z = pLast.z + inFz * handle;
              const c2x = pOutX - outFx * handle;
              const c2z = pOutZ - outFz * handle;
              const curve = new THREE.CubicBezierCurve3(
                new THREE.Vector3(pLast.x, nodeB.y, pLast.z),
                new THREE.Vector3(c1x, nodeB.y, c1z),
                new THREE.Vector3(c2x, nodeB.y, c2z),
                new THREE.Vector3(pOutX, nodeB.y, pOutZ)
              );
              for (let k = 1; k <= 5; k++) {
                const pt = curve.getPoint(k / 6);
                rawPoints.push({
                  x: pt.x,
                  y: pt.y,
                  z: pt.z,
                  nodeId: k === 3 ? nodeB.id : undefined,
                });
              }
            }
          }
        }
      }
    }
  }

  if (rawPoints.length < 2) {
    return { waypoints: [], totalLength: 0, stopArcPositions: [] };
  }

  const waypoints: RouteWaypoint[] = [];
  let s = 0;
  for (let i = 0; i < rawPoints.length; i++) {
    const p = rawPoints[i];
    if (waypoints.length > 0) {
      const prev = waypoints[waypoints.length - 1];
      const seg = Math.hypot(p.x - prev.x, p.z - prev.z);
      if (seg < 0.25) continue;
      s += seg;
    }
    waypoints.push({
      x: p.x,
      y: p.y,
      z: p.z,
      tx: 0,
      tz: -1,
      s,
      nodeId: p.nodeId,
    });
  }

  for (let i = 0; i < waypoints.length; i++) {
    const next = waypoints[Math.min(waypoints.length - 1, i + 1)];
    const prev = waypoints[Math.max(0, i - 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    waypoints[i].tx = dx / len;
    waypoints[i].tz = dz / len;
  }

  const totalLength = waypoints[waypoints.length - 1]?.s || 0;
  const enabledStops = stops.filter((s) => s.enabled !== false);
  const stopArcPositions: DirectedStopTarget[] = [];
  let prevStopMainS = 0;

  for (let i = 0; i < enabledStops.length; i++) {
    const st = enabledStops[i];
    if (i === 0) {
      const w0 = waypoints[0];
      stopArcPositions.push({
        stopIndex: 0,
        stop: st,
        mainRoadS: 0,
        entryS: 0,
        exitS: 0,
        x: w0.x,
        y: w0.y,
        z: w0.z,
        yaw: Math.atan2(-w0.tx, -w0.tz),
        tx: w0.tx,
        tz: w0.tz,
        isBay: false,
        isTerminal: st.kind === 'terminal',
        haltSeconds: st.haltSeconds,
      });
      prevStopMainS = 0;
    } else if (i === enabledStops.length - 1) {
      const wL = waypoints[waypoints.length - 1];
      const finalS = totalLength;
      stopArcPositions.push({
        stopIndex: stopArcPositions.length,
        stop: st,
        mainRoadS: finalS,
        entryS: Math.max(prevStopMainS + 6, finalS - 22),
        exitS: finalS,
        x: wL.x,
        y: wL.y,
        z: wL.z,
        yaw: Math.atan2(-wL.tx, -wL.tz),
        tx: wL.tx,
        tz: wL.tz,
        isBay: false,
        isTerminal: st.kind === 'terminal',
        haltSeconds: st.haltSeconds,
      });
    } else if (st.kind === 'bay') {
      const bay = BUS_BAY_MAP.get(st.id);
      if (!bay) continue;
      const proj = projectStopOntoWaypoints(
        waypoints,
        bay.dockPose.x,
        bay.dockPose.z,
        prevStopMainS + 14,
        bay.entryTangent[0],
        bay.entryTangent[1]
      );
      if (proj && proj.s < totalLength - 18) {
        const entryS = Math.max(prevStopMainS + 4, proj.s - 20);
        const exitS = Math.min(totalLength - 8, proj.s + 20);
        stopArcPositions.push({
          stopIndex: stopArcPositions.length,
          stop: st,
          mainRoadS: proj.s,
          entryS,
          exitS,
          x: bay.dockPose.x,
          y: bay.dockPose.y,
          z: bay.dockPose.z,
          yaw: bay.dockPose.yaw,
          tx: bay.entryTangent[0],
          tz: bay.entryTangent[1],
          isBay: true,
          isTerminal: false,
          haltSeconds: st.haltSeconds,
          bayDef: bay,
        });
        prevStopMainS = exitS;
      }
    } else {
      // Intermediate terminal or node stop: project strictly forward onto main road
      const termNode = NODE_MAP.get(st.nodeId);
      if (!termNode) continue;
      const proj = projectStopOntoWaypoints(waypoints, termNode.x, termNode.z, prevStopMainS + 14);
      if (proj && proj.s < totalLength - 18) {
        const sample = sampleCompiledTrajectory({ waypoints, totalLength, stopArcPositions }, proj.s);
        const entryS = Math.max(prevStopMainS + 4, proj.s - 18);
        const exitS = Math.min(totalLength - 8, proj.s + 18);
        stopArcPositions.push({
          stopIndex: stopArcPositions.length,
          stop: st,
          mainRoadS: proj.s,
          entryS,
          exitS,
          x: sample.x,
          y: sample.y,
          z: sample.z,
          yaw: Math.atan2(-sample.dx, -sample.dz),
          tx: sample.dx,
          tz: sample.dz,
          isBay: false,
          isTerminal: st.kind === 'terminal',
          haltSeconds: st.haltSeconds,
        });
        prevStopMainS = exitS;
      }
    }
  }

  return { waypoints, totalLength, stopArcPositions };
}

/**
 * Generates & caches independent right-hand Outbound & Inbound lane trajectories
 * with monotonic forward-projected stop anchors.
 */
export function compileRouteTrajectory(route: RouteDef): CompiledRouteTrajectory {
  const key = getRouteCacheKey(route);
  const cached = ROUTE_TRAJECTORY_CACHE.get(key);
  if (cached) return cached;

  const enabledStops = route.stops.filter((s) => s.enabled !== false);
  const outbound = buildDirectedLeg(route.nodePath, enabledStops);

  if (route.directionMode === 'one-way') {
    const emptyInbound: DirectedLanePath = { waypoints: [], totalLength: 0, stopArcPositions: [] };
    const compiled = { outbound, inbound: emptyInbound };
    ROUTE_TRAJECTORY_CACHE.set(key, compiled);
    return compiled;
  }

  const revNodes = [...route.nodePath].reverse();
  const revStops: RouteStopRef[] = [];
  const origRev = [...enabledStops].reverse();
  for (const st of origRev) {
    if (st.kind === 'terminal') {
      revStops.push(st);
    } else {
      const opp = findOppositeDirectionalBay(st.id);
      if (opp) {
        revStops.push({
          kind: 'bay',
          id: opp.id,
          nodeId: st.nodeId,
          name: opp.name,
          haltSeconds: st.haltSeconds,
          enabled: st.enabled,
        });
      }
    }
  }

  const inbound = buildDirectedLeg(revNodes, revStops);
  const compiled = { outbound, inbound };
  ROUTE_TRAJECTORY_CACHE.set(key, compiled);
  return compiled;
}

export function sampleCompiledTrajectory(
  leg: DirectedLanePath,
  sRaw: number,
  out?: TrajectorySample
): TrajectorySample {
  const target: TrajectorySample = out || { x: 0, y: 0, z: 0, dx: 0, dz: -1, curvature: 0 };
  const wps = leg.waypoints;
  if (wps.length < 2) {
    target.x = 0;
    target.y = 0;
    target.z = 0;
    target.dx = 0;
    target.dz = -1;
    target.curvature = 0;
    return target;
  }

  const s = Math.max(0, Math.min(leg.totalLength, sRaw));
  let lo = 0;
  let hi = wps.length - 2;
  let iter = 0;
  while (lo < hi && iter < 64) {
    iter++;
    const mid = (lo + hi + 1) >> 1;
    if (wps[mid].s <= s) lo = mid;
    else hi = mid - 1;
  }

  const a = wps[lo];
  const b = wps[lo + 1];
  const span = Math.max(0.001, b.s - a.s);
  const t = (s - a.s) / span;

  target.x = a.x + (b.x - a.x) * t;
  target.y = a.y + (b.y - a.y) * t;
  target.z = a.z + (b.z - a.z) * t;

  target.dx = (b.x - a.x) / span;
  target.dz = (b.z - a.z) / span;

  const cCross = a.tx * b.tz - a.tz * b.tx;
  target.curvature = Math.max(-1, Math.min(1, -cCross * 3.5));
  return target;
}

export function findBaysForNodePath(nodePath: string[]): BusBayDef[] {
  const bays: BusBayDef[] = [];
  for (let i = 0; i < nodePath.length - 1; i++) {
    const pair = findEdgeBetween(nodePath[i], nodePath[i + 1]);
    if (!pair) continue;
    const match = BUS_BAYS.filter(
      (b) => b.edgeId === pair.edge.id && ((pair.forward && b.side === 1) || (!pair.forward && b.side === -1))
    );
    bays.push(...match);
  }
  return bays;
}
