import type { Status } from '@/domain/types';
import { LIFTS } from '@/seed/subsystemAssets';
import type { TickCtx } from '../context';
import type { SubsystemModel, SubsystemSummary, TwinEngine } from '../engine';
import type { Telemetry } from '../telemetry';
import { powered } from './util';

export type LiftState = 'IDLE' | 'RUNNING' | 'DOORS' | 'FAULT' | 'MAINTENANCE' | 'NO_POWER';
export interface Lift {
  id: string;
  floor: number;
  pos: number; // continuous position for animation
  target: number | null;
  dir: 'up' | 'down' | 'none';
  door: 'open' | 'closed';
  st: LiftState;
  tm: number;
  trips: number;
}

const SPEED = 1 / 3; // floors per second

/** Simulated lift positions and states. No remote control, no rescue functions. */
export class LiftModel implements SubsystemModel {
  id = 'lifts';
  lifts!: Lift[];
  constructor() {
    this.reset();
  }
  reset() {
    this.lifts = LIFTS.map((l, i) => ({ id: l.id, floor: i % 5, pos: i % 5, target: null, dir: 'none', door: 'closed', st: l.inMaintenance ? 'MAINTENANCE' : 'IDLE', tm: 0, trips: 0 }));
  }
  register(tel: Telemetry) {
    for (const l of LIFTS) {
      tel.define(l.id, 'floor', 'Current floor', '', 0);
      tel.define(l.id, 'direction', 'Direction', '', 0);
      tel.define(l.id, 'door', 'Door', '', 0);
      tel.define(l.id, 'state', 'State', '', 0);
      tel.define(l.id, 'trips', 'Trips since start', '', 0);
    }
  }
  step(ctx: TickCtx, t: TwinEngine) {
    for (const l of this.lifts) {
      const spec = LIFTS.find((x) => x.id === l.id)!;
      l.tm += ctx.dt;
      if (l.st === 'MAINTENANCE') continue;
      const fault = ctx.faults.has('lift_fault', l.id);
      const pw = powered(t, spec.feed);
      if (fault && l.st !== 'FAULT') {
        l.st = 'FAULT';
        l.target = null;
        l.dir = 'none';
        l.door = 'closed';
        ctx.log({ kind: 'state', severity: 'critical', subsystem: 'lifts', assetId: l.id, text: `${l.id}: stopped on fault between floors` });
        continue;
      }
      if (l.st === 'FAULT') {
        if (!fault) l.st = 'IDLE';
        continue;
      }
      if (!pw) {
        if (l.st !== 'NO_POWER') {
          l.st = 'NO_POWER';
          l.dir = 'none';
          ctx.log({ kind: 'state', severity: 'warning', subsystem: 'lifts', assetId: l.id, text: `${l.id}: lost supply at floor ${Math.round(l.pos)} (no remote recovery from this platform)` });
        }
        continue;
      }
      if (l.st === 'NO_POWER') {
        l.st = 'IDLE';
        l.pos = Math.round(l.pos);
        l.floor = l.pos;
      }
      switch (l.st) {
        case 'IDLE':
          if (ctx.rng.next() < ctx.dt * 0.12) {
            const tgt = ctx.rng.pick(spec.serves);
            if (tgt !== l.floor) {
              l.target = tgt;
              l.dir = tgt > l.floor ? 'up' : 'down';
              l.st = 'RUNNING';
            }
          }
          break;
        case 'RUNNING': {
          const step = SPEED * ctx.dt * (l.dir === 'up' ? 1 : -1);
          l.pos += step;
          if ((l.dir === 'up' && l.pos >= l.target!) || (l.dir === 'down' && l.pos <= l.target!)) {
            l.pos = l.target!;
            l.floor = l.target!;
            l.target = null;
            l.dir = 'none';
            l.st = 'DOORS';
            l.door = 'open';
            l.tm = 0;
            l.trips++;
          } else l.floor = Math.round(l.pos);
          break;
        }
        case 'DOORS':
          if (l.tm > 4) {
            l.door = 'closed';
            l.st = 'IDLE';
          }
          break;
      }
    }
    this.write(ctx);
  }
  private write(ctx: TickCtx) {
    const w = (a: string, k: string, v: number | string) => ctx.tel.write(a, k, v, ctx.t, ctx.iso, { runId: ctx.runId });
    for (const l of this.lifts) {
      w(l.id, 'floor', l.floor);
      w(l.id, 'direction', l.dir);
      w(l.id, 'door', l.door);
      w(l.id, 'state', l.st);
      w(l.id, 'trips', l.trips);
      ctx.alarms.set(l.st === 'FAULT', { code: 'LIFT_FAULT', assetId: l.id, subsystem: 'lifts', severity: 'critical', title: 'Lift stopped on fault (possible entrapment, follow site procedure)', locationId: 'RM-ROOF' }, ctx);
      ctx.alarms.set(l.st === 'NO_POWER', { code: 'LIFT_NO_POWER', assetId: l.id, subsystem: 'lifts', severity: 'warning', title: 'Lift out of service: no electrical supply', locationId: 'RM-ROOF' }, ctx);
      ctx.alarms.set(l.st === 'MAINTENANCE', { code: 'LIFT_MAINT', assetId: l.id, subsystem: 'lifts', severity: 'info', title: 'Lift out of service for planned maintenance', locationId: 'RM-ROOF' }, ctx);
    }
  }
  summaries(): SubsystemSummary[] {
    const ls = this.lifts;
    const svc = ls.filter((l) => ['IDLE', 'RUNNING', 'DOORS'].includes(l.st)).length;
    const st: Status = ls.some((l) => l.st === 'FAULT') ? 'critical' : ls.some((l) => l.st === 'NO_POWER') ? 'warning' : 'normal';
    return [{ id: 'lifts', label: 'Lifts', route: '/lifts', status: st, detail: `${svc}/${ls.length} in service`, assetIds: ls.map((l) => l.id) }];
  }
}
