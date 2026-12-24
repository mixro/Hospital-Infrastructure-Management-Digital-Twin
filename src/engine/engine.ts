/**
 * TwinEngine: the single source of truth for the simulated hospital.
 *
 * Each tick runs a deterministic pipeline:
 *   1. scenario script and fault activation
 *   2. subsystem state machines (electrical first, others react to its state)
 *   3. energisation solve and load flow
 *   4. telemetry generation, alarm evaluation (de-duplicated)
 *   5. scenario stage evaluation and run outcome tracking
 * Same seed + scenario + commands ⇒ identical event log.
 */
import type {
  Asset,
  Department,
  FaultInjection,
  Id,
  RunMode,
  RunOutcome,
  Scenario,
  ScenarioStage,
  SimParams,
  SimRun,
  Status,
  TwinEvent,
  Ward,
} from '@/domain/types';
import type { ElectricalConfig } from '@/seed/electrical';
import { DEFAULT_PARAMS, mergeParams, SCENARIOS } from '@/seed/scenarios';
import { AlarmBook } from './alarms';
import { MaintenanceBook } from './maintenance';
import { BedModel } from './beds';
import { FaultSet, type TickCtx } from './context';
import { ElectricalModel } from './electrical';
import { departmentPower, registerElectricalPoints, writeElectrical, type DeptPower } from './electricalTelemetry';
import { createRng, type Rng } from './rng';
import { ControlBank } from './controls';
import { Telemetry } from './telemetry';

export const STAGES: { id: ScenarioStage; label: string; n: number }[] = [
  { id: 'NORMAL', label: 'Normal grid operation', n: 1 },
  { id: 'GRID_FAILURE', label: 'Grid failure', n: 2 },
  { id: 'GEN_START', label: 'Generator start-up', n: 3 },
  { id: 'ATS_TRANSFER', label: 'ATS transfer', n: 4 },
  { id: 'GEN_OPERATION', label: 'Generator operation', n: 5 },
  { id: 'RESTORATION', label: 'Grid restoration', n: 6 },
];

/** Overview card for one monitored system. */
export interface SubsystemSummary {
  id: string;
  label: string;
  route: string;
  status: Status;
  detail: string;
  assetIds: Id[];
}

/** A pluggable subsystem model (HVAC, water, lifts...). */
export interface SubsystemModel {
  id: string;
  /** Define telemetry points, and any setpoints, outputs and loops the subsystem's controllers hold. */
  register(tel: Telemetry, ctl: ControlBank): void;
  reset(): void;
  step(ctx: TickCtx, twin: TwinEngine): void;
  summaries(twin: TwinEngine): SubsystemSummary[];
}

export interface EngineOptions {
  seed: number;
  epochMs: number;
  /** Site clock offset from UTC in minutes, used by time schedules and the daily weather (default 0). */
  tzOffsetMin?: number;
  electrical: ElectricalConfig;
  wards: Ward[];
  departments: Department[];
  params?: SimParams;
  subsystems?: SubsystemModel[];
  /** Asset register used to generate synthetic maintenance records. */
  assets?: Asset[];
}

export interface RunState {
  run: SimRun;
  scenario: Scenario;
  stage: ScenarioStage;
  blocked: string | null;
  complete: boolean;
  gridLostAt?: number;
  pendingFaults: FaultInjection[];
  activeFaults: FaultInjection[];
  deptAffected: Set<Id>;
  shedEver: Set<Id>;
  criticalLossS: number;
  maxGenLoadPct: number;
  essentialRestoredAt?: number;
  alarmsAtStart: number;
}

