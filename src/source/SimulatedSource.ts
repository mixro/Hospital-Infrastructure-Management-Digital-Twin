import { can } from '@/domain/permissions';
import type { AuditEntry, DemoUser, Permission } from '@/domain/types';
import { TwinEngine } from '@/engine/engine';
import { MAX_SPEED, type ClockState, type Command, type CommandResult, type TwinSource } from './TwinSource';

const DT = 0.5;
/** The engine steps on this beat; 0.5 s steps divide evenly into it, so real-time updates are evenly spaced. */
const INTERVAL_MS = 100;
/** Screens are updated at most this often, however fast the simulation runs. */
const MIN_EMIT_MS = 190;

const NEEDS: Partial<Record<Command['type'], Permission>> = {
  startRun: 'sim.run',
  next: 'sim.run',
  pause: 'sim.run',
  resume: 'sim.run',
  endRun: 'sim.run',
  reset: 'sim.run',
  setSpeed: 'sim.run',
  setMode: 'sim.run',
  ackAlarm: 'alarm.ack',
  commentAlarm: 'alarm.comment',
  setBedStatus: 'bed.update',
  createWorkOrder: 'maintenance.edit',
  advanceWorkOrder: 'maintenance.edit',
  setWardThresholds: 'config.edit',
  setSimParams: 'config.edit',
  setLabSpeed: 'sim.run',
  setSetpoint: 'control.operate',
  setOutput: 'control.operate',
  tuneLoop: 'control.operate',
  setSchedule: 'control.operate',
  resetControls: 'control.operate',
};

/**
 * Runs the twin engine in the browser on a real-time clock.
 *
 * Commands are permission-checked here, where a backend would check them.
 * This is a demonstration of the model only: in a frontend-only build any user
 * can change their demo role, so this is not a security boundary.
 */
export class SimulatedSource implements TwinSource {
  readonly kind = 'simulated' as const;
  readonly clock: ClockState = { playing: true, speed: 5, labSpeed: 1 };
  readonly audit: AuditEntry[] = [];
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = 0;
  private acc = 0;
  private lastEmit = 0;
  private unsent = false;
  private auditSeq = 0;

