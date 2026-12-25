/**
 * Engineering symbols shared by the plant diagrams. Equipment is drawn in neutral greys: colour is
 * kept for alarms (red, amber), manual overrides (violet) and the temperature of water and air.
 */
import { useId, useRef, type ReactNode, type SVGProps } from 'react';
import { reducedMotion, useGlide, useMotion } from './anim';
import ZoomDiagram from './ZoomDiagram';

export type Health = 'ok' | 'off' | 'warn' | 'crit';
const STROKE: Record<Health, string> = { ok: 'var(--eq-line)', off: 'var(--faint)', warn: '#e3a32b', crit: '#ef5350' };
const FILL: Record<Health, string> = { ok: 'var(--eq-on)', off: 'var(--panel-2)', warn: 'color-mix(in srgb, #e3a32b 22%, var(--panel-2))', crit: 'color-mix(in srgb, #ef5350 28%, var(--panel-2))' };
export const MANUAL = '#b48cf2';

const STOPS: [number, [number, number, number]][] = [
  [5, [45, 120, 214]],
  [14, [98, 164, 222]],
  [22, [139, 152, 160]],
  [30, [196, 138, 98]],
  [42, [204, 88, 70]],
];
/** Water and air colour by temperature: blue is cold, grey is room temperature, red-brown is hot. */
export function tempColor(c: number): string {
  if (c <= STOPS[0][0]) return `rgb(${STOPS[0][1].join()})`;
  for (let i = 1; i < STOPS.length; i++) {
    const [t1, b] = STOPS[i];
    if (c <= t1) {
      const [t0, a] = STOPS[i - 1];
      const k = (c - t0) / (t1 - t0);
      return `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * k)).join()})`;
    }
  }
  return `rgb(${STOPS[STOPS.length - 1][1].join()})`;
}

/** Clickable, keyboard-reachable group with a selection outline. */
export function Hit({ label, selected, onClick, box, children }: { label: string; selected?: boolean; onClick?: () => void; box: [number, number, number, number]; children: ReactNode }) {
  const [x, y, w, h] = box;
  return (
    <g
      className={`eq ${selected ? 'sel' : ''}`}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={label}
      onClick={onClick}
      onKeyDown={(e) => {
        if (onClick && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick();
        }
      }}
    >
      <rect className="hit" x={x} y={y} width={w} height={h} rx={6} />
      {children}
    </g>
  );
}

/** A part that turns about (x, y). `speed` is 0-1 of full speed. */
export function Spin({ x, y, speed, children }: { x: number; y: number; speed: number; children: ReactNode }) {
  const ref = useRef<SVGGElement>(null);
  const a = useRef(0);
  useMotion((dt) => {
    a.current = (a.current + dt * (60 + 480 * speed)) % 360;
    ref.current?.setAttribute('transform', `rotate(${a.current.toFixed(2)} ${x} ${y})`);
  }, speed > 0.01);
  return <g ref={ref}>{children}</g>;
}

/** A part that moves smoothly to where the latest twin update puts it. `at` turns the gliding values into a transform. */
export function Move({ to, at, children }: { to: readonly number[]; at: (now: readonly number[]) => string; children: ReactNode }) {
  const ref = useRef<SVGGElement>(null);
  useGlide(to, (now) => ref.current?.setAttribute('transform', at(now)));
  return <g ref={ref}>{children}</g>;
}

/** Pipe with moving flow marks. `speed` 0 means no flow: the pipe turns grey and still. */
export function Flow({ d, speed, color, width = 6 }: { d: string; speed: number; color: string; width?: number }) {
  const ref = useRef<SVGPathElement>(null);
  const o = useRef(0);
  const on = speed > 0.01;
  useMotion((dt) => {
    o.current = (o.current - dt * (14 + 60 * speed)) % 18;
    ref.current?.setAttribute('stroke-dashoffset', o.current.toFixed(2));
  }, on);
  return (
    <g fill="none" strokeLinejoin="round" aria-hidden>
      <path d={d} stroke="var(--panel)" strokeWidth={width + 4} />
      <path d={d} stroke={on ? color : 'var(--wire-dead)'} strokeWidth={width} />
      {on && <path ref={ref} d={d} stroke="#fff" strokeOpacity={0.65} strokeWidth={width * 0.38} strokeDasharray="5 13" strokeLinecap="round" />}
    </g>
  );
}

/** Direction arrow, so flow direction is clear without motion. */
export function Arrow({ x, y, dir, color = 'var(--ink)' }: { x: number; y: number; dir: 'r' | 'l' | 'u' | 'd'; color?: string }) {
  const r = { r: 0, d: 90, l: 180, u: 270 }[dir];
  return <path d="M-6 -6 L6 0 L-6 6 Z" transform={`translate(${x} ${y}) rotate(${r})`} fill={color} stroke="var(--panel)" strokeWidth={1.5} aria-hidden />;
}

