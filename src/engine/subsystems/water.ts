import type { Status } from '@/domain/types';
import { HWS_CTL, WATER, WATER_CTL } from '@/seed/subsystemAssets';
import type { TickCtx } from '../context';
import type { ControlBank } from '../controls';
import type { SubsystemModel, SubsystemSummary, TwinEngine } from '../engine';
import type { Telemetry } from '../telemetry';
import { approach, clamp, dayProfile, machine, manualAlarms, powered, stepDuty, writer, type DutyGroup, type Machine } from './util';

/** Volumes and temperatures move faster than real life so that a change shows within minutes. */
const TANK_X = 30;
const SUMP_X = 10;
const HEAT_X = 10;
const MAINS_C = 17.5;
const CP = 4.19;
const LEAK_M3H = 14;
/** Pressure gained for each floor below the roof, and what the pressure reducing valves let through. */
const BAR_PER_FLOOR = 0.35;
const PRV_BAR = 4;
const LEVEL: Record<string, number> = { B1: -1, L0: 0, L1: 1, L2: 2, L3: 3, L4: 4 };

export interface WaterState {
  mainsAvail: boolean;
  mainsFlow: number;
  tanks: { id: string; levelPct: number; tempC: number }[];
  transfer: DutyGroup;
  transferM3h: number;
  /** Roof tank level control wants a transfer pump. */
  filling: boolean;
  booster: DutyGroup;
  boosterPct: number;
  assistS: number;
  headerBar: number;
  zones: { id: string; pressureBar: number; flowM3h: number; leak: boolean }[];
  demandM3h: number;
  consumedM3: number;
  calorifiers: { id: string; tempC: number; heaterPct: number; kw: number; fault: boolean }[];
  hotReturn: DutyGroup;
  hotM3h: number;
  hotFlowC: number;
  hotReturnC: number;
  sumpPct: number;
  sumpInM3h: number;
  sewage: DutyGroup;
  sumpPumping: number;
}

/** Cold water storage and boosting, hot water plant and basement drainage. Levels and temperatures do not prove the water is safe to drink. */
export class WaterModel implements SubsystemModel {
  id = 'water';
  s!: WaterState;
  private c!: ControlBank;
  private started = false;
  constructor() {
    this.reset();
  }
  reset() {
    this.started = false;
    const group = (role: string): DutyGroup => ({ lead: 0, items: WATER.pumps.filter((p) => p.role === role).map((p) => machine(p.id)) });
    this.s = {
      mainsAvail: true,
      mainsFlow: 0,
      tanks: WATER.tanks.map((t) => ({ id: t.id, levelPct: t.initialPct, tempC: 18.4 })),
      transfer: group('transfer'),
      transferM3h: 0,
      filling: true,
      booster: group('booster'),
      boosterPct: 0,
      assistS: 0,
      headerBar: 2.8,
      zones: WATER.zones.map((z) => ({ id: z.id, pressureBar: 3.4, flowM3h: 0, leak: false })),
      demandM3h: WATER.baseDemandM3h,
      consumedM3: 0,
      calorifiers: WATER.calorifiers.map((c) => ({ id: c.id, tempC: 62, heaterPct: 0, kw: 0, fault: false })),
      hotReturn: group('hot'),
      hotM3h: 0,
      hotFlowC: 62,
      hotReturnC: 57,
      sumpPct: 35,
      sumpInM3h: 0,
      sewage: group('sewage'),
      sumpPumping: 0,
    };
  }
  /** All pumps of the system, for summaries and lists. */
  pumps(): Machine[] {
    const s = this.s;
    return [...s.transfer.items, ...s.booster.items, ...s.hotReturn.items, ...s.sewage.items];
  }

