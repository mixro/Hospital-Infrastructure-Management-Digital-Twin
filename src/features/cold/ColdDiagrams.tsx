import type { ControlBank } from '@/engine/controls';
import type { ColdModel, Fridge } from '@/engine/subsystems/cold';
import { fmtNum } from '@/lib/format';
import { COLD_CTL, FRIDGES, IT_ROOM, ITC_CTL } from '@/seed/services';
import { Air, Arrow, Coil, Controller, Damper, Diagram, FanSymbol, Flow, Hit, ManualTag, Signal, Tag, Valve, tempColor, type Health } from '../schematic/symbols';
import type { DiagramProps } from '../system/SystemPage';

type Props = DiagramProps & { m: ColdModel; ctl: ControlBank };

function Cabinet({ f, i, x, ctl, sel, onSelect, point, onPoint }: { f: Fridge; i: number; x: number } & Omit<Props, 'm'>) {
  const spec = FRIDGES[i];
  const bad = f.productC > spec.hi || f.productC < spec.lo;
  const warn = f.failed || f.airOutS > 150;
  const line = bad ? '#ef5350' : warn ? '#e3a32b' : 'var(--eq-line)';
  const y = 74;
  const H = 230;
  // Scale beside the cabinet: safe range in the middle third.
  const span = spec.hi - spec.lo;
  const sy = (c: number) => y + H - ((Math.max(spec.lo - span, Math.min(spec.hi + span, c)) - (spec.lo - span)) / (3 * span)) * H;
  const defrost = !!spec.defrost && f.defrostS >= 0;
  const inside = `color-mix(in srgb, ${tempColor(spec.sp < -10 ? 6 : f.airC + 5)} 30%, var(--panel-2))`;
  const manual = ctl.overridden(f.id).length > 0;
  const h: Health = f.failed ? 'crit' : f.running ? 'ok' : 'off';
  return (
    <g>
      <Hit label={`${spec.name}, contents ${fmtNum(f.productC, 1)} °C`} selected={sel === f.id} onClick={() => onSelect(f.id)} box={[x - 6, 26, 214, 398]}>
        <text x={x} y={44} className="lbl">
          {spec.name}
        </text>
        <text x={x} y={61} className="val">
          {f.id} · safe {spec.lo} to {spec.hi} °C
        </text>
        <rect x={x} y={y} width={140} height={H} rx={6} fill={inside} stroke={line} strokeWidth={3} />
        {[0, 1, 2, 3].map((s) => (
          <g key={s}>
            <path d={`M${x + 10} ${y + 62 + s * 48} h120`} stroke="var(--eq-line)" strokeWidth={2} />
            {[0, 1, 2, 3, 4].map((b) => (
              <rect key={b} x={x + 15 + b * 23} y={y + 38 + s * 48} width={16} height={22} rx={2} fill={bad ? '#a34b48' : 'var(--eq-line)'} opacity={0.75} />
            ))}
          </g>
        ))}
        <g>
          <path d={`M${x + 12} ${y + 12} h116`} stroke={defrost ? '#e0774f' : f.running ? '#5fa4dc' : 'var(--wire-dead)'} strokeWidth={8} strokeDasharray="6 3" />
          <text x={x + 70} y={y + 32} textAnchor="middle" className="tag-l">
            {defrost ? 'melting ice' : f.running ? 'cooling' : 'resting'}
          </text>
        </g>
        {/* door, hinged on the right */}
        <g className="glide" style={{ transform: `translate(${x + 138}px, ${y}px) scaleX(${(-1 + 1.32 * f.door).toFixed(2)})` }}>
          <rect width={138} height={H} rx={5} fill="var(--eq-on)" opacity={f.door > 0.5 ? 0.85 : 0.13} stroke="var(--eq-line)" strokeWidth={1.6} />
        </g>
        <FanSymbol x={x + 38} y={y + H + 34} r={21} speed={f.running ? 0.8 : 0} health={h} />
        <text x={x + 68} y={y + H + 32} className="val" style={f.failed ? { fill: '#ef5350', fontWeight: 700 } : undefined}>
          {f.failed ? 'FAILED' : f.running ? 'running' : 'stopped'}
        </text>
        <text x={x + 68} y={y + H + 48} className="val">
          {f.door > 0.3 ? 'door open' : 'door closed'}
        </text>
        {manual && <ManualTag x={x + 60} y={y + H + 16} />}
      </Hit>
      {/* safe range and two pointers */}
      <rect x={x + 158} y={y} width={10} height={H} rx={2} fill="var(--panel-2)" stroke="var(--line-2)" />
      <rect x={x + 158} y={sy(spec.hi)} width={10} height={sy(spec.lo) - sy(spec.hi)} fill="var(--eq-line)" opacity={0.8} />
      <path d={`M${x + 170} ${sy(f.productC)} l11 -7 v14 Z`} fill={bad ? '#ef5350' : 'var(--ink)'} />
      <path d={`M${x + 156} ${sy(f.airC)} l-9 -5 v10 Z`} fill="#5fa4dc" />
      <Tag x={x} y={y + H + 66} w={90} label="Contents" value={fmtNum(f.productC, 1)} unit="°C" tone={bad ? 'crit' : undefined} onClick={() => onPoint(`${f.id}.product`)} selected={point === `${f.id}.product`} />
      <Tag x={x + 98} y={y + H + 66} w={90} label="Air" value={fmtNum(f.airC, 1)} unit="°C" onClick={() => onPoint(`${f.id}.air`)} selected={point === `${f.id}.air`} />
    </g>
  );
}

