import { describe, expect, it } from 'vitest';
import { makeEngine } from '@/engine/testkit';
import { createSubsystems } from '@/engine/subsystems';
import { ROOF_LEVEL, placementById } from './layout3d';
import { runGeometry } from './runGeometry';
import { RUNS, SERVICES, TOURS, activityOf, clipToLevel, inService, liveCtx, loadRuns } from './services3d';

const engine = (scenario?: string, seconds = 20) => {
  const t = makeEngine(createSubsystems());
  for (let i = 0; i < 20; i++) t.tick(0.5);
  if (scenario) t.startRun(scenario, 'automatic');
  for (let i = 0; i < seconds * 2; i++) t.tick(0.5);
  return t;
};

describe('services in the 3D model', () => {
  it('routes every run at right angles inside the building or to its edge', () => {
    const t = engine();
    const ids = new Set<string>();
    for (const r of [...RUNS, ...loadRuns(t)]) {
      expect(ids.has(r.id), `duplicate ${r.id}`).toBe(false);
      ids.add(r.id);
      expect(r.paths.length, r.id).toBeGreaterThan(0);
      for (const p of r.paths)
        for (let i = 0; i < p.length; i++) {
          const [x, z, l] = p[i];
          expect(l >= -1 && l <= ROOF_LEVEL && x >= -5 && x <= 105 && z >= -4 && z <= 60, `${r.id} at ${p[i]}`).toBe(true);
          if (i) expect([0, 1].filter((k) => p[i][k] !== p[i - 1][k]).length + (l !== p[i - 1][2] || p[i][3] !== p[i - 1][3] ? 1 : 0), `${r.id} bend ${i}`).toBe(1);
        }
    }
  });
  it('gives every electrical load a cable and every service equipment, a route and a walk', () => {
    const t = engine();
    expect(loadRuns(t).length).toBe(t.elec.cfg.topology.loads.length);
    const c = liveCtx(t);
    for (const s of SERVICES) {
      expect(TOURS[s.id].length, s.id).toBeGreaterThan(2);
      expect([...placementById.values()].some((p) => inService(s.id, p.asset.id, p.asset.subsystem)), s.id).toBe(true);
      for (const stop of TOURS[s.id]) {
        expect(stop.asset ? placementById.has(stop.asset) : !!stop.spot, stop.title).toBe(true);
        expect(stop.live(c), stop.title).not.toMatch(/NaN|undefined/);
      }
    }
  });
  it('is calm in normal running and moves the plant that runs', () => {
    const c = liveCtx(engine());
    for (const r of [...RUNS, ...loadRuns(c.t)]) {
      const l = r.live(c);
      expect(l.flow, r.id).toBeGreaterThanOrEqual(0);
      expect(l.flow, r.id).toBeLessThanOrEqual(1.5);
      expect(l.text, r.id).not.toMatch(/NaN|undefined/);
      expect(l.state, `${r.id}: ${l.text}`).not.toBe('crit');
    }
    expect(activityOf(c, 'CT-1')!.spin! + activityOf(c, 'CT-2')!.spin!).toBeGreaterThan(0);
    expect(activityOf(c, 'GEN-1')!.spin).toBe(0);
  });
  it('shows a grid failure: normal cables dark, essential cables on generator', () => {
    const c = liveCtx(engine('grid-failure', 40));
    const live = (id: string) => [...RUNS, ...loadRuns(c.t)].find((r) => r.id === id)!.live(c);
    expect(live('riser-NE-DB').state).toBe('off');
    expect(live('riser-ESS-DB').color).toBe('#5b9dff');
    expect(live('riser-ESS-DB').flow).toBeGreaterThan(0);
    expect(live('w-GEN-1-GEN-BUS').flow).toBeGreaterThan(0);
    expect(activityOf(c, 'GEN-1')!.spin).toBe(1);
  });
  it('cuts risers to one floor', () => {
    const riser = RUNS.find((r) => r.id === 'chw-supply')!.paths[0];
    const cut = clipToLevel(riser, 2);
    expect(cut).toHaveLength(1);
    expect(cut[0].every((p) => p[2] === 2)).toBe(true);
    expect(clipToLevel([[0, 0, 0, 0.1], [5, 0, 0, 0.1]], 2)).toHaveLength(0);
  });
  it('builds outward facing pipes', () => {
    const g = runGeometry([[[0, 0, 0], [1, 0, 0]]], 0.1, false);
    const p = g.getAttribute('position');
    const i = g.getIndex()!;
    const v = (k: number) => [p.getX(i.getX(k)), p.getY(i.getX(k)), p.getZ(i.getX(k))];
    const [a, b, c] = [v(0), v(1), v(2)];
    const e1 = b.map((q, k) => q - a[k]);
    const e2 = c.map((q, k) => q - a[k]);
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    expect(n[1] * (a[1] + b[1] + c[1]) + n[2] * (a[2] + b[2] + c[2])).toBeGreaterThan(0);
  });
});