  register(tel: Telemetry, ctl: ControlBank) {
    this.c = ctl;
    const W = WATER_CTL;
    const H = HWS_CTL;
    const io = (kind: 'AI' | 'AO' | 'DI' | 'DO' | 'AV', controller = 'DDC-WTR') => ({ io: kind, controller });

    ctl.addSetpoint(W, 'press_sp', 'Water pressure leaving the booster', 'bar', 2.8, 1.5, 4, 0.1);
    ctl.addSetpoint(W, 'fill_on', 'Roof tank: start filling at', '%', 65, 30, 85, 5);
    ctl.addSetpoint(W, 'fill_off', 'Roof tank: stop filling at', '%', 90, 60, 95, 5);
    ctl.addSetpoint('SUMP-1', 'on', 'Start pumping at', '%', 60, 30, 80, 5);
    ctl.addSetpoint('SUMP-1', 'off', 'Stop pumping at', '%', 20, 10, 50, 5);
    ctl.addLoop(W, 'press', 'Booster speed: holds water pressure', 'bar', -1, 30, 100, 12, 6);
    ctl.addOutput('WM-1', 'valve', 'Mains inlet valve', 'AO', 20);

    tel.define(W, 'press', 'Pressure leaving the booster', 'bar', 2, { ...io('AI'), limits: { lo: 1.8, loLo: 1 } });
    tel.define(W, 'press_sp', 'Booster pressure setpoint', 'bar', 2, io('AV'));
    tel.define(W, 'demand', 'Hospital water demand', 'm³/h', 1, io('AV'));
    tel.define(W, 'transfer', 'Flow to the roof tank', 'm³/h', 1, io('AI'));
    tel.define('WM-1', 'available', 'Mains supply available', '', 0, io('DI'));
    tel.define('WM-1', 'flow', 'Inlet flow', 'm³/h', 1, io('AI'));
    tel.define('WM-1', 'valve', 'Inlet valve command', '%', 0, io('AO'));
    tel.define('WM-1', 'consumed', 'Consumption since start', 'm³', 1, io('AV'));
    for (const t of WATER.tanks) {
      tel.define(t.id, 'level', 'Level', '%', 1, { ...io('AI'), limits: { lo: 40, loLo: 20 } });
      tel.define(t.id, 'volume', 'Volume', 'm³', 0, io('AV'));
      tel.define(t.id, 'temp', 'Cold water temperature', '°C', 1, { ...io('AI'), limits: { hi: 20, hiHi: 25 } });
    }
    for (const p of WATER.pumps) {
      const d = p.role === 'hot' ? 'DDC-HWS' : 'DDC-WTR';
      ctl.addOutput(p.id, 'start', 'Pump start', 'DO');
      tel.define(p.id, 'start', 'Start command', '', 0, io('DO', d));
      tel.define(p.id, 'running', 'Running', '', 0, io('DI', d));
      tel.define(p.id, 'fault', 'Failed to run', '', 0, io('AV', d));
      tel.define(p.id, 'run_h', 'Running hours', 'h', 1, io('AV', d));
      if (p.role === 'booster') {
        ctl.addOutput(p.id, 'speed', 'Pump speed', 'AO', 8);
        tel.define(p.id, 'speed', 'Speed', '%', 0, io('AO', d));
      }
    }
    tel.define('UV-1', 'running', 'Treatment skid running', '', 0, io('DI'));
    for (const z of WATER.zones) {
      tel.define(z.id, 'pressure', 'Distribution pressure', 'bar', 2, { ...io('AI'), limits: { lo: 2, loLo: 1.2 } });
      tel.define(z.id, 'flow', 'Zone flow', 'm³/h', 2, io('AI'));
      tel.define(z.id, 'leak', 'Leak detected', '', 0, io('AV'));
    }

    const h = 'DDC-HWS';
    ctl.addSetpoint(H, 'store_sp', 'Hot water storage temperature', '°C', 62, 45, 70, 1);
    tel.define(H, 'store_sp', 'Storage temperature setpoint', '°C', 1, io('AV', h));
    tel.define(H, 'flow_t', 'Hot water flow temperature', '°C', 1, { ...io('AI', h), limits: { lo: 60, loLo: 50 } });
    tel.define(H, 'return_t', 'Hot water return temperature', '°C', 1, { ...io('AI', h), limits: { lo: 50, loLo: 45 } });
    tel.define(H, 'use', 'Hot water use', 'm³/h', 1, io('AI', h));
    for (const c of WATER.calorifiers) {
      ctl.addLoop(c.id, 'temp', 'Heater: holds storage temperature', '°C', -1, 0, 100, 20, 300);
      ctl.addOutput(c.id, 'heater', 'Heater power', 'AO', 5);
      tel.define(c.id, 'temp', 'Stored water temperature', '°C', 1, { ...io('AI', h), limits: { lo: 60, loLo: 50 } });
      tel.define(c.id, 'heater', 'Heater power command', '%', 0, io('AO', h));
      tel.define(c.id, 'kw', 'Heater power', 'kW', 0, io('AI', h));
    }
    tel.define('SUMP-1', 'level', 'Sump level', '%', 0, { ...io('AI'), limits: { hi: 80, hiHi: 95 } });
    tel.define('SUMP-1', 'inflow', 'Drainage inflow', 'm³/h', 1, io('AV'));
  }

