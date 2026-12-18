import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bus,
  Building2,
  Check,
  Copy,
  Disc,
  DoorOpen,
  Download,
  Lightbulb,
  MapPin,
  Pause,
  Play,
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
import { BUS_BAYS } from '../../engine/world/BusBayBuilder';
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

type AdminTab = 'city' | 'intercity' | 'terminals' | 'showroom' | 'world';

function makeBlankRoute(category: RouteCategory): RouteDef {
  return {
    id: '',
    active: true,
    category,
    color: category === 'city' ? '#0ea5e9' : '#a855f7',
    busModel: category === 'city' ? 0 : 2,
    speed: category === 'city' ? 16 : 21,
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
  const toggleRouteActive = useGameStore((s) => s.toggleRouteActive);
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
    'Click Terminals or Recessed Bus Bays on the map to auto-compute a road route.'
  );
  const [selectedTerminalId, setSelectedTerminalId] = useState<string>('north');
  const [stopQuery, setStopQuery] = useState('');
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
    const res = upsertRoute({ ...edited, id: edited.id.trim(), active: edited.active !== false }, isExisting);
    if (!res.ok) {
      setRouteMsg(res.error || 'Failed to save route.');
      return;
    }
    SoundEngine.playClick();
    setEdited(makeBlankRoute(tab === 'intercity' ? 'intercity' : 'city'));
    setIsExisting(false);
    setRouteDistMeters(0);
    setRouteMsg('Route saved & deployed!');
  };

  const handleCloneRoute = (r: RouteDef) => {
    SoundEngine.playClick();
    const copy: RouteDef = JSON.parse(JSON.stringify(r));
    copy.id = `${r.id} Copy`;
    setEdited(copy);
    setIsExisting(false);
    setRouteDistMeters(recomputeRoutePath(copy.stops).distanceMeters);
    setRouteMsg(`Cloned "${r.id}". Rename and click Deploy.`);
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
    { id: 'city', label: 'City Bus', icon: <Route className="w-3.5 h-3.5" /> },
    { id: 'intercity', label: 'Intercity', icon: <Route className="w-3.5 h-3.5" /> },
    { id: 'terminals', label: 'Terminals', icon: <MapPin className="w-3.5 h-3.5" /> },
    { id: 'showroom', label: 'Fleet 3D', icon: <Bus className="w-3.5 h-3.5" /> },
    { id: 'world', label: 'World', icon: <Building2 className="w-3.5 h-3.5" /> },
  ];

  const activeCategory: RouteCategory = tab === 'intercity' ? 'intercity' : 'city';
  const filteredRoutes = routes.filter((r) => r.category === activeCategory);
  const matchingArchetypes = BUS_ARCHETYPES.filter((a) => a.category === activeCategory);
  const activeTerminal = TERMINALS.find((t) => t.id === selectedTerminalId) || TERMINALS[0];

  const filteredBays = useMemo(() => {
    const q = stopQuery.trim().toLowerCase();
    return BUS_BAYS.filter(
      (b) => !q || b.name.toLowerCase().includes(q) || b.district.toLowerCase().includes(q)
    );
  }, [stopQuery]);

  const terminalConnectedRoutes = useMemo(() => {
    return routes.filter(
      (r) =>
        r.fromTerminalId === activeTerminal.id ||
        r.toTerminalId === activeTerminal.id ||
        r.stops.some((s) => s.kind === 'terminal' && s.id === activeTerminal.id)
    );
  }, [routes, activeTerminal.id]);

  const rimOptions: { id: RimFinish; label: string }[] = [
    { id: 'silver', label: 'Silver Alloy' },
    { id: 'gunmetal', label: 'Gunmetal' },
    { id: 'chrome', label: 'Chrome' },
    { id: 'gold', label: 'Gold Sport' },
  ];

  const etaMinutes = edited.speed > 0 ? Math.max(1, Math.round(routeDistMeters / edited.speed / 60)) : 0;

  return (
    <div className="fixed inset-0 flex flex-col bg-slate-950 text-slate-100">
      {/* Top Header */}
      <header className="px-5 py-3 border-b border-white/10 bg-slate-900/95 backdrop-blur-md flex items-center justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-black tracking-tight text-white flex items-center gap-2 truncate">
            <Sliders className="w-5 h-5 text-amber-400 shrink-0" />
            Command Centre
          </h1>
          <p className="text-xs text-slate-400 truncate">
            Manage City & Intercity networks, Terminal hubs, 3D PBR Fleet & World Simulation
          </p>
        </div>

        {/* Desktop Tab Bar */}
        <nav className="hidden xl:flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-white/10">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => switchTab(t.id)}
              className={`inline-flex items-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                tab === t.id
                  ? 'bg-amber-400 text-slate-950 shadow'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </nav>

        <button
          onClick={() => {
            SoundEngine.playClick();
            setScreen('home');
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/15 text-xs sm:text-sm font-bold text-white transition shrink-0 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Home
        </button>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Responsive Sidebar */}
        <aside className="w-full lg:w-[440px] shrink-0 border-b lg:border-b-0 lg:border-r border-white/10 bg-slate-900/65 flex flex-col min-h-0">
          {/* Compact Sidebar Tabs (shown < xl) */}
          <div className="grid grid-cols-5 xl:hidden gap-1 p-2 border-b border-white/10 shrink-0">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => switchTab(t.id)}
                className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                  tab === t.id
                    ? 'bg-amber-400 text-slate-950 shadow'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {t.icon}
                <span className="truncate max-w-full">{t.label}</span>
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
            {/* TAB 1 & 2: City & Intercity Bus Management */}
            {(tab === 'city' || tab === 'intercity') && (
              <>
                <div className="bg-slate-950/70 border border-white/10 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[11px] font-extrabold tracking-wider uppercase ${
                        tab === 'city' ? 'text-sky-300' : 'text-purple-300'
                      }`}
                    >
                      {tab === 'city' ? 'City Bus Route Builder' : 'Intercity Mini-Bus Builder'}
                    </span>
                    <button
                      onClick={resetDefaultRoutes}
                      className="text-[11px] text-slate-400 hover:text-white underline cursor-pointer"
                    >
                      Reset Defaults
                    </button>
                  </div>

                  <div className="grid grid-cols-12 gap-2">
                    <label className="col-span-8 block text-[11px] text-slate-400">
                      Route Number / Name
                      <input
                        value={edited.id}
                        disabled={isExisting}
                        onChange={(e) => setEdited({ ...edited, id: e.target.value })}
                        placeholder={tab === 'city' ? 'e.g. C6 Airport Express' : 'e.g. IC-50 Valley Line'}
                        className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white disabled:opacity-60"
                      />
                    </label>
                    <label className="col-span-4 block text-[11px] text-slate-400">
                      Colour
                      <input
                        type="color"
                        value={edited.color}
                        onChange={(e) => setEdited({ ...edited, color: e.target.value })}
                        className="mt-1 w-full h-8 rounded-lg bg-slate-900 border border-white/15 cursor-pointer"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-[11px] text-slate-400">
                      Bus Model
                      <select
                        value={edited.busModel}
                        onChange={(e) => setEdited({ ...edited, busModel: Number(e.target.value) })}
                        className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                      >
                        {matchingArchetypes.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-[11px] text-slate-400">
                      Target Speed (m/s)
                      <input
                        type="number"
                        min={6}
                        max={28}
                        value={edited.speed}
                        onChange={(e) =>
                          setEdited({ ...edited, speed: Math.min(28, Math.max(6, Number(e.target.value) || 15)) })
                        }
                        className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                    <label className="text-[11px] text-slate-400">
                      Start Fleet
                      <input
                        type="number"
                        min={0}
                        max={6}
                        value={edited.fleetStart}
                        onChange={(e) =>
                          setEdited({ ...edited, fleetStart: Math.min(6, Math.max(0, Number(e.target.value) || 0)) })
                        }
                        className="mt-1 w-full px-2 py-1 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                      />
                    </label>
                    <label className="text-[11px] text-slate-400">
                      End Fleet
                      <input
                        type="number"
                        min={0}
                        max={6}
                        value={edited.fleetEnd}
                        onChange={(e) =>
                          setEdited({ ...edited, fleetEnd: Math.min(6, Math.max(0, Number(e.target.value) || 0)) })
                        }
                        className="mt-1 w-full px-2 py-1 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                      />
                    </label>
                    <label className="text-[11px] text-slate-400">
                      Freq (s)
                      <input
                        type="number"
                        min={4}
                        max={120}
                        value={edited.dispatchFreq}
                        onChange={(e) =>
                          setEdited({ ...edited, dispatchFreq: Math.min(120, Math.max(4, Number(e.target.value) || 14)) })
                        }
                        className="mt-1 w-full px-2 py-1 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                      />
                    </label>
                    <label className="text-[11px] text-slate-400">
                      Halt (s)
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={edited.haltDuration}
                        onChange={(e) =>
                          setEdited({ ...edited, haltDuration: Math.max(1, Number(e.target.value) || 5) })
                        }
                        className="mt-1 w-full px-2 py-1 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                      />
                    </label>
                  </div>

                  {/* Stops Selection Preview */}
                  <div className="text-xs bg-amber-500/10 border border-amber-400/20 rounded-lg px-2.5 py-2 space-y-1">
                    <p className="text-amber-200 text-[11px]">{routeMsg}</p>
                    {edited.stops.length > 0 && (
                      <div className="text-[11px] text-slate-200 space-y-0.5">
                        <div className="font-bold text-sky-300">
                          {edited.stops.length} stops · {(routeDistMeters / 1000).toFixed(2)} km · ETA ~{etaMinutes} min
                        </div>
                        <div className="text-slate-300 truncate">{edited.stops.map((s) => s.name).join(' → ')}</div>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      onClick={() => {
                        const nextStops = edited.stops.slice(0, -1);
                        const { nodePath, distanceMeters } = recomputeRoutePath(nextStops);
                        setRouteDistMeters(distanceMeters);
                        setEdited((p) => ({ ...p, stops: nextStops, nodePath }));
                      }}
                      className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
                    >
                      <Undo2 className="w-3.5 h-3.5" /> Undo
                    </button>
                    <button
                      onClick={() => {
                        setEdited(makeBlankRoute(activeCategory));
                        setIsExisting(false);
                        setRouteDistMeters(0);
                      }}
                      className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Clear
                    </button>
                    <button
                      onClick={handleSaveRoute}
                      className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" /> Deploy
                    </button>
                  </div>
                </div>

                {/* Structured Route Fleet Table/List */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1">
                    <span>{tab === 'city' ? 'Deployed City Lines' : 'Deployed Intercity Lines'}</span>
                    <span>{filteredRoutes.length} routes</span>
                  </div>
                  {filteredRoutes.map((r) => {
                    const isActive = r.active !== false;
                    return (
                      <div
                        key={r.id}
                        style={{ borderLeftColor: r.color, borderLeftWidth: '5px' }}
                        className={`bg-slate-950/80 border border-white/10 rounded-xl p-2.5 space-y-2 ${
                          !isActive ? 'opacity-65' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-xs sm:text-sm text-white truncate">{r.id}</div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {r.stops[0]?.name} ⇄ {r.stops[r.stops.length - 1]?.name} · {r.stops.length} stops
                            </div>
                          </div>
                          <button
                            onClick={() => {
                              SoundEngine.playClick();
                              toggleRouteActive(r.id);
                            }}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-extrabold shrink-0 cursor-pointer ${
                              isActive
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                                : 'bg-slate-800 text-slate-400 border border-white/10'
                            }`}
                          >
                            {isActive ? <Play className="w-2.5 h-2.5 fill-current" /> : <Pause className="w-2.5 h-2.5" />}
                            {isActive ? 'Active' : 'Paused'}
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
                          <div className="flex items-center gap-1.5">
                            <span>Start</span>
                            <button
                              onClick={() => adjustRouteFleet(r.id, true, -1)}
                              className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer"
                            >
                              −
                            </button>
                            <b className="w-3 text-center">{r.fleetStart}</b>
                            <button
                              onClick={() => adjustRouteFleet(r.id, true, 1)}
                              className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer"
                            >
                              +
                            </button>
                            <span className="ml-1.5">End</span>
                            <button
                              onClick={() => adjustRouteFleet(r.id, false, -1)}
                              className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer"
                            >
                              −
                            </button>
                            <b className="w-3 text-center">{r.fleetEnd}</b>
                            <button
                              onClick={() => adjustRouteFleet(r.id, false, 1)}
                              className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                          <span className="text-slate-400 font-mono">q{r.dispatchFreq}s</span>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            onClick={() => {
                              setEdited(JSON.parse(JSON.stringify(r)));
                              setIsExisting(true);
                              setRouteDistMeters(recomputeRoutePath(r.stops).distanceMeters);
                            }}
                            className="py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => handleCloneRoute(r)}
                            className="inline-flex items-center justify-center gap-1 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold cursor-pointer"
                          >
                            <Copy className="w-3 h-3" /> Clone
                          </button>
                          <button
                            onClick={() => deleteRoute(r.id)}
                            className="py-1 rounded-lg bg-rose-950/70 hover:bg-rose-900/80 text-rose-200 text-[11px] font-semibold cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* TAB 3: Terminals & Recessed Stops Inspector */}
            {tab === 'terminals' && (
              <>
                <div className="bg-slate-950/70 border border-white/10 rounded-xl p-3 space-y-2.5">
                  <div className="text-[11px] font-extrabold tracking-wider text-amber-300 uppercase">
                    4 Regional Bus Terminals
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {TERMINALS.map((t) => (
                      <button
                        key={t.id}
                        onClick={() => {
                          SoundEngine.playClick();
                          setSelectedTerminalId(t.id);
                        }}
                        className={`py-2 px-2.5 rounded-lg text-xs font-bold border text-left truncate cursor-pointer ${
                          selectedTerminalId === t.id
                            ? 'bg-amber-400 text-slate-950 border-amber-300'
                            : 'bg-slate-900 text-slate-200 border-white/10 hover:border-white/25'
                        }`}
                      >
                        {t.name}
                      </button>
                    ))}
                  </div>

                  <div className="bg-slate-900/90 border border-white/10 rounded-lg p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white truncate">{activeTerminal.name}</span>
                      <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-slate-800 text-amber-300 shrink-0">
                        {activeTerminal.district}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="bg-sky-500/10 border border-sky-400/25 rounded-lg px-2.5 py-1.5">
                        City Wing: <b className="text-sky-300">C1–C{activeTerminal.cityBays}</b>
                      </div>
                      <div className="bg-purple-500/10 border border-purple-400/25 rounded-lg px-2.5 py-1.5">
                        Intercity: <b className="text-purple-300">I1–I{activeTerminal.intercityBays}</b>
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase text-slate-400 mb-1">
                        Connected Lines ({terminalConnectedRoutes.length})
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {terminalConnectedRoutes.map((r) => (
                          <span
                            key={r.id}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-950 border border-white/15 text-slate-200"
                          >
                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: r.color }} />
                            {r.id}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="bg-slate-950/70 border border-white/10 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold tracking-wider text-slate-400 uppercase">
                      Recessed Bus Bays ({filteredBays.length})
                    </span>
                    <input
                      value={stopQuery}
                      onChange={(e) => setStopQuery(e.target.value)}
                      placeholder="Filter bay or district…"
                      className="px-2 py-1 rounded-lg bg-slate-900 border border-white/15 text-[11px] text-white w-36"
                    />
                  </div>
                  <div className="max-h-[300px] overflow-y-auto space-y-1.5 pr-1">
                    {filteredBays.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900/80 border border-white/5 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">{b.name}</div>
                          <div className="text-[10px] text-slate-400 capitalize">{b.district}</div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase shrink-0 ${
                            b.categoryHint === 'intercity'
                              ? 'bg-purple-500/20 text-purple-300'
                              : 'bg-sky-500/20 text-sky-300'
                          }`}
                        >
                          {b.categoryHint}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* TAB 4: Fleet & 3D PBR Customizer */}
            {tab === 'showroom' && (
              <>
                <div className="bg-slate-950/70 border border-white/10 rounded-xl p-3 space-y-2">
                  <div className="text-[11px] font-extrabold tracking-wider text-slate-400 uppercase">
                    City & Intercity Fleet Models
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {BUS_ARCHETYPES.map((arch, i) => (
                      <button
                        key={arch.id}
                        onClick={() => cfg.updateConfig({ busModel: i })}
                        className={`py-2 px-3 rounded-lg text-xs font-bold border flex items-center justify-between gap-2 cursor-pointer ${
                          cfg.busModel === i
                            ? 'bg-amber-400 text-slate-950 border-amber-300'
                            : 'bg-slate-900 text-slate-200 border-white/10'
                        }`}
                      >
                        <span className="truncate">{arch.name}</span>
                        <span className="uppercase text-[10px] opacity-80 shrink-0">{arch.category}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bg-slate-950/70 border border-white/10 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold tracking-wider text-slate-400 uppercase">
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
                        className={`w-9 h-7 rounded-md border-2 cursor-pointer ${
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

                <div className="bg-slate-950/70 border border-white/10 rounded-xl p-3 space-y-2">
                  <div className="text-[11px] font-extrabold tracking-wider text-slate-400 uppercase">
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

            {/* TAB 5: World, Traffic, Graphics & Data */}
            {tab === 'world' && (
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
          </div>

          {(tab === 'world' || tab === 'showroom') && (
            <div className="p-3 border-t border-white/10 bg-slate-900/95 space-y-2 shrink-0">
              <div className="text-[11px] text-slate-400">
                {cfg.isDirty ? 'Unsaved appearance/graphics changes. Press Save.' : 'All settings saved.'}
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
          {tab === 'showroom' ? (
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
              highlightedTerminalId={tab === 'terminals' ? selectedTerminalId : null}
              activeCategory={tab === 'city' ? 'city' : tab === 'intercity' ? 'intercity' : undefined}
            />
          )}
        </div>
      </div>
    </div>
  );
};
