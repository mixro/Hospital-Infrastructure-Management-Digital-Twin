/**
 * Electrical digital-twin model.
 *
 * Holds the state of every source, ATS and UPS, runs their state machines and
 * solves which nodes and loads are energised by walking the configured topology
 * from live sources. Nothing here knows about React or the UI: every view is
 * derived from `ElecState`.
 *
 * This is a software simulation only. It never sends commands to equipment,
 * and its timings are not real equipment timings.
 */
import type { ElecLink, ElecNode, Id, Load } from '@/domain/types';
import type { ElectricalConfig } from '@/seed/electrical';
import type { TickCtx } from './context';
import type { ControlBank } from './controls';

export type GenStateName =
  | 'STANDBY'
  | 'CRANKING'
  | 'RAMPING'
  | 'STABILISING'
  | 'READY'
  | 'COOLDOWN'
  | 'FAULT'
  | 'UNAVAILABLE';

export type AtsStateName =
  | 'ON_NORMAL'
  | 'LOSS_TIMING'
  | 'AWAIT_EMERGENCY'
  | 'TRANSFER_TIMING'
  | 'NEUTRAL_TO_E'
  | 'ON_EMERGENCY'
  | 'RETRANSFER_TIMING'
  | 'NEUTRAL_TO_N'
  | 'FAIL';

export type UpsMode = 'NORMAL' | 'CHARGING' | 'BATTERY' | 'BYPASS' | 'DEPLETED' | 'SHUTDOWN';

export type Origin = 'grid' | 'generator' | 'ups' | null;

export interface GenState {
  id: Id;
  st: GenStateName;
  tm: number;
  V: number;
  f: number;
  kw: number;
  att: number;
  closed: boolean;
  fuelL: number;
  runH: number;
  coolantC: number;
  oilBar: number;
  overTm: number;
  /** Seconds continuously inside the V/f acceptance band. */
  bandTm: number;
  faultReason?: string;
}

export interface AtsState {
  id: Id;
  st: AtsStateName;
  pos: 'N' | 'O' | 'E';
  tm: number;
  startSignal: boolean;
  transfers: number;
  history: { t: number; from: string; to: string }[];
}

export interface UpsState {
  id: Id;
  mode: UpsMode;
  soc: number;
  inputLive: boolean;
  outKw: number;
  inKw: number;
  loadPct: number;
  runtimeMin: number;
  overload: boolean;
}

export interface ElecState {
  grid: boolean;
  gens: GenState[];
  ats: AtsState[];
  ups: UpsState[];
  breakers: Record<Id, boolean>;
  /** Transformers stopped by their own protection. */
  txTrip: Id[];
  /** Seconds since one switchboard section lost its transformer. */
  coupleS: number;
  tripped: Id[];
  shed: Id[];
  live: Record<Id, boolean>;
  origin: Record<Id, Origin>;
  /** Power flowing through each node (kW). */
  nodeKw: Record<Id, number>;
  loadOn: Record<Id, boolean>;
  loadKw: Record<Id, number>;
  gridKw: number;
  genCapKw: number;
  genKw: number;
  energyKwh: number;
  genEnergyKwh: number;
  /** Energy metered at each board since start, kWh. */
  boardKwh: Record<Id, number>;
}

/** Precomputed graph structure, built once from configuration. */
export interface Graph {
  order: ElecNode[];
  byId: Map<Id, ElecNode>;
  parents: Map<Id, { from: Id; role?: ElecLink['role'] }[]>;
  children: Map<Id, Id[]>;
  loadsBelow: Map<Id, Load[]>;
  loadById: Map<Id, Load>;
}

