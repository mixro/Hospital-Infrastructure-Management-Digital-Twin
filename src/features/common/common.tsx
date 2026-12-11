import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Subsystem } from '@/domain/types';
import { fmtTime } from '@/lib/format';
import { useTwin, useTwinStore } from '@/store/twinStore';
import { Empty, Pill, sevTone, toneHex, type Tone } from '@/ui';

/** Selected asset kept in the URL (?asset=ID) so links from alarms and 3D land on it. */
export function useSelectedAsset(fallback: string): [string, (id: string) => void] {
  const [p, setP] = useSearchParams();
  const id = p.get('asset') ?? fallback;
  return [
    id,
    (next) => {
      const q = new URLSearchParams(p);
      q.set('asset', next);
      setP(q, { replace: true });
    },
  ];
}

export function SubsystemAlarms({ subsystem, max = 12 }: { subsystem: Subsystem; max?: number }) {
  const { twin } = useTwin();
  const tz = useTwinStore((s) => s.tz);
  const list = twin.alarms.list.filter((a) => a.subsystem === subsystem).slice(0, max);
  if (!list.length) return <Empty>No alarms recorded for this subsystem.</Empty>;
  return (
    <ul className="space-y-1 text-[13px]">
      {list.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center gap-2 border-b border-line py-1 last:border-0">
          <Pill tone={a.state === 'cleared' ? 'off' : sevTone[a.severity]} live={a.state === 'active' && a.severity === 'critical'}>
            {a.state === 'cleared' ? 'cleared' : a.severity}
          </Pill>
          <span className="min-w-0 flex-1">
            <b className="font-mono text-[12px]">{a.assetId}</b> {a.title}
          </span>
          <span className="font-mono text-[11.5px] text-faint">{fmtTime(a.firstAt, tz)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Clickable equipment box for simple schematics. */
export function SBox({
  x,
  y,
  w,
  h,
  label,
  lines = [],
  tone,
  selected,
  onClick,
  children,
  rotor,
  running,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  lines?: string[];
  tone: Tone;
  selected?: boolean;
  onClick?: () => void;
  children?: ReactNode;
  /** Draws a fan or pump glyph in the corner that turns while the equipment runs. */
  rotor?: 'fan' | 'pump';
  running?: boolean;
}) {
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
      <rect className="ring" x={x} y={y} width={w} height={h} rx={4} fill="var(--panel-2)" stroke={selected ? undefined : toneHex[tone]} strokeWidth={2.5} />
      <text x={x + 8} y={y + 18} className="lbl">
        {label}
      </text>
      {lines.map((l, i) => (
        <text key={i} x={x + 8} y={y + 34 + i * 14} className="val">
          {l}
        </text>
      ))}
      {rotor && <Rotor x={x + w - 15} y={y + 15} kind={rotor} running={!!running} tone={tone} />}
      {children}
    </g>
  );
}

/** Small rotating fan or pump impeller glyph for schematics. */
export function Rotor({ x, y, kind, running, tone }: { x: number; y: number; kind: 'fan' | 'pump'; running: boolean; tone: Tone }) {
  const col = running ? toneHex[tone === 'off' ? 'ok' : tone] : 'var(--faint)';
  return (
    <g aria-hidden>
      <circle cx={x} cy={y} r={9} fill="none" stroke={col} strokeWidth={1.4} />
      <g className={running ? (kind === 'fan' ? 'spin' : 'spin-slow') : ''}>
        {kind === 'fan'
          ? [0, 120, 240].map((a) => <path key={a} d={`M${x} ${y} q 6 -2 6.5 -6.5 q -4 -0.5 -6.5 6.5`} fill={col} transform={`rotate(${a} ${x} ${y})`} />)
          : [0, 60, 120, 180, 240, 300].map((a) => <path key={a} d={`M${x} ${y} L${x + 6.5} ${y - 2.5}`} stroke={col} strokeWidth={1.6} transform={`rotate(${a} ${x} ${y})`} />)}
        <circle cx={x} cy={y} r={1.8} fill={col} />
      </g>
    </g>
  );
}

export function Pipe({ d, on, flow }: { d: string; on: boolean; flow?: boolean }) {
  return (
    <g>
      <path d={d} className={`wire ${on ? (flow ? 'flow' : 'live') : 'dead'}`} />
      {on && flow && <path d={d} className="flowfx" />}
    </g>
  );
}

export function Schematic({ w, h, children, label }: { w: number; h: number; children: ReactNode; label: string }) {
  return (
    <div className="overflow-x-auto">
      <svg className="sld block w-full min-w-[720px]" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label}>
        <text x={w - 10} y={h - 8} textAnchor="end" className="val" style={{ fill: '#5b9dff', fontWeight: 600 }}>
          SIMULATED DATA
        </text>
        {children}
      </svg>
    </div>
  );
}
