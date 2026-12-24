import type { GasState } from '@/engine/subsystems/gas';
import type { Machine } from '@/engine/subsystems/util';
import { fmtNum } from '@/lib/format';
import { GAS_LIMITS, GAS_ZONES, GASES_IN, type GasKind } from '@/seed/subsystemAssets';
import { Arrow, Block, Diagram, FanSymbol, Flow, Hit, LevelMark, Pump, Tag, Vessel, type Health } from '../schematic/symbols';
import type { DiagramProps } from '../system/SystemPage';

type Props = DiagramProps & { s: GasState };
const HINT = 'SIMULATED · click equipment for its details, or a reading to trace it';
export const GAS_TINT: Record<GasKind, string> = { O2: '#a5b4bb', AIR: '#7f929d', VAC: '#b39f55', SA7: '#7d8fb5', N2O: '#5f83c4' };

export const gasHealth = (v: number, g: GasKind): Health => (v < GAS_LIMITS[g].lo ? 'crit' : v > GAS_LIMITS[g].hi ? 'warn' : 'ok');

/** Area panel with the pressure of one or two gases, as nurses see it on the ward wall. */
function ZonePanel({ s, id, gases, x, y, w = 236, sel, onSelect, onPoint, point }: Props & { id: string; gases: GasKind[]; x: number; y: number; w?: number }) {
  const z = s.zones.find((q) => q.id === id)!;
  const spec = GAS_ZONES.find((q) => q.id === id)!;
  const shown = gases.filter((g) => GASES_IN(id).includes(g));
  const bad = shown.some((g) => gasHealth(z[g], g) === 'crit');
  return (
    <g>
      <Hit label={`${spec.name} area panel`} selected={sel === id} onClick={() => onSelect(id)} box={[x - 4, y - 4, w + 8, 66]}>
        <rect x={x} y={y} width={w} height={58} rx={5} fill={bad ? 'color-mix(in srgb, #ef5350 28%, var(--panel-2))' : 'var(--eq-on)'} stroke={bad ? '#ef5350' : 'var(--eq-line)'} strokeWidth={bad ? 2.6 : 1.8} />
        <text x={x + 10} y={y + 18} className="lbl">
          {spec.name}
        </text>
      </Hit>
      {shown.map((g, i) => {
        const L = GAS_LIMITS[g];
        const cw = (w - 16) / shown.length;
        const bx = x + 10 + i * cw;
        const k = Math.min(1, z[g] / (L.hi * 1.15));
        const h = gasHealth(z[g], g);
        return (
          <g key={g} className="eq" role="button" tabIndex={0} aria-label={`${g} ${fmtNum(z[g])} ${L.unit}`} onClick={() => onPoint(`${id}.${g.toLowerCase()}`)} onKeyDown={(e) => e.key === 'Enter' && onPoint(`${id}.${g.toLowerCase()}`)}>
            <text x={bx} y={y + 38} className="val" style={{ fill: h === 'crit' ? '#ef5350' : 'var(--ink)', fontWeight: point === `${id}.${g.toLowerCase()}` ? 700 : 400 }}>
              {shown.length > 1 ? `${g === 'SA7' ? 'tools' : 'air'} ` : ''}
              {fmtNum(z[g])} kPa
            </text>
            <rect x={bx} y={y + 45} width={cw - 8} height={6} rx={3} fill="var(--line)" />
            <rect x={bx} y={y + 45} width={(cw - 8) * k} height={6} rx={3} fill={h === 'crit' ? '#ef5350' : h === 'warn' ? '#e3a32b' : 'var(--eq-line)'} />
            <path d={`M${bx + ((cw - 8) * L.lo) / (L.hi * 1.15)} ${y + 42} v12`} stroke="var(--ink)" strokeWidth={1.4} />
          </g>
        );
      })}
    </g>
  );
}

