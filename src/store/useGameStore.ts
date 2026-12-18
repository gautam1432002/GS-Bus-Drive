import { create } from 'zustand';
import { BUS_BAY_MAP } from '../engine/world/BusBayBuilder';
import { TERMINAL_MAP } from '../engine/world/TerminalBuilder';
import { findGraphPath } from '../engine/world/WorldGraph';
import {
  HudTelemetry,
  MinimapBus,
  OrbitTarget,
  RouteCategory,
  RouteDef,
  RouteStopRef,
  ScreenMode,
  TimeOfDay,
  ToastMessage,
  TripSummary,
} from '../types/game';
import { CAMERA_MODES } from './constants';

const ROUTES_STORAGE_KEY = 'ags_bus_v2_routes_r4';

function buildRouteFromNodeSequence(
  partial: Omit<RouteDef, 'nodePath'>,
  nodePath: string[]
): RouteDef {
  return { ...partial, nodePath };
}

function stopFromTerminal(termId: string): RouteStopRef {
  const t = TERMINAL_MAP.get(termId)!;
  return { kind: 'terminal', id: t.id, nodeId: t.nodeId, name: t.name };
}

function stopFromBay(bayId: string, fallbackNodeId: string): RouteStopRef {
  const b = BUS_BAY_MAP.get(bayId);
  return {
    kind: 'bay',
    id: bayId,
    nodeId: fallbackNodeId,
    name: b?.name || bayId,
  };
}

