import { describe, expect, it } from 'vitest';
import { ELECTRICAL } from '@/seed/electrical';
import { buildGraph } from './electrical';
import { makeEngine } from './testkit';

const critIds = ELECTRICAL.topology.loads.filter((l) => l.cls === 'critical_ups').map((l) => l.id);
const essIds = ELECTRICAL.topology.loads.filter((l) => l.cls !== 'normal' && l.cls !== 'critical_ups').map((l) => l.id);
const normIds = ELECTRICAL.topology.loads.filter((l) => l.cls === 'normal').map((l) => l.id);

describe('topology', () => {
  it('every link references configured nodes and the graph is acyclic', () => {
    const g = buildGraph(ELECTRICAL);
    expect(g.order.length).toBe(ELECTRICAL.topology.nodes.length);
  });
  it('every load is a node with exactly one feeding board', () => {
    const g = buildGraph(ELECTRICAL);
    for (const l of ELECTRICAL.topology.loads) expect(g.parents.get(l.nodeId)!.length).toBe(1);
  });
  it('critical loads sit below a UPS', () => {
    const e = makeEngine();
    for (const id of critIds) expect(e.elec.upsAbove(id)).toBeDefined();
  });
  it('rejects a cycle', () => {
    const bad = structuredClone(ELECTRICAL);
    bad.topology.links.push({ id: 'loop', from: 'ESS-DB', to: 'MLVS-B' });
    expect(() => buildGraph(bad)).toThrow(/cycle/);
  });
});

describe('normal operation', () => {
  it('grid feeds every load and generators stay on standby', () => {
    const e = makeEngine();
    e.runUntil(() => false, 10);
    for (const l of ELECTRICAL.topology.loads) expect(e.elec.s.loadOn[l.id]).toBe(true);
    expect(e.elec.s.gens.every((g) => g.st === 'STANDBY')).toBe(true);
    expect(e.elec.s.origin['ESS-DB']).toBe('grid');
    expect(e.elec.s.gridKw).toBeGreaterThan(1000);
    expect(e.alarms.active().filter((a) => a.subsystem === 'electrical')).toHaveLength(0);
  });
});

