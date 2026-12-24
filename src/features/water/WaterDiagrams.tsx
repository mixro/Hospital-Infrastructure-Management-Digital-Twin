import type { ControlBank } from '@/engine/controls';
import type { WaterState } from '@/engine/subsystems/water';
import type { Machine } from '@/engine/subsystems/util';
import { fmtNum } from '@/lib/format';
import { HWS_CTL, WATER, WATER_CTL } from '@/seed/subsystemAssets';
import { Arrow, Block, Controller, Diagram, Drip, Flow, Hit, LevelMark, Pump, Signal, Tag, Valve, Vessel, tempColor, type Health } from '../schematic/symbols';
import type { DiagramProps } from '../system/SystemPage';

type Props = DiagramProps & { s: WaterState; ctl: ControlBank };
const pumpHealth = (p: Machine): Health => (p.failed ? 'crit' : p.running ? 'ok' : 'off');
const HINT = 'SIMULATED · click equipment to operate it, or a reading to trace it';

function PumpUnit({ p, x, y, speed, note, ...r }: { p: Machine; x: number; y: number; speed?: number; note?: string; ctl: ControlBank; dir?: 'r' | 'l' } & Pick<DiagramProps, 'sel' | 'onSelect'>) {
  return (
    <Hit label={p.id} selected={r.sel === p.id} onClick={() => r.onSelect(p.id)} box={[x - 44, y - 25, 88, 66]}>
      <Pump x={x} y={y} dir={r.dir} speed={p.running ? (speed ?? 0.8) : 0} health={pumpHealth(p)} manual={r.ctl.overridden(p.id).length > 0} />
      <text x={x} y={y + 35} textAnchor="middle" className="val">
        {p.id}
        {note && p.running ? ` ${note}` : ''}
      </text>
    </Hit>
  );
}

