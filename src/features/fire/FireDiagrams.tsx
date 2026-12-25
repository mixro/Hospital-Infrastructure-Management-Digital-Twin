import { useRef } from 'react';
import { COMPARTMENTS, FIRE_ROOM, type FireModel } from '@/engine/subsystems/fire';
import type { HvacModel } from '@/engine/subsystems/hvac';
import type { LiftModel } from '@/engine/subsystems/lifts';
import { fmtNum } from '@/lib/format';
import { AHUS_ON, FIRE_ZONES } from '@/seed/subsystemAssets';
import { useMotion } from '../schematic/anim';
import { Controller, Diagram, Drip, FanSymbol, Flow, Hit, LevelMark, Move, Pump, Signal, Tag, Vessel } from '../schematic/symbols';
import type { DiagramProps } from '../system/SystemPage';

type Props = DiagramProps & { m: FireModel };
const FLOORS = ['L4', 'L3', 'L2', 'L1', 'L0', 'B1'];
const ROW = 74;
const TOP = 96;
const X0 = 250;
const CW = 150;
const XR = X0 + COMPARTMENTS * CW;
const yOf = (fl: string) => TOP + FLOORS.indexOf(fl) * ROW;
const WATER = '#4f8fbd';

/** Smoke gathers under the ceiling and fills the room downwards. */
function Smoke({ x, y, w, h, level }: { x: number; y: number; w: number; h: number; level: number }) {
  const ref = useRef<SVGPathElement>(null);
  const o = useRef(0);
  useMotion((dt) => {
    o.current = (o.current + dt * 9) % 40;
    ref.current?.setAttribute('transform', `translate(${o.current.toFixed(2)} 0)`);
  }, level > 0.03);
  if (level < 0.02) return null;
  const d = Math.min(h, 8 + level * h);
  let puff = `M${x - 40} ${y} V${y + d - 6}`;
  for (let i = x - 40; i < x + w; i += 20) puff += ' q10 12 20 0';
  const id = `smk-${x}-${y}`;
  return (
    <g aria-hidden>
      <clipPath id={id}>
        <rect x={x} y={y} width={w} height={h} />
      </clipPath>
      <g clipPath={`url(#${id})`}>
        <path ref={ref} d={`${puff} V${y} Z`} fill="#8d8f94" opacity={0.25 + 0.6 * level} />
      </g>
    </g>
  );
}

function Flame({ x, y }: { x: number; y: number }) {
  const ref = useRef<SVGGElement>(null);
  const t = useRef(0);
  useMotion((dt) => {
    t.current += dt;
    const k = 1 + 0.12 * Math.sin(t.current * 9) + 0.07 * Math.sin(t.current * 17);
    ref.current?.setAttribute('transform', `translate(${x} ${y}) scale(${(1.9 - k * 0.9).toFixed(3)} ${k.toFixed(3)})`);
  }, true);
  return (
    <g ref={ref} transform={`translate(${x} ${y})`} aria-hidden>
      <path d="M-13 0 C-20 -14 -8 -18 -6 -32 C2 -26 4 -20 4 -16 C7 -18 8 -21 8 -24 C16 -14 17 -6 12 0 Z" fill="#e3702b" />
      <path d="M-6 0 C-9 -8 -2 -10 0 -17 C6 -11 8 -5 5 0 Z" fill="#f3c04b" />
    </g>
  );
}

