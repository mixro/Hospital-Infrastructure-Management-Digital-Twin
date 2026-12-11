import { can } from '@/domain/permissions';
import type { AuditEntry, DemoUser, Permission } from '@/domain/types';
import { TwinEngine } from '@/engine/engine';
import type { ClockState, Command, CommandResult, TwinSource } from './TwinSource';

const DT = 0.5;
const INTERVAL_MS = 200;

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
  readonly clock: ClockState = { playing: true, speed: 5 };
  readonly audit: AuditEntry[] = [];
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = 0;
  private acc = 0;
  private auditSeq = 0;

  constructor(readonly twin: TwinEngine) {}

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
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
    // Outside a run the twin runs at real time; runs use the chosen speed.
    const runActive = !!this.twin.rs && !this.twin.rs.complete;
    this.acc += real * (runActive ? this.clock.speed : 1);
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
    if (n) this.emit();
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
      if (sc?.requires === 'sim.run_restricted' || (cmd.faults?.length ?? 0) > 0) need = 'sim.run_restricted';
    }
    const target = 'scenarioId' in cmd ? cmd.scenarioId : 'alarmId' in cmd ? cmd.alarmId : 'bedId' in cmd ? cmd.bedId : '';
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
        this.clock.speed = Math.max(1, Math.min(50, cmd.speed));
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
    }
    this.record(user, cmd.type, target, true);
    this.emit();
    return res;
  }
}
