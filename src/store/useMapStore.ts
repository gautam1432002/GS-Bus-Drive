import { create } from 'zustand';
import { RouteDef } from '../types/game';

const MAP_STORAGE_KEY = 'ags_bus_v2_map';

export interface MapSettingsSnapshot {
  trafficDensity: number; // 0..70 vehicles
  pedestrianDensity: number; // 0..100 %
  signalCycleSpeed: number; // 0.5..2.5x
}

const DEFAULT_MAP_SETTINGS: MapSettingsSnapshot = {
  trafficDensity: 36,
  pedestrianDensity: 75,
  signalCycleSpeed: 1.0,
};

function loadMapSettings(): MapSettingsSnapshot {
  try {
    const raw = localStorage.getItem(MAP_STORAGE_KEY);
    if (raw) return { ...DEFAULT_MAP_SETTINGS, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return { ...DEFAULT_MAP_SETTINGS };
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
  resetDefaultCity: () => void;
  exportCityJson: (routes: RouteDef[]) => string;
  importCityJson: (jsonStr: string) => { ok: boolean; routes?: RouteDef[]; error?: string };
}

const initial = loadMapSettings();

export const useMapStore = create<MapState>((set, get) => ({
  ...initial,
  mapVersion: 1,

  setTrafficDensity: (trafficDensity) => {
    set((s) => {
      const snap = { trafficDensity, pedestrianDensity: s.pedestrianDensity, signalCycleSpeed: s.signalCycleSpeed };
      persist(snap);
      return { trafficDensity };
    });
  },

  setPedestrianDensity: (pedestrianDensity) => {
    set((s) => {
      const snap = { trafficDensity: s.trafficDensity, pedestrianDensity, signalCycleSpeed: s.signalCycleSpeed };
      persist(snap);
      return { pedestrianDensity };
    });
  },

  setSignalCycleSpeed: (signalCycleSpeed) => {
    set((s) => {
      const snap = { trafficDensity: s.trafficDensity, pedestrianDensity: s.pedestrianDensity, signalCycleSpeed };
      persist(snap);
      return { signalCycleSpeed };
    });
  },

  resetDefaultCity: () => {
    persist(DEFAULT_MAP_SETTINGS);
    set((s) => ({ ...DEFAULT_MAP_SETTINGS, mapVersion: s.mapVersion + 1 }));
  },

  exportCityJson: (routes) => {
    const s = get();
    return JSON.stringify(
      {
        version: 2,
        settings: {
          trafficDensity: s.trafficDensity,
          pedestrianDensity: s.pedestrianDensity,
          signalCycleSpeed: s.signalCycleSpeed,
        },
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
      if (parsed.settings) {
        const snap: MapSettingsSnapshot = {
          trafficDensity: Number(parsed.settings.trafficDensity ?? 36),
          pedestrianDensity: Number(parsed.settings.pedestrianDensity ?? 75),
          signalCycleSpeed: Number(parsed.settings.signalCycleSpeed ?? 1.0),
        };
        persist(snap);
        set((s) => ({ ...snap, mapVersion: s.mapVersion + 1 }));
      }
      const routes: RouteDef[] | undefined =
        Array.isArray(parsed.routes) && parsed.routes.length > 0 ? parsed.routes : undefined;
      return { ok: true, routes };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to parse JSON' };
    }
  },
}));
