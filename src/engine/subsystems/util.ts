import type { Subsystem } from '@/domain/types';
import type { TickCtx } from '../context';
import type { ControlBank } from '../controls';
import type { TwinEngine } from '../engine';

/** Is the electrical load (or node) that feeds this equipment energised? */
export function powered(t: TwinEngine, feed: string): boolean {
  return t.elec.s.loadOn[feed] ?? t.elec.s.live[feed] ?? false;
}

/** Demand through the day: low at night, highest around midday. 0.55 to 1. */
export function dayProfile(hour: number): number {
  return 0.55 + 0.45 * Math.max(0, Math.sin(((hour - 6) / 24) * 2 * Math.PI));
}

/** First-order approach of `v` towards `target` with time constant `tau` seconds. */
export function approach(v: number, target: number, dt: number, tau: number) {
  return v + (target - v) * Math.min(1, dt / tau);
}

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Shorthand point writer for one tick. */
export const writer = (ctx: TickCtx) => (assetId: string, key: string, v: number | string | boolean) => ctx.tel.write(assetId, key, v, ctx.t, ctx.iso, { runId: ctx.runId });

/** Info alarm on every asset that has an output in manual, so nothing stays overridden unnoticed. */
export function manualAlarms(ctx: TickCtx, ctl: ControlBank, subsystem: Subsystem, assetIds: string[], locationOf: (id: string) => string) {
  for (const id of assetIds) {
    const o = ctl.overridden(id);
    ctx.alarms.set(o.length > 0, { code: 'MANUAL', assetId: id, subsystem, severity: 'info', title: `In manual: ${o.map((x) => x.label.toLowerCase()).join(', ')}`, locationId: locationOf(id) }, ctx);
  }
}

/** One machine of a duty and standby group. */
export interface Machine {
  id: string;
  running: boolean;
  /** Commanded on but no running status seen: the controller stops relying on it. */
  failed: boolean;
  failS: number;
  runH: number;
  starts: number;
}
export const machine = (id: string): Machine => ({ id, running: false, failed: false, failS: 0, runH: 0, starts: 0 });

export interface DutyGroup<M extends Machine = Machine> {
  items: M[];
  /** Index of the duty machine. */
  lead: number;
}

/**
 * Duty and standby sequence. Asks for `need` machines, starting with the duty one, skips any that has
 * failed or is switched off, and changes the duty machine at each fresh start so that running hours stay even.
 */
export function stepDuty(g: DutyGroup, need: number, dt: number, o: { ctl?: ControlBank; power: boolean; ok: (id: string) => boolean; rotate?: boolean; onFail?: (id: string, next: string | undefined) => void }) {
  const n = g.items.length;
  if (o.rotate && need > 0 && g.items.every((m) => !m.running && (m.failed || m.failS === 0))) g.lead = (g.lead + 1) % n;
  const order = Array.from({ length: n }, (_, i) => g.items[(g.lead + i) % n]);
  // A machine switched off by hand is not available either, so the standby takes its place.
  const off = (id: string) => o.ctl?.out(`${id}.start`).mode === 'manual' && o.ctl.out(`${id}.start`).manual < 1;
  const pick = order.filter((m) => !m.failed && !off(m.id)).slice(0, need);
  for (const m of g.items) {
    const auto = pick.includes(m) ? 1 : 0;
    const cmd = (o.ctl ? o.ctl.drive(`${m.id}.start`, auto) : auto) > 0;
    const was = m.running;
    m.running = cmd && o.power && o.ok(m.id);
    o.ctl?.move(`${m.id}.start`, m.running ? 1 : 0, dt);
    if (m.running && !was) m.starts++;
    if (m.running) m.runH += dt / 3600;
    if (cmd && o.power && !m.running) {
      m.failS += dt;
      if (m.failS >= 4 && !m.failed) {
        m.failed = true;
        o.onFail?.(m.id, order.find((x) => !x.failed && !x.running)?.id);
      }
    } else if (o.ok(m.id)) {
      // Repaired: available again.
      m.failS = 0;
      m.failed = false;
    }
  }
}