/** Air moving through a duct: the duct is tinted by temperature and streaks move at the air speed. */
export function Air({ x1, x2, y, h, temp, speed, vertical }: { x1: number; x2: number; y: number; h: number; temp: number; speed: number; vertical?: boolean }) {
  const ref = useRef<SVGGElement>(null);
  const o = useRef(0);
  const on = speed > 0.02;
  useMotion((dt) => {
    o.current = (o.current - dt * (20 + 130 * speed)) % 60;
    ref.current?.setAttribute('stroke-dashoffset', o.current.toFixed(2));
  }, on);
  const c = tempColor(temp);
  const lines = [0.2, 0.4, 0.6, 0.8];
  const lo = Math.min(x1, x2);
  const len = Math.abs(x2 - x1);
  return (
    <g aria-hidden>
      {vertical ? <rect x={y - h / 2} y={lo} width={h} height={len} fill={c} opacity={on ? 0.34 : 0.1} /> : <rect x={lo} y={y - h / 2} width={len} height={h} fill={c} opacity={on ? 0.34 : 0.1} />}
      {on && (
        <g ref={ref} stroke={c} strokeWidth={2.4} strokeLinecap="round" strokeDasharray="22 38" fill="none">
          {lines.map((k, i) => {
            const p = y - h / 2 + h * k;
            const s = (i % 2) * 14;
            return vertical ? <path key={k} d={`M${p} ${x1 + (x2 > x1 ? s : -s)} V${x2}`} /> : <path key={k} d={`M${x1 + (x2 > x1 ? s : -s)} ${p} H${x2}`} />;
          })}
        </g>
      )}
    </g>
  );
}

export function ManualTag({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <title>In manual</title>
      <rect x={x - 8} y={y - 8} width={16} height={16} rx={3} fill={MANUAL} />
      <text x={x} y={y + 4.5} textAnchor="middle" style={{ fill: '#1a1326', fontSize: 12, fontWeight: 700 }}>
        M
      </text>
    </g>
  );
}

/** Centrifugal pump: flow leaves in the direction of the triangle. */
export function Pump({ x, y, speed, health, manual, dir = 'r', r = 19 }: { x: number; y: number; speed: number; health: Health; manual?: boolean; dir?: 'r' | 'l'; r?: number }) {
  const k = dir === 'r' ? 1 : -1;
  const line = STROKE[health];
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill={FILL[health]} stroke={line} strokeWidth={2.2} />
      <path d={`M${x - k * 8} ${y - r + 2.5} L${x + k * r} ${y} L${x - k * 8} ${y + r - 2.5}`} fill="none" stroke={line} strokeWidth={1.6} />
      <Spin x={x} y={y} speed={speed}>
        {[0, 60, 120, 180, 240, 300].map((a) => (
          <path key={a} d={`M${x} ${y} q 3 -5 9 -5`} fill="none" stroke={line} strokeWidth={2} transform={`rotate(${a} ${x} ${y})`} />
        ))}
        <circle cx={x} cy={y} r={2.6} fill={line} />
      </Spin>
      {health === 'crit' || health === 'warn' ? <path d={`M${x - 11} ${y - 11} L${x + 11} ${y + 11} M${x + 11} ${y - 11} L${x - 11} ${y + 11}`} stroke={line} strokeWidth={2.4} /> : null}
      {manual && <ManualTag x={x + r - 2} y={y - r + 2} />}
    </g>
  );
}

export function FanSymbol({ x, y, r = 30, speed, health, manual }: { x: number; y: number; r?: number; speed: number; health: Health; manual?: boolean }) {
  const line = STROKE[health];
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill={FILL[health]} stroke={line} strokeWidth={2.4} />
      <Spin x={x} y={y} speed={speed}>
        {[0, 72, 144, 216, 288].map((a) => (
          <path key={a} d={`M${x} ${y} c ${r * 0.1} ${-r * 0.35} ${r * 0.35} ${-r * 0.75} ${r * 0.02} ${-r * 0.88} c ${-r * 0.42} ${r * 0.06} ${-r * 0.3} ${r * 0.55} ${-r * 0.02} ${r * 0.88}`} fill={line} opacity={0.8} transform={`rotate(${a} ${x} ${y})`} />
        ))}
        <circle cx={x} cy={y} r={r * 0.15} fill={line} />
      </Spin>
      {manual && <ManualTag x={x + r * 0.75} y={y - r * 0.75} />}
    </g>
  );
}

