/**
 * Section through the building: departments floor by floor, plant at the bottom and on the roof, and
 * the risers that carry each service between them. Everything shown moves only when it runs.
 */
import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Severity } from '@/domain/types';
import { getModel } from '@/engine/subsystems';
import type { GasModel } from '@/engine/subsystems/gas';
import type { HvacModel } from '@/engine/subsystems/hvac';
import type { LiftModel } from '@/engine/subsystems/lifts';
import type { WaterModel } from '@/engine/subsystems/water';
import { fmtNum } from '@/lib/format';
import { DEPARTMENTS, FLOORS, WARDS } from '@/seed/hospital';
import { AHUS } from '@/seed/subsystemAssets';
import { useTwin } from '@/store/twinStore';
import { useGlide } from '../schematic/anim';
import { FanSymbol, Flow, Hit, Spin, tempColor, type Health } from '../schematic/symbols';

const TINT = { warn: '#e3a32b', crit: '#ef5350', sim: '#5b9dff' };
const ROW = 66;

/** Plant item in the basement or on the roof: a drawn box with its name and one live value. */
function Plant({ x, y, w, name, value, health, onClick, children }: { x: number; y: number; w: number; name: string; value: string; health: Health; onClick: () => void; children?: React.ReactNode }) {
  const col = health === 'crit' ? TINT.crit : health === 'warn' ? TINT.warn : 'var(--line-2)';
  return (
    <Hit label={`${name}: ${value}`} onClick={onClick} box={[x - 2, y - 2, w + 4, 52]}>
      <rect x={x} y={y} width={w} height={48} rx={4} fill={health === 'ok' || health === 'off' ? 'var(--panel-2)' : `color-mix(in srgb, ${col} 16%, var(--panel-2))`} stroke={col} strokeWidth={health === 'crit' || health === 'warn' ? 2 : 1.2} />
      {children}
      <text x={x + (children ? 38 : 8)} y={y + 20} className="tag-l">
        {name}
      </text>
      <text x={x + (children ? 38 : 8)} y={y + 38} className="tag-v" style={{ fontSize: 13 }}>
        {value}
      </text>
    </Hit>
  );
}

function Level({ x, y, w, h, pct }: { x: number; y: number; w: number; h: number; pct: number }) {
  const f = (Math.max(0, Math.min(100, pct)) / 100) * (h - 4);
  return (
    <g aria-hidden>
      <rect x={x} y={y} width={w} height={h} rx={3} fill="var(--panel)" stroke="var(--eq-line)" strokeWidth={1.6} />
      <rect x={x + 2} y={y + h - 2 - f} width={w - 4} height={f} fill="#5a93c4" opacity={0.75} className="wave" />
    </g>
  );
}

function LiftBar({ x, top, y, w, color }: { x: number; top: number; y: number; w: number; color: string }) {
  const rope = useRef<SVGPathElement>(null);
  const car = useRef<SVGRectElement>(null);
  useGlide([y], ([at]) => {
    rope.current?.setAttribute('d', `M${x + w / 2} ${top} V${at.toFixed(2)}`);
    car.current?.setAttribute('y', at.toFixed(2));
  });
  return (
    <>
      <path ref={rope} stroke="var(--faint)" strokeWidth={0.8} />
      <rect ref={car} x={x + 1} width={w - 2} height={22} rx={1.5} fill={color} />
    </>
  );
}

