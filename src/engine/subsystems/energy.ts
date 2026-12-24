import type { Status } from '@/domain/types';
import { AHUS } from '@/seed/subsystemAssets';
import { ENERGY, LIGHT_ZONES } from '@/seed/services';
import type { TickCtx } from '../context';
import type { ControlBank } from '../controls';
import type { SubsystemModel, SubsystemSummary, TwinEngine } from '../engine';
import type { Telemetry } from '../telemetry';
import type { HvacModel } from './hvac';
import type { LightingModel } from './lighting';
import type { WaterModel } from './water';
import { approach, dayProfile, writer } from './util';

export type UseId = 'cooling' | 'air' | 'hot' | 'light' | 'medical' | 'kitchen' | 'other';
export const USES: { id: UseId; label: string; route?: string; hint: string }[] = [
  { id: 'cooling', label: 'Cooling plant', route: '/hvac', hint: 'chillers, pumps and towers' },
  { id: 'air', label: 'Air handling', route: '/hvac', hint: 'fans and reheat' },
  { id: 'hot', label: 'Hot water', route: '/water', hint: 'calorifier heaters' },
  { id: 'light', label: 'Lighting', route: '/lighting', hint: 'all zones' },
  { id: 'medical', label: 'Medical equipment', hint: 'imaging, theatres, critical care, laboratory' },
  { id: 'kitchen', label: 'Kitchen and laundry', hint: 'level B1' },
  { id: 'other', label: 'Sockets, lifts and other', hint: 'everything else' },
];
const MEDICAL = ['LD-ICU-CRIT', 'LD-ED-CRIT', 'LD-NIC-CRIT', 'LD-THR-CRIT', 'LD-IMG-N', 'LD-IMG-ESS', 'LD-LAB-N', 'LD-LAB-ESS', 'LD-MGAS'];
/** Energy the fans of an air handling unit need at full speed, and the reheat coil at full power, kW per m³/s. */
const FAN_KW = 2.4;
const REHEAT_KW = 6;
/** Air handling power already included in the electrical design loads. */
const AHU_DESIGN: Record<string, number> = { 'AHU-THR': 26, 'AHU-ICU': 16, 'AHU-ED': 14, 'AHU-MAT': 20, 'AHU-WRD': 40, 'AHU-OPD': 28 };
const CO2 = 0.45; // kg per kWh from the grid, illustrative

/** Usual use at this hour, from the hospital's own history. Compare with it to find waste. */
export function expectedKw(id: UseId, hour: number, outdoorC: number): number {
  const d = dayProfile(hour);
  const day = hour > 6 && hour < 20;
  const sun = Math.max(0, Math.sin(((hour - 6) / 12) * Math.PI));
  switch (id) {
    case 'cooling':
      return (day ? 205 : 165) + (outdoorC - 28) * 5;
    case 'air':
      return 150;
    case 'hot':
      return 98 + 139 * (d - 0.55);
    case 'light':
      return hour > 7 && hour < 19 ? 93 - 45 * sun : 76;
    default:
      return 0;
  }
}

/** Reads every meter, divides the use by purpose, and compares it with what is normal for the hour. */
export class EnergyModel implements SubsystemModel {
  id = 'energy';
  use!: Record<UseId, number>;
  /** Slow average, compared with the expected use. */
  avg!: Record<UseId, number>;
  totalKw = 0;
  gridKw = 0;
  genKw = 0;
  todayKwh = 0;
  peakKw = 0;
  highS = 0;
  private c!: ControlBank;
  private hour = 0;
  private outdoorC = 28;
  constructor() {
    this.reset();
  }
  reset() {
    const zero = () => Object.fromEntries(USES.map((u) => [u.id, 0])) as Record<UseId, number>;
    this.use = zero();
    this.avg = zero();
    this.totalKw = this.gridKw = this.genKw = this.todayKwh = this.peakKw = this.highS = 0;
  }
  register(tel: Telemetry, ctl: ControlBank) {
    this.c = ctl;
    const p = (io: 'AI' | 'AV') => ({ io, controller: ENERGY });
    ctl.addSetpoint(ENERGY, 'limit', 'Demand limit agreed with the utility', 'kW', 1650, 800, 2500, 50);
    ctl.addSetpoint(ENERGY, 'tariff', 'Price of electricity', '$/kWh', 0.15, 0.02, 0.6, 0.01);
    tel.define(ENERGY, 'total', 'Total electrical power', 'kW', 0, p('AI'));
    tel.define(ENERGY, 'today', 'Energy since start', 'kWh', 0, p('AV'));
    tel.define(ENERGY, 'peak', 'Highest demand since start', 'kW', 0, p('AV'));
    tel.define(ENERGY, 'cost', 'Cost per hour', '$/h', 0, p('AV'));
    for (const u of USES) tel.define(ENERGY, u.id, u.label, 'kW', 0, p(u.id === 'other' ? 'AV' : 'AI'));
  }
  expected(id: UseId) {
    return expectedKw(id, this.hour, this.outdoorC);
  }

