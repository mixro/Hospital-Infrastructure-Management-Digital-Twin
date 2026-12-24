import { useRef } from 'react';
import type { ControlBank } from '@/engine/controls';
import type { ElecState, GenState, UpsState } from '@/engine/electrical';
import type { TwinEngine } from '@/engine/engine';
import { fmtNum } from '@/lib/format';
import { useMotion } from '../schematic/anim';
import { Block, Diagram, FanSymbol, Flow, Hit, MANUAL, Spin, Tag, Vessel, type Health } from '../schematic/symbols';
import type { DiagramProps } from '../system/SystemPage';
import { ATS_STATE_LABEL, GEN_STATE_LABEL, UPS_MODE_LABEL, genLoadPct } from './elecView';

const BLUE = '#5b9dff';
const GRID = '#8d9ba1';
const AMBER = '#e3a32b';
const HINT = 'SIMULATED · click equipment to operate it, or a reading to trace it';

function Contact({ x, y, closed, label }: { x: number; y: number; closed: boolean; label: string }) {
  return (
    <g>
      <title>{`${label}: ${closed ? 'closed' : 'open'}`}</title>
      <rect x={x - 22} y={y - 14} width={44} height={28} rx={3} fill="var(--panel)" stroke="var(--eq-line)" strokeWidth={1.8} />
      <circle cx={x - 14} cy={y} r={3} fill="var(--ink)" />
      <circle cx={x + 14} cy={y} r={3} fill="var(--ink)" />
      <line x1={x - 14} y1={y} x2={x + 14} y2={y} stroke="var(--ink)" strokeWidth={3.2} strokeLinecap="round" className="arm" style={{ transform: `rotate(${closed ? 0 : -32}deg)`, transformOrigin: `${x - 14}px ${y}px` }} />
      <text x={x} y={y + 30} textAnchor="middle" className="val">
        {label}
      </text>
    </g>
  );
}

/** Six cylinders in a row; the pistons move while the engine turns. */
function Engine({ x, y, speed, health }: { x: number; y: number; speed: number; health: Health }) {
  const refs = useRef<(SVGRectElement | null)[]>([]);
  const a = useRef(0);
  useMotion((dt) => {
    a.current += dt * (3 + 11 * speed);
    refs.current.forEach((r, i) => r?.setAttribute('y', (y + 26 + 9 * Math.sin(a.current + (i * Math.PI * 2) / 3)).toFixed(1)));
  }, speed > 0.01);
  const line = health === 'crit' ? '#ef5350' : health === 'warn' ? AMBER : health === 'off' ? 'var(--faint)' : 'var(--eq-line)';
  return (
    <g>
      <rect x={x} y={y} width={200} height={104} rx={8} fill={health === 'off' ? 'var(--panel-2)' : 'var(--eq-on)'} stroke={line} strokeWidth={2.4} />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <g key={i}>
          <rect x={x + 14 + i * 30} y={y + 12} width={22} height={52} rx={2} fill="var(--panel)" stroke={line} strokeWidth={1.4} />
          <rect
            ref={(r) => {
              refs.current[i] = r;
            }}
            x={x + 16 + i * 30}
            y={y + 26}
            width={18}
            height={15}
            fill={line}
          />
        </g>
      ))}
      <path d={`M${x + 10} ${y + 82} H${x + 190}`} stroke={line} strokeWidth={5} strokeLinecap="round" />
    </g>
  );
}

function Exhaust({ x, y, on }: { x: number; y: number; on: boolean }) {
  const ref = useRef<SVGGElement>(null);
  const t = useRef(0);
  useMotion((dt) => {
    t.current = (t.current + dt * 0.7) % 1;
    [...(ref.current?.children ?? [])].forEach((c, i) => {
      const k = (t.current + i / 3) % 1;
      c.setAttribute('cy', (y - k * 34).toFixed(1));
      c.setAttribute('r', (3 + k * 7).toFixed(1));
      c.setAttribute('opacity', (0.5 * (1 - k)).toFixed(2));
    });
  }, on);
  return (
    <g aria-hidden>
      <path d={`M${x} ${y + 30} V${y}`} stroke="var(--eq-line)" strokeWidth={7} />
      {on && (
        <g ref={ref} fill="var(--mute)">
          <circle cx={x} cy={y} r={4} opacity={0} />
          <circle cx={x + 3} cy={y} r={4} opacity={0} />
          <circle cx={x - 2} cy={y} r={4} opacity={0} />
        </g>
      )}
    </g>
  );
}