export class TwinEngine {
  t = 0;
  readonly seed: number;
  readonly epochMs: number;
  params: SimParams;
  /** Site-configured parameters (Administration); each scenario's overrides apply on top. */
  baseParams: SimParams;
  rng: Rng;
  readonly alarms = new AlarmBook();
  readonly tel = new Telemetry();
  /** BMS control layer: setpoints, outputs, loops and schedules. */
  readonly ctl = new ControlBank();
  readonly elec: ElectricalModel;
  readonly beds: BedModel;
  readonly departments: Department[];
  readonly subsystems: SubsystemModel[];
  /** Asset register by id. */
  readonly assets: ReadonlyMap<Id, Asset>;
  events: TwinEvent[] = [];
  runs: SimRun[] = [];
  rs: RunState | null = null;
  /** Set when guided mode wants the clock to pause at a stage boundary. */
  holdRequested = false;
  mode: RunMode = 'guided';
  deptPower: DeptPower[] = [];
  readonly maint: MaintenanceBook;
  private evSeq = 0;
  private faults = new FaultSet();
  private lastSample = -999;
  private lastBedEval = -999;

  constructor(readonly opts: EngineOptions) {
    this.seed = opts.seed;
    this.epochMs = opts.epochMs;
    this.baseParams = structuredClone(opts.params ?? DEFAULT_PARAMS);
    this.params = structuredClone(this.baseParams);
    this.rng = createRng(opts.seed);
    this.elec = new ElectricalModel(opts.electrical);
    this.beds = new BedModel(opts.wards, opts.seed, opts.epochMs);
    this.departments = opts.departments;
    this.subsystems = opts.subsystems ?? [];
    this.assets = new Map((opts.assets ?? []).map((a) => [a.id, a]));
    this.maint = new MaintenanceBook(opts.assets ?? [], opts.seed, opts.epochMs);
    registerElectricalPoints(this.tel, opts.electrical, this.ctl);
    for (const s of this.subsystems) s.register(this.tel, this.ctl);
    this.log({ kind: 'info', severity: 'info', subsystem: 'system', text: `Digital twin started (simulated data, seed ${opts.seed})` });
    this.tick(0);
  }

  iso(t = this.t): string {
    return new Date(this.epochMs + t * 1000).toISOString();
  }

  /** Hour of day on the site clock, 0-24. */
  hour(): number {
    const m = this.epochMs / 60000 + this.t / 60 + (this.opts.tzOffsetMin ?? 0);
    return (((m % 1440) + 1440) % 1440) / 60;
  }

  log(e: Omit<TwinEvent, 'id' | 't' | 'at' | 'runId'>) {
    const ev: TwinEvent = { ...e, id: `EV-${++this.evSeq}`, t: this.t, at: this.iso(), runId: this.rs?.run.id };
    this.events.push(ev);
    if (this.events.length > 1500) this.events.splice(0, this.events.length - 1500);
    if (this.rs && !this.rs.complete) this.rs.run.events.push(ev);
  }

  private ctx(dt: number): TickCtx {
    return {
      t: this.t,
      dt,
      iso: this.iso(),
      runId: this.rs?.run.id,
      rng: this.rng,
      params: this.params,
      faults: this.faults,
      alarms: this.alarms,
      tel: this.tel,
      log: (e) => this.log(e),
    };
  }

  /** Advance simulated time by `dt` seconds. */
  tick(dt: number) {
    this.t += dt;
    const ctx = this.ctx(dt);
    this.applyScript(ctx);
    this.elec.step(ctx, this.ctl);
    writeElectrical(this.elec, ctx, this.ctl);
    for (const s of this.subsystems) s.step(ctx, this);
    this.beds.step(ctx);
    if (this.t - this.lastBedEval >= 2) {
      this.beds.evaluateAlarms(ctx);
      this.lastBedEval = this.t;
    }
    this.deptPower = departmentPower(this.elec, this.departments);
    if (this.t - this.lastSample >= 2) {
      this.tel.sample(this.t);
      this.lastSample = this.t;
    }
    this.evaluateRun();
  }

  // -------------------------------------------------------------------------
  // Scenario runs
  // -------------------------------------------------------------------------

  get stage(): ScenarioStage {
    return this.rs?.stage ?? 'NORMAL';
  }

