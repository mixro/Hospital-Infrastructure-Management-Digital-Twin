import type { Status } from '@/domain/types';
import { COLD_CTL, CRAC_FEED, CRACS, FRIDGES, ITC_CTL, IT_KW, IT_ROOM } from '@/seed/services';
import type { TickCtx } from '../context';
import type { ControlBank } from '../controls';
import type { SubsystemModel, SubsystemSummary, TwinEngine } from '../engine';
import type { Telemetry } from '../telemetry';
import { approach, clamp, machine, manualAlarms, powered, stepDuty, writer, type DutyGroup } from './util';

export interface Fridge {
  id: string;
  /** Air inside, which moves quickly. */
  airC: number;
  /** The product itself, which moves slowly. This is what matters. */
  productC: number;
  running: boolean;
  failed: boolean;
  failS: number;
  offS: number;
  /** 0 closed, 1 open. */
  door: number;
  doorS: number;
  defrostS: number;
  starts: number;
  /** Degree minutes outside the safe range since start. */
  exposure: number;
  airOutS: number;
}
const DIFF = 1; // K above and below the setpoint
const DEFROST_EVERY = 900;
const DEFROST_S = 70;
const CRAC_KW = 24;

/** Medical fridges and freezers, and the cooling of the IT server room. Temperatures move about 10 times faster than real life. */
export class ColdModel implements SubsystemModel {
  id = 'cold';
  fridges!: Fridge[];
  room!: { tempC: number; rackC: number; itKw: number; valvePct: number; coolKw: number; units: DutyGroup; lastHot: boolean };
  private c!: ControlBank;
  constructor() {
    this.reset();
  }
  reset() {
    this.fridges = FRIDGES.map((f, i) => ({ id: f.id, airC: f.sp + 0.3, productC: f.sp + 0.1, running: i % 2 === 0, failed: false, failS: 0, offS: 99, door: 0, doorS: 0, defrostS: f.defrost ? -200 - i * 90 : -1, starts: 0, exposure: 0, airOutS: 0 }));
    this.room = { tempC: 22, rackC: 34, itKw: IT_KW, valvePct: 75, coolKw: IT_KW, units: { lead: 0, items: CRACS.map(machine) }, lastHot: false };
  }
  register(tel: Telemetry, ctl: ControlBank) {
    this.c = ctl;
    const p = (io: 'AI' | 'AO' | 'DI' | 'DO' | 'AV', controller = COLD_CTL) => ({ io, controller });
    for (const f of FRIDGES) {
      const deep = f.sp < -10;
      ctl.addSetpoint(f.id, 'sp', 'Air temperature', '°C', f.sp, deep ? -40 : -2, deep ? -15 : 12, 0.5);
      ctl.addOutput(f.id, 'comp', 'Compressor', 'DO');
      tel.define(f.id, 'air', 'Air temperature', '°C', 1, p('AI'));
      tel.define(f.id, 'product', 'Product temperature', '°C', 1, { ...p('AI'), limits: { lo: f.lo, hi: f.hi } });
      tel.define(f.id, 'sp', 'Setpoint', '°C', 1, p('AV'));
      tel.define(f.id, 'comp', 'Compressor command', '', 0, p('DO'));
      tel.define(f.id, 'running', 'Compressor running', '', 0, p('DI'));
      tel.define(f.id, 'door', 'Door open', '', 0, p('DI'));
      tel.define(f.id, 'exposure', 'Time outside the safe range', 'min', 1, p('AV'));
    }
    ctl.addSetpoint(IT_ROOM, 'sp', 'Room temperature', '°C', 22, 18, 28, 0.5);
    ctl.addLoop(IT_ROOM, 'cool', 'Cooling valve: holds the room temperature', '°C', 1, 0, 100, 14, 45);
    ctl.addOutput(IT_ROOM, 'valve', 'Cooling valve', 'AO', 15);
    for (const id of CRACS) {
      ctl.addOutput(id, 'start', 'Cooler start', 'DO');
      tel.define(id, 'start', 'Start command', '', 0, p('DO', ITC_CTL));
      tel.define(id, 'running', 'Running', '', 0, p('DI', ITC_CTL));
      tel.define(id, 'fault', 'Failed to run', '', 0, p('AV', ITC_CTL));
      tel.define(id, 'run_h', 'Running hours', 'h', 1, p('AV', ITC_CTL));
    }
    tel.define(IT_ROOM, 'temp', 'Room temperature', '°C', 1, { ...p('AI', ITC_CTL), limits: { hi: 27, hiHi: 32 } });
    tel.define(IT_ROOM, 'temp_sp', 'Room setpoint', '°C', 1, p('AV', ITC_CTL));
    tel.define(IT_ROOM, 'rack', 'Hot aisle behind the servers', '°C', 1, p('AI', ITC_CTL));
    tel.define(IT_ROOM, 'load', 'Heat from the servers', 'kW', 1, p('AI', ITC_CTL));
    tel.define(IT_ROOM, 'valve', 'Cooling valve command', '%', 0, p('AO', ITC_CTL));
  }