/** Cold water: from the street to storage, up to the roof, and down to every floor. */
export function ColdWaterDiagram({ s, ctl, sel, onSelect, point, onPoint }: Props) {
  const [tk1, tk2] = s.tanks;
  const c1 = tempColor(tk1.tempC - 6);
  const c2 = tempColor(tk2.tempC - 6);
  const tag = (id: string) => ({ onClick: () => onPoint(id), selected: point === id });
  const W = (k: string) => `${WATER_CTL}.${k}`;
  const inFlow = s.mainsFlow / 45;
  const tf = s.transferM3h / 50;
  const total = s.zones.reduce((n, z) => n + z.flowM3h, 0);
  const df = s.headerBar > 0.3 && tk2.levelPct > 0.5 ? Math.min(1, total / 45) : 0;
  const [tp1, tp2] = s.transfer.items;
  const [bp1, bp2] = s.booster.items;
  const lvl = (p: number): Health => (p < 20 ? 'crit' : p < 40 || p > 97 ? 'warn' : 'ok');
  const FY = (i: number) => 236 + i * 60;
  const order = ['WZ-L4', 'WZ-L3', 'WZ-L2', 'WZ-L1', 'WZ-L0', 'WZ-B1'];
  let left = total;
  return (
    <Diagram w={1200} h={600} label="Cold water diagram">
      <rect x={440} y={12} width={560} height={186} rx={8} fill="none" stroke="var(--line)" strokeDasharray="5 5" />
      <text x={452} y={30} className="val">ROOF</text>
      <rect x={14} y={300} width={632} height={262} rx={8} fill="none" stroke="var(--line)" strokeDasharray="5 5" />
      <text x={26} y={318} className="val">WATER PLANT ROOM (B1)</text>

      <Flow d="M20 440 H190" color={c1} speed={inFlow} />
      <Flow d="M400 500 V430 H512 V475" color={c1} speed={tp1.running ? tf : 0} />
      <Flow d="M400 500 V520 H512 V475" color={c1} speed={tp2.running ? tf : 0} />
      <Flow d="M356 500 H400" color={c1} speed={tf} />
      <Flow d="M512 475 H540" color={c1} speed={tf} />
      <Flow d="M628 475 H672 V48 H560 V66" color={c1} speed={tf} />
      <Arrow x={100} y={440} dir="r" />
      <Arrow x={672} y={300} dir="u" />

      <Flow d="M740 158 V80 H870 V120" color={c2} speed={bp1.running ? df : 0} />
      <Flow d="M740 158 H870 V120" color={c2} speed={bp2.running ? df : 0} />
      <Flow d="M630 158 H740" color={c2} speed={df} />
      <Flow d={`M870 120 H1000 V${FY(5)}`} color={c2} speed={df} />
      <Arrow x={1000} y={206} dir="d" />

      {/* Signals of the water controller */}
      <Signal d="M280 262 V342" />
      <Signal d="M330 262 V290 H470 V404" />
      <Signal d="M330 216 V180 H474" />
      <Signal d="M360 238 H420 V24 H800 V54" />

      <Hit label="Mains connection" selected={sel === 'WM-1'} onClick={() => onSelect('WM-1')} box={[20, 384, 150, 92]}>
        <Valve x={120} y={440} pos={ctl.out('WM-1.valve').pos} health={s.mainsAvail ? 'ok' : 'crit'} manual={ctl.out('WM-1.valve').mode === 'manual'} />
        <circle cx={58} cy={440} r={15} fill="var(--panel)" stroke={s.mainsAvail ? 'var(--eq-line)' : '#ef5350'} strokeWidth={2.2} />
        <text x={58} y={445} textAnchor="middle" className="lbl">M</text>
        <text x={26} y={402} className="lbl">WM-1</text>
        {!s.mainsAvail && <text x={26} y={418} className="val" style={{ fill: '#ef5350', fontWeight: 700 }}>NO SUPPLY</text>}
      </Hit>
      <Hit label={`Ground tank ${fmtNum(tk1.levelPct)}%`} selected={sel === 'TK-1'} onClick={() => onSelect('TK-1')} box={[186, 344, 174, 200]}>
        <Vessel x={192} y={350} w={162} h={168} pct={tk1.levelPct} color={c1} health={lvl(tk1.levelPct)} moving={inFlow > 0.01 || tf > 0.01}>
          <text x={273} y={420} textAnchor="middle" className="lbl" style={{ fontSize: 24 }}>{fmtNum(tk1.levelPct)}%</text>
          <text x={273} y={440} textAnchor="middle" className="val" style={{ fill: 'var(--ink)' }}>{fmtNum((tk1.levelPct / 100) * 500)} of 500 m³</text>
        </Vessel>
        <text x={273} y={536} textAnchor="middle" className="lbl">TK-1 ground tank</text>
      </Hit>
      <PumpUnit p={tp1} x={470} y={430} ctl={ctl} sel={sel} onSelect={onSelect} />
      <PumpUnit p={tp2} x={470} y={520} ctl={ctl} sel={sel} onSelect={onSelect} />
      <Hit label="Filtration and UV treatment" selected={sel === 'UV-1'} onClick={() => onSelect('UV-1')} box={[530, 444, 104, 62]}>
        <Block x={536} y={450} w={92} h={50} title="UV-1" lines={['UV, filter']} />
      </Hit>
      <Hit label={`Roof tank ${fmtNum(tk2.levelPct)}%`} selected={sel === 'TK-2'} onClick={() => onSelect('TK-2')} box={[470, 60, 164, 134]}>
        <Vessel x={476} y={66} w={150} h={104} pct={tk2.levelPct} color={c2} health={lvl(tk2.levelPct)} moving={tf > 0.01 || df > 0.01}>
          <text x={551} y={114} textAnchor="middle" className="lbl" style={{ fontSize: 22 }}>{fmtNum(tk2.levelPct)}%</text>
          <text x={551} y={132} textAnchor="middle" className="val" style={{ fill: 'var(--ink)' }}>{fmtNum((tk2.levelPct / 100) * 120)} of 120 m³</text>
        </Vessel>
        <text x={551} y={187} textAnchor="middle" className="lbl">TK-2 roof tank</text>
      </Hit>
      <LevelMark x={476} w={150} y={66} h={104} pct={ctl.sp(W('fill_off'))} label="stop" />
      <LevelMark x={476} w={150} y={66} h={104} pct={ctl.sp(W('fill_on'))} label="fill" />
      <PumpUnit p={bp1} x={800} y={80} speed={ctl.out('BP-1.speed').pos / 100} note={`${fmtNum(ctl.out('BP-1.speed').pos)}%`} ctl={ctl} sel={sel} onSelect={onSelect} />
      <PumpUnit p={bp2} x={800} y={158} speed={ctl.out('BP-2.speed').pos / 100} note={`${fmtNum(ctl.out('BP-2.speed').pos)}%`} ctl={ctl} sel={sel} onSelect={onSelect} />

      {order.map((id, i) => {
        const z = s.zones.find((x) => x.id === id)!;
        const y = FY(i);
        const h: Health = z.pressureBar < 1.2 ? 'crit' : z.pressureBar < 2 || z.leak ? 'warn' : 'ok';
        const v = left / 45;
        left -= z.flowM3h;
        return (
          <g key={id}>
            <Flow d={`M1000 ${y} H1040`} color={c2} speed={df > 0 && v > 0 ? Math.min(1, z.flowM3h / 9 + 0.1) : 0} width={5} />
            <Hit label={`${WATER.zones.find((x) => x.id === id)!.name} water zone`} selected={sel === id} onClick={() => onSelect(id)} box={[1036, y - 27, 158, 56]}>
              <Block x={1040} y={y - 23} w={150} h={48} title={WATER.zones.find((x) => x.id === id)!.name.replace('Plant, kitchen & laundry', 'Basement')} lines={[`${fmtNum(z.pressureBar, 1)} bar · ${fmtNum(z.flowM3h, 1)} m³/h`]} health={h} />
              {z.leak && <Drip x={1178} y={y + 8} />}
            </Hit>
          </g>
        );
      })}

      <Controller x={190} y={216} w={170} name="DDC-WTR" text={s.filling ? 'filling roof tank' : 'roof tank full enough'} />
      <Tag x={20} y={492} label="Mains inflow" value={fmtNum(s.mainsFlow, 1)} unit="m³/h" tone={s.mainsAvail ? undefined : 'crit'} w={112} {...tag('WM-1.flow')} />
      <Tag x={690} y={420} label="To roof" value={fmtNum(s.transferM3h, 1)} unit="m³/h" w={104} {...tag(W('transfer'))} />
      <Tag x={890} y={34} label="Booster pressure" value={fmtNum(s.headerBar, 2)} unit="bar" w={108} tone={s.headerBar < 1 ? 'crit' : s.headerBar < 1.8 ? 'warn' : undefined} {...tag(W('press'))} />
      <Tag x={890} y={76} label="Setpoint" value={fmtNum(ctl.sp(W('press_sp')), 1)} unit="bar" tone="sp" w={108} {...tag(W('press_sp'))} />
      <Tag x={690} y={478} label="Hospital demand" value={fmtNum(s.demandM3h, 1)} unit="m³/h" w={116} {...tag(W('demand'))} />
      <Tag x={20} y={40} label="Ground tank" value={fmtNum(tk1.tempC, 1)} unit="°C" w={104} tone={tk1.tempC > 20 ? 'warn' : undefined} {...tag('TK-1.temp')} />
      <Tag x={132} y={40} label="Roof tank" value={fmtNum(tk2.tempC, 1)} unit="°C" w={104} tone={tk2.tempC > 20 ? 'warn' : undefined} {...tag('TK-2.temp')} />
      <text x={20} y={30} className="val">Cold water must stay below 20 °C</text>
      <text x={20} y={588} className="val">{HINT}</text>
    </Diagram>
  );
}

