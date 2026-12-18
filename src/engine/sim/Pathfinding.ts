import * as THREE from 'three';
import { ROAD_CLASS_SPECS } from '../../store/constants';
import { BusBayDef, RouteDef, RouteStopRef } from '../../types/game';
import { BUS_BAYS, BUS_BAY_MAP } from '../world/BusBayBuilder';
import { TERMINAL_BY_NODE } from '../world/TerminalBuilder';
import { NODE_MAP, findEdgeBetween, getEdgeSpline } from '../world/WorldGraph';

export interface RouteWaypoint {
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  s: number; // cumulative arc length (m)
  nodeId?: string;
  bayId?: string;
  terminalId?: string;
  stopName?: string;
  inBusBay?: boolean;
}

export interface CompiledRouteTrajectory {
  waypoints: RouteWaypoint[];
  totalLength: number;
  stopArcPositions: {
    stop: RouteStopRef;
    sForward: number;
    sReverse: number;
    x: number;
    y: number;
    z: number;
    yaw: number;
    isBay: boolean;
    bayDef?: BusBayDef;
  }[];
}

/**
 * Generates a swept-path trajectory along the WorldGraph nodePath, seamlessly
 * weaving through Grand Dynamic Square roundabout arcs, smooth cubic-Bezier
 * intersection fillets, Terminal turnaround loops, and Recessed Bus-Bay tapers!
 */
