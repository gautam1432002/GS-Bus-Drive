import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  Bus,
  Building2,
  Check,
  Disc,
  DoorOpen,
  Download,
  Eye,
  Lightbulb,
  RotateCcw,
  Route,
  Save,
  Sliders,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  BUS_ARCHETYPES,
  CAMERA_MODES,
  PAINT_SCHEMES,
} from '../../store/constants';
import { useConfigStore } from '../../store/useConfigStore';
import { useGameStore } from '../../store/useGameStore';
import { useMapStore } from '../../store/useMapStore';
import { SoundEngine } from '../../engine/audio/SoundEngine';
import { TERMINALS } from '../../engine/world/TerminalBuilder';
import { findGraphPath } from '../../engine/world/WorldGraph';
import {
  BuildingTheme,
  GraphicsQuality,
  RimFinish,
  RouteCategory,
  RouteDef,
  RouteStopRef,
} from '../../types/game';
import { ShowroomPreview } from '../canvas/ShowroomPreview';
import { TacticalMapCanvas } from './TacticalMapCanvas';

type AdminTab = 'city' | 'intercity' | 'world' | 'showroom' | 'graphics';

function makeBlankRoute(category: RouteCategory): RouteDef {
  return {
    id: '',
    category,
    color: category === 'city' ? '#0ea5e9' : '#a855f7',
    busModel: category === 'city' ? 0 : 2,
    speed: category === 'city' ? 15 : 21,
    fromTerminalId: 'west',
    toTerminalId: 'east',
    stops: [],
    nodePath: [],
    turnaroundWait: 8,
    fleetStart: 1,
    fleetEnd: 1,
    dispatchFreq: 15,
    haltDuration: 5,
  };
}

function recomputeRoutePath(stops: RouteStopRef[]): { nodePath: string[]; distanceMeters: number } {
  if (stops.length < 2) return { nodePath: stops[0] ? [stops[0].nodeId] : [], distanceMeters: 0 };
  const full: string[] = [];
  let totalDist = 0;
  for (let i = 0; i < stops.length - 1; i++) {
    const seg = findGraphPath(stops[i].nodeId, stops[i + 1].nodeId);
    if (seg && seg.nodeIds.length > 0) {
      totalDist += seg.distanceMeters;
      if (full.length === 0) full.push(...seg.nodeIds);
      else full.push(...seg.nodeIds.slice(1));
    }
  }
  return { nodePath: full, distanceMeters: totalDist };
}

