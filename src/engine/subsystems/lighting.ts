import type { Status } from '@/domain/types';
import { EMERGENCY_LIGHTS, LIGHT_CTL, LIGHT_ZONES } from '@/seed/services';
import type { TickCtx } from '../context';
import type { ControlBank } from '../controls';
import type { SubsystemModel, SubsystemSummary, TwinEngine } from '../engine';
import type { Telemetry } from '../telemetry';
import { approach, clamp, manualAlarms, powered, writer } from './util';

export interface LightState {
  id: string;
  powered: boolean;
  /** Dimmer output, %. */
  level: number;
  /** Light on the desks: lamps and daylight together. */
  lux: number;
  dayLux: number;
  /** What the light sensor reports to the controller. */
  sensorLux: number;
  kw: number;
  lampsFailed: boolean;
  occupied: boolean;
  lowS: number;
}
const PEAK_LUX = 60000;

/** Lighting control: daylight, night, occupancy and dusk programs, and the emergency lighting battery. */
export class LightingModel implements SubsystemModel {
  id = 'lighting';
  zones!: LightState[];
  outdoorLux = 0;
  emergency!: { on: boolean; batteryPct: number; testing: boolean; testS: number };
  private c!: ControlBank;
  private started = false;
  constructor() {
    this.reset();
  }
  reset() {
    this.started = false;
    this.zones = LIGHT_ZONES.map((z) => ({ id: z.id, powered: true, level: 0, lux: 0, dayLux: 0, sensorLux: 0, kw: 0, lampsFailed: false, occupied: true, lowS: 0 }));
    this.outdoorLux = 0;
    this.emergency = { on: false, batteryPct: 100, testing: false, testS: 0 };
  }
  register(tel: Telemetry, ctl: ControlBank) {
    this.c = ctl;
    const p = (io: 'AI' | 'AO' | 'DI' | 'DO' | 'AV') => ({ io, controller: LIGHT_CTL });
    for (const z of LIGHT_ZONES) {
      if (z.control !== 'dusk' && z.control !== 'always') ctl.addSetpoint(z.id, 'sp', 'Wanted light level', 'lux', z.sp, 50, 750, 10);
      if (z.control === 'night') ctl.addSetpoint(z.id, 'night', 'Night level', '%', 35, 10, 100, 5);
      if (z.control === 'dusk') ctl.addSetpoint(z.id, 'dusk', 'Switch on below', 'lux', 80, 10, 1000, 10);
      if (z.control === 'occupancy') ctl.addSchedule(z.id, 'Opening hours', { enabled: true, startH: 7, stopH: 19 });
      if (z.control === 'night') ctl.addSchedule(z.id, 'Day level', { enabled: true, startH: 6, stopH: 22 });
      if (z.control !== 'always') ctl.addOutput(z.id, 'level', 'Lamp level', 'AO', 4);
      if (z.control === 'daylight' || z.control === 'occupancy') ctl.addLoop(z.id, 'dim', 'Dimming: holds the light level', 'lux', -1, 0, 100, 0.06, 8);
      tel.define(z.id, 'level', 'Lamp level', '%', 0, p('AO'));
      tel.define(z.id, 'lux', 'Light level', 'lux', 0, p('AI'));
      tel.define(z.id, 'kw', 'Lighting power', 'kW', 1, p('AI'));
      tel.define(z.id, 'occupied', 'People present', '', 0, p(z.control === 'occupancy' ? 'DI' : 'AV'));
    }
    tel.define(LIGHT_CTL, 'outdoor', 'Outdoor light', 'lux', 0, p('AI'));
    tel.define(LIGHT_CTL, 'kw', 'All lighting power', 'kW', 1, p('AV'));
    ctl.addOutput(EMERGENCY_LIGHTS, 'test', 'Emergency light test', 'DO');
    tel.define(EMERGENCY_LIGHTS, 'on', 'Emergency lights on', '', 0, p('DI'));
    tel.define(EMERGENCY_LIGHTS, 'battery', 'Battery charge', '%', 0, { ...p('AI'), limits: { lo: 50, loLo: 20 } });
    tel.define(EMERGENCY_LIGHTS, 'test', 'Test command', '', 0, p('DO'));
  }
  get kw() {
    return this.zones.reduce((n, z) => n + z.kw, 0);
  }

