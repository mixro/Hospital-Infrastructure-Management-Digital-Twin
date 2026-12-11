import { describe, expect, it } from 'vitest';
import { canTransition, countBeds, sumCounts } from './beds';
import type { Bed } from './types';
import { makeEngine } from '@/engine/testkit';
import { WARDS } from '@/seed/hospital';

const bed = (id: string, status: Bed['status']): Bed => ({ id, wardId: 'W', status, since: '' });

describe('bed counts', () => {
  it('uses occupied ÷ operational (configured − out of service)', () => {
    const c = countBeds([bed('1', 'occupied'), bed('2', 'occupied'), bed('3', 'available'), bed('4', 'out_of_service')]);
    expect(c.operational).toBe(3);
    expect(c.occupancyPct).toBeCloseTo((2 / 3) * 100);
    expect(c.reconciled).toBe(true);
  });
  it('flags counts that do not reconcile with configured beds', () => {
    expect(countBeds([bed('1', 'occupied')], 2).reconciled).toBe(false);
  });
  it('never counts out-of-service or cleaning beds as available', () => {
    const c = countBeds([bed('1', 'cleaning'), bed('2', 'out_of_service')]);
    expect(c.available).toBe(0);
  });
  it('enforces transitions', () => {
    expect(canTransition('occupied', 'available')).toBe(false);
    expect(canTransition('occupied', 'cleaning')).toBe(true);
    expect(canTransition('cleaning', 'available')).toBe(true);
  });
});

describe('seeded hospital beds', () => {
  it('has 520 configured beds that reconcile per ward and overall', () => {
    const e = makeEngine();
    const counts = WARDS.map((w) => e.beds.wardCounts(w));
    for (const c of counts) expect(c.reconciled).toBe(true);
    const total = sumCounts(counts);
    expect(total.configured).toBe(520);
    expect(total.occupied + total.available + total.reserved + total.cleaning + total.outOfService).toBe(520);
  });
  it('status changes update ward and hospital totals and stay reconciled', () => {
    const e = makeEngine();
    const b = e.beds.beds.find((x) => x.status === 'occupied')!;
    const w = WARDS.find((x) => x.id === b.wardId)!;
    const before = e.beds.wardCounts(w);
    expect(e.beds.setStatus(b.id, 'available', 'test', e.iso())).toMatch(/cannot/);
    expect(e.beds.setStatus(b.id, 'cleaning', 'test', e.iso())).toBeNull();
    const after = e.beds.wardCounts(w);
    expect(after.occupied).toBe(before.occupied - 1);
    expect(after.cleaning).toBe(before.cleaning + 1);
    expect(after.reconciled).toBe(true);
  });
  it('requires a reason for out of service', () => {
    const e = makeEngine();
    const b = e.beds.beds.find((x) => x.status === 'available')!;
    expect(e.beds.setStatus(b.id, 'out_of_service', 'test', e.iso())).toMatch(/reason/);
  });
  it('synthetic churn keeps every ward reconciled', () => {
    const e = makeEngine();
    e.runUntil(() => false, 600);
    for (const w of WARDS) expect(e.beds.wardCounts(w).reconciled).toBe(true);
    expect(e.beds.history.length).toBeGreaterThan(10);
  });
});
