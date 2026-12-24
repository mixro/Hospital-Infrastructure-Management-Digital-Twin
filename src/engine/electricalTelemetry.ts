/**
 * Turns electrical model state into telemetry readings and alarms, and derives
 * department power status. Values are generated from the model state, so e.g.
 * generator current follows the loads the generator is actually supplying.
 */
import type { Department, Id, Status, TelemetryPoint } from '@/domain/types';
import type { ElectricalConfig } from '@/seed/electrical';
import type { TickCtx } from './context';
import type { ControlBank } from './controls';
import type { ElectricalModel } from './electrical';
import { manualAlarms } from './subsystems/util';
import type { Telemetry } from './telemetry';

const SQ3 = Math.sqrt(3);

export function registerElectricalPoints(telemetry: Telemetry, cfg: ElectricalConfig, ctl: ControlBank) {
  // The BMS reads electrical equipment through a gateway to the meters, generator panels and UPS cards.
  const tel = {
    define: (assetId: Id, key: string, label: string, unit: string, decimals: number, extra: Partial<TelemetryPoint> = {}) =>
      telemetry.define(assetId, key, label, unit, decimals, { controller: 'GW-ELEC', io: ['energy', 'runtime', 'source', 'transfers', 'starts'].includes(key) ? 'AV' : unit ? 'AI' : 'DI', ...extra }),
  };
  for (const g of cfg.generators) {
    ctl.addOutput(g.id, 'test', 'Test run without load', 'DO');
    tel.define(g.id, 'test', 'Test run command', '', 0, { io: 'DO' });
  }
  for (const id of cfg.atsIds) {
    ctl.addOutput(id, 'test', 'Transfer test with load', 'DO');
    tel.define(id, 'test', 'Transfer test command', '', 0, { io: 'DO' });
  }
  for (const x of cfg.transformers) {
    ctl.addOutput(x.id, 'cb', 'Low voltage breaker closed', 'DO');
    tel.define(x.id, 'cb', 'Breaker close command', '', 0, { io: 'DO' });
    tel.define(x.id, 'cb_fb', 'Breaker closed', '', 0);
  }
  ctl.addOutput(cfg.sections[0], 'coupler', 'Bus coupler closed', 'DO');
  tel.define(cfg.sections[0], 'coupler', 'Bus coupler closed', '', 0);
  const V = cfg.nominalV;
  const vLim = { loLo: V * 0.9, lo: V * 0.95, hi: V * 1.05, hiHi: V * 1.1 };
  const fLim = { loLo: 49, lo: 49.5, hi: 50.5, hiHi: 51 };
  tel.define('GRID', 'available', 'Source availability', '', 0);
  tel.define('GRID', 'v_ll', 'Voltage L-L (LV side)', 'V', 0, { limits: vLim });
  tel.define('GRID', 'v_ln', 'Voltage L-N', 'V', 0);
  tel.define('GRID', 'freq', 'Frequency', 'Hz', 2, { limits: fLim });
  for (const ph of ['a', 'b', 'c']) tel.define('GRID', `i_${ph}`, `Phase ${ph.toUpperCase()} current`, 'A', 0);
  tel.define('GRID', 'kw', 'Active power', 'kW', 0);
  tel.define('GRID', 'kvar', 'Reactive power', 'kvar', 0);
  tel.define('GRID', 'kva', 'Apparent power', 'kVA', 0);
  tel.define('GRID', 'pf', 'Power factor', '', 2);
  tel.define('GRID', 'energy', 'Energy since start', 'kWh', 1);

  for (const t of cfg.transformers) {
    tel.define(t.id, 'v_pri', 'Primary voltage', 'kV', 2);
    tel.define(t.id, 'v_sec', 'Secondary voltage', 'V', 0, { limits: vLim });
    for (const ph of ['a', 'b', 'c']) tel.define(t.id, `i_${ph}`, `Phase ${ph.toUpperCase()} current`, 'A', 0);
    tel.define(t.id, 'loading', 'Loading', '%', 0, { limits: { hi: 85, hiHi: 100 } });
    tel.define(t.id, 'temp', 'Winding temperature', '°C', 0, { limits: { hi: 95, hiHi: 110 } });
    tel.define(t.id, 'trip', 'Trip state', '', 0);
  }
  for (const g of cfg.generators) {
    tel.define(g.id, 'state', 'Run state', '', 0);
    tel.define(g.id, 'v_ll', 'Voltage L-L', 'V', 0);
    tel.define(g.id, 'freq', 'Frequency', 'Hz', 2);
    for (const ph of ['a', 'b', 'c']) tel.define(g.id, `i_${ph}`, `Phase ${ph.toUpperCase()} current`, 'A', 0);
    tel.define(g.id, 'kw', 'Active power', 'kW', 0);
    tel.define(g.id, 'load', 'Loading', '%', 0, { limits: { hi: 90, hiHi: 100 } });
    tel.define(g.id, 'fuel', 'Fuel level', '%', 1, { limits: { lo: 40, loLo: 20 } });
    tel.define(g.id, 'coolant', 'Coolant temperature', '°C', 0, { limits: { hi: 95, hiHi: 105 } });
    tel.define(g.id, 'oil', 'Oil pressure', 'bar', 1);
    tel.define(g.id, 'starts', 'Start attempts', '', 0);
    tel.define(g.id, 'run_h', 'Runtime hours', 'h', 1);
    tel.define(g.id, 'available', 'Availability', '', 0);
  }
  for (const id of cfg.atsIds) {
    tel.define(id, 'normal_avail', 'Normal source', '', 0);
    tel.define(id, 'emerg_avail', 'Emergency source', '', 0);
    tel.define(id, 'position', 'Switch position', '', 0);
    tel.define(id, 'state', 'Transfer state', '', 0);
    tel.define(id, 'transfers', 'Transfers this run', '', 0);
    tel.define(id, 'ftt', 'Failure-to-transfer alarm', '', 0);
  }
  for (const u of cfg.upses) {
    tel.define(u.id, 'mode', 'Mode', '', 0);
    tel.define(u.id, 'v_in', 'Input voltage', 'V', 0);
    tel.define(u.id, 'v_out', 'Output voltage', 'V', 0);
    tel.define(u.id, 'f_in', 'Input frequency', 'Hz', 2);
    tel.define(u.id, 'f_out', 'Output frequency', 'Hz', 2);
    tel.define(u.id, 'load', 'Load', '%', 0, { limits: { hi: 85, hiHi: 100 } });
    tel.define(u.id, 'out_kw', 'Output power', 'kW', 1);
    tel.define(u.id, 'soc', 'Battery charge', '%', 1, { limits: { lo: 50, loLo: 20 } });
    tel.define(u.id, 'runtime', 'Estimated runtime', 'min', 1);
    tel.define(u.id, 'bypass', 'Bypass active', '', 0);
  }
  for (const n of cfg.topology.nodes.filter((n) => n.kind === 'bus')) {
    tel.define(n.id, 'v', 'Bus voltage', 'V', 0, { limits: vLim });
    for (const ph of ['a', 'b', 'c']) tel.define(n.id, `i_${ph}`, `Phase ${ph.toUpperCase()} current`, 'A', 0);
    tel.define(n.id, 'kw', 'Power', 'kW', 0);
    tel.define(n.id, 'energy', 'Energy since start', 'kWh', 1);
    tel.define(n.id, 'source', 'Source path', '', 0);
  }
}

