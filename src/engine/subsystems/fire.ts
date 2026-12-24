import type { Status } from '@/domain/types';
import { AHUS_ON, FIRE_ZONES, SMOKE_DAMPERS, STAIR_FANS } from '@/seed/subsystemAssets';
import type { TickCtx } from '../context';
import type { SubsystemModel, SubsystemSummary, TwinEngine } from '../engine';
import type { Telemetry } from '../telemetry';
import { approach, clamp, powered, writer } from './util';

export type ZoneState = 'NORMAL' | 'FAULT' | 'ISOLATED' | 'SIM_ALARM';
export interface FireZone {
  id: string;
  st: ZoneState;
  faults: number;
  isolations: number;
}
/** Every floor is divided into four smoke compartments by fire walls. The simulated fire is always in the second. */
export const COMPARTMENTS = 4;
export const FIRE_ROOM = 1;

export interface FireState {
  panel: 'NORMAL' | 'FAULT' | 'SIM_ALARM';
  panelOnBattery: boolean;
  zones: FireZone[];
  /** Seconds since the simulated alarm began, 0 without one. */
  alarmS: number;
  /** Simulated smoke, 0 to 1, in each compartment of each floor. */
  smoke: Record<string, number[]>;
  /** Smoke dampers of each floor: 100 open, 0 closed. */
  dampers: { id: string; floorId: string; pos: number; stuck: boolean }[];
  stairFans: { id: string; running: boolean; pa: number }[];
  /** Air handling units stopped by the alarm. */
  ahuStop: string[];
  /** Lifts are called to this floor level and held there, or null. */
  recallTo: number | null;
  sprinklerFlow: boolean;
  fpRunning: boolean;
  fpAvailable: boolean;
  jockeyOn: boolean;
  mainPressureBar: number;
}
export type EffectId = 'sounders' | 'dampers' | 'ahu' | 'stairs' | 'lifts' | 'pump';
export type Proof = 'idle' | 'waiting' | 'proven' | 'failed';
/** The effects each alarm must cause, in the order of the cause and effect table. */
export const EFFECTS: { id: EffectId; label: string; how: string }[] = [
  { id: 'sounders', label: 'Alarm sounders', how: 'evacuate the zone, alert the others' },
  { id: 'dampers', label: 'Smoke dampers close', how: 'on the floor in alarm' },
  { id: 'ahu', label: 'Air handling stops', how: 'units that serve the floor' },
  { id: 'stairs', label: 'Stair fans start', how: 'both stairs, keeps smoke out' },
  { id: 'lifts', label: 'Lifts recalled', how: 'to a floor away from the fire' },
  { id: 'pump', label: 'Fire pump starts', how: 'when sprinklers open and pressure falls' },
];

const STAIR_PA = 50;
const PUMP_START_BAR = 6;

/** For the models that react to a fire alarm. */
export function fireActions(t: TwinEngine): FireState | undefined {
  return (t.subsystems.find((m) => m.id === 'fire') as FireModel | undefined)?.s;
}

/**
 * Monitoring only. It never replaces or controls a certified fire alarm or suppression system.
 * Simulated alarms are always labelled as drills and use a separate visual treatment.
 */
export class FireModel implements SubsystemModel {
  id = 'fire';
  s!: FireState;
  private liftsHome = false;
  private ahuOff = true;
  constructor() {
    this.reset();
  }
  reset() {
    this.s = {
      panel: 'NORMAL',
      panelOnBattery: false,
      zones: FIRE_ZONES.map((z) => ({ id: z.id, st: z.id === 'FZ-B1' ? 'ISOLATED' : 'NORMAL', faults: 0, isolations: z.id === 'FZ-B1' ? 1 : 0 })),
      alarmS: 0,
      smoke: Object.fromEntries(FIRE_ZONES.map((z) => [z.floorId, Array(COMPARTMENTS).fill(0)])),
      dampers: SMOKE_DAMPERS.map((d) => ({ id: d.id, floorId: d.floorId, pos: 100, stuck: false })),
      stairFans: STAIR_FANS.map((f) => ({ id: f.id, running: false, pa: 0 })),
      ahuStop: [],
      recallTo: null,
      sprinklerFlow: false,
      fpRunning: false,
      fpAvailable: true,
      jockeyOn: false,
      mainPressureBar: 7.2,
    };
  }
  register(tel: Telemetry) {
    const p = { controller: 'FACP-1' };
    const ai = { io: 'AI' as const, ...p };
    const di = { io: 'DI' as const, ...p };
    tel.define('FACP-1', 'state', 'Panel state', '', 0, di);
    tel.define('FACP-1', 'mains', 'Panel mains supply', '', 0, di);
    tel.define('FP-1', 'available', 'Fire pump has electrical supply', '', 0, di);
    tel.define('FP-1', 'running', 'Fire pump running', '', 0, di);
    tel.define('FP-1', 'flow', 'Sprinkler water flowing', '', 0, di);
    tel.define('FP-J', 'pressure', 'Sprinkler main pressure', 'bar', 1, { ...ai, limits: { lo: 6 } });
    tel.define('FP-J', 'running', 'Jockey pump running', '', 0, di);
    for (const f of STAIR_FANS) {
      tel.define(f.id, 'running', 'Fan running', '', 0, di);
      tel.define(f.id, 'pressure', 'Stair pressure above the corridor', 'Pa', 0, ai);
    }
    for (const d of SMOKE_DAMPERS) {
      tel.define(d.id, 'pos', 'Damper position (100 is open)', '%', 0, ai);
      tel.define(d.id, 'closed', 'All dampers proven closed', '', 0, di);
    }
    for (const z of FIRE_ZONES) {
      tel.define(z.id, 'state', 'Zone state', '', 0, di);
      tel.define(z.id, 'faults', 'Device faults', '', 0, di);
      tel.define(z.id, 'isolations', 'Isolated devices', '', 0, di);
      tel.define(z.id, 'smoke', 'Highest smoke level (simulated)', '%', 0, ai);
    }
  }
  /** The zone in simulated alarm, if any. */
  source() {
    const z = this.s.zones.find((x) => x.st === 'SIM_ALARM');
    return z && FIRE_ZONES.find((x) => x.id === z.id)!;
  }