describe('grid failure scenario', () => {
  it('runs through all six stages and back to normal', () => {
    const e = makeEngine();
    e.startRun('grid-failure', 'automatic');
    expect(e.stage).toBe('GRID_FAILURE');
    // Immediately: normal and essential loads lost, critical loads on UPS battery.
    e.tick(0.5);
    for (const id of normIds) expect(e.elec.s.loadOn[id]).toBe(false);
    for (const id of essIds) expect(e.elec.s.loadOn[id]).toBe(false);
    for (const id of critIds) expect(e.elec.s.origin[id]).toBe('ups');
    expect(e.alarms.isOpen('GRID_LOSS', 'GRID')).toBe(true);

    expect(e.runUntil(() => e.stage === 'GEN_START', 10)).toBe(true);
    expect(e.runUntil(() => e.stage === 'ATS_TRANSFER', 60)).toBe(true);
    // Generator must not be on the bus before it is READY.
    for (const g of e.elec.s.gens) expect(g.closed).toBe(g.st === 'READY');
    expect(e.runUntil(() => e.stage === 'GEN_OPERATION', 30)).toBe(true);
    for (const id of essIds) expect(e.elec.s.loadOn[id]).toBe(true);
    for (const id of normIds) expect(e.elec.s.loadOn[id]).toBe(false);
    expect(e.elec.s.origin['ESS-DB']).toBe('generator');
    expect(e.elec.s.shed).toHaveLength(0);
    const runOn = e.rs!;
    expect(e.runUntil(() => e.stage === 'RESTORATION', 200)).toBe(true);
    expect(e.runUntil(() => runOn.complete, 200)).toBe(true);
    expect(e.stage).toBe('NORMAL');
    expect(runOn.run.outcome!.criticalLossS).toBe(0);
    expect(runOn.run.outcome!.transfers).toBe(2);
    for (const l of ELECTRICAL.topology.loads) expect(e.elec.s.loadOn[l.id]).toBe(true);
    expect(e.alarms.isOpen('GRID_LOSS', 'GRID')).toBe(false);
  });

  it('is deterministic for the same scenario', () => {
    const run = () => {
      const e = makeEngine();
      e.startRun('gen-fail-to-start', 'automatic');
      e.runUntil(() => !!e.rs?.complete, 400);
      return e.rs!.run.events.map((ev) => `${ev.t.toFixed(1)} ${ev.text}`);
    };
    expect(run()).toEqual(run());
  });

  it('sheds lowest-priority loads when only one generator is available', () => {
    const e = makeEngine();
    e.startRun('one-gen-unavailable', 'guided');
    e.runUntil(() => e.stage === 'GEN_OPERATION', 120);
    e.tick(0.5);
    const s = e.elec.s;
    expect(s.gens.find((g) => g.id === 'GEN-1')!.st).toBe('UNAVAILABLE');
    expect(s.shed.length).toBeGreaterThan(0);
    expect(s.shed).toContain('LD-WRD-ESS');
    expect(s.genKw).toBeLessThanOrEqual(s.genCapKw * e.params.gen.loadLimit + 1);
    // Non-sheddable essential loads stay on.
    expect(s.loadOn['LD-ICU-ESS']).toBe(true);
    expect(s.loadOn['LD-MGAS']).toBe(true);
  });

  it('generator fail-to-start latches an alarm after the configured attempts', () => {
    const e = makeEngine();
    e.startRun('gen-fail-to-start', 'guided');
    e.runUntil(() => e.alarms.isOpen('GEN_FTS', 'GEN-1'), 60);
    const g1 = e.elec.s.gens.find((g) => g.id === 'GEN-1')!;
    expect(g1.st).toBe('FAULT');
    expect(g1.att).toBe(e.params.gen.maxStartAttempts);
  });

  it('ATS failure blocks the sequence and the UPS runs down', () => {
    const e = makeEngine();
    e.startRun('ats-fail-to-transfer', 'guided');
    e.runUntil(() => !!e.rs?.blocked, 60);
    expect(e.rs!.blocked).toMatch(/ATS-1/);
    expect(e.elec.s.loadOn['LD-ICU-ESS']).toBe(false);
    const soc0 = e.elec.s.ups[0].soc;
    e.runUntil(() => false, 30);
    expect(e.elec.s.ups[0].soc).toBeLessThan(soc0);
    // Restoring the grid recovers the essential bus via the normal side.
    e.next('test');
    e.runUntil(() => !!e.rs?.complete, 120);
    expect(e.elec.s.loadOn['LD-ICU-ESS']).toBe(true);
  });

  it('low UPS battery loses critical loads before the generator arrives', () => {
    const e = makeEngine();
    e.startRun('ups-low-battery', 'automatic');
    e.runUntil(() => e.alarms.isOpen('UPS_OUTPUT_LOST', 'UPS-1'), 60);
    expect(e.elec.s.loadOn['LD-ICU-CRIT']).toBe(false);
    expect(e.elec.s.loadOn['LD-THR-CRIT']).toBe(true); // UPS-2 still fine
    e.runUntil(() => e.stage === 'GEN_OPERATION', 60);
    e.tick(0.5);
    e.tick(0.5);
    expect(e.elec.s.loadOn['LD-ICU-CRIT']).toBe(true);
  });

  it('generator overload without load shedding trips the generator', () => {
    const e = makeEngine();
    e.startRun('gen-overload', 'automatic');
    e.runUntil(() => e.alarms.isOpen('GEN_OL_TRIP', 'GEN-2'), 120);
    expect(e.elec.s.gens.find((g) => g.id === 'GEN-2')!.st).toBe('FAULT');
    e.tick(0.5);
    expect(e.elec.s.live['ESS-DB']).toBe(false);
  });

  it('UPS overload goes to bypass on mains', () => {
    const e = makeEngine();
    e.startRun('ups-overload', 'automatic');
    e.runUntil(() => false, 10);
    expect(e.elec.s.ups.find((u) => u.id === 'UPS-2')!.mode).toBe('BYPASS');
    expect(e.alarms.isOpen('UPS_BYPASS', 'UPS-2')).toBe(true);
  });

  it('feeder trip affects only its departments', () => {
    const e = makeEngine();
    e.startRun('feeder-fault', 'automatic');
    e.runUntil(() => false, 10);
    expect(e.elec.s.loadOn['LD-THR-ESS']).toBe(false);
    const thr = e.deptPower.find((d) => d.departmentId === 'THR')!;
    expect(thr.state).toBe('partial');
    expect(e.deptPower.find((d) => d.departmentId === 'ICU')!.state).toBe('grid');
  });

  it('communication loss makes readings stale instead of healthy', () => {
    const e = makeEngine();
    e.startRun('comms-loss', 'automatic');
    e.runUntil(() => false, 40);
    const r = e.tel.readings.get('TX-1.loading')!;
    const p = e.tel.points.get('TX-1.loading')!;
    expect(e.t - r.t).toBeGreaterThan(p.staleAfterS);
  });

  it('reset returns the model to its configured initial state', () => {
    const e = makeEngine();
    e.startRun('gen-fail-to-start', 'automatic');
    e.runUntil(() => e.stage === 'GEN_OPERATION', 120);
    e.resetRun('test');
    expect(e.rs).toBeNull();
    expect(e.elec.s.grid).toBe(true);
    expect(e.elec.s.gens.every((g) => g.st === 'STANDBY')).toBe(true);
    expect(e.elec.s.ats[0].pos).toBe('N');
    expect(e.elec.s.ups.every((u) => u.soc === 100)).toBe(true);
    expect(e.alarms.active().filter((a) => a.subsystem === 'electrical')).toHaveLength(0);
  });
});

describe('alarms', () => {
  it('does not duplicate an alarm on repeated ticks', () => {
    const e = makeEngine();
    e.startRun('grid-failure', 'guided');
    e.runUntil(() => false, 5);
    expect(e.alarms.list.filter((a) => a.code === 'GRID_LOSS' && a.state !== 'cleared')).toHaveLength(1);
    expect(e.alarms.list.find((a) => a.code === 'GRID_LOSS')!.occurrences).toBeGreaterThan(5);
  });
});