export function buildGraph(cfg: ElectricalConfig): Graph {
  const { nodes, links, loads } = cfg.topology;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const parents = new Map<Id, { from: Id; role?: ElecLink['role'] }[]>();
  const children = new Map<Id, Id[]>();
  for (const n of nodes) {
    parents.set(n.id, []);
    children.set(n.id, []);
  }
  for (const l of links) {
    if (!byId.has(l.from) || !byId.has(l.to)) throw new Error(`Link ${l.id} references an unknown node`);
    parents.get(l.to)!.push({ from: l.from, role: l.role });
    children.get(l.from)!.push(l.to);
  }
  // Kahn topological sort; rejects cycles so the solver is always well defined.
  const indeg = new Map(nodes.map((n) => [n.id, parents.get(n.id)!.length]));
  const queue = nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  const order: ElecNode[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    order.push(byId.get(id)!);
    for (const c of children.get(id)!) {
      indeg.set(c, indeg.get(c)! - 1);
      if (indeg.get(c) === 0) queue.push(c);
    }
  }
  if (order.length !== nodes.length) throw new Error('Electrical topology contains a cycle');
  const loadById = new Map(loads.map((l) => [l.id, l]));
  const loadsBelow = new Map<Id, Load[]>();
  const collect = (id: Id, seen: Set<Id>): Load[] => {
    if (seen.has(id)) return [];
    seen.add(id);
    const own = loadById.get(id);
    return [...(own ? [own] : []), ...children.get(id)!.flatMap((c) => collect(c, seen))];
  };
  for (const n of nodes) loadsBelow.set(n.id, collect(n.id, new Set()));
  return { order, byId, parents, children, loadsBelow, loadById };
}

export function initialElecState(cfg: ElectricalConfig): ElecState {
  const breakers: Record<Id, boolean> = {};
  for (const n of cfg.topology.nodes) if (n.kind === 'breaker') breakers[n.id] = true;
  for (const g of cfg.generators) breakers[g.breakerNodeId] = false;
  breakers[cfg.couplerNodeId] = false;
  return {
    grid: true,
    gens: cfg.generators.map((g) => ({
      id: g.id,
      st: 'STANDBY',
      tm: 0,
      V: 0,
      f: 0,
      kw: 0,
      att: 0,
      closed: false,
      fuelL: (g.fuelTankL * g.initialFuelPct) / 100,
      runH: g.id === 'GEN-1' ? 1284 : 1197,
      coolantC: 38,
      oilBar: 0,
      overTm: 0,
      bandTm: 0,
    })),
    ats: cfg.atsIds.map((id) => ({ id, st: 'ON_NORMAL', pos: 'N', tm: 0, startSignal: false, transfers: 0, history: [] })),
    ups: cfg.upses.map((u) => ({ id: u.id, mode: 'NORMAL', soc: 100, inputLive: true, outKw: 0, inKw: 0, loadPct: 0, runtimeMin: 0, overload: false })),
    breakers,
    txTrip: [],
    coupleS: 0,
    tripped: [],
    shed: [],
    live: {},
    origin: {},
    nodeKw: {},
    loadOn: {},
    loadKw: {},
    gridKw: 0,
    genCapKw: 0,
    genKw: 0,
    energyKwh: 0,
    genEnergyKwh: 0,
    boardKwh: {},
  };
}

/** Deterministic load demand: base kW with a slow daily-style swing. */
export function loadDemand(l: Load, t: number, upsOverload = false): number {
  const swing = 1 + 0.05 * Math.sin(t / 47 + l.kw) + 0.02 * Math.sin(t / 11 + l.kw * 0.3);
  return l.kw * swing * (upsOverload ? 2.6 : 1);
}

export class ElectricalModel {
  readonly g: Graph;
  s: ElecState;
  constructor(readonly cfg: ElectricalConfig) {
    this.g = buildGraph(cfg);
    this.s = initialElecState(cfg);
  }

  /** Share of a load's design power that its plant is drawing, set by subsystem models (default 1). */
  demandFactor: Record<Id, number> = {};

  reset() {
    this.demandFactor = {};
    this.s = initialElecState(this.cfg);
  }

  genSpec(id: Id) {
    return this.cfg.generators.find((g) => g.id === id)!;
  }
  upsSpec(id: Id) {
    return this.cfg.upses.find((u) => u.id === id)!;
  }

  /** Which UPS (if any) a load sits below. */
  upsAbove(loadId: Id): Id | undefined {
    for (const u of this.cfg.upses) if (this.g.loadsBelow.get(u.id)!.some((l) => l.id === loadId)) return u.id;
    return undefined;
  }

  private demand(l: Load, ctx: TickCtx): number {
    const ups = this.upsAbove(l.id);
    return loadDemand(l, ctx.t, !!ups && ctx.faults.has('ups_overload', ups)) * (this.demandFactor[l.id] ?? 1);
  }