  step(ctx: TickCtx, t: TwinEngine) {
    const s = this.s;
    const dt = ctx.dt;
    const power = powered(t, 'LD-FIRE');
    s.panelOnBattery = !power;
    s.fpAvailable = power;
    for (const z of s.zones) {
      const drill = ctx.faults.has('fire_alarm_drill', z.id);
      const fault = ctx.faults.has('fire_device_fault', z.id);
      z.faults = fault ? 2 : 0;
      z.st = drill ? 'SIM_ALARM' : fault ? 'FAULT' : z.isolations ? 'ISOLATED' : 'NORMAL';
    }
    const src = this.source();
    s.panel = src ? 'SIM_ALARM' : s.zones.some((z) => z.st === 'FAULT') ? 'FAULT' : 'NORMAL';
    s.alarmS = src ? s.alarmS + dt : 0;
    const floor = src?.floorId;

    // Outputs of the panel: every action follows from the zone in alarm.
    s.ahuStop = floor ? AHUS_ON(floor) : [];
    s.recallTo = floor ? (floor === 'L0' ? 1 : 0) : null;
    for (const d of s.dampers) {
      d.stuck = ctx.faults.has('damper_stuck', d.id);
      // Spring return: dampers close without electricity.
      const target = d.floorId === floor ? 0 : 100;
      if (!d.stuck) d.pos = clamp(d.pos + Math.sign(target - d.pos) * Math.min(Math.abs(target - d.pos), (100 / 12) * dt), 0, 100);
    }
    for (const f of s.stairFans) {
      f.running = !!src && power;
      f.pa = approach(f.pa, f.running ? STAIR_PA : 0, dt, 5);
    }

    // Smoke: grows in the room on fire, and moves to the next compartments only through open dampers.
    for (const [fl, cells] of Object.entries(s.smoke)) {
      const open = (s.dampers.find((d) => d.floorId === fl)?.pos ?? 0) / 100;
      const prev = [...cells];
      for (let i = 0; i < cells.length; i++) {
        if (fl === floor && i === FIRE_ROOM) cells[i] = approach(cells[i], s.sprinklerFlow ? 0.55 : 1, dt, 28);
        else {
          let gain = 0;
          for (const j of [i - 1, i + 1]) if (prev[j] !== undefined) gain += Math.max(0, prev[j] - prev[i]) * open * 0.02;
          cells[i] = floor === fl ? clamp(cells[i] + gain * dt, 0, 1) : approach(cells[i], 0, dt, 25);
        }
      }
    }

    // Sprinklers open from heat, one head at a time. Falling pressure, not the alarm, starts the fire pump.
    s.sprinklerFlow = s.alarmS > 45;
    const p = s.mainPressureBar;
    if (p < 6.6) s.jockeyOn = power;
    if (p > 7.4 || !power) s.jockeyOn = false;
    if (p < PUMP_START_BAR && s.sprinklerFlow) s.fpRunning = true;
    if (!power || !src) s.fpRunning = false;
    s.mainPressureBar = clamp(p + dt * ((s.jockeyOn ? 0.06 : 0) - 0.006 - (s.sprinklerFlow ? 0.22 : 0)) + (s.fpRunning ? (9.2 - p) * Math.min(1, dt / 4) + 0.22 * dt : p > 7.6 && !s.sprinklerFlow ? -0.1 * dt : 0) + ctx.rng.jitter(0.005), 0, 10);

    const lifts = t.subsystems.find((m) => m.id === 'lifts') as unknown as { lifts: { st: string }[] } | undefined;
    this.liftsHome = !!lifts && lifts.lifts.every((l) => ['RECALL', 'MAINTENANCE', 'FAULT', 'NO_POWER'].includes(l.st));
    const hv = t.subsystems.find((m) => m.id === 'hvac') as unknown as { s: { ahus: { id: string; running: boolean }[] } } | undefined;
    this.ahuOff = !hv || s.ahuStop.every((id) => !hv.s.ahus.find((a) => a.id === id)?.running);
    this.write(ctx);
  }