/** A bank of cylinders. Their colour drains as they empty. */
function Bank({ x, y, pct, color, label, active }: { x: number; y: number; pct: number; color: string; label: string; active: boolean }) {
  return (
    <g>
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          <rect x={x + i * 26 + 7} y={y - 9} width={8} height={9} fill="var(--eq-line)" />
          <Vessel x={x + i * 26} y={y} w={22} h={74} pct={pct} color={color} health={pct < 10 ? 'warn' : 'ok'} round={9} moving={false} />
        </g>
      ))}
      <path d={`M${x + 11} ${y - 13} H${x + 115}`} stroke="var(--eq-line)" strokeWidth={3} />
      <text x={x + 63} y={y + 92} textAnchor="middle" className="val" style={active ? { fill: 'var(--ink)', fontWeight: 700 } : undefined}>
        {label} {fmtNum(pct)}%{active ? ' · in use' : ''}
      </text>
    </g>
  );
}

export function OxygenDiagram(p: Props) {
  const { s, sel, onSelect, point, onPoint } = p;
  const tag = (id: string) => ({ onClick: () => onPoint(id), selected: point === id });
  const c = GAS_TINT.O2;
  const n = GAS_TINT.N2O;
  const f = 0.25 + s.o2FlowLmin / 3000;
  const vie = s.source === 'VIE';
  const any = vie || s.bankA > 1 || s.bankB > 1;
  const zy = (i: number) => 40 + i * 74;
  return (
    <Diagram w={1200} h={600} label="Oxygen and nitrous oxide supply">
      <text x={20} y={22} className="val">OUTDOORS: liquid oxygen at −180 °C</text>
      <text x={400} y={22} className="val">GAS PLANT ROOM (B1)</text>
      <text x={930} y={22} className="val">AREAS</text>
      <Flow d="M150 200 H196" color={c} speed={vie ? f : 0} />
      <Flow d="M300 110 H700 V180" color={c} speed={vie ? f : 0} />
      <Flow d="M520 256 H640 V215 H680" color={c} speed={s.source === 'BANK_A' ? f : 0} width={5} />
      <Flow d="M520 376 H640 V245 H680" color={c} speed={s.source === 'BANK_B' ? f : 0} width={5} />
      <Flow d="M740 230 H880 V69" color={c} speed={any ? f : 0} />
      <Flow d={`M880 230 V${zy(4) + 29}`} color={c} speed={any ? f : 0} />
      {GAS_ZONES.map((z, i) => (
        <Flow key={z.id} d={`M880 ${zy(i) + 29} H930`} color={c} speed={any ? 0.35 : 0} width={5} />
      ))}
      <Arrow x={810} y={230} dir="r" />

      <Hit label={`Liquid oxygen tank ${fmtNum(s.vieLevelPct)}%`} selected={sel === 'O2-VIE'} onClick={() => onSelect('O2-VIE')} box={[24, 40, 292, 240]}>
        <Vessel x={40} y={52} w={100} h={190} pct={s.vieLevelPct} color="#6ea8d8" health={s.vieLevelPct < 15 ? 'crit' : s.vieLevelPct < 30 ? 'warn' : 'ok'} round={34} moving={false}>
          <text x={90} y={150} textAnchor="middle" className="lbl" style={{ fontSize: 24 }}>
            {fmtNum(s.vieLevelPct)}%
          </text>
        </Vessel>
        <LevelMark x={40} w={100} y={52} h={190} pct={30} label="order" />
        <text x={90} y={262} textAnchor="middle" className="lbl">
          O2-VIE
        </text>
        {/* vaporiser: finned tubes that warm the liquid into gas */}
        {[0, 1, 2, 3, 4].map((i) => (
          <g key={i}>
            <rect x={196 + i * 21} y={90} width={16} height={130} rx={3} fill="var(--panel-2)" stroke="var(--eq-line)" strokeWidth={1.6} />
            <path d={`M${200 + i * 21} 100 h8 M${200 + i * 21} 118 h8 M${200 + i * 21} 136 h8 M${200 + i * 21} 154 h8 M${200 + i * 21} 172 h8 M${200 + i * 21} 190 h8 M${200 + i * 21} 208 h8`} stroke="var(--eq-line)" strokeWidth={1.4} />
          </g>
        ))}
        <text x={248} y={240} textAnchor="middle" className="val">
          vaporiser
        </text>
      </Hit>
      <Hit label="Reserve oxygen cylinders" selected={sel === 'O2-MAN'} onClick={() => onSelect('O2-MAN')} box={[374, 200, 168, 260]}>
        <Bank x={386} y={226} pct={s.bankA} color="#6ea8d8" label="Bank A" active={s.source === 'BANK_A'} />
        <Bank x={386} y={346} pct={s.bankB} color="#6ea8d8" label="Bank B" active={s.source === 'BANK_B'} />
      </Hit>
      <Block x={680} y={180} w={60} h={100} title="Auto" lines={['change', 'over']} />
      <circle cx={710} cy={262} r={9} fill={vie ? 'var(--eq-line)' : '#e3a32b'} />
      <Tag x={560} y={50} label="Oxygen use" value={fmtNum(s.o2FlowLmin)} unit="L/min" w={112} {...tag('O2-VIE.flow')} />
      <Tag x={400} y={50} label="Plant pressure" value={vie ? '10.2' : '0'} unit="bar" w={104} {...tag('O2-VIE.line')} />
      {GAS_ZONES.map((z, i) => (
        <ZonePanel key={z.id} {...p} id={z.id} gases={['O2']} x={930} y={zy(i)} />
      ))}

      <path d="M20 470 H1180" stroke="var(--line)" strokeDasharray="5 5" />
      <text x={20} y={490} className="val">NITROUS OXIDE: anaesthesia in theatres</text>
      <Hit label="Nitrous oxide manifold" selected={sel === 'N2O-MAN'} onClick={() => onSelect('N2O-MAN')} box={[374, 478, 372, 118]}>
        <Bank x={386} y={496} pct={s.n2o.banks[0]} color={n} label="Bank 1" active={s.n2o.active === 0} />
        <Bank x={600} y={496} pct={s.n2o.banks[1]} color={n} label="Bank 2" active={s.n2o.active === 1} />
      </Hit>
      <Flow d="M715 483 H800 V530 H930" color={n} speed={s.n2o.banks[s.n2o.active] > 1 ? 0.25 : 0} width={5} />
      <Flow d="M501 483 H611" color={n} speed={s.n2o.active === 0 ? 0.25 : 0} width={5} />
      <ZonePanel {...p} id="MGZ-THR" gases={['N2O']} x={930} y={500} />
      <text x={20} y={568} className="val">SIMULATED · click equipment for its details,</text>
      <text x={20} y={584} className="val">or a reading to trace it</text>
    </Diagram>
  );
}

