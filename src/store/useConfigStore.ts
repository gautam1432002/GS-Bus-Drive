import { create } from 'zustand';
import {
  BuildingTheme,
  GraphicsQuality,
  RimFinish,
} from '../types/game';
import { PAINT_SCHEMES } from './constants';

export interface ConfigSnapshot {
  busModel: number;
  paintScheme: number;
  customColors: boolean;
  colorBody: string;
  colorRoof: string;
  colorStripe: string;
  rimFinish: RimFinish;
  fleetPaintRule: 0 | 1;
  buildingTheme: BuildingTheme;
  defaultCamera: number; // 0..5 (6 modes)
  autoReverseCam: boolean;
  graphicsQuality: GraphicsQuality;
  audioEnabled: boolean;
  masterVolume: number;
}

export const DEFAULT_CONFIG: ConfigSnapshot = {
  busModel: 0,
  paintScheme: 0,
  customColors: false,
  colorBody: '#1f5fa8',
  colorRoof: '#f4f7fa',
  colorStripe: '#ffc20e',
  rimFinish: 'silver',
  fleetPaintRule: 0,
  buildingTheme: 0,
  defaultCamera: 0, // Mode 1: Default Camera
  autoReverseCam: true,
  graphicsQuality: 1, // Balanced 2048px shadows
  audioEnabled: true,
  masterVolume: 0.7,
};

const STORAGE_KEY = 'ags_bus_v2_cfg';

function loadConfig(): ConfigSnapshot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return { ...DEFAULT_CONFIG };
}

interface ConfigState extends ConfigSnapshot {
  savedSnapshot: ConfigSnapshot;
  isDirty: boolean;
  updateConfig: (patch: Partial<ConfigSnapshot>, autoSave?: boolean) => void;
  saveConfig: () => void;
  revertConfig: () => void;
  resetDefaults: () => void;
  getActiveLivery: () => [string, string, string];
}

const initial = loadConfig();

export const useConfigStore = create<ConfigState>((set, get) => ({
  ...initial,
  savedSnapshot: { ...initial },
  isDirty: false,

  updateConfig: (patch, autoSave = false) => {
    set((state) => {
      const next: ConfigSnapshot = {
        busModel: patch.busModel ?? state.busModel,
        paintScheme: patch.paintScheme ?? state.paintScheme,
        customColors: patch.customColors ?? state.customColors,
        colorBody: patch.colorBody ?? state.colorBody,
        colorRoof: patch.colorRoof ?? state.colorRoof,
        colorStripe: patch.colorStripe ?? state.colorStripe,
        rimFinish: patch.rimFinish ?? state.rimFinish,
        fleetPaintRule: patch.fleetPaintRule ?? state.fleetPaintRule,
        buildingTheme: patch.buildingTheme ?? state.buildingTheme,
        defaultCamera: patch.defaultCamera ?? state.defaultCamera,
        autoReverseCam: patch.autoReverseCam ?? state.autoReverseCam,
        graphicsQuality: patch.graphicsQuality ?? state.graphicsQuality,
        audioEnabled: patch.audioEnabled ?? state.audioEnabled,
        masterVolume: patch.masterVolume ?? state.masterVolume,
      };
      if (autoSave) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return { ...next, savedSnapshot: { ...next }, isDirty: false };
      }
      const isDirty = JSON.stringify(next) !== JSON.stringify(state.savedSnapshot);
      return { ...next, isDirty };
    });
  },

  saveConfig: () => {
    const s = get();
    const snap: ConfigSnapshot = {
      busModel: s.busModel,
      paintScheme: s.paintScheme,
      customColors: s.customColors,
      colorBody: s.colorBody,
      colorRoof: s.colorRoof,
      colorStripe: s.colorStripe,
      rimFinish: s.rimFinish,
      fleetPaintRule: s.fleetPaintRule,
      buildingTheme: s.buildingTheme,
      defaultCamera: s.defaultCamera,
      autoReverseCam: s.autoReverseCam,
      graphicsQuality: s.graphicsQuality,
      audioEnabled: s.audioEnabled,
      masterVolume: s.masterVolume,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snap));
    } catch {
      // ignore
    }
    set({ savedSnapshot: snap, isDirty: false });
  },

  revertConfig: () => {
    const { savedSnapshot } = get();
    set({ ...savedSnapshot, isDirty: false });
  },

  resetDefaults: () => {
    set({
      ...DEFAULT_CONFIG,
      isDirty: JSON.stringify(DEFAULT_CONFIG) !== JSON.stringify(get().savedSnapshot),
    });
  },

  getActiveLivery: () => {
    const s = get();
    if (s.customColors) return [s.colorBody, s.colorRoof, s.colorStripe];
    const scheme = PAINT_SCHEMES[s.paintScheme] || PAINT_SCHEMES[0];
    return [scheme.body, scheme.roof, scheme.stripe];
  },
}));