  step(ctx: TickCtx, t: TwinEngine) {
    const s = this.s;
    const c = this.c;
    const dt = ctx.dt;
    const power = powered(t, WATER.feed);
    const heat = powered(t, WATER.heatFeed);
    const ok = (id: string) => !ctx.faults.has('pump_fail', id);
    const onFail = (id: string, next?: string) => ctx.log({ kind: 'state', severity: 'warning', subsystem: 'water', assetId: id, text: `${id}: commanded on but not running${next ? `, ${next} starts instead` : ', no standby left'}` });
    const duty = { ctl: c, power, ok, onFail };
    const [tk1, tk2] = s.tanks;
    const [cap1, cap2] = WATER.tanks.map((x) => x.capacityM3);
    const hour = t.hour();
    if (!this.started) {
      // Begin with the plant already running, not with a start-up.
      this.started = true;
      c.loops.get(`${WATER_CTL}.press`)!.integ = 86;
      c.out('BP-1.speed').pos = 86;
      s.booster.items[0].running = true;
      for (const k of s.calorifiers) {
        c.loops.get(`${k.id}.temp`)!.integ = 72;
        c.out(`${k.id}.heater`).pos = 72;
      }
    }
    const ambient = 26.5 + 4.5 * Math.sin(((hour - 9) / 24) * 2 * Math.PI);

    // Mains inlet: a modulating valve closes as the ground tank fills.
    s.mainsAvail = !ctx.faults.has('water_main_loss');
    c.drive('WM-1.valve', clamp((95 - tk1.levelPct) * 5, 0, 100));
    const valve = c.move('WM-1.valve', c.out('WM-1.valve').cmd, dt);
    s.mainsFlow = s.mainsAvail ? Math.max(0, (WATER.mainsFlowM3h * valve) / 100 + (valve > 1 ? ctx.rng.jitter(0.4) : 0)) : 0;

    // Roof tank level control with a dead band, so the pumps do not start and stop all the time.
    if (tk2.levelPct <= c.sp(`${WATER_CTL}.fill_on`)) s.filling = true;
    if (tk2.levelPct >= c.sp(`${WATER_CTL}.fill_off`) || tk1.levelPct < 5) s.filling = false;
    stepDuty(s.transfer, s.filling ? 1 : 0, dt, { ...duty, ok: (id) => ok(id) && tk1.levelPct > 3, rotate: true });
    const tpOn = s.transfer.items.filter((p) => p.running).length;
    s.transferM3h = tk2.levelPct >= 99.9 ? 0 : approach(s.transferM3h, tpOn === 0 ? 0 : tpOn === 1 ? WATER.transferM3h : WATER.transferM3h * 1.6, dt, 1);

    // Demand.
    s.demandM3h = WATER.baseDemandM3h * dayProfile(hour) * 1.5 + ctx.rng.jitter(0.5);
    const wet = tk2.levelPct > 0.5 ? 1 : 0;

    // Booster set: speed holds the header pressure, a second pump helps when one is not enough.
    const sp = c.sp(`${WATER_CTL}.press_sp`);
    s.assistS = s.boosterPct > 97 && s.headerBar < sp - 0.15 ? s.assistS + dt : 0;
    const helping = s.booster.items.filter((p) => p.running).length > 1;
    stepDuty(s.booster, s.assistS > 10 || (helping && s.boosterPct > 55) ? 2 : 1, dt, { ...duty, ok: (id) => ok(id) && wet > 0 });
    const run = s.booster.items.filter((p) => p.running);
    const lead = run[0] ?? s.booster.items[s.booster.lead];
    const man = c.out(`${lead.id}.speed`);
    const auto = c.pi(`${WATER_CTL}.press`, s.headerBar, sp, dt, !run.length ? 60 : man.mode === 'manual' ? man.manual : undefined);
    let boost = 0;
    for (const p of s.booster.items) {
      const cmd = c.drive(`${p.id}.speed`, p.running ? auto : 0);
      const pos = c.move(`${p.id}.speed`, p.running ? cmd : 0, dt);
      if (p.running) boost = Math.max(boost, 5 * (pos / 100) ** 2);
    }
    s.boosterPct = run.length ? c.out(`${lead.id}.speed`).pos : 0;
    const q = run.length ? s.demandM3h / run.length : 0;
    const header = wet * Math.max(0.1, 0.3 * (tk2.levelPct / 100) + Math.max(0, boost - 0.0011 * q * q));
    s.headerBar = Math.max(0, approach(s.headerBar, header, dt, 1.5) + ctx.rng.jitter(0.01));

    for (const z of s.zones) {
      const spec = WATER.zones.find((x) => x.id === z.id)!;
      z.leak = ctx.faults.has('water_leak', z.id);
      const target = wet * Math.min(PRV_BAR, s.headerBar + BAR_PER_FLOOR * (4 - LEVEL[spec.floorId])) - (z.leak ? 1.1 : 0);
      z.pressureBar = Math.max(0, approach(z.pressureBar, target, dt, 2) + ctx.rng.jitter(0.01));
      // Taps give less as the pressure falls.
      const draw = Math.sqrt(clamp(z.pressureBar / 2.5, 0, 1));
      z.flowM3h = s.demandM3h * spec.share * draw + (z.leak ? LEAK_M3H : 0);
    }
    const out = wet * s.zones.reduce((n, z) => n + z.flowM3h, 0);
    const lvl = (tk: { levelPct: number }, net: number, cap: number) => clamp(tk.levelPct + ((net * dt) / 3600 / cap) * 100 * TANK_X, 0, 100);
    // Water arriving mixes with what is stored; standing water drifts towards the air temperature.
    const mix = (tk: { levelPct: number; tempC: number }, inflow: number, inC: number, cap: number, ua: number) => {
      const v = Math.max(1, (tk.levelPct / 100) * cap);
      tk.tempC += ((((inflow * TANK_X) / 3600) * (inC - tk.tempC) + ua * (ambient - tk.tempC)) / v) * dt;
    };
    mix(tk1, s.mainsFlow, MAINS_C, cap1, 0.02);
    mix(tk2, s.transferM3h, tk1.tempC, cap2, 0.012);
    tk1.levelPct = lvl(tk1, s.mainsFlow - s.transferM3h, cap1);
    tk2.levelPct = lvl(tk2, s.transferM3h - out, cap2);
    s.consumedM3 += (out * dt) / 3600;

    this.stepHot(ctx, t, dt, { power, heat, ok, onFail, ambient });
    this.stepSump(dt, duty);
    this.write(ctx, power);
  }

