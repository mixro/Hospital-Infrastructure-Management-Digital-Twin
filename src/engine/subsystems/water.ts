import type { Status } from '@/domain/types';
import { WATER } from '@/seed/subsystemAssets';
import type { TickCtx } from '../context';
import type { SubsystemModel, SubsystemSummary, TwinEngine } from '../engine';
import type { Telemetry } from '../telemetry';
import { approach, dayProfile, powered } from './util';

export interface WaterState {
  mainsAvail: boolean;
  mainsFlow: number;
  tanks: { id: string; levelPct: number }[];
  pumps: { id: string; running: boolean; fault?: string }[];
  zones: { id: string; pressureBar: number; flowM3h: number; leak: boolean }[];
  demandM3h: number;
  consumedM3: number;
}

/** Water storage, transfer and distribution. Levels and pressures do not imply potability. */
export class WaterModel implements SubsystemModel {
  id = 'water';
  s!: WaterState;
  constructor() {
    this.reset();
  }
  reset() {
    this.s = {
      mainsAvail: true,
      mainsFlow: WATER.mainsFlowM3h,
      tanks: WATER.tanks.map((t) => ({ id: t.id, levelPct: t.initialPct })),
      pumps: WATER.pumps.map((p) => ({ id: p.id, running: p.id !== 'TP-2' })),
      zones: WATER.zones.map((z) => ({ id: z.id, pressureBar: 3.4, flowM3h: 0, leak: false })),
      demandM3h: WATER.baseDemandM3h,
      consumedM3: 0,
    };
  }
  register(tel: Telemetry) {
    tel.define('WM-1', 'available', 'Mains supply available', '', 0);
    tel.define('WM-1', 'flow', 'Inlet flow', 'm³/h', 1);
    tel.define('WM-1', 'consumed', 'Consumption since start', 'm³', 1);
    for (const t of WATER.tanks) {
      tel.define(t.id, 'level', 'Level', '%', 1, { limits: { lo: 40, loLo: 20 } });
      tel.define(t.id, 'volume', 'Volume', 'm³', 0);
    }
    for (const p of WATER.pumps) {
      tel.define(p.id, 'running', 'Running', '', 0);
      tel.define(p.id, 'state', 'State', '', 0);
    }
    tel.define('UV-1', 'running', 'Treatment skid running', '', 0);
    for (const z of WATER.zones) {
      tel.define(z.id, 'pressure', 'Distribution pressure', 'bar', 2, { limits: { lo: 2, loLo: 1.2 } });
      tel.define(z.id, 'flow', 'Zone flow', 'm³/h', 2);
      tel.define(z.id, 'leak', 'Leak detected', '', 0);
    }
  }
  step(ctx: TickCtx, t: TwinEngine) {
    const s = this.s;
    const dt = ctx.dt;
    s.mainsAvail = !ctx.faults.has('water_main_loss');
    s.mainsFlow = s.mainsAvail ? WATER.mainsFlowM3h + ctx.rng.jitter(0.6) : 0;
    const tk1 = s.tanks[0];
    const tk2 = s.tanks[1];
    const c1 = WATER.tanks[0].capacityM3;
    const c2 = WATER.tanks[1].capacityM3;
    // Pumps: duty transfer pump with automatic standby, booster set.
    const tpPower = powered(t, 'LD-WTR-ESS');
    const [tp1, tp2, bp] = s.pumps;
    tp1.running = tpPower && tk2.levelPct < 92 && tk1.levelPct > 5;
    tp2.running = false;
    bp.running = tpPower;
    const transfer = tp1.running ? 40 : 0;
    s.demandM3h = WATER.baseDemandM3h * dayProfile(ctx.iso) * 1.5 + ctx.rng.jitter(0.5);
    let leakExtra = 0;
    for (const z of s.zones) {
      const spec = WATER.zones.find((x) => x.id === z.id)!;
      z.leak = ctx.faults.has('water_leak', z.id);
      z.flowM3h = s.demandM3h * spec.share + (z.leak ? 6 : 0);
      if (z.leak) leakExtra += 6;
    }
    const out = tk2.levelPct > 0.5 ? s.demandM3h + leakExtra : 0;
    tk1.levelPct = Math.max(0, Math.min(100, tk1.levelPct + (((s.mainsFlow - transfer) * dt) / 3600 / c1) * 100 * 30));
    tk2.levelPct = Math.max(0, Math.min(100, tk2.levelPct + (((transfer - out) * dt) / 3600 / c2) * 100 * 30));
    s.consumedM3 += (out * dt) / 3600;
    for (const z of s.zones) {
      const head = tk2.levelPct > 1 ? (bp.running ? 3.4 : 1.3) : 0.2;
      z.pressureBar = approach(z.pressureBar, head - (z.leak ? 0.9 : 0) + ctx.rng.jitter(0.03), dt, 4);
    }
    this.write(ctx);
  }
  private write(ctx: TickCtx) {
    const s = this.s;
    const w = (a: string, k: string, v: number | string | boolean) => ctx.tel.write(a, k, v, ctx.t, ctx.iso, { runId: ctx.runId });
    w('WM-1', 'available', s.mainsAvail);
    w('WM-1', 'flow', s.mainsFlow);
    w('WM-1', 'consumed', s.consumedM3);
    s.tanks.forEach((tk, i) => {
      w(tk.id, 'level', tk.levelPct);
      w(tk.id, 'volume', (tk.levelPct / 100) * WATER.tanks[i].capacityM3);
      ctx.alarms.set(tk.levelPct < 40, { code: 'TANK_LOW', assetId: tk.id, subsystem: 'water', severity: tk.levelPct < 20 ? 'critical' : 'warning', title: `Tank level low (${Math.round(tk.levelPct)}%)`, locationId: 'RM-WTR' }, ctx);
    });
    for (const p of s.pumps) {
      w(p.id, 'running', p.running);
      w(p.id, 'state', p.fault ? 'FAULT' : p.running ? 'RUNNING' : 'STOPPED');
    }
    const tpPower = s.pumps[2].running;
    ctx.alarms.set(!tpPower, { code: 'PUMPS_NO_POWER', assetId: 'BP-1', subsystem: 'water', severity: 'warning', title: 'Booster and transfer pumps without electrical supply', locationId: 'RM-WTR' }, ctx);
    w('UV-1', 'running', tpPower);
    ctx.alarms.set(!s.mainsAvail, { code: 'MAINS_LOSS', assetId: 'WM-1', subsystem: 'water', severity: 'warning', title: 'Municipal supply lost: hospital running on stored water', locationId: 'RM-WTR' }, ctx);
    for (const z of s.zones) {
      w(z.id, 'pressure', z.pressureBar);
      w(z.id, 'flow', z.flowM3h);
      w(z.id, 'leak', z.leak);
      ctx.alarms.set(z.leak, { code: 'LEAK', assetId: z.id, subsystem: 'water', severity: 'warning', title: 'Abnormal flow / leak detected', locationId: WATER.zones.find((x) => x.id === z.id)!.floorId }, ctx);
      ctx.alarms.set(z.pressureBar < 2, { code: 'LOW_PRESSURE', assetId: z.id, subsystem: 'water', severity: z.pressureBar < 1.2 ? 'critical' : 'warning', title: `Low distribution pressure (${z.pressureBar.toFixed(1)} bar)`, locationId: WATER.zones.find((x) => x.id === z.id)!.floorId }, ctx);
    }
  }
  summaries(): SubsystemSummary[] {
    const s = this.s;
    const low = s.tanks.some((t) => t.levelPct < 20) || s.zones.some((z) => z.pressureBar < 1.2);
    const warn = !s.mainsAvail || s.tanks.some((t) => t.levelPct < 40) || s.zones.some((z) => z.pressureBar < 2 || z.leak);
    const st: Status = low ? 'critical' : warn ? 'warning' : 'normal';
    return [{ id: 'water', label: 'Water tanks & pumps', route: '/water', status: st, detail: `TK-1 ${Math.round(s.tanks[0].levelPct)}% · TK-2 ${Math.round(s.tanks[1].levelPct)}% · ${s.mainsAvail ? 'mains on' : 'mains lost'}`, assetIds: ['WM-1', ...WATER.tanks.map((t) => t.id), ...WATER.pumps.map((p) => p.id), ...WATER.zones.map((z) => z.id)] }];
  }
}
