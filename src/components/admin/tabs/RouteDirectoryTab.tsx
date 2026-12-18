import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Copy,
  Pause,
  Play,
  Plus,
  Search,
  XCircle,
} from 'lucide-react';
import { SoundEngine } from '../../../engine/audio/SoundEngine';
import { RouteValidationResult, getStopCoordinates } from '../../../engine/sim/RouteValidator';
import { RouteCategory, RouteDef } from '../../../types/game';

interface RouteDirectoryTabProps {
  activeCategory: RouteCategory;
  routes: RouteDef[];
  validations: Map<string, RouteValidationResult>;
  search: string;
  onSearchChange: (q: string) => void;
  statusFilter: 'all' | 'active' | 'disabled';
  onStatusFilterChange: (st: 'all' | 'active' | 'disabled') => void;
  inspectedRouteId: string | null;
  statusFeedback: string;
  onNewRoute: () => void;
  onResetDefaults: () => void;
  onToggleActive: (id: string) => void;
  onAdjustFleet: (routeId: string, isStart: boolean, delta: number) => void;
  onInspect: (route: RouteDef, x?: number, z?: number) => void;
  onEdit: (route: RouteDef) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
}

export const RouteDirectoryTab: React.FC<RouteDirectoryTabProps> = ({
  activeCategory,
  routes,
  validations,
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  inspectedRouteId,
  statusFeedback,
  onNewRoute,
  onResetDefaults,
  onToggleActive,
  onAdjustFleet,
  onInspect,
  onEdit,
  onDuplicate,
  onDelete,
}) => {
  return (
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
              onClick={onResetDefaults}
              className="text-[11px] text-slate-400 hover:text-white underline cursor-pointer"
            >
              Reset
            </button>
            <button
              onClick={onNewRoute}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> New Route
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search route number, name, stop…"
              className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-xs text-white"
            />
          </div>
          <div className="inline-flex rounded-lg bg-slate-950 border border-white/10 p-0.5 text-[10px] font-bold">
            {(['all', 'active', 'disabled'] as const).map((st) => (
              <button
                key={st}
                onClick={() => onStatusFilterChange(st)}
                className={`px-2 py-1 rounded-md uppercase cursor-pointer ${
                  statusFilter === st ? 'bg-slate-800 text-amber-300' : 'text-slate-400'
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
        {routes.map((r) => {
          const isAct = r.active !== false;
          const val = validations.get(r.id);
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
                    <span className="font-bold text-xs sm:text-sm text-white truncate">{r.id}</span>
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
                    onToggleActive(r.id);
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
                      isOneWay ? 'bg-sky-500/20 text-sky-300' : 'bg-white/10 text-slate-300'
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
                    onClick={() => onAdjustFleet(r.id, true, -1)}
                    className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer"
                  >
                    −
                  </button>
                  <b className="w-4 text-center">{r.fleetStart}</b>
                  <button
                    onClick={() => onAdjustFleet(r.id, true, 1)}
                    className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer"
                  >
                    +
                  </button>
                  {!isOneWay && (
                    <>
                      <span className="text-slate-500">/</span>
                      <button
                        onClick={() => onAdjustFleet(r.id, false, -1)}
                        className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer"
                      >
                        −
                      </button>
                      <b className="w-4 text-center">{r.fleetEnd}</b>
                      <button
                        onClick={() => onAdjustFleet(r.id, false, 1)}
                        className="w-5 h-5 rounded bg-slate-800 hover:bg-slate-700 font-bold cursor-pointer"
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
                    const coord = r.stops[0] && getStopCoordinates(r.stops[0]);
                    onInspect(r, coord?.x, coord?.z);
                  }}
                  className="inline-flex items-center justify-center gap-1 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold cursor-pointer"
                >
                  <Compass className="w-3 h-3 text-sky-400" /> Inspect
                </button>
                <button
                  onClick={() => onEdit(r)}
                  className="py-1 rounded-lg bg-amber-400/90 hover:bg-amber-300 text-slate-950 text-[11px] font-bold cursor-pointer"
                >
                  Edit
                </button>
                <button
                  onClick={() => onDuplicate(r.id)}
                  className="inline-flex items-center justify-center gap-1 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold cursor-pointer"
                >
                  <Copy className="w-3 h-3" /> Dup
                </button>
                <button
                  onClick={() => onDelete(r.id)}
                  className="py-1 rounded-lg bg-rose-950/70 hover:bg-rose-900/80 text-rose-200 text-[11px] font-semibold cursor-pointer"
                >
                  Delete
                </button>
              </div>
            </div>
          );
        })}
        {routes.length === 0 && (
          <div className="text-center py-8 text-xs text-slate-500">
            No routes match filter. Click <b>+ New Route</b> to build one.
          </div>
        )}
      </div>
    </div>
  );
};
