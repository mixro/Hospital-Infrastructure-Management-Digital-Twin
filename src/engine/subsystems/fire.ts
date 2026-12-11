import type { Status } from '@/domain/types';
import { FIRE_ZONES } from '@/seed/subsystemAssets';
import type { TickCtx } from '../context';
import type { SubsystemModel, SubsystemSummary, TwinEngine } from '../engine';
import type { Telemetry } from '../telemetry';
import { approach, powered } from './util';

export type ZoneState = 'NORMAL' | 'FAULT' | 'ISOLATED' | 'SIM_ALARM';
export interface FireZone {
  id: string;
  st: ZoneState;
  faults: number;
  isolations: number;
}
export interface FireState {
  panel: 'NORMAL' | 'FAULT' | 'SIM_ALARM';
  panelOnBattery: boolean;
  zones: FireZone[];
  fpRunning: boolean;
  fpAvailable: boolean;
  mainPressureBar: number;
}

/**
 * Monitoring-only fire system model. It never replaces or controls certified
 * fire alarm or suppression systems. Simulated fire alarms are always labelled
 * as simulation drills and use a separate visual treatment.
 */
export class FireModel implements SubsystemModel {
  id = 'fire';
  s!: FireState;
  constructor() {
    this.reset();
  }
  reset() {
    this.s = {
      panel: 'NORMAL',
      panelOnBattery: false,
      zones: FIRE_ZONES.map((z) => ({ id: z.id, st: z.id === 'FZ-B1' ? 'ISOLATED' : 'NORMAL', faults: 0, isolations: z.id === 'FZ-B1' ? 1 : 0 })),
      fpRunning: false,
      fpAvailable: true,
      mainPressureBar: 7.2,
    };
  }
  register(tel: Telemetry) {
    tel.define('FACP-1', 'state', 'Panel state', '', 0);
    tel.define('FACP-1', 'mains', 'Panel mains supply', '', 0);
    tel.define('FP-1', 'available', 'Fire pump available (power)', '', 0);
    tel.define('FP-1', 'running', 'Fire pump running', '', 0);
    tel.define('FP-J', 'pressure', 'Sprinkler main pressure', 'bar', 1, { limits: { lo: 6 } });
    for (const z of FIRE_ZONES) {
      tel.define(z.id, 'state', 'Zone state', '', 0);
      tel.define(z.id, 'faults', 'Device faults', '', 0);
      tel.define(z.id, 'isolations', 'Isolated devices', '', 0);
    }
  }
  step(ctx: TickCtx, t: TwinEngine) {
    const s = this.s;
    s.panelOnBattery = !t.elec.s.grid && !powered(t, 'LD-FIRE');
    s.fpAvailable = powered(t, 'LD-FIRE');
    for (const z of s.zones) {
      const drill = ctx.faults.has('fire_alarm_drill', z.id);
      const fault = ctx.faults.has('fire_device_fault', z.id);
      z.faults = fault ? 2 : 0;
      const base: ZoneState = z.isolations ? 'ISOLATED' : 'NORMAL';
      z.st = drill ? 'SIM_ALARM' : fault ? 'FAULT' : base;
    }
    s.panel = s.zones.some((z) => z.st === 'SIM_ALARM') ? 'SIM_ALARM' : s.zones.some((z) => z.st === 'FAULT') ? 'FAULT' : 'NORMAL';
    s.fpRunning = s.panel === 'SIM_ALARM' && s.fpAvailable;
    s.mainPressureBar = approach(s.mainPressureBar, s.fpRunning ? 9.5 : 7.2, ctx.dt, 5) + ctx.rng.jitter(0.02);
    this.write(ctx);
  }
  private write(ctx: TickCtx) {
    const s = this.s;
    const w = (a: string, k: string, v: number | string | boolean) => ctx.tel.write(a, k, v, ctx.t, ctx.iso, { runId: ctx.runId });
    w('FACP-1', 'state', s.panel === 'SIM_ALARM' ? 'SIMULATED ALARM (drill)' : s.panel);
    w('FACP-1', 'mains', !s.panelOnBattery);
    w('FP-1', 'available', s.fpAvailable);
    w('FP-1', 'running', s.fpRunning);
    w('FP-J', 'pressure', s.mainPressureBar);
    ctx.alarms.set(s.panelOnBattery, { code: 'PANEL_ON_BATT', assetId: 'FACP-1', subsystem: 'fire', severity: 'warning', title: 'Fire panel mains failed, on standby battery', locationId: 'L0' }, ctx);
    ctx.alarms.set(!s.fpAvailable, { code: 'FP_NO_POWER', assetId: 'FP-1', subsystem: 'fire', severity: 'critical', title: 'Fire pump has no electrical supply', locationId: 'RM-WTR' }, ctx);
    for (const z of s.zones) {
      const spec = FIRE_ZONES.find((x) => x.id === z.id)!;
      w(z.id, 'state', z.st === 'SIM_ALARM' ? 'SIMULATED ALARM' : z.st);
      w(z.id, 'faults', z.faults);
      w(z.id, 'isolations', z.isolations);
      ctx.alarms.set(z.st === 'SIM_ALARM', { code: 'SIM_FIRE_DRILL', assetId: z.id, subsystem: 'fire', severity: 'critical', title: `SIMULATION DRILL: fire alarm in ${spec.name} (not a real alarm)`, locationId: spec.floorId }, ctx);
      ctx.alarms.set(z.faults > 0, { code: 'DEVICE_FAULT', assetId: z.id, subsystem: 'fire', severity: 'warning', title: `${z.faults} detector fault(s) in ${spec.name}`, locationId: spec.floorId }, ctx);
      ctx.alarms.set(z.isolations > 0, { code: 'ISOLATION', assetId: z.id, subsystem: 'fire', severity: 'info', title: `${z.isolations} device(s) isolated for works in ${spec.name}`, locationId: spec.floorId }, ctx);
    }
  }
  summaries(): SubsystemSummary[] {
    const s = this.s;
    const st: Status = s.panel === 'SIM_ALARM' || !s.fpAvailable ? 'critical' : s.panel === 'FAULT' || s.panelOnBattery ? 'warning' : 'normal';
    const iso = s.zones.reduce((n, z) => n + z.isolations, 0);
    return [{ id: 'fire', label: 'Fire detection', route: '/fire', status: st, detail: s.panel === 'SIM_ALARM' ? 'SIMULATED drill alarm active' : `${s.panel.toLowerCase()} · ${iso} isolation(s)`, assetIds: ['FACP-1', 'FP-1', 'FP-J', ...s.zones.map((z) => z.id)] }];
  }
}