export const DEFAULT_V2_ROUTES: RouteDef[] = [
  // Category 1: City Bus Services (Full-size 12m–12.5m Metro Fleet)
  buildRouteFromNodeSequence(
    {
      id: 'C1 Metro Central',
      category: 'city',
      color: '#22c55e',
      busModel: 0,
      speed: 15,
      fromTerminalId: 'west',
      toTerminalId: 'east',
      stops: [
        stopFromTerminal('west'),
        stopFromBay('bay_clk_mkt_l', 'sq_clock'),
        stopFromBay('bay_ind_r', 'sig_east_ind'),
        stopFromTerminal('east'),
      ],
      turnaroundWait: 8,
      fleetStart: 2,
      fleetEnd: 2,
      dispatchFreq: 14,
      haltDuration: 5,
    },
    ['term_west', 'sig_nw_res', 'sq_market', 'sq_clock', 'sq_river', 'sig_east_ind', 'term_east']
  ),
  buildRouteFromNodeSequence(
    {
      id: 'C2 Tech & Park Express',
      category: 'city',
      color: '#0ea5e9',
      busModel: 1,
      speed: 17,
      fromTerminalId: 'north',
      toTerminalId: 'south',
      stops: [
        stopFromTerminal('north'),
        stopFromBay('bay_tech_riv', 'sq_river'),
        stopFromBay('bay_clk_s_r', 'sig_south_core'),
        stopFromTerminal('south'),
      ],
      turnaroundWait: 8,
      fleetStart: 2,
      fleetEnd: 1,
      dispatchFreq: 15,
      haltDuration: 5,
    },
    ['term_north', 'sig_north_core', 'sq_tech', 'sq_river', 'sq_clock', 'sig_south_core', 'term_south']
  ),
  buildRouteFromNodeSequence(
    {
      id: 'C3 Lakeside & Civic Line',
      category: 'city',
      color: '#f59e0b',
      busModel: 0,
      speed: 14,
      fromTerminalId: 'south',
      toTerminalId: 'north',
      stops: [
        stopFromTerminal('south'),
        stopFromBay('bay_park_l', 'sig_west_park'),
        stopFromBay('bay_clk_n_r', 'sig_north_core'),
        stopFromTerminal('north'),
      ],
      turnaroundWait: 8,
      fleetStart: 1,
      fleetEnd: 2,
      dispatchFreq: 16,
      haltDuration: 5,
    },
    ['term_south', 'sig_south_core', 'loc_park_e', 'sig_west_park', 'sq_market', 'sq_clock', 'sig_north_core', 'term_north']
  ),
  buildRouteFromNodeSequence(
    {
      id: 'C4 Suburban & South Flyover',
      category: 'city',
      color: '#10b981',
      busModel: 1,
      speed: 17,
      fromTerminalId: 'west',
      toTerminalId: 'east',
      stops: [
        stopFromTerminal('west'),
        stopFromBay('bay_sub_r', 'sig_sw_sub'),
        stopFromTerminal('east'),
      ],
      turnaroundWait: 8,
      fleetStart: 1,
      fleetEnd: 1,
      dispatchFreq: 16,
      haltDuration: 5,
    },
    ['term_west', 'loc_res_w', 'sig_west_park', 'sig_sw_sub', 'bp_sw', 'bp_se', 'loc_ind_s', 'sig_east_ind', 'term_east']
  ),
  buildRouteFromNodeSequence(
    {
      id: 'C5 Express Ring Viaduct',
      category: 'city',
      color: '#3b82f6',
      busModel: 1,
      speed: 20,
      fromTerminalId: 'west',
      toTerminalId: 'south',
      stops: [
        stopFromTerminal('west'),
        stopFromTerminal('east'),
        stopFromTerminal('south'),
      ],
      turnaroundWait: 8,
      fleetStart: 1,
      fleetEnd: 1,
      dispatchFreq: 17,
      haltDuration: 5,
    },
    ['term_west', 'bp_nw', 'bp_ne', 'term_east', 'sig_ne_tech', 'sig_east_ind', 'loc_ind_s', 'sig_south_core', 'term_south']
  ),

  // Category 2: Intercity Mini-Bus Services (7.2m–8m Regional & Village Lines)
  buildRouteFromNodeSequence(
    {
      id: 'IC-10 Greenvale Valley',
      category: 'intercity',
      color: '#a855f7',
      busModel: 2,
      speed: 21,
      fromTerminalId: 'west',
      toTerminalId: 'north',
      stops: [
        stopFromTerminal('west'),
        stopFromBay('bay_rb_main', 'vil_riverbend'),
        stopFromBay('bay_gv_north', 'vil_greenvale'),
        stopFromTerminal('north'),
      ],
      turnaroundWait: 10,
      fleetStart: 1,
      fleetEnd: 1,
      dispatchFreq: 18,
      haltDuration: 6,
    },
    ['term_west', 'vil_riverbend', 'vil_greenvale', 'term_north']
  ),
  buildRouteFromNodeSequence(
    {
      id: 'IC-20 Hillcrest Highlands',
      category: 'intercity',
      color: '#ec4899',
      busModel: 3,
      speed: 22,
      fromTerminalId: 'north',
      toTerminalId: 'east',
      stops: [
        stopFromTerminal('north'),
        stopFromBay('bay_hc_main', 'vil_hillcrest'),
        stopFromTerminal('east'),
      ],
      turnaroundWait: 10,
      fleetStart: 1,
      fleetEnd: 1,
      dispatchFreq: 18,
      haltDuration: 6,
    },
    ['term_north', 'bp_ne', 'vil_hillcrest', 'term_east']
  ),
  buildRouteFromNodeSequence(
    {
      id: 'IC-30 Meadowbrook Express',
      category: 'intercity',
      color: '#14b8a6',
      busModel: 3,
      speed: 21,
      fromTerminalId: 'south',
      toTerminalId: 'east',
      stops: [
        stopFromTerminal('south'),
        stopFromBay('bay_mb_south', 'vil_meadowbrook'),
        stopFromTerminal('east'),
      ],
      turnaroundWait: 10,
      fleetStart: 1,
      fleetEnd: 1,
      dispatchFreq: 18,
      haltDuration: 6,
    },
    ['term_south', 'vil_meadowbrook', 'bp_se', 'term_east']
  ),
  buildRouteFromNodeSequence(
    {
      id: 'IC-40 Northern Ridge Link',
      category: 'intercity',
      color: '#f97316',
      busModel: 2,
      speed: 22,
      fromTerminalId: 'west',
      toTerminalId: 'north',
      stops: [
        stopFromTerminal('west'),
        stopFromBay('bay_gv_main', 'vil_greenvale'),
        stopFromTerminal('north'),
      ],
      turnaroundWait: 10,
      fleetStart: 1,
      fleetEnd: 1,
      dispatchFreq: 20,
      haltDuration: 6,
    },
    ['term_west', 'bp_nw', 'vil_greenvale', 'term_north']
  ),
  buildRouteFromNodeSequence(
    {
      id: 'IC-50 Pinecrest Hollow Express',
      category: 'intercity',
      color: '#06b6d4',
      busModel: 2,
      speed: 22,
      fromTerminalId: 'north',
      toTerminalId: 'west',
      stops: [
        stopFromTerminal('north'),
        stopFromBay('bay_pc_main', 'vil_pinecrest'),
        stopFromBay('bay_gv_main_l', 'bp_nw'),
        stopFromTerminal('west'),
      ],
      turnaroundWait: 10,
      fleetStart: 1,
      fleetEnd: 1,
      dispatchFreq: 20,
      haltDuration: 6,
    },
    ['term_north', 'vil_pinecrest', 'vil_greenvale', 'bp_nw', 'term_west']
  ),
  buildRouteFromNodeSequence(
    {
      id: 'IC-60 Oakridge Crossing Link',
      category: 'intercity',
      color: '#84cc16',
      busModel: 3,
      speed: 22,
      fromTerminalId: 'south',
      toTerminalId: 'east',
      stops: [
        stopFromTerminal('south'),
        stopFromBay('bay_or_main', 'vil_oakridge'),
        stopFromBay('bay_mb_south', 'vil_meadowbrook'),
        stopFromTerminal('east'),
      ],
      turnaroundWait: 10,
      fleetStart: 1,
      fleetEnd: 1,
      dispatchFreq: 20,
      haltDuration: 6,
    },
    ['term_south', 'vil_oakridge', 'vil_meadowbrook', 'bp_se', 'term_east']
  ),
];

