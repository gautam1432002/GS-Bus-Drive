import * as THREE from 'three';
import { ROAD_CLASS_SPECS } from '../../store/constants';
import { BusBayDef, RouteDef, RouteStopRef } from '../../types/game';
import { BUS_BAYS, BUS_BAY_MAP, findOppositeDirectionalBay } from '../world/BusBayBuilder';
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
  isTerminalApron?: boolean;
}

export interface DirectedStopTarget {
  stop: RouteStopRef;
  sForward: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  isBay: boolean;
  isTerminal: boolean;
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

function buildTerminalLoopPoints(
  termId: string,
  nodeY: number,
  category: 'city' | 'intercity',
  routeHash: number,
  phase: 'entry' | 'exit'
): { x: number; y: number; z: number; terminalId?: string; stopName?: string; isTerminalApron?: boolean }[] {
  const term = TERMINAL_BY_NODE.get(`term_${termId}`) || TERMINAL_BY_NODE.get(termId);
  if (!term) return [];

  const cosY = Math.cos(term.yaw);
  const sinY = Math.sin(term.yaw);
  const toWorld = (lx: number, lz: number): [number, number] => [
    term.x + lx * cosY + lz * sinY,
    term.z - lx * sinY + lz * cosY,
  ];

  // Select assigned City (C1-C3) or Intercity (I1-I2) drive-through bay
  const matchingBays = term.bayPoses.filter((b) => b.category === category);
  const bay = matchingBays[routeHash % Math.max(1, matchingBays.length)] || term.bayPoses[0];
  const bayLz = category === 'city' ? -0.3 : 11.4;
  // Recover bay local X
  const dx = bay.x - term.x;
  const dz = bay.z - term.z;
  const bayLx = dx * cosY - dz * sinY;

  const pts: THREE.Vector3[] =
    phase === 'entry'
      ? [
          [7, 48],
          [16, 36],
          [26, 22],
          [26, bayLz + 4],
          [18, bayLz],
          [bayLx, bayLz],
        ].map(([lx, lz]) => {
          const [wx, wz] = toWorld(lx, lz);
          return new THREE.Vector3(wx, nodeY, wz);
        })
      : [
          [bayLx, bayLz],
          [-20, bayLz],
          [-26, bayLz + 6],
          [-25, 22],
          [-14, 36],
          [-7, 48],
        ].map(([lx, lz]) => {
          const [wx, wz] = toWorld(lx, lz);
          return new THREE.Vector3(wx, nodeY, wz);
        });

  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.4);
  const steps = 16;
  const out: { x: number; y: number; z: number; terminalId?: string; stopName?: string; isTerminalApron?: boolean }[] = [];
  for (let i = 0; i <= steps; i++) {
    const p = curve.getPointAt(i / steps);
    const isDockEnd = (phase === 'entry' && i === steps) || (phase === 'exit' && i === 0);
    out.push({
      x: p.x,
      y: p.y,
      z: p.z,
      isTerminalApron: true,
      terminalId: isDockEnd ? term.id : undefined,
      stopName: isDockEnd ? term.name : undefined,
    });
  }
  return out;
}

