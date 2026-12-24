/**
 * Synthetic daily history for reports. The live twin only keeps minutes of
 * telemetry in the browser, so longer date ranges are generated
 * deterministically from the seed. Every report built on this is labelled
 * "synthetic history".
 */
import type { Subsystem, Ward } from '@/domain/types';
import { addDays, isoDate } from './maintenance';
import { createRng } from './rng';

export interface DayRow {
  date: string;
  weekday: number;
  wards: Record<string, { occupied: number; operational: number; available: number }>;
  occupied: number;
  operational: number;
  available: number;
  gridKwh: number;
  genKwh: number;
  genRunH: number;
  fuelL: number;
  upsMinSocPct: number;
  upsAvgKw: number;
  hvacInBandPct: number;
  waterM3: number;
  alarms: { critical: number; warning: number; info: number };
  /** Minutes to acknowledge, mean for the day. */
  ackMin: number;
  availability: Record<Exclude<Subsystem, 'beds' | 'system'>, number>;
  event?: string;
}

export const HISTORY_DAYS = 90;
export const AVAIL_SUBSYSTEMS = ['electrical', 'hvac', 'medical_gas', 'water', 'lifts', 'fire', 'security', 'cold', 'lighting', 'energy'] as const;

/** Notable synthetic events, days before today, so the history has some shape. */
const EVENTS: { daysAgo: number; kind: 'grid' | 'chiller' | 'water' | 'lift'; text: string }[] = [
  { daysAgo: 71, kind: 'water', text: 'Municipal water interruption, 9 h on stored water' },
  { daysAgo: 52, kind: 'grid', text: 'Utility outage, 2.6 h on generators' },
  { daysAgo: 33, kind: 'chiller', text: 'Chiller CH-2 trip, theatres out of band 3 h' },
  { daysAgo: 18, kind: 'lift', text: 'Bed lift LIFT-2 out of service 11 h' },
  { daysAgo: 9, kind: 'grid', text: 'Utility voltage dip, generator start and retransfer, 0.4 h' },
];

export function buildHistory(opts: { seed: number; epochMs: number; wards: Ward[]; targetOcc: Record<string, number>; baseKw: number; days?: number }): DayRow[] {
  const days = opts.days ?? HISTORY_DAYS;
  const rng = createRng(opts.seed ^ 0x4157);
  const today = isoDate(opts.epochMs);
  const rows: DayRow[] = [];
  const occ: Record<string, number> = {};
  for (const w of opts.wards) occ[w.id] = (opts.targetOcc[w.id] ?? 0.82) * w.configuredBeds;
  for (let i = days; i >= 1; i--) {
    const date = addDays(today, -i);
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    const weekend = weekday === 0 || weekday === 6;
    const ev = EVENTS.find((e) => e.daysAgo === i);
    const wards: DayRow['wards'] = {};
    let occupied = 0;
    let operational = 0;
    for (const w of opts.wards) {
      const target = (opts.targetOcc[w.id] ?? 0.82) * (weekend ? 0.95 : 1);
      // Mean-reverting random walk around the ward's target occupancy.
      occ[w.id] += (target * w.configuredBeds - occ[w.id]) * 0.3 + rng.jitter(w.configuredBeds * 0.06);
      const oos = rng.next() < 0.1 ? 1 : 0;
      const op = w.configuredBeds - oos;
      const o = Math.max(0, Math.min(op, Math.round(occ[w.id])));
      wards[w.id] = { occupied: o, operational: op, available: op - o };
      occupied += o;
      operational += op;
    }
    const seasonal = 1 + 0.06 * Math.sin((i / 30) * Math.PI);
    const totalKwh = opts.baseKw * 24 * (weekend ? 0.9 : 1) * seasonal * (1 + rng.jitter(0.03));
    let genRunH = rng.next() < 1 / 30 ? 0.5 : 0; // monthly test runs
    if (weekday === 2 && i % 28 < 7) genRunH = Math.max(genRunH, 0.75);
    if (ev?.kind === 'grid') genRunH += ev.daysAgo === 52 ? 2.6 : 0.4;
    const genKwh = genRunH * opts.baseKw * 0.55;
    const alarms = {
      critical: rng.int(0, 2) + (ev ? rng.int(2, 6) : 0),
      warning: rng.int(3, 11) + (ev ? rng.int(5, 15) : 0),
      info: rng.int(8, 22),
    };
    const avail = (base: number, hit: boolean, hours: number) => Math.max(0, Math.min(100, base + rng.jitter(0.15) - (hit ? (hours / 24) * 100 : 0)));
    rows.push({
      date,
      weekday,
      wards,
      occupied,
      operational,
      available: operational - occupied,
      gridKwh: Math.max(0, totalKwh - genKwh),
      genKwh,
      genRunH,
      fuelL: genKwh * 0.27,
      upsMinSocPct: ev?.kind === 'grid' ? 92 - rng.int(0, 6) : 100,
      upsAvgKw: 62 + rng.jitter(6),
      hvacInBandPct: Math.min(100, 98.6 + rng.jitter(1.2) - (ev?.kind === 'chiller' ? 12.5 : 0)),
      waterM3: 26 * 24 * (weekend ? 0.88 : 1) * 0.95 * (1 + rng.jitter(0.05)),
      alarms,
      ackMin: Math.max(1, 6 + rng.jitter(4) + (ev ? 5 : 0)),
      availability: {
        electrical: avail(99.85, ev?.kind === 'grid', ev?.daysAgo === 52 ? 0.6 : 0.05),
        hvac: avail(99.6, ev?.kind === 'chiller', 3),
        medical_gas: avail(99.95, false, 0),
        water: avail(99.8, ev?.kind === 'water', 1.5),
        lifts: avail(97.5, ev?.kind === 'lift', 11),
        fire: avail(99.9, false, 0),
        security: avail(99.7, false, 0),
        cold: avail(99.8, false, 0),
        lighting: avail(99.9, false, 0),
        energy: avail(99.9, false, 0),
      },
      event: ev?.text,
    });
  }
  return rows;
}
