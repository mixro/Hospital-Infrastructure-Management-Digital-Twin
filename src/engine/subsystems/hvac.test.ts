import { describe, expect, it } from 'vitest';
import { ControlBank } from '../controls';
import { createSubsystems, getModel } from '../subsystems';
import { siteStatus } from '../summary';
import { makeEngine } from '../testkit';
import { SimulatedSource } from '@/source/SimulatedSource';
import type { DemoUser } from '@/domain/types';
import type { HvacModel } from './hvac';

const setup = () => {
  const e = makeEngine(createSubsystems());
  const m = getModel<HvacModel>(e.subsystems, 'hvac');
  return { e, m, ahu: (id: string) => m.s.ahus.find((a) => a.id === id)! };
};
const run = (e: ReturnType<typeof setup>['e'], s: number) => e.runUntil(() => false, s);
const ENG: DemoUser = { id: 'U', name: 'E', role: 'engineer' };
const VIEW: DemoUser = { id: 'V', name: 'V', role: 'viewer' };

describe('HVAC steady state', () => {
  it('holds every loop at its setpoint', () => {
    const { e, m } = setup();
    run(e, 300);
    for (const a of m.s.ahus) {
      expect(Math.abs(a.roomC - e.ctl.sp(`${a.id}.room_sp`)), a.id).toBeLessThan(0.7);
      expect(Math.abs(a.staticPa - 350), a.id).toBeLessThan(15);
    }
    expect(m.s.chwsC).toBeCloseTo(6.5, 0);
    expect(m.s.cwsC).toBeCloseTo(28, 0);
  });
  it('balances heat: tower rejection exceeds cooling by the compressor power', () => {
    const { m } = setup();
    expect(m.s.cwrC).toBeGreaterThan(m.s.cwsC);
    expect(m.s.coolingKw / m.s.plantKw).toBeGreaterThan(2.5);
    expect(m.s.coolingKw / m.s.plantKw).toBeLessThan(6);
  });
  it('drives the electrical load of the chiller feeder', () => {
    const { e, m } = setup();
    run(e, 5);
    expect(e.elec.s.loadKw['LD-CHL-N']).toBeGreaterThan(m.s.plantKw * 0.8);
    expect(e.elec.s.loadKw['LD-CHL-N']).toBeLessThan(m.s.plantKw * 1.2);
  });
});

describe('operator actions', () => {
  it('a higher room setpoint closes the cooling valve and warms the room', () => {
    const { e, ahu } = setup();
    const v0 = ahu('AHU-THR').clgPct;
    e.ctl.setSetpoint('AHU-THR.room_sp', 22);
    run(e, 360);
    expect(ahu('AHU-THR').clgPct).toBeLessThan(v0);
    expect(ahu('AHU-THR').roomC).toBeGreaterThan(21.5);
  });
  it('a valve closed in manual overheats the room, and auto recovers it', () => {
    const { e, ahu } = setup();
    e.ctl.setOutput('AHU-THR.clg_valve', 'manual', 0);
    run(e, 240);
    expect(ahu('AHU-THR').roomC).toBeGreaterThan(24);
    expect(e.alarms.isOpen('ZONE_TEMP', 'AHU-THR')).toBe(true);
    expect(e.alarms.isOpen('MANUAL', 'AHU-THR')).toBe(true);
    e.ctl.setOutput('AHU-THR.clg_valve', 'auto');
    run(e, 1500);
    expect(ahu('AHU-THR').roomC).toBeLessThan(21);
    expect(e.alarms.isOpen('ZONE_TEMP', 'AHU-THR')).toBe(false);
  });
  it('too much extract turns the theatre pressure negative', () => {
    const { e, ahu } = setup();
    e.ctl.setOutput('AHU-THR.extract', 'manual', 100);
    run(e, 60);
    expect(ahu('AHU-THR').dpPa).toBeLessThan(0);
    expect(e.alarms.isOpen('ZONE_DP', 'AHU-THR')).toBe(true);
  });
  it('schedule off stops a unit without raising a fault', () => {
    const { e, ahu } = setup();
    e.ctl.setSchedule('AHU-OPD', true, 20, 21);
    run(e, 60);
    expect(ahu('AHU-OPD').running).toBe(false);
    expect(ahu('AHU-OPD').scheduledOff).toBe(true);
    expect(e.alarms.isOpen('AHU_STOPPED', 'AHU-OPD')).toBe(false);
  });
  it('rejects out-of-range setpoints and users without permission', () => {
    const { e } = setup();
    const src = new SimulatedSource(e);
    expect(src.command({ type: 'setSetpoint', pointId: 'AHU-THR.room_sp', value: 40 }, ENG).ok).toBe(false);
    expect(src.command({ type: 'setSetpoint', pointId: 'AHU-THR.room_sp', value: 21 }, VIEW).ok).toBe(false);
    expect(src.command({ type: 'setSetpoint', pointId: 'AHU-THR.room_sp', value: 21 }, ENG).ok).toBe(true);
    expect(e.ctl.sp('AHU-THR.room_sp')).toBe(21);
    e.resetRun();
    expect(e.ctl.sp('AHU-THR.room_sp')).toBe(20);
  });
});