  step(ctx: TickCtx, t: TwinEngine) {
    const e = t.elec.s;
    const hv = t.subsystems.find((m) => m.id === 'hvac') as HvacModel | undefined;
    const wt = t.subsystems.find((m) => m.id === 'water') as WaterModel | undefined;
    const lt = t.subsystems.find((m) => m.id === 'lighting') as LightingModel | undefined;
    this.hour = t.hour();
    const extra: Record<string, number> = {};
    let air = 0;
    for (const a of hv?.s.ahus ?? []) {
      const spec = AHUS.find((x) => x.id === a.id)!;
      const kw = a.running ? spec.flow * (FAN_KW * ((a.fanPct / 100) ** 3 + 0.5 * (a.extractPct / 100) ** 3) + (REHEAT_KW * 0.1 * a.htgPct) / 10) : 0;
      air += kw;
      extra[spec.feed] = (extra[spec.feed] ?? 0) + kw - AHU_DESIGN[a.id];
    }
    lt?.zones.forEach((z, i) => {
      const spec = LIGHT_ZONES[i];
      extra[spec.feed] = (extra[spec.feed] ?? 0) + z.kw - spec.kw * 0.6;
    });
    // The boards see what the fans and lamps really use.
    for (const l of t.elec.cfg.topology.loads) if (extra[l.id] !== undefined) t.elec.demandFactor[l.id] = Math.max(0.15, 1 + extra[l.id] / l.kw);

    this.outdoorC = hv?.s.ambientC ?? 28;
    this.gridKw = e.gridKw;
    this.genKw = e.genKw;
    this.totalKw = e.gridKw + e.genKw;
    const load = (ids: string[]) => ids.reduce((n, id) => n + (e.loadKw[id] ?? 0), 0);
    const u = this.use;
    u.cooling = hv?.s.plantKw ?? 0;
    u.air = air;
    u.hot = wt ? wt.s.calorifiers.reduce((n, k) => n + k.kw, 0) : 0;
    u.light = lt?.kw ?? 0;
    u.medical = load(MEDICAL);
    u.kitchen = load(['LD-SUP-N']);
    u.other = Math.max(0, this.totalKw - u.cooling - u.air - u.hot - u.light - u.medical - u.kitchen);
    for (const x of USES) this.avg[x.id] = this.avg[x.id] ? approach(this.avg[x.id], u[x.id], ctx.dt, 60) : u[x.id];
    this.todayKwh += (this.totalKw * ctx.dt) / 3600;
    if (t.t > 30) this.peakKw = Math.max(this.peakKw, this.totalKw);
    const limit = this.c.sp(`${ENERGY}.limit`);
    this.highS = this.totalKw > limit ? this.highS + ctx.dt : 0;

    const w = writer(ctx);
    w(ENERGY, 'total', this.totalKw);
    w(ENERGY, 'today', this.todayKwh);
    w(ENERGY, 'peak', this.peakKw);
    w(ENERGY, 'cost', this.costPerH());
    for (const x of USES) w(ENERGY, x.id, u[x.id]);
    const at = { assetId: ENERGY, subsystem: 'energy' as const, locationId: 'RM-SWG' };
    ctx.alarms.set(this.highS > 20, { ...at, code: 'DEMAND_HIGH', severity: 'warning', title: `Power demand is above the agreed limit of ${limit} kW` }, ctx);
    const over = this.over();
    ctx.alarms.set(over.length > 0 && t.t > 120, { ...at, code: 'ENERGY_WASTE', severity: 'info', title: `More energy than usual for this hour: ${over.map((x) => x.label.toLowerCase()).join(', ')}` }, ctx);
  }
  /** Uses clearly above normal for the hour. Hot water is left out because its heaters work in bursts. */
  over() {
    return USES.filter((x) => ['cooling', 'air', 'light'].includes(x.id) && this.avg[x.id] > this.expected(x.id) * 1.25 + 5);
  }
  costPerH() {
    return this.gridKw * this.c.sp(`${ENERGY}.tariff`);
  }
  co2PerH() {
    return this.gridKw * CO2;
  }
  summaries(): SubsystemSummary[] {
    const st: Status = this.highS > 20 ? 'warning' : 'normal';
    return [{ id: 'energy', label: 'Energy', route: '/energy', status: st, detail: `${Math.round(this.totalKw)} kW · ${this.over().length ? 'above normal for the hour' : 'normal for the hour'}`, assetIds: [ENERGY] }];
  }
}
