import {
  BUS_BAY_MAP,
  findOppositeDirectionalBay,
  validateBayPlacement,
} from '../world/BusBayBuilder';
import { TERMINAL_MAP } from '../world/TerminalBuilder';
import { EDGE_MAP, NODE_MAP, findGraphPath, getEdgeSpline } from '../world/WorldGraph';
import { RouteDef, RouteDirectionMode, RouteStopRef } from '../../types/game';

export interface ValidationIssue {
  id: string;
  severity: 'error' | 'warning';
  title: string;
  detail: string;
  focusPoint?: { x: number; z: number };
  stopIndex?: number;
}

export interface DirectedComputeResult {
  nodePath: string[];
  distanceMeters: number;
  disconnectedPair?: {
    fromStop: RouteStopRef;
    toStop: RouteStopRef;
    index: number;
  };
}

export interface RouteValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
  forwardNodePath: string[];
  reverseNodePath: string[];
  distanceKm: number;
  estimatedMinutes: number;
}

export function getStopCoordinates(stop: RouteStopRef): { x: number; z: number } | undefined {
  if (stop.kind === 'bay') {
    const bay = BUS_BAY_MAP.get(stop.id);
    if (bay) return { x: bay.dockPose.x, z: bay.dockPose.z };
  }
  const node = NODE_MAP.get(stop.nodeId);
  if (node) return { x: node.x, z: node.z };
  const term = TERMINAL_MAP.get(stop.id);
  if (term) return { x: term.x, z: term.z };
  return undefined;
}

function getStopEntryExitNodes(stop: RouteStopRef): { entryNode: string; exitNode: string; edgeLen: number } | null {
  if (stop.kind === 'terminal') {
    const term = TERMINAL_MAP.get(stop.id);
    const nId = term?.nodeId || stop.nodeId;
    if (!NODE_MAP.has(nId)) return null;
    return { entryNode: nId, exitNode: nId, edgeLen: 0 };
  }
  const bay = BUS_BAY_MAP.get(stop.id);
  if (!bay) return null;
  const edge = EDGE_MAP.get(bay.edgeId);
  if (!edge) return null;
  const entryNode = bay.side === 1 ? edge.from : edge.to;
  const exitNode = bay.side === 1 ? edge.to : edge.from;
  const edgeLen = getEdgeSpline(edge.id).length;
  return { entryNode, exitNode, edgeLen };
}

/**
 * Computes directed node sequence traversing every enabled stop in exact curb direction.
 */
export function computeDirectedPathForStops(stops: RouteStopRef[]): DirectedComputeResult {
  const enabled = stops.filter((s) => s.enabled !== false);
  if (enabled.length === 0) return { nodePath: [], distanceMeters: 0 };

  const firstSpec = getStopEntryExitNodes(enabled[0]);
  if (!firstSpec) {
    return { nodePath: enabled[0].nodeId ? [enabled[0].nodeId] : [], distanceMeters: 0 };
  }

  const nodePath: string[] = [firstSpec.entryNode];
  let totalDist = 0;
  if (firstSpec.exitNode !== firstSpec.entryNode) {
    nodePath.push(firstSpec.exitNode);
    totalDist += firstSpec.edgeLen;
  }

  if (enabled.length === 1) {
    return { nodePath, distanceMeters: totalDist };
  }

  for (let i = 1; i < enabled.length; i++) {
    const prevStop = enabled[i - 1];
    const currStop = enabled[i];
    const spec = getStopEntryExitNodes(currStop);
    if (!spec) {
      return {
        nodePath,
        distanceMeters: totalDist,
        disconnectedPair: { fromStop: prevStop, toStop: currStop, index: i },
      };
    }

    const tailNode = nodePath[nodePath.length - 1];
    if (tailNode !== spec.entryNode) {
      const seg = findGraphPath(tailNode, spec.entryNode);
      if (!seg || seg.nodeIds.length === 0) {
        return {
          nodePath,
          distanceMeters: totalDist,
          disconnectedPair: { fromStop: prevStop, toStop: currStop, index: i },
        };
      }
      nodePath.push(...seg.nodeIds.slice(1));
      totalDist += seg.distanceMeters;
    }

    if (spec.exitNode !== spec.entryNode && nodePath[nodePath.length - 1] !== spec.exitNode) {
      nodePath.push(spec.exitNode);
      totalDist += spec.edgeLen;
    }
  }

  return { nodePath, distanceMeters: Math.round(totalDist) };
}

/**
 * Runs complete structural, geometric, connectivity, overlap & capacity validation on a route.
 */
