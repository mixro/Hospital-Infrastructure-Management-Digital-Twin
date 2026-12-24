import type { Status } from '@/domain/types';
import { AHUS, CHILLERS, CHW_PUMPS, CW_PUMPS, PLANT_ID, TOWERS, type AhuSpec } from '@/seed/subsystemAssets';
import type { TickCtx } from '../context';
import type { ControlBank } from '../controls';
import type { SubsystemModel, SubsystemSummary, TwinEngine } from '../engine';
import type { Telemetry } from '../telemetry';
import { fireActions } from './fire';
import { approach, powered } from './util';

/**
 * HVAC: a water-cooled chilled water plant, six air handling units and their controllers.
 *
 * The physics are simplified lumped balances (heat, moisture, flow and pressure) with thermal
 * responses compressed so that changes show within minutes. The controllers are real PI loops and
 * sequences acting on those physics, so a manual override, a new setpoint or a fault plays out the
 * way it would on site: nothing on screen is scripted.
 */
export interface AhuState {
  id: string;
  running: boolean;
  /** Off because the time schedule says so, which is not a fault. */
  scheduledOff: boolean;
  /** Stopped by the fire alarm so that it does not spread smoke. */
  fireStop: boolean;
  /** Supply air flow as a fraction of design, and in m³/s. */
  q: number;
  flow: number;
  extractQ: number;
  fanPct: number;
  extractPct: number;
  oaPct: number;
  clgPct: number;
  htgPct: number;
  mixedC: number;
  offCoilC: number;
  supplyC: number;
  returnC: number;
  /** True room temperature. The controller sees `roomSensorC`, which can drift. */
  roomC: number;
  roomSensorC: number;
  /** Moisture content of the room air, g/kg. */
  w: number;
  rh: number;
  dpPa: number;
  staticPa: number;
  filterPa: number;
  /** Resistance of the filter: its pressure drop at design flow, Pa. */
  filterR: number;
  coilKw: number;
  startedT: number;
  devS: number;
  fault?: string;
}
export type ChillerMode = 'OFF' | 'STARTING' | 'RUNNING' | 'TRIPPED' | 'NO_POWER';
export interface ChillerState {
  id: string;
  running: boolean;
  mode: ChillerMode;
  loadPct: number;
  chwSupplyC: number;
  kw: number;
  flowS: number;
  /** Latched high-pressure trip from hot condenser water; resets itself once the water has cooled. */
  hpTrip: boolean;
  fault?: string;
}
export interface PumpState {
  id: string;
  running: boolean;
  /** Commanded on but no running status seen: the controller treats the pump as failed. */
  failed: boolean;
  failS: number;
  speedPct: number;
}
export interface TowerState {
  id: string;
  running: boolean;
  speedPct: number;
  fault?: string;
}
export interface HvacState {
  ahus: AhuState[];
  chillers: ChillerState[];
  pumps: PumpState[];
  cwPumps: PumpState[];
  towers: TowerState[];
  /** Outdoor air. */
  ambientC: number;
  ambientRh: number;
  wetBulbC: number;
  /** Chilled water supply/return, condenser water to/from chillers, °C. */
  chwsC: number;
  chwrC: number;
  cwsC: number;
  cwrC: number;
  chwFlow: number; // L/s
  cwFlow: number;
  chwDpKpa: number;
  loadKw: number;
  coolingKw: number;
  plantKw: number;
  /** Chillers the sequencer wants, with its stage timers. */
  stage: number;
  upS: number;
  downS: number;
  hour: number;
}

/** What the physics need from outside, so the model can also be settled to steady state at reset. */
interface Env {
  hour: number;
  t: number;
  powered: (feed: string) => boolean;
  has: TickCtx['faults']['has'];
  /** Units the fire panel has stopped. This interlock acts below the BMS, so manual cannot defeat it. */
  fireStop: string[];
  jitter: (a: number) => number;
}

const AMBIENT_W = 14.5; // g/kg, outdoor moisture content
const CP = 4.19;
const PUMP_LS = 28; // design flow of one chilled water pump
const SETTLE_S = 4200;
const START_INHIBIT_S = 1800;

/** Saturation moisture content at `c` °C, g/kg. */
const wSat = (c: number) => {
  const es = 6.112 * Math.exp((17.62 * c) / (243.12 + c));
  return (622 * es) / (1013 - es);
};
const rhOf = (w: number, c: number) => Math.max(5, Math.min(100, (w / wSat(c)) * 100));
const specOf = (id: string): AhuSpec => AHUS.find((x) => x.id === id)!;
/** Room sensor error injected by the `sensor_drift` fault. */
const DRIFT_K = -3;

export class HvacModel implements SubsystemModel {
  id = 'hvac';
  s!: HvacState;
  private c!: ControlBank;
  private settled = false;

  constructor() {
    this.reset();
  }

