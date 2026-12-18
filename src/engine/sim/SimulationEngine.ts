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
import { WORLD_EDGES, WORLD_NODES, getDriveSurfaceHeight, getEdgeSpline } from '../world/WorldGraph';
import {
  CompiledRouteTrajectory,
  DirectedLanePath,
  compileRouteTrajectory,
  sampleCompiledTrajectory,
} from './Pathfinding';

type BayStateStep = 0 | 1 | 2 | 3 | 4; // 0: cruise, 1: approach+blink, 2: entry diverge/queue, 3: docked+kneel+doors, 4: safe exit merge

interface ActiveRoute {
  def: RouteDef;
  trajectory: CompiledRouteTrajectory;
  stripGroup: THREE.Group;
  buses: AiBusEntity[];
  pendingDispatch: [number, number];
  nextDispatchTime: [number, number];
}

interface AiBusEntity {
  route: ActiveRoute;
  rig: MechanicalRig;
  dyn: VehicleDynamicState;
  archetype: BusArchetype;
  leg: 'outbound' | 'inbound';
  s: number;
  v: number;
  bayStep: BayStateStep;
  haltTimer: number;
  nextStopIdx: number;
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

  private signalCycleSpeed = 1.0;
  private trafficDensity = 36;
  private routeFilter: string | null = null;
  private categoryFilter: 'all' | 'city' | 'intercity' = 'all';
  private showRouteStrips = true;
  private timeOfDay: TimeOfDay = 0;
  private hudTimer = 0;
  private callbacks: SimulationCallbacks;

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
    this.simTime = 0;
    this.score = 0;
    this.passengersServed = 0;
    this.redLightViolations = 0;
    this.trafficDensity = opts.trafficDensity;
    this.signalCycleSpeed = opts.signalCycleSpeed;
    this.timeOfDay = opts.timeOfDay;
    this.routeFilter = null;
    this.followedBus = null;

    const activeDefs = opts.routes.filter(
      (r) => r.active !== false || (opts.isDrivingMode && r.id === opts.selectedRouteId)
    );
    const spawnDefs = activeDefs.length > 0 ? activeDefs : opts.routes.slice(0, 1);
    this.routesList = spawnDefs.map((def) => this.createActiveRoute(def));

    // Spawn Outbound (origin 1, Start -> End) and Inbound (origin 0, End -> Start) on their respective right-hand lanes
    for (const active of this.routesList) {
      const r = active.def;
      const outLen = active.trajectory.outbound.totalLength;
      const inLen = active.trajectory.inbound.totalLength;

      if (outLen >= 20) {
        for (let i = 0; i < r.fleetStart; i++) {
          const s = (outLen * (i + 0.4)) / Math.max(1, r.fleetStart + 0.8);
          this.spawnAiBus(active, 'outbound', s, 1, opts);
        }
      }
      if (inLen >= 20) {
        for (let i = 0; i < r.fleetEnd; i++) {
          const s = (inLen * (i + 0.4)) / Math.max(1, r.fleetEnd + 0.8);
          this.spawnAiBus(active, 'inbound', s, 0, opts);
        }
      }
    }

