import { describe, expect, it } from 'vitest';
import { nearest, niceScale, timeTicks } from './chartScale';

describe('live chart axes', () => {
  it('covers the data with round ticks', () => {
    const s = niceScale([{ t: 0, a: 3.2 }, { t: 1, a: 17.9 }], ['a']);
    expect(s.lo).toBeLessThanOrEqual(3.2);
    expect(s.hi).toBeGreaterThanOrEqual(17.9);
    expect(s.ticks).toEqual([0, 5, 10, 15, 20]);
  });
  it('does not magnify noise on a steady value', () => {
    const s = niceScale([{ t: 0, a: 400 }, { t: 1, a: 400.4 }], ['a']);
    expect(s.hi - s.lo).toBeGreaterThanOrEqual(20);
  });
  it('gives a flat zero line a usable range', () => {
    const s = niceScale([{ t: 0, a: 0 }, { t: 1, a: 0 }], ['a']);
    expect(s.hi).toBeGreaterThan(s.lo);
    expect(s.ticks.length).toBeGreaterThan(1);
  });
  it('keeps a fixed range', () => {
    expect(niceScale([{ t: 0, a: 50 }], ['a'], [0, 100])).toMatchObject({ lo: 0, hi: 100 });
  });
  it('labels whole minutes', () => {
    const start = Date.UTC(2026, 0, 1, 10, 0, 20);
    expect(timeTicks(start, 300, 5)).toEqual([40, 100, 160, 220, 280]);
    expect(timeTicks(start, 20, 5)).toEqual([0]);
  });
  it('finds the closest sample', () => {
    const rows = [{ t: 0 }, { t: 2 }, { t: 4 }];
    expect(nearest(rows, 2.9)).toBe(1);
    expect(nearest(rows, 3.1)).toBe(2);
    expect(nearest(rows, 99)).toBe(2);
  });
});
