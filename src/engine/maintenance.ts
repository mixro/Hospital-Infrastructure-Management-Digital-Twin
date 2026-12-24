/**
 * Synthetic maintenance records: preventive schedules, their work orders and
 * corrective work orders. Generated deterministically from the seed so every
 * visitor sees the same history. Nothing here is a real maintenance record.
 */
import type { Asset, MaintenanceSchedule, Subsystem, WorkOrder, WorkOrderKind, WorkOrderStatus } from '@/domain/types';
import { createRng, type Rng } from './rng';

const DAY = 86_400_000;
export const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const dateMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const addDays = (d: string, n: number) => isoDate(dateMs(d) + n * DAY);
export const daysBetween = (a: string, b: string) => Math.round((dateMs(b) - dateMs(a)) / DAY);

export const TEAMS: Record<Subsystem, string> = {
  electrical: 'Electrical team',
  hvac: 'Mechanical (HVAC) team',
  medical_gas: 'Medical gas contractor',
  water: 'Plumbing team',
  lifts: 'Lift contractor',
  fire: 'Fire systems contractor',
  security: 'Security and communications team',
  cold: 'Refrigeration contractor',
  lighting: 'Electrical team',
  energy: 'Energy manager',
  beds: 'Estates helpdesk',
};

/** Preventive tasks by asset type keyword. Intervals are illustrative, not a maintenance standard. */
const PM_TASKS: { match: RegExp; task: string; days: number }[] = [
  { match: /generator/i, task: 'Monthly on-load generator test', days: 30 },
  { match: /generator/i, task: 'Annual generator service', days: 365 },
  { match: /UPS/i, task: 'Quarterly UPS & battery inspection', days: 90 },
  { match: /transformer/i, task: 'Annual transformer inspection & thermography', days: 365 },
  { match: /switchboard|distribution board/i, task: 'Annual switchboard thermography', days: 365 },
  { match: /transfer switch/i, task: 'Quarterly ATS function test', days: 90 },
  { match: /air handling/i, task: 'Quarterly filter change & belt check', days: 90 },
  { match: /chiller/i, task: 'Quarterly chiller service', days: 90 },
  { match: /pump/i, task: 'Quarterly pump inspection', days: 90 },
  { match: /evaporator|manifold|compressor|vacuum/i, task: 'Quarterly medical gas plant check', days: 90 },
  { match: /pipeline zone/i, task: 'Annual pipeline & area alarm test', days: 365 },
  { match: /storage tank/i, task: 'Six-monthly tank inspection & cleaning', days: 180 },
  { match: /treatment/i, task: 'Quarterly UV lamp & filter service', days: 90 },
  { match: /lift/i, task: 'Monthly lift service', days: 30 },
  { match: /fire panel/i, task: 'Quarterly fire panel service', days: 90 },
  { match: /detection zone/i, task: 'Quarterly detector & call-point test', days: 90 },
  { match: /refrigerator|freezer/i, task: 'Six-monthly temperature mapping & probe calibration', days: 180 },
  { match: /computer room/i, task: 'Quarterly cooler service', days: 90 },
  { match: /access control panel|nurse call server/i, task: 'Annual system test & battery check', days: 365 },
  { match: /central battery/i, task: 'Monthly emergency lighting test', days: 30 },
  { match: /fire pump/i, task: 'Weekly fire pump churn test', days: 7 },
];

const FAULTS: Partial<Record<Subsystem, string[]>> = {
  electrical: ['Breaker nuisance tripping', 'Battery charger alarm', 'Meter communication fault', 'Hot joint found on thermography'],
  hvac: ['Fan belt slipping', 'Filter differential pressure high', 'Actuator not responding', 'Condensate leak'],
  medical_gas: ['Area alarm panel fault', 'Compressor high temperature trip', 'Valve box seal leak'],
  water: ['Pump seal leak', 'Float switch fault', 'Pressure sensor drift'],
  lifts: ['Door not closing fully', 'Levelling error', 'Car call button fault'],
  security: ['Door closer worn', 'Camera lens dirty', 'Call button not responding'],
  cold: ['Door seal worn', 'Coil iced up', 'Probe out of calibration'],
  lighting: ['Failed LED driver', 'Light sensor dirty', 'Occupancy sensor blocked'],
  fire: ['Detector dirty / pre-alarm', 'Sounder circuit fault', 'Call-point glass broken'],
};