function loadRoutes(): RouteDef[] {
  try {
    const raw = localStorage.getItem(ROUTES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        // Refresh terminal/bay display names after world updates while keeping custom routes intact
        const list = parsed as RouteDef[];
        return list.map((r) => ({
          ...r,
          stops: r.stops.map((st) => {
            if (st.kind === 'terminal') {
              const t = TERMINAL_MAP.get(st.id);
              return t ? { ...st, name: t.name } : st;
            }
            const b = BUS_BAY_MAP.get(st.id);
            return b ? { ...st, name: b.name } : st;
          }),
        }));
      }
    }
  } catch {
    // ignore
  }
  return JSON.parse(JSON.stringify(DEFAULT_V2_ROUTES));
}

function persistRoutes(routes: RouteDef[]) {
  try {
    localStorage.setItem(ROUTES_STORAGE_KEY, JSON.stringify(routes));
  } catch {
    // ignore
  }
}

export interface FleetAdjustEvent {
  routeId: string;
  origin: 0 | 1;
  delta: number;
}

interface GameState {
  screen: ScreenMode;
  routes: RouteDef[];
  selectedRouteId: string;
  timeOfDay: TimeOfDay;
  isDrivingMode: boolean;
  paused: boolean;
  simSpeed: number;
  cameraMode: number; // 0..5 (6 exact modes)
  wipersOn: boolean;
  showRouteStrips: boolean;
  freeJumpTarget: OrbitTarget | null;
  orbitTargets: OrbitTarget[];
  routeFilter: string | null;
  categoryFilter: 'all' | 'city' | 'intercity';
  followBusRequest: number;
  simSessionId: number;
  tripSummary: TripSummary | null;

  telemetry: HudTelemetry;
  minimapBuses: MinimapBus[];
  toasts: ToastMessage[];
  pendingFleetAdjusts: FleetAdjustEvent[];