  /** Has each required action been confirmed by its own feedback signal? */
  proof(id: EffectId): Proof {
    const s = this.s;
    const src = this.source();
    if (!src) return 'idle';
    const late = (ok: boolean, limit: number): Proof => (ok ? 'proven' : s.alarmS > limit ? 'failed' : 'waiting');
    switch (id) {
      case 'sounders':
        return 'proven';
      case 'dampers':
        return src.floorId === 'B1' ? 'idle' : late((s.dampers.find((d) => d.floorId === src.floorId)?.pos ?? 0) < 2, 20);
      case 'ahu':
        return s.ahuStop.length ? late(this.ahuOff, 15) : 'idle';
      case 'stairs':
        return late(s.stairFans.every((f) => f.pa > 40), 25);
      case 'lifts':
        return late(this.liftsHome, 60);
      case 'pump':
        return s.sprinklerFlow ? late(s.fpRunning, 70) : 'waiting';
    }
  }

  private write(ctx: TickCtx) {
    const s = this.s;
    const w = writer(ctx);
    const alarm = (on: boolean, assetId: string, code: string, severity: 'info' | 'warning' | 'critical', title: string, locationId: string) => ctx.alarms.set(on, { code, assetId, subsystem: 'fire', severity, title, locationId }, ctx);
    w('FACP-1', 'state', s.panel === 'SIM_ALARM' ? 'SIMULATED ALARM (drill)' : s.panel);
    w('FACP-1', 'mains', !s.panelOnBattery);
    w('FP-1', 'available', s.fpAvailable);
    w('FP-1', 'running', s.fpRunning);
    w('FP-1', 'flow', s.sprinklerFlow);
    w('FP-J', 'pressure', s.mainPressureBar);
    w('FP-J', 'running', s.jockeyOn);
    for (const f of s.stairFans) {
      w(f.id, 'running', f.running);
      w(f.id, 'pressure', f.pa);
    }
    const src = this.source();
    for (const d of s.dampers) {
      w(d.id, 'pos', d.pos);
      w(d.id, 'closed', d.pos < 2);
      alarm(d.floorId === src?.floorId && s.alarmS > 20 && d.pos > 5, d.id, 'DAMPER_FAIL', 'critical', 'SIMULATION DRILL: smoke dampers did not close', d.floorId);
    }
    alarm(s.panelOnBattery, 'FACP-1', 'PANEL_ON_BATT', 'warning', 'Fire panel mains failed, on standby battery', 'L0');
    alarm(!s.fpAvailable, 'FP-1', 'FP_NO_POWER', 'critical', 'Fire pump has no electrical supply', 'RM-WTR');
    for (const z of s.zones) {
      const spec = FIRE_ZONES.find((x) => x.id === z.id)!;
      w(z.id, 'state', z.st === 'SIM_ALARM' ? 'SIMULATED ALARM' : z.st);
      w(z.id, 'faults', z.faults);
      w(z.id, 'isolations', z.isolations);
      w(z.id, 'smoke', Math.max(...s.smoke[spec.floorId]) * 100);
      alarm(z.st === 'SIM_ALARM', z.id, 'SIM_FIRE_DRILL', 'critical', `SIMULATION DRILL: fire alarm in ${spec.name} (not a real alarm)`, spec.floorId);
      alarm(z.faults > 0, z.id, 'DEVICE_FAULT', 'warning', `${z.faults} detector fault(s) in ${spec.name}`, spec.floorId);
      alarm(z.isolations > 0, z.id, 'ISOLATION', 'info', `${z.isolations} device(s) isolated for works in ${spec.name}`, spec.floorId);
    }
  }
  summaries(): SubsystemSummary[] {
    const s = this.s;
    const st: Status = s.panel === 'SIM_ALARM' || !s.fpAvailable ? 'critical' : s.panel === 'FAULT' || s.panelOnBattery ? 'warning' : 'normal';
    const iso = s.zones.reduce((n, z) => n + z.isolations, 0);
    return [{ id: 'fire', label: 'Fire detection', route: '/fire', status: st, detail: s.panel === 'SIM_ALARM' ? 'SIMULATED drill alarm active' : `${s.panel.toLowerCase()} · ${iso} isolation(s)`, assetIds: ['FACP-1', 'FP-1', 'FP-J', ...s.stairFans.map((f) => f.id), ...s.dampers.map((d) => d.id), ...s.zones.map((z) => z.id)] }];
  }
}