/** Assets with a known repeat fault, so the recurring-faults view has something to show. */
const RECURRING: { assetId: string; fault: string; count: number }[] = [
  { assetId: 'AHU-OPD', fault: 'Fan belt slipping', count: 3 },
  { assetId: 'LIFT-3', fault: 'Door not closing fully', count: 4 },
  { assetId: 'TP-1', fault: 'Pump seal leak', count: 2 },
];

export interface NewWorkOrder {
  assetId: string;
  kind: WorkOrderKind;
  title: string;
  reportedFault?: string;
  priority: WorkOrder['priority'];
  team: string;
  plannedDate: string;
  notes?: string;
}

export class MaintenanceBook {
  workOrders: WorkOrder[] = [];
  schedules: MaintenanceSchedule[] = [];
  readonly today: string;
  private seq = 0;

  constructor(
    private readonly assets: Asset[],
    seed: number,
    epochMs: number,
  ) {
    this.today = isoDate(epochMs);
    this.generate(createRng(seed ^ 0x5eed));
  }

  private nextId() {
    return `WO-${String(++this.seq).padStart(4, '0')}`;
  }

  private generate(rng: Rng) {
    const today = this.today;
    let sid = 0;
    for (const a of this.assets) {
      const tasks = PM_TASKS.filter((t) => t.match.test(a.type) || t.match.test(a.name));
      for (const t of tasks.slice(0, 2)) {
        // Most schedules are current; a few slip past due so the overdue view is realistic.
        const lag = rng.next() < 0.12 ? t.days + rng.int(2, Math.max(3, Math.round(t.days * 0.3))) : rng.int(0, Math.max(1, t.days - 1));
        const lastDone = addDays(today, -lag);
        const sch: MaintenanceSchedule = { id: `PM-${String(++sid).padStart(3, '0')}`, assetId: a.id, task: t.task, intervalDays: t.days, lastDone, team: TEAMS[a.subsystem] };
        this.schedules.push(sch);
        // Completed history going back about six months.
        for (let d = lastDone, n = 0; daysBetween(d, today) <= 180 && n < 26; d = addDays(d, -t.days), n++) {
          const late = rng.next() < 0.15 ? rng.int(1, 6) : 0;
          this.workOrders.push({
            id: '',
            assetId: a.id,
            kind: 'preventive',
            title: t.task,
            priority: a.criticality >= 4 ? 'high' : 'medium',
            status: 'completed',
            team: sch.team,
            plannedDate: addDays(d, -late),
            completedDate: d,
            downtimeH: t.days >= 90 ? Math.round(rng.next() * 3 * 10) / 10 : 0,
            notes: 'Completed to schedule (synthetic record).',
          });
        }
        // The next occurrence: planned, or overdue when its date has passed.
        this.workOrders.push({ id: '', assetId: a.id, kind: 'preventive', title: t.task, priority: a.criticality >= 4 ? 'high' : 'medium', status: 'planned', team: sch.team, plannedDate: addDays(lastDone, t.days), downtimeH: 0, notes: '' });
      }
    }
    // Corrective work orders.
    const pool = this.assets.filter((a) => FAULTS[a.subsystem]);
    for (let i = 0; i < 34; i++) {
      const a = rng.pick(pool);
      this.pushCorrective(rng, a, rng.pick(FAULTS[a.subsystem]!), rng.int(1, 175));
    }
    for (const r of RECURRING) {
      const a = this.assets.find((x) => x.id === r.assetId);
      if (a) for (let i = 0; i < r.count; i++) this.pushCorrective(rng, a, r.fault, 12 + i * rng.int(25, 45));
    }
    // Known site situations, consistent with the live twin.
    const add = (assetId: string, title: string, days: number, team: string, notes: string, downtimeH: number) =>
      this.workOrders.push({ id: '', assetId, kind: 'preventive', title, priority: 'medium', status: 'in_progress', team, plannedDate: addDays(today, -days), downtimeH, notes });
    if (this.assets.some((a) => a.id === 'LIFT-6')) add('LIFT-6', 'Planned controller modernisation', 3, TEAMS.lifts, 'Car out of service while works are in progress.', 72);
    if (this.assets.some((a) => a.id === 'FZ-B1')) add('FZ-B1', 'Plant room refurbishment: detectors isolated', 1, TEAMS.fire, 'One detector isolated for hot works. Fire watch in place (synthetic note).', 0);

    this.workOrders.sort((a, b) => (a.plannedDate < b.plannedDate ? -1 : 1));
    for (const w of this.workOrders) w.id = this.nextId();
    this.workOrders.reverse();
  }

