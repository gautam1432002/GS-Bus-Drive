import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  Bus,
  Compass,
  Play,
  Sliders,
  Sun,
  Sunset,
  Moon,
  Volume2,
  VolumeX,
  Eye,
  Palette,
  MapPin,
  Settings2,
  X,
  ChevronRight,
  Route,
} from 'lucide-react';
import { BUS_ARCHETYPES, CAMERA_MODES, PAINT_SCHEMES } from '../../store/constants';
import { useConfigStore } from '../../store/useConfigStore';
import { useGameStore } from '../../store/useGameStore';
import { SoundEngine } from '../../engine/audio/SoundEngine';
import { findEdgeBetween, getEdgeSpline } from '../../engine/world/WorldGraph';
import { GraphicsQuality, RouteCategory, RouteDef, TimeOfDay } from '../../types/game';

function computeRouteKm(nodePath: string[]): number {
  let meters = 0;
  for (let i = 0; i < nodePath.length - 1; i++) {
    const pair = findEdgeBetween(nodePath[i], nodePath[i + 1]);
    if (pair) meters += getEdgeSpline(pair.edge.id).length;
  }
  return Math.max(0.4, Math.round((meters / 1000) * 10) / 10);
}

export const HomeScreen: React.FC = () => {
  const routes = useGameStore((s) => s.routes);
  const selectedRouteId = useGameStore((s) => s.selectedRouteId);
  const timeOfDay = useGameStore((s) => s.timeOfDay);
  const selectRoute = useGameStore((s) => s.selectRoute);
  const setTimeOfDay = useGameStore((s) => s.setTimeOfDay);
  const setScreen = useGameStore((s) => s.setScreen);
  const startSimulation = useGameStore((s) => s.startSimulation);

  const busModel = useConfigStore((s) => s.busModel);
  const paintScheme = useConfigStore((s) => s.paintScheme);
  const customColors = useConfigStore((s) => s.customColors);
  const colorBody = useConfigStore((s) => s.colorBody);
  const colorRoof = useConfigStore((s) => s.colorRoof);
  const colorStripe = useConfigStore((s) => s.colorStripe);
  const defaultCamera = useConfigStore((s) => s.defaultCamera);
  const graphicsQuality = useConfigStore((s) => s.graphicsQuality);
  const audioEnabled = useConfigStore((s) => s.audioEnabled);
  const updateConfig = useConfigStore((s) => s.updateConfig);

  const selectedRoute = routes.find((r) => r.id === selectedRouteId) || routes[0];
  const [serviceTab, setServiceTab] = useState<RouteCategory>(selectedRoute?.category || 'city');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const mainRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!mainRef.current) return;
    gsap.fromTo(
      mainRef.current.querySelectorAll('.home-stagger'),
      { y: 12, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.38, stagger: 0.05, ease: 'power3.out' }
    );
  }, []);

  const routeDistances = useMemo(() => {
    const map = new Map<string, number>();
    routes.forEach((r) => map.set(r.id, computeRouteKm(r.nodePath)));
    return map;
  }, [routes]);

  const cityRoutes = routes.filter((r) => r.category === 'city');
  const intercityRoutes = routes.filter((r) => r.category === 'intercity');
  const visibleRoutes = serviceTab === 'city' ? cityRoutes : intercityRoutes;

  const handleSelectRoute = (r: RouteDef) => {
    SoundEngine.playClick();
    selectRoute(r.id);
    setServiceTab(r.category);
    updateConfig({ busModel: r.busModel ?? (r.category === 'city' ? 0 : 2) }, true);
  };

  const launchCategoryDrive = (category: RouteCategory) => {
    SoundEngine.playClick();
    const list = category === 'city' ? cityRoutes : intercityRoutes;
    const target =
      (selectedRoute?.category === category ? selectedRoute : list.find((r) => r.active !== false) || list[0]) ||
      routes[0];
    if (target) {
      selectRoute(target.id);
      updateConfig({ busModel: target.busModel ?? (category === 'city' ? 0 : 2) }, true);
    }
    startSimulation(true, defaultCamera);
  };

  const envs: { id: TimeOfDay; label: string; icon: React.ReactNode }[] = [
    { id: 0, label: 'Day', icon: <Sun className="w-3.5 h-3.5" /> },
    { id: 1, label: 'Evening', icon: <Sunset className="w-3.5 h-3.5" /> },
    { id: 2, label: 'Night', icon: <Moon className="w-3.5 h-3.5" /> },
  ];

  const matchingArchetypes = BUS_ARCHETYPES.filter(
    (a) => a.category === (selectedRoute?.category || serviceTab)
  );
  const activeArch = BUS_ARCHETYPES[busModel] || matchingArchetypes[0] || BUS_ARCHETYPES[0];
  const selectedKm = selectedRoute ? routeDistances.get(selectedRoute.id) || 1.2 : 1.2;

  return (
    <div className="fixed inset-0 overflow-y-auto bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="shrink-0 border-b border-white/10 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950">
        <div className="max-w-7xl mx-auto px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center shadow-lg shadow-amber-500/20">
              <Bus className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-black tracking-tight text-white">AGS Bus Drive</h1>
                <span className="px-2 py-0.5 rounded-full bg-amber-400/15 border border-amber-300/35 text-amber-300 text-[10px] font-bold uppercase tracking-wider">
                  V2 Regional
                </span>
              </div>
              <p className="text-xs text-slate-400">
                5.4 km Open World · Bridges & Elevated Flyovers · American Transit Hubs · 6 Outlying Towns
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                updateConfig({ audioEnabled: !audioEnabled }, true);
                SoundEngine.setSettings(!audioEnabled, useConfigStore.getState().masterVolume);
              }}
              className="p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/15 text-slate-200 transition cursor-pointer"
              title={audioEnabled ? 'Mute Audio' : 'Unmute Audio'}
            >
              {audioEnabled ? <Volume2 className="w-4 h-4 text-amber-400" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
            </button>

            <button
              onClick={() => {
                SoundEngine.playClick();
                setSettingsOpen((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                settingsOpen
                  ? 'bg-amber-400 text-slate-950 border-amber-300'
                  : 'bg-slate-900 hover:bg-slate-800 border-white/15 text-slate-200'
              }`}
            >
              <Settings2 className="w-4 h-4" />
              Quick Settings
            </button>
          </div>
        </div>
      </header>

      {/* Quick Settings Drawer */}
      {settingsOpen && (
        <div className="border-b border-white/10 bg-slate-900/95 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="flex items-center gap-2 text-slate-300">
                <span className="font-semibold text-slate-400">Graphics:</span>
                <select
                  value={graphicsQuality}
                  onChange={(e) => updateConfig({ graphicsQuality: Number(e.target.value) as GraphicsQuality }, true)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-white font-semibold"
                >
                  <option value={2}>High / Ultra</option>
                  <option value={1}>Balanced (60 FPS)</option>
                  <option value={0}>Performance</option>
                </select>
              </label>

              <label className="flex items-center gap-2 text-slate-300">
                <span className="font-semibold text-slate-400">Default Camera:</span>
                <select
                  value={defaultCamera}
                  onChange={(e) => updateConfig({ defaultCamera: Number(e.target.value) }, true)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-white font-semibold"
                >
                  {CAMERA_MODES.map((m, i) => (
                    <option key={m} value={i}>
                      {i + 1}. {m}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button
              onClick={() => setSettingsOpen(false)}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main ref={mainRef} className="max-w-7xl w-full mx-auto px-5 py-5 space-y-5 flex-1">
        {/* 1. Hero Mode Launcher */}
        <section className="home-stagger grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            onClick={() => launchCategoryDrive('city')}
            className="group text-left p-4 rounded-2xl bg-gradient-to-br from-sky-500/20 to-slate-900/90 border border-sky-400/35 hover:border-sky-300 transition shadow-lg cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="p-2 rounded-xl bg-sky-500/25 text-sky-300">
                <Bus className="w-5 h-5" />
              </span>
              <ChevronRight className="w-4 h-4 text-sky-300 group-hover:translate-x-0.5 transition" />
            </div>
            <div className="mt-3 font-black text-white text-base">Drive City Bus</div>
            <div className="text-xs text-slate-300 mt-0.5">12m–12.5m Metro & Express Flyovers</div>
          </button>

          <button
            onClick={() => launchCategoryDrive('intercity')}
            className="group text-left p-4 rounded-2xl bg-gradient-to-br from-purple-500/20 to-slate-900/90 border border-purple-400/35 hover:border-purple-300 transition shadow-lg cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="p-2 rounded-xl bg-purple-500/25 text-purple-300">
                <Compass className="w-5 h-5" />
              </span>
              <ChevronRight className="w-4 h-4 text-purple-300 group-hover:translate-x-0.5 transition" />
            </div>
            <div className="mt-3 font-black text-white text-base">Drive Intercity Mini-Bus</div>
            <div className="text-xs text-slate-300 mt-0.5">Regional Highways & 4 Outlying Towns</div>
          </button>

          <button
            onClick={() => {
              SoundEngine.playClick();
              startSimulation(false, 5);
            }}
            className="group text-left p-4 rounded-2xl bg-gradient-to-br from-emerald-500/15 to-slate-900/90 border border-white/15 hover:border-emerald-300/60 transition shadow-lg cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="p-2 rounded-xl bg-emerald-500/20 text-emerald-300">
                <Eye className="w-5 h-5" />
              </span>
              <ChevronRight className="w-4 h-4 text-emerald-300 group-hover:translate-x-0.5 transition" />
            </div>
            <div className="mt-3 font-black text-white text-base">Watch Live Simulation</div>
            <div className="text-xs text-slate-300 mt-0.5">Observe AI Fleet, Signals & Terminals</div>
          </button>

          <button
            onClick={() => {
              SoundEngine.playClick();
              setScreen('admin');
            }}
            className="group text-left p-4 rounded-2xl bg-gradient-to-br from-amber-500/15 to-slate-900/90 border border-white/15 hover:border-amber-300/60 transition shadow-lg cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="p-2 rounded-xl bg-amber-500/20 text-amber-300">
                <Sliders className="w-5 h-5" />
              </span>
              <ChevronRight className="w-4 h-4 text-amber-300 group-hover:translate-x-0.5 transition" />
            </div>
            <div className="mt-3 font-black text-white text-base">Command Centre</div>
            <div className="text-xs text-slate-300 mt-0.5">Routes, Terminals, 3D Showroom & World</div>
          </button>
        </section>

        {/* 2. Route & Service Selector (Separated Tabs) */}
        <section className="home-stagger bg-slate-900/65 border border-white/10 rounded-2xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3.5">
            <div className="inline-flex p-1 rounded-xl bg-slate-950 border border-white/10">
              <button
                onClick={() => {
                  SoundEngine.playClick();
                  setServiceTab('city');
                }}
                className={`px-4 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer ${
                  serviceTab === 'city'
                    ? 'bg-sky-400 text-slate-950 shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                City Bus Services ({cityRoutes.length})
              </button>
              <button
                onClick={() => {
                  SoundEngine.playClick();
                  setServiceTab('intercity');
                }}
                className={`px-4 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer ${
                  serviceTab === 'intercity'
                    ? 'bg-purple-400 text-slate-950 shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Intercity Mini-Bus ({intercityRoutes.length})
              </button>
            </div>
            <span className="text-xs text-slate-400 flex items-center gap-1.5">
              <Route className="w-3.5 h-3.5 text-amber-400" />
              Select any active line below to customize & drive
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {visibleRoutes.map((r) => {
              const active = r.id === selectedRoute?.id;
              const startName = r.stops[0]?.name || r.fromTerminalId;
              const endName = r.stops[r.stops.length - 1]?.name || r.toTerminalId;
              const km = routeDistances.get(r.id) || 1.5;
              const pausedFlag = r.active === false;
              return (
                <button
                  key={r.id}
                  onClick={() => handleSelectRoute(r)}
                  style={{ borderLeftColor: r.color, borderLeftWidth: '5px' }}
                  className={`text-left rounded-xl p-3.5 transition-all border cursor-pointer ${
                    active
                      ? 'bg-slate-800/95 border-amber-400/80 ring-2 ring-amber-400/35 shadow-xl'
                      : 'bg-slate-950/75 border-white/10 hover:border-white/25'
                  } ${pausedFlag ? 'opacity-60' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-white text-sm truncate">{r.id}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {r.directionMode === 'one-way' && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300">
                          1-WAY
                        </span>
                      )}
                      {pausedFlag && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                          PAUSED
                        </span>
                      )}
                      <span
                        className="text-[11px] font-black px-2 py-0.5 rounded-full text-slate-950"
                        style={{ backgroundColor: r.color }}
                      >
                        {km} km
                      </span>
                    </div>
                  </div>
                  <div className="text-xs text-slate-300 mt-1.5 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="truncate">
                      {startName} {r.directionMode === 'one-way' ? '→' : '⇄'} {endName}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-2 flex items-center justify-between">
                    <span>{r.stops.length} stops · {Math.round(r.speed * 3.6)} km/h</span>
                    <span>
                      {r.fleetStart + (r.directionMode === 'one-way' ? 0 : r.fleetEnd)} buses
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 3. Vehicle, Livery & Summary Launch Strip */}
        <section className="home-stagger grid grid-cols-1 lg:grid-cols-12 gap-4 pb-6">
          {/* Vehicle & Livery Quick-Pick */}
          <div className="lg:col-span-7 bg-slate-900/65 border border-white/10 rounded-2xl p-4 space-y-4">
            <div>
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-400 mb-2">
                Vehicle Archetype ({selectedRoute?.category === 'intercity' ? 'Intercity Mini-Bus' : 'City Transit Bus'})
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {BUS_ARCHETYPES.map((arch, i) => {
                  const active = i === busModel;
                  const compat = !selectedRoute || arch.category === selectedRoute.category;
                  return (
                    <button
                      key={arch.id}
                      onClick={() => {
                        SoundEngine.playClick();
                        updateConfig({ busModel: i }, true);
                      }}
                      className={`text-left rounded-xl p-3 border transition cursor-pointer ${
                        active
                          ? 'bg-slate-800 border-amber-400 ring-1 ring-amber-400/40'
                          : 'bg-slate-950/70 border-white/10 hover:border-white/25'
                      } ${!compat ? 'opacity-45' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white text-xs sm:text-sm truncate">{arch.name}</span>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">{arch.length}m · {arch.capacity}p</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 truncate">{arch.description}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-white/10">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5 text-amber-400" /> Paint Livery
                </span>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={customColors}
                    onChange={(e) => updateConfig({ customColors: e.target.checked }, true)}
                    className="accent-amber-400"
                  />
                  Custom 3-Tone
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {PAINT_SCHEMES.map((sch, i) => {
                  const active = !customColors && i === paintScheme;
                  return (
                    <button
                      key={sch.name}
                      title={sch.name}
                      onClick={() => {
                        SoundEngine.playClick();
                        updateConfig({ paintScheme: i, customColors: false }, true);
                      }}
                      style={{
                        background: `linear-gradient(135deg, ${sch.body} 50%, ${sch.roof} 50% 78%, ${sch.stripe} 78%)`,
                      }}
                      className={`w-8 h-8 rounded-full border-2 transition cursor-pointer ${
                        active ? 'border-white ring-2 ring-amber-400 scale-110' : 'border-slate-700 hover:scale-105'
                      }`}
                    />
                  );
                })}
                {customColors && (
                  <div className="flex items-center gap-1.5 ml-auto">
                    <input type="color" value={colorBody} onChange={(e) => updateConfig({ colorBody: e.target.value }, true)} className="w-7 h-7 rounded bg-transparent cursor-pointer" title="Body" />
                    <input type="color" value={colorRoof} onChange={(e) => updateConfig({ colorRoof: e.target.value }, true)} className="w-7 h-7 rounded bg-transparent cursor-pointer" title="Roof" />
                    <input type="color" value={colorStripe} onChange={(e) => updateConfig({ colorStripe: e.target.value }, true)} className="w-7 h-7 rounded bg-transparent cursor-pointer" title="Stripe" />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Ready-to-Drive Dispatch Summary + Prominent CTA */}
          <div className="lg:col-span-5 bg-slate-900/65 border border-white/10 rounded-2xl p-4 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
                  Time of Day & Dispatch Summary
                </h2>
                <span className="text-[11px] font-bold text-amber-300">
                  {selectedRoute?.category === 'intercity' ? 'Intercity Service' : 'City Metro'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {envs.map((env) => (
                  <button
                    key={env.id}
                    onClick={() => {
                      SoundEngine.playClick();
                      setTimeOfDay(env.id);
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                      timeOfDay === env.id
                        ? 'bg-amber-400 text-slate-950 border-amber-300 shadow'
                        : 'bg-slate-950/70 text-slate-200 border-white/10 hover:border-white/25'
                    }`}
                  >
                    {env.icon}
                    {env.label}
                  </button>
                ))}
              </div>

              <div className="bg-slate-950/75 border border-white/10 rounded-xl p-3 space-y-1 text-xs">
                <div className="font-black text-white text-sm flex items-center justify-between">
                  <span>{selectedRoute?.id}</span>
                  <span className="text-amber-400 font-mono">{selectedKm} km</span>
                </div>
                <div className="text-slate-300 truncate">
                  {selectedRoute?.stops[0]?.name} → {selectedRoute?.stops[selectedRoute.stops.length - 1]?.name}
                </div>
                <div className="text-slate-400 pt-1">
                  Vehicle: <b className="text-slate-200">{activeArch.name}</b> · {selectedRoute?.stops.length} scheduled bays
                </div>
              </div>
            </div>

            <button
              onClick={() => {
                SoundEngine.playClick();
                startSimulation(true, defaultCamera);
              }}
              className="w-full flex items-center justify-center gap-2.5 py-3.5 px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-base transition shadow-lg shadow-amber-500/20 cursor-pointer"
            >
              <Play className="w-5 h-5 fill-current" />
              Start Driving {selectedRoute?.id}
            </button>
          </div>
        </section>
      </main>
    </div>
  );
};
