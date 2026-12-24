import type { Status } from '@/domain/types';
import { WARDS } from '@/seed/hospital';
import { DOORS, SEC_FEED } from '@/seed/services';
import type { TickCtx } from '../context';
import type { SubsystemModel, SubsystemSummary, TwinEngine } from '../engine';
import type { Telemetry } from '../telemetry';
import { fireActions } from './fire';
import { approach, clamp, dayProfile, powered, writer } from './util';

/** RELEASED: unlocked by the fire alarm. HELD: open far too long. FORCED: opened without a valid badge. */
export type DoorState = 'LOCKED' | 'OPEN' | 'HELD' | 'FORCED' | 'RELEASED';
export interface Door {
  id: string;
  st: DoorState;
  /** 0 closed, 1 fully open. */
  pos: number;
  openS: number;
  entries: number;
  refused: number;
  /** Seconds since the last badge reading, and its result, for the reader light. */
  readS: number;
  readOk: boolean;
}
export type CallLevel = 'normal' | 'assist' | 'emergency';
export interface NurseCall {
  id: number;
  wardId: string;
  level: CallLevel;
  waitS: number;
  /** A nurse has arrived and will reset the call at the bed. */
  attendS: number | null;
}
const HELD_S = 30;
const LIMIT: Record<CallLevel, number> = { normal: 300, assist: 120, emergency: 45 };

/** Access control, cameras and nurse call. The BMS shows their state and never opens a door or answers a call. */
export class SecurityModel implements SubsystemModel {
  id = 'security';
  doors!: Door[];
  cameras!: { id: string; doorId: string; online: boolean }[];
  calls!: NurseCall[];
  storagePct = 71;
  avgAnswerS = 60;
  answered = 0;
  released = false;
  power = true;
  private seq = 0;
  constructor() {
    this.reset();
  }
  reset() {
    this.doors = DOORS.map((d) => ({ id: d.id, st: 'LOCKED', pos: 0, openS: 0, entries: 0, refused: 0, readS: 99, readOk: true }));
    this.cameras = DOORS.map((d) => ({ id: d.cameraId, doorId: d.id, online: true }));
    this.calls = [];
    this.storagePct = 71;
    this.avgAnswerS = 60;
    this.answered = 0;
    this.released = false;
    this.power = true;
    this.seq = 0;
  }
  register(tel: Telemetry) {
    const p = (controller: string) => ({ controller });
    for (const d of DOORS) {
      tel.define(d.id, 'state', 'Door state', '', 0, { io: 'DI', ...p('ACS-1') });
      tel.define(d.id, 'entries', 'Entries since start', '', 0, { io: 'AV', ...p('ACS-1') });
      tel.define(d.id, 'refused', 'Badges refused', '', 0, { io: 'AV', ...p('ACS-1') });
      tel.define(d.cameraId, 'online', 'Camera online', '', 0, { io: 'DI', ...p('NVR-1') });
    }
    tel.define('ACS-1', 'secure', 'Doors locked', '', 0, { io: 'AV', ...p('ACS-1') });
    tel.define('NVR-1', 'online', 'Cameras online', '', 0, { io: 'AV', ...p('NVR-1') });
    tel.define('NVR-1', 'storage', 'Recording space used', '%', 0, { io: 'AI', ...p('NVR-1'), limits: { hi: 90 } });
    tel.define('NCS-1', 'waiting', 'Calls waiting', '', 0, { io: 'AV', ...p('NCS-1') });
    tel.define('NCS-1', 'answer', 'Average time to answer', 's', 0, { io: 'AV', ...p('NCS-1'), limits: { hi: 180 } });
    for (const w of WARDS) {
      tel.define(`NC-${w.id}`, 'waiting', 'Calls waiting', '', 0, { io: 'AV', ...p('NCS-1') });
      tel.define(`NC-${w.id}`, 'longest', 'Longest wait', 's', 0, { io: 'AV', ...p('NCS-1') });
    }
  }