  reset() {
    this.settled = false;
    const pump = (p: { id: string }): PumpState => ({ id: p.id, running: false, failed: false, failS: 0, speedPct: 0 });
    this.s = {
      ambientC: 28,
      ambientRh: 60,
      wetBulbC: 23,
      chwsC: 7,
      chwrC: 12,
      cwsC: 28,
      cwrC: 32,
      chwFlow: 0,
      cwFlow: 0,
      chwDpKpa: 0,
      loadKw: 0,
      coolingKw: 0,
      plantKw: 0,
      stage: 1,
      upS: 0,
      downS: 0,
      hour: 12,
      ahus: AHUS.map((a, i) => ({
        id: a.id, running: false, scheduledOff: false, fireStop: false, q: 0, flow: 0, extractQ: 0, fanPct: 0, extractPct: 0, oaPct: a.oaMinPct, clgPct: 0, htgPct: 0,
        mixedC: 25, offCoilC: 14, supplyC: 15, returnC: a.zone.tempSet + 0.5, roomC: a.zone.tempSet, roomSensorC: a.zone.tempSet, w: 8.5, rh: 55,
        dpPa: 0, staticPa: 0, filterPa: 0, filterR: 110 + i * 14, coilKw: 0, startedT: -1e9, devS: 0,
      })),
      chillers: CHILLERS.map((c) => ({ id: c.id, running: false, mode: 'OFF', loadPct: 0, chwSupplyC: 7, kw: 0, flowS: 0, hpTrip: false })),
      pumps: CHW_PUMPS.map(pump),
      cwPumps: CW_PUMPS.map(pump),
      towers: TOWERS.map((x) => ({ id: x.id, running: false, speedPct: 0 })),
    };
  }

