import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bus,
  Building2,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Crosshair,
  Disc,
  DoorOpen,
  Download,
  Eye,
  EyeOff,
  Lightbulb,
  MapPin,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Route,
  Save,
  Search,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  XCircle,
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
import {
  computeDirectedPathForStops,
  getStopCoordinates,
  validateRoute,
} from '../../engine/sim/RouteValidator';
import { BUS_BAYS, RoadStopSnapResult } from '../../engine/world/BusBayBuilder';
import { TERMINALS } from '../../engine/world/TerminalBuilder';
import { EDGE_MAP } from '../../engine/world/WorldGraph';
import {
  BuildingTheme,
  GraphicsQuality,
  RimFinish,
  RouteCategory,
  RouteDef,
  RouteDirectionMode,
  RouteStopRef,
  RouteTurnaroundMode,
} from '../../types/game';
import { ShowroomPreview } from '../canvas/ShowroomPreview';
import { TacticalMapCanvas } from './TacticalMapCanvas';

type AdminTab = 'city' | 'intercity' | 'terminals' | 'showroom' | 'world';
type StudioView = 'directory' | 'editor';

function makeBlankRoute(category: RouteCategory): RouteDef {
  return {
    id: '',
    routeNumber: '',
    name: '',
    active: true,
    category,
    directionMode: 'bidirectional',
    turnaroundMode: 'terminal',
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

function withRecomputedStops(prev: RouteDef, nextStops: RouteStopRef[]): RouteDef {
  const { nodePath } = computeDirectedPathForStops(nextStops);
  const enabled = nextStops.filter((s) => s.enabled !== false);
  const firstTerm = enabled[0]?.kind === 'terminal' ? enabled[0].id : prev.fromTerminalId;
  const lastTerm =
    enabled[enabled.length - 1]?.kind === 'terminal'
      ? enabled[enabled.length - 1].id
      : prev.toTerminalId;
  return {
    ...prev,
    stops: nextStops,
    nodePath,
    fromTerminalId: firstTerm,
    toTerminalId: lastTerm,
  };
}

export const CommandCentre: React.FC = () => {
  const setScreen = useGameStore((s) => s.setScreen);
  const routes = useGameStore((s) => s.routes);
  const upsertRoute = useGameStore((s) => s.upsertRoute);
  const duplicateRoute = useGameStore((s) => s.duplicateRoute);
  const toggleRouteActive = useGameStore((s) => s.toggleRouteActive);
  const deleteRoute = useGameStore((s) => s.deleteRoute);
  const setRoutesList = useGameStore((s) => s.setRoutesList);
  const resetDefaultRoutes = useGameStore((s) => s.resetDefaultRoutes);
  const adjustRouteFleet = useGameStore((s) => s.adjustRouteFleet);
  const syncBayRefAcrossRoutes = useGameStore((s) => s.syncBayRefAcrossRoutes);

  const showroomSpinWheels = useGameStore((s) => s.showroomSpinWheels);
  const showroomDoorsOpen = useGameStore((s) => s.showroomDoorsOpen);
  const showroomLightsOn = useGameStore((s) => s.showroomLightsOn);
  const setShowroomSpinWheels = useGameStore((s) => s.setShowroomSpinWheels);
  const setShowroomDoorsOpen = useGameStore((s) => s.setShowroomDoorsOpen);
  const setShowroomLightsOn = useGameStore((s) => s.setShowroomLightsOn);

  const cfg = useConfigStore();
  const mapStore = useMapStore();

  const [tab, setTab] = useState<AdminTab>('city');
  const [studioView, setStudioView] = useState<StudioView>('directory');
  const [dirSearch, setDirSearch] = useState('');
  const [dirStatusFilter, setDirStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');

  const [edited, setEdited] = useState<RouteDef>(() => makeBlankRoute('city'));
  const [isExisting, setIsExisting] = useState(false);
  const [originalRouteId, setOriginalRouteId] = useState<string | undefined>(undefined);
  const [inspectedRouteId, setInspectedRouteId] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<string>('');

  // Road stop placement/repositioning controls
  const [mapMode, setMapMode] = useState<'select-stop' | 'place-stop'>('select-stop');
  const [placeTargetBayId, setPlaceTargetBayId] = useState<string>('__new__');
  const [customStopName, setCustomStopName] = useState<string>('Custom Curb Stop');
  const [placeSide, setPlaceSide] = useState<1 | -1 | 'auto'>('auto');
  const [focusTarget, setFocusTarget] = useState<{ x: number; z: number; nonce: number } | null>(null);

  const [selectedTerminalId, setSelectedTerminalId] = useState<string>('north');
  const [stopQuery, setStopQuery] = useState('');
  const [mapStatusMsg, setMapStatusMsg] = useState('');
  const importInputRef = useRef<HTMLInputElement>(null);

  const activeCategory: RouteCategory = tab === 'intercity' ? 'intercity' : 'city';

  const panMapTo = (x: number, z: number) => {
    setFocusTarget({ x, z, nonce: Date.now() + Math.random() });
  };

  const switchTab = (next: AdminTab) => {
    SoundEngine.playClick();
    setTab(next);
    setMapMode('select-stop');
    setStatusFeedback('');
    if (next === 'city' || next === 'intercity') {
      setStudioView('directory');
      setInspectedRouteId(null);
    }
  };

  const startNewRoute = (cat: RouteCategory) => {
    SoundEngine.playClick();
    const blank = makeBlankRoute(cat);
    const num = `${cat === 'city' ? 'C' : 'IC-'}${routes.filter((r) => r.category === cat).length + 1}`;
    blank.routeNumber = num;
    blank.id = `${num} New Service`;
    setEdited(blank);
    setIsExisting(false);
    setOriginalRouteId(undefined);
    setStudioView('editor');
    setMapMode('select-stop');
    setStatusFeedback('');
  };

  const startEditRoute = (r: RouteDef) => {
    SoundEngine.playClick();
    const copy: RouteDef = JSON.parse(JSON.stringify(r));
    if (!copy.directionMode) copy.directionMode = 'bidirectional';
    if (!copy.turnaroundMode) copy.turnaroundMode = 'terminal';
    setEdited(withRecomputedStops(copy, copy.stops));
    setIsExisting(true);
    setOriginalRouteId(r.id);
    setStudioView('editor');
    setMapMode('select-stop');
    setStatusFeedback('');
  };

  // Real-time Route Validation for active edited route
  const liveValidation = useMemo(
    () => validateRoute(edited, routes, isExisting, originalRouteId),
    [edited, routes, isExisting, originalRouteId]
  );

  // Validation map for all routes in directory table
  const directoryValidations = useMemo(() => {
    const map = new Map<string, ReturnType<typeof validateRoute>>();
    for (const r of routes) {
      map.set(r.id, validateRoute(r, routes, true, r.id));
    }
    return map;
  }, [routes]);

  const handleSelectStopOnMap = (stop: RouteStopRef) => {
    if (studioView !== 'editor') return;
    const last = edited.stops[edited.stops.length - 1];
    if (last && last.id === stop.id) return;
    SoundEngine.playClick();
    const nextStops = [...edited.stops, { ...stop, enabled: true }];
    setEdited((prev) => withRecomputedStops(prev, nextStops));
    setStatusFeedback('');
  };

  const handleMoveStop = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= edited.stops.length) return;
    SoundEngine.playClick();
    const next = [...edited.stops];
    const tmp = next[idx];
    next[idx] = next[target];
    next[target] = tmp;
    setEdited((prev) => withRecomputedStops(prev, next));
  };

  const handleRemoveStop = (idx: number) => {
    SoundEngine.playClick();
    const next = edited.stops.filter((_, i) => i !== idx);
    setEdited((prev) => withRecomputedStops(prev, next));
  };

  const handleToggleStopEnabled = (idx: number) => {
    SoundEngine.playClick();
    const next = edited.stops.map((s, i) =>
      i === idx ? { ...s, enabled: s.enabled === false } : s
    );
    setEdited((prev) => withRecomputedStops(prev, next));
  };

  const handleStopHaltChange = (idx: number, valStr: string) => {
    const num = valStr.trim() === '' ? undefined : Math.max(1, Math.min(45, Number(valStr) || 1));
    const next = edited.stops.map((s, i) => (i === idx ? { ...s, haltSeconds: num } : s));
    setEdited((prev) => ({ ...prev, stops: next }));
  };

  const handlePlaceRoadStop = (snap: RoadStopSnapResult) => {
    if (!snap.valid) {
      setStatusFeedback(snap.reason || 'Invalid roadside bay location.');
      return;
    }
    const edge = EDGE_MAP.get(snap.edgeId);
    const anchorNodeId = edge ? (snap.side === 1 ? edge.to : edge.from) : '';

    if (placeTargetBayId === '__new__') {
      const label = customStopName.trim() || `Custom Stop (${snap.district})`;
      const newId = `custom_${Date.now().toString(36)}`;
      mapStore.addCustomBusStop({
        id: newId,
        name: label,
        edgeId: snap.edgeId,
        side: snap.side,
        tCenter: snap.tCenter,
        categoryHint: edited.category,
      });
      SoundEngine.playClick();
      // Auto-append new custom stop to edited route if inside editor
      if (studioView === 'editor' && anchorNodeId) {
        const ref: RouteStopRef = {
          kind: 'bay',
          id: newId,
          nodeId: anchorNodeId,
          name: label,
          enabled: true,
        };
        setEdited((prev) => withRecomputedStops(prev, [...prev.stops, ref]));
      }
      setStatusFeedback(`Placed custom stop "${label}" cleanly along ${snap.district} road.`);
      setMapMode('select-stop');
    } else {
      const existingBay = BUS_BAYS.find((b) => b.id === placeTargetBayId);
      const nextName = existingBay?.name || 'Moved Stop';
      mapStore.repositionBusStop(placeTargetBayId, {
        name: nextName,
        edgeId: snap.edgeId,
        side: snap.side,
        tCenter: snap.tCenter,
        categoryHint: existingBay?.categoryHint || 'both',
      });
      if (anchorNodeId) {
        syncBayRefAcrossRoutes(placeTargetBayId, anchorNodeId, nextName);
        setEdited((prev) =>
          withRecomputedStops(
            prev,
            prev.stops.map((st) =>
              st.kind === 'bay' && st.id === placeTargetBayId
                ? { ...st, nodeId: anchorNodeId, name: nextName }
                : st
            )
          )
        );
      }
      SoundEngine.playClick();
      setStatusFeedback(`Repositioned "${nextName}" cleanly on road.`);
      setMapMode('select-stop');
    }
  };

  const handleSave = (activate: boolean) => {
    if (activate && !liveValidation.valid) {
      setStatusFeedback('Resolve validation errors below before activating this route.');
      return;
    }
    const payload: RouteDef = {
      ...edited,
      id: edited.id.trim() || `Draft Route ${Date.now().toString().slice(-3)}`,
      active: activate,
      nodePath: liveValidation.forwardNodePath,
      fleetEnd: edited.directionMode === 'one-way' ? 0 : edited.fleetEnd,
    };
    const res = upsertRoute(payload, isExisting, originalRouteId);
    if (!res.ok) {
      setStatusFeedback(res.error || 'Could not save route.');
      return;
    }
    SoundEngine.playClick();
    setStatusFeedback(activate ? `Route "${payload.id}" saved & activated!` : `Draft "${payload.id}" saved.`);
    setStudioView('directory');
    setInspectedRouteId(payload.id);
    setMapMode('select-stop');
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

  const directoryRoutes = useMemo(() => {
    const q = dirSearch.trim().toLowerCase();
    return routes.filter((r) => {
      if (r.category !== activeCategory) return false;
      const isAct = r.active !== false;
      if (dirStatusFilter === 'active' && !isAct) return false;
      if (dirStatusFilter === 'disabled' && isAct) return false;
      if (q) {
        const hay = `${r.id} ${r.routeNumber || ''} ${r.name || ''} ${r.stops.map((s) => s.name).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [routes, activeCategory, dirSearch, dirStatusFilter]);

  const inspectedRoute = useMemo(
    () => routes.find((r) => r.id === inspectedRouteId),
    [routes, inspectedRouteId]
  );

  const inspectedValidation = useMemo(() => {
    if (!inspectedRoute) return null;
    return validateRoute(inspectedRoute, routes, true, inspectedRoute.id);
  }, [inspectedRoute, routes]);

  const matchingArchetypes = BUS_ARCHETYPES.filter((a) => a.category === edited.category);
  const activeTerminal = TERMINALS.find((t) => t.id === selectedTerminalId) || TERMINALS[0];

  const filteredBays = useMemo(() => {
    const q = stopQuery.trim().toLowerCase();
    return BUS_BAYS.filter(
      (b) => !q || b.name.toLowerCase().includes(q) || b.district.toLowerCase().includes(q)
    );
  }, [stopQuery, mapStore.mapVersion]);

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

  const canvasEditedRoute =
    tab === 'city' || tab === 'intercity'
      ? studioView === 'editor'
        ? edited
        : inspectedRoute
      : undefined;

  return (
    <div className="fixed inset-0 flex flex-col bg-slate-950 text-slate-100">
      {/* Top Header */}
      <header className="px-5 py-3 border-b border-white/10 bg-slate-900/95 backdrop-blur-md flex items-center justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-black tracking-tight text-white flex items-center gap-2 truncate">
            <Sliders className="w-5 h-5 text-amber-400 shrink-0" />
            Command Centre · Route Studio
          </h1>
          <p className="text-xs text-slate-400 truncate">
            Bidirectional & One-Way Routes · Custom Road Stop Placement · Real-Time Route Validator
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
        <aside className="w-full lg:w-[465px] shrink-0 border-b lg:border-b-0 lg:border-r border-white/10 bg-slate-900/70 flex flex-col min-h-0">
          {/* Compact Sidebar Tabs (< xl) */}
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

          {/* TAB 1 & 2: ROUTE DIRECTORY vs ROUTE EDITOR STUDIO */}
          {(tab === 'city' || tab === 'intercity') && studioView === 'directory' && (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="p-3.5 border-b border-white/10 space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-extrabold uppercase tracking-wider ${
                      activeCategory === 'city' ? 'text-sky-300' : 'text-purple-300'
                    }`}
                  >
                    {activeCategory === 'city' ? 'City Bus Directory' : 'Intercity Mini-Bus Directory'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        resetDefaultRoutes();
                        setStatusFeedback('Reset all routes to defaults.');
                      }}
                      className="text-[11px] text-slate-400 hover:text-white underline cursor-pointer"
                    >
                      Reset
                    </button>
                    <button
                      onClick={() => startNewRoute(activeCategory)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> New Route
                    </button>
                  </div>
                </div>

                {/* Search + Active/Disabled Filter */}
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      value={dirSearch}
                      onChange={(e) => setDirSearch(e.target.value)}
                      placeholder="Search route number, name, stop…"
                      className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-xs text-white"
                    />
                  </div>
                  <div className="inline-flex rounded-lg bg-slate-950 border border-white/10 p-0.5 text-[10px] font-bold">
                    {(['all', 'active', 'disabled'] as const).map((st) => (
                      <button
                        key={st}
                        onClick={() => setDirStatusFilter(st)}
                        className={`px-2 py-1 rounded-md uppercase cursor-pointer ${
                          dirStatusFilter === st ? 'bg-slate-800 text-amber-300' : 'text-slate-400'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
                {statusFeedback && (
                  <div className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-400/25 rounded-lg px-2.5 py-1.5">
                    {statusFeedback}
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
                {directoryRoutes.map((r) => {
                  const isAct = r.active !== false;
                  const val = directoryValidations.get(r.id);
                  const hasErr = val && !val.valid;
                  const hasWarn = val && val.valid && val.issues.length > 0;
                  const isOneWay = r.directionMode === 'one-way';
                  const totalFleet = r.fleetStart + (isOneWay ? 0 : r.fleetEnd);
                  const isInspected = inspectedRouteId === r.id;

                  return (
                    <div
                      key={r.id}
                      style={{ borderLeftColor: r.color, borderLeftWidth: '5px' }}
                      className={`rounded-xl p-3 border space-y-2.5 transition ${
                        isInspected
                          ? 'bg-slate-800/80 border-amber-400/50'
                          : 'bg-slate-950/85 border-white/10'
                      } ${!isAct ? 'opacity-65' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className="px-1.5 py-0.5 rounded text-[10px] font-black text-slate-950"
                              style={{ backgroundColor: r.color }}
                            >
                              {r.routeNumber || r.id.split(' ')[0]}
                            </span>
                            <span className="font-bold text-xs sm:text-sm text-white truncate">
                              {r.id}
                            </span>
                            {hasErr ? (
                              <span title="Validation Errors">
                                <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                              </span>
                            ) : hasWarn ? (
                              <span title="Validation Warnings">
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                              </span>
                            ) : (
                              <span title="Valid Route">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate mt-0.5">
                            {r.stops[0]?.name || '—'} {isOneWay ? '→' : '⇄'}{' '}
                            {r.stops[r.stops.length - 1]?.name || '—'}
                          </div>
                        </div>

                        <button
                          onClick={() => {
                            SoundEngine.playClick();
                            toggleRouteActive(r.id);
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-extrabold shrink-0 cursor-pointer ${
                            isAct
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                              : 'bg-slate-800 text-slate-400 border border-white/10'
                          }`}
                        >
                          {isAct ? <Play className="w-2.5 h-2.5 fill-current" /> : <Pause className="w-2.5 h-2.5" />}
                          {isAct ? 'Active' : 'Disabled'}
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                              isOneWay
                                ? 'bg-sky-500/20 text-sky-300'
                                : 'bg-white/10 text-slate-300'
                            }`}
                          >
                            {isOneWay ? 'One-Way' : 'Bidirectional'}
                          </span>
                          <span className="text-slate-400">
                            {r.stops.length} stops · {totalFleet} bus{totalFleet === 1 ? '' : 'es'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => adjustRouteFleet(r.id, true, -1)}
                            className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer"
                            title="Start Fleet -"
                          >
                            −
                          </button>
                          <b className="w-4 text-center">{r.fleetStart}</b>
                          <button
                            onClick={() => adjustRouteFleet(r.id, true, 1)}
                            className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer"
                            title="Start Fleet +"
                          >
                            +
                          </button>
                          {!isOneWay && (
                            <>
                              <span className="text-slate-500">/</span>
                              <button
                                onClick={() => adjustRouteFleet(r.id, false, -1)}
                                className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer"
                                title="End Fleet -"
                              >
                                −
                              </button>
                              <b className="w-4 text-center">{r.fleetEnd}</b>
                              <button
                                onClick={() => adjustRouteFleet(r.id, false, 1)}
                                className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer"
                                title="End Fleet +"
                              >
                                +
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-4 gap-1.5">
                        <button
                          onClick={() => {
                            SoundEngine.playClick();
                            setInspectedRouteId(r.id);
                            const coord = getStopCoordinates(r.stops[0]);
                            if (coord) panMapTo(coord.x, coord.z);
                          }}
                          className="inline-flex items-center justify-center gap-1 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold cursor-pointer"
                        >
                          <Compass className="w-3 h-3 text-sky-400" /> Inspect
                        </button>
                        <button
                          onClick={() => startEditRoute(r)}
                          className="py-1 rounded-lg bg-amber-400/90 hover:bg-amber-300 text-slate-950 text-[11px] font-bold cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => {
                            SoundEngine.playClick();
                            const copy = duplicateRoute(r.id);
                            if (copy) startEditRoute(copy);
                          }}
                          className="inline-flex items-center justify-center gap-1 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold cursor-pointer"
                        >
                          <Copy className="w-3 h-3" /> Dup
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
                {directoryRoutes.length === 0 && (
                  <div className="text-center py-8 text-xs text-slate-500">
                    No routes match filter. Click <b>+ New Route</b> to build one.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ROUTE STUDIO EDITOR VIEW */}
          {(tab === 'city' || tab === 'intercity') && studioView === 'editor' && (
            <div className="flex-1 flex flex-col min-h-0">
              {/* Editor Top Bar */}
              <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center justify-between gap-2 bg-slate-950/60 shrink-0">
                <button
                  onClick={() => {
                    setStudioView('directory');
                    setMapMode('select-stop');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-bold text-slate-300 hover:text-white cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Directory
                </button>
                <span className="text-xs font-extrabold uppercase tracking-wider text-amber-300 truncate">
                  {isExisting ? `Editing · ${originalRouteId}` : 'New Route Builder'}
                </span>
                <button
                  onClick={() => startNewRoute(edited.category)}
                  className="text-[11px] text-slate-400 hover:text-white underline cursor-pointer"
                >
                  Clear
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
                {/* Identity & Direction Mode */}
                <div className="bg-slate-950/75 border border-white/10 rounded-xl p-3 space-y-2.5">
                  <div className="grid grid-cols-12 gap-2">
                    <label className="col-span-3 text-[11px] text-slate-400">
                      No.
                      <input
                        value={edited.routeNumber || ''}
                        onChange={(e) => setEdited({ ...edited, routeNumber: e.target.value })}
                        placeholder="C6"
                        className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white font-bold"
                      />
                    </label>
                    <label className="col-span-6 text-[11px] text-slate-400">
                      Route ID / Name
                      <input
                        value={edited.id}
                        onChange={(e) => setEdited({ ...edited, id: e.target.value })}
                        placeholder="C6 Airport Express"
                        className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                      />
                    </label>
                    <label className="col-span-3 text-[11px] text-slate-400">
                      Color
                      <input
                        type="color"
                        value={edited.color}
                        onChange={(e) => setEdited({ ...edited, color: e.target.value })}
                        className="mt-1 w-full h-8 rounded-lg bg-slate-900 border border-white/15 cursor-pointer"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="text-[11px] text-slate-400">
                      Service Class
                      <div className="grid grid-cols-2 gap-1 mt-1">
                        {(['city', 'intercity'] as const).map((cat) => (
                          <button
                            key={cat}
                            onClick={() =>
                              setEdited((p) => ({
                                ...p,
                                category: cat,
                                busModel: cat === 'city' ? 0 : 2,
                              }))
                            }
                            className={`py-1 rounded-lg text-[11px] font-bold uppercase cursor-pointer ${
                              edited.category === cat
                                ? 'bg-amber-400 text-slate-950'
                                : 'bg-slate-900 text-slate-300 border border-white/10'
                            }`}
                          >
                            {cat}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-400">
                      Direction Mode
                      <div className="grid grid-cols-2 gap-1 mt-1">
                        {(['bidirectional', 'one-way'] as const).map((dm) => (
                          <button
                            key={dm}
                            onClick={() =>
                              setEdited((p) => ({
                                ...p,
                                directionMode: dm as RouteDirectionMode,
                                fleetEnd: dm === 'one-way' ? 0 : Math.max(1, p.fleetEnd),
                              }))
                            }
                            className={`py-1 rounded-lg text-[10px] font-bold uppercase cursor-pointer ${
                              (edited.directionMode || 'bidirectional') === dm
                                ? 'bg-sky-400 text-slate-950'
                                : 'bg-slate-900 text-slate-300 border border-white/10'
                            }`}
                          >
                            {dm === 'bidirectional' ? 'Bi-Dir' : 'One-Way'}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[11px] text-slate-400">
                      Turnaround Behavior
                      <select
                        value={edited.turnaroundMode || 'terminal'}
                        onChange={(e) =>
                          setEdited({ ...edited, turnaroundMode: e.target.value as RouteTurnaroundMode })
                        }
                        className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                      >
                        <option value="terminal">Terminal Bay Turnaround</option>
                        <option value="reverse-at-end">Reverse Return Leg</option>
                        <option value="loop-respawn">One-Way Loop Respawn</option>
                      </select>
                    </label>
                    <label className="text-[11px] text-slate-400">
                      Turnaround Wait (s)
                      <input
                        type="number"
                        min={2}
                        max={45}
                        value={edited.turnaroundWait}
                        onChange={(e) =>
                          setEdited({ ...edited, turnaroundWait: Math.max(2, Number(e.target.value) || 8) })
                        }
                        className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                      />
                    </label>
                  </div>
                </div>

                {/* Road Stop Placement / Repositioning Tool */}
                <div className="bg-slate-950/75 border border-white/10 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-300">
                      Map Tool · Stops & Curbs
                    </span>
                    <button
                      onClick={() => setMapMode((m) => (m === 'select-stop' ? 'place-stop' : 'select-stop'))}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                        mapMode === 'place-stop'
                          ? 'bg-emerald-400 text-slate-950'
                          : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                      }`}
                    >
                      <MapPin className="w-3 h-3" />
                      {mapMode === 'place-stop' ? 'Cancel Place Mode' : 'Place / Move Road Stop'}
                    </button>
                  </div>

                  {mapMode === 'place-stop' ? (
                    <div className="space-y-2 pt-1 border-t border-white/10">
                      <select
                        value={placeTargetBayId}
                        onChange={(e) => setPlaceTargetBayId(e.target.value)}
                        className="w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                      >
                        <option value="__new__">+ Place New Custom Stop on Road</option>
                        {BUS_BAYS.map((b) => (
                          <option key={b.id} value={b.id}>
                            Reposition: {b.name}
                          </option>
                        ))}
                      </select>
                      <div className="grid grid-cols-12 gap-1.5">
                        {placeTargetBayId === '__new__' && (
                          <input
                            value={customStopName}
                            onChange={(e) => setCustomStopName(e.target.value)}
                            placeholder="New Stop Name…"
                            className="col-span-7 px-2 py-1 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                          />
                        )}
                        <select
                          value={String(placeSide)}
                          onChange={(e) =>
                            setPlaceSide(
                              e.target.value === 'auto' ? 'auto' : (Number(e.target.value) as 1 | -1)
                            )
                          }
                          className={`${
                            placeTargetBayId === '__new__' ? 'col-span-5' : 'col-span-12'
                          } px-2 py-1 rounded-lg bg-slate-900 border border-white/15 text-xs text-white`}
                        >
                          <option value="auto">Curb: Auto Side</option>
                          <option value="1">Fwd Right Curb</option>
                          <option value="-1">Rev Right Curb</option>
                        </select>
                      </div>
                      <p className="text-[10px] text-emerald-200/80">
                        Click any ground road segment (&ge; 35 m from intersections) on the right map.
                      </p>
                    </div>
                  ) : (
                    <p className="text-[10px] text-slate-400">
                      Click any Terminal or Bus Bay dot on the map to append stops in order.
                    </p>
                  )}
                </div>

                {/* Ordered Stop Sequence List */}
                <div className="bg-slate-950/75 border border-white/10 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                    <span>Ordered Stops ({edited.stops.length})</span>
                    <span className="text-sky-300 font-mono">
                      {liveValidation.distanceKm.toFixed(2)} km · ~{liveValidation.estimatedMinutes}m
                    </span>
                  </div>

                  <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-0.5">
                    {edited.stops.map((st, idx) => {
                      const dis = st.enabled === false;
                      return (
                        <div
                          key={`${st.id}_${idx}`}
                          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-slate-900/90 border border-white/10 text-[11px] ${
                            dis ? 'opacity-50' : ''
                          }`}
                        >
                          <span
                            className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black text-white shrink-0"
                            style={{ backgroundColor: edited.color }}
                          >
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-white truncate">{st.name}</div>
                            <div className="text-[9px] text-slate-400 uppercase">
                              {idx === 0
                                ? 'Start'
                                : idx === edited.stops.length - 1
                                ? 'End'
                                : st.kind === 'terminal'
                                ? 'Hub Transfer'
                                : 'Roadside Bay'}
                            </div>
                          </div>

                          {/* Per-Stop Halt Override */}
                          <input
                            type="number"
                            min={1}
                            max={45}
                            value={st.haltSeconds ?? ''}
                            placeholder={`${edited.haltDuration}s`}
                            onChange={(e) => handleStopHaltChange(idx, e.target.value)}
                            title="Per-stop halt override (seconds)"
                            className="w-11 px-1 py-0.5 rounded bg-slate-950 border border-white/15 text-[10px] text-center text-amber-200"
                          />

                          <button
                            onClick={() => handleToggleStopEnabled(idx)}
                            className="p-1 rounded hover:bg-white/10 text-slate-300 cursor-pointer"
                            title={dis ? 'Enable stop' : 'Disable stop'}
                          >
                            {dis ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                          </button>
                          <button
                            onClick={() => handleMoveStop(idx, -1)}
                            disabled={idx === 0}
                            className="p-1 rounded hover:bg-white/10 disabled:opacity-30 text-slate-300 cursor-pointer"
                            title="Move Up"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => handleMoveStop(idx, 1)}
                            disabled={idx === edited.stops.length - 1}
                            className="p-1 rounded hover:bg-white/10 disabled:opacity-30 text-slate-300 cursor-pointer"
                            title="Move Down"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => handleRemoveStop(idx)}
                            className="p-1 rounded hover:bg-rose-500/20 text-rose-300 cursor-pointer"
                            title="Remove Stop"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                    {edited.stops.length === 0 && (
                      <div className="text-[11px] text-slate-500 py-3 text-center">
                        No stops added yet. Click terminals or bus bays on the map.
                      </div>
                    )}
                  </div>
                </div>

                {/* Fleet, Livery & Schedule */}
                <div className="bg-slate-950/75 border border-white/10 rounded-xl p-3 space-y-2.5">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                    Fleet Assignment & Schedule
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[11px] text-slate-400">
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
                    <label className="text-[11px] text-slate-400">
                      Livery Preset
                      <select
                        value={
                          edited.livery
                            ? PAINT_SCHEMES.findIndex(
                                (p) =>
                                  p.body === edited.livery?.[0] &&
                                  p.roof === edited.livery?.[1] &&
                                  p.stripe === edited.livery?.[2]
                              )
                            : -1
                        }
                        onChange={(e) => {
                          const idx = Number(e.target.value);
                          if (idx < 0) setEdited({ ...edited, livery: undefined });
                          else {
                            const ps = PAINT_SCHEMES[idx];
                            setEdited({ ...edited, livery: [ps.body, ps.roof, ps.stripe] });
                          }
                        }}
                        className="mt-1 w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                      >
                        <option value={-1}>Route Accent Livery</option>
                        {PAINT_SCHEMES.map((ps, idx) => (
                          <option key={ps.name} value={idx}>
                            {ps.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    <label className="text-[11px] text-slate-400">
                      Start Fleet
                      <input
                        type="number"
                        min={0}
                        max={6}
                        value={edited.fleetStart}
                        onChange={(e) =>
                          setEdited({
                            ...edited,
                            fleetStart: Math.min(6, Math.max(0, Number(e.target.value) || 0)),
                          })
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
                        disabled={edited.directionMode === 'one-way'}
                        value={edited.directionMode === 'one-way' ? 0 : edited.fleetEnd}
                        onChange={(e) =>
                          setEdited({
                            ...edited,
                            fleetEnd: Math.min(6, Math.max(0, Number(e.target.value) || 0)),
                          })
                        }
                        className="mt-1 w-full px-2 py-1 rounded-lg bg-slate-900 border border-white/15 text-xs text-white disabled:opacity-40"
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
                          setEdited({
                            ...edited,
                            dispatchFreq: Math.min(120, Math.max(4, Number(e.target.value) || 14)),
                          })
                        }
                        className="mt-1 w-full px-2 py-1 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                      />
                    </label>
                    <label className="text-[11px] text-slate-400">
                      Speed (m/s)
                      <input
                        type="number"
                        min={6}
                        max={28}
                        value={edited.speed}
                        onChange={(e) =>
                          setEdited({
                            ...edited,
                            speed: Math.min(28, Math.max(6, Number(e.target.value) || 15)),
                          })
                        }
                        className="mt-1 w-full px-2 py-1 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* Real-Time Validation Footer Bar */}
              <div className="p-3 border-t border-white/10 bg-slate-950/95 space-y-2 shrink-0">
                <div
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border ${
                    liveValidation.valid
                      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                      : 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {liveValidation.valid ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5" />
                    )}
                    {liveValidation.valid
                      ? 'Valid — Ready to Activate'
                      : `${liveValidation.issues.filter((i) => i.severity === 'error').length} Blocking Issue(s)`}
                  </span>
                  <span className="font-mono text-[10px]">
                    {liveValidation.distanceKm.toFixed(2)} km
                  </span>
                </div>

                {liveValidation.issues.length > 0 && (
                  <div className="max-h-24 overflow-y-auto space-y-1">
                    {liveValidation.issues.map((iss) => (
                      <button
                        key={iss.id}
                        onClick={() => iss.focusPoint && panMapTo(iss.focusPoint.x, iss.focusPoint.z)}
                        className={`w-full text-left px-2 py-1 rounded-lg text-[10px] flex items-start gap-1.5 border cursor-pointer ${
                          iss.severity === 'error'
                            ? 'bg-rose-950/50 border-rose-500/30 text-rose-200 hover:bg-rose-950/80'
                            : 'bg-amber-950/40 border-amber-500/25 text-amber-200 hover:bg-amber-950/70'
                        }`}
                      >
                        {iss.focusPoint ? (
                          <Crosshair className="w-3 h-3 shrink-0 mt-0.5" />
                        ) : (
                          <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <div className="font-bold truncate">{iss.title}</div>
                          <div className="opacity-85 truncate">{iss.detail}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {statusFeedback && (
                  <div className="text-[11px] text-amber-200 px-1">{statusFeedback}</div>
                )}

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    onClick={() => {
                      const pt = edited.stops[0] && getStopCoordinates(edited.stops[0]);
                      if (pt) panMapTo(pt.x, pt.z);
                    }}
                    className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
                  >
                    <Compass className="w-3.5 h-3.5" /> Preview
                  </button>
                  <button
                    onClick={() => handleSave(false)}
                    className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" /> Draft
                  </button>
                  <button
                    onClick={() => handleSave(true)}
                    disabled={!liveValidation.valid}
                    className="inline-flex items-center justify-center gap-1 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 text-xs font-black cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Check className="w-3.5 h-3.5" /> Activate
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3, 4, 5: Scrollable Sidebar Panels */}
          {tab !== 'city' && tab !== 'intercity' && (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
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
                            panMapTo(t.x, t.z);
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
                        Roadside Bus Bays ({filteredBays.length})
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
                          <button
                            onClick={() => panMapTo(b.dockPose.x, b.dockPose.z)}
                            className="min-w-0 text-left flex-1 cursor-pointer"
                          >
                            <div className="font-semibold text-white truncate">
                              {b.name} {b.isCustom && <span className="text-emerald-400">(Custom)</span>}
                            </div>
                            <div className="text-[10px] text-slate-400 capitalize">{b.district}</div>
                          </button>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase shrink-0 ${
                              b.categoryHint === 'intercity'
                                ? 'bg-purple-500/20 text-purple-300'
                                : 'bg-sky-500/20 text-sky-300'
                            }`}
                          >
                            {b.categoryHint}
                          </span>
                          {b.isCustom && (
                            <button
                              onClick={() => mapStore.deleteCustomBusStop(b.id)}
                              className="p-1 rounded hover:bg-rose-500/20 text-rose-300 cursor-pointer"
                              title="Remove Custom / Revert Repositioned Bay"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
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
              )}
            </div>
          )}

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
              editedRoute={canvasEditedRoute}
              forwardPathOverride={
                studioView === 'editor'
                  ? liveValidation.forwardNodePath
                  : inspectedValidation?.forwardNodePath
              }
              reversePathOverride={
                studioView === 'editor'
                  ? liveValidation.reverseNodePath
                  : inspectedValidation?.reverseNodePath
              }
              onSelectStop={
                (tab === 'city' || tab === 'intercity') && studioView === 'editor'
                  ? handleSelectStopOnMap
                  : undefined
              }
              mapMode={studioView === 'editor' ? mapMode : 'select-stop'}
              placePreferredSide={placeSide}
              onPlaceRoadStop={handlePlaceRoadStop}
              focusTarget={focusTarget}
              highlightedTerminalId={tab === 'terminals' ? selectedTerminalId : null}
              activeCategory={tab === 'city' ? 'city' : tab === 'intercity' ? 'intercity' : undefined}
            />
          )}
        </div>
      </div>
    </div>
  );
};
