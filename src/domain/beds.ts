import type { Bed, BedStatus, WardCounts } from './types';

export const BED_STATUSES: BedStatus[] = ['occupied', 'available', 'reserved', 'cleaning', 'out_of_service'];

export const BED_STATUS_LABEL: Record<BedStatus, string> = {
  occupied: 'Occupied',
  available: 'Available',
  reserved: 'Reserved',
  cleaning: 'Cleaning',
  out_of_service: 'Out of service',
};

/**
 * Allowed bed status transitions. A bed can only move along these edges, so
 * e.g. an occupied bed must be cleaned before it becomes available again.
 */
export const BED_TRANSITIONS: Record<BedStatus, BedStatus[]> = {
  available: ['occupied', 'reserved', 'out_of_service'],
  reserved: ['occupied', 'available'],
  occupied: ['cleaning'],
  cleaning: ['available', 'out_of_service'],
  out_of_service: ['cleaning', 'available'],
};

export function canTransition(from: BedStatus, to: BedStatus): boolean {
  return BED_TRANSITIONS[from].includes(to);
}

/**
 * Bed counts for a set of beds. Occupancy uses the documented denominator:
 * occupied ÷ operational beds, where operational = configured − out of service.
 * A bed is only "available" when its status is explicitly `available`.
 */
export function countBeds(beds: Bed[], configured = beds.length): WardCounts {
  const c = { occupied: 0, available: 0, reserved: 0, cleaning: 0, out_of_service: 0 } as Record<BedStatus, number>;
  for (const b of beds) c[b.status]++;
  const operational = configured - c.out_of_service;
  const sum = BED_STATUSES.reduce((s, k) => s + c[k], 0);
  return {
    configured,
    operational,
    occupied: c.occupied,
    available: c.available,
    reserved: c.reserved,
    cleaning: c.cleaning,
    outOfService: c.out_of_service,
    occupancyPct: operational > 0 ? (c.occupied / operational) * 100 : 0,
    reconciled: sum === configured,
  };
}

export function sumCounts(list: WardCounts[]): WardCounts {
  const t = list.reduce(
    (a, w) => ({
      configured: a.configured + w.configured,
      operational: a.operational + w.operational,
      occupied: a.occupied + w.occupied,
      available: a.available + w.available,
      reserved: a.reserved + w.reserved,
      cleaning: a.cleaning + w.cleaning,
      outOfService: a.outOfService + w.outOfService,
    }),
    { configured: 0, operational: 0, occupied: 0, available: 0, reserved: 0, cleaning: 0, outOfService: 0 },
  );
  return {
    ...t,
    occupancyPct: t.operational > 0 ? (t.occupied / t.operational) * 100 : 0,
    reconciled: list.every((w) => w.reconciled),
  };
}

/** Out-of-service reasons used by the synthetic data and the status editor. */
export const OOS_REASONS = [
  'Bed frame repair',
  'Medical gas outlet fault',
  'Nurse-call fault',
  'Room maintenance',
  'Infection-control deep clean',
  'Electrical socket fault',
];