  register(tel: Telemetry, ctl: ControlBank) {
    this.c = ctl;
    const P = PLANT_ID;
    const ddc = 'DDC-CHW';
    const io = (kind: 'AI' | 'AO' | 'DI' | 'DO' | 'AV', controller = ddc) => ({ io: kind, controller });

    ctl.addSetpoint(P, 'chws_sp', 'Chilled water supply temperature', '°C', 6.5, 5, 12);
    ctl.addSetpoint(P, 'cws_sp', 'Condenser water temperature to chillers', '°C', 28, 24, 32);
    ctl.addSetpoint(P, 'dp_sp', 'Chilled water differential pressure', 'kPa', 150, 60, 200, 10);
    ctl.addLoop(P, 'dp', 'Pump speed: holds loop pressure', 'kPa', -1, 30, 100, 0.12, 15);
    ctl.addLoop(P, 'cws', 'Tower fan speed: holds condenser water temperature', '°C', 1, 20, 100, 12, 120);
    tel.define(P, 'chws', 'Chilled water supply temperature', '°C', 1, { ...io('AI'), limits: { hi: 9, hiHi: 12 } });
    tel.define(P, 'chws_sp', 'Chilled water supply setpoint', '°C', 1, io('AV'));
    tel.define(P, 'chwr', 'Chilled water return temperature', '°C', 1, io('AI'));
    tel.define(P, 'flow', 'Chilled water flow', 'L/s', 1, io('AI'));
    tel.define(P, 'dp', 'Chilled water differential pressure', 'kPa', 0, io('AI'));
    tel.define(P, 'cws', 'Condenser water to chillers', '°C', 1, { ...io('AI'), limits: { hi: 33, hiHi: 38 } });
    tel.define(P, 'cwr', 'Condenser water from chillers', '°C', 1, io('AI'));
    tel.define(P, 'oat', 'Outdoor air temperature', '°C', 1, io('AI'));
    tel.define(P, 'oarh', 'Outdoor air humidity', '%', 0, io('AI'));
    tel.define(P, 'load', 'Cooling load', 'kW', 0, io('AV'));
    tel.define(P, 'kw', 'Plant electrical power', 'kW', 0, io('AI'));
    tel.define(P, 'cop', 'Plant efficiency (cooling ÷ electricity)', '', 2, io('AV'));

    for (const c of CHILLERS) {
      ctl.addOutput(c.id, 'enable', 'Chiller enable', 'DO');
      tel.define(c.id, 'enable', 'Enable command', '', 0, io('DO'));
      tel.define(c.id, 'running', 'Running', '', 0, io('DI'));
      tel.define(c.id, 'state', 'State', '', 0);
      tel.define(c.id, 'load', 'Chiller load', '%', 0, { ...io('AI') });
      tel.define(c.id, 'chw_supply', 'Leaving chilled water', '°C', 1, { ...io('AI') });
      tel.define(c.id, 'kw', 'Compressor power', 'kW', 0, io('AI'));
    }
    for (const p of [...CHW_PUMPS, ...CW_PUMPS]) {
      const chw = p.id.startsWith('CHWP');
      ctl.addOutput(p.id, 'start', 'Pump start', 'DO');
      tel.define(p.id, 'start', 'Start command', '', 0, io('DO'));
      tel.define(p.id, 'running', 'Running', '', 0, io('DI'));
      if (chw) {
        ctl.addOutput(p.id, 'speed', 'Pump speed', 'AO', 15);
        tel.define(p.id, 'speed', 'Speed', '%', 0, io('AO'));
      }
    }
    for (const x of TOWERS) {
      ctl.addOutput(x.id, 'fan', 'Tower fan speed', 'AO', 20);
      tel.define(x.id, 'fan', 'Fan speed', '%', 0, io('AO'));
      tel.define(x.id, 'running', 'Fan running', '', 0, io('DI'));
    }

    for (const a of AHUS) {
      const z = a.zone;
      const d = `DDC-${a.id}`;
      ctl.addSchedule(a.id, 'Operating hours', a.schedule);
      ctl.addSetpoint(a.id, 'room_sp', 'Room temperature', '°C', z.tempSet, 16, 28);
      ctl.addSetpoint(a.id, 'rh_sp', 'Room humidity limit', '%', a.rhSet, 40, 70, 1);
      if (z.dpMinPa) ctl.addSetpoint(a.id, 'dp_sp', 'Room pressure', 'Pa', z.dpSetPa, 0, 40, 1);
      ctl.addSetpoint(a.id, 'static_sp', 'Supply duct pressure', 'Pa', 350, 150, 450, 10);
      ctl.addSetpoint(a.id, 'oa_sp', 'Outdoor air share', '%', a.oaMinPct, 0, 100, 5);
      ctl.addLoop(a.id, 'room', 'Room temperature: sets the supply air target', '°C', -1, 12, 26, 2, 400);
      ctl.addLoop(a.id, 'sat', 'Supply air temperature: drives cooling valve and reheat', '°C', 1, -100, 100, 2.5, 50);
      ctl.addLoop(a.id, 'rh', 'Humidity: opens the cooling valve further to dry the air', '%', 1, 0, 100, 4, 300);
      ctl.addLoop(a.id, 'static', 'Duct pressure: drives supply fan speed', 'Pa', -1, 20, 100, 0.05, 8);
      if (z.dpMinPa) ctl.addLoop(a.id, 'dp', 'Room pressure: drives extract fan speed', 'Pa', 1, 0, 100, 4 / z.dpSetPa, 8);
      ctl.addOutput(a.id, 'fan_en', 'Fans start', 'DO');
      ctl.addOutput(a.id, 'fan', 'Supply fan speed', 'AO', 15);
      ctl.addOutput(a.id, 'extract', 'Extract fan speed', 'AO', 15);
      ctl.addOutput(a.id, 'oa_damper', 'Outdoor air damper', 'AO', 30);
      ctl.addOutput(a.id, 'clg_valve', 'Cooling valve', 'AO', 40);
      ctl.addOutput(a.id, 'reheat', 'Reheat coil', 'AO', 10);

      tel.define(a.id, 'fan_en', 'Fans start command', '', 0, io('DO', d));
      tel.define(a.id, 'running', 'Fan running', '', 0, io('DI', d));
      tel.define(a.id, 'fan', 'Supply fan speed', '%', 0, io('AO', d));
      tel.define(a.id, 'extract', 'Extract fan speed', '%', 0, io('AO', d));
      tel.define(a.id, 'oa_damper', 'Outdoor air damper', '%', 0, io('AO', d));
      tel.define(a.id, 'clg_valve', 'Cooling valve command', '%', 0, io('AO', d));
      tel.define(a.id, 'clg_fb', 'Cooling valve position', '%', 0, io('AI', d));
      tel.define(a.id, 'reheat', 'Reheat output', '%', 0, io('AO', d));
      tel.define(a.id, 'room', `Room temperature (${z.name})`, '°C', 1, { ...io('AI', d), limits: { lo: z.tempBand[0], hi: z.tempBand[1] } });
      tel.define(a.id, 'room_sp', 'Room temperature setpoint', '°C', 1, io('AV', d));
      tel.define(a.id, 'supply', 'Supply air temperature', '°C', 1, io('AI', d));
      tel.define(a.id, 'supply_sp', 'Supply air target (from room loop)', '°C', 1, io('AV', d));
      tel.define(a.id, 'mixed', 'Mixed air temperature', '°C', 1, io('AI', d));
      tel.define(a.id, 'return', 'Return air temperature', '°C', 1, io('AI', d));
      tel.define(a.id, 'rh', 'Relative humidity', '%', 0, { ...io('AI', d), limits: { lo: z.rhBand[0], hi: z.rhBand[1] } });
      tel.define(a.id, 'static', 'Supply duct pressure', 'Pa', 0, io('AI', d));
      tel.define(a.id, 'airflow', 'Supply air flow', 'm³/s', 1, io('AI', d));
      tel.define(a.id, 'dp', 'Room pressure differential', 'Pa', 1, { ...io('AI', d), ...(z.dpMinPa ? { limits: { lo: z.dpMinPa } } : {}) });
      tel.define(a.id, 'filter', 'Filter differential pressure', 'Pa', 0, { ...io('AI', d), limits: { hi: 250, hiHi: 320 } });
    }
  }