  /**
   * Energisation solve: walk nodes in topological order and decide which are
   * live and where their power comes from. UPS outputs use the current UPS mode.
   */
  solve(ctx: TickCtx) {
    const s = this.s;
    const live: Record<Id, boolean> = {};
    const origin: Record<Id, Origin> = {};
    const genById = new Map(s.gens.map((x) => [x.id, x]));
    const atsById = new Map(s.ats.map((x) => [x.id, x]));
    const upsById = new Map(s.ups.map((x) => [x.id, x]));
    for (const n of this.g.order) {
      const ps = this.g.parents.get(n.id)!;
      const firstLive = ps.find((p) => live[p.from]);
      switch (n.kind) {
        case 'grid':
          live[n.id] = s.grid;
          origin[n.id] = s.grid ? 'grid' : null;
          break;
        case 'generator': {
          const gs = genById.get(n.id)!;
          live[n.id] = gs.V > 200;
          origin[n.id] = live[n.id] ? 'generator' : null;
          break;
        }
        case 'transformer':
          live[n.id] = !!firstLive && !s.txTrip.includes(n.id);
          origin[n.id] = live[n.id] ? origin[firstLive!.from] : null;
          break;
        case 'breaker':
          live[n.id] = !!s.breakers[n.id] && !!firstLive;
          origin[n.id] = live[n.id] ? origin[firstLive!.from] : null;
          break;
        case 'ats': {
          const a = atsById.get(n.id)!;
          const src = ps.find((p) => p.role === (a.pos === 'N' ? 'normal' : 'emergency'));
          live[n.id] = a.pos !== 'O' && !!src && !!live[src.from];
          origin[n.id] = live[n.id] ? origin[src!.from] : null;
          break;
        }
        case 'ups': {
          const u = upsById.get(n.id)!;
          u.inputLive = !!firstLive;
          const out = u.mode === 'BYPASS' ? u.inputLive : u.mode === 'SHUTDOWN' || u.mode === 'DEPLETED' ? false : u.inputLive || u.soc > 0;
          live[n.id] = out;
          origin[n.id] = !out ? null : u.inputLive ? origin[firstLive!.from] : 'ups';
          break;
        }
        case 'load': {
          const ok = !!firstLive && !s.tripped.includes(n.id) && !s.shed.includes(n.id);
          live[n.id] = ok;
          origin[n.id] = ok ? origin[firstLive!.from] : null;
          break;
        }
        default:
          live[n.id] = !!firstLive;
          origin[n.id] = firstLive ? origin[firstLive.from] : null;
      }
    }
    s.live = live;
    s.origin = origin;

    // Load flow.
    const loadKw: Record<Id, number> = {};
    const loadOn: Record<Id, boolean> = {};
    for (const l of this.cfg.topology.loads) {
      loadOn[l.id] = !!live[l.id];
      loadKw[l.id] = live[l.id] ? this.demand(l, ctx) : 0;
    }
    s.loadOn = loadOn;
    s.loadKw = loadKw;

    for (const u of s.ups) {
      const spec = this.upsSpec(u.id);
      const below = this.g.loadsBelow.get(u.id)!;
      const demandKw = below.reduce((sum, l) => sum + this.demand(l, ctx), 0);
      u.overload = demandKw / spec.pf > spec.kva;
      u.outKw = live[u.id] ? demandKw : 0;
      u.loadPct = (demandKw / spec.pf / spec.kva) * 100;
      const recharge = u.inputLive && u.mode !== 'BYPASS' && u.soc < 100 ? ctx.params.ups.rechargeKw : 0;
      u.inKw = !u.inputLive ? 0 : u.mode === 'BYPASS' ? u.outKw : u.outKw / ctx.params.ups.efficiency + recharge;
      u.runtimeMin = demandKw > 0 ? ((u.soc / 100) * spec.batteryKwh * 60) / demandKw : 999;
    }

    // Node throughput (kW) bottom-up in reverse topological order.
    const nodeKw: Record<Id, number> = {};
    for (const n of [...this.g.order].reverse()) {
      if (n.kind === 'load') {
        nodeKw[n.id] = loadKw[n.id];
        continue;
      }
      if (n.kind === 'ups') {
        nodeKw[n.id] = s.ups.find((u) => u.id === n.id)!.inKw;
        continue;
      }
      const kids = this.g.children.get(n.id)!;
      let kw = 0;
      for (const c of kids) {
        const cn = this.g.byId.get(c)!;
        // A child fed from several parents (GEN-BUS, ATS) only draws through its live path.
        const cps = this.g.parents.get(c)!;
        if (cps.length > 1) {
          if (cn.kind === 'ats') {
            const a = s.ats.find((x) => x.id === c)!;
            const role = cps.find((p) => p.from === n.id)?.role;
            if ((a.pos === 'N' && role !== 'normal') || (a.pos === 'E' && role !== 'emergency') || a.pos === 'O') continue;
            kw += nodeKw[c] ?? 0;
          } else if (cps.some((p) => p.role === 'backup')) {
            // A section draws through its own transformer while that is live, otherwise through the coupler.
            if (cps.find((p) => live[p.from])?.from === n.id) kw += nodeKw[c] ?? 0;
          } else {
            const liveParents = cps.filter((p) => live[p.from]).length || 1;
            kw += live[n.id] ? (nodeKw[c] ?? 0) / liveParents : 0;
          }
        } else kw += nodeKw[c] ?? 0;
      }
      nodeKw[n.id] = live[n.id] ? kw : 0;
    }
    s.nodeKw = nodeKw;
    s.gridKw = nodeKw[this.cfg.gridNodeId] ?? 0;

    const closed = s.gens.filter((x) => x.closed);
    s.genCapKw = closed.reduce((sum, x) => {
      const spec = this.genSpec(x.id);
      return sum + spec.kva * spec.pf;
    }, 0);
    s.genKw = closed.reduce((sum, x) => sum + (nodeKw[this.genSpec(x.id).breakerNodeId] ?? 0), 0);
    for (const x of s.gens) x.kw = x.closed ? nodeKw[this.genSpec(x.id).breakerNodeId] ?? 0 : 0;
  }