  // Showroom
  showroomSpinWheels: boolean;
  showroomDoorsOpen: boolean;
  showroomLightsOn: boolean;

  setScreen: (screen: ScreenMode) => void;
  selectRoute: (id: string) => void;
  setTimeOfDay: (env: TimeOfDay) => void;
  cycleTimeOfDay: () => void;
  startSimulation: (driving: boolean, defaultCam: number) => void;
  exitToHome: () => void;
  togglePause: () => void;
  setSimSpeed: (speed: number) => void;
  setCameraMode: (mode: number) => void;
  cycleCameraMode: () => void;
  toggleWipers: () => void;
  toggleRouteStrips: () => void;
  jumpFreeCameraTo: (target: OrbitTarget | null) => void;
  setOrbitTargets: (targets: OrbitTarget[]) => void;
  setRouteFilter: (routeId: string | null) => void;
  setCategoryFilter: (cat: 'all' | 'city' | 'intercity') => void;
  cycleFollowedBus: (delta: number) => void;

  upsertRoute: (route: RouteDef, isExisting?: boolean, originalId?: string) => { ok: boolean; error?: string };
  duplicateRoute: (id: string) => RouteDef | null;
  reorderRouteStops: (routeId: string, stops: RouteStopRef[], nodePath: string[]) => void;
  syncBayRefAcrossRoutes: (bayId: string, nodeId: string, name: string) => void;
  toggleRouteActive: (id: string) => void;
  deleteRoute: (id: string) => void;
  setRoutesList: (routes: RouteDef[]) => void;
  resetDefaultRoutes: () => void;
  adjustRouteFleet: (routeId: string, isStart: boolean, delta: number, inLiveSim?: boolean) => void;
  consumeFleetAdjusts: () => FleetAdjustEvent[];

  updateTelemetry: (t: Partial<HudTelemetry>) => void;
  setMinimapBuses: (buses: MinimapBus[]) => void;
  pushToast: (text: string, color?: string) => void;
  setTripSummary: (summary: TripSummary | null) => void;

  setShowroomSpinWheels: (v: boolean) => void;
  setShowroomDoorsOpen: (v: boolean) => void;
  setShowroomLightsOn: (v: boolean) => void;
}

const initialTelemetry: HudTelemetry = {
  simClock: '07:00',
  simSeconds: 0,
  speedKmh: 0,
  gear: 'D',
  handbrake: false,
  leftIndicator: false,
  rightIndicator: false,
  hazards: false,
  passengers: 0,
  capacity: 54,
  score: 0,
  passengersServed: 0,
  redLightViolations: 0,
  nextStopName: 'West Metro Hub',
  nextStopDist: 0,
  upcomingStops: [],
  routeDirection: '',
  haltRemaining: 0,
  isHalted: false,
  inBusBay: false,
  bayStepLabel: 'Ready',
  routeLabel: 'C1 Metro Central',
  routeCategory: 'city',
  signalState: 'clear',
  signalDist: 0,
  signalCountdown: 0,
  signalName: '',
  activeBusLabel: 'C1 Metro Central',
  doorsOpen: false,
  kneeling: false,
  lightsOn: false,
  wipersOn: false,
  smartCameraContext: 'Urban Cruise',
};

let toastSeq = 1;
const initRoutes = loadRoutes();