  step(ctx: TickCtx, t: TwinEngine) {
    const hour = t.hour();
    if (!this.settled) {
      // Start from a steady plant, not from a cold one, so a reset does not begin with a pull-down.
      this.settled = true;
      const env: Env = { hour, t: ctx.t - SETTLE_S, powered: () => true, has: () => false, fireStop: [], jitter: () => 0 };
      for (let i = 0; i < SETTLE_S; i++) {
        env.t += 1;
        this.simulate(1, env);
      }
      for (const a of this.s.ahus) a.startedT = -1e9;
    }
    if (ctx.dt > 0)
      this.simulate(ctx.dt, { hour, t: ctx.t, powered: (f) => powered(t, f), has: (k, target) => ctx.faults.has(k, target), fireStop: fireActions(t)?.ahuStop ?? [], jitter: (a) => ctx.rng.jitter(a) });
    else this.refreshStatus((f) => powered(t, f));
    t.elec.demandFactor['LD-CHL-N'] = this.s.plantKw / 240;
    this.write(ctx);
  }

  /** At dt = 0 (reset) only the supply state can have changed. */
  private refreshStatus(on: (feed: string) => boolean) {
    for (const a of this.s.ahus) if (!on(specOf(a.id).feed)) a.running = false;
  }

  private simulate(dt: number, env: Env) {
    const s = this.s;
    s.hour = env.hour;
    s.ambientC = 26.5 + 4.5 * Math.sin(((env.hour - 9) / 24) * 2 * Math.PI);
    s.ambientRh = rhOf(AMBIENT_W, s.ambientC);
    s.wetBulbC = 22 + 0.35 * (s.ambientC - 26);
    for (const a of s.ahus) this.stepAhu(a, dt, env);
    this.stepPlant(dt, env);
  }

