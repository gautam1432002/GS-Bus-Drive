import * as THREE from 'three';
import { BUS_ARCHETYPES, ROAD_CLASS_SPECS } from '../../store/constants';
import {
  BusArchetype,
  HudTelemetry,
  MinimapBus,
  OrbitTarget,
  RimFinish,
  RouteDef,
  TimeOfDay,
  TransmissionGear,
  TripSummary,
} from '../../types/game';
import { disposeObjectTree } from '../assets/disposeObject';
import { SoundEngine } from '../audio/SoundEngine';
import { buildProceduralBus, getDestinationTexture } from '../vehicles/BusBuilder';
import { TrafficCarRig, TrafficVehicleClass, buildTrafficVehicle } from '../vehicles/TrafficBuilder';
import {
  MechanicalRig,
  VehicleDynamicState,
  createVehicleDynamicState,
  updateVehicleMechanics,
} from '../vehicles/VehiclePhysics';
import { createLabelSprite } from '../world/DistrictBuildings';
import { getSignalState } from '../world/SignalController';
import { TERMINALS } from '../world/TerminalBuilder';
import { NODE_MAP, WORLD_EDGES, WORLD_NODES, getDriveSurfaceHeight, getEdgeSpline } from '../world/WorldGraph';
import {
  CompiledRouteTrajectory,
  DirectedLanePath,
  DirectedStopTarget,
  TrajectorySample,
  clearRouteTrajectoryCache,
  compileRouteTrajectory,
  sampleCompiledTrajectory,
} from './Pathfinding';

export type StopState = 'CRUISING' | 'PULLING_IN' | 'STOPPED' | 'MERGING_OUT';

interface ActiveRoute {
  def: RouteDef;
  trajectory: CompiledRouteTrajectory;
  stripGroup: THREE.Group;
  buses: AiBusEntity[];
  pendingDispatch: [number, number];
  nextDispatchTime: [number, number];
}

interface AiBusEntity {
  id: number;
  route: ActiveRoute;
  rig: MechanicalRig;
  dyn: VehicleDynamicState;
  archetype: BusArchetype;
  leg: 'outbound' | 'inbound';
  s: number;
  v: number;
  stopState: StopState;
  haltTimer: number;
  nextStopIdx: number;
  completedStopIndices: Set<number>;
  activeStopTarget: DirectedStopTarget | null;
  activeQueueKey: string | null;
  worldX: number;
  worldY: number;
  worldZ: number;
  worldYaw: number;
  load: number;
  origin: 0 | 1;
  braking: boolean;
  steerInput: number;
  leftInd: boolean;
  rightInd: boolean;
  mergeWaitTimer: number;
  stuckTimer: number;
}

interface PlayerBusEntity {
  route: ActiveRoute;
  rig: MechanicalRig;
  dyn: VehicleDynamicState;
  archetype: BusArchetype;
  x: number;
  y: number;
  z: number;
  rotY: number;
  v: number;
  steer: number;
  gear: TransmissionGear;
  handbrake: boolean;
  leftInd: boolean;
  rightInd: boolean;
  hazards: boolean;
  nextStopIdx: number;
  servicedIdx: number;
  load: number;
  haltTimer: number;
  braking: boolean;
  manualDoors: boolean;
  manualLights: boolean;
  lastSignalNodeId: string;
  indicatorTimer: number;
}

interface TrafficEntity {
  rig: TrafficCarRig;
  edgeIndex: number;
  dir: 1 | -1;
  s: number;
  v: number;
  maxV: number;
  wheelSpin: number;
}

export interface SimulationCallbacks {
  onTelemetry: (t: Partial<HudTelemetry>) => void;
  onMinimap: (buses: MinimapBus[]) => void;
  onToast: (text: string, color?: string) => void;
  onTripEnd: (summary: TripSummary) => void;
  onOrbitTargets: (targets: OrbitTarget[]) => void;
}

interface EdgeAdjEntry {
  edgeIdx: number;
  dir: 1 | -1;
}

interface EdgeAabb {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
  maxLat: number;
}

// Precomputed zero-allocation lookup tables for traffic and drivable surface tests
const NODE_ADJACENCY = new Map<string, EdgeAdjEntry[]>();
const EDGE_AABBS: EdgeAabb[] = [];
const SIGNAL_NODES = WORLD_NODES.filter((n) => n.kind === 'signal' || n.kind === 'square');

(function initStaticWorldLookups() {
  for (let i = 0; i < WORLD_EDGES.length; i++) {
    const edge = WORLD_EDGES[i];
    const fromList = NODE_ADJACENCY.get(edge.from) || [];
    fromList.push({ edgeIdx: i, dir: 1 });
    NODE_ADJACENCY.set(edge.from, fromList);

    const toList = NODE_ADJACENCY.get(edge.to) || [];
    toList.push({ edgeIdx: i, dir: -1 });
    NODE_ADJACENCY.set(edge.to, toList);

    const spec = ROAD_CLASS_SPECS[edge.roadClass];
    const maxLat = (spec.lanes * spec.laneWidth + spec.medianWidth) * 0.5 + 4.4;
    const { samples } = getEdgeSpline(edge.id);
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let k = 0; k < samples.length; k++) {
      const sp = samples[k];
      if (sp.x < minX) minX = sp.x;
      if (sp.x > maxX) maxX = sp.x;
      if (sp.z < minZ) minZ = sp.z;
      if (sp.z > maxZ) maxZ = sp.z;
      if (sp.y < minY) minY = sp.y;
      if (sp.y > maxY) maxY = sp.y;
    }
    EDGE_AABBS.push({
      minX: minX - maxLat,
      maxX: maxX + maxLat,
      minZ: minZ - maxLat,
      maxZ: maxZ + maxLat,
      minY: minY - 3.5,
      maxY: maxY + 3.5,
      maxLat,
    });
  }
})();

export class SimulationEngine {
  public rootGroup = new THREE.Group();
  public routesList: ActiveRoute[] = [];
  public aiFleet: AiBusEntity[] = [];
  public player: PlayerBusEntity | null = null;
  public followedBus: AiBusEntity | null = null;
  public traffic: TrafficEntity[] = [];

  public simTime = 0;
  public score = 0;
  public passengersServed = 0;
  public redLightViolations = 0;

  private nextBusEntityId = 1;
  private stopQueues = new Map<string, number[]>();
  private signalCycleSpeed = 1.0;
  private trafficDensity = 36;
  private routeFilter: string | null = null;
  private categoryFilter: 'all' | 'city' | 'intercity' = 'all';
  private showRouteStrips = true;
  private timeOfDay: TimeOfDay = 0;
  private hudTimer = 0;
  private callbacks: SimulationCallbacks;

  // Reusable scratch buffers to eliminate per-frame heap allocations
  private _poseScratch: TrajectorySample = { x: 0, y: 0, z: 0, dx: 0, dz: -1, curvature: 0 };
  private _sampleScratch: TrajectorySample = { x: 0, y: 0, z: 0, dx: 0, dz: -1, curvature: 0 };
  private _trafficPt = new THREE.Vector3();
  private _trafficTan = new THREE.Vector3();

  constructor(callbacks: SimulationCallbacks) {
    this.callbacks = callbacks;
  }

