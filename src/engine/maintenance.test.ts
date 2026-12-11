import { describe, expect, it } from 'vitest';
import { ASSETS } from '@/seed/assets';
import { siteHistory } from '@/seed/history';
import { WARDS } from '@/seed/hospital';
import { MaintenanceBook, addDays } from './maintenance';

const EPOCH = Date.UTC(2026, 11, 11, 9);

describe('maintenance book', () => {
  const m = new MaintenanceBook(ASSETS, 1, EPOCH);
  it('is deterministic and covers every status', () => {
    const again = new MaintenanceBook(ASSETS, 1, EPOCH);
    expect(again.workOrders.map((w) => w.id + w.plannedDate)).toEqual(m.workOrders.map((w) => w.id + w.plannedDate));
    const st = new Set(m.workOrders.map((w) => m.statusOf(w)));
    for (const s of ['planned', 'in_progress', 'overdue', 'completed']) expect(st.has(s as never)).toBe(true);
    expect(new Set(m.workOrders.map((w) => w.id)).size).toBe(m.workOrders.length);
  });
  it('moves work orders on and updates the schedule', () => {
    const w = m.workOrders.find((x) => m.statusOf(x) === 'overdue' && x.kind === 'preventive')!;
    expect(m.advance(w.id, 'completed', { downtimeH: 2 })).toBeNull();
    expect(w.completedDate).toBe(m.today);
    const s = m.schedules.find((x) => x.assetId === w.assetId && x.task === w.title)!;
    expect(s.lastDone).toBe(m.today);
    expect(m.advance(w.id, 'in_progress')).not.toBeNull();
  });
  it('creates corrective work', () => {
    const w = m.create({ assetId: 'GEN-1', kind: 'corrective', title: 'Test', priority: 'high', team: 'x', plannedDate: addDays(m.today, 1) });
    expect(m.statusOf(w)).toBe('planned');
    expect(m.assetMaintenance('GEN-1').state).not.toBe('none');
  });
});

describe('synthetic history', () => {
  it('has 90 consistent days', () => {
    const h = siteHistory(EPOCH);
    expect(h.length).toBe(90);
    for (const d of h) {
      expect(d.occupied).toBeLessThanOrEqual(d.operational);
      expect(d.operational).toBeLessThanOrEqual(WARDS.reduce((n, w) => n + w.configuredBeds, 0));
    }
    expect(h.some((d) => d.genRunH > 2)).toBe(true);
    expect(siteHistory(EPOCH)).toBe(h);
  });
});
