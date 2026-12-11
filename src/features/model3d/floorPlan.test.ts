import { describe, expect, it } from 'vitest';
import { WARDS } from '@/seed/hospital';
import { BED_SLOTS, WALLS } from './floorPlan';
import { CORE, PLACEMENTS, ROOM_PLATE, STAIRS } from './layout3d';

describe('interior plan', () => {
  it('puts every plant-room asset inside its room', () => {
    for (const p of PLACEMENTS) {
      const r = ROOM_PLATE[p.asset.locationId];
      if (!r || p.asset.locationId === 'RM-ROOF') continue;
      expect(p.x, p.asset.id).toBeGreaterThan(r.x);
      expect(p.x, p.asset.id).toBeLessThan(r.x + r.w);
      expect(p.z, p.asset.id).toBeGreaterThan(r.z);
      expect(p.z, p.asset.id).toBeLessThan(r.z + r.d);
    }
  });
  it('never stacks two assets on the same spot', () => {
    const seen = new Map<string, string>();
    for (const p of PLACEMENTS) {
      const k = `${p.level}:${p.x.toFixed(1)}:${p.z.toFixed(1)}`;
      expect(seen.get(k), `${p.asset.id} collides with ${seen.get(k)}`).toBeUndefined();
      seen.set(k, p.asset.id);
    }
  });
  it('fits every configured bed, clear of cores', () => {
    for (const w of WARDS) {
      const slots = BED_SLOTS.get(w.id)!;
      expect(slots.length, w.id).toBe(w.configuredBeds);
      for (const s of slots) for (const b of [CORE, ...STAIRS]) expect(s.x > b.x && s.x < b.x + b.w && s.z > b.z && s.z < b.z + b.d).toBe(false);
    }
  });
  it('draws walls on every floor', () => {
    for (const [, segs] of WALLS) {
      expect(segs.length).toBeGreaterThan(20);
      for (const s of segs) expect(s.x1 === s.x2 || s.z1 === s.z2).toBe(true);
    }
  });
});
