import React, { useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { ROAD_CLASS_SPECS } from '../../store/constants';
import { useGameStore } from '../../store/useGameStore';
import { BUS_BAYS } from '../../engine/world/BusBayBuilder';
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
  onSelectStop?: (stop: RouteStopRef) => void;
  highlightedTerminalId?: string | null;
  activeCategory?: RouteCategory;
}

export const TacticalMapCanvas: React.FC<TacticalMapCanvasProps> = ({
  editedRoute,
  onSelectStop,
  highlightedTerminalId,
  activeCategory,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const routes = useGameStore((s) => s.routes);

  const [zoom, setZoom] = useState(0.32);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; moved: boolean; lx: number; ly: number }>({
    active: false,
    moved: false,
    lx: 0,
    ly: 0,
  });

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
      ctx.ellipse(toX(0), toY(0), 780 * zoom, 680 * zoom, 0, 0, Math.PI * 2);
      ctx.fill();

      // Curving River
      ctx.strokeStyle = '#1d4ed8';
      ctx.lineWidth = Math.max(4, 52 * zoom);
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let z = -1700; z <= 1700; z += 60) {
        const rx = getRiverCenterX(z);
        if (z === -1700) ctx.moveTo(toX(rx), toY(z));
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

      // Existing Routes & Active Edited Route rendered along curved road splines
      const drawRoutePath = (r: RouteDef, lw: number, alpha: number, withCasing: boolean) => {
        if (!r.nodePath || r.nodePath.length < 2) return;
        const trace = () => {
          ctx.beginPath();
          let started = false;
          for (let i = 0; i < r.nodePath.length - 1; i++) {
            const pair = findEdgeBetween(r.nodePath[i], r.nodePath[i + 1]);
            if (pair) {
              const sp = getEdgeSpline(pair.edge.id).samples;
              const ordered = pair.forward ? sp : [...sp].reverse();
              for (const pt of ordered) {
                if (!started) {
                  ctx.moveTo(toX(pt.x), toY(pt.z));
                  started = true;
                } else {
                  ctx.lineTo(toX(pt.x), toY(pt.z));
                }
              }
            } else {
              const nA = NODE_MAP.get(r.nodePath[i]);
              const nB = NODE_MAP.get(r.nodePath[i + 1]);
              if (nA && !started) {
                ctx.moveTo(toX(nA.x), toY(nA.z));
                started = true;
              }
              if (nB) ctx.lineTo(toX(nB.x), toY(nB.z));
            }
          }
          ctx.stroke();
        };

        ctx.globalAlpha = alpha;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (withCasing) {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = lw + 3;
          trace();
        }
        ctx.strokeStyle = r.color;
        ctx.lineWidth = lw;
        trace();
        ctx.globalAlpha = 1;
      };

      routes.forEach((r) => {
        if (!editedRoute || r.id !== editedRoute.id) {
          const dimOther = activeCategory && r.category !== activeCategory;
          const alpha = dimOther ? 0.28 : editedRoute ? 0.58 : 0.9;
          drawRoutePath(r, Math.max(3, 8 * zoom), alpha, !editedRoute && !dimOther);
        }
      });
      if (editedRoute && editedRoute.nodePath.length >= 2) {
        drawRoutePath(editedRoute, Math.max(5, 13 * zoom), 1.0, true);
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

      // Recessed Bus Stop Bays (clickable)
      for (const bay of BUS_BAYS) {
        const bx = toX(bay.dockPose.x);
        const by = toY(bay.dockPose.z);
        const selected = editedRoute?.stops.some((s) => s.id === bay.id);
        const matchesCat = !activeCategory || bay.categoryHint === activeCategory || bay.categoryHint === 'both';
        ctx.globalAlpha = selected || matchesCat ? 1 : 0.35;
        ctx.fillStyle = selected ? '#fbbf24' : bay.categoryHint === 'intercity' ? '#c084fc' : '#38bdf8';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(bx, by, selected ? 7.5 : matchesCat ? 5.5 : 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (zoom > 0.36 || selected) {
          ctx.fillStyle = '#e2e8f0';
          ctx.font = '10px Inter, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(bay.name, bx, by - 9);
        }
        ctx.globalAlpha = 1;
      }

      // 4 Bus Terminals (clickable)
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
    };

    draw();
    const ro = new ResizeObserver(draw);
    if (canvasRef.current) ro.observe(canvasRef.current);
    return () => ro.disconnect();
  }, [zoom, pan, routes, editedRoute, highlightedTerminalId, activeCategory]);

  const handleClick = (clientX: number, clientY: number) => {
    if (!onSelectStop || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const w = canvasRef.current.width;
    const h = canvasRef.current.height;
    const toX = (wx: number) => w / 2 + (wx - pan.x) * zoom;
    const toY = (wz: number) => h / 2 + (wz - pan.y) * zoom;

    // Check Terminals first
    for (const term of TERMINALS) {
      const node = NODE_MAP.get(term.nodeId)!;
      if (Math.hypot(mx - toX(node.x), my - toY(node.z)) < 16) {
        onSelectStop({ kind: 'terminal', id: term.id, nodeId: term.nodeId, name: term.name });
        return;
      }
    }

    // Check Bus Bays
    for (const bay of BUS_BAYS) {
      if (Math.hypot(mx - toX(bay.dockPose.x), my - toY(bay.dockPose.z)) < 14) {
        // Resolve nearest graph node of the bay's edge
        const edge = WORLD_EDGES.find((e) => e.id === bay.edgeId);
        const nodeId = edge ? (bay.side === 1 ? edge.to : edge.from) : '';
        if (nodeId) {
          onSelectStop({ kind: 'bay', id: bay.id, nodeId, name: bay.name });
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
          if (!dragRef.current.active) return;
          const dx = e.clientX - dragRef.current.lx;
          const dy = e.clientY - dragRef.current.ly;
          if (Math.hypot(dx, dy) > 3) dragRef.current.moved = true;
          dragRef.current.lx = e.clientX;
          dragRef.current.ly = e.clientY;
          setPan((p) => ({ x: p.x - dx / zoom, y: p.y - dy / zoom }));
        }}
        onPointerUp={(e) => {
          if (!dragRef.current.moved) {
            handleClick(e.clientX, e.clientY);
          }
          dragRef.current.active = false;
        }}
        onWheel={(e) => {
          e.preventDefault();
          setZoom((z) => Math.max(0.16, Math.min(1.5, z * (e.deltaY > 0 ? 0.88 : 1.14))));
        }}
        className="w-full h-full block cursor-grab active:cursor-grabbing"
      />

      {/* Pan/Zoom Controls */}
      <div className="absolute top-3 right-3 flex gap-1.5 bg-slate-900/85 border border-white/15 rounded-xl p-1.5 backdrop-blur-md">
        <button
          onClick={() => setZoom((z) => Math.min(1.5, z * 1.25))}
          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white cursor-pointer"
          title="Zoom In"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          onClick={() => setZoom((z) => Math.max(0.16, z * 0.8))}
          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white cursor-pointer"
          title="Zoom Out"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <button
          onClick={() => {
            setZoom(0.32);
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
          <span className="w-2.5 h-2.5 rounded-full bg-sky-400" /> City Bus Bay
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-purple-400" /> Regional Bay
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-sky-500 border-2 border-amber-400" /> Grand Square
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-lime-500" /> Village
        </span>
      </div>
    </div>
  );
};