/** Per-board phase imbalance, fixed by configuration so it is repeatable. */
const IMB: Record<string, [number, number, number]> = {};
function imbalance(id: string): [number, number, number] {
  if (!IMB[id]) {
    let h = 0;
    for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const a = ((h % 7) - 3) / 100;
    const b = (((h >> 3) % 7) - 3) / 100;
    IMB[id] = [1 + a, 1 + b, 1 - a - b];
  }
  return IMB[id];
}

function phaseCurrents(kw: number, v: number, pf: number, id: string): [number, number, number] {
  if (v < 50 || kw <= 0) return [0, 0, 0];
  const i = (kw * 1000) / (SQ3 * v * pf);
  const k = imbalance(id);
  return [i * k[0], i * k[1], i * k[2]];
}

export function writeElectrical(m: ElectricalModel, ctx: TickCtx, ctl: ControlBank) {
  const s = m.s;
  const tel = ctx.tel;
  const w = (a: Id, k: string, v: number | string | boolean) => tel.write(a, k, v, ctx.t, ctx.iso, { runId: ctx.runId });
  const V = m.cfg.nominalV;
  const F = m.cfg.nominalHz;
  const pf = 0.92;

  // Grid
  const gv = s.grid ? V + ctx.rng.jitter(3) : 0;
  const gf = s.grid ? F + ctx.rng.jitter(0.03) : 0;
  const gi = phaseCurrents(s.gridKw, gv, pf, 'GRID');
  w('GRID', 'available', s.grid);
  w('GRID', 'v_ll', gv);
  w('GRID', 'v_ln', gv / SQ3);
  w('GRID', 'freq', gf);
  gi.forEach((i, n) => w('GRID', `i_${'abc'[n]}`, i));
  w('GRID', 'kw', s.gridKw);
  w('GRID', 'kva', s.gridKw / pf);
  w('GRID', 'kvar', (s.gridKw / pf) * Math.sin(Math.acos(pf)));
  w('GRID', 'pf', s.grid && s.gridKw > 0 ? pf + ctx.rng.jitter(0.005) : 0);
  w('GRID', 'energy', s.energyKwh);

  for (const t of m.cfg.transformers) {
    const on = !!s.live[t.id];
    const kw = s.nodeKw[t.id] ?? 0;
    const loading = (kw / pf / t.kva) * 100;
    w(t.id, 'v_pri', on ? 11 + ctx.rng.jitter(0.05) : 0);
    w(t.id, 'v_sec', on ? gv : 0);
    phaseCurrents(kw, gv, pf, t.id).forEach((i, n) => w(t.id, `i_${'abc'[n]}`, i));
    w(t.id, 'loading', loading);
    w(t.id, 'temp', (on ? 34 : 30) + loading * 0.42 + ctx.rng.jitter(0.3));
    const trip = s.txTrip.includes(t.id);
    w(t.id, 'trip', trip);
    w(t.id, 'cb_fb', !!s.breakers[t.breakerNodeId]);
    ctx.alarms.set(trip, { code: 'TX_TRIP', assetId: t.id, subsystem: 'electrical', severity: 'critical', title: 'Transformer tripped by its protection', locationId: 'RM-SWG' }, ctx);
  }

  for (const g of s.gens) {
    const spec = m.genSpec(g.id);
    const loadPct = (g.kw / (spec.kva * spec.pf)) * 100;
    w(g.id, 'state', g.st);
    w(g.id, 'v_ll', g.V);
    w(g.id, 'freq', g.f);
    phaseCurrents(g.kw, g.V, 0.85, g.id).forEach((i, n) => w(g.id, `i_${'abc'[n]}`, i));
    w(g.id, 'kw', g.kw);
    w(g.id, 'load', loadPct);
    w(g.id, 'fuel', (g.fuelL / spec.fuelTankL) * 100);
    w(g.id, 'coolant', g.coolantC);
    w(g.id, 'oil', g.oilBar);
    w(g.id, 'starts', g.att);
    w(g.id, 'run_h', g.runH);
    w(g.id, 'available', g.st !== 'FAULT' && g.st !== 'UNAVAILABLE');
    ctx.alarms.set(loadPct > 90 && g.st === 'READY', { code: 'GEN_HIGH_LOAD', assetId: g.id, subsystem: 'electrical', severity: 'warning', title: 'High generator loading (>90%)', locationId: 'RM-GEN' }, ctx);
  }

  for (const a of s.ats) {
    const ps = m.g.parents.get(a.id)!;
    const nIn = ps.find((p) => p.role === 'normal');
    const eIn = ps.find((p) => p.role === 'emergency');
    w(a.id, 'normal_avail', !!nIn && !!s.live[nIn.from]);
    w(a.id, 'emerg_avail', !!eIn && !!s.live[eIn.from]);
    w(a.id, 'position', a.pos === 'N' ? 'Normal' : a.pos === 'E' ? 'Emergency' : 'Neutral');
    w(a.id, 'state', a.st);
    w(a.id, 'transfers', a.transfers);
    w(a.id, 'ftt', a.st === 'FAIL');
  }

  for (const u of s.ups) {
    const outLive = !!s.live[u.id];
    const vin = u.inputLive ? V + ctx.rng.jitter(2) : 0;
    w(u.id, 'mode', u.mode);
    w(u.id, 'v_in', vin);
    w(u.id, 'v_out', outLive ? V + ctx.rng.jitter(0.5) : 0);
    w(u.id, 'f_in', u.inputLive ? F + ctx.rng.jitter(0.03) : 0);
    w(u.id, 'f_out', outLive ? F : 0);
    w(u.id, 'load', u.loadPct);
    w(u.id, 'out_kw', u.outKw);
    w(u.id, 'soc', u.soc);
    w(u.id, 'runtime', Math.min(u.runtimeMin, 600));
    w(u.id, 'bypass', u.mode === 'BYPASS');
    const depts = m.g.loadsBelow.get(u.id)!.flatMap((l) => l.departmentIds);
    ctx.alarms.set(u.mode === 'BATTERY', { code: 'UPS_ON_BATT', assetId: u.id, subsystem: 'electrical', severity: 'warning', title: 'On battery: input supply lost', locationId: 'RM-UPS', affectedDepartmentIds: depts }, ctx);
    ctx.alarms.set(u.mode === 'BATTERY' && u.soc < ctx.params.ups.lowSocPct, { code: 'UPS_LOW_BATT', assetId: u.id, subsystem: 'electrical', severity: 'critical', title: `Battery low (${Math.round(u.soc)}%), about ${Math.max(0, u.runtimeMin).toFixed(1)} min left`, locationId: 'RM-UPS', affectedDepartmentIds: depts }, ctx);
    ctx.alarms.set(u.mode === 'BYPASS', { code: 'UPS_BYPASS', assetId: u.id, subsystem: 'electrical', severity: 'warning', title: `Overload ${Math.round(u.loadPct)}%: on static bypass`, locationId: 'RM-UPS', affectedDepartmentIds: depts }, ctx);
    ctx.alarms.set(u.mode === 'DEPLETED' || u.mode === 'SHUTDOWN', { code: 'UPS_OUTPUT_LOST', assetId: u.id, subsystem: 'electrical', severity: 'critical', title: u.mode === 'SHUTDOWN' ? 'Output shut down on overload' : 'Battery exhausted: critical output lost', locationId: 'RM-UPS', affectedDepartmentIds: depts }, ctx);
  }

  for (const n of m.cfg.topology.nodes.filter((n) => n.kind === 'bus')) {
    const on = !!s.live[n.id];
    const o = s.origin[n.id];
    const bv = !on ? 0 : o === 'generator' ? (s.gens.find((g) => g.closed)?.V ?? V) : V + ctx.rng.jitter(2);
    const kw = s.nodeKw[n.id] ?? 0;
    w(n.id, 'v', bv);
    phaseCurrents(kw, bv, 0.9, n.id).forEach((i, k) => w(n.id, `i_${'abc'[k]}`, i));
    w(n.id, 'kw', kw);
    w(n.id, 'energy', s.boardKwh[n.id] ?? 0);
    w(n.id, 'source', !on ? 'Dead' : o === 'grid' ? 'Grid' : o === 'generator' ? 'Generator' : o === 'ups' ? 'UPS battery' : 'Unknown');
  }

  const testable = [...m.cfg.transformers.map((x) => [x.id, 'cb']), ...m.cfg.generators.map((x) => [x.id, 'test']), ...m.cfg.atsIds.map((x) => [x, 'test'])];
  for (const [id, key] of testable) w(id, key, ctl.out(`${id}.${key}`).cmd > 0);
  manualAlarms(ctx, ctl, 'electrical', [...testable.map(([id]) => id), m.cfg.sections[0]], (id) => (id.startsWith('GEN') ? 'RM-GEN' : 'RM-SWG'));
  const coupled = !!s.breakers[m.cfg.couplerNodeId];
  w(m.cfg.sections[0], 'coupler', coupled);
  ctx.alarms.set(coupled && s.grid, { code: 'ONE_TX', assetId: m.cfg.sections[0], subsystem: 'electrical', severity: 'warning', title: 'Bus coupler closed: one transformer supplies the hospital', locationId: 'RM-SWG' }, ctx);

  // System-level alarms
  ctx.alarms.set(!s.grid, { code: 'GRID_LOSS', assetId: 'GRID', subsystem: 'electrical', severity: 'critical', title: 'National grid supply lost', description: 'Incoming utility supply is unavailable (0 V on all phases).', locationId: 'RM-SWG' }, ctx, 'GRID: supply healthy again, grid-loss alarm cleared');
  const essDead = m.cfg.topology.nodes.filter((n) => n.kind === 'bus' && n.id.startsWith('ESS') && !s.live[n.id]);
  for (const n of m.cfg.topology.nodes.filter((n) => n.kind === 'bus' && n.id.startsWith('ESS'))) {
    const depts = m.g.loadsBelow.get(n.id)!.flatMap((l) => l.departmentIds);
    ctx.alarms.set(essDead.includes(n), { code: 'BUS_DEAD', assetId: n.id, subsystem: 'electrical', severity: 'critical', title: 'Essential bus de-energised', locationId: 'RM-SWG', affectedDepartmentIds: [...new Set(depts)] }, ctx, `${n.id}: essential bus energised again`);
  }
  for (const n of m.cfg.topology.nodes.filter((n) => n.kind === 'bus' && n.id.startsWith('CR'))) {
    const depts = m.g.loadsBelow.get(n.id)!.flatMap((l) => l.departmentIds);
    ctx.alarms.set(!s.live[n.id], { code: 'CRIT_LOSS', assetId: n.id, subsystem: 'electrical', severity: 'critical', title: 'Critical board supply lost', locationId: 'RM-UPS', affectedDepartmentIds: [...new Set(depts)] }, ctx, `${n.id}: critical supply restored`);
  }
  const shedDepts = s.shed.flatMap((id) => m.g.loadById.get(id)!.departmentIds);
  ctx.alarms.set(s.shed.length > 0, { code: 'LOAD_SHED', assetId: 'ESS-DB', subsystem: 'electrical', severity: 'warning', title: `Load shedding active (${s.shed.length} load${s.shed.length === 1 ? '' : 's'} shed)`, locationId: 'RM-SWG', affectedDepartmentIds: [...new Set(shedDepts)] }, ctx, 'ESS-DB: all shed loads restored');
  for (const t of m.cfg.transformers) {
    const ld = ctx.tel.num(`${t.id}.loading`);
    ctx.alarms.set(ld > 85, { code: 'TX_HIGH_LOAD', assetId: t.id, subsystem: 'electrical', severity: 'warning', title: `Transformer loading high (${Math.round(ld)}%)`, locationId: 'RM-SWG' }, ctx);
  }
}

