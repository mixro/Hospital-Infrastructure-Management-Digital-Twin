import type { Status } from '@/domain/types';
import { GAS_LIMITS, GAS_ZONES, type GasKind } from '@/seed/subsystemAssets';
import type { TickCtx } from '../context';
import type { SubsystemModel, SubsystemSummary, TwinEngine } from '../engine';
import type { Telemetry } from '../telemetry';
import { approach, powered } from './util';

export interface GasState {
  vieLevelPct: number;
  source: 'VIE' | 'BANK_A' | 'BANK_B';
  bankA: number; // % contents
  bankB: number;
  airPlantRunning: boolean;
  vacPlantRunning: boolean;
  airReceiverBar: number;
  vacReserveKpa: number;
  zones: { id: string; O2: number; AIR: number; VAC: number }[];
}

/** Monitoring-only medical gas model. Nothing here actuates a valve. */
export class GasModel implements SubsystemModel {
  id = 'medical_gas';
  s!: GasState;
  constructor() {
    this.reset();
  }
  reset() {
    this.s = {
      vieLevelPct: 64,
      source: 'VIE',
      bankA: 100,
      bankB: 100,
      airPlantRunning: true,
      vacPlantRunning: true,
      airReceiverBar: 8.5,
      vacReserveKpa: 75,
      zones: GAS_ZONES.map((z) => ({ id: z.id, O2: GAS_LIMITS.O2.nominal, AIR: GAS_LIMITS.AIR.nominal, VAC: GAS_LIMITS.VAC.nominal })),
    };
  }
  register(tel: Telemetry) {
    tel.define('O2-VIE', 'level', 'LOX contents', '%', 1, { limits: { lo: 30, loLo: 15 } });
    tel.define('O2-VIE', 'line', 'Plant outlet pressure', 'bar', 2);
    tel.define('O2-MAN', 'source', 'Active oxygen source', '', 0);
    tel.define('O2-MAN', 'bank_a', 'Reserve bank A contents', '%', 0, { limits: { lo: 50 } });
    tel.define('O2-MAN', 'bank_b', 'Reserve bank B contents', '%', 0, { limits: { lo: 50 } });
    tel.define('MA-1', 'running', 'Compressor plant running', '', 0);
    tel.define('MA-1', 'receiver', 'Air receiver pressure', 'bar', 1, { limits: { lo: 6 } });
    tel.define('VAC-1', 'running', 'Vacuum plant running', '', 0);
    tel.define('VAC-1', 'reserve', 'Vacuum reservoir', 'kPa vac', 0, { limits: { lo: 45 } });
    for (const z of GAS_ZONES)
      for (const g of ['O2', 'AIR', 'VAC'] as GasKind[]) {
        const L = GAS_LIMITS[g];
        tel.define(z.id, g.toLowerCase(), `${g === 'O2' ? 'Oxygen' : g === 'AIR' ? 'Medical air' : 'Vacuum'} pressure`, L.unit, g === 'VAC' ? 0 : 2, { limits: { lo: L.lo, hi: L.hi } });
      }
  }
  step(ctx: TickCtx, t: TwinEngine) {
    const s = this.s;
    const dt = ctx.dt;
    // Oxygen: VIE evaporation needs no electrical power; reserve banks take over automatically.
    const vieLow = ctx.faults.has('o2_vie_low');
    if (vieLow) s.vieLevelPct = Math.max(0, s.vieLevelPct - dt * 0.8);
    else s.vieLevelPct = Math.max(0, s.vieLevelPct - dt * 0.00012);
    const prev = s.source;
    if (s.source === 'VIE' && s.vieLevelPct < 8) s.source = 'BANK_A';
    if (s.source === 'BANK_A') s.bankA = Math.max(0, s.bankA - dt * 0.35);
    if (s.source === 'BANK_A' && s.bankA < 5) s.source = 'BANK_B';
    if (s.source === 'BANK_B') s.bankB = Math.max(0, s.bankB - dt * 0.35);
    if (prev !== s.source) ctx.log({ kind: 'state', severity: 'warning', subsystem: 'medical_gas', assetId: 'O2-MAN', text: `Oxygen supply changed over from ${prev.replace('_', ' ')} to ${s.source.replace('_', ' ')}` });
    const o2Avail = s.source !== 'BANK_B' || s.bankB > 0;
    // Medical air and vacuum plants depend on the essential electrical supply; receivers buffer short gaps.
    s.airPlantRunning = powered(t, 'LD-MGAS');
    s.vacPlantRunning = powered(t, 'LD-MGAS');
    s.airReceiverBar = approach(s.airReceiverBar, s.airPlantRunning ? 8.5 : 0, dt, s.airPlantRunning ? 30 : 140);
    s.vacReserveKpa = approach(s.vacReserveKpa, s.vacPlantRunning ? 75 : 0, dt, s.vacPlantRunning ? 20 : 90);
    for (const z of s.zones) {
      const leak = ctx.faults.has('gas_pipeline_leak', z.id);
      z.O2 = approach(z.O2, o2Avail ? GAS_LIMITS.O2.nominal - (leak ? 0.8 : 0) : 0, dt, leak ? 25 : 8) + ctx.rng.jitter(0.01);
      z.AIR = approach(z.AIR, Math.min(GAS_LIMITS.AIR.nominal, s.airReceiverBar - 0.5), dt, 8) + ctx.rng.jitter(0.01);
      z.VAC = approach(z.VAC, Math.min(GAS_LIMITS.VAC.nominal, s.vacReserveKpa - 5), dt, 8) + ctx.rng.jitter(0.2);
    }
    this.write(ctx);
  }
  private write(ctx: TickCtx) {
    const s = this.s;
    const w = (a: string, k: string, v: number | string | boolean) => ctx.tel.write(a, k, v, ctx.t, ctx.iso, { runId: ctx.runId });
    w('O2-VIE', 'level', s.vieLevelPct);
    w('O2-VIE', 'line', s.source === 'VIE' ? 10.2 : 0);
    w('O2-MAN', 'source', s.source === 'VIE' ? 'VIE (primary)' : s.source === 'BANK_A' ? 'Reserve bank A' : 'Reserve bank B');
    w('O2-MAN', 'bank_a', s.bankA);
    w('O2-MAN', 'bank_b', s.bankB);
    w('MA-1', 'running', s.airPlantRunning);
    w('MA-1', 'receiver', s.airReceiverBar);
    w('VAC-1', 'running', s.vacPlantRunning);
    w('VAC-1', 'reserve', s.vacReserveKpa);
    ctx.alarms.set(s.vieLevelPct < 30, { code: 'VIE_LOW', assetId: 'O2-VIE', subsystem: 'medical_gas', severity: s.vieLevelPct < 15 ? 'critical' : 'warning', title: `Liquid oxygen contents low (${Math.round(s.vieLevelPct)}%)`, locationId: 'RM-MGAS' }, ctx);
    ctx.alarms.set(s.source !== 'VIE', { code: 'O2_ON_RESERVE', assetId: 'O2-MAN', subsystem: 'medical_gas', severity: 'warning', title: `Oxygen supplied from ${s.source === 'BANK_A' ? 'reserve bank A' : 'reserve bank B'}`, locationId: 'RM-MGAS' }, ctx);
    ctx.alarms.set(!s.airPlantRunning, { code: 'PLANT_STOPPED', assetId: 'MA-1', subsystem: 'medical_gas', severity: 'warning', title: 'Medical air plant stopped (no electrical supply), running on receiver', locationId: 'RM-MGAS' }, ctx);
    ctx.alarms.set(!s.vacPlantRunning, { code: 'PLANT_STOPPED', assetId: 'VAC-1', subsystem: 'medical_gas', severity: 'warning', title: 'Vacuum plant stopped (no electrical supply), running on reservoir', locationId: 'RM-MGAS' }, ctx);
    for (const z of s.zones) {
      const spec = GAS_ZONES.find((x) => x.id === z.id)!;
      for (const g of ['O2', 'AIR', 'VAC'] as GasKind[]) {
        const L = GAS_LIMITS[g];
        w(z.id, g.toLowerCase(), z[g]);
        ctx.alarms.set(z[g] < L.lo, { code: `${g}_LOW`, assetId: z.id, subsystem: 'medical_gas', severity: 'critical', title: `${g === 'O2' ? 'Oxygen' : g === 'AIR' ? 'Medical air' : 'Vacuum'} low in ${spec.name} (${z[g].toFixed(g === 'VAC' ? 0 : 2)} ${L.unit})`, locationId: spec.departmentIds[0], affectedDepartmentIds: spec.departmentIds }, ctx);
        ctx.alarms.set(z[g] > L.hi, { code: `${g}_HIGH`, assetId: z.id, subsystem: 'medical_gas', severity: 'warning', title: `${g} pressure high in ${spec.name}`, locationId: spec.departmentIds[0], affectedDepartmentIds: spec.departmentIds }, ctx);
      }
    }
  }
  summaries(): SubsystemSummary[] {
    const s = this.s;
    const low = s.zones.filter((z) => (['O2', 'AIR', 'VAC'] as GasKind[]).some((g) => z[g] < GAS_LIMITS[g].lo));
    const st: Status = low.length ? 'critical' : s.source !== 'VIE' || !s.airPlantRunning || s.vieLevelPct < 30 ? 'warning' : 'normal';
    return [{ id: 'gas', label: 'Medical gas supply', route: '/medical-gas', status: st, detail: `O2 from ${s.source === 'VIE' ? 'VIE' : s.source.replace('_', ' ').toLowerCase()} · ${low.length ? `${low.length} zone(s) low` : 'all zones in range'}`, assetIds: ['O2-VIE', 'O2-MAN', 'MA-1', 'VAC-1', ...GAS_ZONES.map((z) => z.id)] }];
  }
}
