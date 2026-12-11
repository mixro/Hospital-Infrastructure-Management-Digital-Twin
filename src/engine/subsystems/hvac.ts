import type { Status } from '@/domain/types';
import { AHUS, CHILLERS, CHW_PUMPS } from '@/seed/subsystemAssets';
import type { TickCtx } from '../context';
import type { SubsystemModel, SubsystemSummary, TwinEngine } from '../engine';
import type { Telemetry } from '../telemetry';
import { approach, powered } from './util';

export interface AhuState {
  id: string;
  running: boolean;
  fanPct: number;
  supplyC: number;
  returnC: number;
  roomC: number;
  rh: number;
  dpPa: number;
  filterPa: number;
  fault?: string;
}
export interface ChillerState {
  id: string;
  running: boolean;
  loadPct: number;
  chwSupplyC: number;
  fault?: string;
}
export interface HvacState {
  ahus: AhuState[];
  chillers: ChillerState[];
  pumps: { id: string; running: boolean }[];
  ambientC: number;
}

const AMBIENT = 29;

export class HvacModel implements SubsystemModel {
  id = 'hvac';
  s!: HvacState;
  constructor() {
    this.reset();
  }
  reset() {
    this.s = {
      ambientC: AMBIENT,
      ahus: AHUS.map((a, i) => ({ id: a.id, running: true, fanPct: 78, supplyC: 14, returnC: a.zone.tempSet + 1, roomC: a.zone.tempSet + 0.3, rh: 50, dpPa: a.zone.dpSetPa, filterPa: 140 + i * 18 })),
      chillers: CHILLERS.map((c) => ({ id: c.id, running: true, loadPct: 55, chwSupplyC: 6.5 })),
      pumps: CHW_PUMPS.map((p, i) => ({ id: p.id, running: i === 0 })),
    };
  }
  register(tel: Telemetry) {
    for (const c of CHILLERS) {
      tel.define(c.id, 'running', 'Running', '', 0);
      tel.define(c.id, 'load', 'Chiller load', '%', 0, { limits: { hi: 90 } });
      tel.define(c.id, 'chw_supply', 'Chilled water supply', '°C', 1, { limits: { hi: 9, hiHi: 12 } });
    }
    for (const p of CHW_PUMPS) tel.define(p.id, 'running', 'Running', '', 0);
    for (const a of AHUS) {
      const z = a.zone;
      tel.define(a.id, 'running', 'Fan running', '', 0);
      tel.define(a.id, 'fan', 'Fan speed', '%', 0);
      tel.define(a.id, 'supply', 'Supply air temperature', '°C', 1);
      tel.define(a.id, 'return', 'Return air temperature', '°C', 1);
      tel.define(a.id, 'room', `Room temperature (${z.name})`, '°C', 1, { limits: { lo: z.tempBand[0], hi: z.tempBand[1] } });
      tel.define(a.id, 'rh', 'Relative humidity', '%', 0, { limits: { lo: z.rhBand[0], hi: z.rhBand[1] } });
      tel.define(a.id, 'dp', 'Pressure differential', 'Pa', 1, z.dpMinPa ? { limits: { lo: z.dpMinPa } } : {});
      tel.define(a.id, 'filter', 'Filter differential pressure', 'Pa', 0, { limits: { hi: 250, hiHi: 320 } });
    }
  }
  step(ctx: TickCtx, t: TwinEngine) {
    const s = this.s;
    const dt = ctx.dt;
    // Chillers and pumps
    for (const c of s.chillers) {
      const spec = CHILLERS.find((x) => x.id === c.id)!;
      const tripped = ctx.faults.has('chiller_trip', c.id);
      c.fault = tripped ? 'Compressor trip' : undefined;
      c.running = powered(t, spec.feed) && !tripped;
    }
    for (const p of s.pumps) p.running = powered(t, CHW_PUMPS.find((x) => x.id === p.id)!.feed) && (p.id === 'CHWP-1' || s.chillers.some((c) => c.fault));
    const coolingAvail = s.chillers.filter((c) => c.running).length;
    const demand = s.ahus.filter((a) => a.running).length / s.ahus.length;
    for (const c of s.chillers) {
      c.loadPct = c.running ? Math.min(100, (demand * 110) / Math.max(1, coolingAvail) + ctx.rng.jitter(1.5)) : 0;
      c.chwSupplyC = approach(c.chwSupplyC, c.running ? (coolingAvail === 1 ? 7.8 : 6.5) : 16, dt, 60);
    }
    const chw = Math.min(...s.chillers.map((c) => c.chwSupplyC));
    // AHUs and zones
    for (const a of s.ahus) {
      const spec = AHUS.find((x) => x.id === a.id)!;
      const fanFail = ctx.faults.has('ahu_fan_fail', a.id);
      const blocked = ctx.faults.has('filter_blocked', a.id);
      a.fault = fanFail ? 'Supply fan failure' : undefined;
      a.running = powered(t, spec.feed) && !fanFail;
      a.filterPa = approach(a.filterPa, blocked ? 360 : 150, dt, blocked ? 25 : 600);
      const airflow = a.running ? Math.max(0.35, 1 - Math.max(0, a.filterPa - 250) / 200) : 0;
      a.fanPct = a.running ? Math.min(100, 78 / airflow) : 0;
      a.supplyC = approach(a.supplyC, a.running ? chw + 7 + ctx.rng.jitter(0.1) : AMBIENT - 2, dt, 40);
      const target = a.running ? spec.zone.tempSet + (a.supplyC - 14) * 0.6 * airflow + (1 - airflow) * 3 : AMBIENT;
      a.roomC = approach(a.roomC, target + ctx.rng.jitter(0.05), dt, a.running ? 240 : 420);
      a.returnC = a.roomC + 0.8;
      a.rh = approach(a.rh, a.running ? 50 : 66, dt, 300) + ctx.rng.jitter(0.2);
      a.dpPa = approach(a.dpPa, a.running ? spec.zone.dpSetPa * airflow : 0, dt, 6) + (spec.zone.dpSetPa ? ctx.rng.jitter(0.3) : 0);
    }
    this.write(ctx);
  }
  private write(ctx: TickCtx) {
    const w = (a: string, k: string, v: number | boolean) => ctx.tel.write(a, k, v, ctx.t, ctx.iso, { runId: ctx.runId });
    for (const c of this.s.chillers) {
      w(c.id, 'running', c.running);
      w(c.id, 'load', c.loadPct);
      w(c.id, 'chw_supply', c.chwSupplyC);
      ctx.alarms.set(!c.running, { code: c.fault ? 'CH_TRIP' : 'CH_STOPPED', assetId: c.id, subsystem: 'hvac', severity: c.fault ? 'critical' : 'warning', title: c.fault ?? 'Chiller stopped (no supply)', locationId: 'RM-HVAC' }, ctx);
    }
    for (const p of this.s.pumps) w(p.id, 'running', p.running);
    for (const a of this.s.ahus) {
      const spec = AHUS.find((x) => x.id === a.id)!;
      const z = spec.zone;
      w(a.id, 'running', a.running);
      w(a.id, 'fan', a.fanPct);
      w(a.id, 'supply', a.supplyC);
      w(a.id, 'return', a.returnC);
      w(a.id, 'room', a.roomC);
      w(a.id, 'rh', a.rh);
      w(a.id, 'dp', a.dpPa);
      w(a.id, 'filter', a.filterPa);
      const def = { assetId: a.id, subsystem: 'hvac' as const, locationId: z.departmentIds[0], affectedDepartmentIds: z.departmentIds };
      ctx.alarms.set(!a.running, { ...def, code: 'AHU_STOPPED', severity: z.dpMinPa ? 'critical' : 'warning', title: a.fault ?? 'AHU stopped (no supply)' }, ctx);
      ctx.alarms.set(a.roomC > z.tempBand[1] || a.roomC < z.tempBand[0], { ...def, code: 'ZONE_TEMP', severity: 'warning', title: `${z.name} temperature ${a.roomC.toFixed(1)} °C outside illustrative band ${z.tempBand[0]}–${z.tempBand[1]} °C` }, ctx);
      if (z.dpMinPa) ctx.alarms.set(a.dpPa < z.dpMinPa, { ...def, code: 'ZONE_DP', severity: 'critical', title: `${z.name} pressure differential ${a.dpPa.toFixed(1)} Pa below ${z.dpMinPa} Pa (illustrative)` }, ctx);
      ctx.alarms.set(a.filterPa > 250, { ...def, code: 'FILTER_DP', severity: 'warning', title: `Filter differential pressure high (${Math.round(a.filterPa)} Pa)` }, ctx);
    }
  }
  summaries(_t: TwinEngine): SubsystemSummary[] {
    const s = this.s;
    const down = s.ahus.filter((a) => !a.running);
    const critDown = down.some((a) => AHUS.find((x) => x.id === a.id)!.zone.dpMinPa);
    const chOn = s.chillers.filter((c) => c.running).length;
    const out = s.ahus.filter((a) => {
      const z = AHUS.find((x) => x.id === a.id)!.zone;
      return a.roomC > z.tempBand[1] || a.roomC < z.tempBand[0];
    });
    const st: Status = critDown ? 'critical' : down.length || !chOn || out.length ? 'warning' : 'normal';
    return [
      { id: 'hvac', label: 'HVAC plant & AHUs', route: '/hvac', status: st, detail: `${chOn}/${s.chillers.length} chillers · ${s.ahus.length - down.length}/${s.ahus.length} AHUs${out.length ? ` · ${out.length} zone(s) out of band` : ''}`, assetIds: [...s.ahus.map((a) => a.id), ...s.chillers.map((c) => c.id)] },
    ];
  }
}