export function compileRouteTrajectory(route: RouteDef): CompiledRouteTrajectory {
  const nodeIds = route.nodePath;
  if (!nodeIds || nodeIds.length < 2) {
    return { waypoints: [], totalLength: 0, stopArcPositions: [] };
  }

  const rawPoints: {
    x: number;
    y: number;
    z: number;
    nodeId?: string;
    bayId?: string;
    terminalId?: string;
    stopName?: string;
    inBusBay?: boolean;
  }[] = [];

  // Map stops by edgeId or nodeId
  const bayStopsByEdge = new Map<string, BusBayDef[]>();
  for (const st of route.stops) {
    if (st.kind === 'bay') {
      const bay = BUS_BAY_MAP.get(st.id);
      if (bay) {
        const list = bayStopsByEdge.get(bay.edgeId) || [];
        list.push(bay);
        bayStopsByEdge.set(bay.edgeId, list);
      }
    }
  }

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

    // Right-hand driving lane offset from road centerline
    const laneOffset =
      spec.medianWidth * 0.5 + (spec.lanes > 2 ? spec.laneWidth * 1.5 : spec.laneWidth * 0.5);

    const trimStart = nodeA.kind === 'square' ? (nodeA.squareRadius || 28) - 2 : 10;
    const trimEnd = nodeB.kind === 'square' ? (nodeB.squareRadius || 28) - 2 : 10;

    // Check if there is a scheduled bus bay on this edge matching travel direction
    const edgeBays = (bayStopsByEdge.get(edge.id) || []).filter(
      (b) => (forward && b.side === 1) || (!forward && b.side === -1)
    );

    const ordered = forward ? samples : [...samples].reverse();

    // If first node is a Terminal, add its start boarding bay pose
    if (idx === 0) {
      const term = TERMINAL_BY_NODE.get(aId);
      if (term) {
        const bay =
          term.bayPoses.find((bp) => bp.category === route.category) || term.bayPoses[0];
        if (bay) {
          rawPoints.push({
            x: bay.x,
            y: bay.y,
            z: bay.z,
            terminalId: term.id,
            stopName: term.name,
          });
        }
      }
    }

    for (let i = 0; i < ordered.length; i++) {
      const sp = ordered[i];
      const sFromA = forward ? sp.s : length - sp.s;
      if (sFromA < trimStart || sFromA > length - trimEnd) continue;

      const fX = forward ? sp.tx : -sp.tx;
      const fZ = forward ? sp.tz : -sp.tz;
      const rX = -fZ;
      const rZ = fX;

      // Check if inside a scheduled Bus Bay's 42m curved taper pocket
      let insideBay: BusBayDef | undefined;
      for (const b of edgeBays) {
        const bayCenterS = (forward ? b.tCenter : 1 - b.tCenter) * length;
        if (Math.abs(sFromA - bayCenterS) < 21) {
          insideBay = b;
          break;
        }
      }

      if (insideBay) {
        // Insert smooth curved entry -> dock pocket -> curved exit points once
        const lastBay = rawPoints[rawPoints.length - 1]?.bayId;
        if (lastBay !== insideBay.id) {
          for (const [ex, ez] of insideBay.entryCurve) {
            rawPoints.push({ x: ex, y: sp.y, z: ez });
          }
          rawPoints.push({
            x: insideBay.dockPose.x,
            y: insideBay.dockPose.y,
            z: insideBay.dockPose.z,
            bayId: insideBay.id,
            stopName: insideBay.name,
            inBusBay: true,
          });
          for (const [ox, oz] of insideBay.exitCurve) {
            rawPoints.push({ x: ox, y: sp.y, z: oz });
          }
        }
        continue;
      }

      rawPoints.push({
        x: sp.x + rX * laneOffset,
        y: sp.y,
        z: sp.z + rZ * laneOffset,
      });
    }

    // Swept-path transition around intermediate Node B (Grand Square roundabout OR smooth intersection fillet)
    if (idx < nodeIds.length - 2) {
      const nextId = nodeIds[idx + 2];
      const nextPair = findEdgeBetween(bId, nextId);
      if (nextPair) {
        const nextSamples = getEdgeSpline(nextPair.edge.id).samples;
        const nSp = nextPair.forward ? nextSamples[1] : nextSamples[nextSamples.length - 2];
        const nextSpec = ROAD_CLASS_SPECS[nextPair.edge.roadClass];
        const nextLaneOff =
          nextSpec.medianWidth * 0.5 +
          (nextSpec.lanes > 2 ? nextSpec.laneWidth * 1.5 : nextSpec.laneWidth * 0.5);

        const inFx = forward
          ? samples[samples.length - 2].tx
          : -samples[1].tx;
        const inFz = forward
          ? samples[samples.length - 2].tz
          : -samples[1].tz;
        const outFx = nextPair.forward ? nSp.tx : -nSp.tx;
        const outFz = nextPair.forward ? nSp.tz : -nSp.tz;

        if (nodeB.kind === 'square') {
          // Counter-clockwise right-hand traffic roundabout arc outside the central monument!
          const outerR = nodeB.squareRadius || 28;
          const ringR = Math.max(outerR * 0.58, outerR - 8.5);
          const pInX = -inFx * outerR + -inFz * laneOffset;
          const pInZ = -inFz * outerR + inFx * laneOffset;
          const pOutX = outFx * outerR + -outFz * nextLaneOff;
          const pOutZ = outFz * outerR + outFx * nextLaneOff;

          const ang0 = Math.atan2(pInZ, pInX);
          const ang1 = Math.atan2(pOutZ, pOutX);
          // Counter-clockwise in XZ screen space (right-hand traffic keeps central island on left!) is decreasing angle
          const dAng = -(((ang0 - ang1) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2));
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
          // Smooth swept-path cubic curve across normal/signalized intersection
          const pLast = rawPoints[rawPoints.length - 1];
          const pOutX = nodeB.x + outFx * 12 + -outFz * nextLaneOff;
          const pOutZ = nodeB.z + outFz * 12 + outFx * nextLaneOff;
          if (pLast) {
            const c1x = pLast.x + inFx * 8;
            const c1z = pLast.z + inFz * 8;
            const c2x = pOutX - outFx * 8;
            const c2z = pOutZ - outFz * 8;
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

    // If final node is a Terminal, add its end boarding bay pose
    if (idx === nodeIds.length - 2) {
      const term = TERMINAL_BY_NODE.get(bId);
      if (term) {
        const bay =
          term.bayPoses.find((bp) => bp.category === route.category) || term.bayPoses[0];
        if (bay) {
          rawPoints.push({
            x: bay.x,
            y: bay.y,
            z: bay.z,
            terminalId: term.id,
            stopName: term.name,
          });
        }
      } else {
        rawPoints.push({
          x: nodeB.x,
          y: nodeB.y,
          z: nodeB.z,
          nodeId: nodeB.id,
          stopName: nodeB.name,
        });
      }
    }
  }

  // Fallback if no points generated
  if (rawPoints.length < 2) {
    return { waypoints: [], totalLength: 0, stopArcPositions: [] };
  }

  // Compute cumulative arc length and tangents
  const waypoints: RouteWaypoint[] = [];
  let s = 0;
  for (let i = 0; i < rawPoints.length; i++) {
    const p = rawPoints[i];
    if (i > 0) {
      const prev = rawPoints[i - 1];
      const seg = Math.hypot(p.x - prev.x, p.z - prev.z);
      if (seg < 0.05 && !p.bayId && !p.terminalId) continue;
      s += seg;
    }
    const next = rawPoints[Math.min(rawPoints.length - 1, i + 1)];
    const prev = rawPoints[Math.max(0, i - 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    waypoints.push({
      ...p,
      tx: dx / len,
      tz: dz / len,
      s,
    });
  }

  const totalLength = waypoints[waypoints.length - 1]?.s || 0;

  // Map stops to arc positions
  const stopArcPositions: CompiledRouteTrajectory['stopArcPositions'] = [];
  for (let i = 0; i < route.stops.length; i++) {
    const st = route.stops[i];
    if (i === 0) {
      const w0 = waypoints[0];
      stopArcPositions.push({
        stop: st,
        sForward: 0,
        sReverse: 0,
        x: w0.x,
        y: w0.y,
        z: w0.z,
        yaw: Math.atan2(-w0.tx, -w0.tz),
        isBay: false,
      });
    } else if (i === route.stops.length - 1) {
      const wL = waypoints[waypoints.length - 1];
      stopArcPositions.push({
        stop: st,
        sForward: totalLength,
        sReverse: totalLength,
        x: wL.x,
        y: wL.y,
        z: wL.z,
        yaw: Math.atan2(-wL.tx, -wL.tz),
        isBay: false,
      });
    } else {
      const bay = BUS_BAY_MAP.get(st.id);
      const wp = waypoints.find((w) => w.bayId === st.id || w.nodeId === st.nodeId);
      if (wp) {
        stopArcPositions.push({
          stop: st,
          sForward: wp.s,
          sReverse: wp.s,
          x: wp.x,
          y: wp.y,
          z: wp.z,
          yaw: bay ? bay.dockPose.yaw : Math.atan2(-wp.tx, -wp.tz),
          isBay: Boolean(bay),
          bayDef: bay,
        });
      }
    }
  }

  return { waypoints, totalLength, stopArcPositions };
}

export function sampleCompiledTrajectory(
  traj: CompiledRouteTrajectory,
  sRaw: number,
  dir: 1 | -1
): { x: number; y: number; z: number; dx: number; dz: number; curvature: number; inBusBay: boolean } {
  const wps = traj.waypoints;
  if (wps.length < 2) {
    return { x: 0, y: 0, z: 0, dx: 0, dz: -1, curvature: 0, inBusBay: false };
  }

  const s = Math.max(0, Math.min(traj.totalLength, sRaw));
  // Binary search for segment
  let lo = 0;
  let hi = wps.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (wps[mid].s <= s) lo = mid;
    else hi = mid - 1;
  }

  const a = wps[lo];
  const b = wps[lo + 1];
  const span = Math.max(0.001, b.s - a.s);
  const t = (s - a.s) / span;

  const x = THREE.MathUtils.lerp(a.x, b.x, t);
  const y = THREE.MathUtils.lerp(a.y, b.y, t);
  const z = THREE.MathUtils.lerp(a.z, b.z, t);

  const rawDx = (b.x - a.x) / span;
  const rawDz = (b.z - a.z) / span;
  const dx = rawDx * dir;
  const dz = rawDz * dir;

  // Estimate curvature from adjacent tangents
  const cCross = a.tx * b.tz - a.tz * b.tx;
  return {
    x,
    y,
    z,
    dx,
    dz,
    curvature: THREE.MathUtils.clamp(-cCross * 3.5 * dir, -1, 1),
    inBusBay: Boolean(a.inBusBay || b.inBusBay),
  };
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