export const useGameStore = create<GameState>((set, get) => ({
  screen: 'home',
  routes: initRoutes,
  selectedRouteId: initRoutes[0]?.id || '',
  timeOfDay: 0,
  isDrivingMode: true,
  paused: false,
  simSpeed: 1,
  cameraMode: 0,
  wipersOn: false,
  showRouteStrips: true,
  freeJumpTarget: null,
  orbitTargets: [],
  routeFilter: null,
  categoryFilter: 'all',
  followBusRequest: 0,
  simSessionId: 1,
  tripSummary: null,
  telemetry: initialTelemetry,
  minimapBuses: [],
  toasts: [],
  pendingFleetAdjusts: [],

  showroomSpinWheels: true,
  showroomDoorsOpen: false,
  showroomLightsOn: true,

  setScreen: (screen) => set({ screen }),
  selectRoute: (selectedRouteId) => set({ selectedRouteId }),
  setTimeOfDay: (timeOfDay) => set({ timeOfDay }),
  cycleTimeOfDay: () => set((s) => ({ timeOfDay: ((s.timeOfDay + 1) % 3) as TimeOfDay })),

  startSimulation: (driving, defaultCam) =>
    set((s) => ({
      screen: 'game',
      isDrivingMode: driving,
      paused: false,
      simSpeed: 1,
      cameraMode: Math.max(0, Math.min(CAMERA_MODES.length - 1, defaultCam)),
      routeFilter: null,
      categoryFilter: 'all',
      tripSummary: null,
      simSessionId: s.simSessionId + 1,
      telemetry: { ...initialTelemetry },
      pendingFleetAdjusts: [],
    })),

  exitToHome: () => set({ screen: 'home', tripSummary: null, paused: false }),
  togglePause: () => set((s) => ({ paused: !s.paused })),
  setSimSpeed: (simSpeed) => set({ simSpeed }),

  setCameraMode: (mode) =>
    set({
      cameraMode: Math.max(0, Math.min(CAMERA_MODES.length - 1, mode)),
    }),

  cycleCameraMode: () =>
    set((s) => ({
      cameraMode: (s.cameraMode + 1) % CAMERA_MODES.length,
    })),

  toggleWipers: () => set((s) => ({ wipersOn: !s.wipersOn })),
  toggleRouteStrips: () => set((s) => ({ showRouteStrips: !s.showRouteStrips })),
  jumpFreeCameraTo: (freeJumpTarget) => set({ freeJumpTarget, cameraMode: 5 }),
  setOrbitTargets: (orbitTargets) => set({ orbitTargets }),

  setRouteFilter: (routeId) =>
    set((s) => ({
      routeFilter: !routeId || s.routeFilter === routeId ? null : routeId,
    })),

  setCategoryFilter: (categoryFilter) => set({ categoryFilter, routeFilter: null }),

  cycleFollowedBus: (delta) =>
    set((s) => ({
      followBusRequest: s.followBusRequest + (delta >= 0 ? 1 : -1) * 1000 + delta,
    })),

  upsertRoute: (route, isExisting = false, originalId) => {
    const id = route.id.trim();
    if (!id) return { ok: false, error: 'Give the route a unique ID.' };
    const { routes } = get();
    const lookupId = originalId || id;
    const existingIdx = routes.findIndex((r) => r.id === lookupId);
    const conflictIdx = routes.findIndex((r) => r.id === id);
    if (conflictIdx >= 0 && (!isExisting || conflictIdx !== existingIdx)) {
      return { ok: false, error: 'That route ID already exists.' };
    }
    const normalized: RouteDef = {
      ...route,
      id,
      directionMode: route.directionMode || 'bidirectional',
      turnaroundMode: route.turnaroundMode || 'terminal',
      fleetEnd: route.directionMode === 'one-way' ? 0 : route.fleetEnd,
    };
    const next = [...routes];
    if (existingIdx >= 0 && isExisting) next[existingIdx] = normalized;
    else next.push(normalized);
    persistRoutes(next);
    set({ routes: next, selectedRouteId: id });
    return { ok: true };
  },

  duplicateRoute: (id) => {
    const src = get().routes.find((r) => r.id === id);
    if (!src) return null;
    const copy: RouteDef = JSON.parse(JSON.stringify(src));
    let candidate = `${src.id} Copy`;
    let n = 2;
    while (get().routes.some((r) => r.id === candidate)) {
      candidate = `${src.id} Copy ${n++}`;
    }
    copy.id = candidate;
    copy.active = false;
    const next = [...get().routes, copy];
    persistRoutes(next);
    set({ routes: next });
    return copy;
  },

  reorderRouteStops: (routeId, stops, nodePath) => {
    set((s) => {
      const next = s.routes.map((r) =>
        r.id === routeId
          ? {
              ...r,
              stops,
              nodePath,
              fromTerminalId: stops[0]?.kind === 'terminal' ? stops[0].id : r.fromTerminalId,
              toTerminalId:
                stops[stops.length - 1]?.kind === 'terminal'
                  ? stops[stops.length - 1].id
                  : r.toTerminalId,
            }
          : r
      );
      persistRoutes(next);
      return { routes: next };
    });
  },

  syncBayRefAcrossRoutes: (bayId, nodeId, name) => {
    set((s) => {
      const next = s.routes.map((r) => ({
        ...r,
        stops: r.stops.map((st) =>
          st.kind === 'bay' && st.id === bayId ? { ...st, nodeId, name } : st
        ),
      }));
      persistRoutes(next);
      return { routes: next };
    });
  },

  toggleRouteActive: (id) => {
    set((s) => {
      const next = s.routes.map((r) => (r.id === id ? { ...r, active: r.active === false } : r));
      persistRoutes(next);
      return { routes: next };
    });
  },

  deleteRoute: (id) => {
    set((s) => {
      const next = s.routes.filter((r) => r.id !== id);
      const finalRoutes = next.length > 0 ? next : JSON.parse(JSON.stringify(DEFAULT_V2_ROUTES));
      persistRoutes(finalRoutes);
      const selectedRouteId = finalRoutes.some((r: RouteDef) => r.id === s.selectedRouteId)
        ? s.selectedRouteId
        : finalRoutes[0].id;
      return { routes: finalRoutes, selectedRouteId };
    });
  },

  setRoutesList: (routes) => {
    const finalRoutes = routes.length > 0 ? routes : JSON.parse(JSON.stringify(DEFAULT_V2_ROUTES));
    persistRoutes(finalRoutes);
    set({ routes: finalRoutes, selectedRouteId: finalRoutes[0].id });
  },

  resetDefaultRoutes: () => {
    const def = JSON.parse(JSON.stringify(DEFAULT_V2_ROUTES));
    persistRoutes(def);
    set({ routes: def, selectedRouteId: def[0].id });
  },

  adjustRouteFleet: (routeId, isStart, delta, inLiveSim = false) => {
    set((s) => {
      const target = s.routes.find((r) => r.id === routeId);
      if (!target) return s;
      const field = isStart ? 'fleetStart' : 'fleetEnd';
      const nextVal = Math.max(0, Math.min(6, target[field] + delta));
      if (nextVal === target[field]) return s;
      const actualDelta = nextVal - target[field];
      const nextRoutes = s.routes.map((r) => (r.id === routeId ? { ...r, [field]: nextVal } : r));
      persistRoutes(nextRoutes);
      const origin: 0 | 1 = isStart ? 1 : 0;
      const pending = inLiveSim
        ? [...s.pendingFleetAdjusts, { routeId, origin, delta: actualDelta }]
        : s.pendingFleetAdjusts;
      return { routes: nextRoutes, pendingFleetAdjusts: pending };
    });
  },

  consumeFleetAdjusts: () => {
    const items = get().pendingFleetAdjusts;
    if (items.length > 0) set({ pendingFleetAdjusts: [] });
    return items;
  },

  updateTelemetry: (patch) =>
    set((s) => ({
      telemetry: { ...s.telemetry, ...patch },
    })),

  setMinimapBuses: (minimapBuses) => set({ minimapBuses }),

  pushToast: (text, color = '#ffffff') => {
    const id = toastSeq++;
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, color }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 2100);
  },

  setTripSummary: (tripSummary) => set({ tripSummary }),

  setShowroomSpinWheels: (showroomSpinWheels) => set({ showroomSpinWheels }),
  setShowroomDoorsOpen: (showroomDoorsOpen) => set({ showroomDoorsOpen }),
  setShowroomLightsOn: (showroomLightsOn) => set({ showroomLightsOn }),
}));
