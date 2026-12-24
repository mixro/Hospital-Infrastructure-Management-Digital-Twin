import type { Status } from '@/domain/types';
import { COMPRESSORS, GAS_FEED, GAS_LABEL, GAS_LIMITS, GAS_ZONES, GASES_IN, VAC_PUMPS, type GasKind } from '@/seed/subsystemAssets';
import type { TickCtx } from '../context';
import type { SubsystemModel, SubsystemSummary, TwinEngine } from '../engine';
import type { Telemetry } from '../telemetry';
import { approach, clamp, dayProfile, machine, powered, stepDuty, writer, type DutyGroup } from './util';

export type GasZone = { id: string } & Record<GasKind, number>;
export interface GasState {
  vieLevelPct: number;
  /** Oxygen supply in use: the liquid oxygen tank, or one of the two cylinder banks. */
  source: 'VIE' | 'BANK_A' | 'BANK_B';
  bankA: number;
  bankB: number;
  o2FlowLmin: number;
  /** The plants have electrical supply (compressors and pumps still start and stop on pressure). */
  airPlantRunning: boolean;
  vacPlantRunning: boolean;
  compressors: DutyGroup;
  airReceiverBar: number;
  airNeed: number;
  /** Reserve air cylinders feed the pipeline when the receiver is nearly empty. */
  airReserveOn: boolean;
  airReservePct: number;
  vacPumps: DutyGroup;
  vacReserveKpa: number;
  vacNeed: number;
  /** Nitrous oxide manifold: one bank in use, the other waiting. */
  n2o: { active: 0 | 1; banks: [number, number]; swapS: number };
  zones: GasZone[];
}

const AIR_ON = [8.5, 8, 7.5];
const AIR_OFF = 10;
const VAC_ON = [66, 61, 56];
const VAC_OFF = 80;