  constructor(readonly twin: TwinEngine) {}

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    this.unsent = false;
    for (const fn of this.listeners) fn();
  }

  start() {
    if (this.timer) return;
    this.last = performance.now();
    this.timer = setInterval(() => this.loop(), INTERVAL_MS);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private loop() {
    const now = performance.now();
    const real = Math.min(1, (now - this.last) / 1000);
    this.last = now;
    if (!this.clock.playing) return;
    // Outside a run the twin keeps real time unless the lab speed is raised; runs use their own speed.
    const runActive = !!this.twin.rs && !this.twin.rs.complete;
    this.acc += real * (runActive ? this.clock.speed : this.clock.labSpeed);
    let n = 0;
    while (this.acc >= DT && n < 400) {
      this.twin.tick(DT);
      this.acc -= DT;
      n++;
      if (this.twin.holdRequested) {
        this.twin.holdRequested = false;
        this.clock.playing = false;
        this.acc = 0;
        break;
      }
    }
    if (n) this.unsent = true;
    if (this.unsent && (now - this.lastEmit >= MIN_EMIT_MS || !this.clock.playing)) {
      this.lastEmit = now;
      this.emit();
    }
  }

  private logControl(assetId: string, text: string, user: DemoUser) {
    this.twin.log({ kind: 'command', severity: 'info', subsystem: this.twin.assets.get(assetId)?.subsystem ?? 'system', assetId, text: `${assetId}: ${text} (${user.name})` });
  }

  private record(user: DemoUser, action: string, target: string, allowed: boolean) {
    this.audit.unshift({ id: `AUD-${++this.auditSeq}`, at: new Date().toISOString(), user: user.name, role: user.role, action, target, allowed });
    if (this.audit.length > 500) this.audit.length = 500;
  }

  command(cmd: Command, user: DemoUser): CommandResult {
    const t = this.twin;
    let need = NEEDS[cmd.type];
    if (cmd.type === 'startRun') {
      const sc = t.scenario(cmd.scenarioId);
      // Students may start an exercise although it injects faults.
      if (!sc?.hidden && (sc?.requires === 'sim.run_restricted' || (cmd.faults?.length ?? 0) > 0)) need = 'sim.run_restricted';
    }
    const target = 'scenarioId' in cmd ? cmd.scenarioId : 'alarmId' in cmd ? cmd.alarmId : 'bedId' in cmd ? cmd.bedId : 'workOrderId' in cmd ? cmd.workOrderId : 'wardId' in cmd ? cmd.wardId : 'wo' in cmd ? cmd.wo.assetId : 'pointId' in cmd ? cmd.pointId : cmd.type === 'setSimParams' ? 'simulation parameters' : '';
    if (need && !can(user.role, need)) {
      this.record(user, cmd.type, target, false);
      return { ok: false, error: `Your role (${user.role.replace(/_/g, ' ')}) is not permitted to do this.` };
    }
    let res: CommandResult = { ok: true };
    switch (cmd.type) {
      case 'startRun':
        t.startRun(cmd.scenarioId, cmd.mode, cmd.faults ?? [], user.name);
        this.clock.playing = true;
        this.acc = 0;
        break;
      case 'next':
        t.next(user.name);
        this.clock.playing = true;
        break;
      case 'pause':
        this.clock.playing = false;
        break;
      case 'resume':
        this.clock.playing = true;
        break;
      case 'endRun':
        t.endRun('ended');
        break;
      case 'reset':
        t.resetRun(user.name);
        this.clock.playing = true;
        break;
      case 'setSpeed':
        this.clock.speed = Math.max(1, Math.min(MAX_SPEED, cmd.speed));
        break;
      case 'setMode':
        t.mode = cmd.mode;
        if (t.rs) t.rs.run.mode = cmd.mode;
        break;
      case 'ackAlarm':
        if (!t.alarms.acknowledge(cmd.alarmId, user.name, t.iso())) res = { ok: false, error: 'Alarm is not active or does not exist.' };
        else t.log({ kind: 'command', severity: 'info', subsystem: 'system', text: `Alarm ${cmd.alarmId} acknowledged by ${user.name}` });
        break;
      case 'commentAlarm':
        if (!cmd.text.trim()) res = { ok: false, error: 'Comment is empty.' };
        else if (!t.alarms.comment(cmd.alarmId, user.name, t.iso(), cmd.text.trim())) res = { ok: false, error: 'Alarm not found.' };
        break;
      case 'setBedStatus': {
        const err = t.beds.setStatus(cmd.bedId, cmd.to, user.name, t.iso(), { reason: cmd.reason, source: 'manual' });
        if (err) res = { ok: false, error: err };
        break;
      }
      case 'createWorkOrder': {
        const n = cmd.wo;
        if (!n.title.trim() || !n.assetId) res = { ok: false, error: 'Asset and title are required.' };
        else {
          const w = t.maint.create({ ...n, title: n.title.trim() });
          t.log({ kind: 'command', severity: 'info', subsystem: 'system', assetId: n.assetId, text: `Work order ${w.id} raised by ${user.name}: ${w.title}` });
        }
        break;
      }
      case 'advanceWorkOrder': {
        const err = t.maint.advance(cmd.workOrderId, cmd.to, { note: cmd.note, downtimeH: cmd.downtimeH });
        if (err) res = { ok: false, error: err };
        else t.log({ kind: 'command', severity: 'info', subsystem: 'system', text: `Work order ${cmd.workOrderId} ${cmd.to === 'completed' ? 'completed' : 'started'} by ${user.name}` });
        break;
      }
      case 'setWardThresholds': {
        const w = t.beds.wards.find((x) => x.id === cmd.wardId);
        if (!w) res = { ok: false, error: 'Ward not found.' };
        else if (!(cmd.warnPct > 0 && cmd.warnPct <= cmd.critPct && cmd.critPct <= 120)) res = { ok: false, error: 'Thresholds must satisfy 0 < warning ≤ critical ≤ 120%.' };
        else {
          w.warnOccupancyPct = cmd.warnPct;
          w.critOccupancyPct = cmd.critPct;
          t.log({ kind: 'command', severity: 'info', subsystem: 'beds', text: `${w.name}: capacity thresholds set to ${cmd.warnPct}% / ${cmd.critPct}% by ${user.name}` });
        }
        break;
      }
      case 'setSimParams':
        if (t.rs && !t.rs.complete) res = { ok: false, error: 'End the running simulation before changing parameters.' };
        else {
          t.baseParams = structuredClone(cmd.params);
          t.params = structuredClone(cmd.params);
          t.log({ kind: 'command', severity: 'info', subsystem: 'system', text: `Simulation parameters updated by ${user.name}` });
        }
        break;
      case 'setLabSpeed':
        this.clock.labSpeed = Math.max(1, Math.min(MAX_SPEED, cmd.speed));
        break;
      case 'setSetpoint': {
        const s = t.ctl.setpoints.get(cmd.pointId);
        const from = s?.value;
        const err = t.ctl.setSetpoint(cmd.pointId, cmd.value);
        if (err) res = { ok: false, error: err };
        else this.logControl(s!.assetId, `${s!.label} setpoint changed from ${from} to ${cmd.value} ${s!.unit}`, user);
        break;
      }
      case 'setOutput': {
        const err = t.ctl.setOutput(cmd.pointId, cmd.mode, cmd.value);
        if (err) res = { ok: false, error: err };
        else {
          const o = t.ctl.out(cmd.pointId);
          this.logControl(o.assetId, `${o.label} ${o.mode === 'auto' ? 'returned to auto' : `set to manual ${o.kind === 'DO' ? (o.manual ? 'on' : 'off') : `${Math.round(o.manual)}%`}`}`, user);
        }
        break;
      }
      case 'tuneLoop': {
        const err = t.ctl.tune(cmd.pointId, cmd.kp, cmd.ti);
        if (err) res = { ok: false, error: err };
        else this.logControl(t.ctl.loops.get(cmd.pointId)!.assetId, `Loop ${cmd.pointId} tuned: gain ${cmd.kp}, integral time ${cmd.ti} s`, user);
        break;
      }
      case 'setSchedule': {
        const err = t.ctl.setSchedule(cmd.pointId, cmd.enabled, cmd.startH, cmd.stopH);
        if (err) res = { ok: false, error: err };
        else this.logControl(cmd.pointId, cmd.enabled ? `Schedule set to ${cmd.startH}:00-${cmd.stopH}:00` : 'Schedule off: runs 24 hours', user);
        break;
      }
      case 'resetControls':
        t.ctl.restoreDefaults();
        t.log({ kind: 'command', severity: 'info', subsystem: 'system', text: `All setpoints, modes, tuning and schedules returned to default by ${user.name}` });
        break;
    }
    this.record(user, cmd.type, target, true);
    this.emit();
    return res;
  }
}