  step(ctx: TickCtx, t: TwinEngine) {
    const dt = ctx.dt;
    const hour = t.hour();
    const c = this.c;
    const sun = Math.max(0, Math.sin(((hour - 6) / 12) * Math.PI));
    const cloud = 0.68 + 0.22 * Math.sin(t.t / 170) + 0.1 * Math.sin(t.t / 53);
    this.outdoorLux = sun * cloud * PEAK_LUX;
    LIGHT_ZONES.forEach((spec, i) => {
      const z = this.zones[i];
      z.powered = powered(t, spec.feed);
      z.lampsFailed = ctx.faults.has('lamp_fail', z.id);
      z.dayLux = this.outdoorLux * spec.daylight;
      z.lux = z.dayLux + (spec.fullLux * z.level * (z.lampsFailed ? 0.45 : 1)) / 100;
      // A dirty light sensor sees only part of the light, so the lamps stay brighter than needed.
      z.sensorLux = z.lux * (ctx.faults.has('sensor_drift', z.id) ? 0.5 : 1);
      const open = c.scheduleOn(z.id, hour);
      // Outpatients: full during clinics, with a few quiet minutes; cleaners sometimes come in the evening.
      z.occupied = spec.control !== 'occupancy' || (hour > 7 && hour < 18.5 ? Math.sin(t.t / 210) > -0.93 : Math.sin(t.t / 330) > 0.9);

      let auto = 100;
      if (spec.control === 'daylight' || spec.control === 'occupancy') {
        const on = spec.control === 'daylight' || (open && z.occupied);
        const o = c.out(`${z.id}.level`);
        if (!this.started) c.loops.get(`${z.id}.dim`)!.integ = clamp(((c.sp(`${z.id}.sp`) - z.dayLux) / spec.fullLux) * 100, 0, 100);
        const u = c.pi(`${z.id}.dim`, z.sensorLux, c.sp(`${z.id}.sp`), dt, !z.powered ? z.level : o.mode === 'manual' ? o.manual : !on ? 60 : undefined);
        auto = on ? u : 0;
      } else if (spec.control === 'night') auto = open ? clamp((c.sp(`${z.id}.sp`) / spec.fullLux) * 100, 10, 100) : c.sp(`${z.id}.night`);
      else if (spec.control === 'dusk') {
        const sp = c.sp(`${z.id}.dusk`);
        const o = c.out(`${z.id}.level`);
        auto = this.outdoorLux < sp ? 100 : this.outdoorLux > sp * 1.5 ? 0 : o.auto;
      }
      if (spec.control === 'always') z.level = approach(z.level, z.powered ? 90 : 0, dt, 0.5);
      else {
        const o = c.out(`${z.id}.level`);
        const cmd = c.drive(`${z.id}.level`, auto);
        if (!this.started) o.pos = cmd;
        z.level = c.move(`${z.id}.level`, cmd, dt);
        if (!z.powered) z.level = 0;
      }
      z.kw = spec.kw * (z.level / 100) * (z.lampsFailed ? 0.5 : 1);
      const target = spec.control === 'always' ? spec.sp : spec.control === 'dusk' ? spec.sp : c.sp(`${z.id}.sp`);
      const needed = spec.control === 'dusk' ? this.outdoorLux < 20 : spec.control === 'night' || spec.control === 'occupancy' ? open && z.occupied : true;
      z.lowS = needed && z.lux < target * 0.62 ? z.lowS + dt : 0;
    });
    this.started = true;

    const e = this.emergency;
    const o = c.out(`${EMERGENCY_LIGHTS}.test`);
    e.testing = c.drive(`${EMERGENCY_LIGHTS}.test`, 0) > 0;
    c.move(`${EMERGENCY_LIGHTS}.test`, o.cmd, dt);
    const lost = this.zones.some((z) => !z.powered && z.id !== 'LTG-EXT');
    const was = e.on;
    e.on = (lost || e.testing) && e.batteryPct > 0;
    if (e.on !== was) ctx.log({ kind: 'state', severity: e.on ? 'warning' : 'ok', subsystem: 'lighting', assetId: EMERGENCY_LIGHTS, text: e.on ? `Emergency lights on from the battery (${lost ? 'normal lighting has no supply' : 'test'})` : 'Emergency lights off, battery charging' });
    e.testS = e.testing ? e.testS + dt : 0;
    // Three hours in real life, about 20 minutes here.
    e.batteryPct = clamp(e.batteryPct + dt * (e.on ? -100 / 1200 : 0.05), 0, 100);
    this.write(ctx);
  }

