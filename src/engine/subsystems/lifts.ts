import type { Status } from '@/domain/types';
import { LIFTS } from '@/seed/subsystemAssets';
import type { TickCtx } from '../context';
import type { SubsystemModel, SubsystemSummary, TwinEngine } from '../engine';
import type { Telemetry } from '../telemetry';
import { fireActions } from './fire';
import { clamp, dayProfile, powered, writer } from './util';

export type LiftState = 'IDLE' | 'RUNNING' | 'DOORS' | 'RECALL' | 'FAULT' | 'MAINTENANCE' | 'NO_POWER';
export interface Lift {
  id: string;
  floor: number;
  /** Continuous position in floors, for animation. */
  pos: number;
  /** Speed in floors per second, signed. */
  v: number;
  target: number | null;
  dir: 'up' | 'down' | 'none';
  door: 'open' | 'closed';
  /** 0 closed, 1 fully open. */
  doorPos: number;
  st: LiftState;
  tm: number;
  trips: number;
  /** Floors chosen by the people inside. */
  stops: number[];
  people: number;
}
/** A landing call: somebody waiting on a floor. */
export interface Call {
  id: number;
  group: string;
  floor: number;
  to: number;
  dir: 'up' | 'down';
  waitS: number;
  lift: string | null;
}

const V_MAX = 0.42; // floors per second
const ACC = 0.22;
const DOOR_S = 1.8;
const DWELL_S = 4;

/** Lifts with group control: one controller per group sends the best placed car to each call. No remote control and no rescue functions. */
export class LiftModel implements SubsystemModel {
  id = 'lifts';
  lifts!: Lift[];
  calls!: Call[];
  /** Average wait of recent calls, seconds. */
  avgWaitS = 0;
  answered = 0;
  recall = false;
  private seq = 0;
  constructor() {
    this.reset();
  }
  reset() {
    this.lifts = LIFTS.map((l, i) => ({ id: l.id, floor: i % 5, pos: i % 5, v: 0, target: null, dir: 'none', door: 'closed', doorPos: 0, st: l.inMaintenance ? 'MAINTENANCE' : 'IDLE', tm: 0, trips: 0, stops: [], people: 0 }));
    this.calls = [];
    this.avgWaitS = 0;
    this.answered = 0;
    this.recall = false;
    this.seq = 0;
  }
  register(tel: Telemetry) {
    const p = { controller: 'LGC-1' };
    const di = { io: 'DI' as const, ...p };
    const ai = { io: 'AI' as const, ...p };
    for (const l of LIFTS) {
      tel.define(l.id, 'floor', 'Current floor', '', 0, ai);
      tel.define(l.id, 'direction', 'Direction', '', 0, di);
      tel.define(l.id, 'door', 'Door', '', 0, di);
      tel.define(l.id, 'state', 'State', '', 0, di);
      tel.define(l.id, 'load', 'Load in the car', '%', 0, ai);
      tel.define(l.id, 'trips', 'Trips since start', '', 0, { io: 'AV', ...p });
    }
    tel.define('LGC-1', 'waiting', 'Calls waiting', '', 0, { io: 'AV', ...p });
    tel.define('LGC-1', 'avg_wait', 'Average waiting time', 's', 0, { io: 'AV', ...p, limits: { hi: 45, hiHi: 90 } });
    tel.define('LGC-1', 'recall', 'Fire recall active', '', 0, di);
  }

  private inService(l: Lift) {
    return l.st === 'IDLE' || l.st === 'RUNNING' || l.st === 'DOORS';
  }