  step(ctx: TickCtx, t: TwinEngine) {
    FRIDGES.forEach((spec, i) => this.stepFridge(this.fridges[i], spec, ctx, t));
    this.stepRoom(ctx, t);
    this.write(ctx);
  }

  private stepFridge(f: Fridge, spec: (typeof FRIDGES)[number], ctx: TickCtx, t: TwinEngine) {
    const dt = ctx.dt;
    const c = this.c;
    const power = powered(t, spec.feed);
    // Door: short openings through the day, or left open by a fault.
    const left = ctx.faults.has('door_open', f.id);
    if (f.doorS <= 0 && ctx.rng.next() < (spec.openings / 3600) * dt) f.doorS = 8 + ctx.rng.next() * 12;
    f.doorS = Math.max(0, f.doorS - dt);
    const open = left || f.doorS > 0;
    f.door = approach(f.door, open ? 1 : 0, dt, 1);

    // Defrost: the compressor rests and a heater melts the ice on the coil.
    if (spec.defrost) {
      f.defrostS += dt;
      if (f.defrostS > DEFROST_S) f.defrostS = -DEFROST_EVERY;
    }
    const defrost = !!spec.defrost && f.defrostS >= 0;

    // On/off control with a gap between start and stop, so that the compressor does not start too often.
    const sp = c.sp(`${f.id}.sp`);
    const o = c.out(`${f.id}.comp`);
    let auto = o.auto;
    if (f.airC > sp + DIFF) auto = 1;
    else if (f.airC < sp - DIFF) auto = 0;
    if (defrost) auto = 0;
    const cmd = c.drive(`${f.id}.comp`, auto) > 0;
    const was = f.running;
    f.running = cmd && power && !ctx.faults.has('fridge_fail', f.id);
    c.move(`${f.id}.comp`, f.running ? 1 : 0, dt);
    if (f.running && !was) f.starts++;
    f.failS = cmd && power && !f.running ? f.failS + dt : 0;
    f.failed = f.failS > 8;

    // Heat: through the walls, through the door, from the defrost heater, and out through the coil.
    const span = spec.roomC - spec.sp;
    const wall = (spec.roomC - f.airC) / 1100;
    const door = f.door * (spec.roomC - f.airC) * 0.011;
    const heat = defrost ? span * 0.0022 : 0;
    const cool = f.running ? (span / 1100) * 3.4 : 0;
    const fromProduct = (f.productC - f.airC) / 260;
    f.airC = clamp(f.airC + dt * (wall + door + heat - cool + fromProduct) + ctx.rng.jitter(0.01), -45, spec.roomC);
    f.productC += ((f.airC - f.productC) * dt) / 700;
    const out = f.productC < spec.lo || f.productC > spec.hi;
    if (out) f.exposure += dt / 60;
    f.airOutS = f.airC < spec.lo - 0.5 || f.airC > spec.hi + 0.5 ? f.airOutS + dt : 0;
  }

  private stepRoom(ctx: TickCtx, t: TwinEngine) {
    const dt = ctx.dt;
    const r = this.room;
    const c = this.c;
    const on = powered(t, 'LD-ITC-CRIT');
    // Servers slow down and switch off to protect themselves when it is too hot.
    const want = !on ? 0 : r.tempC > 40 ? IT_KW * 0.35 : IT_KW * (1 + 0.06 * Math.sin(t.t / 90));
    r.itKw = approach(r.itKw, want, dt, 20);
    // One cooler is enough. The second helps when the room is warm.
    const need = r.tempC > 25.5 || (r.lastHot && r.tempC > 23.5) ? 2 : 1;
    r.lastHot = need === 2;
    stepDuty(r.units, need, dt, {
      ctl: c,
      power: powered(t, CRAC_FEED),
      ok: (id) => !ctx.faults.has('pump_fail', id),
      onFail: (id, next) => ctx.log({ kind: 'state', severity: 'warning', subsystem: 'cold', assetId: id, text: `${id}: failed to run${next ? `, ${next} takes over` : ', no spare cooler left'}` }),
    });
    const n = r.units.items.filter((u) => u.running).length;
    const o = c.out(`${IT_ROOM}.valve`);
    const auto = c.pi(`${IT_ROOM}.cool`, r.tempC, c.sp(`${IT_ROOM}.sp`), dt, n === 0 ? r.valvePct : o.mode === 'manual' ? o.manual : undefined);
    r.valvePct = c.move(`${IT_ROOM}.valve`, c.drive(`${IT_ROOM}.valve`, auto), dt);
    r.coolKw = n * CRAC_KW * (r.valvePct / 100) * clamp((r.tempC - 12) / 10, 0, 1.3);
    r.tempC = clamp(r.tempC + (dt * (r.itKw - r.coolKw + (24 - r.tempC) * 0.15)) / 320 + ctx.rng.jitter(0.01), 10, 55);
    r.rackC = approach(r.rackC, r.tempC + (r.itKw / IT_KW) * 12, dt, 15);
  }