/** Hot water: heated and stored hot, circulated all the time so that every tap runs hot quickly. */
export function HotWaterDiagram({ s, ctl, sel, onSelect, point, onPoint }: Props) {
  const H = (k: string) => `${HWS_CTL}.${k}`;
  const tag = (id: string) => ({ onClick: () => onPoint(id), selected: point === id });
  const cold = tempColor(s.tanks[1].tempC - 6);
  const hotC = (c: number) => tempColor(20 + (c - 30) * 0.7);
  const flow = hotC(s.hotFlowC);
  const ret = hotC(s.hotReturnC);
  const use = Math.min(1, s.hotM3h / 4);
  const circ = s.hotReturn.items.some((p) => p.running);
  const sp = ctl.sp(H('store_sp'));
  const CX = [300, 520];
  const floors = ['L4', 'L3', 'L2', 'L1', 'L0'];
  const [p1, p2] = s.hotReturn.items;
  return (
    <Diagram w={1200} h={600} label="Hot water diagram">
      <text x={20} y={24} className="val">PLANT ROOM (B1): two calorifiers share the load</text>
      <text x={900} y={24} className="val">FLOORS: taps and showers</text>
      {/* cold feed */}
      <Flow d="M20 440 H590" color={cold} speed={use} />
      {CX.map((x) => (
        <Flow key={x} d={`M${x + 60} 440 V400`} color={cold} speed={use} />
      ))}
      <Arrow x={120} y={440} dir="r" />
      {/* hot flow */}
      {CX.map((x) => (
        <Flow key={x} d={`M${x + 60} 130 V70`} color={flow} speed={circ ? Math.max(0.4, use) : use} />
      ))}
      <Flow d="M360 70 H860 V420" color={flow} speed={circ ? Math.max(0.4, use) : use} />
      <Arrow x={720} y={70} dir="r" />
      {floors.map((f, i) => {
        const y = 110 + i * 76;
        const tapC = circ ? (s.hotFlowC + s.hotReturnC) / 2 : s.hotReturnC;
        const low = tapC < 50;
        return (
          <g key={f}>
            <Flow d={`M860 ${y} H930`} color={flow} speed={circ ? 0.45 : use * 0.3} width={5} />
            <Flow d={`M1090 ${y} H1140`} color={ret} speed={circ ? 0.45 : 0} width={5} />
            <Block x={930} y={y - 26} w={160} h={52} title={f === 'L0' ? 'Ground floor' : `Floor ${f.slice(1)}`} lines={[`at taps ${fmtNum(tapC - i * 0.2, 0)} °C`]} health={low ? 'warn' : 'ok'} />
          </g>
        );
      })}
      {/* return */}
      <Flow d="M810 500 V462 H680 V500" color={ret} speed={p1.running ? 0.5 : 0} />
      <Flow d="M810 500 V545 H680 V500" color={ret} speed={p2.running ? 0.5 : 0} />
      <Flow d="M1140 110 V500 H810" color={ret} speed={circ ? 0.5 : 0} />
      <Flow d="M680 500 H620 V440 H586" color={ret} speed={circ ? 0.5 : 0} />
      <Arrow x={1000} y={500} dir="l" />

      {s.calorifiers.map((k, i) => {
        const x = CX[i];
        const h: Health = k.fault || k.tempC < 50 ? 'crit' : k.tempC < 57 || k.tempC > 70 ? 'warn' : 'ok';
        const on = k.kw / 90;
        return (
          <Hit key={k.id} label={`${k.id} ${fmtNum(k.tempC)} degrees`} selected={sel === k.id} onClick={() => onSelect(k.id)} box={[x - 6, 122, 134, 292]}>
            <Vessel x={x} y={130} w={120} h={270} pct={100} color={hotC(k.tempC)} health={h} round={34} moving={false} />
            <text x={x + 60} y={196} textAnchor="middle" className="lbl">{k.id}</text>
            <text x={x + 60} y={236} textAnchor="middle" className="lbl" style={{ fontSize: 26 }}>{fmtNum(k.tempC, 1)}</text>
            <text x={x + 60} y={254} textAnchor="middle" className="val" style={{ fill: 'var(--ink)' }}>°C stored</text>
            <path d={`M${x + 14} 312 H${x + 100} q10 0 10 9 t-10 9 H${x + 14} M${x + 14} 330 H${x + 100} q10 0 10 9 t-10 9 H${x + 14}`} fill="none" stroke="var(--panel)" strokeWidth={8} />
            <path d={`M${x + 14} 312 H${x + 100} q10 0 10 9 t-10 9 H${x + 14} M${x + 14} 330 H${x + 100} q10 0 10 9 t-10 9 H${x + 14}`} fill="none" stroke={k.fault ? '#ef5350' : `color-mix(in srgb, #ff7a3c ${Math.round(on * 100)}%, var(--faint))`} strokeWidth={4.5} className={on > 0.02 ? 'heat' : undefined} />
            <text x={x + 60} y={378} textAnchor="middle" className="val" style={{ fill: k.fault ? '#ef5350' : 'var(--ink)', fontWeight: k.fault ? 700 : 400 }}>{k.fault ? 'HEATER FAULT' : `${fmtNum(k.kw)} kW`}</text>
            {ctl.out(`${k.id}.heater`).mode === 'manual' && <text x={x + 60} y={176} textAnchor="middle" className="val" style={{ fill: '#b48cf2', fontWeight: 700 }}>MANUAL</text>}
          </Hit>
        );
      })}
      <PumpUnit p={p1} x={744} y={462} dir="l" speed={0.6} ctl={ctl} sel={sel} onSelect={onSelect} />
      <PumpUnit p={p2} x={744} y={545} dir="l" speed={0.6} ctl={ctl} sel={sel} onSelect={onSelect} />

      <Signal d="M194 163 H300" />
      <Signal d="M194 176 H240 V322 H300" />
      <Hit label="Hot water controller" selected={sel === HWS_CTL} onClick={() => onSelect(HWS_CTL)} box={[14, 134, 186, 60]}>
        <Controller x={20} y={140} w={174} name="DDC-HWS" text={`setpoint ${fmtNum(sp)} °C`} />
      </Hit>
      <Tag x={440} y={24} label="Hot water flow" value={fmtNum(s.hotFlowC, 1)} unit="°C" w={112} tone={s.hotFlowC < 50 ? 'crit' : s.hotFlowC < 57 ? 'warn' : undefined} {...tag(H('flow_t'))} />
      <Tag x={900} y={512} label="Hot water return" value={fmtNum(s.hotReturnC, 1)} unit="°C" w={120} tone={s.hotReturnC < 45 ? 'crit' : s.hotReturnC < 50 ? 'warn' : undefined} {...tag(H('return_t'))} />
      <Tag x={1030} y={512} label="Hot water use" value={fmtNum(s.hotM3h, 1)} unit="m³/h" w={112} {...tag(H('use'))} />
      <Tag x={20} y={456} label="Cold feed" value={fmtNum(s.tanks[1].tempC, 1)} unit="°C" w={96} {...tag('TK-2.temp')} />
      <text x={20} y={240} className="val">Store at 60 °C or more.</text>
      <text x={20} y={257} className="val">Return at 50 °C or more.</text>
      <text x={20} y={274} className="val">In between, bacteria die.</text>
      <text x={20} y={291} className="val">At 20 to 45 °C they grow.</text>
      <text x={20} y={588} className="val">{HINT}</text>
    </Diagram>
  );
}