/** Section through the building: smoke, smoke dampers, stair fans, air handling and lifts. */
export function SmokeDiagram({ m, hvac, lifts, sel, onSelect, point, onPoint }: Props & { hvac: HvacModel; lifts: LiftModel }) {
  const s = m.s;
  const src = m.source();
  const roof = TOP - 12;
  const bottom = TOP + FLOORS.length * ROW;
  const stairX = [X0 - 56, XR + 8];
  return (
    <Diagram w={1200} h={620} minW={800} label="Section through the building with smoke control">
      <text x={20} y={22} className="val">FLOORS AND DETECTION ZONES</text>
      {src && (
        <text x={X0 + 300} y={22} textAnchor="middle" className="lbl" style={{ fill: '#e3a32b' }}>
          SIMULATED DRILL, NOT A REAL FIRE
        </text>
      )}
      <text x={972} y={22} className="val">LIFTS</text>
      <text x={1064} y={22} className="val">AIR HANDLING</text>
      {FLOORS.map((fl) => {
        const z = FIRE_ZONES.find((q) => q.floorId === fl)!;
        const st = s.zones.find((q) => q.id === z.id)!;
        const y = yOf(fl);
        const alarm = src?.id === z.id;
        const d = s.dampers.find((q) => q.floorId === fl);
        const ahus = hvac.s.ahus.filter((a) => AHUS_ON(fl).includes(a.id));
        return (
          <g key={fl}>
            <Hit label={`${z.name}, ${st.st}`} selected={sel === z.id} onClick={() => onSelect(z.id)} box={[14, y, 172, ROW - 8]}>
              <rect x={18} y={y + 4} width={164} height={ROW - 16} rx={5} fill={alarm ? 'color-mix(in srgb, #ef5350 30%, var(--panel-2))' : st.st === 'FAULT' ? 'color-mix(in srgb, #e3a32b 22%, var(--panel-2))' : 'var(--eq-on)'} stroke={alarm ? '#ef5350' : st.st === 'FAULT' ? '#e3a32b' : 'var(--eq-line)'} strokeWidth={alarm ? 2.6 : 1.6} strokeDasharray={alarm ? '8 4' : undefined} />
              <text x={28} y={y + 23} className="lbl">
                {fl} {z.name}
              </text>
              <text x={28} y={y + 41} className="val" style={alarm || st.st === 'FAULT' ? { fill: 'var(--ink)', fontWeight: 700 } : undefined}>
                {alarm ? 'ALARM (simulated)' : st.st === 'FAULT' ? `${st.faults} detector faults` : st.isolations ? `${st.isolations} device isolated` : 'normal'}
              </text>
            </Hit>
            {Array.from({ length: COMPARTMENTS }, (_, i) => {
              const x = X0 + i * CW;
              const fire = alarm && i === FIRE_ROOM;
              return (
                <g key={i}>
                  <rect x={x} y={y} width={CW} height={ROW} fill="var(--panel-2)" />
                  <Smoke x={x} y={y + 16} w={CW} h={ROW - 16} level={s.smoke[fl][i]} />
                  {fire && <Flame x={x + 74} y={y + ROW - 2} />}
                  {fire && s.sprinklerFlow && [30, 62, 94, 122].map((k) => <Drip key={k} x={x + k} y={y + 22} h={36} color="#7db4dc" />)}
                  {/* detector on the ceiling */}
                  <path d={`M${x + 40} ${y + 16} h14 l-3 6 h-8 Z`} fill={s.smoke[fl][i] > 0.15 ? '#ef5350' : 'var(--eq-line)'} />
                  {d && <path d={`M${x} ${y + 8} H${x + CW}`} stroke="var(--eq-line)" strokeWidth={13} opacity={0.35} />}
                </g>
              );
            })}
            {/* fire walls between compartments, dampers where the duct passes */}
            {Array.from({ length: COMPARTMENTS + 1 }, (_, i) => (
              <path key={i} d={`M${X0 + i * CW} ${y + (d && i > 0 && i < COMPARTMENTS ? 16 : 0)} V${y + ROW}`} stroke="var(--eq-line)" strokeWidth={3} />
            ))}
            <path d={`M${X0} ${y + ROW} H${XR}`} stroke="var(--eq-line)" strokeWidth={3} />
            {d && (
              <Hit label={`Smoke dampers ${fl}, ${fmtNum(d.pos)}% open`} selected={sel === d.id} onClick={() => onSelect(d.id)} box={[X0 + CW - 14, y - 4, CW * 2 + 28, 24]}>
                {[1, 2, 3].map((i) => (
                  <g key={i}>
                    <rect x={X0 + i * CW - 11} y={y} width={22} height={16} fill="var(--panel)" stroke="var(--eq-line)" strokeWidth={1.6} />
                    <Move to={[d.pos]} at={([p]) => `translate(${X0 + i * CW} ${y + 8}) rotate(${(90 - p * 0.9).toFixed(2)})`}>
                      <path d="M-9 0 H9" stroke={d.stuck && alarm ? '#ef5350' : 'var(--ink)'} strokeWidth={4} />
                    </Move>
                  </g>
                ))}
                {alarm && (
                  <text x={X0 + CW * 2 + 74} y={y + 13} textAnchor="middle" className="val" style={{ fill: d.stuck ? '#ef5350' : 'var(--ink)', fontWeight: 700 }}>
                    {d.stuck ? 'DAMPERS STUCK' : d.pos < 2 ? 'dampers closed' : 'closing'}
                  </text>
                )}
              </Hit>
            )}
            {ahus.map((a, i) => (
              <Hit key={a.id} label={`${a.id} ${a.running ? 'running' : 'stopped'}`} box={[1056 + i * 48, y + 6, 46, 58]}>
                <FanSymbol x={1080 + i * 48} y={y + 28} r={16} speed={a.running ? a.fanPct / 100 : 0} health={a.fireStop ? 'warn' : a.running ? 'ok' : 'off'} />
                <text x={1080 + i * 48} y={y + 60} textAnchor="middle" className="tag-l">
                  {a.fireStop ? 'stopped' : a.id.replace('AHU-', '')}
                </text>
              </Hit>
            ))}
          </g>
        );
      })}
      {/* stairs, kept at a higher pressure than the corridors */}
      {s.stairFans.map((f, i) => {
        const x = stairX[i];
        const k = f.pa / 50;
        return (
          <Hit key={f.id} label={`${f.id} ${f.running ? 'running' : 'ready'}`} selected={sel === f.id} onClick={() => onSelect(f.id)} box={[x - 4, 30, 56, bottom - 26]}>
            <rect x={x} y={roof} width={48} height={bottom - roof} fill={`color-mix(in srgb, #5b9dff ${Math.round(k * 24)}%, var(--panel-2))`} stroke="var(--eq-line)" strokeWidth={2} />
            <path d={FLOORS.map((fl) => `M${x + 6} ${yOf(fl) + ROW - 2} l9 -9 h8 l9 -9 h8`).join(' ')} fill="none" stroke="var(--eq-line)" strokeWidth={1.6} opacity={0.7} />
            <Flow d={`M${x + 24} ${roof + 4} V${bottom - 8}`} color="#7fa9d8" speed={f.running ? 0.8 : 0} width={3} />
            <FanSymbol x={x + 24} y={roof - 22} r={18} speed={f.running ? 0.9 : 0} health={f.running ? 'ok' : 'off'} />
            {f.running && FLOORS.map((fl) => <path key={fl} d={i ? `M${x - 2} ${yOf(fl) + 44} h-10 m4 -4 l-5 4 l5 4` : `M${x + 50} ${yOf(fl) + 44} h10 m-4 -4 l5 4 l-5 4`} stroke="#7fa9d8" strokeWidth={2} fill="none" />)}
          </Hit>
        );
      })}
      {s.stairFans.map((f, i) => (
        <Tag key={f.id} x={i ? stairX[i] - 104 : stairX[i] + 56} y={38} w={96} label={`${f.id} pressure`} value={fmtNum(f.pa)} unit="Pa" onClick={() => onPoint(`${f.id}.pressure`)} selected={point === `${f.id}.pressure`} />
      ))}
      {/* lifts, small */}
      {lifts.lifts.map((l, i) => (
        <g key={l.id}>
          <rect x={940 + i * 17} y={TOP} width={14} height={(i === 0 || i === 1 || i === 4 ? 6 : 5) * ROW} fill="var(--panel-2)" stroke="var(--line-2)" />
          <Move to={[l.pos]} at={([p]) => `translate(0 ${(TOP + (4 - p) * ROW + 24).toFixed(2)})`}>
            <rect x={942 + i * 17} width={10} height={44} fill={l.st === 'RECALL' ? '#e3a32b' : l.st === 'FAULT' ? '#ef5350' : l.st === 'MAINTENANCE' ? 'var(--line-2)' : 'var(--eq-line)'} />
          </Move>
        </g>
      ))}
      <Hit label="Fire panel" selected={sel === 'FACP-1'} onClick={() => onSelect('FACP-1')} box={[16, 560, 190, 54]}>
        <Controller x={20} y={564} w={182} name="FACP-1 fire panel" text={src ? 'ALARM (simulated)' : s.panelOnBattery ? 'on battery' : s.panel.toLowerCase()} />
      </Hit>
      <Signal d="M202 587 H1130" on={!!src} />
      {[218, 475, 882, 990, 1100].map((x) => (
        <Signal key={x} d={`M${x} 587 V${bottom + 6}`} on={!!src} />
      ))}
      <text x={216} y={608} className="val">SIMULATED · the panel commands dampers, fans, air handling and lifts by itself</text>
    </Diagram>
  );
}