  // -------------------------------------------------------------------------
  // Air handling unit and its controller
  // -------------------------------------------------------------------------
  private stepAhu(a: AhuState, dt: number, env: Env) {
    const c = this.c;
    const s = this.s;
    const spec = specOf(a.id);
    const id = a.id;
    const z = spec.zone;
    const fanFail = env.has('ahu_fan_fail', id);

    // Start/stop: time schedule, then operator override, then supply and fan health.
    const sched = c.scheduleOn(id, env.hour);
    const want = c.drive(`${id}.fan_en`, sched ? 1 : 0) > 0;
    c.move(`${id}.fan_en`, want ? 1 : 0, dt);
    const was = a.running;
    a.fireStop = env.fireStop.includes(id);
    a.running = want && env.powered(spec.feed) && !fanFail && !a.fireStop;
    a.fault = fanFail ? 'Supply fan failure' : undefined;
    a.scheduledOff = !want && !sched;
    if (a.running && !was) a.startedT = env.t;
    const on = a.running;

    // Room sensor as the controller sees it.
    a.roomSensorC = a.roomC + (env.has('sensor_drift', id) ? DRIFT_K : 0);

    // Fans. The supply fan holds duct pressure; the extract fan holds room pressure or tracks supply.
    const fanO = c.out(`${id}.fan`);
    const fanAuto = c.pi(`${id}.static`, a.staticPa, c.sp(`${id}.static_sp`), dt, on ? (fanO.mode === 'manual' ? fanO.manual : undefined) : 60);
    const fanCmd = c.drive(`${id}.fan`, on ? fanAuto : 0);
    a.fanPct = c.move(`${id}.fan`, on ? fanCmd : 0, dt);
    const exO = c.out(`${id}.extract`);
    const exAuto = z.dpMinPa
      ? c.pi(`${id}.dp`, a.dpPa, c.sp(`${id}.dp_sp`), dt, on ? (exO.mode === 'manual' ? exO.manual : undefined) : 60)
      : Math.min(100, (a.q * 0.97 * 100) / 1.1);
    const exCmd = c.drive(`${id}.extract`, on ? exAuto : 0);
    a.extractPct = c.move(`${id}.extract`, on ? exCmd : 0, dt);

    // Air flow follows the fan law against duct, coil and filter resistance.
    a.filterR = approach(a.filterR, env.has('filter_blocked', id) ? 420 : Math.min(a.filterR, 200), dt, 25);
    a.q = (a.fanPct / 100) * Math.sqrt(900 / (500 + a.filterR));
    a.flow = a.q * spec.flow;
    a.extractQ = (a.extractPct / 100) * 1.1;
    a.staticPa = approach(a.staticPa, 350 * a.q * a.q + (on ? env.jitter(2) : 0), dt, 3);
    a.filterPa = a.filterR * a.q * a.q;
    const dpK = (z.dpMinPa ? z.dpSetPa : 10) / 0.1;
    a.dpPa = approach(a.dpPa, dpK * (a.q - a.extractQ), dt, 6) + (on && z.dpMinPa ? env.jitter(0.15) : 0);

    // Dampers and coils.
    const oaCmd = c.drive(`${id}.oa_damper`, on ? c.sp(`${id}.oa_sp`) : 0);
    a.oaPct = c.move(`${id}.oa_damper`, oaCmd, dt);
    const satSp = c.pi(`${id}.room`, a.roomSensorC, c.sp(`${id}.room_sp`), dt, on ? undefined : 16);
    const clgO = c.out(`${id}.clg_valve`);
    const u = c.pi(`${id}.sat`, a.supplyC, satSp, dt, !on ? 0 : clgO.mode === 'manual' ? clgO.manual : undefined);
    const dry = c.pi(`${id}.rh`, a.rh, c.sp(`${id}.rh_sp`), dt, on ? undefined : 0);
    const clgCmd = c.drive(`${id}.clg_valve`, on ? Math.max(u, dry, 0) : 0);
    const stuck = env.has('valve_stuck', id);
    a.clgPct = c.move(`${id}.clg_valve`, stuck ? 10 : clgCmd, dt);
    a.devS = Math.abs(clgCmd - a.clgPct) > 20 ? a.devS + dt : 0;
    // The reheat element is interlocked with air flow.
    const htgCmd = c.drive(`${id}.reheat`, on ? Math.max(-u, 0) : 0);
    a.htgPct = c.move(`${id}.reheat`, a.q > 0.2 && env.powered(spec.feed) ? htgCmd : 0, dt);

    // Air side: mix, cool and dry, reheat, supply.
    const oa = a.oaPct / 100;
    a.returnC = a.roomC + 0.5;
    a.mixedC = approach(a.mixedC, oa * s.ambientC + (1 - oa) * a.returnC, dt, 10);
    const wMix = oa * AMBIENT_W + (1 - oa) * a.w;
    const water = Math.min(1.1, Math.sqrt(Math.max(0, s.chwDpKpa) / 150));
    const eps = 0.92 * Math.pow(Math.min(1, (a.clgPct / 100) * water), 0.8);
    const offTarget = a.mixedC - eps * Math.max(0, a.mixedC - s.chwsC);
    a.offCoilC = approach(a.offCoilC, on ? offTarget : a.roomC, dt, on ? 15 : 200);
    const wSup = Math.min(wMix, 0.95 * wSat(a.offCoilC));
    a.supplyC = approach(a.supplyC, on ? a.offCoilC + 1 + (0.1 * a.htgPct) / Math.max(0.3, a.q) : a.roomC, dt, on ? 12 : 200);
    a.coilKw = on ? Math.max(0, 1.2 * a.flow * (a.mixedC - a.offCoilC) + 3 * a.flow * (wMix - wSup)) : 0;

    // Room: heat and moisture balance, in K and g/kg per second.
    const day = 0.75 + 0.25 * Math.max(0, Math.sin(((env.hour - 6) / 24) * 2 * Math.PI));
    // Lights, people and equipment are mostly off in a scheduled-off area.
    const gain = spec.gainK * day * (a.scheduledOff ? 0.2 : on ? 1 : 0.6);
    a.roomC += (dt / 300) * (a.q * (a.supplyC - a.roomC) + gain + 0.3 * (s.ambientC - a.roomC)) + env.jitter(0.004);
    a.w += (dt / 300) * (a.q * (wSup - a.w) + 0.5 * day + 0.03 * (AMBIENT_W - a.w));
    a.rh = rhOf(a.w, a.roomC);
  }

  // -------------------------------------------------------------------------
  // Chilled water plant and its sequencer
  // -------------------------------------------------------------------------
  private stepPumps(list: PumpState[], need: number, dt: number, env: Env) {
    const c = this.c;
    let left = need;
    for (const p of list) {
      const on = env.powered('LD-CHL-N');
      const broken = env.has('pump_fail', p.id);
      const o = c.out(`${p.id}.start`);
      // Duty/standby: the first healthy pumps are used, a failed one is skipped.
      const auto = left > 0 && !p.failed && !(o.mode === 'manual' && !o.manual);
      if (auto) left--;
      const cmd = c.drive(`${p.id}.start`, auto ? 1 : 0) > 0;
      c.move(`${p.id}.start`, cmd ? 1 : 0, dt);
      p.running = cmd && on && !broken;
      p.failS = cmd && on && broken ? p.failS + dt : 0;
      if (p.failS >= 5) p.failed = true;
      if (!broken) p.failed = false;
    }
  }