  private stepHot(ctx: TickCtx, t: TwinEngine, dt: number, e: { power: boolean; heat: boolean; ok: (id: string) => boolean; onFail: (id: string, next?: string) => void; ambient: number }) {
    const s = this.s;
    const c = this.c;
    const sp = c.sp(`${HWS_CTL}.store_sp`);
    stepDuty(s.hotReturn, 1, dt, { ctl: c, power: e.power, ok: e.ok, onFail: e.onFail });
    const circ = s.hotReturn.items.some((p) => p.running);
    const flowing = s.zones.some((z) => z.pressureBar > 0.5);
    s.hotM3h = flowing ? s.demandM3h * 0.075 : 0;
    // Pipes around the building lose about 15 kW. With the return pump running that heat comes from the calorifiers.
    const pipeKw = circ ? 0.33 * (s.hotFlowC - e.ambient) : 0;
    let elecKw = 0;
    for (const k of s.calorifiers) {
      const spec = WATER.calorifiers.find((x) => x.id === k.id)!;
      k.fault = ctx.faults.has('heater_fail', k.id);
      const o = c.out(`${k.id}.heater`);
      const u = c.pi(`${k.id}.temp`, k.tempC, sp, dt, !e.heat ? 0 : o.mode === 'manual' ? o.manual : undefined);
      const cmd = c.drive(`${k.id}.heater`, e.heat ? u : 0);
      k.heaterPct = c.move(`${k.id}.heater`, e.heat ? cmd : 0, dt);
      // A thermostat separate from the BMS cuts the heater at 75 °C.
      k.kw = k.fault || k.tempC > 75 ? 0 : (spec.kw * k.heaterPct) / 100;
      elecKw += k.kw;
      const drawKw = ((s.hotM3h / s.calorifiers.length) * 1000 * CP * (k.tempC - s.tanks[1].tempC)) / 3600;
      const net = k.kw - drawKw - pipeKw / s.calorifiers.length - 0.02 * (k.tempC - e.ambient);
      k.tempC += ((net * dt) / (spec.volumeM3 * 1000 * CP)) * HEAT_X;
    }
    const mean = s.calorifiers.reduce((n, k) => n + k.tempC, 0) / s.calorifiers.length;
    s.hotFlowC = approach(s.hotFlowC, mean, dt, 5);
    s.hotReturnC = approach(s.hotReturnC, circ ? s.hotFlowC - 5 : 32, dt, circ ? 20 : 240);
    t.elec.demandFactor[WATER.heatFeed] = elecKw / 180;
  }