/** Monitoring only. The gas plants have their own safety controls; the BMS watches them and never operates them. */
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
      o2FlowLmin: 900,
      airPlantRunning: true,
      vacPlantRunning: true,
      compressors: { lead: 0, items: COMPRESSORS.map((c) => machine(c.id)) },
      airReceiverBar: 9.2,
      airNeed: 0,
      airReserveOn: false,
      airReservePct: 100,
      vacPumps: { lead: 0, items: VAC_PUMPS.map((c) => machine(c.id)) },
      vacReserveKpa: 74,
      vacNeed: 0,
      n2o: { active: 0, banks: [42, 100], swapS: 0 },
      zones: GAS_ZONES.map((z) => ({ id: z.id, O2: GAS_LIMITS.O2.nominal, AIR: GAS_LIMITS.AIR.nominal, VAC: GAS_LIMITS.VAC.nominal, SA7: GAS_LIMITS.SA7.nominal, N2O: GAS_LIMITS.N2O.nominal })),
    };
  }
  register(tel: Telemetry) {
    // The BMS only listens: volt-free contacts and transmitters wired to one monitoring panel.
    const p = { controller: 'MON-MGAS' };
    const ai = { io: 'AI' as const, ...p };
    const di = { io: 'DI' as const, ...p };
    tel.define('O2-VIE', 'level', 'Liquid oxygen contents', '%', 1, { ...ai, limits: { lo: 30, loLo: 15 } });
    tel.define('O2-VIE', 'line', 'Plant outlet pressure', 'bar', 1, ai);
    tel.define('O2-VIE', 'flow', 'Oxygen use', 'L/min', 0, ai);
    tel.define('O2-MAN', 'source', 'Oxygen supply in use', '', 0, di);
    tel.define('O2-MAN', 'bank_a', 'Reserve bank A contents', '%', 0, { ...ai, limits: { lo: 50 } });
    tel.define('O2-MAN', 'bank_b', 'Reserve bank B contents', '%', 0, { ...ai, limits: { lo: 50 } });
    tel.define('N2O-MAN', 'bank', 'Bank in use', '', 0, di);
    tel.define('N2O-MAN', 'bank_1', 'Bank 1 contents', '%', 0, ai);
    tel.define('N2O-MAN', 'bank_2', 'Bank 2 contents', '%', 0, ai);
    tel.define('MA-1', 'running', 'Plant has electrical supply', '', 0, di);
    tel.define('MA-1', 'receiver', 'Air receiver pressure', 'bar', 1, { ...ai, limits: { lo: 6.5 } });
    tel.define('AIR-MAN', 'open', 'Reserve air in use', '', 0, di);
    tel.define('AIR-MAN', 'contents', 'Reserve air contents', '%', 0, { ...ai, limits: { lo: 50 } });
    tel.define('VAC-1', 'running', 'Plant has electrical supply', '', 0, di);
    tel.define('VAC-1', 'reserve', 'Vacuum in the reservoir', 'kPa vac', 0, { ...ai, limits: { lo: 50 } });
    for (const c of [...COMPRESSORS, ...VAC_PUMPS]) {
      tel.define(c.id, 'running', 'Running', '', 0, di);
      tel.define(c.id, 'fault', 'Failed to run', '', 0, di);
      tel.define(c.id, 'run_h', 'Running hours', 'h', 1, { io: 'AV', ...p });
    }
    for (const z of GAS_ZONES)
      for (const g of GASES_IN(z.id)) {
        const L = GAS_LIMITS[g];
        tel.define(z.id, g.toLowerCase(), g === 'VAC' ? 'Vacuum' : `${GAS_LABEL[g]} pressure`, L.unit, 0, { ...ai, limits: { lo: L.lo, hi: L.hi } });
      }
  }
  step(ctx: TickCtx, t: TwinEngine) {
    const s = this.s;
    const dt = ctx.dt;
    const day = dayProfile(t.hour());
    s.o2FlowLmin = 1300 * day + ctx.rng.jitter(8);
    // Oxygen: the liquid oxygen tank needs no electricity. Cylinder banks take over by themselves.
    s.vieLevelPct = Math.max(0, s.vieLevelPct - dt * (ctx.faults.has('o2_vie_low') ? 0.8 : 0.00012));
    const prev = s.source;
    if (s.source === 'VIE' && s.vieLevelPct < 8) s.source = 'BANK_A';
    if (s.source === 'BANK_A') s.bankA = Math.max(0, s.bankA - dt * 0.35);
    if (s.source === 'BANK_A' && s.bankA < 5) s.source = 'BANK_B';
    if (s.source === 'BANK_B') s.bankB = Math.max(0, s.bankB - dt * 0.35);
    if (prev !== s.source) ctx.log({ kind: 'state', severity: 'warning', subsystem: 'medical_gas', assetId: 'O2-MAN', text: `Oxygen supply changed over from ${prev.replace('_', ' ')} to ${s.source.replace('_', ' ')}` });
    const o2 = s.source !== 'BANK_B' || s.bankB > 0;

    // Compressors and vacuum pumps start one after another as pressure falls, and stop when it is restored.
    const power = powered(t, GAS_FEED);
    const ok = (id: string) => !ctx.faults.has('pump_fail', id);
    const onFail = (id: string, next?: string) => ctx.log({ kind: 'state', severity: 'warning', subsystem: 'medical_gas', assetId: id, text: `${id}: failed to run${next ? `, ${next} takes over` : ', no spare left'}` });
    s.airPlantRunning = s.vacPlantRunning = power;
    const need = (v: number, was: number, on: number[], off: number) => {
      if (v >= off) return 0;
      const wanted = on.filter((x) => v < x).length;
      return Math.max(wanted, was);
    };
    s.airNeed = need(s.airReceiverBar, s.airNeed, AIR_ON, AIR_OFF);
    stepDuty(s.compressors, s.airNeed, dt, { power, ok, rotate: true, onFail });
    const ac = s.compressors.items.filter((c) => c.running).length;
    s.airReceiverBar = clamp(s.airReceiverBar + dt * (ac * 0.075 - 0.034 * day), 0, 11);
    if (s.airReceiverBar < 5) s.airReserveOn = s.airReservePct > 1;
    else if (s.airReceiverBar > 7) s.airReserveOn = false;
    if (s.airReserveOn) {
      s.airReservePct = Math.max(0, s.airReservePct - dt * 0.15);
      s.airReceiverBar = Math.max(s.airReceiverBar, 4.9);
      if (s.airReservePct <= 0) s.airReserveOn = false;
    }
    s.vacNeed = need(s.vacReserveKpa, s.vacNeed, VAC_ON, VAC_OFF);
    stepDuty(s.vacPumps, s.vacNeed, dt, { power, ok, rotate: true, onFail });
    const vp = s.vacPumps.items.filter((c) => c.running).length;
    s.vacReserveKpa = clamp(s.vacReserveKpa + dt * (vp * 0.95 - 0.42 * day), 0, 92);

    // Nitrous oxide: change over when the bank in use is empty. Staff replace the empty cylinders later.
    const n = s.n2o;
    n.banks[n.active] = Math.max(0, n.banks[n.active] - dt * 0.14 * day);
    const other = (1 - n.active) as 0 | 1;
    if (n.banks[n.active] < 4 && n.banks[other] > 10) {
      n.active = other;
      n.swapS = 0;
      ctx.log({ kind: 'state', severity: 'info', subsystem: 'medical_gas', assetId: 'N2O-MAN', text: `Nitrous oxide manifold changed over to bank ${other + 1}. Bank ${2 - other} is empty and needs new cylinders` });
    }
    const spare = 1 - n.active;
    if (n.banks[spare] < 10) {
      n.swapS += dt;
      if (n.swapS > 180) {
        n.banks[spare] = 100;
        ctx.log({ kind: 'state', severity: 'ok', subsystem: 'medical_gas', assetId: 'N2O-MAN', text: `Bank ${spare + 1}: empty cylinders replaced` });
      }
    }

    for (const z of s.zones) {
      const leak = ctx.faults.has('gas_pipeline_leak', z.id);
      const to = (g: GasKind, target: number, tau = 8) => (z[g] = Math.max(0, approach(z[g], target, dt, tau) + ctx.rng.jitter(g === 'VAC' ? 0.2 : 0.8)));
      to('O2', o2 ? GAS_LIMITS.O2.nominal - (leak ? 130 : 0) : 0, leak ? 25 : 8);
      to('AIR', Math.min(GAS_LIMITS.AIR.nominal, Math.max(0, s.airReceiverBar - 0.5) * 100));
      to('SA7', Math.min(GAS_LIMITS.SA7.nominal, Math.max(0, s.airReceiverBar - 0.5) * 100));
      to('VAC', Math.min(GAS_LIMITS.VAC.nominal, Math.max(0, s.vacReserveKpa - 5)));
      to('N2O', n.banks[n.active] > 1 ? GAS_LIMITS.N2O.nominal : 0);
    }
    this.write(ctx);
  }
  private write(ctx: TickCtx) {
    const s = this.s;
    const w = writer(ctx);
    const alarm = (on: boolean, assetId: string, code: string, severity: 'info' | 'warning' | 'critical', title: string) => ctx.alarms.set(on, { code, assetId, subsystem: 'medical_gas', severity, title, locationId: 'RM-MGAS' }, ctx);
    w('O2-VIE', 'level', s.vieLevelPct);
    w('O2-VIE', 'line', s.source === 'VIE' ? 10.2 : 0);
    w('O2-VIE', 'flow', s.o2FlowLmin);
    w('O2-MAN', 'source', s.source === 'VIE' ? 'Liquid oxygen' : s.source === 'BANK_A' ? 'Reserve bank A' : 'Reserve bank B');
    w('O2-MAN', 'bank_a', s.bankA);
    w('O2-MAN', 'bank_b', s.bankB);
    w('N2O-MAN', 'bank', `Bank ${s.n2o.active + 1}`);
    w('N2O-MAN', 'bank_1', s.n2o.banks[0]);
    w('N2O-MAN', 'bank_2', s.n2o.banks[1]);
    w('MA-1', 'running', s.airPlantRunning);
    w('MA-1', 'receiver', s.airReceiverBar);
    w('AIR-MAN', 'open', s.airReserveOn);
    w('AIR-MAN', 'contents', s.airReservePct);
    w('VAC-1', 'running', s.vacPlantRunning);
    w('VAC-1', 'reserve', s.vacReserveKpa);
    for (const c of [...s.compressors.items, ...s.vacPumps.items]) {
      w(c.id, 'running', c.running);
      w(c.id, 'fault', c.failed);
      w(c.id, 'run_h', c.runH);
      alarm(c.failed, c.id, 'PUMP_FAIL', 'warning', 'Called to run but not running');
    }
    alarm(s.vieLevelPct < 30, 'O2-VIE', 'VIE_LOW', s.vieLevelPct < 15 ? 'critical' : 'warning', `Liquid oxygen contents low (${Math.round(s.vieLevelPct)}%)`);
    alarm(s.source !== 'VIE', 'O2-MAN', 'O2_ON_RESERVE', 'warning', `Oxygen supplied from ${s.source === 'BANK_A' ? 'reserve bank A' : 'reserve bank B'}`);
    alarm(s.n2o.banks[1 - s.n2o.active] < 10, 'N2O-MAN', 'BANK_EMPTY', 'info', `Nitrous oxide bank ${2 - s.n2o.active} is empty: replace cylinders`);
    alarm(s.airReserveOn, 'AIR-MAN', 'AIR_ON_RESERVE', 'warning', 'Medical air supplied from reserve cylinders');
    alarm(!s.airPlantRunning, 'MA-1', 'PLANT_STOPPED', 'warning', 'Medical air plant has no electrical supply, running on receiver');
    alarm(!s.vacPlantRunning, 'VAC-1', 'PLANT_STOPPED', 'warning', 'Vacuum plant has no electrical supply, running on reservoir');
    for (const z of s.zones) {
      const spec = GAS_ZONES.find((x) => x.id === z.id)!;
      for (const g of GASES_IN(z.id)) {
        const L = GAS_LIMITS[g];
        w(z.id, g.toLowerCase(), z[g]);
        const at = { assetId: z.id, subsystem: 'medical_gas' as const, locationId: spec.departmentIds[0], affectedDepartmentIds: spec.departmentIds };
        ctx.alarms.set(z[g] < L.lo, { ...at, code: `${g}_LOW`, severity: 'critical', title: `${GAS_LABEL[g]} low in ${spec.name} (${Math.round(z[g])} ${L.unit})` }, ctx);
        ctx.alarms.set(z[g] > L.hi, { ...at, code: `${g}_HIGH`, severity: 'warning', title: `${GAS_LABEL[g]} pressure high in ${spec.name}` }, ctx);
      }
    }
  }
  summaries(): SubsystemSummary[] {
    const s = this.s;
    const low = s.zones.filter((z) => GASES_IN(z.id).some((g) => z[g] < GAS_LIMITS[g].lo));
    const failed = [...s.compressors.items, ...s.vacPumps.items].some((c) => c.failed);
    const st: Status = low.length ? 'critical' : s.source !== 'VIE' || !s.airPlantRunning || s.airReserveOn || failed || s.vieLevelPct < 30 ? 'warning' : 'normal';
    return [
      {
        id: 'gas',
        label: 'Medical gas supply',
        route: '/medical-gas',
        status: st,
        detail: `Oxygen from ${s.source === 'VIE' ? 'liquid tank' : s.source.replace('_', ' ').toLowerCase()} · ${low.length ? `${low.length} zone(s) low` : 'all zones in range'}`,
        assetIds: ['O2-VIE', 'O2-MAN', 'N2O-MAN', 'MA-1', 'AIR-MAN', 'VAC-1', ...COMPRESSORS.map((c) => c.id), ...VAC_PUMPS.map((c) => c.id), ...GAS_ZONES.map((z) => z.id)],
      },
    ];
  }
}