  scenario(id: Id): Scenario | undefined {
    return SCENARIOS.find((s) => s.id === id);
  }

  /**
   * Start a run. Infrastructure state is reset to its configured initial state
   * and the RNG re-seeded, so the same scenario always plays out identically.
   */
  startRun(scenarioId: Id, mode: RunMode, extraFaults: FaultInjection[] = [], user = 'system') {
    const sc = this.scenario(scenarioId);
    if (!sc) throw new Error(`Unknown scenario ${scenarioId}`);
    if (this.rs && !this.rs.complete) this.endRun('superseded');
    this.resetInfrastructure();
    this.mode = mode;
    this.params = mergeParams(this.baseParams, sc.params);
    let h = this.seed;
    for (const c of sc.id) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
    this.rng = createRng(h);
    const faults = [...sc.faults, ...extraFaults];
    const run: SimRun = {
      id: `RUN-${String(this.runs.length + 1).padStart(3, '0')}`,
      scenarioId: sc.id,
      scenarioName: sc.name,
      seed: h,
      mode,
      params: structuredClone(this.params),
      faults,
      startedAt: this.iso(),
      startT: this.t,
      events: [],
      stages: [{ stage: 'NORMAL', t: 0 }],
    };
    this.runs.unshift(run);
    this.rs = {
      run,
      scenario: sc,
      stage: 'NORMAL',
      blocked: null,
      complete: false,
      pendingFaults: faults.filter((f) => (f.atS ?? 0) > 0),
      activeFaults: faults.filter((f) => !f.atS),
      deptAffected: new Set(),
      shedEver: new Set(),
      criticalLossS: 0,
      maxGenLoadPct: 0,
      alarmsAtStart: this.alarms.raisedCount,
    };
    this.faults.set(this.rs.activeFaults);
    this.alarms.muted = new Set(faults.filter((f) => f.quiet).map((f) => f.target));
    this.applySilence();
    // Low battery is a starting condition.
    for (const f of this.rs.activeFaults) {
      if (f.kind === 'ups_low_battery') {
        const u = this.elec.s.ups.find((x) => x.id === f.target);
        if (u) u.soc = 1;
      }
    }
    this.log({ kind: 'command', severity: 'info', subsystem: 'system', text: `Simulation ${run.id} started by ${user}: ${sc.name} (${mode} mode)${faults.length && !sc.hidden ? `, faults: ${faults.map((f) => `${f.kind.replace(/_/g, ' ')} ${f.target}`).join('; ')}` : ''}` });
    if (sc.gridFailure) this.failGrid();
  }

  private failGrid() {
    if (!this.rs) return;
    this.elec.s.grid = false;
    this.rs.gridLostAt = this.t;
    this.setStage('GRID_FAILURE', 'Stage 2: national grid supply lost');
  }

  restoreGrid(user = 'system') {
    if (!this.rs || this.elec.s.grid) return;
    this.elec.s.grid = true;
    this.rs.blocked = null;
    this.log({ kind: 'command', severity: 'info', subsystem: 'electrical', assetId: 'GRID', text: `Grid supply restored (${user}); validating source before retransfer` });
    this.setStage('RESTORATION', 'Stage 6: grid restoration');
  }

  /** Guided-mode "next": start, or restore grid when waiting on it. Otherwise just resume. */
  next(user = 'system'): 'restored' | 'resume' {
    if (this.rs && !this.rs.complete && (this.rs.stage === 'GEN_OPERATION' || this.rs.blocked) && !this.elec.s.grid) {
      this.restoreGrid(user);
      return 'restored';
    }
    return 'resume';
  }

  private setStage(stage: ScenarioStage, text: string) {
    if (!this.rs || this.rs.stage === stage) return;
    this.rs.stage = stage;
    this.rs.run.stages.push({ stage, t: this.t - this.rs.run.startT });
    this.log({ kind: 'stage', severity: 'info', subsystem: 'electrical', text });
    if (this.mode === 'guided') this.holdRequested = true;
  }