  private stepSump(dt: number, duty: { ctl: ControlBank; power: boolean; ok: (id: string) => boolean; onFail: (id: string, next?: string) => void }) {
    const s = this.s;
    const c = this.c;
    s.sumpInM3h = s.demandM3h * 0.14;
    if (s.sumpPct >= c.sp('SUMP-1.on')) s.sumpPumping = Math.max(1, s.sumpPumping);
    if (s.sumpPct >= 80) s.sumpPumping = 2;
    if (s.sumpPct <= c.sp('SUMP-1.off')) s.sumpPumping = 0;
    stepDuty(s.sewage, s.sumpPumping, dt, { ...duty, ok: (id) => duty.ok(id) && s.sumpPct > 5, rotate: true });
    const out = s.sewage.items.filter((p) => p.running).length * WATER.sewagePumpM3h;
    s.sumpPct = clamp(s.sumpPct + (((s.sumpInM3h - out) * dt) / 3600 / WATER.sumpM3) * 100 * SUMP_X, 0, 100);
  }

  private write(ctx: TickCtx, power: boolean) {
    const s = this.s;
    const c = this.c;
    const w = writer(ctx);
    const roomOf = (id: string) => (['TK-2', 'BP-1', 'BP-2'].includes(id) ? 'RM-ROOF' : 'RM-WTR');
    const alarm = (on: boolean, assetId: string, code: string, severity: 'info' | 'warning' | 'critical', title: string, locationId = roomOf(assetId)) => ctx.alarms.set(on, { code, assetId, subsystem: 'water', severity, title, locationId }, ctx);
    const W = WATER_CTL;
    const H = HWS_CTL;
    w(W, 'press', s.headerBar);
    w(W, 'press_sp', c.sp(`${W}.press_sp`));
    w(W, 'demand', s.demandM3h);
    w(W, 'transfer', s.transferM3h);
    w('WM-1', 'available', s.mainsAvail);
    w('WM-1', 'flow', s.mainsFlow);
    w('WM-1', 'valve', c.out('WM-1.valve').cmd);
    w('WM-1', 'consumed', s.consumedM3);
    s.tanks.forEach((tk, i) => {
      w(tk.id, 'level', tk.levelPct);
      w(tk.id, 'volume', (tk.levelPct / 100) * WATER.tanks[i].capacityM3);
      w(tk.id, 'temp', tk.tempC);
      alarm(tk.levelPct < 40, tk.id, 'TANK_LOW', tk.levelPct < 20 ? 'critical' : 'warning', `Tank level low (${Math.round(tk.levelPct)}%)`);
      alarm(tk.levelPct > 97, tk.id, 'TANK_HIGH', 'warning', `Tank close to overflowing (${Math.round(tk.levelPct)}%)`);
      alarm(tk.tempC > 20, tk.id, 'COLD_WARM', 'warning', `Stored cold water is too warm (${tk.tempC.toFixed(1)} °C)`);
    });
    for (const p of this.pumps()) {
      w(p.id, 'start', c.out(`${p.id}.start`).cmd > 0);
      w(p.id, 'running', p.running);
      w(p.id, 'fault', p.failed);
      w(p.id, 'run_h', p.runH);
      alarm(p.failed, p.id, 'PUMP_FAIL', 'warning', 'Pump commanded on but not running');
    }
    for (const p of s.booster.items) w(p.id, 'speed', c.out(`${p.id}.speed`).pos);
    alarm(!power, W, 'PUMPS_NO_POWER', 'warning', 'Water pumps without electrical supply');
    w('UV-1', 'running', power);
    alarm(!s.mainsAvail, 'WM-1', 'MAINS_LOSS', 'warning', 'Municipal supply lost: hospital running on stored water');
    for (const z of s.zones) {
      const floor = WATER.zones.find((x) => x.id === z.id)!.floorId;
      w(z.id, 'pressure', z.pressureBar);
      w(z.id, 'flow', z.flowM3h);
      w(z.id, 'leak', z.leak);
      alarm(z.leak, z.id, 'LEAK', 'warning', 'Abnormal flow / leak detected', floor);
      alarm(z.pressureBar < 2, z.id, 'LOW_PRESSURE', z.pressureBar < 1.2 ? 'critical' : 'warning', `Low distribution pressure (${z.pressureBar.toFixed(1)} bar)`, floor);
    }
    w(H, 'store_sp', c.sp(`${H}.store_sp`));
    w(H, 'flow_t', s.hotFlowC);
    w(H, 'return_t', s.hotReturnC);
    w(H, 'use', s.hotM3h);
    for (const k of s.calorifiers) {
      w(k.id, 'temp', k.tempC);
      w(k.id, 'heater', c.out(`${k.id}.heater`).cmd);
      w(k.id, 'kw', k.kw);
      alarm(k.tempC < 57, k.id, 'HWS_COOL', k.tempC < 50 ? 'critical' : 'warning', `Stored hot water too cool (${k.tempC.toFixed(0)} °C): bacteria can grow`);
      alarm(k.tempC > 70, k.id, 'HWS_HOT', 'warning', `Stored hot water too hot (${k.tempC.toFixed(0)} °C): scald risk`);
      alarm(k.fault, k.id, 'HEATER_FAIL', 'warning', 'Heater not producing heat');
    }
    alarm(s.hotReturnC < 50, H, 'HWS_RETURN', 'warning', `Hot water returns too cool (${s.hotReturnC.toFixed(0)} °C)`);
    w('SUMP-1', 'level', s.sumpPct);
    w('SUMP-1', 'inflow', s.sumpInM3h);
    alarm(s.sumpPct > 80, 'SUMP-1', 'SUMP_HIGH', s.sumpPct > 95 ? 'critical' : 'warning', `Sewage sump level high (${Math.round(s.sumpPct)}%)`);
    manualAlarms(ctx, c, 'water', ['WM-1', ...WATER.pumps.map((p) => p.id), ...WATER.calorifiers.map((k) => k.id)], roomOf);
  }