  private stepPlant(dt: number, env: Env) {
    const c = this.c;
    const s = this.s;
    const P = PLANT_ID;
    const chwSp = c.sp(`${P}.chws_sp`);
    const feedOn = env.powered('LD-CHL-N');

    // Sequencer: is cooling wanted, and by how many chillers?
    const wanted = s.ahus.some((a) => a.running && a.clgPct > 5);
    const runningN = s.chillers.filter((x) => x.running).length;
    const cap = this.capacity();
    s.upS = runningN && s.chwsC > chwSp + 1 && s.coolingKw > 0.9 * cap * runningN ? s.upS + dt : 0;
    s.downS = runningN > 1 && s.coolingKw < 0.75 * cap * (runningN - 1) ? s.downS + dt : 0;
    if (s.stage < CHILLERS.length && s.upS >= 60) {
      s.stage++;
      s.upS = 0;
    } else if (s.stage > 1 && s.downS >= 300) {
      s.stage--;
      s.downS = 0;
    }
    let left = wanted ? s.stage : 0;
    let called = 0;
    for (const ch of s.chillers) {
      const o = c.out(`${ch.id}.enable`);
      const tripped = env.has('chiller_trip', ch.id);
      if (ch.hpTrip && s.cwsC < 31) ch.hpTrip = false;
      if (ch.running && s.cwrC > 44) ch.hpTrip = true;
      ch.fault = tripped ? 'Compressor trip' : ch.hpTrip ? 'High condenser pressure trip' : undefined;
      const auto = left > 0 && !ch.fault && !(o.mode === 'manual' && !o.manual);
      if (auto) left--;
      const cmd = c.drive(`${ch.id}.enable`, auto ? 1 : 0) > 0;
      c.move(`${ch.id}.enable`, cmd ? 1 : 0, dt);
      if (cmd && !ch.fault) called++;
      // Water must be proven on both sides for 10 s before the compressor may start.
      const flowOk = s.pumps.some((p) => p.running) && s.cwPumps.some((p) => p.running) && s.chwFlow > 3;
      ch.flowS = cmd && flowOk ? ch.flowS + dt : 0;
      ch.mode = ch.fault ? 'TRIPPED' : !feedOn ? 'NO_POWER' : !cmd ? 'OFF' : ch.flowS >= 10 ? 'RUNNING' : 'STARTING';
      ch.running = ch.mode === 'RUNNING';
    }
    // One chilled water pump keeps circulating while the AHUs want cooling, using the cold left in the loop.
    this.stepPumps(s.pumps, Math.max(called, wanted ? 1 : 0), dt, env);
    this.stepPumps(s.cwPumps, called, dt, env);

    // Chilled water hydraulics: pump curve against the opening of the AHU valves plus a small bypass.
    const manualSpeed = s.pumps.filter((p) => p.running).map((p) => c.out(`${p.id}.speed`));
    const speed = c.pi(`${P}.dp`, s.chwDpKpa, c.sp(`${P}.dp_sp`), dt, !manualSpeed.length ? 50 : manualSpeed.every((o) => o.mode === 'manual') ? manualSpeed[0].manual : undefined);
    let sum2 = 0;
    let n = 0;
    for (const p of s.pumps) {
      const cmd = c.drive(`${p.id}.speed`, p.running ? speed : 0);
      p.speedPct = c.move(`${p.id}.speed`, p.running ? cmd : 0, dt);
      if (p.speedPct > 1) {
        n++;
        sum2 += (p.speedPct / 100) ** 2;
      }
    }
    const open = s.ahus.reduce((g, a) => g + (a.clgPct / 100) * AHU_LS.get(a.id)!, 4);
    const g2 = (open * open) / 150;
    const head = n ? 230 * (sum2 / n) : 0;
    const f2 = n ? head / (1 / g2 + 70 / (n * PUMP_LS) ** 2) : 0;
    s.chwFlow = Math.sqrt(f2);
    s.chwDpKpa = approach(s.chwDpKpa, f2 / g2 + (n ? env.jitter(0.6) : 0), dt, 3);

    // Heat balance on the loop.
    s.loadKw = s.ahus.reduce((k, a) => k + a.coilKw, 0);
    const cpF = CP * Math.max(1, s.chwFlow);
    s.chwrC = approach(s.chwrC, s.chwFlow > 1 ? s.chwsC + Math.min(14, s.loadKw / cpF) : s.chwsC, dt, 30);
    const live = s.chillers.filter((x) => x.running).length;
    const need = Math.max(0, cpF * (s.chwrC - chwSp));
    s.coolingKw = live ? Math.min(need, live * cap, cpF * 8) : 0;
    const supplyTarget = s.chwFlow > 1 ? s.chwrC - s.coolingKw / cpF : 24;
    s.chwsC = approach(s.chwsC, Math.min(26, supplyTarget), dt, s.chwFlow > 1 ? (live ? 40 : 90) : 1800);

    // Heat rejection: condenser water and cooling towers.
    const cop = Math.max(2.5, 5.4 - 0.09 * (s.cwsC - 28));
    const compKw = s.coolingKw / cop;
    const heat = s.coolingKw + compKw;
    s.cwFlow = s.cwPumps.filter((p) => p.running).length * 42;
    const fanSp = c.pi(`${P}.cws`, s.cwsC, c.sp(`${P}.cws_sp`), dt, live ? undefined : 20);
    let reject = 0;
    for (const x of s.towers) {
      const broken = env.has('tower_fan_fail', x.id);
      const cmd = c.drive(`${x.id}.fan`, live ? fanSp : 0);
      x.fault = broken ? 'Tower fan failure' : undefined;
      x.speedPct = c.move(`${x.id}.fan`, feedOn && !broken ? cmd : 0, dt);
      x.running = x.speedPct > 1;
      // Without its fan a tower still rejects a little heat by natural draught.
      reject += 880 * (0.12 + 0.88 * (x.speedPct / 100));
    }
    s.cwsC = approach(s.cwsC, s.cwFlow ? s.wetBulbC + (4.5 * heat) / reject : s.wetBulbC + 3, dt, s.cwFlow ? 120 : 900);
    s.cwrC = approach(s.cwrC, s.cwFlow ? s.cwsC + heat / (CP * s.cwFlow) : heat > 0 ? 50 : s.cwsC, dt, 30);

    for (const ch of s.chillers) {
      ch.loadPct = ch.running ? (s.coolingKw / live / 700) * 100 : 0;
      ch.kw = ch.running ? compKw / live : 0;
      ch.chwSupplyC = approach(ch.chwSupplyC, ch.running ? s.chwsC : s.chwrC, dt, 20);
    }
    s.plantKw = compKw + s.pumps.reduce((k, p) => k + 15 * (p.speedPct / 100) ** 3, 0) + s.cwPumps.filter((p) => p.running).length * 11 + s.towers.reduce((k, x) => k + 9 * (x.speedPct / 100) ** 3, 0);
  }