describe('plant faults', () => {
  it('starts the standby pump when the duty pump fails', () => {
    const { e, m } = setup();
    e.startRun('chw-pump-fail', 'automatic');
    run(e, 40);
    expect(e.alarms.isOpen('PUMP_FAIL', 'CHWP-1')).toBe(true);
    expect(m.s.pumps.map((p) => p.running)).toEqual([false, true, true]);
    expect(m.s.chillers.some((c) => c.running)).toBe(true);
  });
  it('trips the chillers on high condenser pressure when the tower fans fail', () => {
    const { e, m } = setup();
    e.startRun('tower-fan-fail', 'automatic');
    run(e, 420);
    expect(m.s.chillers.some((c) => c.hpTrip)).toBe(true);
  });
  it('flags a cooling valve that does not follow its command', () => {
    const { e } = setup();
    e.startRun('valve-stuck', 'automatic');
    run(e, 240);
    expect(e.alarms.isOpen('VALVE_DEV', 'AHU-ICU')).toBe(true);
  });
  it('a drifting sensor warms the room while its reading looks normal', () => {
    const { e, ahu } = setup();
    e.startRun('sensor-drift', 'automatic');
    run(e, 1200);
    const a = ahu('AHU-THR');
    expect(a.roomC - e.ctl.sp('AHU-THR.room_sp')).toBeGreaterThan(2);
    expect(Math.abs(a.roomSensorC - e.ctl.sp('AHU-THR.room_sp'))).toBeLessThan(0.7);
  });
});

describe('control bank', () => {
  it('does not wind up while the output is saturated', () => {
    const c = new ControlBank();
    c.addLoop('X', 'l', 'loop', '', 1, 0, 100, 2, 10);
    for (let i = 0; i < 1000; i++) c.pi('X.l', 50, 20, 1);
    expect(c.pi('X.l', 50, 20, 1)).toBe(100);
    let n = 0;
    while (c.pi('X.l', 19, 20, 1) > 90 && n < 200) n++;
    expect(n).toBeLessThan(60);
  });
  it('returns to auto without a jump', () => {
    const c = new ControlBank();
    c.addLoop('X', 'l', 'loop', '', 1, 0, 100, 2, 100);
    c.pi('X.l', 21, 20, 1, 40);
    expect(c.pi('X.l', 21, 20, 1)).toBeCloseTo(40, 0);
  });
});

describe('site status', () => {
  it('is never calmer than the worst active alarm', () => {
    const { e } = setup();
    run(e, 30);
    if (e.alarms.active().some((a) => a.severity === 'critical')) expect(siteStatus(e)).toBe('critical');
    e.startRun('chiller-trip', 'automatic');
    run(e, 10);
    expect(siteStatus(e)).toBe('critical');
  });
});