const running = (g: GenState) => ['RAMPING', 'STABILISING', 'READY', 'COOLDOWN'].includes(g.st);

/** Standby generators from the fuel tank to the transfer switch. */
export function GeneratorDiagram({ twin, ctl, sel, onSelect, point, onPoint }: DiagramProps & { twin: TwinEngine; ctl: ControlBank }) {
  const s: ElecState = twin.elec.s;
  const tag = (id: string) => ({ onClick: () => onPoint(id), selected: point === id });
  const a = s.ats[0];
  const busLive = !!s.live['GEN-BUS'];
  const eLoad = (s.genKw ?? 0) / 700;
  const nLoad = a.pos === 'N' ? Math.min(1, (s.nodeKw['ATS-1'] ?? 0) / 700) : 0;
  const out = Math.min(1, (s.nodeKw['ESS-DB'] ?? 0) / 700);
  return (
    <Diagram w={1200} h={560} label="Generators and transfer switch">
      {s.gens.map((g, i) => {
        const y = 70 + i * 240;
        const on = running(g);
        const spec = twin.elec.genSpec(g.id);
        const fuel = (g.fuelL / spec.fuelTankL) * 100;
        const h: Health = g.st === 'FAULT' ? 'crit' : g.st === 'UNAVAILABLE' ? 'warn' : on || g.st === 'CRANKING' ? 'ok' : 'off';
        const turn = g.st === 'CRANKING' ? 0.12 : on ? Math.max(0.1, g.f / 50) : 0;
        return (
          <g key={g.id}>
            <text x={24} y={y - 30} className="lbl">
              {g.id}
            </text>
            <text x={84} y={y - 30} className="val" style={h === 'crit' ? { fill: '#ef5350', fontWeight: 700 } : undefined}>
              {GEN_STATE_LABEL[g.st]}
              {g.faultReason && g.st === 'FAULT' ? `: ${g.faultReason}` : ''}
            </text>
            <Vessel x={24} y={y - 10} w={70} h={120} pct={fuel} color="#a8843f" health={fuel < 20 ? 'crit' : fuel < 40 ? 'warn' : 'ok'} moving={on} />
            <text x={59} y={y + 126} textAnchor="middle" className="val">
              fuel {fmtNum(fuel)}%
            </text>
            <Flow d={`M94 ${y + 90} H190`} color="#a8843f" speed={on ? 0.15 + g.kw / 500 : 0} width={4} />
            <Exhaust x={384} y={y - 34} on={on} />
            <Hit label={`${g.id} generator set`} selected={sel === g.id} onClick={() => onSelect(g.id)} box={[134, y - 12, 430, 152]}>
              <FanSymbol x={164} y={y + 52} r={26} speed={on ? 0.8 : 0} health={h} />
              <Engine x={200} y={y} speed={turn} health={h} />
              <path d={`M400 ${y + 82} H440`} stroke="var(--eq-line)" strokeWidth={6} />
              <circle cx={486} cy={y + 60} r={46} fill={h === 'off' ? 'var(--panel-2)' : 'var(--eq-on)'} stroke={h === 'crit' ? '#ef5350' : on ? BLUE : 'var(--eq-line)'} strokeWidth={2.6} />
              <Spin x={486} y={y + 60} speed={turn}>
                {[0, 90].map((r) => (
                  <path key={r} d={`M452 ${y + 60} H520`} stroke={on ? BLUE : 'var(--faint)'} strokeWidth={9} strokeLinecap="round" transform={`rotate(${r} 486 ${y + 60})`} />
                ))}
              </Spin>
              <text x={300} y={y + 124} textAnchor="middle" className="val">
                diesel engine {fmtNum(g.coolantC)} °C
              </text>
              <text x={486} y={y + 124} textAnchor="middle" className="val">
                alternator
              </text>
              {ctl.overridden(g.id).length > 0 && (
                <text x={300} y={y + 138} textAnchor="middle" className="val" style={{ fill: MANUAL, fontWeight: 700 }}>
                  TEST RUN
                </text>
              )}
            </Hit>
            <Flow d={`M532 ${y + 60} H640 M684 ${y + 60} H790 V255`} color={BLUE} speed={g.kw > 1 ? g.kw / 400 : 0} width={5} />
            {g.closed && g.kw <= 1 && <path d={`M532 ${y + 60} H640 M684 ${y + 60} H790 V255`} fill="none" stroke={BLUE} strokeWidth={5} />}
            <Contact x={662} y={y + 60} closed={g.closed} label={spec.breakerNodeId} />
            <Tag x={572} y={y - 34} label="Voltage" value={fmtNum(g.V)} unit="V" w={80} {...tag(`${g.id}.v_ll`)} />
            <Tag x={658} y={y - 34} label="Frequency" value={fmtNum(g.f, 1)} unit="Hz" w={86} {...tag(`${g.id}.freq`)} />
            <Tag x={572} y={y + 4} label="Power" value={fmtNum(g.kw)} unit="kW" w={80} {...tag(`${g.id}.kw`)} />
            <Tag x={658} y={y + 4} label="Load" value={fmtNum(genLoadPct(twin, g.id))} unit="%" w={86} tone={genLoadPct(twin, g.id) > 100 ? 'crit' : genLoadPct(twin, g.id) > 90 ? 'warn' : undefined} {...tag(`${g.id}.load`)} />
          </g>
        );
      })}
      <path d="M770 255 H870" stroke={busLive ? BLUE : 'var(--wire-dead)'} strokeWidth={8} />
      <text x={770} y={244} className="lbl">
        GEN-BUS
      </text>
      <Flow d="M870 255 H960" color={BLUE} speed={a.pos === 'E' ? eLoad : 0} width={5} />
      <text x={880} y={280} className="val">
        emergency
      </text>
      <Flow d="M1030 60 V160" color={GRID} speed={nLoad} width={5} />
      <text x={1044} y={80} className="lbl">
        Normal supply
      </text>
      <text x={1044} y={98} className="val">
        {s.live['Q-ATS1N'] ? 'grid, from MLVS-B' : 'LOST'}
      </text>
      <Hit label="ATS-1 transfer switch" selected={sel === 'ATS-1'} onClick={() => onSelect('ATS-1')} box={[954, 154, 152, 204]}>
        <rect x={960} y={160} width={140} height={192} rx={6} fill="var(--panel-2)" stroke={a.st === 'FAIL' ? '#ef5350' : 'var(--eq-line)'} strokeWidth={2.4} />
        <path d="M1030 160 V232" stroke={s.live['Q-ATS1N'] ? GRID : 'var(--wire-dead)'} strokeWidth={5} />
        <circle cx={1030} cy={232} r={6} fill={s.live['Q-ATS1N'] ? GRID : 'var(--wire-dead)'} />
        <circle cx={978} cy={255} r={6} fill={busLive ? BLUE : 'var(--wire-dead)'} />
        <line x1={1030} y1={300} x2={1030} y2={232} stroke="var(--ink)" strokeWidth={5} strokeLinecap="round" className="arm" style={{ transform: `rotate(${a.pos === 'N' ? 0 : a.pos === 'E' ? -49 : -24}deg)`, transformOrigin: '1030px 300px' }} />
        <circle cx={1030} cy={300} r={6} fill="var(--ink)" />
        <text x={1030} y={332} textAnchor="middle" className="lbl">
          ATS-1
        </text>
      </Hit>
      <text x={1030} y={376} textAnchor="middle" className="val">
        {ATS_STATE_LABEL[a.st]}
      </text>
      <Flow d="M1030 388 V440" color={a.pos === 'E' ? BLUE : GRID} speed={out} width={5} />
      <Block x={940} y={440} w={180} h={52} title="ESS-DB" lines={[s.live['ESS-DB'] ? `${fmtNum(s.nodeKw['ESS-DB'] ?? 0)} kW essential load` : 'NO SUPPLY']} health={s.live['ESS-DB'] ? 'ok' : 'crit'} />
      <text x={20} y={552} className="val">
        {HINT}
      </text>
    </Diagram>
  );
}

