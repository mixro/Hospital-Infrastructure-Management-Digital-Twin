import type { Id } from '@/domain/types';

/**
 * The control layer: what a building management system's controllers hold.
 *
 *  - Setpoint: a target an operator may change within limits.
 *  - Output:   a command to a device. In auto the control program drives it; in manual an operator does.
 *  - Loop:     a PI control loop that turns an error into an output.
 *  - Schedule: the hours during which a plant item may run.
 *
 * Everything here acts on the simulation only.
 */
export interface Setpoint {
  id: Id;
  assetId: Id;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  def: number;
  value: number;
}

export type OutputKind = 'AO' | 'DO';
export interface Output {
  id: Id;
  assetId: Id;
  key: string;
  label: string;
  /** AO is 0-100 %, DO is 0 or 1. */
  kind: OutputKind;
  mode: 'auto' | 'manual';
  manual: number;
  /** What the control program last asked for, kept even in manual so students can compare. */
  auto: number;
  /** What the device is told to do. */
  cmd: number;
  /** Where the device actually is. */
  pos: number;
  /** Seconds for full travel (0-100 %). */
  travelS: number;
}

export interface Loop {
  id: Id;
  assetId: Id;
  label: string;
  unit: string;
  /** +1: output rises when the measured value is above setpoint (cooling). -1: the opposite. */
  action: 1 | -1;
  min: number;
  max: number;
  kp: number;
  /** Integral time in seconds. 0 disables integral action. */
  ti: number;
  defKp: number;
  defTi: number;
  integ: number;
  pv: number;
  sp: number;
  out: number;
}