  /**
   * Transformer breakers and the bus coupler. When one transformer is lost the coupler closes and the
   * other carries the whole hospital. It is interlocked: it never closes while both breakers are closed,
   * which would join two supplies together.
   */
  stepIncomers(ctx: TickCtx, ctl: ControlBank) {
    const s = this.s;
    const bc = this.cfg.couplerNodeId;
    s.txTrip = this.cfg.transformers.filter((x) => ctx.faults.has('tx_trip', x.id)).map((x) => x.id);
    for (const x of this.cfg.transformers) {
      const cmd = ctl.drive(`${x.id}.cb`, 1) > 0;
      const closed = cmd && !s.txTrip.includes(x.id);
      if (closed !== s.breakers[x.breakerNodeId])
        ctx.log({ kind: 'state', severity: closed ? 'ok' : 'warning', subsystem: 'electrical', assetId: x.id, text: `${x.id}: low voltage breaker ${closed ? 'closed' : s.txTrip.includes(x.id) ? 'tripped by transformer protection' : 'opened by operator'}` });
      s.breakers[x.breakerNodeId] = closed;
      ctl.move(`${x.id}.cb`, closed ? 1 : 0, ctx.dt);
    }
    const n = this.cfg.transformers.filter((x) => s.breakers[x.breakerNodeId]).length;
    s.coupleS = n === 1 ? s.coupleS + ctx.dt : 0;
    const id = `${this.cfg.sections[0]}.coupler`;
    const cmd = ctl.drive(id, s.coupleS >= 1.5 ? 1 : 0) > 0;
    const was = s.breakers[bc];
    s.breakers[bc] = cmd && n < 2;
    ctl.move(id, s.breakers[bc] ? 1 : 0, ctx.dt);
    if (was !== s.breakers[bc]) ctx.log({ kind: 'state', severity: s.breakers[bc] ? 'warning' : 'info', subsystem: 'electrical', assetId: this.cfg.sections[0], text: `Bus coupler ${s.breakers[bc] ? 'closed: one transformer supplies both sections' : 'opened: each section on its own transformer'}` });
  }