  private block(reason: string) {
    if (!this.rs || this.rs.blocked === reason) return;
    this.rs.blocked = reason;
    this.log({ kind: 'stage', severity: 'critical', subsystem: 'electrical', text: `Sequence blocked: ${reason}` });
    if (this.mode === 'guided') this.holdRequested = true;
  }

  private applyScript(ctx: TickCtx) {
    const rs = this.rs;
    if (!rs || rs.complete) return;
    const runT = this.t - rs.run.startT;
    const due = rs.pendingFaults.filter((f) => (f.atS ?? 0) <= runT);
    if (due.length) {
      rs.pendingFaults = rs.pendingFaults.filter((f) => !due.includes(f));
      rs.activeFaults.push(...due);
      this.faults.set(rs.activeFaults);
      this.applySilence();
      if (!rs.scenario.hidden) for (const f of due) ctx.log({ kind: 'info', severity: 'warning', subsystem: 'system', assetId: f.target, text: `Fault injected: ${f.kind.replace(/_/g, ' ')} on ${f.target}` });
    }
    if (rs.stage === 'GEN_OPERATION' && this.mode === 'automatic' && !this.elec.s.grid) {
      const onGenSince = rs.run.stages.find((s) => s.stage === 'GEN_OPERATION')?.t ?? runT;
      if (runT - onGenSince >= this.params.autoRestoreAfterS) this.restoreGrid('automatic mode');
    }
    if (rs.blocked && this.mode === 'automatic' && !this.elec.s.grid && rs.gridLostAt !== undefined && this.t - rs.gridLostAt >= this.params.autoRestoreAfterS + 30) {
      this.restoreGrid('automatic mode');
    }
  }

  private applySilence() {
    this.tel.silenced.clear();
    for (const f of this.faults.list()) if (f.kind === 'comms_loss') this.tel.silenced.add(f.target);
  }

  private evaluateRun() {
    const rs = this.rs;
    if (!rs || rs.complete) return;
    const e = this.elec.s;
    const dt = 0.5;
    // Outcome tracking
    for (const d of this.deptPower) if (d.state === 'partial' || d.state === 'no_supply') rs.deptAffected.add(d.departmentId);
    for (const id of e.shed) rs.shedEver.add(id);
    const critLoads = this.elec.cfg.topology.loads.filter((l) => l.cls === 'critical_ups');
    if (critLoads.some((l) => !e.loadOn[l.id])) rs.criticalLossS += dt;
    for (const g of e.gens) {
      const spec = this.elec.genSpec(g.id);
      rs.maxGenLoadPct = Math.max(rs.maxGenLoadPct, (g.kw / (spec.kva * spec.pf)) * 100);
    }
    if (!rs.scenario.gridFailure) return;

    const ess = this.elec.cfg.topology.nodes.filter((n) => n.kind === 'bus' && n.id.startsWith('ESS'));
    if (rs.essentialRestoredAt === undefined && rs.gridLostAt !== undefined && !e.grid && ess.every((n) => e.live[n.id]))
      rs.essentialRestoredAt = this.t - rs.gridLostAt;

    switch (rs.stage) {
      case 'GRID_FAILURE':
        if (e.ats.some((a) => a.startSignal)) this.setStage('GEN_START', 'Stage 3: generator start-up');
        break;
      case 'GEN_START':
        if (e.gens.some((g) => g.st === 'READY')) this.setStage('ATS_TRANSFER', 'Stage 4: ATS transfer');
        else if (e.gens.every((g) => g.st === 'FAULT' || g.st === 'UNAVAILABLE')) this.block('no standby generator available');
        break;
      case 'ATS_TRANSFER':
        if (e.ats.every((a) => a.st === 'ON_EMERGENCY' || a.st === 'ON_NORMAL')) this.setStage('GEN_OPERATION', 'Stage 5: generators supplying essential loads');
        else if (e.ats.some((a) => a.st === 'FAIL')) this.block(`${e.ats.find((a) => a.st === 'FAIL')!.id} failed to transfer`);
        break;
      case 'GEN_OPERATION':
        if (e.gens.every((g) => !g.closed) && !e.grid) this.block('all generators off the bus, essential supply lost');
        break;
      case 'RESTORATION':
        if (e.ats.every((a) => a.st === 'ON_NORMAL') && e.gens.every((g) => ['STANDBY', 'FAULT', 'UNAVAILABLE'].includes(g.st))) {
          this.setStage('NORMAL', 'Stage 1: normal operation restored');
          this.endRun('completed');
        }
        break;
    }
  }