  step(ctx: TickCtx, t: TwinEngine) {
    const dt = ctx.dt;
    const home = fireActions(t)?.recallTo ?? null;
    if ((home !== null) !== this.recall) {
      this.recall = home !== null;
      ctx.log({ kind: 'command', severity: this.recall ? 'warning' : 'ok', subsystem: 'lifts', assetId: 'LGC-1', text: this.recall ? `SIMULATION: fire recall, all lifts sent to ${home === 0 ? 'the ground floor' : 'the first floor'} and held there with doors open` : 'Fire recall ended, lifts back in service' });
    }
    if (this.recall) this.calls = [];
    else if (dt > 0) this.newCalls(ctx, dayProfile(t.hour()));
    for (const c of this.calls) c.waitS += dt;
    this.dispatch();

    for (const l of this.lifts) {
      const spec = LIFTS.find((x) => x.id === l.id)!;
      l.tm += dt;
      if (l.st === 'MAINTENANCE') continue;
      const fault = ctx.faults.has('lift_fault', l.id);
      if (fault) {
        if (l.st !== 'FAULT') {
          Object.assign(l, { st: 'FAULT', target: null, dir: 'none', door: 'closed', doorPos: 0, v: 0, stops: [] });
          this.release(l.id);
          ctx.log({ kind: 'state', severity: 'critical', subsystem: 'lifts', assetId: l.id, text: `${l.id}: stopped on fault between floors` });
        }
        continue;
      }
      if (l.st === 'FAULT') l.st = 'IDLE';
      if (!powered(t, spec.feed)) {
        if (l.st !== 'NO_POWER') {
          Object.assign(l, { st: 'NO_POWER', dir: 'none', v: 0, stops: [], target: null });
          this.release(l.id);
          ctx.log({ kind: 'state', severity: 'warning', subsystem: 'lifts', assetId: l.id, text: `${l.id}: lost supply at floor ${Math.round(l.pos)} (no remote recovery from this platform)` });
        }
        continue;
      }
      if (l.st === 'NO_POWER') {
        // Controllers send a car to the nearest floor after a power failure.
        l.st = 'RUNNING';
        l.stops = [Math.round(l.pos)];
      }
      if (home !== null) this.runRecall(l, clamp(home, Math.min(...spec.serves), 4), dt);
      else {
        if (l.st === 'RECALL') l.st = 'DOORS';
        this.run(l, dt);
      }
    }
    this.write(ctx);
  }

  private newCalls(ctx: TickCtx, day: number) {
    for (const [group, perS] of [['passenger', 0.055], ['bed', 0.018], ['service', 0.014]] as const) {
      if (ctx.rng.next() > perS * day * ctx.dt || this.calls.filter((c) => c.group === group).length > 7) continue;
      const serves = LIFTS.find((l) => l.kind === group)!.serves;
      // Most passenger trips start or end at the entrance on the ground floor.
      const lobby = group === 'passenger' && ctx.rng.next() < 0.6;
      const up = ctx.rng.next() < 0.5;
      let from = lobby && up ? 0 : ctx.rng.pick(serves);
      const to = lobby && !up ? 0 : ctx.rng.pick(serves);
      if (from === to) from = to === 0 ? 3 : 0;
      this.calls.push({ id: ++this.seq, group, floor: from, to, dir: to > from ? 'up' : 'down', waitS: 0, lift: null });
    }
  }

  private release(id: string) {
    for (const c of this.calls) if (c.lift === id) c.lift = null;
  }

  /** Group control: give each new call to the car that can reach it soonest. */
  private dispatch() {
    for (const c of this.calls) {
      if (c.lift) continue;
      let best: { l: Lift; cost: number } | null = null;
      for (const l of this.lifts) {
        if (LIFTS.find((x) => x.id === l.id)!.kind !== c.group || !this.inService(l)) continue;
        const towards = l.dir === 'none' || (l.dir === 'up' ? c.floor >= l.pos && c.dir === 'up' : c.floor <= l.pos && c.dir === 'down');
        const cost = Math.abs(l.pos - c.floor) / V_MAX + l.stops.length * 7 + this.calls.filter((x) => x.lift === l.id).length * 6 + (towards ? 0 : 14);
        if (!best || cost < best.cost) best = { l, cost };
      }
      if (best) c.lift = best.l.id;
    }
  }

  /** Next stop in the direction of travel first, otherwise turn round. */
  private next(l: Lift): number | null {
    const all = [...l.stops, ...this.calls.filter((c) => c.lift === l.id).map((c) => c.floor)];
    if (!all.length) return null;
    // A car that is moving can only stop where it still has room to brake.
    const brake = (l.v * l.v) / (2 * ACC);
    const ahead = all.filter((f) => (l.dir === 'up' ? f >= l.pos + brake - 0.02 : l.dir === 'down' ? f <= l.pos - brake + 0.02 : false));
    if (ahead.length) return l.dir === 'up' ? Math.min(...ahead) : Math.max(...ahead);
    if (Math.abs(l.v) > 0.01) return l.target;
    return all.sort((a, b) => Math.abs(a - l.pos) - Math.abs(b - l.pos))[0];
  }

  /** Accelerate, travel and brake to `l.target`. Returns true on arrival. */
  private travel(l: Lift, dt: number): boolean {
    const d = l.target! - l.pos;
    const s = Math.sign(d);
    const limit = Math.min(V_MAX, Math.sqrt(2 * ACC * Math.abs(d)) + 0.02);
    const speed = Math.min(limit, Math.abs(l.v) + ACC * dt);
    l.v = s * speed;
    l.dir = s > 0 ? 'up' : s < 0 ? 'down' : l.dir;
    if (Math.abs(d) <= speed * dt + 0.004) {
      l.pos = l.target!;
      l.v = 0;
      l.floor = l.pos;
      return true;
    }
    l.pos += l.v * dt;
    l.floor = Math.round(l.pos);
    return false;
  }

