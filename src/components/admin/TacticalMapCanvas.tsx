import React, { useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { ROAD_CLASS_SPECS } from '../../store/constants';
import { useGameStore } from '../../store/useGameStore';
import { useMapStore } from '../../store/useMapStore';
import {
  BUS_BAYS,
  RoadStopSnapResult,
  findClosestNavigableBaySnap,
} from '../../engine/world/BusBayBuilder';
import { TERMINALS } from '../../engine/world/TerminalBuilder';
import { PARK_LAKE_CENTER, getRiverCenterX } from '../../engine/world/TerrainBuilder';
import {
  NODE_MAP,
  WORLD_EDGES,
  WORLD_NODES,
  findEdgeBetween,
  getEdgeSpline,
} from '../../engine/world/WorldGraph';
import { RouteCategory, RouteDef, RouteStopRef } from '../../types/game';

interface TacticalMapCanvasProps {
  editedRoute?: RouteDef;
  forwardPathOverride?: string[];
  reversePathOverride?: string[];
  onSelectStop?: (stop: RouteStopRef) => void;
  mapMode?: 'select-stop' | 'place-stop';
  placePreferredSide?: 1 | -1 | 'auto';
  onPlaceRoadStop?: (snap: RoadStopSnapResult) => void;
  focusTarget?: { x: number; z: number; nonce: number } | null;
  highlightedTerminalId?: string | null;
  activeCategory?: RouteCategory;
}

export const TacticalMapCanvas: React.FC<TacticalMapCanvasProps> = ({
  editedRoute,
  forwardPathOverride,
  reversePathOverride,
  onSelectStop,
  mapMode = 'select-stop',
  placePreferredSide = 'auto',
  onPlaceRoadStop,
  focusTarget,
  highlightedTerminalId,
  activeCategory,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const routes = useGameStore((s) => s.routes);
  const mapVersion = useMapStore((s) => s.mapVersion);

  const [zoom, setZoom] = useState(0.24);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoverSnap, setHoverSnap] = useState<RoadStopSnapResult | null>(null);
  const dragRef = useRef<{ active: boolean; moved: boolean; lx: number; ly: number }>({
    active: false,
    moved: false,
    lx: 0,
    ly: 0,
  });

  useEffect(() => {
    if (!focusTarget) return;
    setPan({ x: focusTarget.x, y: focusTarget.z });
    setZoom((z) => Math.max(z, 0.55));
  }, [focusTarget]);

  const screenToWorld = (clientX: number, clientY: number): [number, number] | null => {
    const cv = canvasRef.current;
    if (!cv) return null;
    const rect = cv.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    return [
      pan.x + (mx - cv.width / 2) / zoom,
      pan.y + (my - cv.height / 2) / zoom,
    ];
  };

  useEffect(() => {
    const draw = () => {
      const cv = canvasRef.current;
      if (!cv) return;
      const cw = cv.clientWidth;
      const ch = cv.clientHeight;
      if (!cw || !ch) return;
      if (cv.width !== cw) cv.width = cw;
      if (cv.height !== ch) cv.height = ch;
      const w = cv.width;
      const h = cv.height;
      const ctx = cv.getContext('2d');
      if (!ctx) return;

      const toX = (wx: number) => w / 2 + (wx - pan.x) * zoom;
      const toY = (wz: number) => h / 2 + (wz - pan.y) * zoom;

      // Dark slate regional backdrop
      ctx.fillStyle = '#0c1322';
      ctx.fillRect(0, 0, w, h);

      // Subtle metro basin ring
      ctx.fillStyle = 'rgba(30, 41, 59, 0.45)';
      ctx.beginPath();
      ctx.ellipse(toX(0), toY(0), 920 * zoom, 820 * zoom, 0, 0, Math.PI * 2);
      ctx.fill();

      // Curving River
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = Math.max(4, 52 * zoom);
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let z = -2600; z <= 2600; z += 80) {
        const rx = getRiverCenterX(z);
        if (z === -2600) ctx.moveTo(toX(rx), toY(z));
        else ctx.lineTo(toX(rx), toY(z));
      }
      ctx.stroke();

      // Park Lake
      ctx.fillStyle = '#2563eb';
      ctx.beginPath();
      ctx.ellipse(
        toX(PARK_LAKE_CENTER.x),
        toY(PARK_LAKE_CENTER.z),
        PARK_LAKE_CENTER.rx * zoom,
        PARK_LAKE_CENTER.rz * zoom,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();

      // Road Network Edges (ground first, then elevated flyovers on top)
      const orderedEdges = [
        ...WORLD_EDGES.filter((e) => !e.isFlyover),
        ...WORLD_EDGES.filter((e) => e.isFlyover),
      ];
      for (const edge of orderedEdges) {
        const spec = ROAD_CLASS_SPECS[edge.roadClass];
        const { samples } = getEdgeSpline(edge.id);
        const lw = Math.max(2, (spec.lanes * spec.laneWidth + spec.medianWidth) * zoom);
        const traceEdge = () => {
          ctx.beginPath();
          samples.forEach((sp, i) =>
            i === 0 ? ctx.moveTo(toX(sp.x), toY(sp.z)) : ctx.lineTo(toX(sp.x), toY(sp.z))
          );
          ctx.stroke();
        };
        if (edge.isFlyover) {
          ctx.strokeStyle = '#090f1d';
          ctx.lineWidth = lw + 4;
          traceEdge();
        }
        ctx.strokeStyle = edge.isFlyover
          ? '#94a3b8'
          : edge.roadClass === 'highway4'
          ? '#64748b'
          : edge.roadClass === 'rural2'
          ? '#475569'
          : '#334155';
        ctx.lineWidth = lw;
        traceEdge();
      }

      // Draw a node sequence with optional lateral screen offset & dashed styling
      const drawNodeSequence = (
        nodePath: string[],
        color: string,
        lw: number,
        alpha: number,
        withCasing: boolean,
        dashed: boolean,
        latOffsetWorld: number
      ) => {
        if (!nodePath || nodePath.length < 2) return;
        const trace = () => {
          ctx.beginPath();
          let started = false;
          for (let i = 0; i < nodePath.length - 1; i++) {
            const pair = findEdgeBetween(nodePath[i], nodePath[i + 1]);
            if (pair) {
              const sp = getEdgeSpline(pair.edge.id).samples;
              const startIdx = pair.forward ? 0 : sp.length - 1;
              const endIdx = pair.forward ? sp.length - 1 : 0;
              const step = pair.forward ? 1 : -1;
              for (let k = startIdx; pair.forward ? k <= endIdx : k >= endIdx; k += step) {
                const pt = sp[k];
                const nx = pair.forward ? pt.nx : -pt.nx;
                const nz = pair.forward ? pt.nz : -pt.nz;
                const wx = pt.x + nx * latOffsetWorld;
                const wz = pt.z + nz * latOffsetWorld;
                if (!started) {
                  ctx.moveTo(toX(wx), toY(wz));
                  started = true;
                } else {
                  ctx.lineTo(toX(wx), toY(wz));
                }
              }
            } else {
              const nA = NODE_MAP.get(nodePath[i]);
              const nB = NODE_MAP.get(nodePath[i + 1]);
              if (nA && !started) {
                ctx.moveTo(toX(nA.x), toY(nA.z));
                started = true;
              }
              if (nB) ctx.lineTo(toX(nB.x), toY(nB.z));
            }
          }
          ctx.stroke();
        };

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (dashed) ctx.setLineDash([8, 6]);
        if (withCasing) {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = lw + 3;
          trace();
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = lw;
        trace();
        ctx.restore();
      };

      // Existing Routes
      routes.forEach((r) => {
        if (!editedRoute || r.id !== editedRoute.id) {
          const dimOther = (activeCategory && r.category !== activeCategory) || r.active === false;
          const alpha = dimOther ? 0.25 : editedRoute ? 0.48 : 0.88;
          drawNodeSequence(r.nodePath, r.color, Math.max(3, 7.5 * zoom), alpha, !editedRoute && !dimOther, false, 0);
        }
      });

      // Live Forward & Reverse Preview of Active Edited Route
      if (editedRoute) {
        const fwd = forwardPathOverride && forwardPathOverride.length >= 2 ? forwardPathOverride : editedRoute.nodePath;
        if (fwd && fwd.length >= 2) {
          const lat = editedRoute.directionMode === 'one-way' ? 0 : 4.2;
          drawNodeSequence(fwd, editedRoute.color, Math.max(5, 11 * zoom), 1.0, true, false, lat);
        }
        if (
          editedRoute.directionMode !== 'one-way' &&
          reversePathOverride &&
          reversePathOverride.length >= 2
        ) {
          drawNodeSequence(reversePathOverride, editedRoute.color, Math.max(3.5, 8 * zoom), 0.78, false, true, 4.2);
        }
      }

      // Grand Dynamic Squares & Villages
      for (const node of WORLD_NODES) {
        const nx = toX(node.x);
        const ny = toY(node.z);
        if (node.kind === 'square') {
          const r = Math.max(6, (node.squareRadius || 28) * zoom);
          ctx.fillStyle = '#0ea5e9';
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(nx, ny, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#fef08a';
          ctx.font = 'bold 10px Inter, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(node.name, nx, ny - r - 5);
        } else if (node.kind === 'signal') {
          ctx.fillStyle = '#22c55e';
          ctx.beginPath();
          ctx.arc(nx, ny, 4, 0, Math.PI * 2);
          ctx.fill();
        } else if (node.kind === 'village') {
          ctx.fillStyle = '#84cc16';
          ctx.beginPath();
          ctx.arc(nx, ny, Math.max(7, 16 * zoom), 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ecfccb';
          ctx.font = 'bold 11px Inter, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(node.name, nx, ny - 12);
        }
      }

      // Recessed Bus Stop Bays (Built-in + Custom / Repositioned)
      for (const bay of BUS_BAYS) {
        const bx = toX(bay.dockPose.x);
        const by = toY(bay.dockPose.z);
        const selected = editedRoute?.stops.some((s) => s.id === bay.id && s.enabled !== false);
        const matchesCat = !activeCategory || bay.categoryHint === activeCategory || bay.categoryHint === 'both';
        ctx.globalAlpha = selected || matchesCat ? 1 : 0.35;
        ctx.fillStyle = selected
          ? '#fbbf24'
          : bay.isCustom
          ? '#34d399'
          : bay.categoryHint === 'intercity'
          ? '#c084fc'
          : '#38bdf8';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(bx, by, selected ? 7.5 : bay.isCustom ? 6.2 : matchesCat ? 5.2 : 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (zoom > 0.36 || selected || bay.isCustom) {
          ctx.fillStyle = bay.isCustom ? '#6ee7b7' : '#e2e8f0';
          ctx.font = '10px Inter, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(bay.name, bx, by - 9);
        }
        ctx.globalAlpha = 1;
      }

      // 4 Bus Terminals
      for (const term of TERMINALS) {
        const node = NODE_MAP.get(term.nodeId)!;
        const tx = toX(node.x);
        const ty = toY(node.z);
        const isHl = highlightedTerminalId === term.id;
        ctx.fillStyle = isHl ? '#fbbf24' : '#f59e0b';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.rect(tx - 8, ty - 8, 16, 16);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#fde68a';
        ctx.font = 'bold 11px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(term.name, tx, ty - 13);
      }

      // Ordered Stop Numbers for Edited Route
      if (editedRoute) {
        editedRoute.stops.forEach((st, idx) => {
          if (st.enabled === false) return;
          let sx = 0;
          let sz = 0;
          if (st.kind === 'bay') {
            const bay = BUS_BAYS.find((b) => b.id === st.id);
            if (bay) {
              sx = bay.dockPose.x;
              sz = bay.dockPose.z;
            }
          } else {
            const node = NODE_MAP.get(st.nodeId);
            if (node) {
              sx = node.x;
              sz = node.z;
            }
          }
          const cx = toX(sx);
          const cy = toY(sz);
          ctx.fillStyle = editedRoute.color;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx, cy, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 11px Inter, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(String(idx + 1), cx, cy + 4);
        });
      }

      // Focus Target Reticle (from clicking a validation issue / inspect)
      if (focusTarget) {
        const fx = toX(focusTarget.x);
        const fy = toY(focusTarget.z);
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(fx, fy, 18, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(fx - 24, fy);
        ctx.lineTo(fx + 24, fy);
        ctx.moveTo(fx, fy - 24);
        ctx.lineTo(fx, fy + 24);
        ctx.stroke();
      }

      // Interactive Place / Reposition Stop Snap Cursor
      if (mapMode === 'place-stop' && hoverSnap) {
        const sx = toX(hoverSnap.dockPose.x);
        const sy = toY(hoverSnap.dockPose.z);
        ctx.fillStyle = hoverSnap.valid ? '#10b981' : '#ef4444';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, 8.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        const label = hoverSnap.valid
          ? `Place at ${hoverSnap.district} (${hoverSnap.side === 1 ? 'Fwd Curb' : 'Rev Curb'})`
          : hoverSnap.reason || 'Invalid road spot';
        ctx.font = 'bold 11px Inter, sans-serif';
        const tw = ctx.measureText(label).width + 16;
        ctx.fillStyle = 'rgba(2, 6, 23, 0.9)';
        ctx.fillRect(sx - tw / 2, sy - 32, tw, 20);
        ctx.fillStyle = hoverSnap.valid ? '#6ee7b7' : '#fda4af';
        ctx.textAlign = 'center';
        ctx.fillText(label, sx, sy - 18);
      }
    };

    draw();
    const ro = new ResizeObserver(draw);
    if (canvasRef.current) ro.observe(canvasRef.current);
    return () => ro.disconnect();
  }, [
    zoom,
    pan,
    routes,
    editedRoute,
    forwardPathOverride,
    reversePathOverride,
    highlightedTerminalId,
    activeCategory,
    mapMode,
    hoverSnap,
    focusTarget,
    mapVersion,
  ]);

  const handleClick = (clientX: number, clientY: number) => {
    if (!canvasRef.current) return;

    if (mapMode === 'place-stop' && onPlaceRoadStop) {
      const world = screenToWorld(clientX, clientY);
      if (!world) return;
      const pref = placePreferredSide === 'auto' ? undefined : placePreferredSide;
      const snap = findClosestNavigableBaySnap(world[0], world[1], pref);
      if (snap) onPlaceRoadStop(snap);
      return;
    }

    if (!onSelectStop) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const w = canvasRef.current.width;
    const h = canvasRef.current.height;
    const toX = (wx: number) => w / 2 + (wx - pan.x) * zoom;
    const toY = (wz: number) => h / 2 + (wz - pan.y) * zoom;

    for (const term of TERMINALS) {
      const node = NODE_MAP.get(term.nodeId)!;
      if (Math.hypot(mx - toX(node.x), my - toY(node.z)) < 16) {
        onSelectStop({ kind: 'terminal', id: term.id, nodeId: term.nodeId, name: term.name, enabled: true });
        return;
      }
    }

    for (const bay of BUS_BAYS) {
      if (Math.hypot(mx - toX(bay.dockPose.x), my - toY(bay.dockPose.z)) < 14) {
        const edge = WORLD_EDGES.find((e) => e.id === bay.edgeId);
        const nodeId = edge ? (bay.side === 1 ? edge.to : edge.from) : '';
        if (nodeId) {
          onSelectStop({ kind: 'bay', id: bay.id, nodeId, name: bay.name, enabled: true });
          return;
        }
      }
    }
  };

  return (
    <div className="relative w-full h-full bg-slate-950 select-none overflow-hidden">
      <canvas
        ref={canvasRef}
        onPointerDown={(e) => {
          dragRef.current = { active: true, moved: false, lx: e.clientX, ly: e.clientY };
        }}
        onPointerMove={(e) => {
          if (dragRef.current.active) {
            const dx = e.clientX - dragRef.current.lx;
            const dy = e.clientY - dragRef.current.ly;
            if (Math.hypot(dx, dy) > 3) dragRef.current.moved = true;
            dragRef.current.lx = e.clientX;
            dragRef.current.ly = e.clientY;
            setPan((p) => ({ x: p.x - dx / zoom, y: p.y - dy / zoom }));
          } else if (mapMode === 'place-stop') {
            const world = screenToWorld(e.clientX, e.clientY);
            if (world) {
              const pref = placePreferredSide === 'auto' ? undefined : placePreferredSide;
              setHoverSnap(findClosestNavigableBaySnap(world[0], world[1], pref));
            }
          } else if (hoverSnap) {
            setHoverSnap(null);
          }
        }}
        onPointerUp={(e) => {
          if (!dragRef.current.moved) {
            handleClick(e.clientX, e.clientY);
          }
          dragRef.current.active = false;
        }}
        onPointerLeave={() => {
          dragRef.current.active = false;
          setHoverSnap(null);
        }}
        onWheel={(e) => {
          e.preventDefault();
          setZoom((z) => Math.max(0.11, Math.min(1.6, z * (e.deltaY > 0 ? 0.88 : 1.14))));
        }}
        className={`w-full h-full block ${
          mapMode === 'place-stop' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Mode Banner when Placing/Repositioning */}
      {mapMode === 'place-stop' && (
        <div className="absolute top-3 left-3 px-3.5 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-xs font-bold backdrop-blur-md pointer-events-none">
          Road Stop Placement Active — Hover any road (&ge;35m from junctions) and click to snap &amp; deploy
        </div>
      )}

      {/* Pan/Zoom Controls */}
      <div className="absolute top-3 right-3 flex gap-1.5 bg-slate-900/85 border border-white/15 rounded-xl p-1.5 backdrop-blur-md">
        <button
          onClick={() => setZoom((z) => Math.min(1.6, z * 1.25))}
          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white cursor-pointer"
          title="Zoom In"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          onClick={() => setZoom((z) => Math.max(0.11, z * 0.8))}
          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white cursor-pointer"
          title="Zoom Out"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <button
          onClick={() => {
            setZoom(0.24);
            setPan({ x: 0, y: 0 });
          }}
          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white cursor-pointer"
          title="Reset Map View"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>

      {/* Legend */}
      <div className="absolute bottom-3 left-3 bg-slate-950/85 text-slate-200 text-[11px] px-3.5 py-1.5 rounded-full backdrop-blur-md border border-white/15 flex flex-wrap items-center gap-3 pointer-events-none">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm bg-amber-500 border border-white" /> Terminal
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-sky-400" /> City Bay
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-purple-400" /> Regional Bay
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" /> Custom / Moved
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 h-0.5 bg-white" /> Fwd · <span className="w-4 h-0.5 border-t-2 border-dashed border-slate-300" /> Rev
        </span>
      </div>
    </div>
  );
};