// ---------------------------------------------------------------------------
// Department power status
// ---------------------------------------------------------------------------

export type DeptPowerState = 'grid' | 'generator' | 'ups_battery' | 'partial' | 'no_supply' | 'not_modelled';

export interface DeptPower {
  departmentId: Id;
  state: DeptPowerState;
  status: Status;
  label: string;
  detail: string;
  lostLoads: string[];
  shedLoads: string[];
  totalLoads: number;
}

export function departmentPower(m: ElectricalModel, depts: Department[]): DeptPower[] {
  const s = m.s;
  return depts.map((d) => {
    const loads = m.cfg.topology.loads.filter((l) => l.departmentIds.includes(d.id));
    if (!loads.length)
      return { departmentId: d.id, state: 'not_modelled', status: 'unknown', label: 'Not modelled', detail: 'No electrical loads mapped', lostLoads: [], shedLoads: [], totalLoads: 0 };
    const on = loads.filter((l) => s.loadOn[l.id]);
    const lost = loads.filter((l) => !s.loadOn[l.id]);
    const shed = lost.filter((l) => s.shed.includes(l.id));
    const onBattery = on.some((l) => s.origin[l.id] === 'ups');
    const onGen = on.some((l) => s.origin[l.id] === 'generator');
    const base = { departmentId: d.id, lostLoads: lost.map((l) => l.name), shedLoads: shed.map((l) => l.name), totalLoads: loads.length };
    if (!on.length) {
      const gridOnly = loads.every((l) => l.cls === 'normal');
      return { ...base, state: 'no_supply', status: 'critical', label: 'No supply', detail: gridOnly ? 'Grid-only supply, no backup' : `Lost: ${lost.map((l) => l.name).join(', ')}` };
    }
    if (lost.length)
      return {
        ...base,
        state: 'partial',
        status: d.critical ? 'critical' : 'warning',
        label: onBattery ? 'Partial, on UPS' : 'Partial',
        detail: `${shed.length ? 'Shed' : 'Lost'}: ${lost.map((l) => l.name).join(', ')}`,
      };
    if (onBattery) return { ...base, state: 'ups_battery', status: 'warning', label: 'On UPS battery', detail: 'All loads supported, critical loads on battery' };
    if (onGen) return { ...base, state: 'generator', status: 'normal', label: 'On generator', detail: 'All mapped loads supplied by standby generation' };
    return { ...base, state: 'grid', status: 'normal', label: 'Powered', detail: 'All mapped loads on normal supply' };
  });
}