export const CommandCentre: React.FC = () => {
  const setScreen = useGameStore((s) => s.setScreen);
  const routes = useGameStore((s) => s.routes);
  const upsertRoute = useGameStore((s) => s.upsertRoute);
  const deleteRoute = useGameStore((s) => s.deleteRoute);
  const setRoutesList = useGameStore((s) => s.setRoutesList);
  const resetDefaultRoutes = useGameStore((s) => s.resetDefaultRoutes);
  const adjustRouteFleet = useGameStore((s) => s.adjustRouteFleet);

  const showroomSpinWheels = useGameStore((s) => s.showroomSpinWheels);
  const showroomDoorsOpen = useGameStore((s) => s.showroomDoorsOpen);
  const showroomLightsOn = useGameStore((s) => s.showroomLightsOn);
  const setShowroomSpinWheels = useGameStore((s) => s.setShowroomSpinWheels);
  const setShowroomDoorsOpen = useGameStore((s) => s.setShowroomDoorsOpen);
  const setShowroomLightsOn = useGameStore((s) => s.setShowroomLightsOn);

  const cfg = useConfigStore();
  const mapStore = useMapStore();

  const [tab, setTab] = useState<AdminTab>('city');
  const [edited, setEdited] = useState<RouteDef>(() => makeBlankRoute('city'));
  const [isExisting, setIsExisting] = useState(false);
  const [routeDistMeters, setRouteDistMeters] = useState(0);
  const [routeMsg, setRouteMsg] = useState(
    'Click Terminals or Recessed Bus Bays on the regional map to auto-compute a road route.'
  );
  const [selectedTerminalId, setSelectedTerminalId] = useState<string>('north');
  const [mapStatusMsg, setMapStatusMsg] = useState('');
  const importInputRef = useRef<HTMLInputElement>(null);

  const switchTab = (next: AdminTab) => {
    SoundEngine.playClick();
    setTab(next);
    if (next === 'city' || next === 'intercity') {
      setEdited(makeBlankRoute(next));
      setIsExisting(false);
      setRouteDistMeters(0);
    }
  };

  const handleSelectStopOnMap = (stop: RouteStopRef) => {
    const last = edited.stops[edited.stops.length - 1];
    if (last && last.id === stop.id) return;
    SoundEngine.playClick();
    const nextStops = [...edited.stops, stop];
    const { nodePath, distanceMeters } = recomputeRoutePath(nextStops);
    setRouteDistMeters(distanceMeters);
    setEdited((prev) => ({
      ...prev,
      stops: nextStops,
      nodePath,
      fromTerminalId: nextStops[0]?.kind === 'terminal' ? nextStops[0].id : prev.fromTerminalId,
      toTerminalId:
        nextStops[nextStops.length - 1]?.kind === 'terminal'
          ? nextStops[nextStops.length - 1].id
          : prev.toTerminalId,
    }));
  };

  const handleSaveRoute = () => {
    if (!edited.id.trim()) {
      setRouteMsg('Enter a unique Route ID / Number.');
      return;
    }
    if (edited.stops.length < 2 || edited.nodePath.length < 2) {
      setRouteMsg('Select at least a Start stop and an End stop on the tactical map.');
      return;
    }
    const res = upsertRoute({ ...edited, id: edited.id.trim() }, isExisting);
    if (!res.ok) {
      setRouteMsg(res.error || 'Failed to save route.');
      return;
    }
    SoundEngine.playClick();
    setEdited(makeBlankRoute(tab === 'intercity' ? 'intercity' : 'city'));
    setIsExisting(false);
    setRouteDistMeters(0);
    setRouteMsg('Route saved and deployed!');
  };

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

  const tabs: { id: AdminTab; label: string; icon: React.ReactNode }[] = [
    { id: 'city', label: 'City', icon: <Route className="w-3.5 h-3.5" /> },
    { id: 'intercity', label: 'Intercity', icon: <Route className="w-3.5 h-3.5" /> },
    { id: 'world', label: 'World', icon: <Building2 className="w-3.5 h-3.5" /> },
    { id: 'showroom', label: 'Fleet 3D', icon: <Bus className="w-3.5 h-3.5" /> },
    { id: 'graphics', label: 'View', icon: <Eye className="w-3.5 h-3.5" /> },
  ];

  const activeCategory: RouteCategory = tab === 'intercity' ? 'intercity' : 'city';
  const filteredRoutes = routes.filter((r) => r.category === activeCategory);
  const matchingArchetypes = BUS_ARCHETYPES.filter((a) => a.category === activeCategory);
  const activeTerminal = TERMINALS.find((t) => t.id === selectedTerminalId) || TERMINALS[0];

  const rimOptions: { id: RimFinish; label: string }[] = [
    { id: 'silver', label: 'Silver Alloy' },
    { id: 'gunmetal', label: 'Gunmetal' },
    { id: 'chrome', label: 'Chrome' },
    { id: 'gold', label: 'Gold Sport' },
  ];

  const etaMinutes = edited.speed > 0 ? Math.max(1, Math.round(routeDistMeters / edited.speed / 60)) : 0;

  return (
    <div className="fixed inset-0 flex flex-col bg-slate-950 text-slate-100">
      <header className="px-5 py-3.5 border-b border-white/10 bg-slate-900/90 backdrop-blur-md flex items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-xl font-black tracking-tight text-white flex items-center gap-2">
            <Sliders className="w-5 h-5 text-amber-400" />
            Command Centre
          </h1>
          <p className="text-xs text-slate-400">
            Configure City Bus & Intercity Mini-Bus routes, Terminals, 3D PBR Fleet Showroom, and Graphics.
          </p>
        </div>
        <button
          onClick={() => {
            SoundEngine.playClick();
            setScreen('home');
          }}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/15 text-sm font-bold text-white transition cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Home
        </button>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Sidebar */}
        <aside className="w-full lg:w-[410px] shrink-0 border-b lg:border-b-0 lg:border-r border-white/10 bg-slate-900/60 flex flex-col min-h-0">
          <div className="grid grid-cols-5 gap-1 p-2.5 border-b border-white/10 shrink-0">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => switchTab(t.id)}
                className={`flex flex-col sm:flex-row items-center justify-center gap-1 py-2 px-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                  tab === t.id
                    ? 'bg-amber-400 text-slate-950 shadow'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
            {(tab === 'city' || tab === 'intercity') && (
              <>
                <div className="bg-slate-950/60 border border-white/10 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold tracking-wider text-amber-300 uppercase">
                      {tab === 'city' ? 'City Bus Route Builder' : 'Intercity Mini-Bus Builder'}
                    </span>
                    <button
                      onClick={resetDefaultRoutes}
                      className="text-[11px] text-slate-400 hover:text-white underline cursor-pointer"
                    >
                      Reset Defaults
                    </button>
                  </div>

                  <label className="block text-xs text-slate-400">
                    Route Number / ID
                    <input
                      value={edited.id}
                      disabled={isExisting}
                      onChange={(e) => setEdited({ ...edited, id: e.target.value })}
                      placeholder={tab === 'city' ? 'e.g. C4 Airport Link' : 'e.g. IC-40 Valley Runner'}
                      className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-sm text-white disabled:opacity-60"
                    />
                  </label>

                  <div className="grid grid-cols-3 gap-2">
                    <label className="block text-xs text-slate-400">
                      Colour
                      <input
                        type="color"
                        value={edited.color}
                        onChange={(e) => setEdited({ ...edited, color: e.target.value })}
                        className="mt-1 w-full h-9 rounded-lg bg-slate-900 border border-white/15 cursor-pointer"
                      />
                    </label>
                    <label className="block text-xs text-slate-400">
                      Speed (m/s)
                      <input
                        type="number"
                        min={6}
                        max={28}
                        value={edited.speed}
                        onChange={(e) =>
                          setEdited({ ...edited, speed: Math.min(28, Math.max(6, Number(e.target.value) || 14)) })
                        }
                        className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-sm text-white"
                      />
                    </label>
                    <label className="block text-xs text-slate-400">
                      Bus Model
                      <select
                        value={edited.busModel}
                        onChange={(e) => setEdited({ ...edited, busModel: Number(e.target.value) })}
                        className="mt-1 w-full px-2 py-2 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                      >
                        {matchingArchetypes.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>

                <div className="bg-slate-950/60 border border-white/10 rounded-xl p-3 space-y-2.5">
                  <div className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    Fleet & Scheduling
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-xs text-slate-400">
                      Start Fleet
                      <input
                        type="number"
                        min={0}
                        max={6}
                        value={edited.fleetStart}
                        onChange={(e) =>
                          setEdited({ ...edited, fleetStart: Math.min(6, Math.max(0, Number(e.target.value) || 0)) })
                        }
                        className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-sm text-white"
                      />
                    </label>
                    <label className="block text-xs text-slate-400">
                      End Fleet
                      <input
                        type="number"
                        min={0}
                        max={6}
                        value={edited.fleetEnd}
                        onChange={(e) =>
                          setEdited({ ...edited, fleetEnd: Math.min(6, Math.max(0, Number(e.target.value) || 0)) })
                        }
                        className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-sm text-white"
                      />
                    </label>
                    <label className="block text-xs text-slate-400">
                      Dispatch Freq (s)
                      <input
                        type="number"
                        min={4}
                        max={120}
                        value={edited.dispatchFreq}
                        onChange={(e) =>
                          setEdited({ ...edited, dispatchFreq: Math.min(120, Math.max(4, Number(e.target.value) || 14)) })
                        }
                        className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-sm text-white"
                      />
                    </label>
                    <label className="block text-xs text-slate-400">
                      Stop Halt / Turn (s)
                      <div className="grid grid-cols-2 gap-1 mt-1">
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={edited.haltDuration}
                          onChange={(e) =>
                            setEdited({ ...edited, haltDuration: Math.max(1, Number(e.target.value) || 5) })
                          }
                          className="w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-sm text-white"
                        />
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={edited.turnaroundWait}
                          onChange={(e) =>
                            setEdited({ ...edited, turnaroundWait: Math.max(1, Number(e.target.value) || 8) })
                          }
                          className="w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-sm text-white"
                        />
                      </div>
                    </label>
                  </div>
                </div>

                {/* Ordered Stops & Path Metrics */}
                <div className="text-xs bg-amber-500/10 border border-amber-400/20 rounded-xl px-3 py-2.5 space-y-1">
                  <p className="text-amber-200">{routeMsg}</p>
                  {edited.stops.length > 0 && (
                    <div className="text-[11px] text-slate-200 space-y-0.5 pt-1">
                      <div className="font-bold text-sky-300">
                        {edited.stops.length} stops · {(routeDistMeters / 1000).toFixed(2)} km · ETA ~{etaMinutes} min
                      </div>
                      <div className="text-slate-300 truncate">
                        {edited.stops.map((s) => s.name).join(' → ')}
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={() => {
                      const nextStops = edited.stops.slice(0, -1);
                      const { nodePath, distanceMeters } = recomputeRoutePath(nextStops);
                      setRouteDistMeters(distanceMeters);
                      setEdited((p) => ({ ...p, stops: nextStops, nodePath }));
                    }}
                    className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
                  >
                    <Undo2 className="w-3.5 h-3.5" /> Undo
                  </button>
                  <button
                    onClick={() => {
                      setEdited(makeBlankRoute(activeCategory));
                      setIsExisting(false);
                      setRouteDistMeters(0);
                    }}
                    className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Clear
                  </button>
                  <button
                    onClick={handleSaveRoute}
                    className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" /> Deploy
                  </button>
                </div>

                {/* Deployed Routes List */}
                <div className="space-y-2 pt-1">
                  {filteredRoutes.map((r) => (
                    <div
                      key={r.id}
                      style={{ borderLeftColor: r.color, borderLeftWidth: '5px' }}
                      className="bg-slate-950/75 border border-white/10 rounded-xl p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-bold text-sm text-white">{r.id}</div>
                        <span
                          className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                            r.category === 'city'
                              ? 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                              : 'bg-purple-500/20 text-purple-300 border border-purple-400/30'
                          }`}
                        >
                          {r.category === 'city' ? 'City 12m' : 'Intercity Mini'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {r.stops[0]?.name} ⇄ {r.stops[r.stops.length - 1]?.name} · {r.stops.length} stops
                      </div>
                      <div className="flex items-center gap-2 mt-2 text-xs text-slate-300">
                        <span>Start</span>
                        <button
                          onClick={() => adjustRouteFleet(r.id, true, -1)}
                          className="w-6 h-6 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer"
                        >
                          −
                        </button>
                        <b className="w-4 text-center">{r.fleetStart}</b>
                        <button
                          onClick={() => adjustRouteFleet(r.id, true, 1)}
                          className="w-6 h-6 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer"
                        >
                          +
                        </button>
                        <span className="ml-2">End</span>
                        <button
                          onClick={() => adjustRouteFleet(r.id, false, -1)}
                          className="w-6 h-6 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer"
                        >
                          −
                        </button>
                        <b className="w-4 text-center">{r.fleetEnd}</b>
                        <button
                          onClick={() => adjustRouteFleet(r.id, false, 1)}
                          className="w-6 h-6 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                      <div className="flex gap-2 mt-2.5">
                        <button
                          onClick={() => {
                            setEdited(JSON.parse(JSON.stringify(r)));
                            setIsExisting(true);
                            setRouteDistMeters(recomputeRoutePath(r.stops).distanceMeters);
                          }}
                          className="flex-1 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => deleteRoute(r.id)}
                          className="flex-1 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 text-rose-200 text-xs font-semibold cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {tab === 'world' && (
              <>
                <div className="bg-slate-950/60 border border-white/10 rounded-xl p-3 space-y-2.5">
                  <div className="text-[11px] font-bold tracking-wider text-amber-300 uppercase">
                    Bus Terminal Hubs (Category 3)
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {TERMINALS.map((t) => (
                      <button
                        key={t.id}
                        onClick={() => setSelectedTerminalId(t.id)}
                        className={`py-2 px-2.5 rounded-lg text-xs font-bold border text-left cursor-pointer ${
                          selectedTerminalId === t.id
                            ? 'bg-amber-400 text-slate-950 border-amber-300'
                            : 'bg-slate-900 text-slate-200 border-white/10'
                        }`}
                      >
                        {t.name}
                      </button>
                    ))}
                  </div>
                  <div className="bg-slate-900/80 border border-white/10 rounded-lg p-2.5 text-xs space-y-1">
                    <div className="font-bold text-white">{activeTerminal.name}</div>
                    <div className="text-slate-300">
                      City Bays: <b className="text-sky-300">{activeTerminal.cityBays}</b> · Intercity Bays:{' '}
                      <b className="text-purple-300">{activeTerminal.intercityBays}</b>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Dedicated turnaround loop & separated boarding wings for seamless City ⇄ Intercity transfers.
                    </div>
                  </div>
                </div>

                <div className="bg-slate-950/60 border border-white/10 rounded-xl p-3 space-y-2.5">
                  <div className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    Architecture Theme
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['Urban Metro', 'Warm Heritage', 'Glass Tech'] as const).map((name, i) => (
                      <button
                        key={name}
                        onClick={() => cfg.updateConfig({ buildingTheme: i as BuildingTheme })}
                        className={`py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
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

                <div className="bg-slate-950/60 border border-white/10 rounded-xl p-3 space-y-2.5">
                  <div className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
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

                <div className="bg-slate-950/60 border border-white/10 rounded-xl p-3 space-y-2">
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
                        setMapStatusMsg('Reset regional world & routes to defaults.');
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
            )}

            {tab === 'showroom' && (
              <>
                <div className="bg-slate-950/60 border border-white/10 rounded-xl p-3 space-y-2.5">
                  <div className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    City & Intercity Fleet Models
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {BUS_ARCHETYPES.map((arch, i) => (
                      <button
                        key={arch.id}
                        onClick={() => cfg.updateConfig({ busModel: i })}
                        className={`py-2 px-3 rounded-lg text-xs font-bold border flex items-center justify-between cursor-pointer ${
                          cfg.busModel === i
                            ? 'bg-amber-400 text-slate-950 border-amber-300'
                            : 'bg-slate-900 text-slate-200 border-white/10'
                        }`}
                      >
                        <span>{arch.name}</span>
                        <span className="uppercase text-[10px] opacity-80">{arch.category}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bg-slate-950/60 border border-white/10 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                      3-Tone Paint & Livery
                    </span>
                    <label className="text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cfg.customColors}
                        onChange={(e) => cfg.updateConfig({ customColors: e.target.checked })}
                        className="accent-amber-400"
                      />
                      Custom
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {PAINT_SCHEMES.map((s, i) => (
                      <button
                        key={s.name}
                        title={s.name}
                        onClick={() => cfg.updateConfig({ paintScheme: i, customColors: false })}
                        style={{
                          background: `linear-gradient(135deg, ${s.body} 50%, ${s.roof} 50% 78%, ${s.stripe} 78%)`,
                        }}
                        className={`w-10 h-7 rounded-md border-2 cursor-pointer ${
                          !cfg.customColors && cfg.paintScheme === i
                            ? 'border-white ring-2 ring-amber-400'
                            : 'border-slate-700'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <label className="text-xs text-slate-400">
                      Body
                      <input
                        type="color"
                        value={cfg.colorBody}
                        onChange={(e) => cfg.updateConfig({ colorBody: e.target.value, customColors: true })}
                        className="mt-1 w-full h-8 rounded bg-slate-900 border border-white/15 cursor-pointer"
                      />
                    </label>
                    <label className="text-xs text-slate-400">
                      Roof
                      <input
                        type="color"
                        value={cfg.colorRoof}
                        onChange={(e) => cfg.updateConfig({ colorRoof: e.target.value, customColors: true })}
                        className="mt-1 w-full h-8 rounded bg-slate-900 border border-white/15 cursor-pointer"
                      />
                    </label>
                    <label className="text-xs text-slate-400">
                      Stripe
                      <input
                        type="color"
                        value={cfg.colorStripe}
                        onChange={(e) => cfg.updateConfig({ colorStripe: e.target.value, customColors: true })}
                        className="mt-1 w-full h-8 rounded bg-slate-900 border border-white/15 cursor-pointer"
                      />
                    </label>
                  </div>
                </div>

                <div className="bg-slate-950/60 border border-white/10 rounded-xl p-3 space-y-2.5">
                  <div className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    Alloy Rim Finish
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {rimOptions.map((r) => (
                      <button
                        key={r.id}
                        onClick={() => cfg.updateConfig({ rimFinish: r.id })}
                        className={`py-1.5 px-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                          cfg.rimFinish === r.id
                            ? 'bg-amber-400 text-slate-950 border-amber-300'
                            : 'bg-slate-900 text-slate-300 border-white/10'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {tab === 'graphics' && (
              <>
                <div className="bg-slate-950/60 border border-white/10 rounded-xl p-3 space-y-2.5">
                  <div className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    6-Mode Camera System
                  </div>
                  <label className="block text-xs text-slate-300">
                    Default Camera Mode
                    <select
                      value={cfg.defaultCamera}
                      onChange={(e) => cfg.updateConfig({ defaultCamera: Number(e.target.value) })}
                      className="mt-1 w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                    >
                      {CAMERA_MODES.map((m, i) => (
                        <option key={m} value={i}>
                          {i + 1}. {m}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer pt-1">
                    <span>Auto-Reverse Cam on Shift to R</span>
                    <input
                      type="checkbox"
                      checked={cfg.autoReverseCam}
                      onChange={(e) => cfg.updateConfig({ autoReverseCam: e.target.checked })}
                      className="accent-amber-400"
                    />
                  </label>
                </div>

                <div className="bg-slate-950/60 border border-white/10 rounded-xl p-3 space-y-2.5">
                  <div className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    WebGL Graphics Quality
                  </div>
                  <select
                    value={cfg.graphicsQuality}
                    onChange={(e) =>
                      cfg.updateConfig({ graphicsQuality: Number(e.target.value) as GraphicsQuality })
                    }
                    className="w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                  >
                    <option value={2}>High / Ultra — 4096px Shadows, Bloom, High Particles</option>
                    <option value={1}>Balanced — 2048px Shadows, Selective Bloom (60 FPS)</option>
                    <option value={0}>Performance — No Shadows, Fast FPS</option>
                  </select>
                </div>

                <div className="bg-slate-950/60 border border-white/10 rounded-xl p-3 space-y-2.5">
                  <div className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    Audio Synthesizer
                  </div>
                  <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                    <span>Enable Web Audio</span>
                    <input
                      type="checkbox"
                      checked={cfg.audioEnabled}
                      onChange={(e) => {
                        cfg.updateConfig({ audioEnabled: e.target.checked });
                        SoundEngine.setSettings(e.target.checked, cfg.masterVolume);
                      }}
                      className="accent-amber-400"
                    />
                  </label>
                  <label className="block text-xs text-slate-300">
                    <div className="flex justify-between mb-1">
                      <span>Master Volume</span>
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
              </>
            )}
          </div>

          {(tab === 'world' || tab === 'showroom' || tab === 'graphics') && (
            <div className="p-3 border-t border-white/10 bg-slate-900/95 space-y-2 shrink-0">
              <div className="text-[11px] text-slate-400">
                {cfg.isDirty ? 'Unsaved appearance changes. Press Save to persist.' : 'All settings saved.'}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <button
                  onClick={() => cfg.resetDefaults()}
                  className="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
                >
                  Defaults
                </button>
                <button
                  onClick={() => cfg.revertConfig()}
                  className="py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
                >
                  Revert
                </button>
                <button
                  onClick={() => {
                    SoundEngine.playClick();
                    cfg.saveConfig();
                  }}
                  className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" /> Save
                </button>
              </div>
            </div>
          )}
        </aside>

        {/* Main Right Viewport */}
        <div className="flex-1 relative min-h-[380px]">
          {tab === 'showroom' || tab === 'graphics' ? (
            <div className="relative w-full h-full">
              <ShowroomPreview />
              <div className="absolute top-3 right-3 flex flex-wrap gap-2 bg-slate-950/75 backdrop-blur-md border border-white/15 rounded-xl p-2">
                <button
                  onClick={() => setShowroomSpinWheels(!showroomSpinWheels)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    showroomSpinWheels ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-200'
                  }`}
                >
                  <Disc className="w-3.5 h-3.5" /> Wheels Demo
                </button>
                <button
                  onClick={() => {
                    SoundEngine.playDoorChime();
                    setShowroomDoorsOpen(!showroomDoorsOpen);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    showroomDoorsOpen ? 'bg-sky-400 text-slate-950' : 'bg-slate-800 text-slate-200'
                  }`}
                >
                  <DoorOpen className="w-3.5 h-3.5" /> Doors & Kneel
                </button>
                <button
                  onClick={() => setShowroomLightsOn(!showroomLightsOn)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    showroomLightsOn ? 'bg-emerald-400 text-slate-950' : 'bg-slate-800 text-slate-200'
                  }`}
                >
                  <Lightbulb className="w-3.5 h-3.5" /> Light Test
                </button>
              </div>
              <div className="absolute bottom-3 left-3 bg-slate-950/75 text-slate-200 text-xs px-3 py-1.5 rounded-full border border-white/10 backdrop-blur-md flex items-center gap-1.5 pointer-events-none">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                Drag to orbit 3D PBR Fleet Showroom · Scroll to zoom
              </div>
            </div>
          ) : (
            <TacticalMapCanvas
              editedRoute={tab === 'city' || tab === 'intercity' ? edited : undefined}
              onSelectStop={tab === 'city' || tab === 'intercity' ? handleSelectStopOnMap : undefined}
              highlightedTerminalId={tab === 'world' ? selectedTerminalId : null}
              activeCategory={tab === 'city' ? 'city' : tab === 'intercity' ? 'intercity' : undefined}
            />
          )}
        </div>
      </div>
    </div>
  );
};