  private pushCorrective(rng: Rng, a: Asset, fault: string, daysAgo: number) {
    const planned = addDays(this.today, -daysAgo);
    const open = daysAgo < 6 && rng.next() < 0.6;
    const priority: WorkOrder['priority'] = a.criticality >= 5 ? 'urgent' : a.criticality >= 4 ? 'high' : rng.next() < 0.5 ? 'medium' : 'low';
    this.workOrders.push({
      id: '',
      assetId: a.id,
      kind: 'corrective',
      title: `Repair: ${fault.toLowerCase()}`,
      reportedFault: fault,
      priority,
      status: open ? (rng.next() < 0.5 ? 'in_progress' : 'planned') : 'completed',
      team: TEAMS[a.subsystem],
      plannedDate: planned,
      completedDate: open ? undefined : addDays(planned, rng.int(0, 3)),
      downtimeH: open ? 0 : Math.round((1 + rng.next() * (a.criticality >= 4 ? 10 : 20)) * 10) / 10,
      notes: open ? 'Awaiting parts / access (synthetic note).' : 'Fault rectified and tested (synthetic note).',
      costEstimate: rng.int(2, 60) * 25,
    });
  }

  /** Planned work whose date has passed is overdue. */
  statusOf(w: WorkOrder): WorkOrderStatus {
    return w.status === 'planned' && w.plannedDate < this.today ? 'overdue' : w.status;
  }

  scheduleDue(s: MaintenanceSchedule): { due: string; days: number } {
    const due = addDays(s.lastDone, s.intervalDays);
    return { due, days: daysBetween(this.today, due) };
  }

  /** Maintenance state of one asset, for the register. */
  assetMaintenance(assetId: string): { state: 'overdue' | 'in_progress' | 'due_soon' | 'ok' | 'none'; label: string } {
    const wos = this.workOrders.filter((w) => w.assetId === assetId);
    if (!wos.length && !this.schedules.some((s) => s.assetId === assetId)) return { state: 'none', label: 'No schedule' };
    if (wos.some((w) => this.statusOf(w) === 'overdue')) return { state: 'overdue', label: 'Overdue' };
    if (wos.some((w) => w.status === 'in_progress')) return { state: 'in_progress', label: 'Work in progress' };
    const next = wos.filter((w) => w.status === 'planned').sort((a, b) => (a.plannedDate < b.plannedDate ? -1 : 1))[0];
    if (next && daysBetween(this.today, next.plannedDate) <= 14) return { state: 'due_soon', label: `Due ${next.plannedDate}` };
    return { state: 'ok', label: 'Up to date' };
  }

  create(n: NewWorkOrder): WorkOrder {
    const w: WorkOrder = { id: this.nextId(), assetId: n.assetId, kind: n.kind, title: n.title, reportedFault: n.reportedFault, priority: n.priority, status: 'planned', team: n.team, plannedDate: n.plannedDate, downtimeH: 0, notes: n.notes ?? '' };
    this.workOrders.unshift(w);
    return w;
  }

  /** Moves a work order on: planned → in progress → completed. Returns an error message or null. */
  advance(id: string, to: 'in_progress' | 'completed', opts: { note?: string; downtimeH?: number } = {}): string | null {
    const w = this.workOrders.find((x) => x.id === id);
    if (!w) return 'Work order not found.';
    if (w.status === 'completed') return 'Work order is already completed.';
    if (to === 'in_progress' && w.status !== 'planned') return 'Only planned work can be started.';
    w.status = to;
    if (to === 'completed') {
      w.completedDate = this.today;
      if (opts.downtimeH !== undefined) w.downtimeH = Math.max(0, opts.downtimeH);
      if (w.kind === 'preventive') {
        const s = this.schedules.find((x) => x.assetId === w.assetId && x.task === w.title);
        if (s) s.lastDone = this.today;
      }
    }
    if (opts.note?.trim()) w.notes = w.notes ? `${w.notes}\n${opts.note.trim()}` : opts.note.trim();
    return null;
  }
}
