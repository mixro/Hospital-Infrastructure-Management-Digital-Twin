import { describe, expect, it } from 'vitest';
import { createSubsystems, getModel } from '../subsystems';
import type { TwinEngine } from '../engine';
import { makeEngine } from '../testkit';
import type { ColdModel } from './cold';
import type { EnergyModel } from './energy';
import type { LightingModel } from './lighting';
import type { SecurityModel } from './security';

const run = (e: TwinEngine, s: number, each?: () => void) => {
  for (let t = 0; t < s; t += 0.5) {
    e.tick(0.5);
    each?.();
  }
};
const setup = () => {
  const e = makeEngine(createSubsystems());
  return {
    e,
    sec: getModel<SecurityModel>(e.subsystems, 'security'),
    cold: getModel<ColdModel>(e.subsystems, 'cold'),
    light: getModel<LightingModel>(e.subsystems, 'lighting'),
    energy: getModel<EnergyModel>(e.subsystems, 'energy'),
  };
};

describe('a normal hour', () => {
  it('raises no alarm from the new systems and keeps every store safe', () => {
    const { e, cold, energy } = setup();
    const seen = new Set<string>();
    run(e, 3600, () => {
      for (const a of e.alarms.list) if (['cold', 'lighting', 'energy'].includes(a.subsystem) && a.state !== 'cleared') seen.add(a.title);
    });
    expect([...seen]).toEqual([]);
    expect(cold.fridges.every((f) => f.exposure === 0)).toBe(true);
    expect(cold.room.tempC).toBeCloseTo(22, 0);
    const parts = Object.values(energy.use).reduce((a, b) => a + b, 0);
    expect(Math.abs(parts - energy.totalKw)).toBeLessThan(energy.totalKw * 0.02);
  }, 30000);
});

describe('security', () => {
  it('releases every door in a fire drill, the maternity door last', () => {
    const { e, sec } = setup();
    e.startRun('fire-drill', 'automatic');
    run(e, 10);
    const open = () => sec.doors.filter((d) => d.st === 'RELEASED').map((d) => d.id);
    expect(open()).toHaveLength(7);
    expect(open()).not.toContain('DOOR-MAT');
    run(e, 15);
    expect(open()).toHaveLength(8);
    e.resetRun();
    run(e, 5);
    expect(open()).toHaveLength(0);
  });
  it('raises a waiting alarm when a ward has too few staff', () => {
    const { e } = setup();
    e.startRun('ward-short-staffed', 'automatic');
    run(e, 900);
    expect(e.alarms.isOpen('CALL_WAIT', 'NC-MED-A')).toBe(true);
  });
});

describe('cold storage', () => {
  it('warns about the compressor before the blood is lost', () => {
    const { e, cold } = setup();
    e.startRun('blood-fridge-fail', 'automatic');
    let warnedAt = 0;
    let lostAt = 0;
    run(e, 3000, () => {
      if (!warnedAt && e.alarms.isOpen('COMP_FAIL', 'CS-BLD')) warnedAt = e.t;
      if (!lostAt && e.alarms.isOpen('COLD_WARMED', 'CS-BLD')) lostAt = e.t;
    });
    expect(warnedAt).toBeGreaterThan(0);
    expect(lostAt - warnedAt).toBeGreaterThan(120);
    expect(cold.fridges[0].exposure).toBeGreaterThan(0);
  }, 30000);
  it('starts the standby cooler, and overheats only without both', () => {
    const { e, cold } = setup();
    e.startRun('grid-failure', 'automatic', [{ kind: 'pump_fail', target: 'CRAC-1' }]);
    run(e, 120);
    expect(cold.room.units.items[1].running).toBe(true);
    e.startRun('it-room-hot', 'automatic');
    run(e, 420);
    expect(e.alarms.isOpen('ITC_HOT', 'ITR-1')).toBe(true);
  });
});

describe('lighting and energy', () => {
  it('uses more energy when the light sensor is dirty', () => {
    const { e, light } = setup();
    run(e, 60);
    const before = light.zones[0].level;
    e.startRun('light-sensor-dirty', 'automatic');
    run(e, 60);
    expect(light.zones[0].level).toBeGreaterThan(before + 10);
  });
  it('switches to the emergency battery when the supply is lost', () => {
    const { e, light } = setup();
    e.startRun('grid-failure', 'automatic');
    run(e, 20);
    expect(light.emergency.on).toBe(true);
    expect(e.alarms.isOpen('EMERGENCY_LIGHT', 'ELB-1')).toBe(true);
  });
  it('notices a fan and a heater left in manual', () => {
    const { e, energy } = setup();
    run(e, 130);
    for (const k of ['fan', 'reheat']) e.ctl.setOutput(`AHU-WRD.${k}`, 'manual', 100);
    run(e, 400);
    expect(energy.over().map((u) => u.id)).toContain('air');
    expect(e.alarms.isOpen('ENERGY_WASTE', 'EMS-1')).toBe(true);
  });
});