  /** ATS state machines. */
  stepAts(ctx: TickCtx, ctl: ControlBank) {
    const p = ctx.params.ats;
    for (const a of this.s.ats) {
      a.tm += ctx.dt;
      const ps = this.g.parents.get(a.id)!;
      const nIn = ps.find((x) => x.role === 'normal');
      const eIn = ps.find((x) => x.role === 'emergency');
      // A transfer test makes the switch behave as if the normal supply had failed.
      const test = ctl.drive(`${a.id}.test`, 0) > 0;
      ctl.move(`${a.id}.test`, test ? 1 : 0, ctx.dt);
      const normalLive = !!nIn && !!this.s.live[nIn.from] && !test;
      const emergLive = !!eIn && !!this.s.live[eIn.from];
      const go = (st: AtsStateName, pos?: AtsState['pos']) => {
        a.st = st;
        a.tm = 0;
        if (pos && pos !== a.pos) {
          a.history.push({ t: ctx.t, from: a.pos, to: pos });
          a.pos = pos;
        }
      };
      switch (a.st) {
        case 'ON_NORMAL':
          a.startSignal = false;
          if (!normalLive) {
            go('LOSS_TIMING');
            ctx.log({ kind: 'state', severity: 'warning', subsystem: 'electrical', assetId: a.id, text: `${a.id}: normal source lost, confirming for ${p.lossDetectS} s` });
          }
          break;
        case 'LOSS_TIMING':
          if (normalLive) go('ON_NORMAL');
          else if (a.tm >= p.lossDetectS) {
            a.startSignal = true;
            go('AWAIT_EMERGENCY');
            ctx.log({ kind: 'command', severity: 'info', subsystem: 'electrical', assetId: a.id, text: `${a.id}: normal source loss confirmed, generator start signal issued` });
          }
          break;
        case 'AWAIT_EMERGENCY':
          if (normalLive) {
            a.startSignal = false;
            go('ON_NORMAL');
          } else if (emergLive) {
            go('TRANSFER_TIMING');
            ctx.log({ kind: 'state', severity: 'info', subsystem: 'electrical', assetId: a.id, text: `${a.id}: emergency source available, transfer delay ${p.transferDelayS} s` });
          }
          break;
        case 'TRANSFER_TIMING':
          if (!emergLive) go('AWAIT_EMERGENCY');
          else if (a.tm >= p.transferDelayS) {
            if (ctx.faults.has('ats_fail_to_transfer', a.id)) {
              go('FAIL');
              ctx.alarms.raise({ code: 'ATS_FTT', assetId: a.id, subsystem: 'electrical', severity: 'critical', title: 'Failure to transfer', description: 'ATS did not transfer to the emergency source when commanded.', locationId: 'RM-SWG' }, ctx);
            } else {
              go('NEUTRAL_TO_E', 'O');
              ctx.log({ kind: 'state', severity: 'info', subsystem: 'electrical', assetId: a.id, text: `${a.id}: normal contacts open (neutral position)` });
            }
          }
          break;
        case 'NEUTRAL_TO_E':
          if (a.tm >= p.neutralS) {
            go('ON_EMERGENCY', 'E');
            a.transfers++;
            ctx.log({ kind: 'state', severity: 'ok', subsystem: 'electrical', assetId: a.id, text: `${a.id}: closed on emergency source, transfer complete` });
          }
          break;
        case 'ON_EMERGENCY':
          if (normalLive) {
            go('RETRANSFER_TIMING');
            ctx.log({ kind: 'state', severity: 'info', subsystem: 'electrical', assetId: a.id, text: `${a.id}: normal source back, must stay healthy for ${p.retransferS} s before retransfer` });
          }
          break;
        case 'RETRANSFER_TIMING':
          if (!normalLive) go('ON_EMERGENCY');
          else if (a.tm >= p.retransferS) {
            go('NEUTRAL_TO_N', 'O');
            ctx.log({ kind: 'state', severity: 'info', subsystem: 'electrical', assetId: a.id, text: `${a.id}: retransfer started, emergency contacts open` });
          }
          break;
        case 'NEUTRAL_TO_N':
          if (a.tm >= p.neutralS) {
            go('ON_NORMAL', 'N');
            a.transfers++;
            a.startSignal = false;
            ctx.log({ kind: 'state', severity: 'ok', subsystem: 'electrical', assetId: a.id, text: `${a.id}: retransferred to normal source, generator stop signal` });
          }
          break;
        case 'FAIL':
          a.startSignal = !normalLive;
          if (normalLive && a.pos === 'N') {
            // Switch never left normal, so the essential bus re-energises from the grid.
            a.st = 'ON_NORMAL';
            a.tm = 0;
            a.startSignal = false;
          }
          break;
      }
    }
  }

