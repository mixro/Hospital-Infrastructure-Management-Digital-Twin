import type { Call, Lift, LiftModel, LiftState } from '@/engine/subsystems/lifts';
import { LIFTS } from '@/seed/subsystemAssets';
import { Arrow, Diagram, Hit, Spin, type Health } from '../schematic/symbols';
import { useRef } from 'react';
import { useGlide } from '../schematic/anim';
import type { DiagramProps } from '../system/SystemPage';

export const FLOOR_LABEL: Record<number, string> = { [-1]: 'B1', 0: 'L0', 1: 'L1', 2: 'L2', 3: 'L3', 4: 'L4' };
export const LIFT_TEXT: Record<LiftState, string> = { IDLE: 'waiting', RUNNING: 'moving', DOORS: 'doors open', RECALL: 'recalled', FAULT: 'FAULT', MAINTENANCE: 'maintenance', NO_POWER: 'no supply' };
const HEALTH: Record<LiftState, Health> = { IDLE: 'ok', RUNNING: 'ok', DOORS: 'ok', RECALL: 'warn', FAULT: 'crit', MAINTENANCE: 'off', NO_POWER: 'warn' };
const LINE: Record<Health, string> = { ok: 'var(--eq-line)', off: 'var(--faint)', warn: '#e3a32b', crit: '#ef5350' };
const LIT = '#5b9dff';

const FLOORS = [4, 3, 2, 1, 0, -1];
const ROW = 70;
const TOP = 104;
const SHAFT = 104;
/** Y of the floor slab a car stands on. */
const slab = (f: number) => TOP + (4 - f) * ROW + ROW - 6;

const GROUPS = [
  { kind: 'passenger', label: 'PASSENGER LIFTS', x: 60, serves: [0, 1, 2, 3, 4] },
  { kind: 'bed', label: 'BED LIFTS', x: 520, serves: FLOORS },
  { kind: 'service', label: 'SERVICE LIFT', x: 864, serves: FLOORS },
] as const;
const LANDING = 96;