  /** Cooling one chiller can deliver: falls as condenser water gets hotter. */
  private capacity() {
    return 700 * Math.max(0.6, Math.min(1.05, 1 - 0.02 * (this.s.cwsC - 29)));
  }

  // -------------------------------------------------------------------------
  // Telemetry and alarms
  // -------------------------------------------------------------------------
  private write(ctx: TickCtx) {
    const s = this.s;
    const c = this.c;
    const w = (a: string, k: string, v: number | boolean | string) => ctx.tel.write(a, k, v, ctx.t, ctx.iso, { runId: ctx.runId });
    const alarm = (on: boolean, assetId: string, code: string, severity: 'info' | 'warning' | 'critical', title: string, extra: { locationId?: string; affectedDepartmentIds?: string[] } = {}) =>
      ctx.alarms.set(on, { code, assetId, subsystem: 'hvac', severity, title, locationId: 'RM-HVAC', ...extra }, ctx);
    const manual = (id: string, extra = {}) => {
      const o = c.overridden(id);
      alarm(o.length > 0, id, 'MANUAL', 'info', `In manual: ${o.map((x) => x.label.toLowerCase()).join(', ')}`, extra);
    };

    const P = PLANT_ID;
    w(P, 'chws', s.chwsC);
    w(P, 'chws_sp', c.sp(`${P}.chws_sp`));
    w(P, 'chwr', s.chwrC);
    w(P, 'flow', s.chwFlow);
    w(P, 'dp', s.chwDpKpa);
    w(P, 'cws', s.cwsC);
    w(P, 'cwr', s.cwrC);
    w(P, 'oat', s.ambientC);
    w(P, 'oarh', s.ambientRh);
    w(P, 'load', s.loadKw);
    w(P, 'kw', s.plantKw);
    w(P, 'cop', s.plantKw > 1 ? s.coolingKw / s.plantKw : 0);
    alarm(s.chwsC > 10 && s.ahus.some((a) => a.running), P, 'CHW_HIGH', 'warning', `Chilled water supply warm (${s.chwsC.toFixed(1)} °C)`);
    alarm(s.cwsC > 33, P, 'CW_HIGH', 'warning', `Condenser water hot (${s.cwsC.toFixed(1)} °C)`);

    for (const x of s.chillers) {
      w(x.id, 'enable', c.out(`${x.id}.enable`).cmd > 0);
      w(x.id, 'running', x.running);
      w(x.id, 'state', x.mode);
      w(x.id, 'load', x.loadPct);
      w(x.id, 'chw_supply', x.chwSupplyC);
      w(x.id, 'kw', x.kw);
      alarm(!!x.fault, x.id, 'CH_TRIP', 'critical', x.fault ?? '');
      alarm(x.mode === 'NO_POWER', x.id, 'CH_STOPPED', 'warning', 'Chiller stopped (no supply)');
      manual(x.id);
    }
    for (const p of [...s.pumps, ...s.cwPumps]) {
      w(p.id, 'start', c.out(`${p.id}.start`).cmd > 0);
      w(p.id, 'running', p.running);
      if (p.id.startsWith('CHWP')) w(p.id, 'speed', p.speedPct);
      alarm(p.failed, p.id, 'PUMP_FAIL', 'warning', 'Pump failed to run: commanded on, no running status');
      manual(p.id);
    }
    for (const x of s.towers) {
      w(x.id, 'fan', x.speedPct);
      w(x.id, 'running', x.running);
      alarm(!!x.fault, x.id, 'CT_FAN', 'warning', 'Cooling tower fan failure', { locationId: 'RM-ROOF' });
      manual(x.id, { locationId: 'RM-ROOF' });
    }
    for (const a of s.ahus) {
      const z = specOf(a.id).zone;
      w(a.id, 'fan_en', c.out(`${a.id}.fan_en`).cmd > 0);
      w(a.id, 'running', a.running);
      w(a.id, 'fan', a.fanPct);
      w(a.id, 'extract', a.extractPct);
      w(a.id, 'oa_damper', a.oaPct);
      w(a.id, 'clg_valve', c.out(`${a.id}.clg_valve`).cmd);
      w(a.id, 'clg_fb', a.clgPct);
      w(a.id, 'reheat', a.htgPct);
      w(a.id, 'room', a.roomSensorC);
      w(a.id, 'room_sp', c.sp(`${a.id}.room_sp`));
      w(a.id, 'supply', a.supplyC);
      w(a.id, 'supply_sp', c.loops.get(`${a.id}.room`)!.out);
      w(a.id, 'mixed', a.mixedC);
      w(a.id, 'return', a.returnC);
      w(a.id, 'rh', a.rh);
      w(a.id, 'static', a.staticPa);
      w(a.id, 'airflow', a.flow);
      w(a.id, 'dp', a.dpPa);
      w(a.id, 'filter', a.filterPa);
      const where = { locationId: z.departmentIds[0], affectedDepartmentIds: z.departmentIds };
      const off = !a.running && !a.scheduledOff;
      const why = a.fireStop ? 'SIMULATION DRILL: AHU stopped by the fire alarm' : a.fault ?? (c.out(`${a.id}.fan_en`).cmd > 0 ? 'AHU stopped (no supply)' : 'AHU switched off in manual');
      alarm(off, a.id, 'AHU_STOPPED', z.dpMinPa ? 'critical' : 'warning', why, where);
      // Rooms may drift while the schedule has the unit off, and need time to recover after a start.
      const settling = a.scheduledOff || (a.running && ctx.t - a.startedT < START_INHIBIT_S && c.schedules.get(a.id)!.enabled);
      alarm(zoneOut(a) && !settling, a.id, 'ZONE_TEMP', 'warning', `${z.name} temperature ${a.roomSensorC.toFixed(1)} °C outside illustrative band ${z.tempBand[0]}–${z.tempBand[1]} °C`, where);
      if (z.dpMinPa) alarm(a.dpPa < z.dpMinPa && !a.scheduledOff, a.id, 'ZONE_DP', 'critical', `${z.name} pressure differential ${a.dpPa.toFixed(1)} Pa below ${z.dpMinPa} Pa (illustrative)`, where);
      alarm(a.filterPa > 250, a.id, 'FILTER_DP', 'warning', `Filter differential pressure high (${Math.round(a.filterPa)} Pa)`, where);
      alarm(a.devS > 60, a.id, 'VALVE_DEV', 'warning', 'Cooling valve is not following its command', where);
      manual(a.id, where);
    }
  }