/** Inside each UPS: rectifier, battery, inverter and static bypass. */
export function UpsDiagram({ twin, sel, onSelect, point, onPoint }: DiagramProps & { twin: TwinEngine }) {
  const s = twin.elec.s;
  const tag = (id: string) => ({ onClick: () => onPoint(id), selected: point === id });
  return (
    <Diagram w={1200} h={560} label="Uninterruptible power supplies">
      {s.ups.map((u: UpsState, i) => {
        const y = 110 + i * 250;
        const f = Math.min(1, u.outKw / 80 + 0.1);
        const normal = u.mode === 'NORMAL' || u.mode === 'CHARGING';
        const batt = u.mode === 'BATTERY';
        const byp = u.mode === 'BYPASS';
        const live = !!s.live[u.id];
        const src = batt ? AMBER : s.origin['ESS-DB'] === 'generator' ? BLUE : GRID;
        const h: Health = u.mode === 'DEPLETED' || u.mode === 'SHUTDOWN' ? 'crit' : batt || byp ? 'warn' : 'ok';
        const board = i === 0 ? 'CR-DB-1' : 'CR-DB-2';
        return (
          <g key={u.id}>
            <Flow d={`M150 ${y} H290`} color={src} speed={u.inputLive ? f : 0} width={5} />
            <Flow d={`M430 ${y} H580`} color={src} speed={normal ? f : batt ? 0 : 0} width={5} />
            <Flow d={`M580 ${y} H700`} color={src} speed={normal || batt ? f : 0} width={5} />
            <Flow d={`M840 ${y} H980`} color={src} speed={live ? f : 0} width={5} />
            <Flow d={`M220 ${y} V${y - 70} H545 M615 ${y - 70} H910 V${y}`} color={src} speed={byp ? f : 0} width={4} />
            <Contact x={580} y={y - 70} closed={byp} label="static bypass" />
            <Flow d={batt ? `M580 ${y + 74} V${y}` : `M580 ${y} V${y + 74}`} color={batt ? AMBER : src} speed={batt ? f : u.mode === 'CHARGING' ? 0.3 : 0} width={5} />
            <Block x={20} y={y - 28} w={130} h={56} title="ESS-DB" lines={[u.inputLive ? 'input healthy' : 'INPUT LOST']} health={u.inputLive ? 'ok' : 'crit'} />
            <Hit label={`${u.id} ${UPS_MODE_LABEL[u.mode]}`} selected={sel === u.id} onClick={() => onSelect(u.id)} box={[282, y - 40, 566, 178]}>
              <Block x={290} y={y - 30} w={140} h={60} title="Rectifier" lines={['AC to DC']} health={u.inputLive ? 'ok' : 'off'} />
              <Block x={700} y={y - 30} w={140} h={60} title="Inverter" lines={['DC to AC']} health={normal || batt ? 'ok' : 'off'} />
              <Vessel x={490} y={y + 74} w={180} h={50} pct={u.soc} color={batt ? AMBER : '#6f8f7d'} health={u.soc < 20 ? 'crit' : batt ? 'warn' : 'ok'} moving={false} round={4}>
                <text x={580} y={y + 104} textAnchor="middle" className="lbl">
                  battery {fmtNum(u.soc)}%
                </text>
              </Vessel>
              <rect x={670} y={y + 90} width={8} height={18} fill="var(--eq-line)" />
              <text x={300} y={y + 80} className="lbl" style={{ fontSize: 18 }}>
                {u.id}
              </text>
              <text x={300} y={y + 98} className="val" style={h !== 'ok' ? { fill: h === 'crit' ? '#ef5350' : AMBER, fontWeight: 700 } : undefined}>
                {UPS_MODE_LABEL[u.mode]}
              </text>
            </Hit>
            <Block x={980} y={y - 28} w={200} h={56} title={board} lines={[live ? `${fmtNum(u.outKw)} kW critical load` : 'NO SUPPLY']} health={live ? 'ok' : 'crit'} />
            <Tag x={980} y={y + 44} label="Runtime left" value={u.runtimeMin > 600 ? '>600' : fmtNum(u.runtimeMin)} unit="min" w={96} {...tag(`${u.id}.runtime`)} />
            <Tag x={1084} y={y + 44} label="Load" value={fmtNum(u.loadPct)} unit="%" w={96} tone={u.loadPct > 100 ? 'crit' : u.loadPct > 85 ? 'warn' : undefined} {...tag(`${u.id}.load`)} />
            <Tag x={20} y={y + 44} label="Input" value={fmtNum(twin.tel.num(`${u.id}.v_in`))} unit="V" w={80} {...tag(`${u.id}.v_in`)} />
            <Tag x={106} y={y + 44} label="Output" value={fmtNum(twin.tel.num(`${u.id}.v_out`))} unit="V" w={80} {...tag(`${u.id}.v_out`)} />
          </g>
        );
      })}
      <text x={20} y={552} className="val">
        {HINT}
      </text>
    </Diagram>
  );
}
