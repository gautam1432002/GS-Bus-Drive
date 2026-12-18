import React, { useRef, useState } from 'react';
import { Download, RotateCcw, Upload } from 'lucide-react';
import { CAMERA_MODES } from '../../../store/constants';
import { useConfigStore } from '../../../store/useConfigStore';
import { useGameStore } from '../../../store/useGameStore';
import { useMapStore } from '../../../store/useMapStore';
import { SoundEngine } from '../../../engine/audio/SoundEngine';
import { BuildingTheme, GraphicsQuality } from '../../../types/game';

export const WorldSettingsTab: React.FC = () => {
  const cfg = useConfigStore();
  const mapStore = useMapStore();
  const routes = useGameStore((s) => s.routes);
  const setRoutesList = useGameStore((s) => s.setRoutesList);
  const resetDefaultRoutes = useGameStore((s) => s.resetDefaultRoutes);

  const [mapStatusMsg, setMapStatusMsg] = useState('');
  const importInputRef = useRef<HTMLInputElement>(null);

  const handleExportJson = () => {
    const json = mapStore.exportCityJson(routes);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ags-bus-v2-regional-setup.json';
    a.click();
    URL.revokeObjectURL(url);
    setMapStatusMsg('Exported regional setup JSON.');
  };

  const handleImportJson = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = mapStore.importCityJson(String(reader.result || ''));
      if (!res.ok) {
        setMapStatusMsg(res.error || 'Import failed.');
        return;
      }
      if (res.routes) setRoutesList(res.routes);
      setMapStatusMsg('Imported regional setup JSON successfully!');
    };
    reader.readAsText(file);
  };

  return (
    <>
      <div className="bg-slate-950/70 border border-white/10 rounded-xl p-3 space-y-2.5">
        <div className="text-[11px] font-extrabold tracking-wider text-slate-400 uppercase">
          Architecture Theme
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {(['Urban Metro', 'Warm Heritage', 'Glass Tech'] as const).map((name, i) => (
            <button
              key={name}
              onClick={() => cfg.updateConfig({ buildingTheme: i as BuildingTheme })}
              className={`py-2 px-1 rounded-lg text-[11px] font-semibold border truncate cursor-pointer ${
                cfg.buildingTheme === i
                  ? 'bg-amber-400 text-slate-950 border-amber-300'
                  : 'bg-slate-900 text-slate-300 border-white/10'
              }`}
            >
              {name}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-slate-950/70 border border-white/10 rounded-xl p-3 space-y-2.5">
        <div className="text-[11px] font-extrabold tracking-wider text-slate-400 uppercase">
          Traffic, Pedestrians & Signals
        </div>
        <label className="block text-xs text-slate-300">
          <div className="flex justify-between mb-1">
            <span>Ambient Traffic Density</span>
            <b>{mapStore.trafficDensity} cars</b>
          </div>
          <input
            type="range"
            min={0}
            max={70}
            value={mapStore.trafficDensity}
            onChange={(e) => mapStore.setTrafficDensity(Number(e.target.value))}
            className="w-full accent-amber-400"
          />
        </label>
        <label className="block text-xs text-slate-300">
          <div className="flex justify-between mb-1">
            <span>Pedestrian Density</span>
            <b>{mapStore.pedestrianDensity}%</b>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={mapStore.pedestrianDensity}
            onChange={(e) => mapStore.setPedestrianDensity(Number(e.target.value))}
            className="w-full accent-amber-400"
          />
        </label>
        <label className="block text-xs text-slate-300">
          <div className="flex justify-between mb-1">
            <span>Signal Cycle Speed</span>
            <b>{mapStore.signalCycleSpeed.toFixed(1)}x</b>
          </div>
          <input
            type="range"
            min={0.5}
            max={2.5}
            step={0.1}
            value={mapStore.signalCycleSpeed}
            onChange={(e) => mapStore.setSignalCycleSpeed(Number(e.target.value))}
            className="w-full accent-amber-400"
          />
        </label>
      </div>

      <div className="bg-slate-950/70 border border-white/10 rounded-xl p-3 space-y-2.5">
        <div className="text-[11px] font-extrabold tracking-wider text-slate-400 uppercase">
          Camera, Graphics & Audio
        </div>
        <label className="block text-xs text-slate-300">
          Default Camera Mode
          <select
            value={cfg.defaultCamera}
            onChange={(e) => cfg.updateConfig({ defaultCamera: Number(e.target.value) })}
            className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
          >
            {CAMERA_MODES.map((m, i) => (
              <option key={m} value={i}>
                {i + 1}. {m}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
          <span>Auto-Reverse Cam on Shift to R</span>
          <input
            type="checkbox"
            checked={cfg.autoReverseCam}
            onChange={(e) => cfg.updateConfig({ autoReverseCam: e.target.checked })}
            className="accent-amber-400"
          />
        </label>
        <label className="block text-xs text-slate-300">
          WebGL Graphics Quality
          <select
            value={cfg.graphicsQuality}
            onChange={(e) =>
              cfg.updateConfig({ graphicsQuality: Number(e.target.value) as GraphicsQuality })
            }
            className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
          >
            <option value={2}>High / Ultra — 4096px Shadows & Bloom</option>
            <option value={1}>Balanced — 2048px Shadows & Bloom (60 FPS)</option>
            <option value={0}>Performance — Fast FPS</option>
          </select>
        </label>
        <label className="block text-xs text-slate-300">
          <div className="flex justify-between mb-1">
            <span>Master Audio ({cfg.audioEnabled ? 'On' : 'Muted'})</span>
            <b>{Math.round(cfg.masterVolume * 100)}%</b>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={cfg.masterVolume}
            onChange={(e) => {
              const v = Number(e.target.value);
              cfg.updateConfig({ masterVolume: v });
              SoundEngine.setSettings(cfg.audioEnabled, v);
            }}
            className="w-full accent-amber-400"
          />
        </label>
      </div>

      <div className="bg-slate-950/70 border border-white/10 rounded-xl p-3 space-y-2">
        <div className="grid grid-cols-3 gap-1.5">
          <button
            onClick={handleExportJson}
            className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export
          </button>
          <button
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" /> Import
          </button>
          <button
            onClick={() => {
              mapStore.resetDefaultCity();
              resetDefaultRoutes();
              setMapStatusMsg('Reset regional world, stops & routes to defaults.');
            }}
            className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 text-rose-200 text-xs font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImportJson(f);
            }}
          />
        </div>
        {mapStatusMsg && <p className="text-[11px] text-emerald-300">{mapStatusMsg}</p>}
      </div>
    </>
  );
};