  /** Generator state machines. */
  stepGens(ctx: TickCtx, ctl: ControlBank) {
    const p = ctx.params.gen;
    const vNom = this.cfg.nominalV;
    const fNom = this.cfg.nominalHz;
    const demand = this.s.ats.some((a) => a.startSignal);
    for (const x of this.s.gens) {
      const start = ctl.drive(`${x.id}.test`, 0) > 0 || demand;
      x.tm += ctx.dt;
      const spec = this.genSpec(x.id);
      const breaker = spec.breakerNodeId;
      const failStart = ctx.faults.has('gen_fail_to_start', x.id);
      const lowV = ctx.faults.has('gen_fail_to_reach_rated', x.id);
      const go = (st: GenStateName) => {
        x.st = st;
        x.tm = 0;
        x.bandTm = 0;
      };
      if (ctx.faults.has('gen_unavailable', x.id) && x.st !== 'UNAVAILABLE' && x.st !== 'FAULT') {
        go('UNAVAILABLE');
        x.closed = false;
        x.V = x.f = 0;
        ctx.alarms.raise({ code: 'GEN_UNAVAIL', assetId: x.id, subsystem: 'electrical', severity: 'warning', title: 'Locked out for maintenance (not available)', locationId: 'RM-GEN' }, ctx);
      }
      switch (x.st) {
        case 'STANDBY':
          x.V = x.f = 0;
          if (start) {
            go('CRANKING');
            ctx.log({ kind: 'command', severity: 'info', subsystem: 'electrical', assetId: x.id, text: `${x.id}: start command received, cranking` });
          }
          break;
        case 'CRANKING':
          if (!start) {
            go('STANDBY');
            x.att = 0;
          } else if (x.tm >= p.crankS) {
            x.att++;
            if (failStart) {
              ctx.log({ kind: 'state', severity: 'warning', subsystem: 'electrical', assetId: x.id, text: `${x.id}: start attempt ${x.att} of ${p.maxStartAttempts} failed` });
              if (x.att >= p.maxStartAttempts) {
                go('FAULT');
                x.faultReason = 'Fail to start';
                ctx.alarms.raise({ code: 'GEN_FTS', assetId: x.id, subsystem: 'electrical', severity: 'critical', title: `Fail to start after ${x.att} attempts`, locationId: 'RM-GEN' }, ctx);
              } else x.tm = 0;
            } else {
              go('RAMPING');
              ctx.log({ kind: 'state', severity: 'info', subsystem: 'electrical', assetId: x.id, text: `${x.id}: engine running on attempt ${x.att}, building voltage` });
            }
          }
          break;
        case 'RAMPING': {
          const k = Math.min(1, x.tm / p.rampS);
          const target = lowV ? vNom * 0.86 : vNom;
          x.V = target * k * (1 + 0.05 * Math.sin(k * Math.PI));
          x.f = fNom * k * (1 + 0.025 * Math.sin(k * Math.PI));
          if (!start) go('COOLDOWN');
          else if (x.tm >= p.rampS) go('STABILISING');
          break;
        }
        case 'STABILISING': {
          const target = lowV ? vNom * 0.86 : vNom;
          x.V = target + ctx.rng.jitter(3);
          x.f = fNom + ctx.rng.jitter(0.08);
          const inBand = x.V >= p.vBand[0] && x.V <= p.vBand[1] && x.f >= p.fBand[0] && x.f <= p.fBand[1];
          x.bandTm = inBand ? x.bandTm + ctx.dt : 0;
          if (!start) go('COOLDOWN');
          else if (inBand && x.bandTm >= p.stableS) {
            go('READY');
            x.closed = true;
            this.s.breakers[breaker] = true;
            ctx.log({ kind: 'state', severity: 'ok', subsystem: 'electrical', assetId: x.id, text: `${x.id}: ready at ${x.V.toFixed(0)} V / ${x.f.toFixed(2)} Hz, breaker closed onto generator bus` });
          } else if (x.tm >= p.reachRatedTimeoutS) {
            go('FAULT');
            x.faultReason = 'Fail to reach rated voltage/frequency';
            x.V = x.f = 0;
            ctx.alarms.raise({ code: 'GEN_FTRR', assetId: x.id, subsystem: 'electrical', severity: 'critical', title: 'Failed to reach rated voltage within limits', locationId: 'RM-GEN' }, ctx);
          }
          break;
        }
        case 'READY': {
          const loadFrac = x.kw / (spec.kva * spec.pf);
          x.V = vNom - loadFrac * 6 + ctx.rng.jitter(1.5);
          x.f = fNom - loadFrac * 0.15 + ctx.rng.jitter(0.03);
          x.fuelL = Math.max(0, x.fuelL - ((x.kw * ctx.dt) / 3600) * p.fuelLPerKwh - (ctx.dt / 3600) * 4);
          if (!start) {
            go('COOLDOWN');
            x.closed = false;
            this.s.breakers[breaker] = false;
            ctx.log({ kind: 'state', severity: 'info', subsystem: 'electrical', assetId: x.id, text: `${x.id}: breaker open, running unloaded cooldown (${p.cooldownS} s)` });
          } else if (loadFrac > p.overloadTrip) {
            x.overTm += ctx.dt;
            if (x.overTm >= p.overloadTripS) {
              go('FAULT');
              x.faultReason = 'Overload trip';
              x.closed = false;
              this.s.breakers[breaker] = false;
              x.V = x.f = 0;
              ctx.alarms.raise({ code: 'GEN_OL_TRIP', assetId: x.id, subsystem: 'electrical', severity: 'critical', title: `Tripped on overload (${Math.round(loadFrac * 100)}% for ${p.overloadTripS} s)`, locationId: 'RM-GEN' }, ctx);
            }
          } else x.overTm = 0;
          if (x.fuelL <= 0) {
            go('FAULT');
            x.faultReason = 'Out of fuel';
            x.closed = false;
            this.s.breakers[breaker] = false;
          }
          break;
        }
        case 'COOLDOWN':
          x.V = vNom + ctx.rng.jitter(1);
          x.f = fNom + ctx.rng.jitter(0.02);
          if (start && x.tm < p.cooldownS) {
            // Re-demanded during cooldown: go straight back to stabilising.
            go('STABILISING');
          } else if (x.tm >= p.cooldownS) {
            go('STANDBY');
            x.V = x.f = 0;
            x.att = 0;
            ctx.log({ kind: 'state', severity: 'info', subsystem: 'electrical', assetId: x.id, text: `${x.id}: cooldown complete, back to standby` });
          }
          break;
        case 'FAULT':
        case 'UNAVAILABLE':
          x.V = x.f = 0;
          x.closed = false;
          this.s.breakers[breaker] = false;
          break;
      }
      const running = ['RAMPING', 'STABILISING', 'READY', 'COOLDOWN'].includes(x.st);
      if (running) x.runH += ctx.dt / 3600;
      const tgtC = running ? 72 + (x.kw / (spec.kva * spec.pf)) * 14 : 38;
      x.coolantC += (tgtC - x.coolantC) * Math.min(1, ctx.dt / 40);
      x.oilBar = running ? 4.2 + ctx.rng.jitter(0.1) : 0;
      ctl.move(`${x.id}.test`, running ? 1 : 0, ctx.dt);
    }
  }