  step(ctx: TickCtx, t: TwinEngine) {
    const dt = ctx.dt;
    this.power = powered(t, SEC_FEED);
    const day = dayProfile(t.hour());
    const fire = fireActions(t);
    const alarmS = fire?.alarmS ?? 0;
    const was = this.released;
    this.released = alarmS > 0;
    if (this.released !== was) ctx.log({ kind: 'state', severity: this.released ? 'warning' : 'ok', subsystem: 'security', assetId: 'ACS-1', text: this.released ? 'SIMULATION: fire alarm releases the door locks so that people can leave' : 'Door locks active again' });

    DOORS.forEach((spec, i) => this.stepDoor(this.doors[i], spec, ctx, day, alarmS));
    for (const c of this.cameras) c.online = this.power && !ctx.faults.has('camera_fail', c.id);
    this.storagePct = clamp(this.storagePct + (dt / 3600) * 0.4, 0, 100);
    if (this.storagePct > 84) this.storagePct = 71; // oldest recordings are deleted
    this.stepCalls(ctx, day);
    this.write(ctx);
  }

  private stepDoor(d: Door, spec: (typeof DOORS)[number], ctx: TickCtx, day: number, alarmS: number) {
    const dt = ctx.dt;
    d.readS += dt;
    const forced = ctx.faults.has('door_forced', d.id);
    const propped = ctx.faults.has('door_open', d.id);
    if (alarmS > spec.releaseDelayS && alarmS > 0) d.st = 'RELEASED';
    else if (forced) d.st = 'FORCED';
    else {
      if (d.st === 'RELEASED' || d.st === 'FORCED') d.st = 'LOCKED';
      if (d.st === 'LOCKED' && ctx.rng.next() < (spec.busy / 60) * day * dt) {
        d.readS = 0;
        d.readOk = ctx.rng.next() > 0.05;
        if (d.readOk) {
          d.st = 'OPEN';
          d.openS = 0;
          d.entries++;
        } else d.refused++;
      }
      if (propped && d.st === 'LOCKED') {
        d.st = 'OPEN';
        d.openS = 0;
      }
      if (d.st === 'OPEN' || d.st === 'HELD') {
        d.openS += dt;
        if (d.openS > 6 && !propped) d.st = 'LOCKED';
        else if (d.openS > HELD_S) d.st = 'HELD';
      }
    }
    const open = d.st === 'LOCKED' ? 0 : d.st === 'RELEASED' ? 0.55 : 1;
    d.pos = approach(d.pos, open, dt, 0.8);
  }

  private stepCalls(ctx: TickCtx, day: number) {
    const dt = ctx.dt;
    for (const w of WARDS) {
      if (ctx.rng.next() < w.configuredBeds * 0.00006 * day * dt) {
        const r = ctx.rng.next();
        const level: CallLevel = r < 0.03 ? 'emergency' : r < 0.12 ? 'assist' : 'normal';
        this.calls.push({ id: ++this.seq, wardId: w.id, level, waitS: 0, attendS: null });
      }
      const short = ctx.faults.has('staff_short', `NC-${w.id}`);
      // Staff answer the most urgent call first. A short-staffed ward has nobody free most of the time.
      const open = this.calls.filter((c) => c.wardId === w.id && c.attendS === null).sort((a, b) => LIMIT[a.level] - LIMIT[b.level] || b.waitS - a.waitS);
      const busy = this.calls.filter((c) => c.wardId === w.id && c.attendS !== null).length;
      const c = open[0];
      if (c && busy < (short ? 1 : 3)) {
        const rate = (c.level === 'emergency' ? 1 / 9 : c.level === 'assist' ? 1 / 22 : 1 / 60) * (short ? 0.12 : 1);
        if (ctx.rng.next() < rate * dt) {
          c.attendS = 0;
          this.answered++;
          this.avgAnswerS += (c.waitS - this.avgAnswerS) / 20;
        }
      }
      if (short && ctx.rng.next() < 0.01 * dt) this.calls.push({ id: ++this.seq, wardId: w.id, level: 'normal', waitS: 0, attendS: null });
    }
    for (const c of this.calls) {
      if (c.attendS === null) c.waitS += dt;
      else c.attendS += dt;
    }
    this.calls = this.calls.filter((c) => (c.attendS ?? 0) < 45).slice(-120);
  }
  /** Calls nobody has answered yet. */
  waiting(wardId?: string) {
    return this.calls.filter((c) => c.attendS === null && (!wardId || c.wardId === wardId));
  }