function Compressor({ m, x, y, dir, sel, onSelect, label }: { m: Machine; x: number; y: number; dir?: 'r' | 'l'; label?: string } & Pick<Props, 'sel' | 'onSelect'>) {
  const h: Health = m.failed ? 'crit' : m.running ? 'ok' : 'off';
  return (
    <Hit label={`${m.id} ${m.failed ? 'failed' : m.running ? 'running' : 'waiting'}`} selected={sel === m.id} onClick={() => onSelect(m.id)} box={[x - 46, y - 32, 160, 66]}>
      <rect x={x + 6} y={y - 18} width={76} height={40} rx={5} fill={h === 'off' ? 'var(--panel-2)' : 'var(--eq-on)'} stroke={h === 'crit' ? '#ef5350' : 'var(--eq-line)'} strokeWidth={2} />
      <Pump x={x} y={y} r={24} speed={m.running ? 0.9 : 0} health={h} dir={dir} />
      <text x={x + 54} y={y + 7} textAnchor="middle" className="lbl">
        {label ?? m.id}
      </text>
      <text x={x + 92} y={y - 6} className="val" style={{ fill: m.failed ? '#ef5350' : undefined }}>
        {m.failed ? 'FAILED' : m.running ? 'on' : 'ready'}
      </text>
    </Hit>
  );
}

