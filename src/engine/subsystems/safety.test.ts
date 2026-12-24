import { describe, expect, it } from 'vitest';
import { createSubsystems, getModel } from '../subsystems';
import type { TwinEngine } from '../engine';
import { makeEngine } from '../testkit';
import type { FireModel } from './fire';
import type { GasModel } from './gas';
import type { HvacModel } from './hvac';
import type { LiftModel } from './lifts';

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
    gas: getModel<GasModel>(e.subsystems, 'medical_gas'),
    lifts: getModel<LiftModel>(e.subsystems, 'lifts'),
    fire: getModel<FireModel>(e.subsystems, 'fire'),
    hvac: getModel<HvacModel>(e.subsystems, 'hvac'),
  };
};

describe('medical gas', () => {
  it('shares the work between compressors and stays between the cut-in and cut-out pressures', () => {
    const { e, gas } = setup();
    run(e, 120);
    let lo = 99;
    let hi = 0;
    run(e, 900, () => {
      lo = Math.min(lo, gas.s.airReceiverBar);
      hi = Math.max(hi, gas.s.airReceiverBar);
    });
    expect(lo).toBeGreaterThan(7.9);
    expect(hi).toBeLessThan(10.3);
    expect(gas.s.compressors.items.every((c) => c.starts > 0)).toBe(true);
  });
  it('keeps every area supplied with one compressor left', () => {
    const { e, gas } = setup();
    e.startRun('compressor-fail', 'automatic');
    run(e, 600);
    expect(gas.s.airReserveOn).toBe(false);
    expect(gas.s.zones.every((z) => z.AIR > 380)).toBe(true);
    expect(e.alarms.active().some((a) => a.assetId === 'AC-1')).toBe(true);
  });
  it('opens the reserve cylinders when no compressor runs, and protects breathing air first', () => {
    const { e, gas } = setup();
    e.startRun('air-plant-fail', 'automatic');
    run(e, 400);
    expect(gas.s.airReserveOn).toBe(true);
    const thr = gas.s.zones.find((z) => z.id === 'MGZ-THR')!;
    expect(thr.AIR).toBeGreaterThan(380);
    expect(thr.SA7).toBeLessThan(560);
    expect(e.alarms.isOpen('AIR_ON_RESERVE', 'AIR-MAN')).toBe(true);
  });
  it('changes over nitrous oxide banks without losing pressure', () => {
    const { e, gas } = setup();
    const first = gas.s.n2o.active;
    let low = 999;
    run(e, 600, () => (low = Math.min(low, gas.s.zones.find((z) => z.id === 'MGZ-THR')!.N2O)));
    expect(gas.s.n2o.active).not.toBe(first);
    expect(low).toBeGreaterThan(320);
  });
});

describe('lifts', () => {
  it('answers calls and never moves with the doors open', () => {
    const { e, lifts } = setup();
    run(e, 900, () => {
      for (const l of lifts.lifts) if (Math.abs(l.v) > 0) expect(l.doorPos).toBe(0);
    });
    expect(lifts.answered).toBeGreaterThan(20);
    expect(lifts.avgWaitS).toBeLessThan(60);
  });
  it('stays within the floors it serves', () => {
    const { e, lifts } = setup();
    run(e, 900, () => {
      for (const l of lifts.lifts) {
        expect(l.pos).toBeLessThanOrEqual(4);
        expect(l.pos).toBeGreaterThanOrEqual(['LIFT-1', 'LIFT-2', 'LIFT-5'].includes(l.id) ? -1 : 0);
      }
    });
  });
});

describe('fire drill', () => {
  it('causes every effect in the table, each proven by its own feedback', () => {
    const { e, fire, lifts, hvac } = setup();
    run(e, 60);
    e.startRun('fire-drill', 'automatic');
    run(e, 90);
    for (const id of ['sounders', 'dampers', 'ahu', 'stairs', 'lifts', 'pump'] as const) expect([id, fire.proof(id)]).toEqual([id, 'proven']);
    expect(lifts.lifts.filter((l) => l.st === 'RECALL').every((l) => l.pos === 0 && l.door === 'open')).toBe(true);
    expect(hvac.s.ahus.filter((a) => a.fireStop).every((a) => !a.running)).toBe(true);
    expect(fire.s.smoke.L3[2]).toBeLessThan(0.05);
    e.resetRun();
    run(e, 60);
    expect(lifts.recall).toBe(false);
    expect(hvac.s.ahus.every((a) => a.running)).toBe(true);
  });
  it('lets smoke spread when the dampers stick, and says so', () => {
    const { e, fire } = setup();
    e.startRun('fire-drill-damper', 'automatic');
    run(e, 120);
    expect(fire.proof('dampers')).toBe('failed');
    expect(fire.s.smoke.L3[2]).toBeGreaterThan(0.3);
    expect(e.alarms.isOpen('DAMPER_FAIL', 'SD-L3')).toBe(true);
    // Every alarm caused by a drill must say that it is a drill.
    expect(e.alarms.active().filter((a) => ['SIM_FIRE_DRILL', 'DAMPER_FAIL'].includes(a.code)).every((a) => a.title.startsWith('SIMULATION DRILL'))).toBe(true);
  });
});