  /** Close the current run and record its outcome. */
  endRun(reason: 'completed' | 'ended' | 'superseded' = 'ended') {
    const rs = this.rs;
    if (!rs || rs.complete) return;
    const durationS = this.t - rs.run.startT;
    const transfers = this.elec.s.ats.reduce((n, a) => n + a.transfers, 0);
    const outcome: RunOutcome = {
      completed: reason === 'completed',
      durationS,
      essentialRestoredAfterS: rs.essentialRestoredAt,
      criticalLossS: rs.criticalLossS,
      maxGenLoadPct: rs.maxGenLoadPct,
      departmentsAffected: [...rs.deptAffected],
      loadsShed: [...rs.shedEver],
      alarmsRaised: this.alarms.raisedCount - rs.alarmsAtStart,
      transfers,
      summary: '',
    };
    const parts: string[] = [];
    if (rs.scenario.gridFailure)
      parts.push(rs.essentialRestoredAt !== undefined ? `essential supply restored on generator after ${rs.essentialRestoredAt.toFixed(1)} s` : 'essential supply was never restored on generator');
    parts.push(rs.criticalLossS > 0 ? `critical loads unsupplied for ${rs.criticalLossS.toFixed(0)} s` : 'critical loads stayed supplied throughout');
    if (rs.shedEver.size) parts.push(`${rs.shedEver.size} load(s) shed`);
    parts.push(`${rs.deptAffected.size} department(s) affected`);
    outcome.summary = parts.join('; ') + '.';
    rs.run.outcome = outcome;
    rs.run.endedAt = this.iso();
    this.log({ kind: 'stage', severity: reason === 'completed' ? 'ok' : 'info', subsystem: 'system', text: `Simulation ${rs.run.id} ${reason}: ${outcome.summary}` });
    rs.complete = true;
  }

  /** Reset: return the model to its configured initial state and clear the run. */
  resetRun(user = 'system') {
    if (this.rs && !this.rs.complete) this.endRun('ended');
    this.rs = null;
    this.resetInfrastructure();
    this.params = structuredClone(this.baseParams);
    this.rng = createRng(this.seed);
    this.log({ kind: 'command', severity: 'info', subsystem: 'system', text: `Simulation reset by ${user}: model returned to configured initial state` });
  }

  private resetInfrastructure() {
    this.faults.set([]);
    this.alarms.muted.clear();
    this.tel.silenced.clear();
    this.elec.reset();
    this.ctl.reset();
    for (const s of this.subsystems) s.reset();
    // Close any open infrastructure alarms silently; history stays.
    for (const a of this.alarms.active()) {
      if (a.subsystem === 'beds') continue;
      this.alarms.clear(a.code, a.assetId, { t: this.t, iso: this.iso(), log: () => undefined });
    }
    this.holdRequested = false;
    this.tick(0);
  }

  /** Convenience for tests and fast-forward: advance until a predicate or limit. */
  runUntil(pred: () => boolean, maxS = 600, dt = 0.5) {
    for (let i = 0; i < maxS / dt; i++) {
      if (pred()) return true;
      this.tick(dt);
    }
    return pred();
  }
}