export interface Schedule {
  id: Id;
  assetId: Id;
  label: string;
  enabled: boolean;
  startH: number;
  stopH: number;
  def: { enabled: boolean; startH: number; stopH: number };
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export class ControlBank {
  readonly setpoints = new Map<Id, Setpoint>();
  readonly outputs = new Map<Id, Output>();
  readonly loops = new Map<Id, Loop>();
  readonly schedules = new Map<Id, Schedule>();

  addSetpoint(assetId: Id, key: string, label: string, unit: string, def: number, min: number, max: number, step = 0.5) {
    this.setpoints.set(`${assetId}.${key}`, { id: `${assetId}.${key}`, assetId, label, unit, min, max, step, def, value: def });
  }
  addOutput(assetId: Id, key: string, label: string, kind: OutputKind, travelS = 0) {
    this.outputs.set(`${assetId}.${key}`, { id: `${assetId}.${key}`, assetId, key, label, kind, mode: 'auto', manual: 0, auto: 0, cmd: 0, pos: 0, travelS });
  }
  addLoop(assetId: Id, key: string, label: string, unit: string, action: 1 | -1, min: number, max: number, kp: number, ti: number) {
    this.loops.set(`${assetId}.${key}`, { id: `${assetId}.${key}`, assetId, label, unit, action, min, max, kp, ti, defKp: kp, defTi: ti, integ: min, pv: 0, sp: 0, out: min });
  }
  addSchedule(assetId: Id, label: string, def: Schedule['def']) {
    this.schedules.set(assetId, { id: assetId, assetId, label, ...def, def });
  }

  /** Return every setpoint, mode, tuning value and schedule to its default. */
  reset() {
    for (const s of this.setpoints.values()) s.value = s.def;
    for (const o of this.outputs.values()) Object.assign(o, { mode: 'auto', manual: 0, auto: 0, cmd: 0, pos: 0 });
    for (const l of this.loops.values()) Object.assign(l, { kp: l.defKp, ti: l.defTi, integ: l.min, out: l.min });
    for (const s of this.schedules.values()) Object.assign(s, s.def);
  }

  /** Operator's "back to default": like reset, but the plant keeps running and loops carry on bumplessly. */
  restoreDefaults() {
    for (const s of this.setpoints.values()) s.value = s.def;
    for (const o of this.outputs.values()) o.mode = 'auto';
    for (const l of this.loops.values()) Object.assign(l, { kp: l.defKp, ti: l.defTi });
    for (const s of this.schedules.values()) Object.assign(s, s.def);
  }

  sp(id: Id): number {
    return this.setpoints.get(id)!.value;
  }
  out(id: Id): Output {
    return this.outputs.get(id)!;
  }
  of<T extends { assetId: Id }>(m: Map<Id, T>, assetId: Id): T[] {
    return [...m.values()].filter((x) => x.assetId === assetId);
  }
  overridden(assetId: Id): Output[] {
    return this.of(this.outputs, assetId).filter((o) => o.mode === 'manual');
  }

  /** The control program's request for a device. Returns the command after any manual override. */
  drive(id: Id, auto: number): number {
    const o = this.out(id);
    o.auto = auto;
    o.cmd = o.mode === 'manual' ? o.manual : auto;
    return o.cmd;
  }

  /** Move the device towards `target` (its command, unless an interlock or fault says otherwise). */
  move(id: Id, target: number, dt: number): number {
    const o = this.out(id);
    const full = o.kind === 'DO' ? 1 : 100;
    const step = o.travelS > 0 ? (full * dt) / o.travelS : full;
    o.pos += clamp(target - o.pos, -step, step);
    return o.pos;
  }

  /**
   * One PI step. While `track` is given (device in manual, or plant off) the loop follows that value
   * instead of winding up, so returning to auto does not cause a jump.
   */
  pi(id: Id, pv: number, sp: number, dt: number, track?: number): number {
    const l = this.loops.get(id)!;
    const e = (pv - sp) * l.action;
    const p = l.kp * e;
    l.pv = pv;
    l.sp = sp;
    if (track !== undefined) l.integ = clamp(track, l.min, l.max) - p;
    else if (l.ti > 0) {
      // Anti-windup: stop integrating while the output is already at the limit the error pushes towards.
      const u = p + l.integ;
      if (!((u >= l.max && e > 0) || (u <= l.min && e < 0))) l.integ += (l.kp * e * dt) / l.ti;
    }
    l.out = clamp(p + l.integ, l.min, l.max);
    return l.out;
  }

  scheduleOn(assetId: Id, hour: number): boolean {
    const s = this.schedules.get(assetId);
    if (!s || !s.enabled) return true;
    return s.startH <= s.stopH ? hour >= s.startH && hour < s.stopH : hour >= s.startH || hour < s.stopH;
  }

  // Operator actions. Each returns an error message or null.
  setSetpoint(id: Id, value: number): string | null {
    const s = this.setpoints.get(id);
    if (!s) return 'Setpoint not found.';
    if (!Number.isFinite(value) || value < s.min || value > s.max) return `${s.label} must be between ${s.min} and ${s.max} ${s.unit}.`;
    s.value = value;
    return null;
  }
  setOutput(id: Id, mode: 'auto' | 'manual', value?: number): string | null {
    const o = this.outputs.get(id);
    if (!o) return 'Output not found.';
    if (mode === 'manual') {
      const v = value ?? o.cmd;
      if (!Number.isFinite(v) || v < 0 || v > (o.kind === 'DO' ? 1 : 100)) return `${o.label} must be between 0 and ${o.kind === 'DO' ? 1 : 100}.`;
      o.manual = o.kind === 'DO' ? Math.round(v) : v;
    }
    o.mode = mode;
    return null;
  }
  tune(id: Id, kp: number, ti: number): string | null {
    const l = this.loops.get(id);
    if (!l) return 'Control loop not found.';
    if (!(kp >= 0 && kp <= l.defKp * 50) || !(ti >= 0 && ti <= 7200)) return `Gain must be 0 to ${l.defKp * 50} and integral time 0 to 7200 s.`;
    l.kp = kp;
    l.ti = ti;
    return null;
  }
  setSchedule(id: Id, enabled: boolean, startH: number, stopH: number): string | null {
    const s = this.schedules.get(id);
    if (!s) return 'Schedule not found.';
    if (![startH, stopH].every((h) => Number.isFinite(h) && h >= 0 && h <= 24) || startH === stopH) return 'Start and stop must be different times between 0 and 24 h.';
    Object.assign(s, { enabled, startH, stopH });
    return null;
  }
}