  summaries(): SubsystemSummary[] {
    const s = this.s;
    const low = s.tanks.some((t) => t.levelPct < 20) || s.zones.some((z) => z.pressureBar < 1.2) || s.sumpPct > 95;
    const hotBad = s.calorifiers.some((k) => k.tempC < 57);
    const warn = !s.mainsAvail || hotBad || s.sumpPct > 80 || s.tanks.some((t) => t.levelPct < 40) || s.zones.some((z) => z.pressureBar < 2 || z.leak) || this.pumps().some((p) => p.failed);
    const st: Status = low ? 'critical' : warn ? 'warning' : 'normal';
    return [
      {
        id: 'water',
        label: 'Water, hot water & drainage',
        route: '/water',
        status: st,
        detail: `Roof tank ${Math.round(s.tanks[1].levelPct)}% · hot water ${Math.round(s.hotFlowC)} °C · ${s.mainsAvail ? 'mains on' : 'mains lost'}`,
        assetIds: ['WM-1', WATER_CTL, HWS_CTL, 'UV-1', 'SUMP-1', ...WATER.tanks.map((t) => t.id), ...WATER.pumps.map((p) => p.id), ...WATER.calorifiers.map((k) => k.id), ...WATER.zones.map((z) => z.id)],
      },
    ];
  }
}
