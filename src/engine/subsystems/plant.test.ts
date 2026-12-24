import { describe, expect, it } from 'vitest';
import { createSubsystems, getModel } from '../subsystems';
import { makeEngine } from '../testkit';
import type { WaterModel } from './water';

const eng = () => makeEngine(createSubsystems());
const run = (e: ReturnType<typeof eng>, s: number) => e.runUntil(() => false, s);

describe('electrical switchboard', () => {
  it('shares the load between two transformers and closes the coupler when one is lost', () => {
    const e = eng();
    run(e, 10);
    const s = e.elec.s;
    expect(s.breakers['Q-BC']).toBe(false);
    const total = s.gridKw;
    expect(s.nodeKw['TX-1'] + s.nodeKw['TX-2']).toBeCloseTo(total, 3);
    e.startRun('transformer-trip', 'automatic');
    run(e, 12);
    expect(e.elec.s.breakers['Q-BC']).toBe(true);
    expect(e.elec.s.live['NE-DB']).toBe(true);
    expect(e.elec.s.nodeKw['TX-1']).toBe(0);
    expect(e.elec.s.nodeKw['TX-2']).toBeCloseTo(e.elec.s.gridKw, 3);
    expect(e.elec.s.ats[0].st).toBe('ON_NORMAL');
    expect(e.alarms.isOpen('TX_TRIP', 'TX-1')).toBe(true);
  });
  it('never closes the coupler while both transformers are connected', () => {
    const e = eng();
    e.ctl.setOutput('MLVS-A.coupler', 'manual', 1);
    run(e, 5);
    expect(e.elec.s.breakers['Q-BC']).toBe(false);
  });
  it('runs a transfer test on load and returns to the grid', () => {
    const e = eng();
    e.ctl.setOutput('ATS-1.test', 'manual', 1);
    expect(e.runUntil(() => e.elec.s.ats[0].pos === 'E', 60)).toBe(true);
    run(e, 2);
    expect(e.elec.s.origin['ESS-DB']).toBe('generator');
    expect(e.elec.s.genKw).toBeGreaterThan(300);
    e.ctl.setOutput('ATS-1.test', 'auto');
    expect(e.runUntil(() => e.elec.s.ats[0].st === 'ON_NORMAL', 60)).toBe(true);
  });
});

describe('water plant', () => {
  const setup = () => {
    const e = eng();
    return { e, w: getModel<WaterModel>(e.subsystems, 'water') };
  };
  it('holds booster pressure at its setpoint and follows a change', () => {
    const { e, w } = setup();
    run(e, 60);
    expect(w.s.headerBar).toBeCloseTo(2.8, 1);
    e.ctl.setSetpoint('WTR-CTRL.press_sp', 2.2);
    run(e, 60);
    expect(w.s.headerBar).toBeCloseTo(2.2, 1);
  });
  it('starts the standby booster when the duty pump fails', () => {
    const { e, w } = setup();
    e.startRun('booster-pump-fail', 'automatic');
    run(e, 40);
    const [p1, p2] = w.s.booster.items;
    expect(p1.failed).toBe(true);
    expect(p2.running).toBe(true);
    expect(w.s.zones.find((z) => z.id === 'WZ-L4')!.pressureBar).toBeGreaterThan(2);
  });
  it('fills the roof tank between its two levels and shares starts between pumps', () => {
    const { e, w } = setup();
    let lo = 100;
    let hi = 0;
    e.runUntil(() => {
      lo = Math.min(lo, w.s.tanks[1].levelPct);
      hi = Math.max(hi, w.s.tanks[1].levelPct);
      return false;
    }, 1800);
    expect(lo).toBeGreaterThan(60);
    expect(hi).toBeLessThan(93);
    expect(w.s.transfer.items.every((p) => p.starts > 0)).toBe(true);
  });
  it('raises a hot water alarm when stored water is kept too cool', () => {
    const { e, w } = setup();
    run(e, 60);
    expect(w.s.calorifiers.every((k) => k.tempC > 60)).toBe(true);
    e.ctl.setSetpoint('HWS-CTRL.store_sp', 50);
    expect(e.runUntil(() => e.alarms.isOpen('HWS_COOL', 'CAL-1'), 600)).toBe(true);
  });
  it('lets the return go cold when both return pumps are off', () => {
    const { e } = setup();
    for (const p of ['HWP-1', 'HWP-2']) e.ctl.setOutput(`${p}.start`, 'manual', 0);
    expect(e.runUntil(() => e.alarms.isOpen('HWS_RETURN', 'HWS-CTRL'), 600)).toBe(true);
  });
  it('raises a high level alarm when no sewage pump runs', () => {
    const { e } = setup();
    e.startRun('sewage-pumps-fail', 'automatic');
    expect(e.runUntil(() => e.alarms.isOpen('SUMP_HIGH', 'SUMP-1'), 900)).toBe(true);
  });
});