  /** UPS mode transitions and battery integration. */
  stepUps(ctx: TickCtx) {
    for (const u of this.s.ups) {
      const spec = this.upsSpec(u.id);
      const prev = u.mode;
      if (u.mode === 'SHUTDOWN') {
        if (u.inputLive && !u.overload) u.mode = 'CHARGING';
      } else if (u.overload) {
        u.mode = u.inputLive ? 'BYPASS' : 'SHUTDOWN';
      } else if (u.inputLive) {
        u.mode = u.soc < 99.5 ? 'CHARGING' : 'NORMAL';
      } else {
        u.mode = u.soc > 0 ? 'BATTERY' : 'DEPLETED';
      }
      if (u.mode === 'CHARGING') u.soc = Math.min(100, u.soc + ((ctx.params.ups.rechargeKw * ctx.dt) / 3600 / spec.batteryKwh) * 100);
      if (u.mode === 'BATTERY') {
        u.soc = Math.max(0, u.soc - ((u.outKw * ctx.dt) / 3600 / spec.batteryKwh) * 100);
        if (u.soc <= 0) u.mode = 'DEPLETED';
      }
      if (prev !== u.mode) {
        const sev = u.mode === 'BATTERY' || u.mode === 'BYPASS' ? 'warning' : u.mode === 'DEPLETED' || u.mode === 'SHUTDOWN' ? 'critical' : 'ok';
        const words: Record<UpsMode, string> = {
          NORMAL: 'online, battery full',
          CHARGING: 'input restored, online and recharging battery',
          BATTERY: 'input lost, supporting critical loads from battery',
          BYPASS: 'overload, transferred to static bypass (no battery protection)',
          DEPLETED: 'battery exhausted, output lost',
          SHUTDOWN: 'overload on battery, output shut down',
        };
        if (!(prev === 'CHARGING' && u.mode === 'NORMAL'))
          ctx.log({ kind: 'state', severity: sev, subsystem: 'electrical', assetId: u.id, text: `${u.id}: ${words[u.mode]}` });
      }
    }
  }

