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
import { CompiledRouteTrajectory, compileRouteTrajectory, sampleCompiledTrajectory } from './Pathfinding';

type BayStateStep = 0 | 1 | 2 | 3 | 4; // 0: cruise, 1: approach+blink, 2: entry taper, 3: docked+kneel+doors, 4: exit merge

interface ActiveRoute {
  def: RouteDef;
  trajectory: CompiledRouteTrajectory;
  group: THREE.Group;
  buses: AiBusEntity[];
  pendingDispatch: [number, number];
  nextDispatchTime: [number, number];
}

interface AiBusEntity {
  route: ActiveRoute;
  rig: MechanicalRig;
  dyn: VehicleDynamicState;
  archetype: BusArchetype;
  dir: 1 | -1;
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

    this.routesList = opts.routes.map((def) => this.createActiveRoute(def));

    for (const active of this.routesList) {
      const r = active.def;
      const len = active.trajectory.totalLength;
      if (len < 20) continue;

      for (let i = 0; i < r.fleetStart; i++) {
        const s = (len * (i + 0.5)) / Math.max(1, r.fleetStart + 1);
        this.spawnAiBus(active, 1, s, 1, opts);
      }
      for (let i = 0; i < r.fleetEnd; i++) {
        const s = len - (len * (i + 0.5)) / Math.max(1, r.fleetEnd + 1);
        this.spawnAiBus(active, -1, s, 0, opts);
      }
    }