/** Basement drainage: waste that cannot run out by gravity collects in a sump and is pumped to the sewer. */
export function DrainageDiagram({ s, ctl, sel, onSelect, point, onPoint }: Props) {
  const tag = (id: string) => ({ onClick: () => onPoint(id), selected: point === id });
  const brown = '#8a7350';
  const [p1, p2] = s.sewage.items;
  const out = [p1, p2].filter((p) => p.running).length;
  const h: Health = s.sumpPct > 95 ? 'crit' : s.sumpPct > 80 ? 'warn' : 'ok';
  const on = ctl.sp('SUMP-1.on');
  const off = ctl.sp('SUMP-1.off');
  return (
    <Diagram w={1200} h={470} label="Drainage diagram">
      <path d="M0 96 H1200" stroke="var(--line-2)" strokeWidth={3} />
      <text x={20} y={86} className="val">STREET LEVEL</text>
      <text x={20} y={118} className="val">BASEMENT</text>
      {['Kitchen', 'Laundry', 'Plant rooms'].map((n, i) => (
        <g key={n}>
          <Flow d={`M${90 + i * 120} 190 V260`} color={brown} speed={0.25 + s.sumpInM3h / 14} width={7} />
          <Block x={40 + i * 120} y={146} w={104} h={44} title={n} lines={['']} />
        </g>
      ))}
      <Flow d="M90 260 H470 V290" color={brown} speed={0.3 + s.sumpInM3h / 14} width={8} />
      <Arrow x={410} y={260} dir="r" />
      <Hit label={`Sewage sump ${fmtNum(s.sumpPct)}%`} selected={sel === 'SUMP-1'} onClick={() => onSelect('SUMP-1')} box={[424, 284, 252, 160]}>
        <Vessel x={430} y={290} w={240} h={130} pct={s.sumpPct} color={brown} health={h} round={4}>
          <text x={550} y={340} textAnchor="middle" className="lbl" style={{ fontSize: 24 }}>{fmtNum(s.sumpPct)}%</text>
        </Vessel>
        <text x={550} y={438} textAnchor="middle" className="lbl">SUMP-1</text>
      </Hit>
      <LevelMark x={430} w={240} y={290} h={130} pct={80} label="both pumps + alarm" />
      <LevelMark x={430} w={240} y={290} h={130} pct={on} label="start" />
      <LevelMark x={430} w={240} y={290} h={130} pct={off} label="stop" />
      <Flow d="M820 408 V230 H1000 V200" color={brown} speed={p1.running ? 0.8 : 0} width={7} />
      <Flow d="M820 408 V340 H1000 V200" color={brown} speed={p2.running ? 0.8 : 0} width={7} />
      <Flow d="M670 408 H820" color={brown} speed={out ? 0.8 : 0} width={7} />
      <Flow d="M1000 200 V60 H1180" color={brown} speed={out ? 0.8 : 0} width={7} />
      <Arrow x={1100} y={60} dir="r" />
      <text x={1090} y={40} textAnchor="middle" className="val">to city sewer</text>
      <PumpUnit p={p1} x={880} y={230} ctl={ctl} sel={sel} onSelect={onSelect} />
      <PumpUnit p={p2} x={880} y={340} ctl={ctl} sel={sel} onSelect={onSelect} />
      <Signal d="M660 180 V290" />
      <Signal d="M750 160 H880 V206" />
      <Controller x={600} y={136} w={150} name="DDC-WTR" text={out ? `${out} pump${out > 1 ? 's' : ''} on` : 'waiting for level'} />
      <Tag x={1040} y={180} label="Sump level" value={fmtNum(s.sumpPct)} unit="%" tone={h === 'ok' ? undefined : h === 'crit' ? 'crit' : 'warn'} {...tag('SUMP-1.level')} />
      <Tag x={1040} y={226} label="Inflow" value={fmtNum(s.sumpInM3h, 1)} unit="m³/h" {...tag('SUMP-1.inflow')} />
      <text x={20} y={458} className="val">{HINT}</text>
    </Diagram>
  );
}
