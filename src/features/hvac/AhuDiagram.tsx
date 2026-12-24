import type { ControlBank } from '@/engine/controls';
import type { AhuState, HvacState } from '@/engine/subsystems/hvac';
import { zoneOut } from '@/engine/subsystems/hvac';
import { fmtNum } from '@/lib/format';
import type { AhuSpec } from '@/seed/subsystemAssets';
import { Air, Arrow, Coil, Damper, Diagram, FanSymbol, Filter, Flow, Signal, Tag, Valve, tempColor, type Health } from '../schematic/symbols';

const SY = 300;
const SH = 84;
const RY = 120;
const RH = 64;

/** One air handling unit: outdoor air in at the left, treated air to the rooms on the right. */
export default function AhuDiagram({ a, spec, s, ctl, point, onPoint }: { a: AhuState; spec: AhuSpec; s: HvacState; ctl: ControlBank; point: string; onPoint: (id: string) => void }) {
  const z = spec.zone;
  const man = (k: string) => ctl.out(`${a.id}.${k}`).mode === 'manual';
  const tag = (k: string) => ({ onClick: () => onPoint(`${a.id}.${k}`), selected: point === `${a.id}.${k}` });
  const oa = a.oaPct / 100;
  const v = (a.clgPct / 100) * Math.min(1, s.chwFlow / 25);
  const satSp = ctl.loops.get(`${a.id}.room`)!.out;
  const fanH: Health = a.fault ? 'crit' : a.running ? 'ok' : a.scheduledOff ? 'off' : 'warn';
  const out = zoneOut(a) && !a.scheduledOff;
  const dpLow = z.dpMinPa !== undefined && a.dpPa < z.dpMinPa && !a.scheduledOff;
  const duct = { fill: 'none', stroke: 'var(--eq-line)', strokeWidth: 2.4 } as const;
  return (
    <Diagram w={1200} h={560} label={`${spec.name} diagram`}>
      {/* Air */}
      <Air x1={20} x2={190} y={SY} h={SH} temp={s.ambientC} speed={a.q * oa} />
      <Air x1={190} x2={405} y={SY} h={SH} temp={a.mixedC} speed={a.q} />
      <Air x1={447} x2={535} y={SY} h={SH} temp={a.offCoilC} speed={a.q} />
      <Air x1={567} x2={900} y={SY} h={SH} temp={a.supplyC} speed={a.q} />
      <Air x1={900} x2={250} y={RY} h={RH} temp={a.returnC} speed={a.extractQ} />
      <Air x1={250} x2={20} y={RY} h={RH} temp={a.returnC} speed={a.extractQ * oa} />
      <Air x1={RY + RH / 2} x2={SY - SH / 2} y={220} h={60} temp={a.returnC} speed={a.extractQ * (1 - oa)} vertical />
      {/* Duct walls */}
      <path {...duct} d={`M20 ${SY - SH / 2} H190 V${RY + RH / 2} H20 M250 ${RY + RH / 2} V${SY - SH / 2} H900 M20 ${SY + SH / 2} H900 M20 ${RY - RH / 2} H900 M250 ${RY + RH / 2} H900`} />
      <text x={22} y={RY - RH / 2 - 8} className="val">exhaust to outside</text>
      <text x={22} y={SY - SH / 2 - 8} className="val">outdoor air in</text>
      <Arrow x={34} y={RY} dir="l" />
      <Arrow x={34} y={SY} dir="r" />
      <Arrow x={880} y={SY} dir="r" />
      <Arrow x={870} y={RY} dir="l" />

      {/* Dampers move together: more outdoor air means less recirculated air */}
      <Damper x={110} y={SY} h={SH} pos={a.oaPct} manual={man('oa_damper')} />
      <Damper x={110} y={RY} h={RH} pos={a.oaPct} />
      <Damper x={220} y={208} h={60} pos={a.running ? 100 - a.oaPct : 0} vertical />
      <Filter x={300} y={SY - SH / 2} w={30} h={SH} dirt={(a.filterR - 100) / 300} />
      <Coil x={405} y={SY - SH / 2} w={42} h={SH} color={tempColor(s.chwsC)} active={v * 1.6} />
      <Coil x={535} y={SY - SH / 2} w={32} h={SH} color="#d9694f" active={a.htgPct / 45} />
      <FanSymbol x={660} y={SY} r={36} speed={a.fanPct / 100} health={fanH} manual={man('fan') || man('fan_en')} />
      <FanSymbol x={600} y={RY} r={27} speed={a.extractPct / 100} health={a.running ? 'ok' : a.scheduledOff ? 'off' : 'warn'} manual={man('extract')} />
      <text x={300} y={SY - SH / 2 - 8} className="val">filter</text>
      <text x={386} y={SY - SH / 2 - 8} className="val">cooling coil</text>
      <text x={526} y={SY - SH / 2 - 8} className="val">reheat</text>
      <text x={616} y={SY - SH / 2 - 8} className="val">supply fan</text>
      <text x={556} y={RY - RH / 2 - 8} className="val">extract fan</text>

      {/* Chilled water to the coil */}
      <Flow d="M300 516 H416 V342" color={tempColor(s.chwsC)} speed={v} width={6} />
      <Flow d="M436 342 V540 H300" color={tempColor(s.chwrC)} speed={v} width={6} />
      <Arrow x={350} y={516} dir="r" />
      <Arrow x={350} y={540} dir="l" />
      <Valve x={416} y={450} pos={a.clgPct} vertical={false} manual={man('clg_valve')} health={a.devS > 60 ? 'warn' : 'ok'} />
      <text x={204} y={521} className="val">chilled water</text>
      <text x={204} y={545} className="val">return</text>

      {/* Control signals */}
      <Signal d="M796 392 V470" on={a.running} />
      <Signal d="M640 490 H470 V430 H428" on={a.running} />
      <Signal d="M552 392 V480 H640" on={a.running} />
      <Signal d="M662 392 V470" on={a.running} />
      <Signal d="M1010 392 V490 H840" on={a.running} />
      <rect x={640} y={470} width={200} height={50} rx={5} fill="var(--panel)" stroke="var(--signal)" strokeWidth={2} />
      <text x={740} y={491} textAnchor="middle" className="lbl">DDC-{a.id}</text>
      <text x={740} y={509} textAnchor="middle" className="val">
        controller · {ctl.overridden(a.id).length ? `${ctl.overridden(a.id).length} in manual` : 'all in auto'}
      </text>

      {/* Sensors */}
      <Tag x={22} y={354} label="Outdoor" value={fmtNum(s.ambientC, 1)} unit="°C" onClick={() => onPoint('CHW-PLANT.oat')} selected={point === 'CHW-PLANT.oat'} w={80} />
      <Tag x={108} y={354} label="Fresh air" value={fmtNum(a.oaPct)} unit="%" {...tag('oa_damper')} w={74} />
      <Tag x={196} y={354} label="Mixed air" value={fmtNum(a.mixedC, 1)} unit="°C" {...tag('mixed')} w={80} />
      <Tag x={284} y={354} label="Filter ΔP" value={fmtNum(a.filterPa)} unit="Pa" tone={a.filterPa > 320 ? 'crit' : a.filterPa > 250 ? 'warn' : undefined} {...tag('filter')} w={84} />
      <Tag x={452} y={432} label="Valve" value={fmtNum(a.clgPct)} unit="%" tone={a.devS > 60 ? 'warn' : undefined} {...tag('clg_fb')} w={72} />
      <Tag x={508} y={354} label="Reheat" value={fmtNum(a.htgPct)} unit="%" {...tag('reheat')} w={76} />
      <Tag x={622} y={354} label="Fan speed" value={fmtNum(a.fanPct)} unit="%" {...tag('fan')} w={82} />
      <Tag x={750} y={354} label={`Supply (aim ${fmtNum(satSp, 1)})`} value={fmtNum(a.supplyC, 1)} unit="°C" {...tag('supply')} w={122} />
      <Tag x={716} y={196} label="Duct pressure" value={fmtNum(a.staticPa)} unit="Pa" {...tag('static')} w={96} />
      <Tag x={820} y={196} label="Air flow" value={fmtNum(a.flow, 1)} unit="m³/s" {...tag('airflow')} w={76} />
      <Tag x={640} y={166} label="Extract" value={fmtNum(a.extractPct)} unit="%" {...tag('extract')} w={70} />
      <Tag x={300} y={166} label="Return air" value={fmtNum(a.returnC, 1)} unit="°C" {...tag('return')} w={84} />

      {/* Room */}
      <rect x={900} y={70} width={280} height={280} rx={4} fill={tempColor(a.roomC)} fillOpacity={0.12} stroke={dpLow ? '#ef5350' : out ? '#e3a32b' : 'var(--eq-line)'} strokeWidth={dpLow || out ? 3.4 : 2.4} />
      <path d={`M900 ${RY - RH / 2 + 2} V${RY + RH / 2 - 2} M900 ${SY - SH / 2 + 2} V${SY + SH / 2 - 2}`} stroke="var(--panel)" strokeWidth={5} />
      <text x={1040} y={98} textAnchor="middle" className="lbl">{z.name}</text>
      <text x={1040} y={158} textAnchor="middle" style={{ fontFamily: 'var(--font-display)', fontSize: 50, fontWeight: 600, fill: out ? '#e3a32b' : 'var(--ink)' }}>
        {fmtNum(a.roomSensorC, 1)}°
      </text>
      <text x={1040} y={180} textAnchor="middle" className="val">setpoint {fmtNum(ctl.sp(`${a.id}.room_sp`), 1)} °C</text>
      <Tag x={944} y={194} label="Humidity" value={fmtNum(a.rh)} unit="%" {...tag('rh')} tone={a.rh > z.rhBand[1] || a.rh < z.rhBand[0] ? 'warn' : undefined} w={84} />
      {z.dpMinPa !== undefined ? (
        <>
          <Tag x={1048} y={194} label="Pressure" value={fmtNum(a.dpPa, 1)} unit="Pa" tone={dpLow ? 'crit' : undefined} {...tag('dp')} w={92} />
          {/* Door gap: shows which way air leaks */}
          <path d="M1120 350 H1162" stroke="var(--panel)" strokeWidth={6} />
          <path d="M1120 350 L1154 326" stroke="var(--eq-line)" strokeWidth={3} />
          {Math.abs(a.dpPa) > 1 && <Arrow x={1141} y={352} dir={a.dpPa > 0 ? 'd' : 'u'} color={a.dpPa > 0 ? 'var(--ink)' : '#ef5350'} />}
          <text x={1040} y={262} textAnchor="middle" className="val" style={dpLow ? { fill: '#ef5350', fontWeight: 700 } : undefined}>
            {a.dpPa > 1 ? 'air leaks out: room protected' : a.dpPa < -1 ? 'corridor air is drawn IN' : 'no pressure protection'}
          </text>
        </>
      ) : (
        <text x={1040} y={262} textAnchor="middle" className="val">pressure not controlled</text>
      )}
      <Bed x={985} y={290} />
      <Tag x={950} y={354} label="Room sensor" value={fmtNum(a.roomSensorC, 1)} unit="°C" tone={out ? 'warn' : undefined} {...tag('room')} w={118} />
      <text x={20} y={30} className="val">
        {a.running ? 'RUNNING' : a.scheduledOff ? 'OFF BY SCHEDULE' : a.fault ? a.fault.toUpperCase() : 'STOPPED'} · SIMULATED · click a reading to trace it
      </text>
    </Diagram>
  );
}

function Bed({ x, y }: { x: number; y: number }) {
  return (
    <g stroke="var(--mute)" fill="none" strokeWidth={2.4} strokeLinejoin="round" aria-hidden>
      <path d={`M${x} ${y} V${y + 40} M${x} ${y + 28} H${x + 104} V${y + 40} M${x + 104} ${y + 28} V${y + 16} H${x + 34}`} />
      <rect x={x + 5} y={y + 14} width={24} height={11} rx={4} />
    </g>
  );
}
