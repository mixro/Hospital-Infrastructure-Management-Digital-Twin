/**
 * Interactive single-line diagram drawn from the configured topology.
 * Every symbol and wire maps to a topology node/link; colours and flow come
 * only from engine state.
 */
import { Maximize2, Minimize2, Minus, Plus, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { ElecLink, ElecNode, Id } from '@/domain/types';
import { fmtNum, humanState } from '@/lib/format';
import { useTwin } from '@/store/twinStore';
import { toneHex } from '@/ui';
import { Flow, Spin } from '../schematic/symbols';
import { genLoadPct, nodeTone } from './elecView';

const HALF: Record<string, number> = { grid: 20, generator: 20, breaker: 13, transformer: 26, ats: 20, ups: 20, bus: 0, load: 0 };

function busSpan(n: ElecNode) {
  const w = n.layout!.w ?? 100;
  return [n.layout!.x - w / 2, n.layout!.x + w / 2];
}
/** Wire colour shows where the power comes from. Normal grid supply stays neutral. */
const SOURCE: Record<string, string> = { grid: '#8d9ba1', generator: '#5b9dff', ups: '#e3a32b' };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function wirePath(p: ElecNode, c: ElecNode, l: ElecLink): string {
  const P = p.layout!;
  const C = c.layout!;
  let ex: number;
  let ey: number;
  if (c.kind === 'bus') {
    const [a, b] = busSpan(c);
    ex = clamp(P.x, a + 8, b - 8);
    ey = C.y;
  } else if (c.kind === 'ats') {
    ex = C.x + (l.role === 'emergency' ? 18 : -18);
    ey = C.y - 20;
  } else {
    ex = C.x;
    ey = C.y - HALF[c.kind];
  }
  let sx: number;
  let sy: number;
  if (p.kind === 'bus') {
    const [a, b] = busSpan(p);
    sx = clamp(ex, a + 8, b - 8);
    sy = P.y;
  } else {
    sx = P.x;
    sy = P.y + HALF[p.kind];
  }
  if (Math.abs(sx - ex) < 0.5) return `M${sx} ${sy} V${ey}`;
  const my = ey - 25;
  return `M${sx} ${sy} V${my} H${ex} V${ey}`;
}

interface ViewBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
const TOOL = 'flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-md border border-line-2 bg-panel-2 text-[13px] hover:border-acc';

export default function SingleLineDiagram({ selected, onSelect }: { selected: Id | null; onSelect: (id: Id) => void }) {
  const { twin, v } = useTwin();
  const cfg = twin.elec.cfg;
  const { w: W, h: H } = cfg.sld;
  const [vb, setVb] = useState<ViewBox>({ x: 0, y: 0, w: W, h: H });
  const [full, setFull] = useState(false);
  const drag = useRef<{ x: number; y: number; vb: ViewBox } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);

  const drawn = useMemo(() => cfg.topology.nodes.filter((n) => n.layout), [cfg]);
  const byId = twin.elec.g.byId;
  const wires = useMemo(() => cfg.topology.links.filter((l) => byId.get(l.from)?.layout && byId.get(l.to)?.layout && !byId.get(l.to)!.layout!.tie && !byId.get(l.from)!.layout!.tie), [cfg, byId]);
  const s = twin.elec.s;
  void v;

  const fit = () => setVb({ x: 0, y: 0, w: W, h: H });
  /** Zoom around a point of the diagram, or around the middle of the view. */
  const zoom = (f: number, at?: { x: number; y: number }) =>
    setVb((o) => {
      const { x: cx, y: cy } = at ?? { x: o.x + o.w / 2, y: o.y + o.h / 2 };
      const w = clamp(o.w * f, W * 0.3, W * 1.2);
      const k = w / o.w;
      return { x: cx - (cx - o.x) * k, y: cy - (cy - o.y) * k, w, h: o.h * k };
    });
  const showFull = (on: boolean) => {
    drag.current = null;
    fit();
    setFull(on);
  };

  useEffect(() => {
    if (!full) return;
    dialogRef.current?.showModal();
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = before;
    };
  }, [full]);

  // React listens for the wheel passively, so the page would scroll as well. Attach it directly.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      if (!full && !e.ctrlKey && !e.metaKey) return; // on the page, a plain wheel keeps scrolling the page
      e.preventDefault();
      const m = svg.getScreenCTM();
      if (m && e.deltaY) zoom(e.deltaY > 0 ? 1.15 : 0.87, new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()));
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  });

  const onDown = (e: RPointerEvent) => {
    if ((e.target as Element).closest('.eq')) return;
    drag.current = { x: e.clientX, y: e.clientY, vb };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: RPointerEvent) => {
    const d = drag.current;
    const scale = svgRef.current?.getScreenCTM()?.a;
    if (!d || !scale) return;
    setVb({ ...d.vb, x: d.vb.x - (e.clientX - d.x) / scale, y: d.vb.y - (e.clientY - d.y) / scale });
  };
  const onUp = () => {
    drag.current = null;
  };

  const wireState = (l: ElecLink): { cls: 'dead' | 'live' | 'flow' } => {
    if (!s.live[l.from]) return { cls: 'dead' };
    const to = byId.get(l.to)!;
    if (to.kind === 'ats') {
      const a = s.ats.find((x) => x.id === to.id)!;
      const sel = (a.pos === 'N' && l.role === 'normal') || (a.pos === 'E' && l.role === 'emergency');
      return { cls: sel && (s.nodeKw[to.id] ?? 0) > 0 ? 'flow' : 'live' };
    }
    if (to.kind === 'breaker' && !s.breakers[to.id]) return { cls: 'live' };
    return { cls: s.live[l.to] && (s.nodeKw[l.to] ?? 0) > 0.1 ? 'flow' : 'live' };
  };

  const eqProps = (id: Id, label: string) => ({
    className: `eq ${selected === id ? 'sel' : ''}`,
    tabIndex: 0,
    role: 'button',
    'aria-label': label,
    onClick: () => onSelect(id),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelect(id);
      }
    },
  });

  /** A breaker is operated from the equipment it belongs to. */
  const owner = (id: Id) => (id === cfg.couplerNodeId ? cfg.sections[0] : ([...cfg.transformers, ...cfg.generators].find((x) => x.breakerNodeId === id)?.id ?? byId.get(cfg.topology.links.find((l) => l.from === id)!.to)!.id));
  const ring = (n: ElecNode) => {
    const t = nodeTone(twin, n);
    return t === 'ok' ? 'var(--eq-line)' : toneHex[t];
  };
  const ringStyle = (n: ElecNode) => (selected === n.id ? undefined : { stroke: ring(n) });

  const valueLines = (n: ElecNode): string[] => {
    const T = twin.tel;
    if (T.silenced.has(n.id)) return ['NOT REPORTING', 'data stale'];
    switch (n.kind) {
      case 'grid':
        return s.grid ? [`${fmtNum(T.num('GRID.v_ll'))} V · ${fmtNum(T.num('GRID.freq'), 2)} Hz`, `${fmtNum(s.gridKw)} kW import`] : ['LOST · 0 V', 'no supply'];
      case 'transformer':
        return s.live[n.id] ? [`${fmtNum(T.num(`${n.id}.loading`))}% loaded`, `${fmtNum(T.num(`${n.id}.temp`))} °C`] : ['de-energised'];
      case 'generator': {
        const g = s.gens.find((x) => x.id === n.id)!;
        const out = [humanState(g.st)];
        if (g.V > 1) out.push(`${fmtNum(g.V)} V · ${fmtNum(g.f, 1)} Hz`);
        if (g.kw > 0) out.push(`${fmtNum(g.kw)} kW · ${fmtNum(genLoadPct(twin, n.id))}%`);
        return out;
      }
      case 'ats': {
        const a = s.ats.find((x) => x.id === n.id)!;
        return [humanState(a.st), a.pos === 'N' ? 'on normal' : a.pos === 'E' ? 'on emergency' : 'neutral'];
      }
      case 'ups': {
        const u = s.ups.find((x) => x.id === n.id)!;
        return [humanState(u.mode), `${fmtNum(u.soc)}% · ${u.runtimeMin > 600 ? '>10 h' : `${fmtNum(u.runtimeMin, 0)} min`}`];
      }
      case 'bus': {
        const o = s.origin[n.id];
        return [s.live[n.id] ? `${o === 'generator' ? 'on GEN' : o === 'ups' ? 'on battery' : 'on grid'} · ${fmtNum(s.nodeKw[n.id] ?? 0)} kW` : 'DEAD'];
      }
      default:
        return [];
    }
  };

  const schedules = drawn
    .filter((n) => n.kind === 'bus')
    .map((n) => ({ n, loads: twin.elec.g.children.get(n.id)!.map((c) => twin.elec.g.loadById.get(c)).filter((l) => !!l) }))
    .filter((x) => x.loads.length);

  const diagram = (
    <svg
      ref={svgRef}
      className={`sld block w-full touch-none select-none ${full ? 'h-full' : 'min-w-[760px]'}`}
      viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
      role="img"
      aria-label="Electrical single-line diagram (simulated)"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerLeave={onUp}
    >
      <text x={W - 12} y={H - 10} textAnchor="end" className="val" style={{ fill: '#5b9dff', fontWeight: 600 }}>
        SIMULATED DATA
      </text>
      {wires.map((l) => {
        const d = wirePath(byId.get(l.from)!, byId.get(l.to)!, l);
        const st = wireState(l);
        return (
          <g key={l.id} data-link={l.id}>
            {st.cls === 'flow' ? <Flow d={d} width={3.6} color={SOURCE[s.origin[l.from] ?? 'grid']} speed={clamp((s.nodeKw[l.to] ?? 0) / 700, 0.05, 1)} /> : <path d={d} className={`wire ${st.cls}`} />}
          </g>
        );
      })}
      {drawn.map((n) => {
        const L = n.layout!;
        const lines = valueLines(n);
        const vals = (x: number, y: number, anchor: 'start' | 'end' = 'start') =>
          lines.map((t, i) => (
            <text key={i} x={x} y={y + i * 15} className="val" textAnchor={anchor}>
              {t}
            </text>
          ));
        switch (n.kind) {
          case 'breaker': {
            const closed = !!s.breakers[n.id];
            const [ta, tb] = L.tie ? L.tie.map((b) => busSpan(byId.get(b)!)) : [];
            return (
              <g key={n.id} {...eqProps(owner(n.id), `${n.name}, ${closed ? 'closed' : 'open'}`)}>
                <title>{`${n.name}: ${closed ? 'closed' : 'open'}`}</title>
                {L.tie &&
                  (closed && s.live[n.id] ? (
                    <Flow d={s.origin['Q-T1'] && s.live['Q-T1'] ? `M${ta[1]} ${L.y} H${tb[0]}` : `M${tb[0]} ${L.y} H${ta[1]}`} width={4} color={SOURCE.grid} speed={0.6} />
                  ) : (
                    <path d={`M${ta[1]} ${L.y} H${tb[0]}`} className="wire dead" />
                  ))}
                {/* The arm swings away from its contact when the breaker opens. */}
                <g transform={L.tie ? `rotate(90 ${L.x} ${L.y})` : undefined}>
                  <rect x={L.x - 9} y={L.y - 13} width={18} height={26} rx={2} fill="var(--panel)" stroke={closed ? 'var(--mute)' : 'var(--faint)'} strokeWidth={1.6} />
                  <circle cx={L.x} cy={L.y - 9} r={2.4} fill="var(--ink)" />
                  <circle cx={L.x} cy={L.y + 9} r={2.4} fill="var(--ink)" />
                  <line x1={L.x} y1={L.y + 9} x2={L.x} y2={L.y - 9} stroke="var(--ink)" strokeWidth={2.8} strokeLinecap="round" className="arm" style={{ transform: `rotate(${closed ? 0 : 38}deg)`, transformOrigin: `${L.x}px ${L.y + 9}px` }} />
                </g>
                {L.tie && (
                  <text x={L.x} y={L.y + 30} textAnchor="middle" className="val">
                    coupler {closed ? 'closed' : 'open'}
                  </text>
                )}
              </g>
            );
          }
          case 'bus': {
            const [a, b] = busSpan(n);
            const live = !!s.live[n.id];
            const hasSched = schedules.some((x) => x.n.id === n.id);
            const below = hasSched || L.label === 'below';
            return (
              <g key={n.id} {...eqProps(n.id, n.name)}>
                <line x1={a} x2={b} y1={L.y} y2={L.y} stroke={live ? 'var(--wire-live)' : 'var(--wire-dead)'} strokeWidth={7} strokeDasharray={live ? undefined : '8 6'} />
                <rect className="ring" x={a} y={L.y - 6} width={b - a} height={12} fill="transparent" stroke="transparent" />
                {below ? (
                  <>
                    <text x={hasSched ? a + 4 : b} y={L.y + 22} className="lbl" textAnchor={hasSched ? 'start' : 'end'}>
                      {b - a < 300 ? n.id : n.name}
                    </text>
                    <text x={hasSched ? Math.min(b - 4, a + 330) : b} y={L.y + (hasSched ? 22 : 38)} className="val" textAnchor="end">
                      {lines[0]}
                    </text>
                  </>
                ) : (
                  <>
                    <text x={b} y={L.y - 28} className="lbl" textAnchor="end">
                      {n.id}
                    </text>
                    <text x={b} y={L.y - 13} className="val" textAnchor="end">
                      {lines[0]}
                    </text>
                  </>
                )}
              </g>
            );
          }
          case 'grid':
          case 'generator':
            return (
              <g key={n.id}>
                <g {...eqProps(n.id, n.name)}>
                  {n.kind === 'generator' &&
                    (() => {
                      const g = twin.elec.s.gens.find((x) => x.id === n.id);
                      const st = g?.st ?? 'STANDBY';
                      if (st === 'STANDBY' || st === 'FAULT' || st === 'UNAVAILABLE') return null;
                      return (
                        <Spin x={L.x} y={L.y} speed={st === 'CRANKING' ? 0.15 : 0.5}>
                          <circle cx={L.x} cy={L.y} r={25} fill="none" stroke="#5b9dff" strokeWidth={2.4} strokeDasharray="9 6" />
                        </Spin>
                      );
                    })()}
                  <circle className="ring" cx={L.x} cy={L.y} r={20} fill="var(--panel-2)" strokeWidth={2.5} style={ringStyle(n)} />
                  {n.kind === 'grid' ? (
                    <path d={`M${L.x - 10} ${L.y} q5 -9 10 0 t10 0`} stroke="var(--ink)" strokeWidth={2} fill="none" />
                  ) : (
                    <text x={L.x} y={L.y + 5} textAnchor="middle" className="lbl">
                      G
                    </text>
                  )}
                </g>
                <text x={L.x + 28} y={L.y - 4} className="lbl">
                  {n.id}
                </text>
                {vals(L.x + 28, L.y + 12)}
              </g>
            );
          case 'transformer':
            return (
              <g key={n.id}>
                <g {...eqProps(n.id, n.name)}>
                  <circle className="ring" cx={L.x} cy={L.y - 9} r={14} fill="var(--panel-2)" strokeWidth={2.5} style={ringStyle(n)} />
                  <circle cx={L.x} cy={L.y + 9} r={14} fill="none" strokeWidth={2.5} stroke={ring(n)} />
                </g>
                <text x={L.x + 26} y={L.y - 4} className="lbl">
                  {n.id}
                </text>
                {vals(L.x + 26, L.y + 12)}
              </g>
            );
          case 'ats': {
            const a = s.ats.find((x) => x.id === n.id)!;
            const tip = a.pos === 'N' ? [L.x - 18, L.y - 14] : a.pos === 'E' ? [L.x + 18, L.y - 14] : [L.x + 2, L.y - 16];
            return (
              <g key={n.id}>
                <g {...eqProps(n.id, n.name)}>
                  <rect className="ring" x={L.x - 26} y={L.y - 20} width={52} height={40} rx={3} fill="var(--panel-2)" strokeWidth={2.5} style={ringStyle(n)} />
                  <line x1={L.x} y1={L.y + 14} x2={tip[0]} y2={tip[1]} stroke={a.st === 'FAIL' ? '#ef5350' : 'var(--ink)'} strokeWidth={3} strokeLinecap="round" />
                  <text x={L.x - 21} y={L.y - 4} className="val">
                    N
                  </text>
                  <text x={L.x + 14} y={L.y - 4} className="val">
                    E
                  </text>
                </g>
                <text x={L.x - 34} y={L.y - 2} className="lbl" textAnchor="end">
                  {n.id}
                </text>
                {vals(L.x + 34, L.y + 4)}
              </g>
            );
          }
          case 'ups': {
            const u = s.ups.find((x) => x.id === n.id)!;
            return (
              <g key={n.id}>
                <g {...eqProps(n.id, n.name)}>
                  <rect className="ring" x={L.x - 28} y={L.y - 20} width={56} height={40} rx={3} fill="var(--panel-2)" strokeWidth={2.5} style={ringStyle(n)} />
                  <text x={L.x} y={L.y + 2} textAnchor="middle" className="lbl" style={{ fontSize: 13 }}>
                    UPS
                  </text>
                  <rect x={L.x - 20} y={L.y + 8} width={40} height={6} fill="var(--line)" />
                  <rect x={L.x - 20} y={L.y + 8} width={(40 * u.soc) / 100} height={6} fill={u.soc < 20 ? '#ef5350' : u.mode === 'BATTERY' ? '#e3a32b' : 'var(--eq-line)'} />
                </g>
                <text x={L.x + 36} y={L.y - 4} className="lbl">
                  {n.id}
                </text>
                {vals(L.x + 36, L.y + 12)}
              </g>
            );
          }
          default:
            return null;
        }
      })}
      {schedules.map(({ n, loads }) => {
        const [a, b] = busSpan(n);
        const width = Math.min(340, b - a - 8);
        return (
          <g key={`sch-${n.id}`}>
            {loads.map((l, i) => {
              const on = s.loadOn[l!.id];
              const shed = s.shed.includes(l!.id);
              const trip = s.tripped.includes(l!.id);
              const col = on ? SOURCE[s.origin[l!.id] ?? 'grid'] : shed ? '#e3a32b' : '#ef5350';
              const y = n.layout!.y + 42 + i * 17;
              const maxCh = Math.floor((width - 70) / 6.8);
              const name = l!.name.length > maxCh ? `${l!.name.slice(0, maxCh - 1)}…` : l!.name;
              return (
                <g key={l!.id} {...eqProps(l!.id, `${l!.name}: ${on ? 'supplied' : shed ? 'shed' : trip ? 'tripped' : 'not supplied'}`)}>
                  <circle cx={a + 9} cy={y - 4} r={4.5} fill={col} />
                  {!on && <line x1={a + 5} y1={y - 8} x2={a + 13} y2={y} stroke="var(--panel)" strokeWidth={1.5} />}
                  <text x={a + 20} y={y} style={{ fontSize: 12.5, opacity: on ? 1 : 0.7 }}>
                    {name}
                  </text>
                  <text x={a + width} y={y} className="val" textAnchor="end">
                    {shed ? 'shed' : trip ? 'trip' : `${fmtNum(on ? s.loadKw[l!.id] : 0)} kW`}
                  </text>
                  <title>{`${l!.name} · ${l!.cls.replace('_', ' ')} · ${l!.departmentIds.join(', ')}`}</title>
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
  const legend = (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-mute" aria-label="Diagram legend">
      {[
        [SOURCE.grid, 'From the grid'],
        [SOURCE.generator, 'From generators'],
        [SOURCE.ups, 'From a UPS battery'],
      ].map(([c, t]) => (
        <li key={t} className="flex items-center gap-1.5">
          <span className="inline-block h-1 w-7 rounded-sm" style={{ background: c }} aria-hidden /> {t}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <svg width="28" height="8" aria-hidden>
          <line x1="0" x2="28" y1="4" y2="4" stroke="var(--wire-dead)" strokeWidth="3" strokeDasharray="5 5" />
        </svg>
        No voltage
      </li>
      <li className="flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-full bg-warn" /> load shed
      </li>
      <li className="flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-full bg-crit" /> load without supply
      </li>
      <li>Moving marks show power flow. They move faster when more power flows.</li>
      <li>{full ? 'Scroll to zoom, drag to pan, Esc to close' : 'Ctrl/⌘ + scroll to zoom, drag to pan'}</li>
    </ul>
  );
  const zoomTools = (
    <>
      <button type="button" className={TOOL} aria-label="Zoom in" title="Zoom in" onClick={() => zoom(0.8)}>
        <Plus size={16} aria-hidden />
      </button>
      <button type="button" className={TOOL} aria-label="Zoom out" title="Zoom out" onClick={() => zoom(1.25)}>
        <Minus size={16} aria-hidden />
      </button>
      <button type="button" className={TOOL} aria-label="Reset view" title="Reset view" onClick={fit}>
        <RotateCcw size={15} aria-hidden />
      </button>
    </>
  );

  if (full)
    return (
      <>
        {/* Holds the place of the diagram, so the page does not jump behind the full view. */}
        <div className="min-h-9" style={{ aspectRatio: `${W} / ${H}` }} />
        <dialog
          ref={dialogRef}
          aria-label="Electrical network, full view"
          onClose={() => {
            showFull(false);
            requestAnimationFrame(() => openRef.current?.focus({ preventScroll: true }));
          }}
          className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-panel p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] text-ink"
        >
          <div className="flex h-full flex-col gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <h2 className="mr-auto text-[17px] font-semibold max-sm:w-full">Electrical network</h2>
              {zoomTools}
              <button type="button" className={`${TOOL} px-3 max-sm:ml-auto`} onClick={() => dialogRef.current?.close()}>
                <Minimize2 size={15} aria-hidden /> Exit full view
              </button>
            </div>
            <div className="min-h-0 flex-1">{diagram}</div>
            {legend}
          </div>
        </dialog>
      </>
    );
  return (
    <div className="space-y-2">
      <div className="flex gap-1">
        {zoomTools}
        <button ref={openRef} type="button" className={`${TOOL} ml-auto px-3`} onClick={() => showFull(true)}>
          <Maximize2 size={15} aria-hidden /> Full view
        </button>
      </div>
      <div className="overflow-x-auto">{diagram}</div>
      {legend}
    </div>
  );
}