  public initSession(opts: {
    routes: RouteDef[];
    selectedRouteId: string;
    isDrivingMode: boolean;
    busModel: number;
    livery: [string, string, string];
    rimFinish: RimFinish;
    fleetPaintRule: 0 | 1;
    trafficDensity: number;
    signalCycleSpeed: number;
    timeOfDay: TimeOfDay;
  }): void {
    this.dispose();
    clearRouteTrajectoryCache();
    this.simTime = 0;
    this.score = 0;
    this.passengersServed = 0;
    this.redLightViolations = 0;
    this.trafficDensity = Math.min(200, Math.max(0, opts.trafficDensity));
    this.signalCycleSpeed = opts.signalCycleSpeed;
    this.timeOfDay = opts.timeOfDay;
    this.routeFilter = null;
    this.followedBus = null;

    const activeDefs = opts.routes.filter(
      (r) => r.active !== false || (opts.isDrivingMode && r.id === opts.selectedRouteId)
    );
    const spawnDefs = activeDefs.length > 0 ? activeDefs : opts.routes.slice(0, 1);
    this.routesList = spawnDefs.map((def) => this.createActiveRoute(def));

    // Spawn Outbound (origin 1, Start -> End) and Inbound (origin 0, End -> Start) on right-hand main lanes
    for (const active of this.routesList) {
      const r = active.def;
      const outLen = active.trajectory.outbound.totalLength;
      const inLen = active.trajectory.inbound.totalLength;

      if (outLen >= 20) {
        for (let i = 0; i < r.fleetStart; i++) {
          const s = (outLen * (i + 0.35)) / Math.max(1, r.fleetStart + 0.8);
          this.spawnAiBus(active, 'outbound', s, 1, opts);
        }
      }
      if (r.directionMode !== 'one-way' && inLen >= 20) {
        for (let i = 0; i < r.fleetEnd; i++) {
          const s = (inLen * (i + 0.35)) / Math.max(1, r.fleetEnd + 0.8);
          this.spawnAiBus(active, 'inbound', s, 0, opts);
        }
      }
    }

    if (opts.isDrivingMode && this.routesList.length > 0) {
      const targetRoute =
        this.routesList.find((r) => r.def.id === opts.selectedRouteId) || this.routesList[0];
      const legTraj = targetRoute.trajectory.outbound;
      const startStop = legTraj.stopArcPositions[0];
      const p0 = sampleCompiledTrajectory(legTraj, 6, this._poseScratch);

      const archIdx =
        targetRoute.def.category === 'city'
          ? opts.busModel <= 1
            ? opts.busModel
            : 0
          : opts.busModel >= 2
          ? opts.busModel
          : 2;
      const archetype = BUS_ARCHETYPES[archIdx] || BUS_ARCHETYPES[0];

      const rig = buildProceduralBus({
        archetype,
        livery: targetRoute.def.livery || opts.livery,
        rimFinish: targetRoute.def.rimFinish || opts.rimFinish,
        displayText: `${targetRoute.def.id} > ${targetRoute.def.toTerminalId.toUpperCase()}`,
        withHeadlightSpot: true,
      });

      const sx = startStop ? startStop.x : p0.x;
      const sz = startStop ? startStop.z : p0.z;
      const sy = startStop ? startStop.y : getDriveSurfaceHeight(sx, sz);
      const yaw = Math.atan2(-p0.dx, -p0.dz);

      rig.root.position.set(sx, sy, sz);
      rig.root.rotation.y = yaw;
      this.rootGroup.add(rig.root);

      this.player = {
        route: targetRoute,
        rig,
        dyn: createVehicleDynamicState(),
        archetype,
        x: sx,
        y: sy,
        z: sz,
        rotY: yaw,
        v: 0,
        steer: 0,
        gear: 'D',
        handbrake: false,
        leftInd: false,
        rightInd: false,
        hazards: false,
        nextStopIdx: Math.min(1, legTraj.stopArcPositions.length - 1),
        servicedIdx: 0,
        load: 0,
        haltTimer: Math.max(0.5, targetRoute.def.turnaroundWait * 0.35),
        braking: true,
        manualDoors: false,
        manualLights: opts.timeOfDay > 0,
        lastSignalNodeId: '',
        indicatorTimer: 0,
      };

      SoundEngine.startEngine(targetRoute.def.category);
    } else {
      this.followedBus = this.aiFleet[0] || null;
      SoundEngine.stopEngine();
    }

    this.buildTraffic(this.trafficDensity);
    this.emitOrbitTargets();
  }

  private emitOrbitTargets(): void {
    const targets: OrbitTarget[] = [
      ...WORLD_NODES.filter((n) => n.kind === 'square' || n.kind === 'village').map((n) => ({
        name: n.name,
        x: n.x,
        y: n.y + 4,
        z: n.z,
        radius: n.kind === 'square' ? 46 : 75,
      })),
      ...TERMINALS.map((t) => ({
        name: t.name,
        x: t.x,
        y: 6,
        z: t.z,
        radius: 68,
      })),
    ];
    this.callbacks.onOrbitTargets(targets);
  }

  private buildLaneStripMesh(leg: DirectedLanePath, color: string): THREE.Mesh | null {
    const wps = leg.waypoints;
    if (wps.length < 2) return null;

    const positions: number[] = [];
    const indices: number[] = [];
    const halfW = 0.42;

    for (let i = 0; i < wps.length; i++) {
      const w = wps[i];
      const nx = -w.tz;
      const nz = w.tx;
      const y = w.y + 0.075;
      positions.push(
        w.x - nx * halfW,
        y,
        w.z - nz * halfW,
        w.x + nx * halfW,
        y,
        w.z + nz * halfW
      );
      if (i < wps.length - 1) {
        const v0 = i * 2;
        indices.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const stripMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    return new THREE.Mesh(geo, stripMat);
  }

  private addSingleStopMarkers(
    stripGroup: THREE.Group,
    leg: DirectedLanePath,
    color: string,
    placedKeys: Set<string>
  ): void {
    const stops = leg.stopArcPositions;
    if (stops.length <= 2) return;

    const fillMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
    });
    const borderMat = new THREE.LineBasicMaterial({ color });

    for (let i = 1; i < stops.length - 1; i++) {
      const st = stops[i];
      if (!st.isBay) continue;
      const key = st.bayDef ? st.bayDef.id : `${Math.round(st.x)}:${Math.round(st.z)}`;
      if (placedKeys.has(key)) continue;
      placedKeys.add(key);

      const boxGeo = new THREE.PlaneGeometry(3.4, 12.6);
      const boxMesh = new THREE.Mesh(boxGeo, fillMat);
      boxMesh.rotation.order = 'YXZ';
      boxMesh.rotation.y = st.yaw;
      boxMesh.rotation.x = -Math.PI / 2;
      boxMesh.position.set(st.x, st.y + 0.055, st.z);

      const edgeGeo = new THREE.EdgesGeometry(boxGeo);
      const edgeLine = new THREE.LineSegments(edgeGeo, borderMat);
      edgeLine.rotation.order = 'YXZ';
      edgeLine.rotation.y = st.yaw;
      edgeLine.rotation.x = -Math.PI / 2;
      edgeLine.position.set(st.x, st.y + 0.06, st.z);

      stripGroup.add(boxMesh, edgeLine);
    }
  }

  private createActiveRoute(def: RouteDef): ActiveRoute {
    const trajectory = compileRouteTrajectory(def);
    const stripGroup = new THREE.Group();

    const outMesh = this.buildLaneStripMesh(trajectory.outbound, def.color);
    if (outMesh) stripGroup.add(outMesh);
    const inMesh = this.buildLaneStripMesh(trajectory.inbound, def.color);
    if (inMesh) stripGroup.add(inMesh);

    const placedStopKeys = new Set<string>();
    this.addSingleStopMarkers(stripGroup, trajectory.outbound, def.color, placedStopKeys);
    this.addSingleStopMarkers(stripGroup, trajectory.inbound, def.color, placedStopKeys);

    stripGroup.visible = this.showRouteStrips;
    this.rootGroup.add(stripGroup);
    return {
      def,
      trajectory,
      stripGroup,
      buses: [],
      pendingDispatch: [0, 0],
      nextDispatchTime: [0, 0],
    };
  }

  private getStopQueueKey(bus: AiBusEntity, stopTarget: DirectedStopTarget): string {
    return stopTarget.bayDef
      ? stopTarget.bayDef.id
      : `${bus.route.def.id}:${bus.leg}:${stopTarget.stopIndex}`;
  }

  private enqueueStop(queueKey: string, busId: number): number {
    let q = this.stopQueues.get(queueKey);
    if (!q) {
      q = [];
      this.stopQueues.set(queueKey, q);
    }
    let idx = q.indexOf(busId);
    if (idx === -1) {
      if (q.length < 32) {
        q.push(busId);
        idx = q.length - 1;
      } else {
        return q.length;
      }
    }
    return idx;
  }

  private releaseStopQueue(bus: AiBusEntity): void {
    if (bus.activeQueueKey) {
      const q = this.stopQueues.get(bus.activeQueueKey);
      if (q) {
        const idx = q.indexOf(bus.id);
        if (idx !== -1) q.splice(idx, 1);
        if (q.length === 0) this.stopQueues.delete(bus.activeQueueKey);
      }
      bus.activeQueueKey = null;
    }
    // Also clean from any waiting queues this bus belonged to
    for (const [k, q] of this.stopQueues.entries()) {
      const idx = q.indexOf(bus.id);
      if (idx !== -1) {
        q.splice(idx, 1);
        if (q.length === 0) this.stopQueues.delete(k);
      }
    }
  }