/** Two-way control valve with its actuator. The column on the actuator fills as the valve opens. */
export function Valve({ x, y, pos, health = 'ok', manual, vertical }: { x: number; y: number; pos: number; health?: Health; manual?: boolean; vertical?: boolean }) {
  const line = STROKE[health];
  const p = Math.max(0, Math.min(100, pos)) / 100;
  return (
    <g>
      <g transform={vertical ? `rotate(90 ${x} ${y})` : undefined}>
        <path d={`M${x - 13} ${y - 9} L${x + 13} ${y + 9} V${y - 9} L${x - 13} ${y + 9} Z`} fill={p > 0.02 ? 'var(--eq-on)' : 'var(--panel-2)'} stroke={line} strokeWidth={2} strokeLinejoin="round" />
        <path d={`M${x} ${y} V${y - 15}`} stroke={line} strokeWidth={2} />
        <rect x={x - 8} y={y - 35} width={16} height={20} rx={2} fill="var(--panel)" stroke={line} strokeWidth={1.8} />
        <rect x={x - 6} y={y - 17 - 16 * p} width={12} height={16 * p} fill="var(--acc)" />
      </g>
      {manual && (vertical ? <ManualTag x={x + 37} y={y - 14} /> : <ManualTag x={x + 15} y={y - 36} />)}
    </g>
  );
}

/** Louvre damper across a duct. Blades lie along the air when open and across it when closed. */
export function Damper({ x, y, h, pos, manual, vertical }: { x: number; y: number; h: number; pos: number; manual?: boolean; vertical?: boolean }) {
  const n = Math.max(2, Math.round(h / 20));
  const gap = h / n;
  const ang = 90 - (90 * Math.max(0, Math.min(100, pos))) / 100;
  return (
    <g>
      <g transform={vertical ? `rotate(90 ${x} ${y})` : undefined}>
        <path d={`M${x} ${y - h / 2} V${y + h / 2}`} stroke="var(--faint)" strokeWidth={1.2} strokeDasharray="2 3" />
        {Array.from({ length: n }, (_, i) => {
          const cy = y - h / 2 + gap * (i + 0.5);
          return (
            <Move key={i} to={[ang]} at={([a]) => `rotate(${a.toFixed(2)} ${x} ${cy})`}>
              <rect x={x - gap / 2} y={cy - 2} width={gap} height={4} rx={2} fill="var(--eq-line)" />
            </Move>
          );
        })}
      </g>
      {manual && <ManualTag x={vertical ? x + h / 2 + 12 : x} y={vertical ? y : y - h / 2 - 12} />}
    </g>
  );
}

export function Coil({ x, y, w, h, color, active }: { x: number; y: number; w: number; h: number; color: string; active: number }) {
  const rows = 6;
  const s = h / rows;
  let d = `M${x + 6} ${y + 5}`;
  for (let i = 0; i < rows; i++) d += ` ${i % 2 ? `L${x + 6}` : `L${x + w - 6}`} ${y + 5 + (i + 1) * (s - 1.6)}`;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="var(--panel)" stroke="var(--eq-line)" strokeWidth={2} />
      <path d={d} fill="none" stroke="var(--faint)" strokeWidth={3} strokeLinejoin="round" />
      <path d={d} fill="none" stroke={color} strokeWidth={3.4} strokeLinejoin="round" opacity={Math.max(0, Math.min(1, active))} />
    </g>
  );
}

/** Air filter that darkens as it clogs (0 clean, 1 fully loaded). */
export function Filter({ x, y, w, h, dirt }: { x: number; y: number; w: number; h: number; dirt: number }) {
  let d = `M${x + 3} ${y}`;
  const n = 8;
  for (let i = 1; i <= n; i++) d += ` L${i % 2 ? x + w - 3 : x + 3} ${y + (h / n) * i}`;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill={`color-mix(in srgb, #7a5a35 ${Math.round(Math.max(0, Math.min(1, dirt)) * 75)}%, var(--panel))`} stroke="var(--eq-line)" strokeWidth={2} />
      <path d={d} fill="none" stroke="var(--eq-line)" strokeWidth={1.8} />
    </g>
  );
}