  private write(ctx: TickCtx) {
    const w = writer(ctx);
    const at = { subsystem: 'cold' as const };
    this.fridges.forEach((f, i) => {
      const spec = FRIDGES[i];
      w(f.id, 'air', f.airC);
      w(f.id, 'product', f.productC);
      w(f.id, 'sp', this.c.sp(`${f.id}.sp`));
      w(f.id, 'comp', this.c.out(`${f.id}.comp`).cmd > 0);
      w(f.id, 'running', f.running);
      w(f.id, 'door', f.door > 0.3);
      w(f.id, 'exposure', f.exposure);
      const a = { ...at, assetId: f.id, locationId: spec.locationId };
      ctx.alarms.set(f.productC > spec.hi, { ...a, code: 'COLD_WARMED', severity: 'critical', title: `${spec.name}: contents above ${spec.hi} °C, do not use them` }, ctx);
      ctx.alarms.set(f.productC < spec.lo, { ...a, code: 'COLD_FROZEN', severity: 'critical', title: `${spec.name}: contents below ${spec.lo} °C, do not use them` }, ctx);
      ctx.alarms.set(f.airOutS > 150, { ...a, code: 'COLD_AIR', severity: 'warning', title: `${spec.name}: air is ${f.airC > spec.hi ? 'warm' : 'too cold'} (${f.airC.toFixed(1)} °C), contents still safe` }, ctx);
      ctx.alarms.set(f.failed, { ...a, code: 'COMP_FAIL', severity: 'warning', title: `${spec.name}: compressor does not run` }, ctx);
      ctx.alarms.set(ctx.faults.has('door_open', f.id) && f.door > 0.9, { ...a, code: 'FRIDGE_DOOR', severity: 'warning', title: `${spec.name}: door left open` }, ctx);
    });
    const r = this.room;
    w(IT_ROOM, 'temp', r.tempC);
    w(IT_ROOM, 'temp_sp', this.c.sp(`${IT_ROOM}.sp`));
    w(IT_ROOM, 'rack', r.rackC);
    w(IT_ROOM, 'load', r.itKw);
    w(IT_ROOM, 'valve', this.c.out(`${IT_ROOM}.valve`).cmd);
    for (const u of r.units.items) {
      w(u.id, 'start', this.c.out(`${u.id}.start`).cmd > 0);
      w(u.id, 'running', u.running);
      w(u.id, 'fault', u.failed);
      w(u.id, 'run_h', u.runH);
      ctx.alarms.set(u.failed, { ...at, code: 'PUMP_FAIL', assetId: u.id, severity: 'warning', title: 'Called to run but not running', locationId: 'ITC' }, ctx);
    }
    ctx.alarms.set(r.tempC > 27, { ...at, code: 'ITC_HOT', assetId: IT_ROOM, severity: r.tempC > 32 ? 'critical' : 'warning', title: `IT server room is hot (${r.tempC.toFixed(0)} °C)`, locationId: 'ITC' }, ctx);
    manualAlarms(ctx, this.c, 'cold', [...FRIDGES.map((f) => f.id), IT_ROOM, ...CRACS], (id) => FRIDGES.find((f) => f.id === id)?.locationId ?? 'ITC');
  }
  summaries(): SubsystemSummary[] {
    const bad = this.fridges.filter((f, i) => f.productC > FRIDGES[i].hi || f.productC < FRIDGES[i].lo).length;
    const warn = this.fridges.some((f) => f.failed || f.airOutS > 150) || this.room.units.items.some((u) => u.failed) || this.room.tempC > 27;
    const st: Status = bad || this.room.tempC > 32 ? 'critical' : warn ? 'warning' : 'normal';
    return [{ id: 'cold', label: 'Cold storage and IT room', route: '/cold', status: st, detail: bad ? `${bad} store(s) outside the safe range` : `all contents safe · IT room ${this.room.tempC.toFixed(1)} °C`, assetIds: [...FRIDGES.map((f) => f.id), IT_ROOM, ...CRACS] }];
  }
}