    if (opts.isDrivingMode && this.routesList.length > 0) {
      const targetRoute =
        this.routesList.find((r) => r.def.id === opts.selectedRouteId) || this.routesList[0];
      const traj = targetRoute.trajectory;
      const startStop = traj.stopArcPositions[0];
      const p0 = sampleCompiledTrajectory(traj, 4, 1);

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
        nextStopIdx: Math.min(1, traj.stopArcPositions.length - 1),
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

  private createActiveRoute(def: RouteDef): ActiveRoute {
    const trajectory = compileRouteTrajectory(def);
    const group = new THREE.Group();

    // Flat lofted route ribbon sitting cleanly above road & terrain at exact elevation
    const wps = trajectory.waypoints;
    if (wps.length >= 2) {
      const stripMat = new THREE.MeshBasicMaterial({
        color: def.color,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -5,
        polygonOffsetUnits: -5,
      });

      const halfW = 1.05;
      const positions = new Float32Array(wps.length * 2 * 3);
      const indices: number[] = [];

      for (let i = 0; i < wps.length; i++) {
        const w = wps[i];
        const nx = -w.tz;
        const nz = w.tx;
        const y = w.y + 0.08;
        const b = i * 6;
        positions[b] = w.x - nx * halfW;
        positions[b + 1] = y;
        positions[b + 2] = w.z - nz * halfW;
        positions[b + 3] = w.x + nx * halfW;
        positions[b + 4] = y;
        positions[b + 5] = w.z + nz * halfW;

        if (i < wps.length - 1) {
          const v0 = i * 2;
          indices.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      group.add(new THREE.Mesh(geo, stripMat));
    }

    this.rootGroup.add(group);
    return {
      def,
      trajectory,
      group,
      buses: [],
      pendingDispatch: [0, 0],
      nextDispatchTime: [0, 0],
    };
  }

  private spawnAiBus(
    route: ActiveRoute,
    dir: 1 | -1,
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

    const rig = buildProceduralBus({
      archetype,
      livery,
      rimFinish: route.def.rimFinish || opts.rimFinish,
      displayText: `${route.def.id} > ${dir > 0 ? route.def.toTerminalId : route.def.fromTerminalId}`.toUpperCase(),
      withHeadlightSpot: false,
    });

    const badge = createLabelSprite(route.def.id.split(' ')[0], 4.6, '#ffffff', route.def.color);
    badge.position.set(0, archetype.height + 1.3, 0);
    rig.root.add(badge);

    rig.root.visible = this.isRouteVisible(route.def);
    this.rootGroup.add(rig.root);

    const bus: AiBusEntity = {
      route,
      rig,
      dyn: createVehicleDynamicState(),
      archetype,
      dir,
      s,
      v: 0,
      bayStep: 0,
      haltTimer: 0,
      nextStopIdx: this.findNextStopIndex(route.trajectory, s, dir),
      load: Math.floor(Math.random() * archetype.capacity * 0.55),
      origin,
      braking: false,
      steerInput: 0,
      leftInd: false,
      rightInd: false,
    };

    this.positionAiBus(bus, true, 0);
    route.buses.push(bus);
    this.aiFleet.push(bus);
    return bus;
  }

  private findNextStopIndex(traj: CompiledRouteTrajectory, s: number, dir: 1 | -1): number {
    const stops = traj.stopArcPositions;
    if (stops.length === 0) return 0;
    if (dir > 0) {
      for (let i = 0; i < stops.length; i++) {
        if (stops[i].sForward > s + 2) return i;
      }
      return stops.length - 1;
    }
    for (let i = stops.length - 1; i >= 0; i--) {
      if (stops[i].sReverse < s - 2) return i;
    }
    return 0;
  }

  private positionAiBus(bus: AiBusEntity, snap: boolean, dt: number): void {
    const pose = sampleCompiledTrajectory(bus.route.trajectory, bus.s, bus.dir);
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

  public setRouteFilter(routeId: string | null, categoryFilter: 'all' | 'city' | 'intercity' = this.categoryFilter): void {
    this.routeFilter = routeId;
    this.categoryFilter = categoryFilter;
    this.routesList.forEach((r) => {
      r.group.visible = this.isRouteVisible(r.def);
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

  public applyFleetAdjust(
    routeId: string,
    origin: 0 | 1,
    delta: number
  ): void {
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
      const nextStop = p.route.trajectory.stopArcPositions[p.nextStopIdx];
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

      // Indicator audio tick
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

    // Throttle React HUD + Minimap emission to ~10 Hz to prevent 60fps UI re-renders/flicker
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
          const s = origin === 1 ? 8 : Math.max(8, active.trajectory.totalLength - 8);
          const pose = sampleCompiledTrajectory(active.trajectory, s, origin === 1 ? 1 : -1);
          const allPos = this.player
            ? [...this.aiFleet.map((b) => b.rig.root.position), this.player.rig.root.position]
            : this.aiFleet.map((b) => b.rig.root.position);
          const clear = allPos.every((p) => Math.hypot(p.x - pose.x, p.z - pose.z) > 16);
          if (clear) {
            this.spawnAiBus(active, origin === 1 ? 1 : -1, s, origin, opts);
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

    const laneOff =
      spec.medianWidth * 0.5 + (spec.lanes > 2 ? spec.laneWidth * 0.5 : spec.laneWidth * 0.5);

    let vt = Math.min(c.maxV, spec.speedLimit);
    const distToEnd = c.dir > 0 ? length - c.s : c.s;
    const targetNodeId = c.dir > 0 ? edge.to : edge.from;
    const targetNode = WORLD_NODES.find((n) => n.id === targetNodeId);

    // Obey Signal & Grand Square approach buffer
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

    // Car following spacing on same edge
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

    // Transition seamlessly to a connected next edge at node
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
    const traj = b.route.trajectory;
    const stops = traj.stopArcPositions;
    if (stops.length === 0) return;

    const targetStop = stops[b.nextStopIdx];
    const pose = sampleCompiledTrajectory(traj, b.s, b.dir);
    const isTerminal =
      (b.nextStopIdx === stops.length - 1 && b.dir > 0) ||
      (b.nextStopIdx === 0 && b.dir < 0);

    // Step 3: Docked inside Recessed Bus Bay / Terminal -> Kneel + Doors Open + Board
    if (b.bayStep === 3) {
      b.v = 0;
      b.braking = true;
      b.leftInd = false;
      b.rightInd = false;
      b.haltTimer -= dt;
      if (b.haltTimer <= 0) {
        // Step 5: Close doors, raise suspension, blink road-side (left) indicator & merge out
        b.bayStep = 4;
        b.leftInd = true;
        if (isTerminal) {
          b.dir = (b.dir * -1) as 1 | -1;
          const destTex = getDestinationTexture(
            `${b.route.def.id} > ${b.dir > 0 ? b.route.def.toTerminalId : b.route.def.fromTerminalId}`.toUpperCase()
          );
          b.rig.destinationBoards.forEach((board) => {
            (board.material as THREE.MeshBasicMaterial).map = destTex;
            (board.material as THREE.MeshBasicMaterial).needsUpdate = true;
          });
        }
        b.nextStopIdx = Math.max(0, Math.min(stops.length - 1, b.nextStopIdx + b.dir));
      }
      return;
    }

    let vt = b.route.def.speed;
    const targetS = b.dir > 0 ? targetStop.sForward : targetStop.sReverse;
    const distToStop = (targetS - b.s) * b.dir;

    // 5-Step Recessed Bus-Bay Docking State Machine
    if (distToStop > 0 && distToStop < 42) {
      b.bayStep = distToStop < 16 ? 2 : 1; // 1: approach+blink right, 2: entry taper
      b.rightInd = true;
      b.leftInd = false;
      vt = Math.min(vt, Math.max(1.2, distToStop * 0.52));
    } else if (b.bayStep === 4) {
      // Merging back out of bay
      b.leftInd = true;
      b.rightInd = false;
      if (!pose.inBusBay) {
        b.bayStep = 0;
        b.leftInd = false;
      }
    } else {
      b.bayStep = 0;
      b.leftInd = pose.curvature > 0.3;
      b.rightInd = pose.curvature < -0.3;
    }

    // Signalized junction & Grand Square obedience
    for (const node of WORLD_NODES) {
      if (node.kind !== 'signal' && node.kind !== 'square') continue;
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

    // Bus-to-bus & traffic collision avoidance (with vertical clearance check for flyovers!)
    const obstacles: { x: number; y: number; z: number; len: number }[] = [
      ...this.aiFleet
        .filter((o) => o !== b)
        .map((o) => ({
          x: o.rig.root.position.x,
          y: o.rig.root.position.y,
          z: o.rig.root.position.z,
          len: o.archetype.length,
        })),
      ...this.traffic
        .slice(0, this.trafficDensity)
        .map((t) => ({
          x: t.rig.root.position.x,
          y: t.rig.root.position.y,
          z: t.rig.root.position.z,
          len: t.rig.length,
        })),
    ];
    if (this.player) {
      obstacles.push({ x: this.player.x, y: this.player.y, z: this.player.z, len: this.player.archetype.length });
    }

    const by = b.rig.root.position.y;
    for (const o of obstacles) {
      if (Math.abs(o.y - by) >= 3.5) continue;
      const rx = o.x - b.rig.root.position.x;
      const rz = o.z - b.rig.root.position.z;
      const along = rx * pose.dx + rz * pose.dz;
      const lat = Math.abs(rx * pose.dz - rz * pose.dx);
      if (along > 0 && along < 30 && lat < 3.5) {
        vt = Math.min(vt, Math.max(0, along - b.archetype.length * 0.5 - o.len * 0.5 - 4.5) * 0.85);
      }
    }

    b.v += Math.max(-12 * dt, Math.min(b.archetype.accel * dt, vt - b.v));
    b.braking = vt < b.v - 0.35 || b.v < 0.25;
    b.s += b.dir * b.v * dt;

    if (Math.abs(targetS - b.s) < 3.6 && b.v < 3.8) {
      b.v = 0;
      b.bayStep = 3; // Docked + Kneel + Doors Open
      b.haltTimer = Math.max(0.5, isTerminal ? b.route.def.turnaroundWait : b.route.def.haltDuration);
      const alight = isTerminal ? b.load : Math.floor(b.load * Math.random() * 0.6);
      const board = 2 + Math.floor(Math.random() * 14);
      b.load = Math.max(0, Math.min(b.archetype.capacity, b.load - alight + board));
    } else if ((b.s - targetS) * b.dir > 8) {
      b.nextStopIdx = Math.max(0, Math.min(stops.length - 1, b.nextStopIdx + b.dir));
    }
  }

  private isOnDriveableSurface(x: number, z: number, currentY?: number): boolean {
    // Check world nodes (squares, terminals, intersections, villages)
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

    // Check terminals apron
    if (currentY === undefined || Math.abs(currentY) < 3.5) {
      for (const t of TERMINALS) {
        if (Math.hypot(x - t.x, z - t.z) < 42) return true;
      }
    }

    // Check edges (including bridge decks & flyovers matching vertical level) + bus bay shoulder margin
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
    const stops = p.route.trajectory.stopArcPositions;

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

    // Ackermann bicycle-model yaw rate
    const speedSteerFactor = 1 / (1 + Math.abs(p.v) * 0.03);
    p.rotY += ((p.steer * speedSteerFactor * p.v) / p.archetype.wheelbase) * dt;

    // Auto-cancel turn signals after completing turn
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

    // Stop / Recessed Bay arrival detection
    const stop = stops[p.nextStopIdx];
    if (stop && Math.hypot(p.x - stop.x, p.z - stop.z) < 11.5 && Math.abs(p.v) < 1.3) {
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

    // Signalized Junction & Grand Square Red-Light camera check
    let insideSignalId = '';
    for (const node of WORLD_NODES) {
      if (node.kind !== 'signal' && node.kind !== 'square') continue;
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
      const stops = activeBus.route.trajectory.stopArcPositions;
      const nextStop = stops[activeBus.nextStopIdx] || stops[0];

      const bx = activeBus.rig.root.position.x;
      const bz = activeBus.rig.root.position.z;
      const fx = -Math.sin(activeBus.rig.root.rotation.y);
      const fz = -Math.cos(activeBus.rig.root.rotation.y);

      // Ahead signal query
      let signalState: HudTelemetry['signalState'] = 'clear';
      let signalDist = 0;
      let signalCountdown = 0;
      let signalName = '';
      let bestDist = 110;

      for (const node of WORLD_NODES) {
        if (node.kind !== 'signal' && node.kind !== 'square') continue;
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

      const bayLabels = ['Cruising', 'Approaching Bay', 'Entering Bay', 'Docked · Boarding', 'Merging'];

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