/** Water-cooled chiller: condenser barrel above, evaporator barrel below, compressor on top. */
export function ChillerSymbol({ x, y, health, load, hot, cold }: { x: number; y: number; health: Health; load: number; hot: string; cold: string }) {
  const on = load > 0.01;
  const line = STROKE[health];
  return (
    <g>
      <rect x={x} y={y + 24} width={190} height={34} rx={17} fill={on ? hot : FILL[health]} fillOpacity={on ? 0.45 : 1} stroke={line} strokeWidth={2.2} />
      <rect x={x} y={y + 66} width={190} height={34} rx={17} fill={on ? cold : FILL[health]} fillOpacity={on ? 0.45 : 1} stroke={line} strokeWidth={2.2} />
      <path d={`M${x + 45} ${y + 24} V${y + 4} M${x + 145} ${y + 24} V${y + 4}`} stroke={line} strokeWidth={5} />
      <rect x={x + 36} y={y - 14} width={118} height={26} rx={8} fill={FILL[health]} stroke={line} strokeWidth={2.2} />
      <Spin x={x + 54} y={y - 1} speed={load}>
        {[0, 45, 90, 135].map((a) => (
          <path key={a} d={`M${x + 46} ${y - 1} H${x + 62}`} stroke={line} strokeWidth={2.4} transform={`rotate(${a} ${x + 54} ${y - 1})`} />
        ))}
      </Spin>
    </g>
  );
}

/** Induced-draught cooling tower: warm water falls through the air stream drawn up by the fan. */
export function TowerSymbol({ x, y, speed, wet, health, manual, hot, cold }: { x: number; y: number; speed: number; wet: boolean; health: Health; manual?: boolean; hot: string; cold: string }) {
  const line = STROKE[health];
  return (
    <g>
      <path d={`M${x + 24} ${y} H${x + 106} L${x + 126} ${y + 22} V${y + 96} H${x + 4} V${y + 22} Z`} fill={FILL[health === 'ok' && speed < 0.01 ? 'off' : health]} stroke={line} strokeWidth={2.2} strokeLinejoin="round" />
      <ellipse cx={x + 65} cy={y + 2} rx={32} ry={9} fill="var(--panel)" stroke={line} strokeWidth={2} />
      <g transform={`translate(${x + 65} ${y + 2}) scale(1 0.28)`}>
        <Spin x={0} y={0} speed={speed}>
          {[0, 90, 180, 270].map((a) => (
            <path key={a} d="M0 0 L28 -6 L28 6 Z" fill={line} transform={`rotate(${a})`} />
          ))}
        </Spin>
      </g>
      <path d={`M${x + 16} ${y + 34} H${x + 114}`} stroke={wet ? hot : 'var(--faint)'} strokeWidth={4} />
      {wet && [24, 40, 56, 72, 88, 104].map((dx, i) => <Rain key={dx} x={x + dx} y={y + 38 + (i % 2) * 5} h={34} color={i % 2 ? hot : cold} />)}
      <rect x={x + 6} y={y + 79} width={118} height={15} fill={wet ? cold : 'var(--faint)'} opacity={wet ? 0.7 : 0.25} />
      {manual && <ManualTag x={x + 118} y={y + 6} />}
    </g>
  );
}

function Rain({ x, y, h, color }: { x: number; y: number; h: number; color: string }) {
  const ref = useRef<SVGPathElement>(null);
  const o = useRef(0);
  useMotion((dt) => {
    o.current = (o.current - dt * 46) % 12;
    ref.current?.setAttribute('stroke-dashoffset', o.current.toFixed(2));
  }, true);
  return <path ref={ref} d={`M${x} ${y} v${h}`} stroke={color} strokeWidth={2.2} strokeDasharray="5 7" strokeLinecap="round" />;
}

/** Live value beside its sensor. Clicking it traces the reading from the device to this screen. */
export function Tag({ x, y, label, value, unit, tone, onClick, selected, w = 92 }: { x: number; y: number; label: string; value: string; unit?: string; tone?: 'warn' | 'crit' | 'sp'; onClick?: () => void; selected?: boolean; w?: number }) {
  const col = tone === 'warn' ? '#e3a32b' : tone === 'crit' ? '#ef5350' : 'var(--line-2)';
  return (
    <Hit label={`${label} ${value} ${unit ?? ''}`} selected={selected} onClick={onClick} box={[x - 2, y - 2, w + 4, 40]}>
      <rect x={x} y={y} width={w} height={36} rx={4} fill="var(--panel)" stroke={col} strokeWidth={tone === 'warn' || tone === 'crit' ? 2.2 : 1.2} />
      <text x={x + 7} y={y + 13} className="tag-l">
        {label}
      </text>
      <text x={x + 7} y={y + 30} className="tag-v">
        {value}
        {unit && <tspan className="tag-u"> {unit}</tspan>}
      </text>
    </Hit>
  );
}

