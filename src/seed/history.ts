import { buildHistory, type DayRow } from '@/engine/history';
import { ELECTRICAL } from './electrical';
import { WARDS, WARD_TARGET_OCCUPANCY } from './hospital';
import { SEED } from './scenarios';

const cache = new Map<number, DayRow[]>();

/** Synthetic 90-day history ending yesterday (relative to the twin's start). */
export function siteHistory(epochMs: number): DayRow[] {
  const key = Math.floor(epochMs / 86_400_000);
  let h = cache.get(key);
  if (!h) {
    const baseKw = ELECTRICAL.topology.loads.reduce((n, l) => n + l.kw, 0) * 0.62;
    h = buildHistory({ seed: SEED, epochMs, wards: WARDS, targetOcc: WARD_TARGET_OCCUPANCY, baseKw });
    cache.set(key, h);
  }
  return h;
}
