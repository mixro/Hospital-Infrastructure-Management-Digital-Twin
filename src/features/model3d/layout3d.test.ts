import { describe, expect, it } from 'vitest';
import { makeEngine } from '@/engine/testkit';
import { createSubsystems } from '@/engine/subsystems';
import { ASSETS } from '@/seed/assets';
import { DEPARTMENTS } from '@/seed/hospital';
import { PLACEMENTS, PLATE_D, PLATE_W, ROOF_LEVEL, departmentStates } from './layout3d';

describe('3D layout', () => {
  it('places every asset once, on the plate', () => {
    expect(PLACEMENTS.length).toBe(ASSETS.length);
    for (const p of PLACEMENTS) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(PLATE_W);
      expect(p.z).toBeGreaterThanOrEqual(0);
      expect(p.z).toBeLessThanOrEqual(PLATE_D);
      expect(p.level).toBeGreaterThanOrEqual(-1);
      expect(p.level).toBeLessThanOrEqual(ROOF_LEVEL);
    }
  });
  it('turns a grid failure into department impact', () => {
    const t = makeEngine(createSubsystems());
    for (let i = 0; i < 10; i++) t.tick(0.5);
    t.startRun('grid-failure', 'automatic');
    for (let i = 0; i < 6; i++) t.tick(0.5);
    const st = departmentStates(t);
    expect(st.size).toBe(DEPARTMENTS.length);
    const opd = st.get('OPD')!;
    expect(opd.status).not.toBe('normal');
    expect(opd.reasons.some((r) => r.startsWith('Power'))).toBe(true);
  });
});