export function AirDiagram(p: Props) {
  const { s, sel, onSelect, point, onPoint } = p;
  const tag = (id: string) => ({ onClick: () => onPoint(id), selected: point === id });
  const c = GAS_TINT.AIR;
  const sa = GAS_TINT.SA7;
  const ac = s.compressors.items;
  const on = ac.filter((x) => x.running).length;
  const live = s.airReceiverBar > 1;
  const pct = (s.airReceiverBar / 11) * 100;
  const zy = (i: number) => 40 + i * 74;
  return (
    <Diagram w={1200} h={500} label="Medical air plant">
      <text x={20} y={22} className="val">CLEAN AIR INLET ON THE ROOF</text>
      <text x={930} y={22} className="val">AREAS</text>
      {ac.map((m, i) => {
        const y = 90 + i * 90;
        return (
          <g key={m.id}>
            <Flow d={`M30 60 V${y} H90`} color={c} speed={m.running ? 0.5 : 0} width={5} />
            <Flow d={`M186 ${y} H270 V180`} color={c} speed={m.running ? 0.6 : 0} width={5} />
          </g>
        );
      })}
      <Flow d="M270 180 H316" color={c} speed={on ? 0.4 + on * 0.2 : 0} />
      <Flow d="M420 180 H470" color={c} speed={on ? 0.4 + on * 0.2 : 0} />
      <Flow d="M610 180 H690" color={c} speed={live ? 0.4 : 0} />
      <Flow d="M690 180 V120 H716" color={c} speed={live ? 0.35 : 0} width={5} />
      <Flow d="M690 180 V390 H716" color={sa} speed={live ? 0.35 : 0} width={5} />
      <Flow d={`M820 120 H880 V${zy(4) + 29}`} color={c} speed={live ? 0.35 : 0} width={5} />
      <Flow d="M880 120 V69" color={c} speed={live ? 0.3 : 0} width={5} />
      {GAS_ZONES.map((z, i) => (
        <Flow key={z.id} d={`M880 ${zy(i) + 29} H930`} color={c} speed={live ? 0.3 : 0} width={5} />
      ))}
      <Flow d="M820 390 H850 V455 H930" color={sa} speed={live ? 0.3 : 0} width={5} />
      <Flow d="M540 400 V316" color={c} speed={s.airReserveOn ? 0.5 : 0} width={5} />
      {ac.map((m, i) => (
        <Compressor key={m.id} m={m} x={100} y={90 + i * 90} sel={sel} onSelect={onSelect} />
      ))}
      <Hit label="Dryer and filters" selected={sel === 'MA-1'} onClick={() => onSelect('MA-1')} box={[312, 126, 112, 112]}>
        <Block x={316} y={130} w={104} h={104} title="Dryers" lines={['two towers', 'take turns']} />
        <FanSymbol x={368} y={208} r={16} speed={on ? 0.6 : 0} health={on ? 'ok' : 'off'} />
      </Hit>
      <Hit label={`Air receiver ${fmtNum(s.airReceiverBar, 1)} bar`} selected={false} onClick={() => onPoint('MA-1.receiver')} box={[464, 36, 152, 300]}>
        <Vessel x={470} y={42} w={140} h={270} pct={pct} color={c} health={s.airReceiverBar < 5.5 ? 'crit' : s.airReceiverBar < 6.5 ? 'warn' : 'ok'} round={40} moving={on > 0}>
          <text x={540} y={170} textAnchor="middle" className="lbl" style={{ fontSize: 26 }}>
            {fmtNum(s.airReceiverBar, 1)}
          </text>
          <text x={540} y={190} textAnchor="middle" className="val" style={{ fill: 'var(--ink)' }}>
            bar in receiver
          </text>
        </Vessel>
      </Hit>
      <LevelMark x={470} w={140} y={42} h={270} pct={(10 / 11) * 100} label="stop 10" />
      <LevelMark x={470} w={140} y={42} h={270} pct={(8.5 / 11) * 100} label="1st 8.5" />
      <LevelMark x={470} w={140} y={42} h={270} pct={(7.5 / 11) * 100} label="3rd 7.5" />
      <Block x={716} y={94} w={104} h={52} title="4 bar" lines={['to breathe']} />
      <Block x={716} y={364} w={104} h={52} title="7 bar" lines={['for tools']} />
      <Hit label="Reserve air cylinders" selected={sel === 'AIR-MAN'} onClick={() => onSelect('AIR-MAN')} box={[296, 372, 330, 116]}>
        <Bank x={310} y={392} pct={s.airReservePct} color={c} label="Reserve" active={s.airReserveOn} />
        <path d="M425 379 H470 V400 H540" fill="none" stroke={s.airReserveOn ? c : 'var(--wire-dead)'} strokeWidth={5} />
        <text x={470} y={440} className="val">{s.airReserveOn ? 'supplying now' : 'opens below 5 bar'}</text>
      </Hit>
      {GAS_ZONES.map((z, i) => (
        <ZonePanel key={z.id} {...p} id={z.id} gases={['AIR']} x={930} y={zy(i)} />
      ))}
      <ZonePanel {...p} id="MGZ-THR" gases={['SA7']} x={930} y={430} />
      <Tag x={716} y={300} label="Receiver" value={fmtNum(s.airReceiverBar, 1)} unit="bar" w={96} {...tag('MA-1.receiver')} />
      <text x={20} y={488} className="val">{s.airPlantRunning ? 'SIMULATED DATA' : 'PLANT WITHOUT ELECTRICAL SUPPLY'}</text>
    </Diagram>
  );
}