  private write(ctx: TickCtx) {
    const w = writer(ctx);
    const at = { subsystem: 'lighting' as const };
    this.zones.forEach((z, i) => {
      const spec = LIGHT_ZONES[i];
      w(z.id, 'level', z.level);
      w(z.id, 'lux', z.sensorLux);
      w(z.id, 'kw', z.kw);
      w(z.id, 'occupied', z.occupied);
      ctx.alarms.set(z.lowS > 25, { ...at, code: 'LIGHT_LOW', assetId: z.id, severity: spec.control === 'always' ? 'critical' : 'warning', title: `${spec.name}: too dark to work safely (${Math.round(z.lux)} lux)`, locationId: spec.floorId }, ctx);
      ctx.alarms.set(z.lampsFailed && z.level > 20, { ...at, code: 'LAMP_FAIL', assetId: z.id, severity: 'warning', title: `${spec.name}: uses less power than expected, lamps have failed`, locationId: spec.floorId }, ctx);
    });
    const e = this.emergency;
    w(LIGHT_CTL, 'outdoor', this.outdoorLux);
    w(LIGHT_CTL, 'kw', this.kw);
    w(EMERGENCY_LIGHTS, 'on', e.on);
    w(EMERGENCY_LIGHTS, 'battery', e.batteryPct);
    w(EMERGENCY_LIGHTS, 'test', e.testing);
    const em = { ...at, assetId: EMERGENCY_LIGHTS, locationId: 'RM-UPS' };
    ctx.alarms.set(e.on, { ...em, code: 'EMERGENCY_LIGHT', severity: e.testing ? 'info' : 'warning', title: `Emergency lights on, battery ${Math.round(e.batteryPct / 10) * 10}%` }, ctx);
    ctx.alarms.set(e.batteryPct < 50, { ...em, code: 'EMERGENCY_BATT', severity: e.batteryPct < 20 ? 'critical' : 'warning', title: 'Emergency lighting battery is low' }, ctx);
    manualAlarms(ctx, this.c, 'lighting', [...LIGHT_ZONES.map((z) => z.id), EMERGENCY_LIGHTS], (id) => LIGHT_ZONES.find((z) => z.id === id)?.floorId ?? 'RM-UPS');
  }
  summaries(): SubsystemSummary[] {
    const dark = this.zones.filter((z) => z.lowS > 25);
    const e = this.emergency;
    const st: Status = dark.some((z) => z.id === 'LTG-THR') || e.batteryPct < 20 ? 'critical' : dark.length || (e.on && !e.testing) || e.batteryPct < 50 || this.zones.some((z) => z.lampsFailed) ? 'warning' : 'normal';
    return [{ id: 'lighting', label: 'Lighting', route: '/lighting', status: st, detail: `${this.kw.toFixed(0)} kW · ${e.on ? 'emergency lights on' : 'emergency battery ready'}`, assetIds: [...LIGHT_ZONES.map((z) => z.id), EMERGENCY_LIGHTS] }];
  }
}
