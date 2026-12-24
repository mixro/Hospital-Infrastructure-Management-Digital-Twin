import type { HvacState } from '@/engine/subsystems/hvac';
import type { ControlBank } from '@/engine/controls';
import { fmtNum } from '@/lib/format';
import { AHUS, PLANT_ID } from '@/seed/subsystemAssets';
import { Arrow, ChillerSymbol, Diagram, Flow, Hit, Pump, Tag, TowerSymbol, Valve, tempColor, type Health } from '../schematic/symbols';

const PY = [180, 270, 360];
const TY = [66, 300];
const CY = [66, 316];
const LY = (i: number) => 66 + i * 72;

/** Chilled water plant: heat moves right to left, from the air handling units to the cooling towers. */
export default function PlantDiagram({ s, ctl, sel, onSelect, point, onPoint }: { s: HvacState; ctl: ControlBank; sel: string; onSelect: (id: string) => void; point: string; onPoint: (id: string) => void }) {
  const cold = tempColor(s.chwsC);
  const ret = tempColor(s.chwrC);
  const cw = tempColor(s.cwsC);
  const hot = tempColor(s.cwrC);
  const f = s.chwFlow / 60;
  const anyCw = s.cwFlow > 0;
  const cwv = anyCw ? 0.35 + s.cwFlow / 250 : 0;
  const man = (id: string) => ctl.overridden(id).length > 0;
  const live = s.chillers.filter((c) => c.running).length;
  // Water goes through a chiller's barrels while it is called, or through the lead one when only pumps run.
  const through = s.chillers.map((c, i) => (live ? c.mode === 'RUNNING' || c.mode === 'STARTING' : i === 0));
  const chHealth = (m: string): Health => (m === 'TRIPPED' ? 'crit' : m === 'NO_POWER' ? 'warn' : m === 'OFF' ? 'off' : 'ok');
  const P = (k: string) => `${PLANT_ID}.${k}`;
  const tag = (k: string) => ({ onClick: () => onPoint(P(k)), selected: point === P(k) });
  return (
    <Diagram w={1200} h={600} label="Chilled water plant diagram">
      <text x={20} y={20} className="val">ROOF: cooling towers</text>
      <text x={262} y={20} className="val">PLANT ROOM (B1): pumps and chillers</text>
      <text x={860} y={20} className="val">FLOORS: air handling units</text>

      {/* Condenser water: hot to the towers */}
      <Flow d="M385 98 H365 V38" color={hot} speed={through[0] ? cwv : 0} />
      <Flow d="M385 348 H365 V38" color={hot} speed={through[1] ? cwv : 0} />
      <Flow d="M365 38 H14 V276 H85 V300" color={hot} speed={cwv} />
      <Flow d="M85 38 V66" color={hot} speed={cwv} />
      {/* cooled water back to the chillers */}
      <Flow d="M85 162 V190 H225" color={cw} speed={cwv} />
      <Flow d="M85 396 V424 H225 V180" color={cw} speed={cwv} />
      {s.cwPumps.map((p, i) => (
        <Flow key={p.id} d={`M225 ${PY[i]} H335`} color={cw} speed={p.running ? 0.7 : 0} />
      ))}
      <Flow d={`M335 360 V132`} color={cw} speed={cwv} />
      <Flow d="M335 132 H385" color={cw} speed={through[0] ? cwv : 0} />
      <Flow d="M335 382 H385" color={cw} speed={through[1] ? cwv : 0} />
      <Flow d="M335 360 V382" color={cw} speed={through[1] ? cwv : 0} />
      <Arrow x={190} y={38} dir="l" />
      <Arrow x={165} y={190} dir="r" />
      <Arrow x={165} y={424} dir="r" />

      {/* Chilled water supply */}
      <Flow d="M575 149 H606 V524" color={cold} speed={through[0] ? f : 0} />
      <Flow d="M575 399 H606 V524" color={cold} speed={through[1] ? f : 0} />
      <Flow d="M606 524 H816 V66" color={cold} speed={f} />
      <Arrow x={700} y={524} dir="r" />
      <Arrow x={816} y={496} dir="u" />
      {/* Loads */}
      {AHUS.map((a, i) => {
        const st = s.ahus.find((x) => x.id === a.id)!;
        const y = LY(i);
        const v = (st.clgPct / 100) * Math.min(1, f * 1.8);
        const h: Health = st.fault || (!st.running && !st.scheduledOff) ? 'crit' : !st.running ? 'off' : 'ok';
        return (
          <g key={a.id}>
            <Flow d={`M816 ${y} H930`} color={cold} speed={v} width={5} />
            <Flow d={`M1100 ${y} H1160`} color={ret} speed={v} width={5} />
            <Hit label={a.name} selected={sel === a.id} onClick={() => onSelect(a.id)} box={[846, y - 38, 262, 64]}>
              <Valve x={872} y={y} pos={st.clgPct} manual={ctl.out(`${a.id}.clg_valve`).mode === 'manual'} health={st.devS > 60 ? 'warn' : 'ok'} />
              <rect x={930} y={y - 24} width={170} height={48} rx={5} fill={h === 'off' ? 'var(--panel-2)' : 'var(--eq-on)'} stroke={h === 'crit' ? '#ef5350' : h === 'off' ? 'var(--faint)' : 'var(--eq-line)'} strokeWidth={h === 'crit' ? 2.6 : 1.8} />
              <text x={940} y={y - 6} className="lbl">{a.id}</text>
              <text x={940} y={y + 13} className="val">
                {st.running ? `valve ${fmtNum(st.clgPct)}% · ${fmtNum(st.coilKw)} kW` : st.scheduledOff ? 'off by schedule' : 'STOPPED'}
              </text>
            </Hit>
          </g>
        );
      })}
      {/* Chilled water return */}
      <Flow d="M1160 66 V566 H756 V180" color={ret} speed={f} />
      <Arrow x={980} y={566} dir="l" />
      <Arrow x={756} y={500} dir="u" />
      {s.pumps.map((p, i) => (
        <Flow key={p.id} d={`M756 ${PY[i]} H640`} color={ret} speed={p.running ? p.speedPct / 100 : 0} />
      ))}
      <Flow d="M640 360 V115" color={ret} speed={f} />
      <Flow d="M640 115 H575" color={ret} speed={through[0] ? f : 0} />
      <Flow d="M640 360 V365 H575" color={ret} speed={through[1] ? f : 0} />

      {/* Equipment */}
      {s.towers.map((x, i) => (
        <Hit key={x.id} label={`${x.id} cooling tower`} selected={sel === x.id} onClick={() => onSelect(x.id)} box={[18, TY[i] - 14, 194, 118]}>
          <TowerSymbol x={20} y={TY[i]} speed={x.speedPct / 100} wet={anyCw} health={x.fault ? 'crit' : x.running ? 'ok' : 'off'} manual={man(x.id)} hot={hot} cold={cw} />
          <text x={154} y={TY[i] + 34} className="lbl">{x.id}</text>
          <text x={154} y={TY[i] + 52} className="val">{x.fault ? 'FAULT' : `fan ${fmtNum(x.speedPct)}%`}</text>
        </Hit>
      ))}
      {s.cwPumps.map((p, i) => (
        <Hit key={p.id} label={p.id} selected={sel === p.id} onClick={() => onSelect(p.id)} box={[238, PY[i] - 25, 84, 66]}>
          <Pump x={280} y={PY[i]} speed={p.running ? 0.8 : 0} health={p.failed ? 'crit' : p.running ? 'ok' : 'off'} manual={man(p.id)} />
          <text x={280} y={PY[i] + 35} textAnchor="middle" className="val">{p.id}</text>
        </Hit>
      ))}
      {s.chillers.map((c, i) => (
        <Hit key={c.id} label={`${c.id} chiller`} selected={sel === c.id} onClick={() => onSelect(c.id)} box={[379, CY[i] - 20, 202, 162]}>
          <ChillerSymbol x={385} y={CY[i]} health={chHealth(c.mode)} load={c.running ? Math.max(0.05, c.loadPct / 100) : 0} hot={hot} cold={cold} />
          <text x={480} y={CY[i] + 46} textAnchor="middle" className="val" style={{ fill: 'var(--ink)' }}>condenser</text>
          <text x={480} y={CY[i] + 88} textAnchor="middle" className="val" style={{ fill: 'var(--ink)' }}>evaporator</text>
          <text x={468} y={CY[i] + 4} className="val" style={{ fill: 'var(--ink)' }}>{c.id}</text>
          <text x={480} y={CY[i] + 118} textAnchor="middle" className="val" style={c.mode === 'TRIPPED' ? { fill: '#ef5350', fontWeight: 700 } : { fill: 'var(--ink)' }}>
            {c.fault ? `TRIPPED` : c.mode === 'RUNNING' ? `load ${fmtNum(c.loadPct)}% · ${fmtNum(c.kw)} kW` : c.mode === 'STARTING' ? 'starting: proving flow' : c.mode === 'NO_POWER' ? 'no power' : 'standby'}
          </text>
          {man(c.id) && <text x={480} y={CY[i] + 134} textAnchor="middle" className="val" style={{ fill: '#b48cf2', fontWeight: 700 }}>MANUAL</text>}
        </Hit>
      ))}
      {s.pumps.map((p, i) => (
        <Hit key={p.id} label={p.id} selected={sel === p.id} onClick={() => onSelect(p.id)} box={[655, PY[i] - 25, 86, 66]}>
          <Pump x={698} y={PY[i]} dir="l" speed={p.speedPct / 100} health={p.failed ? 'crit' : p.running ? 'ok' : 'off'} manual={man(p.id)} />
          <text x={698} y={PY[i] + 35} textAnchor="middle" className="val">
            {p.id}
            {p.running ? ` ${fmtNum(p.speedPct)}%` : ''}
          </text>
        </Hit>
      ))}

      {/* Sensors */}
      <Tag x={204} y={46} label="To towers" value={fmtNum(s.cwrC, 1)} unit="°C" {...tag('cwr')} />
      <Tag x={110} y={436} label="To chillers" value={fmtNum(s.cwsC, 1)} unit="°C" tone={s.cwsC > 38 ? 'crit' : s.cwsC > 33 ? 'warn' : undefined} {...tag('cws')} />
      <Tag x={626} y={474} label="CHW supply" value={fmtNum(s.chwsC, 1)} unit="°C" tone={s.chwsC > 12 ? 'crit' : s.chwsC > 9 ? 'warn' : undefined} {...tag('chws')} w={96} />
      <Tag x={860} y={536} label="CHW return" value={fmtNum(s.chwrC, 1)} unit="°C" {...tag('chwr')} w={96} />
      <Tag x={1010} y={536} label="Flow" value={fmtNum(s.chwFlow, 1)} unit="L/s" {...tag('flow')} />
      <Tag x={860} y={478} label="Loop pressure" value={fmtNum(s.chwDpKpa)} unit="kPa" {...tag('dp')} w={104} />
      <Tag x={20} y={500} label="Outdoor air" value={fmtNum(s.ambientC, 1)} unit="°C" {...tag('oat')} />
      <Tag x={122} y={500} label="Outdoor RH" value={fmtNum(s.ambientRh)} unit="%" {...tag('oarh')} />
      <Tag x={330} y={500} label="Cooling load" value={fmtNum(s.loadKw)} unit="kW" {...tag('load')} w={96} />
      <Tag x={436} y={500} label="Plant power" value={fmtNum(s.plantKw)} unit="kW" {...tag('kw')} w={96} />
      <text x={20} y={584} className="val">SIMULATED · click equipment to operate it, or a reading to trace it</text>
    </Diagram>
  );
}