export default function BuildingSection({ compact = false }: { compact?: boolean }) {
  const { twin } = useTwin();
  const nav = useNavigate();
  const e = twin.elec.s;
  const hv = getModel<HvacModel>(twin.subsystems, 'hvac').s;
  const gas = getModel<GasModel>(twin.subsystems, 'medical_gas').s;
  const water = getModel<WaterModel>(twin.subsystems, 'water').s;
  const lifts = getModel<LiftModel>(twin.subsystems, 'lifts').lifts;

  const W = compact ? 430 : 1000;
  const L = compact ? 30 : 58; // floor names
  const DW = compact ? 200 : 612; // departments
  const RX = L + DW + (compact ? 18 : 30); // first riser
  const RG = compact ? 25 : 44;
  const top = compact ? 60 : 74;
  const upper = [...FLOORS].filter((f) => f.level >= 0).reverse();
  const rowY = (level: number) => top + (4 - level) * ROW;
  const b1 = rowY(-1);
  const H = b1 + (compact ? 128 : 74);
  const liftX = RX + RG * 5 - (compact ? 6 : 12);
  const shaft = compact ? 7 : 11;
  const right = liftX + 6 * (shaft + 2) + 8;

  // Worst open alarm per department, plus its supply state.
  const worst = new Map<string, Severity>();
  const note = new Map<string, string>();
  for (const a of twin.alarms.active()) {
    if (a.severity === 'info') continue;
    const ids = new Set([...a.affectedDepartmentIds, ...(a.locationId ? [a.locationId, WARDS.find((w) => w.id === a.locationId)?.departmentId ?? ''] : [])]);
    for (const id of ids)
      if (worst.get(id) !== 'critical') {
        worst.set(id, a.severity);
        note.set(id, a.title);
      }
  }

  const pumpsOn = hv.pumps.filter((p) => p.running).length;
  const chOn = hv.chillers.filter((c) => c.running).length;
  const chBad = hv.chillers.some((c) => c.fault || c.mode === 'NO_POWER');
  const ess = e.live['ESS-DB'];
  const genOn = e.gens.filter((g) => g.st === 'READY').length;
  const genBad = e.gens.some((g) => g.st === 'FAULT' || g.st === 'UNAVAILABLE');
  const o2Low = gas.zones.some((z) => z.O2 < 320);
  const booster = water.zones.some((z) => z.pressureBar > 2);
  const risers: { id: string; name: string; short: string; tiny: string; to: string; speed: number; color: string }[] = [
    { id: 'grid', name: 'Normal power', short: 'Power', tiny: 'Grid', to: '/electrical', speed: e.live['NE-DB'] ? 0.3 + e.gridKw / 2400 : 0, color: 'var(--eq-line)' },
    { id: 'ess', name: 'Essential power', short: 'Essent.', tiny: 'Ess.', to: '/electrical', speed: ess ? 0.45 : 0, color: e.origin['ESS-DB'] === 'generator' ? TINT.sim : 'var(--eq-line)' },
    { id: 'chw', name: 'Chilled water', short: 'Chilled', tiny: 'Cool', to: '/hvac', speed: pumpsOn ? Math.min(1, hv.chwFlow / 50) : 0, color: tempColor(hv.chwsC) },
    { id: 'water', name: 'Cold water', short: 'Water', tiny: 'H₂O', to: '/water', speed: booster ? Math.min(1, water.demandM3h / 45) : 0, color: '#6f9fc8' },
    { id: 'o2', name: 'Oxygen', short: 'O₂', tiny: 'O₂', to: '/medical-gas', speed: o2Low ? 0.05 : 0.25, color: o2Low ? TINT.crit : '#a9b6bb' },
  ];

  const pick = (id: string) => () => nav(id);
  const plantRow = b1 + 12;
  // Two rows of plant boxes on phones, one row on wide screens.
  const px = (i: number) => (compact ? L + 6 + (i % 3) * 112 : L + 8 + i * 122);
  const py = (i: number) => (compact ? plantRow + Math.floor(i / 3) * 56 : plantRow);
  const pw = compact ? 106 : 116;

  return (
    <div className="overflow-x-auto">
      <svg className="sld plant block w-full" viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Section through the hospital with live services">
        {/* Structure */}
        <path d={`M0 ${b1} H${W}`} stroke="var(--line-2)" strokeWidth={2} />
        <rect x={0} y={b1} width={W} height={H - b1} fill="var(--panel-2)" opacity={0.45} />
        <rect x={L} y={top} width={right - L} height={H - top - 4} fill="none" stroke="var(--eq-line)" strokeWidth={2} />

        {/* Roof plant */}
        {hv.towers.map((c, i) => {
          const x = L + (compact ? 26 : 44) + i * (compact ? 52 : 74);
          return (
            <Hit key={c.id} label={`Cooling tower ${c.id}, fan ${fmtNum(c.speedPct)}%`} onClick={pick(`/hvac?asset=${c.id}`)} box={[x - 24, top - 50, 48, 50]}>
              <path d={`M${x - 20} ${top} V${top - 32} L${x - 12} ${top - 44} H${x + 12} L${x + 20} ${top - 32} V${top}`} fill="var(--panel-2)" stroke={c.fault ? TINT.crit : 'var(--eq-line)'} strokeWidth={1.8} />
              <FanSymbol x={x} y={top - 20} r={12} speed={c.running ? c.speedPct / 100 : 0} health={c.fault ? 'crit' : c.running ? 'ok' : 'off'} />
            </Hit>
          );
        })}
        <Hit label={`Roof tank TK-2, ${fmtNum(water.tanks[1].levelPct)}% full`} onClick={pick('/water?asset=TK-2')} box={[L + DW - (compact ? 72 : 150), top - 46, compact ? 66 : 128, 46]}>
          <Level x={L + DW - (compact ? 68 : 146)} y={top - 38} w={compact ? 26 : 44} h={38} pct={water.tanks[1].levelPct} />
          <text x={L + DW - (compact ? 38 : 94)} y={top - 22} className="tag-l">
            {compact ? 'TK-2' : 'Roof tank'}
          </text>
          <text x={L + DW - (compact ? 38 : 94)} y={top - 6} className="tag-v" style={{ fontSize: 13 }}>
            {fmtNum(water.tanks[1].levelPct)}%
          </text>
        </Hit>
        {!compact && (
          <text x={L + 160} y={top - 16} className="tag-l">
            Cooling towers · outside {fmtNum(hv.ambientC, 1)} °C
          </text>
        )}

        {/* Floors and departments */}
        {upper.map((f) => {
          const y = rowY(f.level);
          return (
            <g key={f.id}>
              <path d={`M${L} ${y + ROW} H${right}`} stroke="var(--eq-line)" strokeWidth={1.4} opacity={0.6} />
              <text x={L - 8} y={y + ROW / 2 + 5} textAnchor="end" className="lbl" style={{ fill: 'var(--mute)' }}>
                {f.id}
              </text>
              {DEPARTMENTS.filter((d) => d.floorId === f.id).map((d) => {
                // Departments that sit one behind the other on the plan share the width in section.
                const behind = d.id === 'RCP' || d.id === 'LAB';
                const x = L + 4 + (d.plate.x / 100) * (DW - 4) + (d.id === 'RCP' ? (12.5 / 100) * (DW - 4) : 0);
                const w = ((behind ? 12.5 : d.plate.w) / 100) * (DW - 4) - 4;
                const p = twin.deptPower.find((q) => q.departmentId === d.id);
                const sev = worst.get(d.id);
                const dead = p?.state === 'no_supply';
                const tone = sev === 'critical' || dead ? TINT.crit : sev === 'warning' || p?.state === 'partial' ? TINT.warn : p?.state === 'generator' ? TINT.sim : null;
                const ahu = AHUS.find((a) => a.zone.departmentIds.includes(d.id));
                const air = ahu && hv.ahus.find((a) => a.id === ahu.id);
                const wide = !compact && w > d.name.length * 6.8 + 10;
                const chars = Math.floor(w / 6.6);
                const status = dead ? 'no supply' : p?.state === 'generator' ? 'on generator' : p?.state === 'partial' ? 'part supply' : '';
                return (
                  <Hit key={d.id} label={`${d.name}${sev ? `, ${sev} alarm: ${note.get(d.id)}` : status ? `, ${status}` : ', normal'}`} onClick={pick(sev ? '/alarms' : `/3d?dept=${d.id}`)} box={[x, y + 5, w, ROW - 10]}>
                    <title>{note.get(d.id) ?? d.name}</title>
                    <rect x={x} y={y + 5} width={w} height={ROW - 10} rx={3} fill={tone ? `color-mix(in srgb, ${tone} 20%, var(--panel))` : 'var(--panel-2)'} stroke={tone ?? 'var(--line)'} strokeWidth={tone ? 1.8 : 1} />
                    <text x={x + 7} y={y + 24} style={{ fontSize: 13, fontWeight: 600 }}>
                      {wide ? d.name : w > 32 ? d.id : ''}
                    </text>
                    {w > 60 && (
                      <text x={x + 7} y={y + 42} className="tag-l" style={tone ? { fill: tone } : undefined}>
                        {(sev ? note.get(d.id)! : status || (air ? (air.running ? `${fmtNum(air.roomSensorC, 1)} °C` : 'air off') : 'normal')).slice(0, chars)}
                      </text>
                    )}
                  </Hit>
                );
              })}
            </g>
          );
        })}

        {/* Risers: up from the plant room with a branch at each floor */}
        {risers.map((r, i) => {
          const x = RX + i * RG;
          return (
            <Hit key={r.id} label={`${r.name} riser, ${r.speed ? 'flowing' : 'stopped'}`} onClick={pick(r.to)} box={[x - RG / 2 + 1, top - 24, RG - 2, b1 - top + 30]}>
              <Flow d={`M${x} ${b1 + 4} V${top + 14}`} speed={r.speed} color={r.color} width={compact ? 4 : 6} />
              {upper.map((f) => (
                <circle key={f.id} cx={x} cy={rowY(f.level) + ROW / 2} r={compact ? 4 : 5.5} fill="var(--panel)" stroke={r.speed ? r.color : 'var(--wire-dead)'} strokeWidth={2} />
              ))}
              <text x={x} y={top - 8} textAnchor="middle" className="tag-l" style={{ fontSize: compact ? 10.5 : 11 }}>
                {compact ? r.tiny : r.short}
              </text>
            </Hit>
          );
        })}

        {/* Lift shafts with live cars */}
        <Hit label={`Lifts, ${lifts.filter((l) => ['IDLE', 'RUNNING', 'DOORS'].includes(l.st)).length} of ${lifts.length} in service`} onClick={pick('/lifts')} box={[liftX - 4, top - 24, 6 * (shaft + 2) + 6, H - top + 16]}>
          <text x={liftX + 3 * (shaft + 2)} y={top - 8} textAnchor="middle" className="tag-l" style={{ fontSize: compact ? 10.5 : 11 }}>
            Lifts
          </text>
          {lifts.map((l, i) => {
            const x = liftX + i * (shaft + 2);
            const y = rowY(l.pos) + ROW / 2 - 11;
            const col = l.st === 'FAULT' ? TINT.crit : l.st === 'NO_POWER' ? TINT.warn : l.st === 'MAINTENANCE' ? 'var(--faint)' : 'var(--eq-line)';
            return (
              <g key={l.id}>
                <rect x={x} y={top + 4} width={shaft} height={b1 + ROW - top - 8} fill="var(--panel)" stroke="var(--line-2)" strokeWidth={0.8} />
                <LiftBar x={x} top={top + 4} y={y} w={shaft} color={col} />
              </g>
            );
          })}
        </Hit>

        {/* Plant room */}
        <text x={L - 8} y={b1 + 40} textAnchor="end" className="lbl" style={{ fill: 'var(--mute)' }}>
          B1
        </text>
        <Plant x={px(0)} y={py(0)} w={pw} name="Grid supply" value={e.grid ? `${fmtNum(e.gridKw)} kW` : 'lost'} health={e.grid ? 'ok' : 'crit'} onClick={pick('/electrical?asset=GRID')} />
        <Plant x={px(1)} y={py(1)} w={pw} name="Generators" value={genOn ? `${fmtNum(e.genKw)} kW` : genBad ? 'fault' : 'standby'} health={genBad ? 'crit' : genOn ? 'ok' : 'off'} onClick={pick('/electrical?asset=GEN-1')}>
          <circle cx={px(1) + 20} cy={py(1) + 24} r={12} fill="var(--panel)" stroke="var(--eq-line)" strokeWidth={1.6} />
          <Spin x={px(1) + 20} y={py(1) + 24} speed={genOn ? 0.9 : 0}>
            <path d={`M${px(1) + 12} ${py(1) + 24} H${px(1) + 28} M${px(1) + 20} ${py(1) + 16} V${py(1) + 32}`} stroke="var(--eq-line)" strokeWidth={2} />
          </Spin>
        </Plant>
        <Plant x={px(2)} y={py(2)} w={pw} name="Chillers" value={`${chOn} of ${hv.chillers.length}${compact ? '' : ' on'}`} health={chBad ? 'crit' : 'ok'} onClick={pick('/hvac')}>
          <circle cx={px(2) + 20} cy={py(2) + 24} r={12} fill="var(--panel)" stroke="var(--eq-line)" strokeWidth={1.6} />
          <Spin x={px(2) + 20} y={py(2) + 24} speed={chOn ? 0.5 : 0}>
            {[0, 60, 120].map((a) => (
              <path key={a} d={`M${px(2) + 12} ${py(2) + 24} H${px(2) + 28}`} stroke={chOn ? tempColor(hv.chwsC) : 'var(--faint)'} strokeWidth={2} transform={`rotate(${a} ${px(2) + 20} ${py(2) + 24})`} />
            ))}
          </Spin>
        </Plant>
        <Plant x={px(3)} y={py(3)} w={pw} name="Water tank" value={`${fmtNum(water.tanks[0].levelPct)}%`} health={water.tanks[0].levelPct < 20 ? 'crit' : water.tanks[0].levelPct < 40 || !water.mainsAvail ? 'warn' : 'ok'} onClick={pick('/water?asset=TK-1')}>
          <Level x={px(3) + 8} y={py(3) + 9} w={24} h={30} pct={water.tanks[0].levelPct} />
        </Plant>
        <Plant x={px(4)} y={py(4)} w={pw} name="Oxygen" value={gas.source === 'VIE' ? `${fmtNum(gas.vieLevelPct)}%` : 'reserve'} health={o2Low ? 'crit' : gas.source === 'VIE' ? 'ok' : 'warn'} onClick={pick('/medical-gas?asset=O2-VIE')}>
          <Level x={px(4) + 10} y={py(4) + 9} w={20} h={30} pct={gas.vieLevelPct} />
        </Plant>
      </svg>
    </div>
  );
}