  summaries(_t: TwinEngine): SubsystemSummary[] {
    const s = this.s;
    const down = s.ahus.filter((a) => !a.running && !a.scheduledOff);
    const critDown = s.ahus.some((a) => {
      const min = specOf(a.id).zone.dpMinPa;
      return min !== undefined && !a.scheduledOff && (!a.running || a.dpPa < min);
    });
    const chOn = s.chillers.filter((c) => c.running).length;
    const trip = s.chillers.some((c) => c.fault);
    const out = s.ahus.filter((a) => zoneOut(a) && !a.scheduledOff);
    const plantBad = s.chillers.some((c) => c.mode === 'NO_POWER') || [...s.pumps, ...s.cwPumps].some((p) => p.failed) || s.towers.some((x) => x.fault) || s.chwsC > 10;
    const st: Status = critDown || trip ? 'critical' : down.length || plantBad || out.length ? 'warning' : 'normal';
    const sched = s.ahus.filter((a) => a.scheduledOff).length;
    return [
      {
        id: 'hvac',
        label: 'HVAC plant & AHUs',
        route: '/hvac',
        status: st,
        detail: `${chOn}/${s.chillers.length} chillers · ${s.ahus.filter((a) => a.running).length}/${s.ahus.length} AHUs${sched ? ` · ${sched} off by schedule` : ''}${out.length ? ` · ${out.length} zone(s) out of band` : ''}`,
        assetIds: [PLANT_ID, ...s.ahus.map((a) => a.id), ...s.chillers.map((c) => c.id), ...s.pumps.map((p) => p.id), ...s.cwPumps.map((p) => p.id), ...s.towers.map((x) => x.id)],
      },
    ];
  }
}

/** Design chilled water flow of each AHU coil, L/s, in proportion to its air flow and outdoor air. */
const AHU_LS = new Map(AHUS.map((a) => [a.id, a.flow * (0.9 + 1.1 * (a.oaMinPct / 100))]));

/** Is the zone, as its sensor reads, outside its configured temperature band? */
export function zoneOut(a: AhuState): boolean {
  const b = specOf(a.id).zone.tempBand;
  return a.roomSensorC > b[1] || a.roomSensorC < b[0];
}