function Person({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`} fill="var(--ink)" opacity={0.75} aria-hidden>
      <circle cy={-19} r={3.6} />
      <path d="M-4 -14 h8 v8 h-2 v6 h-4 v-6 h-2 Z" />
    </g>
  );
}

function Landing({ x, floor, calls }: { x: number; floor: number; calls: Call[] }) {
  const up = calls.some((c) => c.dir === 'up');
  const down = calls.some((c) => c.dir === 'down');
  const y = slab(floor);
  return (
    <g>
      <path d={`M${x} ${y} h${LANDING - 6}`} stroke="var(--eq-line)" strokeWidth={2} />
      {calls.slice(0, 4).map((c, i) => (
        <Person key={c.id} x={x + 12 + i * 13} y={y - 1} />
      ))}
      <rect x={x + LANDING - 28} y={y - 46} width={18} height={34} rx={4} fill="var(--panel-2)" stroke="var(--eq-line)" strokeWidth={1.2} />
      {floor < 4 && <path d={`M${x + LANDING - 24} ${y - 32} l5 -8 l5 8 Z`} fill={up ? LIT : 'var(--line-2)'} />}
      {floor > -1 && <path d={`M${x + LANDING - 24} ${y - 26} l5 8 l5 -8 Z`} fill={down ? LIT : 'var(--line-2)'} />}
    </g>
  );
}

function Shaft({ l, x, sel, onSelect }: { l: Lift; x: number; sel: string; onSelect: (id: string) => void }) {
  const spec = LIFTS.find((s) => s.id === l.id)!;
  const min = Math.min(...spec.serves);
  const h = HEALTH[l.st];
  const line = LINE[h];
  const top = TOP - 6;
  const bottom = slab(min) + 4;
  const mid = x + 38;
  // Counterweight: as heavy as the car and half its load, so the motor only lifts the difference.
  const cwTop = slab(4) - 50;
  const cwPerFloor = (bottom - 60 - cwTop) / (4 - min);
  const car = useRef<SVGGElement>(null);
  const weight = useRef<SVGGElement>(null);
  const ropes = useRef<SVGPathElement>(null);
  const doors = useRef<(SVGRectElement | null)[]>([]);
  useGlide([l.pos, l.doorPos], ([pos, door]) => {
    const carY = slab(4) + (4 - pos) * ROW;
    const cwY = cwTop + (pos - min) * cwPerFloor;
    const half = 27 * (1 - door * 0.86);
    car.current?.setAttribute('transform', `translate(0 ${carY.toFixed(2)})`);
    weight.current?.setAttribute('transform', `translate(0 ${cwY.toFixed(2)})`);
    ropes.current?.setAttribute('d', `M${mid} ${top - 10} V${(carY - 52).toFixed(2)} M${x + 81} ${top - 10} V${cwY.toFixed(2)}`);
    for (const r of doors.current) r?.setAttribute('width', half.toFixed(2));
    doors.current[1]?.setAttribute('x', (mid + 27 - half).toFixed(2));
  });
  return (
    <Hit label={`${l.id}, ${LIFT_TEXT[l.st]}, floor ${FLOOR_LABEL[l.floor]}`} selected={sel === l.id} onClick={() => onSelect(l.id)} box={[x - 4, 34, SHAFT - 2, bottom - 28]}>
      <text x={x + 46} y={50} textAnchor="middle" className="lbl">
        {l.id}
      </text>
      <text x={x + 46} y={64} textAnchor="middle" className="val" style={h === 'ok' || h === 'off' ? undefined : { fill: line, fontWeight: 700 }}>
        {LIFT_TEXT[l.st]}
      </text>
      <rect x={x} y={top} width={92} height={bottom - top} fill="var(--panel-2)" stroke="var(--line-2)" strokeWidth={1.4} />
      {spec.serves.map((f) => (
        <path key={f} d={`M${x} ${slab(f)} h6 M${x + 86} ${slab(f)} h6`} stroke="var(--eq-line)" strokeWidth={2} />
      ))}
      {/* ropes over the drive wheel */}
      <path ref={ropes} stroke="var(--eq-line)" strokeWidth={1.4} />
      <circle cx={mid + 21} cy={top - 12} r={13} fill="var(--panel)" stroke={line} strokeWidth={2} />
      <Spin x={mid + 21} y={top - 12} speed={Math.abs(l.v) * 1.6}>
        <path d={`M${mid + 21 - 11} ${top - 12} h22 M${mid + 21} ${top - 23} v22`} stroke={line} strokeWidth={2} />
      </Spin>
      <g ref={weight}>
        <rect x={x + 76} y={0} width={11} height={42} rx={1.5} fill="var(--eq-line)" />
      </g>
      {l.target !== null && <path d={`M${x + 70} ${slab(l.target) - 24} l-6 -5 v10 Z`} fill={LIT} />}
      <g ref={car}>
        <rect x={mid - 29} y={-52} width={58} height={50} rx={2} fill="var(--panel)" stroke={line} strokeWidth={2.6} />
        {Array.from({ length: Math.min(3, Math.ceil(l.people / 2)) }, (_, i) => (
          <Person key={i} x={mid - 14 + i * 14} y={-4} />
        ))}
        {/* doors slide apart */}
        <rect ref={(r) => void (doors.current[0] = r)} x={mid - 27} y={-50} height={46} fill="var(--eq-on)" stroke={line} strokeWidth={1.2} opacity={0.94} />
        <rect ref={(r) => void (doors.current[1] = r)} y={-50} height={46} fill="var(--eq-on)" stroke={line} strokeWidth={1.2} opacity={0.94} />
        {l.dir !== 'none' && <Arrow x={mid} y={-27} dir={l.dir === 'up' ? 'u' : 'd'} color={LIT} />}
        {l.st === 'FAULT' && (
          <text x={mid} y={-20} textAnchor="middle" className="lbl blink" style={{ fill: '#ef5350', fontSize: 22 }}>
            !
          </text>
        )}
      </g>
    </Hit>
  );
}

export default function LiftDiagram({ m, home, sel, onSelect }: DiagramProps & { m: LiftModel; home: number | null }) {
  return (
    <Diagram w={1110} h={560} minW={800} label="Lift shafts with cars, counterweights and landing calls">
      {FLOORS.map((f) => (
        <g key={f}>
          <text x={16} y={slab(f) - 18} className="lbl">
            {FLOOR_LABEL[f]}
          </text>
          <path d={`M16 ${slab(f)} H1090`} stroke="var(--line)" strokeDasharray="3 6" />
        </g>
      ))}
      {home !== null && (
        <g>
          <rect x={8} y={slab(home) - 58} width={1092} height={60} fill="#e3a32b" opacity={0.14} />
          <text x={60} y={slab(-1) - 22} className="lbl" style={{ fill: '#e3a32b' }}>
            RECALL FLOOR IS {FLOOR_LABEL[home]} (SIMULATED DRILL)
          </text>
        </g>
      )}
      {GROUPS.map((g) => (
        <g key={g.kind}>
          <text x={g.x} y={22} className="val">
            {g.label}
          </text>
          {g.serves.map((f) => (
            <Landing key={f} x={g.x} floor={f} calls={m.calls.filter((c) => c.group === g.kind && c.floor === f)} />
          ))}
          {LIFTS.filter((s) => s.kind === g.kind).map((s, i) => (
            <Shaft key={s.id} l={m.lifts.find((q) => q.id === s.id)!} x={g.x + LANDING + i * SHAFT} sel={sel} onSelect={onSelect} />
          ))}
        </g>
      ))}
      <Hit label="Lift group controller" selected={sel === 'LGC-1'} onClick={() => onSelect('LGC-1')} box={[60, 518, 300, 36]}>
        <rect x={62} y={520} width={296} height={32} rx={4} fill="var(--panel)" stroke="var(--signal)" strokeWidth={2} />
        <text x={72} y={541} className="lbl">
          LGC-1 <tspan className="val">sends the nearest car · {m.calls.length} waiting</tspan>
        </text>
      </Hit>
      <text x={1094} y={541} textAnchor="end" className="val">
        SIMULATED · blue arrow: landing call or next stop
      </text>
    </Diagram>
  );
}