export function FridgeDiagram({ m, ...p }: Props) {
  return (
    <Diagram w={1200} h={520} minW={860} label="Medical fridges and freezers">
      <Signal d="M60 446 H1120 M600 446 V462" />
      {m.fridges.map((f, i) => (
        <g key={f.id}>
          <Signal d={`M${24 + i * 236 + 94} 408 V446`} />
          <Cabinet f={f} i={i} x={24 + i * 236} {...p} />
        </g>
      ))}
      <Controller x={450} y={462} w={300} name={`${COLD_CTL} cold store monitor`} text="records every store day and night" />
      <path d="M790 480 l-9 -5 v10 Z" fill="#5fa4dc" />
      <text x={798} y={484} className="val">air</text>
      <path d="M836 480 l11 -7 v14 Z" fill="var(--ink)" />
      <text x={854} y={484} className="val">contents · grey bar: safe range</text>
      <text x={24} y={504} className="val">SIMULATED · about 10 times faster than real life</text>
    </Diagram>
  );
}

export function ItRoomDiagram({ m, ctl, sel, onSelect, point, onPoint }: Props) {
  const r = m.room;
  const units = r.units.items;
  const flow = units.filter((u) => u.running).length;
  const cold = Math.max(12, r.tempC - (r.valvePct / 100) * 9);
  const W = (k: string) => `${IT_ROOM}.${k}`;
  const tag = (id: string) => ({ onClick: () => onPoint(id), selected: point === id });
  const hot: Health = r.tempC > 32 ? 'crit' : r.tempC > 27 ? 'warn' : 'ok';
  return (
    <Diagram w={1200} h={520} minW={800} label="IT server room cooling">
      <rect x={300} y={40} width={640} height={330} rx={6} fill="var(--panel-2)" stroke={hot === 'crit' ? '#ef5350' : hot === 'warn' ? '#e3a32b' : 'var(--eq-line)'} strokeWidth={3} />
      <text x={314} y={62} className="lbl">IT SERVER ROOM, LEVEL 4</text>
      {/* warm air returns above, cold air is pushed under the raised floor */}
      <Air x1={250} x2={930} y={96} h={34} temp={r.rackC} speed={flow * 0.45} />
      <Air x1={250} x2={930} y={345} h={34} temp={cold} speed={flow * 0.45} />
      {[0, 1, 2, 3, 4].map((i) => {
        const x = 380 + i * 106;
        return (
          <Hit key={i} label="Server rack" selected={sel === IT_ROOM} onClick={() => onSelect(IT_ROOM)} box={[x, 134, 70, 180]}>
            <rect x={x} y={134} width={70} height={180} rx={3} fill="var(--panel)" stroke="var(--eq-line)" strokeWidth={2} />
            {Array.from({ length: 9 }, (_, k) => (
              <g key={k}>
                <rect x={x + 6} y={142 + k * 19} width={58} height={14} rx={2} fill="var(--eq-on)" />
                <circle cx={x + 57} cy={149 + k * 19} r={2.6} fill={r.itKw > 8 ? '#4fb477' : 'var(--line-2)'} className={(i * 3 + k) % 4 === 0 && r.itKw > 8 ? 'blink' : undefined} />
              </g>
            ))}
            {flow > 0 && (
              <>
                <Arrow x={x + 35} y={326} dir="u" color="#5fa4dc" />
                <Arrow x={x + 35} y={122} dir="u" color={tempColor(r.rackC)} />
              </>
            )}
          </Hit>
        );
      })}
      {units.map((u, i) => {
        const x = 40 + i * 104;
        const h: Health = u.failed ? 'crit' : u.running ? 'ok' : 'off';
        return (
          <Hit key={u.id} label={`${u.id} ${u.failed ? 'failed' : u.running ? 'running' : 'waiting'}`} selected={sel === u.id} onClick={() => onSelect(u.id)} box={[x - 6, 70, 104, 322]}>
            <rect x={x} y={76} width={92} height={308} rx={5} fill="var(--panel)" stroke={h === 'crit' ? '#ef5350' : 'var(--eq-line)'} strokeWidth={2.4} />
            <text x={x + 46} y={98} textAnchor="middle" className="lbl">
              {u.id}
            </text>
            <Coil x={x + 14} y={116} w={64} h={92} color={tempColor(8)} active={u.running ? r.valvePct / 100 : 0} />
            <FanSymbol x={x + 46} y={258} r={30} speed={u.running ? 0.8 : 0} health={h} manual={ctl.overridden(u.id).length > 0} />
            <Damper x={x + 46} y={312} h={34} pos={u.running ? 100 : 0} vertical />
            <text x={x + 46} y={372} textAnchor="middle" className="val" style={u.failed ? { fill: '#ef5350', fontWeight: 700 } : undefined}>
              {u.failed ? 'FAILED' : u.running ? 'running' : 'standby'}
            </text>
          </Hit>
        );
      })}
      <Flow d="M20 440 H140 V384" color={tempColor(7)} speed={r.valvePct / 100} width={5} />
      <Hit label={`Cooling valve ${fmtNum(r.valvePct)}%`} selected={point === W('valve')} onClick={() => onPoint(W('valve'))} box={[62, 420, 44, 40]}>
        <Valve x={84} y={440} pos={r.valvePct} manual={ctl.overridden(IT_ROOM).length > 0} />
      </Hit>
      <text x={20} y={478} className="val">chilled water</text>
      <Tag x={950} y={140} w={130} label="Hot aisle" value={fmtNum(r.rackC, 1)} unit="°C" {...tag(W('rack'))} />
      <Tag x={950} y={196} w={130} label="Room" value={fmtNum(r.tempC, 1)} unit="°C" tone={hot === 'crit' ? 'crit' : hot === 'warn' ? 'warn' : undefined} {...tag(W('temp'))} />
      <Tag x={950} y={252} w={130} label="Setpoint" value={fmtNum(ctl.sp(W('sp')), 1)} unit="°C" tone="sp" {...tag(W('temp_sp'))} />
      <Tag x={950} y={308} w={130} label="Heat from servers" value={fmtNum(r.itKw, 1)} unit="kW" {...tag(W('load'))} />
      <Hit label="Room controller" selected={sel === IT_ROOM} onClick={() => onSelect(IT_ROOM)} box={[446, 414, 308, 54]}>
        <Controller x={450} y={418} w={300} name={`${ITC_CTL} room controller`} text={`cooling valve ${fmtNum(r.valvePct)}%`} />
      </Hit>
      <Signal d="M1015 344 V440 H750" />
      <Signal d="M450 440 H106" />
      <text x={450} y={500} className="val">SIMULATED · 18 kW of heat in a small room warms it within minutes</text>
    </Diagram>
  );
}