export function VacuumDiagram(p: Props) {
  const { s, sel, onSelect } = p;
  const c = GAS_TINT.VAC;
  const vp = s.vacPumps.items;
  const on = vp.filter((x) => x.running).length;
  const live = s.vacReserveKpa > 5;
  const zy = (i: number) => 40 + i * 74;
  return (
    <Diagram w={1200} h={460} label="Medical vacuum plant">
      <text x={20} y={22} className="val">AREAS: suction at the bedside</text>
      <text x={400} y={22} className="val">GAS PLANT ROOM (B1)</text>
      {GAS_ZONES.map((z, i) => (
        <Flow key={z.id} d={`M264 ${zy(i) + 29} H320`} color={c} speed={live ? 0.35 : 0} width={5} />
      ))}
      <Flow d={`M320 ${zy(4) + 29} V217`} color={c} speed={live ? 0.35 : 0} />
      <Flow d="M320 69 V217 H400" color={c} speed={live ? 0.4 : 0} />
      <Arrow x={372} y={217} dir="r" />
      <Flow d="M540 217 H580" color={c} speed={on ? 0.5 : 0} />
      <Flow d="M704 217 H760" color={c} speed={on ? 0.5 : 0} />
      {vp.map((m, i) => {
        const y = 107 + i * 110;
        return (
          <g key={m.id}>
            <Flow d={`M760 217 V${y} H820`} color={c} speed={m.running ? 0.6 : 0} width={5} />
            <Flow d={`M930 ${y} H1080 V60`} color={c} speed={m.running ? 0.6 : 0} width={5} />
          </g>
        );
      })}
      <Arrow x={1080} y={66} dir="u" />
      <text x={1080} y={40} textAnchor="middle" className="val">exhaust above the roof</text>
      {GAS_ZONES.map((z, i) => (
        <ZonePanel key={z.id} {...p} id={z.id} gases={['VAC']} x={24} y={zy(i)} />
      ))}
      <Hit label={`Vacuum reservoir ${fmtNum(s.vacReserveKpa)} kPa`} selected={sel === 'VAC-1'} onClick={() => onSelect('VAC-1')} box={[398, 68, 144, 300]}>
        <Vessel x={400} y={72} w={140} h={270} pct={(s.vacReserveKpa / 95) * 100} color={c} health={s.vacReserveKpa < 45 ? 'crit' : s.vacReserveKpa < 50 ? 'warn' : 'ok'} round={40} moving={on > 0}>
          <text x={470} y={196} textAnchor="middle" className="lbl" style={{ fontSize: 26 }}>
            {fmtNum(s.vacReserveKpa)}
          </text>
          <text x={470} y={216} textAnchor="middle" className="val" style={{ fill: 'var(--ink)' }}>
            kPa of vacuum
          </text>
        </Vessel>
        <text x={470} y={360} textAnchor="middle" className="lbl">VAC-1 reservoir</text>
      </Hit>
      <LevelMark x={400} w={140} y={72} h={270} pct={(80 / 95) * 100} label="stop 80" />
      <LevelMark x={400} w={140} y={72} h={270} pct={(66 / 95) * 100} label="1st 66" />
      <LevelMark x={400} w={140} y={72} h={270} pct={(56 / 95) * 100} label="3rd 56" />
      <Block x={580} y={180} w={124} h={74} title="Filters" lines={['stop bacteria', 'and fluids']} />
      {vp.map((m, i) => (
        <Compressor key={m.id} m={m} x={840} y={107 + i * 110} sel={sel} onSelect={onSelect} />
      ))}
      <text x={20} y={448} className="val">{HINT}</text>
    </Diagram>
  );
}
