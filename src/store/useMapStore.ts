import { create } from 'zustand';
import { clearRouteTrajectoryCache } from '../engine/sim/Pathfinding';
import { syncBusBays } from '../engine/world/BusBayBuilder';
import { CustomBusStopSpec, RouteDef } from '../types/game';

const MAP_STORAGE_KEY = 'ags_bus_v2_map';

export interface MapSettingsSnapshot {
  trafficDensity: number; // 0..70 vehicles
  pedestrianDensity: number; // 0..100 %
  signalCycleSpeed: number; // 0.5..2.5x
  customStops: CustomBusStopSpec[];
}

const DEFAULT_MAP_SETTINGS: MapSettingsSnapshot = {
  trafficDensity: 36,
  pedestrianDensity: 75,
  signalCycleSpeed: 1.0,
  customStops: [],
};

function loadMapSettings(): MapSettingsSnapshot {
  try {
    const raw = localStorage.getItem(MAP_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        trafficDensity: Number(parsed.trafficDensity ?? DEFAULT_MAP_SETTINGS.trafficDensity),
        pedestrianDensity: Number(parsed.pedestrianDensity ?? DEFAULT_MAP_SETTINGS.pedestrianDensity),
        signalCycleSpeed: Number(parsed.signalCycleSpeed ?? DEFAULT_MAP_SETTINGS.signalCycleSpeed),
        customStops: Array.isArray(parsed.customStops) ? parsed.customStops : [],
      };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_MAP_SETTINGS, customStops: [] };
}

function persist(snap: MapSettingsSnapshot) {
  try {
    localStorage.setItem(MAP_STORAGE_KEY, JSON.stringify(snap));
  } catch {
    // ignore
  }
}

interface MapState extends MapSettingsSnapshot {
  mapVersion: number;
  setTrafficDensity: (v: number) => void;
  setPedestrianDensity: (v: number) => void;
  setSignalCycleSpeed: (v: number) => void;
  addCustomBusStop: (spec: CustomBusStopSpec) => void;
  repositionBusStop: (bayId: string, spec: Omit<CustomBusStopSpec, 'id' | 'isOverrideForId'>) => void;
  deleteCustomBusStop: (id: string) => void;
  bumpMapVersion: () => void;
  resetDefaultCity: () => void;
  exportCityJson: (routes: RouteDef[]) => string;
  importCityJson: (jsonStr: string) => { ok: boolean; routes?: RouteDef[]; error?: string };
}

const initial = loadMapSettings();
syncBusBays(initial.customStops);