/** Dashed control signal between a sensor, the controller and a device. */
export function Signal({ d, on = true }: { d: string; on?: boolean }) {
  return <path d={d} fill="none" stroke={on ? 'var(--signal)' : 'var(--wire-dead)'} strokeWidth={1.6} strokeDasharray="2 5" strokeLinecap="round" aria-hidden />;
}

export function Diagram({ w, h, label, minW = 760, children }: { w: number; h: number; label: string; minW?: number; children: ReactNode }) {
  return (
    <ZoomDiagram w={w} h={h} minW={minW} title={label} svg={{ className: 'sld plant', role: 'group', 'aria-label': label, 'data-still': reducedMotion || undefined } as SVGProps<SVGSVGElement>}>
      {children}
    </ZoomDiagram>
  );
}

export function TempLegend() {
  return (
    <span className="flex items-center gap-1.5">
      <span>cold</span>
      <span className="h-2 w-24 rounded-sm" style={{ background: `linear-gradient(90deg, ${[5, 14, 22, 30, 42].map(tempColor).join(',')})` }} aria-hidden />
      <span>hot</span>
    </span>
  );
}

/** Storage vessel seen from the side. The contents rise and fall, and the surface moves while water is flowing. */
export function Vessel({ x, y, w, h, pct, color, health = 'ok', moving = true, round = 6, children }: { x: number; y: number; w: number; h: number; pct: number; color: string; health?: Health; moving?: boolean; round?: number; children?: ReactNode }) {
  const ref = useRef<SVGPathElement>(null);
  const o = useRef(0);
  const id = useId();
  const fill = (Math.max(0, Math.min(100, pct)) / 100) * h;
  const top = y + h - fill;
  useMotion((dt) => {
    o.current = (o.current + dt * 14) % 40;
    ref.current?.setAttribute('transform', `translate(${o.current.toFixed(2)} 0)`);
  }, moving && fill > 4);
  let wave = `M${x - 40} ${top + 3}`;
  for (let i = x - 40; i < x + w + 20; i += 20) wave += ' q5 -4 10 0 t10 0';
  return (
    <g>
      <clipPath id={id}>
        <rect x={x} y={y} width={w} height={h} rx={round} />
      </clipPath>
      <rect x={x} y={y} width={w} height={h} rx={round} fill="var(--panel-2)" />
      <g clipPath={`url(#${id})`}>
        <path ref={ref} d={`${wave} V${y + h} H${x - 40} Z`} fill={color} opacity={0.62} />
      </g>
      <rect x={x} y={y} width={w} height={h} rx={round} fill="none" stroke={STROKE[health]} strokeWidth={2.4} />
      {children}
    </g>
  );
}

/** Horizontal mark on a vessel where a control action happens. */
export function LevelMark({ x, w, y, h, pct, label }: { x: number; w: number; y: number; h: number; pct: number; label: string }) {
  const ly = y + h - (h * pct) / 100;
  return (
    <g aria-hidden>
      <path d={`M${x} ${ly} H${x + w}`} stroke="var(--signal)" strokeWidth={1.4} strokeDasharray="4 3" />
      <text x={x + w + 5} y={ly + 4} className="tag-l">
        {label}
      </text>
    </g>
  );
}

/** Plain equipment block with a name and a few live lines. */
export function Block({ x, y, w, h, title, lines = [], health = 'ok', manual }: { x: number; y: number; w: number; h: number; title: string; lines?: string[]; health?: Health; manual?: boolean }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={5} fill={FILL[health]} stroke={STROKE[health]} strokeWidth={health === 'crit' || health === 'warn' ? 2.6 : 1.8} />
      <text x={x + 10} y={y + 19} className="lbl">
        {title}
      </text>
      {lines.map((l, i) => (
        <text key={i} x={x + 10} y={y + 36 + i * 15} className="val">
          {l}
        </text>
      ))}
      {manual && <ManualTag x={x + w - 4} y={y + 4} />}
    </g>
  );
}

/** Controller box: dotted signals run to and from it. */
export function Controller({ x, y, w = 150, name, text }: { x: number; y: number; w?: number; name: string; text: string }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={46} rx={4} fill="var(--panel)" stroke="var(--signal)" strokeWidth={2} />
      <text x={x + 10} y={y + 19} className="lbl">
        {name}
      </text>
      <text x={x + 10} y={y + 36} className="val">
        {text}
      </text>
    </g>
  );
}

/** Drops falling from a leak. */
export function Drip({ x, y, h = 26, color = '#e3a32b' }: { x: number; y: number; h?: number; color?: string }) {
  return (
    <g aria-hidden>
      <Rain x={x} y={y} h={h} color={color} />
      <Rain x={x + 6} y={y + 4} h={h} color={color} />
    </g>
  );
}