  private spawnAiBus(
    route: ActiveRoute,
    leg: 'outbound' | 'inbound',
    s: number,
    origin: 0 | 1,
    opts: {
      busModel: number;
      livery: [string, string, string];
      rimFinish: RimFinish;
      fleetPaintRule: 0 | 1;
    }
  ): AiBusEntity {
    const archIdx = route.def.busModel ?? (route.def.category === 'city' ? 0 : 2);
    const baseArch = BUS_ARCHETYPES[archIdx] || BUS_ARCHETYPES[0];
    const archetype: BusArchetype = { ...baseArch, topSpeed: route.def.speed };
    const livery: [string, string, string] =
      opts.fleetPaintRule === 1
        ? opts.livery
        : route.def.livery || [route.def.color, '#f8fafc', '#1e293b'];

    const destLabel = leg === 'outbound' ? route.def.toTerminalId : route.def.fromTerminalId;
    const rig = buildProceduralBus({
      archetype,
      livery,
      rimFinish: route.def.rimFinish || opts.rimFinish,
      displayText: `${route.def.id} > ${destLabel}`.toUpperCase(),
      withHeadlightSpot: false,
    });

    const badge = createLabelSprite(route.def.id.split(' ')[0], 4.6, '#ffffff', route.def.color);
    badge.position.set(0, archetype.height + 1.3, 0);
    rig.root.add(badge);

    rig.root.visible = this.isRouteVisible(route.def);
    this.rootGroup.add(rig.root);

    const legTraj = route.trajectory[leg];
    const pose = sampleCompiledTrajectory(legTraj, s, this._poseScratch);
    const nextStopIdx = this.findNextStopIndex(legTraj, s);
    const completedStopIndices = new Set<number>();
    for (let i = 0; i < nextStopIdx; i++) completedStopIndices.add(i);

    const bus: AiBusEntity = {
      id: this.nextBusEntityId++,
      route,
      rig,
      dyn: createVehicleDynamicState(),
      archetype,
      leg,
      s,
      v: 0,
      stopState: 'CRUISING',
      haltTimer: 0,
      nextStopIdx,
      completedStopIndices,
      activeStopTarget: null,
      activeQueueKey: null,
      worldX: pose.x,
      worldY: pose.y,
      worldZ: pose.z,
      worldYaw: Math.atan2(-pose.dx, -pose.dz),
      load: Math.floor(Math.random() * archetype.capacity * 0.55),
      origin,
      braking: false,
      steerInput: 0,
      leftInd: false,
      rightInd: false,
      mergeWaitTimer: 0,
      stuckTimer: 0,
    };

    rig.root.position.set(bus.worldX, bus.worldY, bus.worldZ);
    rig.root.rotation.y = bus.worldYaw;
    route.buses.push(bus);
    this.aiFleet.push(bus);
    return bus;
  }

  private findNextStopIndex(legTraj: DirectedLanePath, s: number): number {
    const stops = legTraj.stopArcPositions;
    if (stops.length === 0) return 0;
    for (let i = 1; i < stops.length; i++) {
      if (stops[i].entryS > s + 2) return i;
    }
    return stops.length - 1;
  }

  private syncAiBusTransform(bus: AiBusEntity, snap: boolean, dt: number): void {
    const m = bus.rig.root;
    const k = snap ? 1 : Math.min(1, dt * 12);
    m.position.x += (bus.worldX - m.position.x) * k;
    m.position.y += (bus.worldY - m.position.y) * Math.min(1, snap ? 1 : dt * 16);
    m.position.z += (bus.worldZ - m.position.z) * k;

    let diff = bus.worldYaw - m.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    m.rotation.y += diff * (snap ? 1 : Math.min(1, dt * 10));
  }

  private buildTraffic(count: number): void {
    const capped = Math.min(200, Math.max(0, count));
    const classes: TrafficVehicleClass[] = ['sedan', 'suv', 'hatchback', 'van', 'taxi'];
    for (let i = 0; i < capped; i++) {
      const cls = classes[i % classes.length];
      const rig = buildTrafficVehicle(cls, i);
      this.rootGroup.add(rig.root);

      const edgeIndex = i % WORLD_EDGES.length;
      const len = getEdgeSpline(WORLD_EDGES[edgeIndex].id).length;
      this.traffic.push({
        rig,
        edgeIndex,
        dir: i % 2 === 0 ? 1 : -1,
        s: Math.random() * len,
        v: 0,
        maxV: 10 + Math.random() * 8,
        wheelSpin: 0,
      });
    }
  }

  public setTrafficDensity(count: number): void {
    const capped = Math.min(200, Math.max(0, count));
    this.trafficDensity = capped;
    const classes: TrafficVehicleClass[] = ['sedan', 'suv', 'hatchback', 'van', 'taxi'];
    let guard = 0;
    while (this.traffic.length < capped && guard < 200) {
      guard++;
      const i = this.traffic.length;
      const cls = classes[i % classes.length];
      const rig = buildTrafficVehicle(cls, i);
      this.rootGroup.add(rig.root);
      const edgeIndex = i % WORLD_EDGES.length;
      const len = getEdgeSpline(WORLD_EDGES[edgeIndex].id).length;
      this.traffic.push({
        rig,
        edgeIndex,
        dir: i % 2 === 0 ? 1 : -1,
        s: Math.random() * len,
        v: 0,
        maxV: 10 + Math.random() * 8,
        wheelSpin: 0,
      });
    }
    for (let i = 0; i < this.traffic.length; i++) {
      this.traffic[i].rig.root.visible = i < capped;
    }
  }

  private isRouteVisible(def: RouteDef): boolean {
    if (this.routeFilter && this.routeFilter !== def.id) return false;
    if (this.categoryFilter !== 'all' && def.category !== this.categoryFilter) return false;
    return true;
  }

  public setShowRouteStrips(show: boolean): void {
    this.showRouteStrips = show;
    for (let i = 0; i < this.routesList.length; i++) {
      const r = this.routesList[i];
      r.stripGroup.visible = show && this.isRouteVisible(r.def);
    }
  }

  public setRouteFilter(
    routeId: string | null,
    categoryFilter: 'all' | 'city' | 'intercity' = this.categoryFilter
  ): void {
    this.routeFilter = routeId;
    this.categoryFilter = categoryFilter;
    for (let i = 0; i < this.routesList.length; i++) {
      const r = this.routesList[i];
      r.stripGroup.visible = this.showRouteStrips && this.isRouteVisible(r.def);
    }
    for (let i = 0; i < this.aiFleet.length; i++) {
      const b = this.aiFleet[i];
      b.rig.root.visible = this.isRouteVisible(b.route.def);
    }
    if (this.followedBus && !this.followedBus.rig.root.visible) {
      this.followedBus = this.aiFleet.find((b) => b.rig.root.visible) || null;
    }
  }

  public cycleFollowedBus(delta: number): void {
    const visible = this.aiFleet.filter((b) => b.rig.root.visible);
    if (visible.length === 0) return;
    const idx = this.followedBus ? visible.indexOf(this.followedBus) : -1;
    const nextIdx = (((idx + delta) % visible.length) + visible.length) % visible.length;
    this.followedBus = visible[nextIdx];
  }

  public applyFleetAdjust(routeId: string, origin: 0 | 1, delta: number): void {
    const active = this.routesList.find((r) => r.def.id === routeId);
    if (!active) return;

    if (delta > 0) {
      active.pendingDispatch[origin] += Math.min(20, delta);
    } else {
      let toRemove = Math.min(50, Math.abs(delta));
      let guard = 0;
      while (toRemove > 0 && guard < 50) {
        guard++;
        if (active.pendingDispatch[origin] > 0) {
          active.pendingDispatch[origin]--;
        } else {
          let victim: AiBusEntity | undefined;
          for (let i = active.buses.length - 1; i >= 0; i--) {
            if (active.buses[i].origin === origin) {
              victim = active.buses[i];
              break;
            }
          }
          if (victim) {
            this.releaseStopQueue(victim);
            this.rootGroup.remove(victim.rig.root);
            disposeObjectTree(victim.rig.root);
            const rIdx = active.buses.indexOf(victim);
            if (rIdx !== -1) active.buses.splice(rIdx, 1);
            const fIdx = this.aiFleet.indexOf(victim);
            if (fIdx !== -1) this.aiFleet.splice(fIdx, 1);
            if (this.followedBus === victim) {
              this.followedBus = this.aiFleet.find((b) => b.rig.root.visible) || null;
            }
          }
        }
        toRemove--;
      }
    }
  }