function buildDirectedLeg(
  route: RouteDef,
  nodeIds: string[],
  stops: RouteStopRef[],
  routeHash: number
): DirectedLanePath {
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
    isTerminalApron?: boolean;
  }[] = [];

  // Map scheduled recessed bus bays by edgeId
  const bayStopsByEdge = new Map<string, BusBayDef[]>();
  for (const st of stops) {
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

    // Outermost right-hand transit lane center (matches BusBayBuilder's laneCenterOffset across 2/4/6 lanes!)
    const roadHalfW = (spec.lanes * spec.laneWidth + spec.medianWidth) * 0.5;
    const laneOffset = roadHalfW - spec.laneWidth * 0.5;

    const trimStart = nodeA.kind === 'square' ? (nodeA.squareRadius || 28) - 2 : nodeA.kind === 'terminal' ? 12 : 10;
    const trimEnd = nodeB.kind === 'square' ? (nodeB.squareRadius || 28) - 2 : nodeB.kind === 'terminal' ? 12 : 10;

    // Filter matching right-hand bays for travel direction
    const edgeBays = (bayStopsByEdge.get(edge.id) || []).filter(
      (b) => (forward && b.side === 1) || (!forward && b.side === -1)
    );

    const ordered = forward ? samples : [...samples].reverse();

    // Terminal Start Exit Loop (idx === 0)
    if (idx === 0) {
      const termA = TERMINAL_BY_NODE.get(aId);
      if (termA) {
        rawPoints.push(...buildTerminalLoopPoints(termA.id, nodeA.y, route.category, routeHash, 'exit'));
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

      let insideBay: BusBayDef | undefined;
      for (const b of edgeBays) {
        const bayCenterS = (forward ? b.tCenter : 1 - b.tCenter) * length;
        if (Math.abs(sFromA - bayCenterS) < 23) {
          insideBay = b;
          break;
        }
      }

      if (insideBay) {
        const lastBay = rawPoints[rawPoints.length - 1]?.bayId;
        if (lastBay !== insideBay.id) {
          for (const [ex, ez] of insideBay.entryCurve) {
            rawPoints.push({ x: ex, y: sp.y, z: ez, inBusBay: true });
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
            rawPoints.push({ x: ox, y: sp.y, z: oz, inBusBay: true });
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

    // Swept-path transition around intermediate Node B
    if (idx < nodeIds.length - 2) {
      const nextId = nodeIds[idx + 2];
      const nextPair = findEdgeBetween(bId, nextId);
      const termB = TERMINAL_BY_NODE.get(bId);

      if (termB) {
        // Intermediate Terminal docking loop: entry -> bay -> exit
        rawPoints.push(...buildTerminalLoopPoints(termB.id, nodeB.y, route.category, routeHash, 'entry'));
        rawPoints.push(...buildTerminalLoopPoints(termB.id, nodeB.y, route.category, routeHash, 'exit').slice(1));
      } else if (nextPair) {
        const nextSamples = getEdgeSpline(nextPair.edge.id).samples;
        const nSp = nextPair.forward ? nextSamples[1] : nextSamples[nextSamples.length - 2];
        const nextSpec = ROAD_CLASS_SPECS[nextPair.edge.roadClass];
        const nextRoadHalfW = (nextSpec.lanes * nextSpec.laneWidth + nextSpec.medianWidth) * 0.5;
        const nextLaneOff = nextRoadHalfW - nextSpec.laneWidth * 0.5;

        const inFx = forward ? samples[samples.length - 2].tx : -samples[1].tx;
        const inFz = forward ? samples[samples.length - 2].tz : -samples[1].tz;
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

    // Terminal End Entry Loop (idx === nodeIds.length - 2)
    if (idx === nodeIds.length - 2) {
      const termB = TERMINAL_BY_NODE.get(bId);
      if (termB) {
        rawPoints.push(...buildTerminalLoopPoints(termB.id, nodeB.y, route.category, routeHash, 'entry'));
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

  if (rawPoints.length < 2) {
    return { waypoints: [], totalLength: 0, stopArcPositions: [] };
  }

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
  const stopArcPositions: DirectedStopTarget[] = [];

  for (let i = 0; i < stops.length; i++) {
    const st = stops[i];
    if (i === 0) {
      const w0 = waypoints[0];
      stopArcPositions.push({
        stop: st,
        sForward: 0,
        x: w0.x,
        y: w0.y,
        z: w0.z,
        yaw: Math.atan2(-w0.tx, -w0.tz),
        isBay: false,
        isTerminal: st.kind === 'terminal',
      });
    } else if (i === stops.length - 1) {
      const wL = waypoints[waypoints.length - 1];
      stopArcPositions.push({
        stop: st,
        sForward: totalLength,
        x: wL.x,
        y: wL.y,
        z: wL.z,
        yaw: Math.atan2(-wL.tx, -wL.tz),
        isBay: false,
        isTerminal: st.kind === 'terminal',
      });
    } else {
      const bay = BUS_BAY_MAP.get(st.id);
      const wp = waypoints.find(
        (w) => (st.kind === 'bay' && w.bayId === st.id) || (st.kind === 'terminal' && w.terminalId === st.id) || w.nodeId === st.nodeId
      );
      if (wp) {
        stopArcPositions.push({
          stop: st,
          sForward: wp.s,
          x: wp.x,
          y: wp.y,
          z: wp.z,
          yaw: bay ? bay.dockPose.yaw : Math.atan2(-wp.tx, -wp.tz),
          isBay: Boolean(bay),
          isTerminal: st.kind === 'terminal',
          bayDef: bay,
        });
      }
    }
  }

  return { waypoints, totalLength, stopArcPositions };
}

/**
 * Generates independent, physically separated right-hand Outbound & Inbound lane paths
 * with paired directional recessed bus bays and one-way terminal drive-through loops.
 */
export function compileRouteTrajectory(route: RouteDef): CompiledRouteTrajectory {
  const hash = route.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const outbound = buildDirectedLeg(route, route.nodePath, route.stops, hash);

  const revNodes = [...route.nodePath].reverse();
  const revStops: RouteStopRef[] = [];
  const origRev = [...route.stops].reverse();
  for (const st of origRev) {
    if (st.kind === 'terminal') {
      revStops.push(st);
    } else {
      const opp = findOppositeDirectionalBay(st.id);
      if (opp) {
        const edgePair = NODE_MAP.get(st.nodeId);
        revStops.push({
          kind: 'bay',
          id: opp.id,
          nodeId: edgePair ? st.nodeId : st.nodeId,
          name: opp.name,
        });
      }
    }
  }

  const inbound = buildDirectedLeg(route, revNodes, revStops, hash + 1);
  return { outbound, inbound };
}

export function sampleCompiledTrajectory(
  leg: DirectedLanePath,
  sRaw: number
): { x: number; y: number; z: number; dx: number; dz: number; curvature: number; inBusBay: boolean } {
  const wps = leg.waypoints;
  if (wps.length < 2) {
    return { x: 0, y: 0, z: 0, dx: 0, dz: -1, curvature: 0, inBusBay: false };
  }

  const s = Math.max(0, Math.min(leg.totalLength, sRaw));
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

  const dx = (b.x - a.x) / span;
  const dz = (b.z - a.z) / span;

  const cCross = a.tx * b.tz - a.tz * b.tx;
  return {
    x,
    y,
    z,
    dx,
    dz,
    curvature: THREE.MathUtils.clamp(-cCross * 3.5, -1, 1),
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