  /**
   * Automatic load shedding on generator supply: shed the lowest-priority
   * sheddable loads until generator load is within the configured limit, and
   * restore them (highest priority first) when capacity allows.
   * Returns true if anything changed.
   */
  manageShedding(ctx: TickCtx): boolean {
    const s = this.s;
    const enabled = ctx.params.loadShedding && !ctx.faults.has('disable_load_shedding');
    const onGen = s.genCapKw > 0 && s.genKw > 0;
    let changed = false;
    if (!onGen) {
      // Off generator: anything shed comes back once its board is on the grid again.
      if (s.shed.length && s.ats.every((a) => a.pos === 'N')) {
        for (const id of s.shed) ctx.log({ kind: 'state', severity: 'ok', subsystem: 'electrical', assetId: id, text: `Load restored: ${this.g.loadById.get(id)!.name}` });
        s.shed = [];
        changed = true;
      }
      return changed;
    }
    if (!enabled) return false;
    const limit = s.genCapKw * ctx.params.gen.loadLimit;
    const candidates = this.cfg.topology.loads
      .filter((l) => l.shedPriority !== undefined && s.origin[l.id] === 'generator' && !s.shed.includes(l.id))
      .sort((a, b) => a.shedPriority! - b.shedPriority!);
    let total = s.genKw;
    for (const l of candidates) {
      if (total <= limit) break;
      s.shed.push(l.id);
      total -= s.loadKw[l.id];
      changed = true;
      ctx.log({ kind: 'state', severity: 'warning', subsystem: 'electrical', assetId: l.id, text: `Load shed: ${l.name} (${l.kw} kW, priority ${l.shedPriority}) to keep generator load within ${Math.round(ctx.params.gen.loadLimit * 100)}%` });
    }
    if (!changed && s.shed.length) {
      // Try to restore the highest-priority shed load if it fits with 5% margin.
      const back = [...s.shed]
        .map((id) => this.g.loadById.get(id)!)
        .sort((a, b) => b.shedPriority! - a.shedPriority!)[0];
      const need = loadDemand(back, ctx.t);
      if (total + need <= limit * 0.95) {
        s.shed = s.shed.filter((id) => id !== back.id);
        changed = true;
        ctx.log({ kind: 'state', severity: 'ok', subsystem: 'electrical', assetId: back.id, text: `Load restored: ${back.name} (generator capacity available)` });
      }
    }
    return changed;
  }

  /** Feeder trips from fault injection. */
  applyFeederFaults(ctx: TickCtx) {
    for (const f of ctx.faults.list()) {
      if (f.kind === 'feeder_trip' && !this.s.tripped.includes(f.target)) {
        this.s.tripped.push(f.target);
        const l = this.g.loadById.get(f.target);
        ctx.alarms.raise({ code: 'FEEDER_TRIP', assetId: f.target, subsystem: 'electrical', severity: 'critical', title: `Feeder breaker tripped: ${l?.name ?? f.target}`, locationId: 'RM-SWG', affectedDepartmentIds: l?.departmentIds }, ctx);
      }
    }
  }

  integrate(ctx: TickCtx) {
    const s = this.s;
    s.energyKwh += (s.gridKw * ctx.dt) / 3600;
    s.genEnergyKwh += (s.genKw * ctx.dt) / 3600;
    for (const n of this.cfg.topology.nodes) if (n.kind === 'bus') s.boardKwh[n.id] = (s.boardKwh[n.id] ?? 0) + ((s.nodeKw[n.id] ?? 0) * ctx.dt) / 3600;
  }

  /** Run one full electrical tick. */
  step(ctx: TickCtx, ctl: ControlBank) {
    this.applyFeederFaults(ctx);
    this.stepIncomers(ctx, ctl);
    this.solve(ctx);
    this.stepAts(ctx, ctl);
    this.stepGens(ctx, ctl);
    this.solve(ctx);
    this.stepUps(ctx);
    this.solve(ctx);
    if (this.manageShedding(ctx)) this.solve(ctx);
    this.integrate(ctx);
  }
}