  private run(l: Lift, dt: number) {
    if (l.st === 'DOORS') {
      const closing = l.tm > DOOR_S + DWELL_S;
      l.doorPos = clamp(l.doorPos + (closing ? -dt : dt) / DOOR_S, 0, 1);
      l.door = l.doorPos > 0.02 ? 'open' : 'closed';
      if (!closing || l.doorPos > 0) return;
      l.st = 'IDLE';
    }
    const n = this.next(l);
    if (n === null) {
      l.st = 'IDLE';
      l.dir = 'none';
      l.target = null;
      return;
    }
    l.target = n;
    l.st = 'RUNNING';
    if (!this.travel(l, dt)) return;
    // Arrived: let people out, let waiting people in.
    const out = l.stops.filter((f) => f === l.floor).length;
    l.stops = l.stops.filter((f) => f !== l.floor);
    const here = this.calls.filter((c) => c.lift === l.id && c.floor === l.floor);
    for (const c of here) {
      l.stops.push(c.to);
      this.answered++;
      this.avgWaitS += (c.waitS - this.avgWaitS) / Math.min(this.answered, 20);
    }
    this.calls = this.calls.filter((c) => !here.includes(c));
    l.people = l.stops.length ? clamp(l.people - out * 2 + here.length * 2, 1, 12) : 0;
    l.st = 'DOORS';
    l.target = null;
    l.tm = 0;
    l.trips++;
  }

  private runRecall(l: Lift, home: number, dt: number) {
    l.stops = [];
    // Doors must close before the car moves.
    if (l.pos !== home && l.doorPos > 0) {
      l.st = 'DOORS';
      l.doorPos = Math.max(0, l.doorPos - dt / DOOR_S);
      l.door = l.doorPos > 0.02 ? 'open' : 'closed';
      return;
    }
    if (l.pos !== home) {
      l.st = 'RUNNING';
      l.target = home;
      // Brake first if the car is moving the wrong way.
      if (Math.sign(home - l.pos) !== Math.sign(l.v)) l.v = 0;
      if (!this.travel(l, dt)) return;
    }
    l.st = 'RECALL';
    l.target = null;
    l.dir = 'none';
    l.people = 0;
    l.doorPos = Math.min(1, l.doorPos + dt / DOOR_S);
    l.door = 'open';
  }

  private write(ctx: TickCtx) {
    const w = writer(ctx);
    for (const l of this.lifts) {
      w(l.id, 'floor', l.floor);
      w(l.id, 'direction', l.dir);
      w(l.id, 'door', l.door);
      w(l.id, 'state', l.st);
      w(l.id, 'load', (l.people / 16) * 100);
      w(l.id, 'trips', l.trips);
      ctx.alarms.set(l.st === 'FAULT', { code: 'LIFT_FAULT', assetId: l.id, subsystem: 'lifts', severity: 'critical', title: 'Lift stopped on fault (possible entrapment, follow site procedure)', locationId: 'RM-ROOF' }, ctx);
      ctx.alarms.set(l.st === 'NO_POWER', { code: 'LIFT_NO_POWER', assetId: l.id, subsystem: 'lifts', severity: 'warning', title: 'Lift out of service: no electrical supply', locationId: 'RM-ROOF' }, ctx);
      ctx.alarms.set(l.st === 'MAINTENANCE', { code: 'LIFT_MAINT', assetId: l.id, subsystem: 'lifts', severity: 'info', title: 'Lift out of service for planned maintenance', locationId: 'RM-ROOF' }, ctx);
    }
    w('LGC-1', 'waiting', this.calls.length);
    w('LGC-1', 'avg_wait', this.avgWaitS);
    w('LGC-1', 'recall', this.recall);
    ctx.alarms.set(this.recall, { code: 'LIFT_RECALL', assetId: 'LGC-1', subsystem: 'lifts', severity: 'warning', title: 'SIMULATION DRILL: lifts recalled by the fire alarm', locationId: 'RM-ROOF' }, ctx);
  }
  summaries(): SubsystemSummary[] {
    const ls = this.lifts;
    const svc = ls.filter((l) => this.inService(l)).length;
    const st: Status = ls.some((l) => l.st === 'FAULT') ? 'critical' : this.recall || ls.some((l) => l.st === 'NO_POWER') ? 'warning' : 'normal';
    return [{ id: 'lifts', label: 'Lifts', route: '/lifts', status: st, detail: this.recall ? 'recalled by fire alarm (drill)' : `${svc}/${ls.length} in service`, assetIds: [...ls.map((l) => l.id), 'LGC-1'] }];
  }
}