export function validateRoute(
  route: RouteDef,
  existingRoutes: RouteDef[],
  isExisting = false,
  originalRouteId?: string
): RouteValidationResult {
  const issues: ValidationIssue[] = [];
  const trimmedId = route.id.trim();
  const dirMode: RouteDirectionMode = route.directionMode || 'bidirectional';

  // 1. Identity & uniqueness check
  if (!trimmedId) {
    issues.push({
      id: 'missing_id',
      severity: 'error',
      title: 'Missing Route ID / Number',
      detail: 'Assign a unique route number or name before activating.',
    });
  } else {
    const conflict = existingRoutes.find((r) => {
      if (isExisting && (r.id === originalRouteId || r.id === trimmedId)) return false;
      return r.id.toLowerCase() === trimmedId.toLowerCase();
    });
    if (conflict) {
      issues.push({
        id: 'duplicate_id',
        severity: 'error',
        title: 'Duplicate Route Identifier',
        detail: `Another route already uses "${conflict.id}".`,
      });
    }
  }

  // 2. Stop existence, geometry & consecutive duplication checks
  const enabledStops = route.stops.filter((s) => s.enabled !== false);
  if (enabledStops.length < 2) {
    issues.push({
      id: 'too_few_stops',
      severity: 'error',
      title: 'At Least 2 Enabled Stops Required',
      detail: 'Select a Start point and at least one Destination on the tactical map.',
    });
  }

  for (let i = 0; i < route.stops.length; i++) {
    const st = route.stops[i];
    if (st.enabled === false) continue;

    if (st.kind === 'terminal') {
      if (!TERMINAL_MAP.has(st.id)) {
        issues.push({
          id: `missing_term_${i}`,
          severity: 'error',
          title: `Missing Terminal (${st.name})`,
          detail: 'Referenced terminal is not in the active world graph.',
          stopIndex: i,
        });
      }
    } else {
      const bay = BUS_BAY_MAP.get(st.id);
      if (!bay) {
        issues.push({
          id: `missing_bay_${i}`,
          severity: 'error',
          title: `Missing Bus Stop (${st.name})`,
          detail: 'Stop bay was removed or does not exist in world map.',
          stopIndex: i,
          focusPoint: getStopCoordinates(st),
        });
      } else {
        const bayCheck = validateBayPlacement(bay.edgeId, bay.tCenter);
        if (!bayCheck.valid) {
          issues.push({
            id: `invalid_bay_${i}`,
            severity: 'error',
            title: `Invalid Stop Geometry: ${bay.name}`,
            detail: bayCheck.reason || 'Stop is not safely positioned on a ground road.',
            stopIndex: i,
            focusPoint: { x: bay.dockPose.x, z: bay.dockPose.z },
          });
        }
        if (
          route.category === 'city' &&
          bay.categoryHint === 'intercity' &&
          EDGE_MAP.get(bay.edgeId)?.roadClass === 'rural2'
        ) {
          issues.push({
            id: `cat_hint_${i}`,
            severity: 'warning',
            title: `12m City Bus on Rural Stop (${bay.name})`,
            detail: 'Consider using an Intercity Mini-Bus on rural regional highways.',
            stopIndex: i,
            focusPoint: { x: bay.dockPose.x, z: bay.dockPose.z },
          });
        }
      }
    }
  }

  for (let i = 0; i < enabledStops.length - 1; i++) {
    if (enabledStops[i].id === enabledStops[i + 1].id) {
      issues.push({
        id: `dup_consec_${i}`,
        severity: 'error',
        title: `Duplicate Consecutive Stop (${enabledStops[i].name})`,
        detail: `Stop #${i + 1} and #${i + 2} point to the same location.`,
        stopIndex: i + 1,
        focusPoint: getStopCoordinates(enabledStops[i + 1]),
      });
    }
  }

  // 3. Forward directed connectivity check
  const fwdResult = computeDirectedPathForStops(enabledStops);
  if (fwdResult.disconnectedPair) {
    const dp = fwdResult.disconnectedPair;
    issues.push({
      id: `fwd_disc_${dp.index}`,
      severity: 'error',
      title: 'Disconnected Forward Road Segment',
      detail: `No continuous forward road link from "${dp.fromStop.name}" to "${dp.toStop.name}".`,
      focusPoint: getStopCoordinates(dp.toStop) || getStopCoordinates(dp.fromStop),
    });
  }

  // 4. Reverse path check for Bidirectional routes
  let revNodePath: string[] = [];
  if (dirMode === 'bidirectional' && enabledStops.length >= 2) {
    const revStops: RouteStopRef[] = [];
    for (let i = enabledStops.length - 1; i >= 0; i--) {
      const st = enabledStops[i];
      if (st.kind === 'terminal') {
        revStops.push(st);
      } else {
        const opp = findOppositeDirectionalBay(st.id);
        if (opp) {
          revStops.push({ kind: 'bay', id: opp.id, nodeId: st.nodeId, name: opp.name });
        } else {
          issues.push({
            id: `no_opp_bay_${i}`,
            severity: 'warning',
            title: `One-Sided Curb Stop: ${st.name}`,
            detail: 'No opposite-direction bay exists here; return-leg buses will pass straight through.',
            focusPoint: getStopCoordinates(st),
          });
          // Check road connectivity via terminal/anchor node fallback
          const bay = BUS_BAY_MAP.get(st.id);
          const edge = bay ? EDGE_MAP.get(bay.edgeId) : undefined;
          const fallbackNode = edge ? (bay!.side === 1 ? edge.from : edge.to) : st.nodeId;
          revStops.push({ kind: 'terminal', id: fallbackNode, nodeId: fallbackNode, name: st.name });
        }
      }
    }
    const revRes = computeDirectedPathForStops(revStops);
    revNodePath = revRes.nodePath;
    if (revRes.disconnectedPair) {
      const dp = revRes.disconnectedPair;
      issues.push({
        id: `rev_disc_${dp.index}`,
        severity: 'error',
        title: 'Disconnected Return Road Segment',
        detail: `No return lane path from "${dp.fromStop.name}" back to "${dp.toStop.name}".`,
        focusPoint: getStopCoordinates(dp.toStop) || getStopCoordinates(dp.fromStop),
      });
    }
  } else if (dirMode === 'one-way' && route.fleetEnd > 0) {
    issues.push({
      id: 'oneway_end_fleet',
      severity: 'warning',
      title: 'One-Way Return Fleet Ignored',
      detail: 'One-Way routes dispatch only from the Start fleet counter (End fleet treated as 0).',
    });
  }

  // 5. Overlap > 70% non-blocking warning against existing active routes
  if (enabledStops.length >= 2) {
    const myStopIds = new Set(enabledStops.map((s) => s.id));
    for (const other of existingRoutes) {
      if (other.id === trimmedId || other.id === originalRouteId || other.active === false) continue;
      if (other.category !== route.category) continue;
      const otherIds = other.stops.map((s) => s.id);
      const shared = otherIds.filter((id) => myStopIds.has(id)).length;
      const ratio = shared / Math.max(myStopIds.size, otherIds.length);
      if (ratio > 0.7) {
        issues.push({
          id: `overlap_${other.id}`,
          severity: 'warning',
          title: `High Route Overlap (${Math.round(ratio * 100)}%)`,
          detail: `Shares over 70% of stops with active route "${other.id}".`,
        });
        break;
      }
    }
  }

  // 6. Terminal bay capacity warning
  const checkedTerminals = new Set<string>();
  for (const st of enabledStops) {
    if (st.kind !== 'terminal' || checkedTerminals.has(st.id)) continue;
    checkedTerminals.add(st.id);
    const term = TERMINAL_MAP.get(st.id);
    if (!term) continue;
    const cap = route.category === 'city' ? term.cityBays : term.intercityBays;
    const activeUsing = existingRoutes.filter(
      (r) =>
        r.id !== trimmedId &&
        r.id !== originalRouteId &&
        r.active !== false &&
        r.category === route.category &&
        (r.fromTerminalId === term.id ||
          r.toTerminalId === term.id ||
          r.stops.some((rs) => rs.kind === 'terminal' && rs.id === term.id))
    ).length;
    if (activeUsing >= cap) {
      issues.push({
        id: `term_cap_${term.id}`,
        severity: 'warning',
        title: `Terminal Bay Saturation: ${term.name}`,
        detail: `${activeUsing + 1} ${route.category} routes share ${cap} physical bays (FIFO queueing will manage spacing).`,
        focusPoint: { x: term.x, z: term.z },
      });
    }
  }

  const distKm = Math.round((fwdResult.distanceMeters / 1000) * 100) / 100;
  const haltSec = enabledStops.reduce(
    (acc, s, idx) =>
      idx === 0 || idx === enabledStops.length - 1
        ? acc
        : acc + (s.haltSeconds ?? route.haltDuration),
    0
  );
  const driveSec = route.speed > 0 ? fwdResult.distanceMeters / route.speed : 0;
  const estimatedMinutes = Math.max(1, Math.round((driveSec + haltSec) / 60));

  return {
    valid: !issues.some((iss) => iss.severity === 'error'),
    issues,
    forwardNodePath: fwdResult.nodePath,
    reverseNodePath: revNodePath,
    distanceKm: distKm,
    estimatedMinutes,
  };
}
