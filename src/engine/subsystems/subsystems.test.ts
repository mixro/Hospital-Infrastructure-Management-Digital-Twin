import { describe, expect, it } from 'vitest';
import { createSubsystems, getModel } from '../subsystems';
import { makeEngine } from '../testkit';
import type { FireModel } from './fire';
import type { GasModel } from './gas';
import type { HvacModel } from './hvac';
import type { LiftModel } from './lifts';
import type { WaterModel } from './water';

const eng = () => makeEngine(createSubsystems());

describe('subsystems on normal supply', () => {
  it('start healthy with no critical alarms', () => {
    const e = eng();
    e.runUntil(() => false, 30);
    expect(e.alarms.active().filter((a) => a.severity === 'critical')).toHaveLength(0);
    const hv = getModel<HvacModel>(e.subsystems, 'hvac');
    expect(hv.s.ahus.every((a) => a.running)).toBe(true);
  });
  it('every subsystem asset has telemetry points linked to a location', () => {
    const e = eng();
    for (const id of ['AHU-THR', 'CH-1', 'O2-VIE', 'MGZ-ICU', 'TK-1', 'BP-1', 'LIFT-1', 'FACP-1', 'FZ-L3']) expect(e.tel.pointsOf(id).length).toBeGreaterThan(0);
  });
});

describe('cross-system effects of a grid failure', () => {
  it('normal-supply chillers stop, essential AHUs come back on generator', () => {
    const e = eng();
    e.startRun('grid-failure', 'automatic');
    e.tick(0.5);
    const hv = getModel<HvacModel>(e.subsystems, 'hvac');
    expect(hv.s.chillers.every((c) => !c.running)).toBe(true);
    expect(hv.s.ahus.find((a) => a.id === 'AHU-THR')!.running).toBe(false);
    e.runUntil(() => e.stage === 'GEN_OPERATION', 120);
    e.tick(0.5);
    expect(hv.s.ahus.find((a) => a.id === 'AHU-THR')!.running).toBe(true);
    expect(hv.s.ahus.find((a) => a.id === 'AHU-WRD')!.running).toBe(false); // ward AHU is grid-only
    expect(hv.s.chillers.every((c) => !c.running)).toBe(true);
  });
  it('medical air plant stops on grid loss but oxygen VIE keeps supplying', () => {
    const e = eng();
    e.startRun('grid-failure', 'automatic');
    e.tick(0.5);
    const g = getModel<GasModel>(e.subsystems, 'medical_gas');
    expect(g.s.airPlantRunning).toBe(false);
    expect(g.s.source).toBe('VIE');
    expect(g.s.zones[0].O2).toBeGreaterThan(3.9);
  });
  it('passenger lifts lose supply, bed lifts return on generator', () => {
    const e = eng();
    e.startRun('grid-failure', 'automatic');
    e.runUntil(() => e.stage === 'GEN_OPERATION', 120);
    e.tick(0.5);
    const l = getModel<LiftModel>(e.subsystems, 'lifts');
    expect(l.lifts.find((x) => x.id === 'LIFT-3')!.st).toBe('NO_POWER');
    expect(l.lifts.find((x) => x.id === 'LIFT-1')!.st).not.toBe('NO_POWER');
  });
});

describe('subsystem fault scenarios', () => {
  it('theatre AHU fan failure raises a pressure differential alarm', () => {
    const e = eng();
    e.startRun('theatre-ahu-fail', 'automatic');
    e.runUntil(() => e.alarms.isOpen('ZONE_DP', 'AHU-THR'), 60);
    expect(e.alarms.isOpen('ZONE_DP', 'AHU-THR')).toBe(true);
  });
  it('oxygen VIE depletion changes over to reserve banks', () => {
    const e = eng();
    e.startRun('o2-vie-depletion', 'automatic');
    e.runUntil(() => getModel<GasModel>(e.subsystems, 'medical_gas').s.source !== 'VIE', 200);
    expect(getModel<GasModel>(e.subsystems, 'medical_gas').s.source).toBe('BANK_A');
  });
  it('water mains loss drains storage and flags the leak', () => {
    const e = eng();
    const w = getModel<WaterModel>(e.subsystems, 'water');
    e.startRun('water-mains-loss', 'automatic');
    const l0 = w.s.tanks[0].levelPct;
    e.runUntil(() => false, 60);
    expect(w.s.tanks[0].levelPct).toBeLessThan(l0);
    expect(e.alarms.isOpen('LEAK', 'WZ-L1')).toBe(true);
  });
  it('fire drill alarm is always labelled as a simulation', () => {
    const e = eng();
    e.startRun('fire-drill', 'automatic');
    e.runUntil(() => false, 10);
    const a = e.alarms.active().find((x) => x.code === 'SIM_FIRE_DRILL')!;
    expect(a.title).toMatch(/SIMULATION/);
    expect(getModel<FireModel>(e.subsystems, 'fire').s.panel).toBe('SIM_ALARM');
  });
  it('reset restores subsystem state', () => {
    const e = eng();
    e.startRun('lift-fault', 'automatic');
    e.runUntil(() => false, 10);
    e.resetRun();
    expect(getModel<LiftModel>(e.subsystems, 'lifts').lifts.find((x) => x.id === 'LIFT-1')!.st).not.toBe('FAULT');
    expect(e.alarms.active().filter((a) => a.subsystem === 'lifts' && a.severity === 'critical')).toHaveLength(0);
  });
});
