import type { Quality, Reading, Status, TelemetryPoint } from './types';

export const STATUS_LABEL: Record<Status, string> = {
  normal: 'Normal',
  warning: 'Warning',
  critical: 'Critical',
  offline: 'Offline',
  unknown: 'Unknown',
};

const RANK: Record<Status, number> = { normal: 0, unknown: 1, offline: 2, warning: 3, critical: 4 };

/** Worst of several statuses (critical > warning > offline > unknown > normal). */
export function worst(list: Status[]): Status {
  return list.reduce<Status>((w, s) => (RANK[s] > RANK[w] ? s : w), 'normal');
}

/** Effective quality of a reading at simulation time `now`: stale when too old. */
export function effectiveQuality(r: Reading | undefined, p: TelemetryPoint | undefined, now: number): Quality {
  if (!r) return 'bad';
  if (p && now - r.t > p.staleAfterS) return 'stale';
  return r.quality;
}

/** Limit status of a numeric value against the point's configured limits. */
export function limitStatus(v: number, p: TelemetryPoint): Status {
  const l = p.limits;
  if (!l) return 'normal';
  if ((l.loLo !== undefined && v <= l.loLo) || (l.hiHi !== undefined && v >= l.hiHi)) return 'critical';
  if ((l.lo !== undefined && v <= l.lo) || (l.hi !== undefined && v >= l.hi)) return 'warning';
  return 'normal';
}