  private write(ctx: TickCtx) {
    const w = writer(ctx);
    const at = { subsystem: 'security' as const };
    this.doors.forEach((d, i) => {
      const spec = DOORS[i];
      const cam = this.cameras[i];
      w(d.id, 'state', d.st);
      w(d.id, 'entries', d.entries);
      w(d.id, 'refused', d.refused);
      w(cam.id, 'online', cam.online);
      ctx.alarms.set(d.st === 'HELD', { ...at, code: 'DOOR_HELD', assetId: d.id, severity: 'warning', title: `${spec.name}: door open too long`, locationId: spec.locationId }, ctx);
      ctx.alarms.set(d.st === 'FORCED', { ...at, code: 'DOOR_FORCED', assetId: d.id, severity: 'critical', title: `${spec.name}: door opened without a badge`, locationId: spec.locationId }, ctx);
      ctx.alarms.set(!cam.online, { ...at, code: 'CAMERA_LOST', assetId: cam.id, severity: 'warning', title: `No picture from the camera, ${spec.name.toLowerCase()}`, locationId: spec.locationId }, ctx);
    });
    w('ACS-1', 'secure', this.doors.filter((d) => d.st === 'LOCKED').length);
    w('NVR-1', 'online', this.cameras.filter((c) => c.online).length);
    w('NVR-1', 'storage', this.storagePct);
    w('NCS-1', 'waiting', this.waiting().length);
    w('NCS-1', 'answer', this.avgAnswerS);
    ctx.alarms.set(this.released, { ...at, code: 'DOORS_RELEASED', assetId: 'ACS-1', severity: 'warning', title: 'SIMULATION DRILL: door locks released by the fire alarm', locationId: 'ITC' }, ctx);
    for (const wd of WARDS) {
      const q = this.waiting(wd.id);
      const id = `NC-${wd.id}`;
      w(id, 'waiting', q.length);
      w(id, 'longest', q.reduce((m, c) => Math.max(m, c.waitS), 0));
      ctx.alarms.set(q.some((c) => c.level !== 'emergency' && c.waitS > LIMIT[c.level]), { ...at, code: 'CALL_WAIT', assetId: id, severity: 'warning', title: `${wd.name}: a patient has waited too long for a nurse`, locationId: wd.departmentId }, ctx);
      ctx.alarms.set(q.some((c) => c.level === 'emergency' && c.waitS > LIMIT.emergency), { ...at, code: 'CALL_EMERGENCY', assetId: id, severity: 'critical', title: `${wd.name}: emergency call not answered`, locationId: wd.departmentId }, ctx);
    }
  }
  summaries(): SubsystemSummary[] {
    const forced = this.doors.some((d) => d.st === 'FORCED');
    const late = this.waiting().some((c) => c.waitS > LIMIT[c.level]);
    const urgent = this.waiting().some((c) => c.level === 'emergency' && c.waitS > LIMIT.emergency);
    const off = this.cameras.filter((c) => !c.online).length;
    const st: Status = forced || urgent ? 'critical' : late || off || this.released || this.doors.some((d) => d.st === 'HELD') ? 'warning' : 'normal';
    return [{ id: 'security', label: 'Security and nurse call', route: '/security', status: st, detail: `${this.waiting().length} calls waiting · ${off ? `${off} camera(s) lost` : 'all cameras online'}`, assetIds: ['ACS-1', 'NVR-1', 'NCS-1', ...DOORS.flatMap((d) => [d.id, d.cameraId]), ...WARDS.map((w) => `NC-${w.id}`)] }];
  }
}
export const CALL_LIMIT_S = LIMIT;