/** Water supply to the sprinklers: pressure, not the alarm, starts the pumps. */
export function SprinklerDiagram({ m, sel, onSelect, point, onPoint }: Props) {
  const s = m.s;
  const src = m.source();
  const flow = s.sprinklerFlow;
  const p = s.mainPressureBar;
  /** Gauge shows 4 to 10 bar. */
  const gauge = Math.max(0, Math.min(100, ((p - 4) / 6) * 100));
  const yf = (fl: string) => 40 + FLOORS.indexOf(fl) * 62;
  return (
    <Diagram w={1200} h={460} label="Sprinkler pumps and pipework">
      <text x={20} y={22} className="val">FIRE PUMP ROOM (B1)</text>
      <text x={800} y={22} className="val">SPRINKLERS ON EACH FLOOR</text>
      <Flow d="M160 300 H210" color={WATER} speed={s.fpRunning ? 0.8 : s.jockeyOn ? 0.2 : 0} />
      <Flow d="M210 300 V200 H276" color={WATER} speed={s.jockeyOn ? 0.3 : 0} width={5} />
      <Flow d="M210 300 H276" color={WATER} speed={s.fpRunning ? 0.9 : 0} />
      <Flow d="M324 200 H440 V300" color={WATER} speed={s.jockeyOn ? 0.3 : 0} width={5} />
      <Flow d="M330 300 H440" color={WATER} speed={s.fpRunning ? 0.9 : 0} />
      <Flow d="M440 300 H720" color={WATER} speed={flow ? 1 : s.jockeyOn ? 0.12 : 0} />
      <Flow d={`M720 300 V${yf('L4') + 20}`} color={WATER} speed={flow ? 1 : 0} />
      <Flow d={`M720 300 V${yf('B1') + 20}`} color={WATER} speed={0} />
      <Vessel x={20} y={150} w={140} h={210} pct={92} color={WATER} moving={flow}>
        <text x={90} y={255} textAnchor="middle" className="lbl">
          Fire water
        </text>
        <text x={90} y={272} textAnchor="middle" className="val" style={{ fill: 'var(--ink)' }}>
          kept only for fires
        </text>
      </Vessel>
      <Hit label={`Jockey pump ${s.jockeyOn ? 'running' : 'ready'}`} selected={sel === 'FP-J'} onClick={() => onSelect('FP-J')} box={[262, 146, 78, 84]}>
        <Pump x={300} y={200} r={20} speed={s.jockeyOn ? 0.8 : 0} health={s.jockeyOn ? 'ok' : 'off'} />
        <text x={300} y={164} textAnchor="middle" className="lbl">
          FP-J
        </text>
      </Hit>
      <text x={226} y={136} className="val">jockey pump: replaces small leaks</text>
      <Hit label={`Fire pump ${s.fpRunning ? 'running' : 'ready'}`} selected={sel === 'FP-1'} onClick={() => onSelect('FP-1')} box={[262, 262, 78, 90]}>
        <Pump x={300} y={300} r={30} speed={s.fpRunning ? 1 : 0} health={!s.fpAvailable ? 'crit' : s.fpRunning ? 'ok' : 'off'} />
        <text x={300} y={348} textAnchor="middle" className="lbl">
          FP-1
        </text>
      </Hit>
      <text x={262} y={368} className="val">{!s.fpAvailable ? 'NO ELECTRICAL SUPPLY' : s.fpRunning ? 'running, stops only by hand' : 'main fire pump, ready'}</text>
      {/* pressure gauge with the starting points */}
      <Hit label={`Sprinkler main ${fmtNum(p, 1)} bar`} selected={point === 'FP-J.pressure'} onClick={() => onPoint('FP-J.pressure')} box={[520, 38, 164, 212]}>
        <rect x={540} y={60} width={26} height={180} rx={4} fill="var(--panel-2)" stroke="var(--eq-line)" strokeWidth={2} />
        <rect x={543} y={237 - gauge * 1.74} width={20} height={gauge * 1.74} rx={2} fill={p < 6 ? '#e3a32b' : WATER} />
        <path d="M553 240 V297" stroke="var(--eq-line)" strokeWidth={2} />
        <text x={553} y={52} textAnchor="middle" className="lbl">
          {fmtNum(p, 1)} bar
        </text>
      </Hit>
      <LevelMark x={540} w={26} y={63} h={174} pct={57} label="jockey stops 7.4" />
      <LevelMark x={540} w={26} y={63} h={174} pct={43} label="jockey starts 6.6" />
      <LevelMark x={540} w={26} y={63} h={174} pct={33} label="fire pump starts 6.0" />
      <Hit label="Fire panel" selected={sel === 'FACP-1'} onClick={() => onSelect('FACP-1')} box={[436, 384, 206, 54]}>
        <Controller x={440} y={388} w={196} name="FACP-1 fire panel" text={flow ? 'sees water flowing' : 'watches flow and pressure'} />
      </Hit>
      <Signal d="M553 300 V388" />
      <Signal d="M440 410 H300 V374" />
      {FLOORS.map((fl) => {
        const y = yf(fl) + 20;
        const on = flow && src?.floorId === fl;
        const z = FIRE_ZONES.find((q) => q.floorId === fl)!;
        return (
          <g key={fl}>
            <Flow d={`M720 ${y} H1130`} color={WATER} speed={on ? 1 : 0} width={5} />
            <Hit label={`${z.name} sprinklers`} selected={sel === z.id} onClick={() => onSelect(z.id)} box={[738, y - 18, 160, 22]}>
              <rect x={742} y={y - 9} width={20} height={18} rx={3} fill={on ? '#e3a32b' : 'var(--eq-on)'} stroke="var(--eq-line)" strokeWidth={1.8} />
              <text x={770} y={y - 8} className="lbl">
                {fl} {on ? 'water flowing' : 'closed'}
              </text>
            </Hit>
            {[930, 980, 1030, 1080, 1130].map((x, i) => (
              <g key={x}>
                <path d={`M${x} ${y} v10 m-6 0 h12`} stroke="var(--eq-line)" strokeWidth={2.4} fill="none" />
                {on && i > 0 && i < 4 && <Drip x={x - 4} y={y + 14} h={24} color={WATER} />}
              </g>
            ))}
          </g>
        );
      })}
      <text x={20} y={446} className="val">SIMULATED · each sprinkler opens alone, from heat</text>
    </Diagram>
  );
}