export const useMapStore = create<MapState>((set, get) => ({
  ...initial,
  mapVersion: 1,

  setTrafficDensity: (trafficDensity) => {
    set((s) => {
      const snap = {
        trafficDensity,
        pedestrianDensity: s.pedestrianDensity,
        signalCycleSpeed: s.signalCycleSpeed,
        customStops: s.customStops,
      };
      persist(snap);
      return { trafficDensity };
    });
  },

  setPedestrianDensity: (pedestrianDensity) => {
    set((s) => {
      const snap = {
        trafficDensity: s.trafficDensity,
        pedestrianDensity,
        signalCycleSpeed: s.signalCycleSpeed,
        customStops: s.customStops,
      };
      persist(snap);
      return { pedestrianDensity };
    });
  },

  setSignalCycleSpeed: (signalCycleSpeed) => {
    set((s) => {
      const snap = {
        trafficDensity: s.trafficDensity,
        pedestrianDensity: s.pedestrianDensity,
        signalCycleSpeed,
        customStops: s.customStops,
      };
      persist(snap);
      return { signalCycleSpeed };
    });
  },

  addCustomBusStop: (spec) => {
    set((s) => {
      const nextCustom = [...s.customStops.filter((c) => c.id !== spec.id), spec];
      syncBusBays(nextCustom);
      clearRouteTrajectoryCache();
      const snap = {
        trafficDensity: s.trafficDensity,
        pedestrianDensity: s.pedestrianDensity,
        signalCycleSpeed: s.signalCycleSpeed,
        customStops: nextCustom,
      };
      persist(snap);
      return { customStops: nextCustom, mapVersion: s.mapVersion + 1 };
    });
  },

  repositionBusStop: (bayId, spec) => {
    set((s) => {
      const existingCustom = s.customStops.find((c) => c.id === bayId && !c.isOverrideForId);
      let nextCustom: CustomBusStopSpec[];
      if (existingCustom) {
        nextCustom = s.customStops.map((c) =>
          c.id === bayId ? { ...c, ...spec, id: bayId } : c
        );
      } else {
        const overrideSpec: CustomBusStopSpec = {
          id: `ov_${bayId}`,
          isOverrideForId: bayId,
          ...spec,
        };
        nextCustom = [
          ...s.customStops.filter((c) => c.isOverrideForId !== bayId),
          overrideSpec,
        ];
      }
      syncBusBays(nextCustom);
      clearRouteTrajectoryCache();
      const snap = {
        trafficDensity: s.trafficDensity,
        pedestrianDensity: s.pedestrianDensity,
        signalCycleSpeed: s.signalCycleSpeed,
        customStops: nextCustom,
      };
      persist(snap);
      return { customStops: nextCustom, mapVersion: s.mapVersion + 1 };
    });
  },

  deleteCustomBusStop: (id) => {
    set((s) => {
      const nextCustom = s.customStops.filter((c) => c.id !== id && c.isOverrideForId !== id);
      syncBusBays(nextCustom);
      clearRouteTrajectoryCache();
      const snap = {
        trafficDensity: s.trafficDensity,
        pedestrianDensity: s.pedestrianDensity,
        signalCycleSpeed: s.signalCycleSpeed,
        customStops: nextCustom,
      };
      persist(snap);
      return { customStops: nextCustom, mapVersion: s.mapVersion + 1 };
    });
  },

  bumpMapVersion: () => set((s) => ({ mapVersion: s.mapVersion + 1 })),

  resetDefaultCity: () => {
    syncBusBays([]);
    clearRouteTrajectoryCache();
    const def = { ...DEFAULT_MAP_SETTINGS, customStops: [] };
    persist(def);
    set((s) => ({ ...def, mapVersion: s.mapVersion + 1 }));
  },

  exportCityJson: (routes) => {
    const s = get();
    return JSON.stringify(
      {
        version: 3,
        settings: {
          trafficDensity: s.trafficDensity,
          pedestrianDensity: s.pedestrianDensity,
          signalCycleSpeed: s.signalCycleSpeed,
        },
        customStops: s.customStops,
        routes,
      },
      null,
      2
    );
  },

  importCityJson: (jsonStr) => {
    try {
      const parsed = JSON.parse(jsonStr);
      if (!parsed || typeof parsed !== 'object') {
        return { ok: false, error: 'Invalid JSON file.' };
      }
      const nextCustom: CustomBusStopSpec[] = Array.isArray(parsed.customStops)
        ? parsed.customStops
        : get().customStops;
      syncBusBays(nextCustom);
      clearRouteTrajectoryCache();

      const snap: MapSettingsSnapshot = {
        trafficDensity: Number(parsed.settings?.trafficDensity ?? get().trafficDensity),
        pedestrianDensity: Number(parsed.settings?.pedestrianDensity ?? get().pedestrianDensity),
        signalCycleSpeed: Number(parsed.settings?.signalCycleSpeed ?? get().signalCycleSpeed),
        customStops: nextCustom,
      };
      persist(snap);
      set((s) => ({ ...snap, mapVersion: s.mapVersion + 1 }));

      const routes: RouteDef[] | undefined =
        Array.isArray(parsed.routes) && parsed.routes.length > 0 ? parsed.routes : undefined;
      return { ok: true, routes };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to parse JSON' };
    }
  },
}));