  public step(
    rawDt: number,
    opts: {
      paused: boolean;
      simSpeed: number;
      keys: Record<string, boolean>;
      timeOfDay: TimeOfDay;
      busModel: number;
      livery: [string, string, string];
      rimFinish: RimFinish;
      fleetPaintRule: 0 | 1;
      wipersOn: boolean;
      inCockpit: boolean;
    }
  ): void {
    this.timeOfDay = opts.timeOfDay;
    const lightsOn = opts.timeOfDay > 0;
    const clampedDt = Math.min(Math.max(rawDt, 0), 0.05);

    if (!opts.paused) {
      // Capped substeps & total sim delta so 10x speed or tab-focus spikes never freeze CPU
      const totalSimDt = Math.min(0.24, clampedDt * opts.simSpeed);
      const substeps = opts.simSpeed <= 1 ? 1 : opts.simSpeed <= 2 ? 2 : 4;
      const subDt = totalSimDt / substeps;
      for (let sub = 0; sub < substeps; sub++) {
        this.simTick(subDt, opts);
      }
      if (this.player) {
        this.stepPlayerBus(clampedDt, opts.keys);
      }
    }

    for (let i = 0; i < this.aiFleet.length; i++) {
      const b = this.aiFleet[i];
      if (!opts.paused) {
        this.syncAiBusTransform(b, opts.simSpeed > 2, clampedDt);
      }
      const doorsOpen = b.stopState === 'STOPPED';
      updateVehicleMechanics(b.rig, b.dyn, {
        velocity: b.v,
        steerInput: b.steerInput,
        gear: 'D',
        braking: b.braking,
        doorsOpen,
        kneeling: doorsOpen,
        lightsOn,
        wipersOn: false,
        leftIndicator: b.leftInd,
        rightIndicator: b.rightInd,
        hazards: doorsOpen,
        wheelbase: b.archetype.wheelbase,
        dt: clampedDt,
        simTime: this.simTime,
      });
      this.syncPassengerMeshes(b.rig, b.load, b.archetype.capacity);
    }

    if (this.player) {
      const p = this.player;
      const doorsOpen = p.haltTimer > 0 || (p.manualDoors && Math.abs(p.v) < 0.5);
      const legTraj = p.route.trajectory.outbound;
      const nextStop = legTraj.stopArcPositions[p.nextStopIdx];
      updateVehicleMechanics(p.rig, p.dyn, {
        velocity: p.v,
        steerInput: p.steer,
        gear: p.gear,
        braking: p.braking,
        doorsOpen,
        kneeling: doorsOpen,
        lightsOn: p.manualLights || lightsOn,
        wipersOn: opts.wipersOn,
        leftIndicator: p.leftInd,
        rightIndicator: p.rightInd,
        hazards: p.hazards || doorsOpen,
        nextStopName: nextStop?.stop.name || '',
        wheelbase: p.archetype.wheelbase,
        dt: clampedDt,
        simTime: this.simTime,
      });
      this.syncPassengerMeshes(p.rig, p.load, p.archetype.capacity);
      SoundEngine.updateEngine(Math.abs(p.v), opts.paused, opts.inCockpit);

      if (p.leftInd || p.rightInd || p.hazards) {
        p.indicatorTimer += clampedDt;
        if (p.indicatorTimer >= 0.42) {
          p.indicatorTimer = 0;
          SoundEngine.playIndicatorTick();
        }
      }
    }

    if (!this.followedBus && !this.player) {
      this.followedBus = this.aiFleet.find((b) => b.rig.root.visible) || null;
    }

    this.hudTimer -= clampedDt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.1;
      this.emitHudAndMinimap();
    }
  }

  private simTick(
    dt: number,
    opts: {
      busModel: number;
      livery: [string, string, string];
      rimFinish: RimFinish;
      fleetPaintRule: 0 | 1;
    }
  ): void {
    this.simTime += dt;

    for (let rIdx = 0; rIdx < this.routesList.length; rIdx++) {
      const active = this.routesList[rIdx];
      for (const origin of [1, 0] as const) {
        if (origin === 0 && active.def.directionMode === 'one-way') continue;
        if (active.pendingDispatch[origin] > 0 && this.simTime >= active.nextDispatchTime[origin]) {
          const leg: 'outbound' | 'inbound' = origin === 1 ? 'outbound' : 'inbound';
          const legTraj = active.trajectory[leg];
          const pose = sampleCompiledTrajectory(legTraj, 6, this._poseScratch);

          let clear = true;
          for (let i = 0; i < this.aiFleet.length; i++) {
            const p = this.aiFleet[i].rig.root.position;
            if (Math.hypot(p.x - pose.x, p.z - pose.z) <= 16 && Math.abs(p.y - pose.y) <= 3.5) {
              clear = false;
              break;
            }
          }
          if (clear && this.player) {
            if (
              Math.hypot(this.player.x - pose.x, this.player.z - pose.z) <= 16 &&
              Math.abs(this.player.y - pose.y) <= 3.5
            ) {
              clear = false;
            }
          }
          if (clear) {
            this.spawnAiBus(active, leg, 6, origin, opts);
            active.pendingDispatch[origin]--;
            active.nextDispatchTime[origin] = this.simTime + active.def.dispatchFreq;
          }
        }
      }
    }

    const activeTrafficCount = Math.min(this.trafficDensity, this.traffic.length);
    for (let i = 0; i < activeTrafficCount; i++) {
      this.stepTrafficCar(this.traffic[i], dt, activeTrafficCount);
    }

    for (let i = 0; i < this.aiFleet.length; i++) {
      this.stepAiBus(this.aiFleet[i], dt, activeTrafficCount);
    }
  }

  private stepTrafficCar(c: TrafficEntity, dt: number, activeTrafficCount: number): void {
    const edge = WORLD_EDGES[c.edgeIndex];
    const spec = ROAD_CLASS_SPECS[edge.roadClass];
    const { curve, length } = getEdgeSpline(edge.id);
    const laneOff = spec.medianWidth * 0.5 + spec.laneWidth * 0.5;

    let vt = Math.min(c.maxV, spec.speedLimit);
    const distToEnd = c.dir > 0 ? length - c.s : c.s;
    const targetNodeId = c.dir > 0 ? edge.to : edge.from;
    const targetNode = NODE_MAP.get(targetNodeId);

    if (targetNode && (targetNode.kind === 'signal' || targetNode.kind === 'square')) {
      curve.getTangentAt(c.dir > 0 ? 0.96 : 0.04, this._trafficTan);
      const tx = this._trafficTan.x * c.dir;
      const tz = this._trafficTan.z * c.dir;
      const sig = getSignalState(targetNode.id, tx, tz, this.simTime, this.signalCycleSpeed);
      const stopBuf = targetNode.kind === 'square' ? (targetNode.squareRadius || 28) + 5 : 18;
      if (sig.state === 'stop' || (sig.state === 'slow' && distToEnd > stopBuf + 4)) {
        vt = Math.min(vt, Math.max(0, distToEnd - stopBuf) * 0.72);
      }
    }

    for (let j = 0; j < activeTrafficCount; j++) {
      const o = this.traffic[j];
      if (o !== c && o.edgeIndex === c.edgeIndex && o.dir === c.dir) {
        const gap = (o.s - c.s) * c.dir;
        if (gap > 0 && gap < 14) {
          vt = Math.min(vt, Math.max(0, gap - 6.5) * 0.85);
        }
      }
    }

    c.v += Math.max(-14 * dt, Math.min(6 * dt, vt - c.v));
    c.s += c.dir * c.v * dt;

    if (c.s > length - 8 || c.s < 8) {
      const nodeId = c.s > length - 8 ? edge.to : edge.from;
      const adj = NODE_ADJACENCY.get(nodeId);
      if (adj && adj.length > 0) {
        let pickIdx = -1;
        let pickCount = 0;
        for (let k = 0; k < adj.length; k++) {
          if (adj[k].edgeIdx !== c.edgeIndex) {
            pickCount++;
            if (Math.random() * pickCount < 1) pickIdx = k;
          }
        }
        if (pickIdx !== -1) {
          const pick = adj[pickIdx];
          c.edgeIndex = pick.edgeIdx;
          c.dir = pick.dir;
          const nLen = getEdgeSpline(WORLD_EDGES[pick.edgeIdx].id).length;
          c.s = c.dir > 0 ? 12 : nLen - 12;
        } else {
          c.dir = (c.dir * -1) as 1 | -1;
          c.s = THREE.MathUtils.clamp(c.s, 10, length - 10);
        }
      } else {
        c.dir = (c.dir * -1) as 1 | -1;
        c.s = THREE.MathUtils.clamp(c.s, 10, length - 10);
      }
    }

    const curCurve = getEdgeSpline(WORLD_EDGES[c.edgeIndex].id);
    const u = THREE.MathUtils.clamp(c.s / curCurve.length, 0, 1);
    curCurve.curve.getPointAt(u, this._trafficPt);
    curCurve.curve.getTangentAt(u, this._trafficTan);
    const lXZ = Math.hypot(this._trafficTan.x, this._trafficTan.z) || 1;
    const tx = (this._trafficTan.x / lXZ) * c.dir;
    const tz = (this._trafficTan.z / lXZ) * c.dir;
    const rx = -tz;
    const rz = tx;

    c.rig.root.position.set(this._trafficPt.x + rx * laneOff, this._trafficPt.y, this._trafficPt.z + rz * laneOff);
    c.rig.root.rotation.y = Math.atan2(-tx, -tz);
    c.wheelSpin -= (c.v * dt) / 0.36;
    for (let w = 0; w < c.rig.wheels.length; w++) {
      c.rig.wheels[w].rotation.x = c.wheelSpin;
    }
    c.rig.brakeMat.emissiveIntensity = vt < c.v - 0.5 || c.v < 0.3 ? 2.2 : 0.15;
    c.rig.headlightMat.emissiveIntensity = this.timeOfDay > 0 ? 2.4 : 0.35;
  }

  private computeForwardCollisionLimit(
    b: AiBusEntity,
    bx: number,
    by: number,
    bz: number,
    fdx: number,
    fdz: number,
    vt: number,
    activeTrafficCount: number
  ): number {
    let minVt = vt;

    for (let i = 0; i < this.aiFleet.length; i++) {
      const o = this.aiFleet[i];
      if (o === b || !o.rig.root.visible) continue;
      if (Math.abs(o.worldY - by) >= 3.5) continue;
      const rx = o.worldX - bx;
      const rz = o.worldZ - bz;
      const along = rx * fdx + rz * fdz;
      const lat = Math.abs(rx * fdz - rz * fdx);
      if (along > 0 && along < 28 && lat < 3.4) {
        const odx = -Math.sin(o.worldYaw);
        const odz = -Math.cos(o.worldYaw);
        if (fdx * odx + fdz * odz > -0.25) {
          const minGap = b.archetype.length * 0.5 + o.archetype.length * 0.5 + 3.8;
          minVt = Math.min(minVt, Math.max(0, along - minGap) * 0.85);
        }
      }
    }

    for (let i = 0; i < activeTrafficCount; i++) {
      const t = this.traffic[i];
      const pos = t.rig.root.position;
      if (Math.abs(pos.y - by) >= 3.5) continue;
      const rx = pos.x - bx;
      const rz = pos.z - bz;
      const along = rx * fdx + rz * fdz;
      const lat = Math.abs(rx * fdz - rz * fdx);
      if (along > 0 && along < 26 && lat < 3.2) {
        const odx = -Math.sin(t.rig.root.rotation.y);
        const odz = -Math.cos(t.rig.root.rotation.y);
        if (fdx * odx + fdz * odz > -0.25) {
          const minGap = b.archetype.length * 0.5 + t.rig.length * 0.5 + 3.5;
          minVt = Math.min(minVt, Math.max(0, along - minGap) * 0.85);
        }
      }
    }

    if (this.player && Math.abs(this.player.y - by) < 3.5) {
      const p = this.player;
      const rx = p.x - bx;
      const rz = p.z - bz;
      const along = rx * fdx + rz * fdz;
      const lat = Math.abs(rx * fdz - rz * fdx);
      if (along > 0 && along < 28 && lat < 3.4) {
        const odx = -Math.sin(p.rotY);
        const odz = -Math.cos(p.rotY);
        if (fdx * odx + fdz * odz > -0.25) {
          const minGap = b.archetype.length * 0.5 + p.archetype.length * 0.5 + 3.8;
          minVt = Math.min(minVt, Math.max(0, along - minGap) * 0.85);
        }
      }
    }

    return minVt;
  }

  private stepAiBus(b: AiBusEntity, dt: number, activeTrafficCount: number): void {
    const legTraj = b.route.trajectory[b.leg];
    const stops = legTraj.stopArcPositions;
    if (stops.length === 0) return;

    const targetStop = stops[b.nextStopIdx];
    const isTerminalEnd = b.nextStopIdx >= stops.length - 1;

    // ------------------------------------------------------------------------
    // STATE: STOPPED (Halted cleanly inside stop bay / terminal)
    // ------------------------------------------------------------------------
    if (b.stopState === 'STOPPED') {
      b.v = 0;
      b.braking = true;
      b.leftInd = false;
      b.rightInd = false;
      b.steerInput *= Math.max(0, 1 - dt * 8);
      b.haltTimer -= dt;

      if (b.haltTimer <= 0) {
        if (isTerminalEnd) {
          // Flip leg for bidirectional or cleanly loop back to Start for one-way routes
          this.releaseStopQueue(b);
          b.activeStopTarget = null;
          b.completedStopIndices.clear();
          const isOneWay = b.route.def.directionMode === 'one-way';
          b.leg = isOneWay ? 'outbound' : b.leg === 'outbound' ? 'inbound' : 'outbound';
          b.s = 2;
          const nextTraj = b.route.trajectory[b.leg];
          b.nextStopIdx = Math.min(1, nextTraj.stopArcPositions.length - 1);
          b.stopState = 'CRUISING';

          const pose = sampleCompiledTrajectory(nextTraj, b.s, this._poseScratch);
          b.worldX = pose.x;
          b.worldY = pose.y;
          b.worldZ = pose.z;
          b.worldYaw = Math.atan2(-pose.dx, -pose.dz);
          this.syncAiBusTransform(b, true, dt);

          const destCode = b.leg === 'outbound' ? b.route.def.toTerminalId : b.route.def.fromTerminalId;
          const destTex = getDestinationTexture(`${b.route.def.id} > ${destCode}`.toUpperCase());
          for (let k = 0; k < b.rig.destinationBoards.length; k++) {
            const mat = b.rig.destinationBoards[k].material as THREE.MeshBasicMaterial;
            mat.map = destTex;
            mat.needsUpdate = true;
          }
        } else {
          // IMMEDIATELY mark completed and advance index BEFORE merging out (cannot re-trigger!)
          b.completedStopIndices.add(b.nextStopIdx);
          b.nextStopIdx = Math.min(stops.length - 1, b.nextStopIdx + 1);
          const st = b.activeStopTarget || targetStop;
          b.s = Math.max(b.s, st.mainRoadS);
          b.activeStopTarget = st;
          b.stopState = 'MERGING_OUT';
          b.mergeWaitTimer = 0;
          b.leftInd = true;
          b.rightInd = false;
        }
      }
      return;
    }

    // ------------------------------------------------------------------------
    // STATE: PULLING_IN (Smooth cubic Hermite pull-off from main lane to stop box)
    // ------------------------------------------------------------------------
    if (b.stopState === 'PULLING_IN' && b.activeStopTarget) {
      const st = b.activeStopTarget;
      const alongRemain = Math.max(0, st.mainRoadS - b.s);
      let vt = Math.min(b.route.def.speed * 0.55, Math.max(1.8, alongRemain * 0.72));
      vt = this.computeForwardCollisionLimit(b, b.worldX, b.worldY, b.worldZ, st.tx, st.tz, vt, activeTrafficCount);

      b.v += Math.max(-12 * dt, Math.min(b.archetype.accel * dt, vt - b.v));
      b.braking = vt < b.v - 0.35 || b.v < 0.25;
      b.s = Math.min(st.mainRoadS, b.s + b.v * dt);
      b.rightInd = true;
      b.leftInd = false;

      const span = Math.max(8, st.mainRoadS - st.entryS);
      const alpha = Math.max(0, Math.min(1, (b.s - st.entryS) / span));
      const h = alpha * alpha * (3 - 2 * alpha);

      const mainPose = sampleCompiledTrajectory(legTraj, b.s, this._poseScratch);
      const rem = Math.max(0, st.mainRoadS - b.s);
      const dockPathX = st.x - st.tx * rem;
      const dockPathZ = st.z - st.tz * rem;

      const nextX = THREE.MathUtils.lerp(mainPose.x, dockPathX, h);
      const nextY = THREE.MathUtils.lerp(mainPose.y, st.y, h);
      const nextZ = THREE.MathUtils.lerp(mainPose.z, dockPathZ, h);

      const dxBlend = THREE.MathUtils.lerp(mainPose.dx, st.tx, h);
      const dzBlend = THREE.MathUtils.lerp(mainPose.dz, st.tz, h);
      const nextYaw = Math.atan2(-dxBlend, -dzBlend);

      let yawDiff = nextYaw - b.worldYaw;
      yawDiff = Math.atan2(Math.sin(yawDiff), Math.cos(yawDiff));
      b.steerInput = THREE.MathUtils.clamp(yawDiff * 1.4, -1, 1);

      b.worldX = nextX;
      b.worldY = nextY;
      b.worldZ = nextZ;
      b.worldYaw = nextYaw;

      if (rem <= 0.65 || Math.hypot(st.x - b.worldX, st.z - b.worldZ) <= 1.0) {
        b.s = st.mainRoadS;
        b.worldX = st.x;
        b.worldY = st.y;
        b.worldZ = st.z;
        b.worldYaw = st.yaw;
        b.v = 0;
        b.braking = true;
        b.rightInd = false;
        b.leftInd = false;
        b.stopState = 'STOPPED';
        b.haltTimer = Math.max(0.5, st.haltSeconds ?? b.route.def.haltDuration);
        const alight = Math.floor(b.load * Math.random() * 0.6);
        const board = 2 + Math.floor(Math.random() * 14);
        b.load = Math.max(0, Math.min(b.archetype.capacity, b.load - alight + board));
      }
      return;
    }

    // ------------------------------------------------------------------------
    // STATE: MERGING_OUT (Smooth cubic Hermite merge from stop box back to main lane)
    // ------------------------------------------------------------------------
    if (b.stopState === 'MERGING_OUT' && b.activeStopTarget) {
      const st = b.activeStopTarget;
      let vt = b.route.def.speed * 0.72;
      b.leftInd = true;
      b.rightInd = false;
      b.mergeWaitTimer += dt;

      // Brief yield to fast same-level approaching buses just alongside
      if (b.mergeWaitTimer < 3.0) {
        for (let i = 0; i < this.aiFleet.length; i++) {
          const other = this.aiFleet[i];
          if (other === b || !other.rig.root.visible) continue;
          if (Math.abs(other.worldY - b.worldY) >= 3.5) continue;
          const rx = other.worldX - b.worldX;
          const rz = other.worldZ - b.worldZ;
          const along = rx * st.tx + rz * st.tz;
          const lat = Math.abs(rx * st.tz - rz * st.tx);
          if (along > -16 && along < 8 && lat < 4.2 && other.v > 2.0) {
            vt = Math.min(vt, 0.8);
            break;
          }
        }
      }

      vt = this.computeForwardCollisionLimit(b, b.worldX, b.worldY, b.worldZ, st.tx, st.tz, vt, activeTrafficCount);

      b.v += Math.max(-12 * dt, Math.min(b.archetype.accel * dt, vt - b.v));
      b.braking = vt < b.v - 0.35 || b.v < 0.25;
      b.s += b.v * dt;

      const span = Math.max(8, st.exitS - st.mainRoadS);
      const alpha = Math.max(0, Math.min(1, (b.s - st.mainRoadS) / span));
      const h = alpha * alpha * (3 - 2 * alpha);

      const mainPose = sampleCompiledTrajectory(legTraj, b.s, this._poseScratch);
      const departAlong = Math.max(0, b.s - st.mainRoadS);
      const dockOutX = st.x + st.tx * departAlong;
      const dockOutZ = st.z + st.tz * departAlong;

      b.worldX = THREE.MathUtils.lerp(dockOutX, mainPose.x, h);
      b.worldY = THREE.MathUtils.lerp(st.y, mainPose.y, h);
      b.worldZ = THREE.MathUtils.lerp(dockOutZ, mainPose.z, h);

      const dxBlend = THREE.MathUtils.lerp(st.tx, mainPose.dx, h);
      const dzBlend = THREE.MathUtils.lerp(st.tz, mainPose.dz, h);
      b.worldYaw = Math.atan2(-dxBlend, -dzBlend);
      b.steerInput = THREE.MathUtils.clamp((mainPose.dx * dzBlend - mainPose.dz * dxBlend) * 1.2, -1, 1);

      if (b.s >= st.exitS) {
        b.s = Math.max(b.s, st.exitS);
        this.releaseStopQueue(b);
        b.activeStopTarget = null;
        b.stopState = 'CRUISING';
        b.leftInd = false;
      }
      return;
    }

    // ------------------------------------------------------------------------
    // STATE: CRUISING (Clean main-road navigation + stop queue reservation)
    // ------------------------------------------------------------------------
    const pose = sampleCompiledTrajectory(legTraj, b.s, this._poseScratch);
    let vt = b.route.def.speed;

    b.leftInd = pose.curvature > 0.3;
    b.rightInd = pose.curvature < -0.3;

    if (!b.completedStopIndices.has(b.nextStopIdx)) {
      if (isTerminalEnd) {
        const distToTerm = targetStop.mainRoadS - b.s;
        if (distToTerm <= 34) {
          vt = Math.min(vt, Math.max(0, distToTerm * 0.55));
        }
        if (distToTerm <= 1.5 && (b.v < 4.5 || distToTerm <= 0.4)) {
          b.s = targetStop.mainRoadS;
          b.v = 0;
          b.braking = true;
          b.stopState = 'STOPPED';
          b.haltTimer = Math.max(0.5, b.route.def.turnaroundWait);
          b.load = 2 + Math.floor(Math.random() * 14);
          return;
        }
      } else if (b.s >= targetStop.entryS - 26 && b.s <= targetStop.mainRoadS + 4) {
        // Reserve FIFO stop slot (so Bus #2+ wait cleanly upstream and NEVER loop!)
        const qKey = this.getStopQueueKey(b, targetStop);
        const qPos = this.enqueueStop(qKey, b.id);

        if (qPos === 0 && b.s >= targetStop.entryS) {
          b.activeStopTarget = targetStop;
          b.activeQueueKey = qKey;
          b.stopState = 'PULLING_IN';
          b.rightInd = true;
          b.leftInd = false;
          return;
        }

        if (qPos > 0) {
          const waitS = targetStop.entryS - (qPos - 1) * (b.archetype.length + 3.5) - 2.0;
          const distToWait = waitS - b.s;
          vt = Math.min(vt, Math.max(0, distToWait * 0.65));
          b.rightInd = true;
        } else {
          // Approaching entryS smoothly
          vt = Math.min(vt, Math.max(5.5, b.route.def.speed * 0.72));
          b.rightInd = true;
        }
      } else if (b.s > targetStop.exitS + 8) {
        // Monotonicity safety guard: passed without docking (e.g., spawned past entry)
        b.completedStopIndices.add(b.nextStopIdx);
        b.nextStopIdx = Math.min(stops.length - 1, b.nextStopIdx + 1);
      }
    } else if (b.nextStopIdx < stops.length - 1) {
      b.nextStopIdx++;
    }

    // Signalized Junction & Grand Square Obedience
    for (let i = 0; i < SIGNAL_NODES.length; i++) {
      const node = SIGNAL_NODES[i];
      if (Math.abs(node.y - pose.y) > 3.5) continue;
      const dx = node.x - pose.x;
      const dz = node.z - pose.z;
      const along = dx * pose.dx + dz * pose.dz;
      const lat = Math.abs(dx * pose.dz - dz * pose.dx);
      const buf = node.kind === 'square' ? (node.squareRadius || 28) + 6 : 18;
      if (along > buf - 4 && along < buf + 36 && lat < 14) {
        const sig = getSignalState(node.id, pose.dx, pose.dz, this.simTime, this.signalCycleSpeed);
        if (sig.state === 'stop' || (sig.state === 'slow' && along > buf + 6)) {
          vt = Math.min(vt, Math.max(0, along - buf) * 0.72);
        }
      }
    }

    vt = this.computeForwardCollisionLimit(b, pose.x, pose.y, pose.z, pose.dx, pose.dz, vt, activeTrafficCount);

    if (vt < 0.4 && b.v < 0.3 && b.activeQueueKey === null) {
      b.stuckTimer += dt;
      if (b.stuckTimer > 6.5) {
        vt = Math.max(vt, 3.2);
      }
    } else {
      b.stuckTimer = 0;
    }

    b.v += Math.max(-12 * dt, Math.min(b.archetype.accel * dt, vt - b.v));
    b.braking = vt < b.v - 0.35 || b.v < 0.25;
    b.s = Math.min(legTraj.totalLength, b.s + b.v * dt);

    const newPose = sampleCompiledTrajectory(legTraj, b.s, this._sampleScratch);
    const nextYaw = Math.atan2(-newPose.dx, -newPose.dz);
    let yawDiff = nextYaw - b.worldYaw;
    yawDiff = Math.atan2(Math.sin(yawDiff), Math.cos(yawDiff));

    b.worldX = newPose.x;
    b.worldY = newPose.y;
    b.worldZ = newPose.z;
    b.worldYaw = nextYaw;
    b.steerInput = THREE.MathUtils.clamp(newPose.curvature * 1.1 + yawDiff * 1.1, -1, 1);
  }

  private isOnDriveableSurface(x: number, z: number, currentY?: number): boolean {
    for (let i = 0; i < WORLD_NODES.length; i++) {
      const n = WORLD_NODES[i];
      if (currentY !== undefined && Math.abs(n.y - currentY) > 3.5) continue;
      const r =
        n.kind === 'square'
          ? (n.squareRadius || 28) + 2
          : n.kind === 'terminal'
          ? 64
          : n.kind === 'village'
          ? 24
          : 17;
      const dist = Math.hypot(x - n.x, z - n.z);
      if (n.kind === 'square') {
        const islandR = Math.round((n.squareRadius || 28) * 0.36);
        if (dist <= r && dist >= islandR + 0.5) return true;
      } else if (dist <= r) {
        return true;
      }
    }

    if (currentY === undefined || Math.abs(currentY) < 3.5) {
      for (let i = 0; i < TERMINALS.length; i++) {
        const t = TERMINALS[i];
        if (Math.hypot(x - t.x, z - t.z) < 62) return true;
      }
    }

    for (let eIdx = 0; eIdx < WORLD_EDGES.length; eIdx++) {
      const box = EDGE_AABBS[eIdx];
      if (x < box.minX || x > box.maxX || z < box.minZ || z > box.maxZ) continue;
      if (currentY !== undefined && (currentY < box.minY || currentY > box.maxY)) continue;

      const { samples } = getEdgeSpline(WORLD_EDGES[eIdx].id);
      for (let i = 0; i < samples.length; i++) {
        if (currentY !== undefined && Math.abs(samples[i].y - currentY) > 3.5) continue;
        if (Math.hypot(x - samples[i].x, z - samples[i].z) <= box.maxLat) return true;
      }
    }
    return false;
  }

  private stepPlayerBus(dt: number, keys: Record<string, boolean>): void {
    const p = this.player;
    if (!p) return;
    const stops = p.route.trajectory.outbound.stopArcPositions;

    if (p.haltTimer > 0) {
      p.haltTimer -= dt;
      p.v = 0;
      p.braking = true;
      if (p.haltTimer <= 0) {
        if (p.servicedIdx >= stops.length - 1) {
          SoundEngine.stopEngine();
          this.callbacks.onTripEnd({
            routeId: p.route.def.id,
            category: p.route.def.category,
            score: this.score,
            passengersServed: this.passengersServed,
            violations: this.redLightViolations,
            elapsedSimSeconds: this.simTime,
          });
          return;
        }
        SoundEngine.playDoorChime();
        p.nextStopIdx = p.servicedIdx + 1;
      }
      return;
    }

    const up = keys.w || keys.arrowup;
    const down = keys.s || keys.arrowdown;
    const left = keys.a || keys.arrowleft;
    const right = keys.d || keys.arrowright;
    const space = keys[' '];

    if (p.handbrake) {
      p.v -= Math.sign(p.v) * Math.min(Math.abs(p.v), 24 * dt);
    } else if (p.gear === 'N') {
      p.v -= Math.sign(p.v) * Math.min(Math.abs(p.v), 2.5 * dt);
    } else if (p.gear === 'D') {
      if (up) p.v += p.archetype.accel * dt;
      else if (!down) p.v -= Math.sign(p.v) * Math.min(Math.abs(p.v), 2.2 * dt);
      if (down) p.v -= (p.v > 0 ? 15 : 0) * dt;
      p.v = Math.max(0, Math.min(p.v, p.archetype.topSpeed));
    } else if (p.gear === 'R') {
      if (up) p.v -= 4.5 * dt;
      else if (!down) p.v -= Math.sign(p.v) * Math.min(Math.abs(p.v), 2.5 * dt);
      if (down && p.v < 0) p.v += 12 * dt;
      p.v = Math.min(0, Math.max(-6.5, p.v));
    }

    if (space) {
      p.v -= Math.sign(p.v) * Math.min(Math.abs(p.v), 24 * dt);
    }

    p.braking = Boolean(down || space || p.handbrake || Math.abs(p.v) < 0.25);

    const targetSteer = (left ? 1 : 0) - (right ? 1 : 0);
    p.steer += (targetSteer - p.steer) * Math.min(1, dt * 6);

    const speedSteerFactor = 1 / (1 + Math.abs(p.v) * 0.03);
    p.rotY += ((p.steer * speedSteerFactor * p.v) / p.archetype.wheelbase) * dt;

    if (Math.abs(p.steer) < 0.12 && Math.abs(p.v) > 4 && Math.random() < 0.015) {
      p.leftInd = false;
      p.rightInd = false;
    }

    const fx = -Math.sin(p.rotY);
    const fz = -Math.cos(p.rotY);
    const nx = p.x + fx * p.v * dt;
    const nz = p.z + fz * p.v * dt;
    const halfL = p.archetype.length * 0.5;

    let hitBus = false;
    for (let i = 0; i < this.aiFleet.length; i++) {
      const o = this.aiFleet[i];
      if (Math.abs(p.y - o.worldY) >= 3.5) continue;
      const rx = nx - o.worldX;
      const rz = nz - o.worldZ;
      const f1 = -Math.sin(o.worldYaw);
      const f2 = -Math.cos(o.worldYaw);
      if (
        Math.abs(rx * f1 + rz * f2) < o.archetype.length * 0.5 + halfL - 0.5 &&
        Math.abs(rx * f2 - rz * f1) < 2.65
      ) {
        hitBus = true;
        break;
      }
    }

    const drivable =
      this.isOnDriveableSurface(nx, nz, p.y) &&
      this.isOnDriveableSurface(nx + fx * halfL * 0.8, nz + fz * halfL * 0.8, p.y) &&
      this.isOnDriveableSurface(nx - fx * halfL * 0.8, nz - fz * halfL * 0.8, p.y);

    if (!hitBus && drivable) {
      p.x = nx;
      p.z = nz;
      p.y = getDriveSurfaceHeight(p.x, p.z, p.y);
    } else {
      p.v *= -0.25;
    }

    p.rig.root.position.set(p.x, p.y, p.z);
    p.rig.root.rotation.y = p.rotY;

    const stop = stops[p.nextStopIdx];
    if (stop && Math.hypot(p.x - stop.x, p.z - stop.z) < 12.5 && Math.abs(p.v) < 1.3) {
      p.v = 0;
      const isLast = p.nextStopIdx === stops.length - 1;
      const alight = isLast ? p.load : Math.floor(p.load * Math.random() * 0.6);
      const board = isLast
        ? 0
        : Math.min(2 + Math.floor(Math.random() * 14), p.archetype.capacity - p.load + alight);
      p.load += board - alight;
      this.passengersServed += board + alight;
      const gain = board * 12 + alight * 6;
      this.score += gain;
      p.haltTimer = Math.max(
        0.5,
        isLast ? p.route.def.turnaroundWait : (stop.haltSeconds ?? p.route.def.haltDuration)
      );
      p.servicedIdx = p.nextStopIdx;
      SoundEngine.playAirBrake();
      SoundEngine.playDoorChime();
      this.callbacks.onToast(`${stop.stop.name}  +${gain}  · halt ${Math.ceil(p.haltTimer)}s`, '#ffd84d');
    }

    let insideSignalId = '';
    for (let i = 0; i < SIGNAL_NODES.length; i++) {
      const node = SIGNAL_NODES[i];
      if (Math.abs(node.y - p.y) > 3.5) continue;
      const r = node.kind === 'square' ? (node.squareRadius || 28) * 0.85 : 13;
      if (Math.hypot(p.x - node.x, p.z - node.z) < r) {
        insideSignalId = node.id;
        if (node.id !== p.lastSignalNodeId && Math.abs(p.v) > 3.5) {
          const sig = getSignalState(node.id, fx, fz, this.simTime, this.signalCycleSpeed);
          if (sig.state === 'stop') {
            this.score -= 50;
            this.redLightViolations++;
            SoundEngine.playViolation();
            this.callbacks.onToast(`RED LIGHT (${node.name})  −50`, '#ff5a4d');
          }
        }
        break;
      }
    }
    p.lastSignalNodeId = insideSignalId;
  }

  private syncPassengerMeshes(rig: MechanicalRig, load: number, capacity: number): void {
    const count = Math.ceil((load / Math.max(1, capacity)) * rig.passengerMeshes.length);
    for (let i = 0; i < rig.passengerMeshes.length; i++) {
      rig.passengerMeshes[i].visible = i < count;
    }
  }

  private emitHudAndMinimap(): void {
    const minutes = Math.floor(this.simTime / 3) + 420;
    const hh = String(Math.floor(minutes / 60) % 24).padStart(2, '0');
    const mm = String(minutes % 60).padStart(2, '0');

    const activeBus = this.player || this.followedBus;
    if (activeBus) {
      const isPlayer = activeBus === this.player;
      const legTraj = isPlayer
        ? activeBus.route.trajectory.outbound
        : activeBus.route.trajectory[(activeBus as AiBusEntity).leg];
      const stops = legTraj.stopArcPositions;
      const nextStop = stops[activeBus.nextStopIdx] || stops[0];

      const bx = activeBus.rig.root.position.x;
      const bz = activeBus.rig.root.position.z;
      const fx = -Math.sin(activeBus.rig.root.rotation.y);
      const fz = -Math.cos(activeBus.rig.root.rotation.y);

      let signalState: HudTelemetry['signalState'] = 'clear';
      let signalDist = 0;
      let signalCountdown = 0;
      let signalName = '';
      let bestDist = 110;

      for (let i = 0; i < SIGNAL_NODES.length; i++) {
        const node = SIGNAL_NODES[i];
        if (Math.abs(node.y - activeBus.rig.root.position.y) > 3.5) continue;
        const dx = node.x - bx;
        const dz = node.z - bz;
        const along = dx * fx + dz * fz;
        const lat = Math.abs(dx * fz - dz * fx);
        if (along > 6 && along < bestDist && lat < 26) {
          bestDist = along;
          const sig = getSignalState(node.id, fx, fz, this.simTime, this.signalCycleSpeed);
          signalState = sig.state;
          signalDist = Math.round(along);
          signalCountdown = sig.countdown;
          signalName = node.name;
        }
      }

      const distToNext = nextStop ? Math.round(Math.hypot(bx - nextStop.x, bz - nextStop.z)) : 0;
      const p = isPlayer ? (activeBus as PlayerBusEntity) : null;
      const ai = !isPlayer ? (activeBus as AiBusEntity) : null;
      const bayLabels: Record<StopState, string> = {
        CRUISING: 'Cruising',
        PULLING_IN: 'Pulling Into Stop',
        STOPPED: 'Docked · Boarding',
        MERGING_OUT: 'Merging Out',
      };

      const upcomingStops = stops
        .slice(activeBus.nextStopIdx + 1, activeBus.nextStopIdx + 3)
        .map((s) => s.stop.name);
      const firstStopName = stops[0]?.stop.name || '';
      const lastStopName = stops[stops.length - 1]?.stop.name || '';

      this.callbacks.onTelemetry({
        simClock: `${hh}:${mm}`,
        simSeconds: this.simTime,
        speedKmh: Math.round(Math.abs(activeBus.v) * 3.6),
        gear: p ? p.gear : 'D',
        handbrake: p ? p.handbrake : false,
        leftIndicator: p ? p.leftInd : Boolean(ai?.leftInd),
        rightIndicator: p ? p.rightInd : Boolean(ai?.rightInd),
        hazards: p ? p.hazards : ai?.stopState === 'STOPPED',
        passengers: activeBus.load,
        capacity: activeBus.archetype.capacity,
        score: this.score,
        passengersServed: this.passengersServed,
        redLightViolations: this.redLightViolations,
        nextStopName: nextStop?.stop.name || '',
        nextStopDist: distToNext,
        upcomingStops,
        routeDirection: firstStopName && lastStopName ? `${firstStopName} → ${lastStopName}` : '',
        haltRemaining: p ? Math.max(0, Math.ceil(p.haltTimer)) : Math.max(0, Math.ceil(ai?.haltTimer || 0)),
        isHalted: p ? p.haltTimer > 0.05 : ai?.stopState === 'STOPPED',
        inBusBay: Boolean(
          ai
            ? ai.stopState === 'PULLING_IN' || ai.stopState === 'STOPPED' || ai.stopState === 'MERGING_OUT'
            : nextStop?.isBay && distToNext < 24
        ),
        bayStepLabel: ai
          ? bayLabels[ai.stopState]
          : p && p.haltTimer > 0
          ? 'Docked · Boarding'
          : 'Manual Drive',
        routeLabel: activeBus.route.def.id,
        routeCategory: activeBus.route.def.category,
        signalState,
        signalDist,
        signalCountdown,
        signalName,
        activeBusLabel: activeBus.route.def.id,
        doorsOpen: p ? p.haltTimer > 0 || (p.manualDoors && Math.abs(p.v) < 0.5) : ai?.stopState === 'STOPPED',
        kneeling: p ? p.haltTimer > 0 || (p.manualDoors && Math.abs(p.v) < 0.5) : ai?.stopState === 'STOPPED',
        lightsOn: p ? p.manualLights || this.timeOfDay > 0 : this.timeOfDay > 0,
      });
    } else {
      this.callbacks.onTelemetry({ simClock: `${hh}:${mm}`, simSeconds: this.simTime });
    }

    const mmBuses: MinimapBus[] = new Array(this.aiFleet.length);
    for (let i = 0; i < this.aiFleet.length; i++) {
      const b = this.aiFleet[i];
      mmBuses[i] = {
        x: b.rig.root.position.x,
        z: b.rig.root.position.z,
        rotY: b.rig.root.rotation.y,
        color: b.route.def.color,
        category: b.route.def.category,
        isPlayer: false,
        isFollowed: b === this.followedBus,
        visible: b.rig.root.visible,
      };
    }
    if (this.player) {
      mmBuses.push({
        x: this.player.x,
        z: this.player.z,
        rotY: this.player.rotY,
        color: '#ffc20e',
        category: this.player.route.def.category,
        isPlayer: true,
        isFollowed: true,
        visible: true,
      });
    }
    this.callbacks.onMinimap(mmBuses);
  }

  public dispose(): void {
    disposeObjectTree(this.rootGroup);
    let guard = 0;
    while (this.rootGroup.children.length > 0 && guard < 5000) {
      guard++;
      this.rootGroup.remove(this.rootGroup.children[0]);
    }
    this.stopQueues.clear();
    this.routesList = [];
    this.aiFleet = [];
    this.player = null;
    this.followedBus = null;
    this.traffic = [];
    SoundEngine.stopEngine();
  }
}
