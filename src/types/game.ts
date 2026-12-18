export type ScreenMode = 'home' | 'admin' | 'game';
export type TimeOfDay = 0 | 1 | 2; // 0: Day, 1: Golden Hour Evening, 2: Night
export type GraphicsQuality = 0 | 1 | 2; // 0: Performance, 1: Balanced, 2: High/Ultra
export type BuildingTheme = 0 | 1 | 2; // 0: Urban Metro, 1: Warm Heritage, 2: Glass Tech
export type RimFinish = 'silver' | 'gunmetal' | 'chrome' | 'gold';
export type RouteCategory = 'city' | 'intercity';
export type RouteDirectionMode = 'bidirectional' | 'one-way';
export type RouteTurnaroundMode = 'terminal' | 'loop-respawn' | 'reverse-at-end';
export type TransmissionGear = 'D' | 'N' | 'R';

export type DistrictId =
  | 'downtown'
  | 'commercial'
  | 'tech'
  | 'waterfront'
  | 'residential'
  | 'industrial'
  | 'suburban'
  | 'greenvale'
  | 'riverbend'
  | 'hillcrest'
  | 'meadowbrook'
  | 'pinecrest'
  | 'oakridge';

export type RoadClass =
  | 'boulevard6'
  | 'arterial4'
  | 'highway4'
  | 'collector2'
  | 'rural2';

export type NodeKind =
  | 'square'
  | 'signal'
  | 'unsignalized'
  | 'terminal'
  | 'village';

export interface WorldNode {
  id: string;
  name: string;
  x: number;
  z: number;
  kind: NodeKind;
  district: DistrictId;
  squareRadius?: number; // 26..36m for Grand Dynamic Squares
  squareTheme?: 'clock' | 'fountain' | 'arch' | 'spire';
  terminalId?: string;
}

export interface WorldEdge {
  id: string;
  from: string;
  to: string;
  roadClass: RoadClass;
  lanes: number; // total lanes (2, 4, 6)
  laneWidth: number; // >= 3.7m
  medianWidth: number; // > 0 for divided boulevards/highways
  speedLimit: number; // m/s
  controlPoints: [number, number][]; // world XZ spline points (from -> ... -> to)
  hasSidewalk: boolean;
  isBridge?: boolean;
  isFlyover?: boolean;
  flyoverHeight?: number;
  district: DistrictId;
}

export interface CustomBusStopSpec {
  id: string;
  name: string;
  edgeId: string;
  side: 1 | -1;
  tCenter: number; // 0.1..0.9
  categoryHint: 'city' | 'intercity' | 'both';
  isOverrideForId?: string;
}

export interface BusBayDef {
  id: string;
  name: string;
  edgeId: string;
  side: 1 | -1; // +1 right-hand / -1 left-hand relative to edge direction
  tCenter: number; // 0.15..0.85 along edge spline
  district: DistrictId;
  categoryHint: 'city' | 'intercity' | 'both';
  isCustom?: boolean;
  // Exported exact geometry/poses computed by BusBayBuilder
  entryPoint: [number, number, number];
  entryTangent: [number, number];
  dockPose: { x: number; y: number; z: number; yaw: number };
  exitPoint: [number, number, number];
  exitTangent: [number, number];
  entryCurve: [number, number][];
  exitCurve: [number, number][];
}

export interface TerminalDef {
  id: string;
  name: string;
  nodeId: string;
  x: number;
  z: number;
  yaw: number;
  district: DistrictId;
  cityBays: number;
  intercityBays: number;
  bayPoses: {
    bayIndex: number;
    category: RouteCategory;
    x: number;
    y: number;
    z: number;
    yaw: number;
  }[];
  loopPoints: [number, number][];
}

export interface RouteStopRef {
  kind: 'bay' | 'terminal';
  id: string; // BusBayDef.id or TerminalDef.id
  nodeId: string;
  name: string;
  haltSeconds?: number;
  enabled?: boolean;
  preferredBayId?: string;
}

export interface RouteDef {
  id: string;
  routeNumber?: string;
  name?: string;
  active?: boolean;
  category: RouteCategory;
  directionMode?: RouteDirectionMode;
  turnaroundMode?: RouteTurnaroundMode;
  turnaroundTerminalIds?: string[];
  color: string;
  busModel: number; // index into BUS_ARCHETYPES
  livery?: [string, string, string];
  rimFinish?: RimFinish;
  speed: number; // m/s
  fromTerminalId: string;
  toTerminalId: string;
  stops: RouteStopRef[]; // ordered: [start, ...intermediates, end]
  nodePath: string[]; // computed WorldNode IDs along road graph
  turnaroundWait: number; // s
  fleetStart: number;
  fleetEnd: number;
  dispatchFreq: number; // s
  haltDuration: number; // s
}

export interface BusArchetype {
  id: number;
  category: RouteCategory;
  name: string;
  topSpeed: number; // m/s
  capacity: number;
  length: number;
  width: number;
  wheelbase: number;
  accel: number;
  height: number;
  tinted: boolean;
  description: string;
}

export interface PaintScheme {
  name: string;
  body: string;
  roof: string;
  stripe: string;
}

export interface OrbitTarget {
  name: string;
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface HudTelemetry {
  simClock: string;
  simSeconds: number;
  speedKmh: number;
  gear: TransmissionGear;
  handbrake: boolean;
  leftIndicator: boolean;
  rightIndicator: boolean;
  hazards: boolean;
  passengers: number;
  capacity: number;
  score: number;
  passengersServed: number;
  redLightViolations: number;
  nextStopName: string;
  nextStopDist: number;
  upcomingStops?: string[];
  routeDirection?: string;
  haltRemaining: number;
  isHalted: boolean;
  inBusBay: boolean;
  bayStepLabel: string;
  routeLabel: string;
  routeCategory: RouteCategory;
  signalState: 'go' | 'slow' | 'stop' | 'clear';
  signalDist: number;
  signalCountdown: number;
  signalName: string;
  activeBusLabel: string;
  doorsOpen: boolean;
  kneeling: boolean;
  lightsOn: boolean;
  wipersOn: boolean;
  smartCameraContext: string;
}

export interface ToastMessage {
  id: number;
  text: string;
  color: string;
}

export interface MinimapBus {
  x: number;
  z: number;
  rotY: number;
  color: string;
  category: RouteCategory;
  isPlayer: boolean;
  isFollowed: boolean;
  visible: boolean;
}

export interface TripSummary {
  routeId: string;
  category: RouteCategory;
  score: number;
  passengersServed: number;
  violations: number;
  elapsedSimSeconds: number;
}