    if (opts.isDrivingMode && this.routesList.length > 0) {
      const targetRoute =
        this.routesList.find((r) => r.def.id === opts.selectedRouteId) || this.routesList[0];
      const legTraj = targetRoute.trajectory.outbound;
      const startStop = legTraj.stopArcPositions[0];
      const p0 = sampleCompiledTrajectory(legTraj, 6);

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

    this.buildTraffic(opts.trafficDensity);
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
    // Only render subtle lane overlay strips along road lanes (never cutting across Terminal aprons)
    const roadRuns: typeof leg.waypoints[] = [];
    let currentRun: typeof leg.waypoints = [];
    for (const wp of leg.waypoints) {
      if (wp.isTerminalApron) {
        if (currentRun.length >= 2) roadRuns.push(currentRun);
        currentRun = [];
      } else {
        currentRun.push(wp);
      }
    }
    if (currentRun.length >= 2) roadRuns.push(currentRun);
    if (roadRuns.length === 0) return null;

    const positions: number[] = [];
    const indices: number[] = [];
    const halfW = 0.42;

    for (const run of roadRuns) {
      const baseVertex = positions.length / 3;
      for (let i = 0; i < run.length; i++) {
        const w = run[i];
        const nx = -w.tz;
        const nz = w.tx;
        const y = w.y + 0.08;
        positions.push(
          w.x - nx * halfW,
          y,
          w.z - nz * halfW,
          w.x + nx * halfW,
          y,
          w.z + nz * halfW
        );
        if (i < run.length - 1) {
          const v0 = baseVertex + i * 2;
          indices.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const stripMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    return new THREE.Mesh(geo, stripMat);
  }

  private createActiveRoute(def: RouteDef): ActiveRoute {
    const trajectory = compileRouteTrajectory(def);
    const stripGroup = new THREE.Group();

    const outMesh = this.buildLaneStripMesh(trajectory.outbound, def.color);
    if (outMesh) stripGroup.add(outMesh);
    const inMesh = this.buildLaneStripMesh(trajectory.inbound, def.color);
    if (inMesh) stripGroup.add(inMesh);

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
    const bus: AiBusEntity = {
      route,
      rig,
      dyn: createVehicleDynamicState(),
      archetype,
      leg,
      s,
      v: 0,
      bayStep: 0,
      haltTimer: 0,
      nextStopIdx: this.findNextStopIndex(legTraj, s),
      load: Math.floor(Math.random() * archetype.capacity * 0.55),
      origin,
      braking: false,
      steerInput: 0,
      leftInd: false,
      rightInd: false,
      mergeWaitTimer: 0,
      stuckTimer: 0,
    };

    this.positionAiBus(bus, true, 0);
    route.buses.push(bus);
    this.aiFleet.push(bus);
    return bus;
  }

  private findNextStopIndex(legTraj: DirectedLanePath, s: number): number {
    const stops = legTraj.stopArcPositions;
    if (stops.length === 0) return 0;
    for (let i = 0; i < stops.length; i++) {
      if (stops[i].sForward > s + 2) return i;
    }
    return stops.length - 1;
  }

  private positionAiBus(bus: AiBusEntity, snap: boolean, dt: number): void {
    const legTraj = bus.route.trajectory[bus.leg];
    const pose = sampleCompiledTrajectory(legTraj, bus.s);
    const m = bus.rig.root;
    const k = snap ? 1 : Math.min(1, dt * 10);

    m.position.x += (pose.x - m.position.x) * k;
    m.position.y = pose.y;
    m.position.z += (pose.z - m.position.z) * k;

    const targetYaw = Math.atan2(-pose.dx, -pose.dz);
    let diff = targetYaw - m.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    m.rotation.y += diff * (snap ? 1 : Math.min(1, dt * 8));
    bus.steerInput = THREE.MathUtils.clamp(pose.curvature * 1.1 + diff * 1.2, -1, 1);
  }

  private buildTraffic(count: number): void {
    const classes: TrafficVehicleClass[] = ['sedan', 'suv', 'hatchback', 'van', 'taxi'];
    for (let i = 0; i < count; i++) {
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
    this.trafficDensity = count;
    while (this.traffic.length < count) {
      const i = this.traffic.length;
      const classes: TrafficVehicleClass[] = ['sedan', 'suv', 'hatchback', 'van', 'taxi'];
      const rig = buildTrafficVehicle(classes[i % classes.length], i);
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
    this.traffic.forEach((t, idx) => {
      t.rig.root.visible = idx < count;
    });
  }

  private isRouteVisible(def: RouteDef): boolean {
    if (this.routeFilter && this.routeFilter !== def.id) return false;
    if (this.categoryFilter !== 'all' && def.category !== this.categoryFilter) return false;
    return true;
  }

  public setShowRouteStrips(show: boolean): void {
    this.showRouteStrips = show;
    this.routesList.forEach((r) => {
      r.stripGroup.visible = show && this.isRouteVisible(r.def);
    });
  }

  public setRouteFilter(routeId: string | null, categoryFilter: 'all' | 'city' | 'intercity' = this.categoryFilter): void {
    this.routeFilter = routeId;
    this.categoryFilter = categoryFilter;
    this.routesList.forEach((r) => {
      r.stripGroup.visible = this.showRouteStrips && this.isRouteVisible(r.def);
    });
    this.aiFleet.forEach((b) => {
      b.rig.root.visible = this.isRouteVisible(b.route.def);
    });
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
      active.pendingDispatch[origin] += delta;
    } else {
      let toRemove = Math.abs(delta);
      while (toRemove > 0) {
        if (active.pendingDispatch[origin] > 0) {
          active.pendingDispatch[origin]--;
        } else {
          const matching = active.buses.filter((b) => b.origin === origin);
          const victim = matching[matching.length - 1];
          if (victim) {
            this.rootGroup.remove(victim.rig.root);
            disposeObjectTree(victim.rig.root);
            active.buses.splice(active.buses.indexOf(victim), 1);
            this.aiFleet.splice(this.aiFleet.indexOf(victim), 1);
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
    dt: number,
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

    if (!opts.paused) {
      for (let sub = 0; sub < opts.simSpeed; sub++) {
        this.simTick(dt, opts);
      }
      if (this.player) {
        this.stepPlayerBus(dt, opts.keys);
      }
    }

    for (const b of this.aiFleet) {
      if (!opts.paused) {
        this.positionAiBus(b, opts.simSpeed > 1, dt);
      }
      const doorsOpen = b.bayStep === 3;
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
        dt,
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
        dt,
        simTime: this.simTime,
      });
      this.syncPassengerMeshes(p.rig, p.load, p.archetype.capacity);
      SoundEngine.updateEngine(Math.abs(p.v), opts.paused, opts.inCockpit);

      if (p.leftInd || p.rightInd || p.hazards) {
        p.indicatorTimer += dt;
        if (p.indicatorTimer >= 0.42) {
          p.indicatorTimer = 0;
          SoundEngine.playIndicatorTick();
        }
      }
    }

    if (!this.followedBus && !this.player) {
      this.followedBus = this.aiFleet.find((b) => b.rig.root.visible) || null;
    }

    this.hudTimer -= dt;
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

    for (const active of this.routesList) {
      for (const origin of [1, 0] as const) {
        if (active.pendingDispatch[origin] > 0 && this.simTime >= active.nextDispatchTime[origin]) {
          const leg: 'outbound' | 'inbound' = origin === 1 ? 'outbound' : 'inbound';
          const legTraj = active.trajectory[leg];
          const pose = sampleCompiledTrajectory(legTraj, 6);
          const allPos = this.player
            ? [...this.aiFleet.map((b) => b.rig.root.position), this.player.rig.root.position]
            : this.aiFleet.map((b) => b.rig.root.position);
          const clear = allPos.every(
            (p) => Math.hypot(p.x - pose.x, p.z - pose.z) > 16 || Math.abs(p.y - pose.y) > 3.5
          );
          if (clear) {
            this.spawnAiBus(active, leg, 6, origin, opts);
            active.pendingDispatch[origin]--;
            active.nextDispatchTime[origin] = this.simTime + active.def.dispatchFreq;
          }
        }
      }
    }

    for (let i = 0; i < Math.min(this.trafficDensity, this.traffic.length); i++) {
      this.stepTrafficCar(this.traffic[i], dt);
    }

    for (const b of this.aiFleet) {
      this.stepAiBus(b, dt);
    }
  }

  private stepTrafficCar(c: TrafficEntity, dt: number): void {
    const edge = WORLD_EDGES[c.edgeIndex];
    const spec = ROAD_CLASS_SPECS[edge.roadClass];
    const { curve, length } = getEdgeSpline(edge.id);

    // Ambient cars use inner lanes on 4/6-lane arterials (leaving outer curb transit lane clean for buses)
    const laneOff = spec.medianWidth * 0.5 + spec.laneWidth * 0.5;

    let vt = Math.min(c.maxV, spec.speedLimit);
    const distToEnd = c.dir > 0 ? length - c.s : c.s;
    const targetNodeId = c.dir > 0 ? edge.to : edge.from;
    const targetNode = WORLD_NODES.find((n) => n.id === targetNodeId);

    if (targetNode && (targetNode.kind === 'signal' || targetNode.kind === 'square')) {
      const tan = curve.getTangentAt(c.dir > 0 ? 0.96 : 0.04);
      const tx = tan.x * c.dir;
      const tz = tan.z * c.dir;
      const sig = getSignalState(targetNode.id, tx, tz, this.simTime, this.signalCycleSpeed);
      const stopBuf = targetNode.kind === 'square' ? (targetNode.squareRadius || 28) + 5 : 18;
      if (sig.state === 'stop' || (sig.state === 'slow' && distToEnd > stopBuf + 4)) {
        vt = Math.min(vt, Math.max(0, distToEnd - stopBuf) * 0.72);
      }
    }

    // Same-lane following distance & nearby vertical-level bus yield
    for (let j = 0; j < Math.min(this.trafficDensity, this.traffic.length); j++) {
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
      const candidates = WORLD_EDGES.map((e, idx) => ({ e, idx })).filter(
        ({ e, idx }) => idx !== c.edgeIndex && (e.from === nodeId || e.to === nodeId)
      );
      if (candidates.length > 0) {
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        c.edgeIndex = pick.idx;
        c.dir = pick.e.from === nodeId ? 1 : -1;
        const nLen = getEdgeSpline(pick.e.id).length;
        c.s = c.dir > 0 ? 12 : nLen - 12;
      } else {
        c.dir = (c.dir * -1) as 1 | -1;
        c.s = THREE.MathUtils.clamp(c.s, 10, length - 10);
      }
    }

    const curCurve = getEdgeSpline(WORLD_EDGES[c.edgeIndex].id);
    const u = THREE.MathUtils.clamp(c.s / curCurve.length, 0, 1);
    const pt = curCurve.curve.getPointAt(u);
    const tan = curCurve.curve.getTangentAt(u);
    const lXZ = Math.hypot(tan.x, tan.z) || 1;
    const tx = (tan.x / lXZ) * c.dir;
    const tz = (tan.z / lXZ) * c.dir;
    const rx = -tz;
    const rz = tx;

    const wx = pt.x + rx * laneOff;
    const wz = pt.z + rz * laneOff;
    const wy = pt.y;

    c.rig.root.position.set(wx, wy, wz);
    c.rig.root.rotation.y = Math.atan2(-tx, -tz);
    c.wheelSpin -= (c.v * dt) / 0.36;
    c.rig.wheels.forEach((w) => (w.rotation.x = c.wheelSpin));
    c.rig.brakeMat.emissiveIntensity = vt < c.v - 0.5 || c.v < 0.3 ? 2.2 : 0.15;
    c.rig.headlightMat.emissiveIntensity = this.timeOfDay > 0 ? 2.4 : 0.35;
  }

  private stepAiBus(b: AiBusEntity, dt: number): void {
    const legTraj = b.route.trajectory[b.leg];
    const stops = legTraj.stopArcPositions;
    if (stops.length === 0) return;

    const targetStop = stops[b.nextStopIdx];
    const pose = sampleCompiledTrajectory(legTraj, b.s);
    const isTerminalEnd = b.nextStopIdx >= stops.length - 1;

    // Stage 4: Docked inside Recessed Bus Bay / Terminal -> Kneel + Doors Open + Board
    if (b.bayStep === 3) {
      b.v = 0;
      b.braking = true;
      b.leftInd = false;
      b.rightInd = false;
      b.haltTimer -= dt;
      if (b.haltTimer <= 0) {
        // Stage 5: Close doors, blink left indicator, prepare safe merge out
        b.bayStep = 4;
        b.leftInd = true;
        b.mergeWaitTimer = 0;
        if (isTerminalEnd) {
          b.leg = b.leg === 'outbound' ? 'inbound' : 'outbound';
          b.s = 0;
          const nextTraj = b.route.trajectory[b.leg];
          b.nextStopIdx = Math.min(1, nextTraj.stopArcPositions.length - 1);
          const destCode = b.leg === 'outbound' ? b.route.def.toTerminalId : b.route.def.fromTerminalId;
          const destTex = getDestinationTexture(`${b.route.def.id} > ${destCode}`.toUpperCase());
          b.rig.destinationBoards.forEach((board) => {
            (board.material as THREE.MeshBasicMaterial).map = destTex;
            (board.material as THREE.MeshBasicMaterial).needsUpdate = true;
          });
        } else {
          b.nextStopIdx = Math.min(stops.length - 1, b.nextStopIdx + 1);
        }
      }
      return;
    }

    let vt = b.route.def.speed;
    const targetS = targetStop.sForward;
    const distToStop = targetS - b.s;

    // Check Multi-Bus Stop Queueing across ALL routes sharing this bay/terminal
    let bayQueueSlotsAhead = 0;
    if (distToStop > 0 && distToStop < 55) {
      for (const other of this.aiFleet) {
        if (other === b || !other.rig.root.visible) continue;
        if (Math.abs(other.rig.root.position.y - targetStop.y) > 2.5) continue;
        const dOther = Math.hypot(
          other.rig.root.position.x - targetStop.x,
          other.rig.root.position.z - targetStop.z
        );
        const oFx = -Math.sin(other.rig.root.rotation.y);
        const oFz = -Math.cos(other.rig.root.rotation.y);
        const sameDir = oFx * pose.dx + oFz * pose.dz > 0.45;
        const isOccupyingOrAhead =
          other.bayStep === 3
            ? dOther < 12.5
            : (other.bayStep === 1 || other.bayStep === 2) &&
              sameDir &&
              dOther < distToStop - 2;
        if (isOccupyingOrAhead) bayQueueSlotsAhead++;
      }
      if (this.player && this.player.haltTimer > 0) {
        const dP = Math.hypot(this.player.x - targetStop.x, this.player.z - targetStop.z);
        if (dP < 12.5 && Math.abs(this.player.y - targetStop.y) < 2.5) bayQueueSlotsAhead++;
      }
    }

    const effectiveStopS =
      bayQueueSlotsAhead > 0
        ? targetS - bayQueueSlotsAhead * (b.archetype.length + 3.5)
        : targetS;
    const distToEffectiveStop = effectiveStopS - b.s;

    // 5-Stage Recessed Bus-Bay State Machine
    if (distToStop > 0 && distToStop < 45) {
      b.bayStep = distToStop < 20 ? 2 : 1; // 1: Approach+Blink Right, 2: Diverge/Queue
      b.rightInd = true;
      b.leftInd = false;
      vt = Math.min(vt, Math.max(0, distToEffectiveStop * 0.52));
    } else if (b.bayStep === 4) {
      // Stage 5: Safe Merge out of bay (yield to approaching same-level transit-lane vehicles, max 4.5s)
      b.leftInd = true;
      b.rightInd = false;
      b.mergeWaitTimer += dt;
      if (b.mergeWaitTimer < 4.5) {
        const bx = b.rig.root.position.x;
        const by = b.rig.root.position.y;
        const bz = b.rig.root.position.z;
        for (const other of this.aiFleet) {
          if (other === b || Math.abs(other.rig.root.position.y - by) >= 3.5) continue;
          const rx = other.rig.root.position.x - bx;
          const rz = other.rig.root.position.z - bz;
          const along = rx * pose.dx + rz * pose.dz;
          const lat = Math.abs(rx * pose.dz - rz * pose.dx);
          if (along > -18 && along < 8 && lat < 4.5 && other.v > 2) {
            vt = Math.min(vt, 1.0);
          }
        }
      }
      if (!pose.inBusBay) {
        b.bayStep = 0;
        b.leftInd = false;
      }
    } else {
      b.bayStep = 0;
      b.leftInd = pose.curvature > 0.3;
      b.rightInd = pose.curvature < -0.3;
    }

    // Signalized Junction & Grand Square Obedience
    for (const node of WORLD_NODES) {
      if (node.kind !== 'signal' && node.kind !== 'square') continue;
      if (Math.abs(node.y - b.rig.root.position.y) > 3.5) continue;
      const dx = node.x - b.rig.root.position.x;
      const dz = node.z - b.rig.root.position.z;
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

    // Unified 3D Anti-Collision (Longitudinal + Lateral + Vertical ΔY for flyovers + Same-Way Merge Yield)
    const obstacles: { x: number; y: number; z: number; dx: number; dz: number; len: number }[] = [
      ...this.aiFleet
        .filter((o) => o !== b && o.rig.root.visible)
        .map((o) => ({
          x: o.rig.root.position.x,
          y: o.rig.root.position.y,
          z: o.rig.root.position.z,
          dx: -Math.sin(o.rig.root.rotation.y),
          dz: -Math.cos(o.rig.root.rotation.y),
          len: o.archetype.length,
        })),
      ...this.traffic
        .slice(0, this.trafficDensity)
        .map((t) => ({
          x: t.rig.root.position.x,
          y: t.rig.root.position.y,
          z: t.rig.root.position.z,
          dx: -Math.sin(t.rig.root.rotation.y),
          dz: -Math.cos(t.rig.root.rotation.y),
          len: t.rig.length,
        })),
    ];
    if (this.player) {
      obstacles.push({
        x: this.player.x,
        y: this.player.y,
        z: this.player.z,
        dx: -Math.sin(this.player.rotY),
        dz: -Math.cos(this.player.rotY),
        len: this.player.archetype.length,
      });
    }

    const by = b.rig.root.position.y;
    for (const o of obstacles) {
      if (Math.abs(o.y - by) >= 3.5) continue;
      const rx = o.x - b.rig.root.position.x;
      const rz = o.z - b.rig.root.position.z;
      const along = rx * pose.dx + rz * pose.dz;
      const lat = Math.abs(rx * pose.dz - rz * pose.dx);
      const headingDot = pose.dx * o.dx + pose.dz * o.dz;
      // Only follow/yield to vehicles in front moving roughly same/crossing direction (never opposing lane!)
      if (along > 0 && along < 28 && lat < 3.4 && headingDot > -0.25) {
        const minGap = b.archetype.length * 0.5 + o.len * 0.5 + 3.8;
        vt = Math.min(vt, Math.max(0, along - minGap) * 0.85);
      }
    }

    // Deadlock breaker if temporarily wedged at busy junction/bay queue
    if (vt < 0.4 && b.v < 0.3 && bayQueueSlotsAhead === 0) {
      b.stuckTimer += dt;
      if (b.stuckTimer > 6.5) {
        vt = Math.max(vt, 3.2);
      }
    } else {
      b.stuckTimer = 0;
    }

    b.v += Math.max(-12 * dt, Math.min(b.archetype.accel * dt, vt - b.v));
    b.braking = vt < b.v - 0.35 || b.v < 0.25;
    b.s += b.v * dt;

    // Dock only when lead slot (bayQueueSlotsAhead === 0) is reached
    if (bayQueueSlotsAhead === 0 && Math.abs(targetS - b.s) < 3.2 && b.v < 4.2) {
      b.v = 0;
      b.bayStep = 3; // Stage 4: Docked + Kneel + Doors Open
      b.haltTimer = Math.max(0.5, isTerminalEnd ? b.route.def.turnaroundWait : b.route.def.haltDuration);
      const alight = isTerminalEnd ? b.load : Math.floor(b.load * Math.random() * 0.6);
      const board = 2 + Math.floor(Math.random() * 14);
      b.load = Math.max(0, Math.min(b.archetype.capacity, b.load - alight + board));
    } else if (b.s - targetS > 8) {
      b.nextStopIdx = Math.min(stops.length - 1, b.nextStopIdx + 1);
    }
  }

  private isOnDriveableSurface(x: number, z: number, currentY?: number): boolean {
    for (const n of WORLD_NODES) {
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
      for (const t of TERMINALS) {
        if (Math.hypot(x - t.x, z - t.z) < 42) return true;
      }
    }

    for (const edge of WORLD_EDGES) {
      const spec = ROAD_CLASS_SPECS[edge.roadClass];
      const maxLat = (spec.lanes * spec.laneWidth + spec.medianWidth) * 0.5 + 4.4;
      const { samples } = getEdgeSpline(edge.id);
      for (let i = 0; i < samples.length; i++) {
        if (currentY !== undefined && Math.abs(samples[i].y - currentY) > 3.5) continue;
        if (Math.hypot(x - samples[i].x, z - samples[i].z) <= maxLat) return true;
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

    const hitBus = this.aiFleet.some((o) => {
      if (Math.abs(p.y - o.rig.root.position.y) >= 3.5) return false;
      const rx = nx - o.rig.root.position.x;
      const rz = nz - o.rig.root.position.z;
      const f1 = -Math.sin(o.rig.root.rotation.y);
      const f2 = -Math.cos(o.rig.root.rotation.y);
      return (
        Math.abs(rx * f1 + rz * f2) < o.archetype.length * 0.5 + halfL - 0.5 &&
        Math.abs(rx * f2 - rz * f1) < 2.65
      );
    });

    const drivable = [0, halfL * 0.8, -halfL * 0.8].every((off) =>
      this.isOnDriveableSurface(nx + fx * off, nz + fz * off, p.y)
    );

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
      p.haltTimer = Math.max(0.5, isLast ? p.route.def.turnaroundWait : p.route.def.haltDuration);
      p.servicedIdx = p.nextStopIdx;
      SoundEngine.playAirBrake();
      SoundEngine.playDoorChime();
      this.callbacks.onToast(
        `${stop.stop.name}  +${gain}  · halt ${Math.ceil(p.haltTimer)}s`,
        '#ffd84d'
      );
    }

    let insideSignalId = '';
    for (const node of WORLD_NODES) {
      if (node.kind !== 'signal' && node.kind !== 'square') continue;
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

      for (const node of WORLD_NODES) {
        if (node.kind !== 'signal' && node.kind !== 'square') continue;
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
      const bayLabels = ['Cruising', 'Approaching Bay', 'Diverging / Queueing', 'Docked · Boarding', 'Merging Out'];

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
        hazards: p ? p.hazards : ai?.bayStep === 3,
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
        isHalted: p ? p.haltTimer > 0.05 : ai?.bayStep === 3,
        inBusBay: Boolean(nextStop?.isBay && distToNext < 24),
        bayStepLabel: ai ? bayLabels[ai.bayStep] : p && p.haltTimer > 0 ? 'Docked · Boarding' : 'Manual Drive',
        routeLabel: activeBus.route.def.id,
        routeCategory: activeBus.route.def.category,
        signalState,
        signalDist,
        signalCountdown,
        signalName,
        activeBusLabel: activeBus.route.def.id,
        doorsOpen: p ? p.haltTimer > 0 || (p.manualDoors && Math.abs(p.v) < 0.5) : ai?.bayStep === 3,
        kneeling: p ? p.haltTimer > 0 || (p.manualDoors && Math.abs(p.v) < 0.5) : ai?.bayStep === 3,
        lightsOn: p ? p.manualLights || this.timeOfDay > 0 : this.timeOfDay > 0,
      });
    } else {
      this.callbacks.onTelemetry({ simClock: `${hh}:${mm}`, simSeconds: this.simTime });
    }

    const mmBuses: MinimapBus[] = this.aiFleet.map((b) => ({
      x: b.rig.root.position.x,
      z: b.rig.root.position.z,
      rotY: b.rig.root.rotation.y,
      color: b.route.def.color,
      category: b.route.def.category,
      isPlayer: false,
      isFollowed: b === this.followedBus,
      visible: b.rig.root.visible,
    }));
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
    while (this.rootGroup.children.length > 0) {
      this.rootGroup.remove(this.rootGroup.children[0]);
    }
    this.routesList = [];
    this.aiFleet = [];
    this.player = null;
    this.followedBus = null;
    this.traffic = [];
    SoundEngine.stopEngine();
  }
}
