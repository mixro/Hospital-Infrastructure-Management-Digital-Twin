/**
 * Bed and ward capacity model. Operational data only: beds carry an anonymous
 * synthetic stay reference at most, never patient details.
 */
import { canTransition, countBeds, OOS_REASONS } from '@/domain/beds';
import type { Bed, BedStatus, BedStatusChange, Id, Ward, WardCounts } from '@/domain/types';
import { WARD_TARGET_OCCUPANCY } from '@/seed/hospital';
import type { TickCtx } from './context';
import { createRng, type Rng } from './rng';

export interface BedDay {
  date: string; // YYYY-MM-DD
  occupancyPct: number;
  admissions: number;
  discharges: number;
}

export class BedModel {
  beds: Bed[] = [];
  history: BedStatusChange[] = [];
  /** Synthetic daily history (calculated from the seed, labelled simulated). */
  days: BedDay[] = [];
  private rng: Rng;
  private nextEventT = 0;
  private stayN = 1000;

  constructor(
    readonly wards: Ward[],
    seed: number,
    private epochMs: number,
  ) {
    this.rng = createRng(seed ^ 0x5eed);
    this.generate();
  }

  private target(w: Ward) {
    return WARD_TARGET_OCCUPANCY[w.code] ?? WARD_TARGET_OCCUPANCY[w.departmentId] ?? 0.86;
  }

  private generate() {
    const iso = new Date(this.epochMs).toISOString();
    for (const w of this.wards) {
      const tgt = this.target(w);
      for (let i = 1; i <= w.configuredBeds; i++) {
        const r = this.rng.next();
        let status: BedStatus;
        if (r < tgt) status = 'occupied';
        else if (r < tgt + 0.03) status = 'cleaning';
        else if (r < tgt + 0.05) status = 'reserved';
        else if (r < tgt + 0.07) status = 'out_of_service';
        else status = 'available';
        const bed: Bed = { id: `${w.code}-${String(i).padStart(3, '0')}`, wardId: w.id, status, since: iso };
        if (status === 'out_of_service') bed.oosReason = this.rng.pick(OOS_REASONS);
        if (status === 'occupied') bed.stayRef = this.stay();
        this.beds.push(bed);
      }
    }
    // 14 days of synthetic history ending yesterday.
    const base = countBeds(this.beds).occupancyPct;
    for (let d = 14; d >= 1; d--) {
      const date = new Date(this.epochMs - d * 86400000).toISOString().slice(0, 10);
      const dow = new Date(date + 'T12:00:00Z').getUTCDay();
      const weekend = dow === 0 || dow === 6 ? -3 : 0;
      this.days.push({
        date,
        occupancyPct: Math.max(60, Math.min(99, base + weekend + this.rng.jitter(3))),
        admissions: Math.round(62 + this.rng.jitter(10) + (weekend ? -12 : 0)),
        discharges: Math.round(60 + this.rng.jitter(10) + (weekend ? -15 : 0)),
      });
    }
  }

  private stay() {
    return `STAY-${(this.stayN++).toString(36).toUpperCase()}`;
  }

  wardBeds(wardId: Id): Bed[] {
    return this.beds.filter((b) => b.wardId === wardId);
  }

  wardCounts(w: Ward): WardCounts {
    return countBeds(this.wardBeds(w.id), w.configuredBeds);
  }

  /** Apply a status change. Returns an error message, or null on success. */
  setStatus(bedId: Id, to: BedStatus, by: string, iso: string, opts: { reason?: string; source?: 'manual' | 'simulated' } = {}): string | null {
    const b = this.beds.find((x) => x.id === bedId);
    if (!b) return `Unknown bed ${bedId}`;
    if (b.status === to) return null;
    if (!canTransition(b.status, to)) return `A bed cannot go from ${b.status.replace(/_/g, ' ')} to ${to.replace(/_/g, ' ')}`;
    if (to === 'out_of_service' && !opts.reason) return 'An out-of-service reason is required';
    this.history.unshift({ bedId, from: b.status, to, at: iso, by, source: opts.source ?? 'manual' });
    if (this.history.length > 400) this.history.length = 400;
    b.status = to;
    b.since = iso;
    b.oosReason = to === 'out_of_service' ? opts.reason : undefined;
    b.stayRef = to === 'occupied' ? this.stay() : undefined;
    return null;
  }

  /** Slow synthetic churn: admissions, discharges, cleaning, reservations. */
  step(ctx: TickCtx) {
    if (ctx.t < this.nextEventT) return;
    this.nextEventT = ctx.t + 3 + this.rng.next() * 6;
    const w = this.rng.pick(this.wards);
    const beds = this.wardBeds(w.id);
    const c = countBeds(beds, w.configuredBeds);
    const occ = c.occupied / Math.max(1, c.operational);
    const pick = (st: BedStatus) => {
      const list = beds.filter((b) => b.status === st);
      return list.length ? this.rng.pick(list) : undefined;
    };
    const r = this.rng.next();
    const sys = (b: Bed | undefined, to: BedStatus, reason?: string) =>
      b && this.setStatus(b.id, to, 'simulation', ctx.iso, { source: 'simulated', reason });
    if (r < 0.3) sys(pick('cleaning'), 'available');
    else if (r < 0.55) sys(occ > this.target(w) ? pick('occupied') : pick('reserved') ?? pick('available'), occ > this.target(w) ? 'cleaning' : 'occupied');
    else if (r < 0.75) sys(pick('available'), occ < this.target(w) ? 'occupied' : 'reserved');
    else if (r < 0.92) sys(pick('occupied'), 'cleaning');
    else if (r < 0.96) sys(pick('out_of_service'), 'cleaning');
    else sys(pick('available'), 'out_of_service', this.rng.pick(OOS_REASONS));
  }

  /** Ward capacity alerts against each ward's configurable thresholds. */
  evaluateAlarms(ctx: TickCtx) {
    for (const w of this.wards) {
      const c = this.wardCounts(w);
      const def = { assetId: w.id, subsystem: 'beds' as const, locationId: w.id, affectedDepartmentIds: [w.departmentId] };
      ctx.alarms.set(c.occupancyPct >= w.critOccupancyPct, { ...def, code: 'CAP_CRIT', severity: 'critical', title: `Ward at ${Math.round(c.occupancyPct)}% occupancy (critical threshold ${w.critOccupancyPct}%)` }, ctx, `${w.code}: occupancy below critical threshold`);
      ctx.alarms.set(c.occupancyPct >= w.warnOccupancyPct && c.occupancyPct < w.critOccupancyPct, { ...def, code: 'CAP_WARN', severity: 'warning', title: `Ward at ${Math.round(c.occupancyPct)}% occupancy (warning threshold ${w.warnOccupancyPct}%)` }, ctx, `${w.code}: occupancy back below warning threshold`);
      ctx.alarms.set(!c.reconciled, { ...def, code: 'BED_RECON', severity: 'warning', title: 'Bed counts do not reconcile with configured beds' }, ctx);
    }
  }
}
