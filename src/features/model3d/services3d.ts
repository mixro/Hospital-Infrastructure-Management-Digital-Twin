/**
 * Services of the building as 3D runs: pipes, ducts, cable trays and data lines from the plant rooms, up the
 * risers and along each ceiling to the departments they serve. Positions are schematic. What each run shows
 * (flowing, stopped, faulty, on generator) is read from the live models, so the 3D view and the diagrams agree.
 */
import type { Subsystem } from '@/domain/types';
import type { TwinEngine } from '@/engine/engine';
import { getModel } from '@/engine/subsystems';
import type { ColdModel } from '@/engine/subsystems/cold';
import type { FireModel } from '@/engine/subsystems/fire';
import type { GasModel } from '@/engine/subsystems/gas';
import type { HvacModel } from '@/engine/subsystems/hvac';
import type { LiftModel } from '@/engine/subsystems/lifts';
import type { LightingModel } from '@/engine/subsystems/lighting';
import type { SecurityModel } from '@/engine/subsystems/security';
import type { WaterModel } from '@/engine/subsystems/water';
import { powered } from '@/engine/subsystems/util';
import { FLOORS, WARDS, deptById, floorById } from '@/seed/hospital';
import { CRACS, DOORS, IT_ROOM, SEC_FEED } from '@/seed/services';
import { AHUS, CHILLERS, FIRE_ZONES, GAS_LIMITS, GAS_ZONES, STAIR_FANS, WATER } from '@/seed/subsystemAssets';
import { ROOF_LEVEL, placementById } from './layout3d';

export type ServiceId = 'cooling' | 'air' | 'power' | 'water' | 'gas' | 'fire' | 'lifts' | 'data' | 'lighting' | 'cold';

/** Models read once per update and shared by every run. */
export interface LiveCtx {
  t: TwinEngine;
  hvac: HvacModel['s'];
  water: WaterModel['s'];
  gas: GasModel['s'];
  fire: FireModel;
  lifts: LiftModel;
  light: LightingModel;
  sec: SecurityModel;
  cold: ColdModel;
}
export function liveCtx(t: TwinEngine): LiveCtx {
  const m = t.subsystems;
  return {
    t,
    hvac: getModel<HvacModel>(m, 'hvac').s,
    water: getModel<WaterModel>(m, 'water').s,
    gas: getModel<GasModel>(m, 'medical_gas').s,
    fire: getModel<FireModel>(m, 'fire'),
    lifts: getModel<LiftModel>(m, 'lifts'),
    light: getModel<LightingModel>(m, 'lighting'),
    sec: getModel<SecurityModel>(m, 'security'),
    cold: getModel<ColdModel>(m, 'cold'),
  };
}

export const SERVICES: { id: ServiceId; label: string; route: string; color: string; subsystems: Subsystem[] }[] = [
  { id: 'cooling', label: 'Chilled water', route: '/hvac', color: '#38bdf8', subsystems: ['hvac'] },
  { id: 'air', label: 'Air ducts', route: '/hvac', color: '#a5c8d8', subsystems: ['hvac'] },
  { id: 'power', label: 'Electricity', route: '/electrical', color: '#6fbf8b', subsystems: ['electrical', 'energy'] },
  { id: 'water', label: 'Water', route: '/water', color: '#4f8fe0', subsystems: ['water'] },
  { id: 'gas', label: 'Medical gas', route: '/medical-gas', color: '#e8eef4', subsystems: ['medical_gas'] },
  { id: 'fire', label: 'Fire', route: '/fire', color: '#b0627a', subsystems: ['fire'] },
  { id: 'lifts', label: 'Lifts', route: '/lifts', color: '#cbd5e1', subsystems: ['lifts'] },
  { id: 'data', label: 'Security & nurse call', route: '/security', color: '#94b8d0', subsystems: ['security'] },
  { id: 'lighting', label: 'Lighting', route: '/lighting', color: '#fde9a8', subsystems: ['lighting'] },
  { id: 'cold', label: 'Cold & IT room', route: '/cold', color: '#7dd3fc', subsystems: ['cold'] },
];
export const serviceById = new Map(SERVICES.map((s) => [s.id, s]));

/** Equipment drawn with a service. HVAC is one subsystem but two services: water plant and air. */
export function inService(id: ServiceId, assetId: string, subsystem: Subsystem): boolean {
  if (id === 'cooling') return subsystem === 'hvac' || CRACS.includes(assetId);
  if (id === 'air') return assetId.startsWith('AHU-') || assetId.startsWith('SD-');
  return serviceById.get(id)!.subsystems.includes(subsystem);
}

// ---------------------------------------------------------------- Runs
/** A corner of a run: plate x and z, floor level, height above that floor in world units. */
export type Pt = [x: number, z: number, level: number, h: number];
export type RunState = 'ok' | 'off' | 'warn' | 'crit';
export interface RunLive {
  /** 0 is standing still, 1 is design flow. */
  flow: number;
  state: RunState;
  text: string;
  color?: string;
}
export interface Run {
  id: string;
  service: ServiceId;
  name: string;
  what: string;
  kind: 'pipe' | 'duct' | 'cable';
  /** Radius in world units; ducts are twice as wide as high. */
  r: number;
  color: string;
  /** One or more polylines in flow direction, so a run can branch. */
  paths: Pt[][];
  live: (c: LiveCtx) => RunLive;
}

/** Builds a polyline that turns at right angles. */
class Path {
  pts: Pt[];
  constructor(p: Pt) {
    this.pts = [p];
  }
  private add(i: number, v: number) {
    const last = this.pts[this.pts.length - 1];
    if (Math.abs(last[i] - v) < 1e-6) return this;
    const p = [...last] as Pt;
    p[i] = v;
    this.pts.push(p);
    return this;
  }
  x(v: number) {
    return this.add(0, v);
  }
  z(v: number) {
    return this.add(1, v);
  }
  h(v: number) {
    return this.add(3, v);
  }
  /** Straight up or down to height h on another floor. */
  l(level: number, h: number) {
    const last = this.pts[this.pts.length - 1];
    if (last[2] !== level || last[3] !== h) this.pts.push([last[0], last[1], level, h]);
    return this;
  }
  /** To an asset: along x, then z, then down to it. */
  to(id: string, h = 0.12) {
    const p = placementById.get(id)!;
    return this.x(p.x).z(p.z).h(h);
  }
}
const at = (x: number, z: number, l: number, h: number) => new Path([x, z, l, h]);
const from = (id: string, h = 0.12) => {
  const p = placementById.get(id)!;
  return at(p.x, p.z, p.level, h);
};
const levelOf = (floorId: string) => floorById.get(floorId)!.level;
const mid = (d: { plate: { x: number; w: number } }) => d.plate.x + d.plate.w / 2;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export const RISER = {
  chwS: { x: 33.6, z: 24.6 },
  chwR: { x: 35, z: 24.6 },
  cwS: { x: 36.6, z: 23 },
  cwR: { x: 38, z: 23 },
  gas: { x: 40, z: 24.6 },
  power: { x: 66.4, z: 24.6 },
  data: { x: 73, z: 24.6 },
  waterUp: { x: 86.2, z: 34.4 },
  waterDown: { x: 87.6, z: 34.4 },
  hotS: { x: 89, z: 34.4 },
  hotR: { x: 90.2, z: 34.4 },
  drain: { x: 91.6, z: 34.4 },
  sprinkler: { x: 9.4, z: 34.6 },
  detection: { x: 13, z: 34.6 },
};

const RUNS_: Run[] = [];
const run = (r: Omit<Run, 'paths'> & { paths: Path[] }) => RUNS_.push({ ...r, paths: r.paths.map((p) => p.pts).filter((p) => p.length > 1) });
const flowText = (on: boolean, text: string, off = 'stopped') => (on ? text : off);

// ---- Chilled and condenser water
const CHW_S = '#38bdf8';
const CHW_R = '#7f8fe6';
const CW_S = '#2fb7a3';
const CW_R = '#7ec9a0';
const chwText = (c: LiveCtx) => flowText(c.hvac.chwFlow > 0.5, `${c.hvac.chwsC.toFixed(1)} °C out, ${c.hvac.chwrC.toFixed(1)} °C back, ${c.hvac.chwFlow.toFixed(0)} L/s`, `no flow, water at ${c.hvac.chwsC.toFixed(1)} °C`);
const chw = (c: LiveCtx): RunLive => ({ flow: clamp01(c.hvac.chwFlow / 56), state: c.hvac.chwFlow <= 0.5 ? 'off' : c.hvac.chwsC > 10 ? 'warn' : 'ok', text: chwText(c) });
const cw = (c: LiveCtx): RunLive => ({
  flow: clamp01(c.hvac.cwFlow / 60),
  state: c.hvac.cwFlow > 0.5 ? 'ok' : 'off',
  text: flowText(c.hvac.cwFlow > 0.5, `${c.hvac.cwrC.toFixed(1)} °C up to the towers, ${c.hvac.cwsC.toFixed(1)} °C back`, 'no flow'),
});
CHILLERS.forEach((k, i) => {
  const s = (c: LiveCtx): RunLive => {
    const ch = c.hvac.chillers[i];
    return { flow: ch.running ? clamp01(c.hvac.chwFlow / 56) : 0, state: ch.mode === 'TRIPPED' ? 'crit' : ch.running ? 'ok' : 'off', text: flowText(ch.running, `${ch.chwSupplyC.toFixed(1)} °C from ${k.id}, ${Math.round(ch.loadPct)}% load`, `${k.id} ${ch.mode.toLowerCase().replace('_', ' ')}`) };
  };
  run({ id: `chw-${k.id}`, service: 'cooling', name: `Cold outlet of ${k.id}`, what: 'Water cooled by the chiller.', kind: 'pipe', r: 0.032, color: CHW_S, paths: [from(k.id, 0.2).x(12.5).z(39.8)], live: s });
});
['CHWP-1', 'CHWP-2', 'CHWP-3'].forEach((id, i) =>
    run({
      id: `chw-${id}`, service: 'cooling', name: `Chilled water through ${id}`, what: 'Two pumps run and one waits.', kind: 'pipe', r: 0.028, color: CHW_S,
      paths: [at(12.5, 39.8, -1, 0.2).x(placementById.get(id)!.x).z(37.5).h(0.42)],
      live: (c) => ({ flow: c.hvac.pumps[i].running ? c.hvac.pumps[i].speedPct / 100 : 0, state: c.hvac.pumps[i].failed ? 'crit' : c.hvac.pumps[i].running ? 'ok' : 'off', text: c.hvac.pumps[i].failed ? 'pump failed' : flowText(c.hvac.pumps[i].running, `${Math.round(c.hvac.pumps[i].speedPct)}% speed`, 'standby') }),
    }),
  );
run({ id: 'chw-supply', service: 'cooling', name: 'Chilled water supply riser', what: 'Carries cold water from the plant to the air handling units.', kind: 'pipe', r: 0.045, color: CHW_S, paths: [at(16, 37.5, -1, 0.42).x(RISER.chwS.x).z(RISER.chwS.z).l(4, 0.42)], live: chw });
run({ id: 'chw-return', service: 'cooling', name: 'Chilled water return riser', what: 'Brings the water back after it has taken heat from the air.', kind: 'pipe', r: 0.045, color: CHW_R, paths: [at(RISER.chwR.x, RISER.chwR.z, 4, 0.5).l(-1, 0.5).z(36).x(6.5).z(38).h(0.2), at(6.5, 38, -1, 0.5).z(42.5).h(0.2)], live: chw });
AHUS.forEach((a, i) => {
  const p = placementById.get(a.id)!;
  const live = (c: LiveCtx): RunLive => {
    const s = c.hvac.ahus[i];
    const q = c.hvac.chwFlow > 0.5 ? s.clgPct / 100 : 0;
    return { flow: q, state: q > 0.01 ? 'ok' : 'off', text: q > 0.01 ? `cooling valve ${Math.round(s.clgPct)}% open, ${Math.round(s.coilKw)} kW` : c.hvac.chwFlow > 0.5 ? 'cooling valve closed' : 'no chilled water' };
  };
  run({ id: `chw-s-${a.id}`, service: 'cooling', name: `Chilled water to ${a.id}`, what: 'The cooling valve decides how much passes.', kind: 'pipe', r: 0.024, color: CHW_S, paths: [at(RISER.chwS.x, RISER.chwS.z, p.level, 0.42).z(9.6).x(p.x - 0.6).z(6).h(0.16)], live });
  run({ id: `chw-r-${a.id}`, service: 'cooling', name: `Return from ${a.id}`, what: 'Warmer after the cooling coil.', kind: 'pipe', r: 0.024, color: CHW_R, paths: [at(p.x + 0.8, 6, p.level, 0.16).h(0.5).z(8.4).x(RISER.chwR.x).z(RISER.chwR.z)], live });
});
{
  const live = (c: LiveCtx): RunLive => ({ flow: c.hvac.chwFlow > 0.5 ? c.cold.room.valvePct / 100 : 0, state: c.hvac.chwFlow > 0.5 ? 'ok' : 'off', text: `server room valve ${Math.round(c.cold.room.valvePct)}% open` });
  run({ id: 'chw-s-ITR', service: 'cooling', name: 'Chilled water to the IT server room', what: 'Servers make heat day and night.', kind: 'pipe', r: 0.02, color: CHW_S, paths: [at(RISER.chwS.x, RISER.chwS.z, 4, 0.42).z(17).to('CRAC-1'), at(89.5, 17, 4, 0.42).to('CRAC-2')], live });
  run({ id: 'chw-r-ITR', service: 'cooling', name: 'Return from the IT server room', what: 'Warmer after the room coolers.', kind: 'pipe', r: 0.02, color: CHW_R, paths: [from('CRAC-2').h(0.5).z(18.4).x(RISER.chwR.x).z(RISER.chwR.z)], live });
}
['CWP-1', 'CWP-2', 'CWP-3'].forEach((id, i) =>
  run({ id: `cw-${id}`, service: 'cooling', name: `Condenser water through ${id}`, what: 'Carries the heat of the chillers away.', kind: 'pipe', r: 0.028, color: CW_R, paths: [at(12.5, 41.2, -1, 0.3).x(placementById.get(id)!.x).z(42.5).h(0.55)], live: (c) => ({ flow: c.hvac.cwPumps[i].running ? 0.8 : 0, state: c.hvac.cwPumps[i].failed ? 'crit' : c.hvac.cwPumps[i].running ? 'ok' : 'off', text: c.hvac.cwPumps[i].failed ? 'pump failed' : flowText(c.hvac.cwPumps[i].running, 'running', 'standby') }) }),
);
run({ id: 'cw-up', service: 'cooling', name: 'Warm condenser water to the roof', what: 'Heat from the whole building goes up to the cooling towers.', kind: 'pipe', r: 0.045, color: CW_R, paths: [at(16, 42.5, -1, 0.55).x(RISER.cwR.x).z(RISER.cwR.z).l(ROOF_LEVEL, 0.1).z(18.5).x(74).z(16).h(0.2), at(74, 18.5, ROOF_LEVEL, 0.1).x(86.5).z(16).h(0.2)], live: cw });
run({ id: 'cw-down', service: 'cooling', name: 'Cooled condenser water from the roof', what: 'Returns to the chillers about 5 °C cooler.', kind: 'pipe', r: 0.045, color: CW_S, paths: [at(88, 16, ROOF_LEVEL, 0.1).z(20.5).x(RISER.cwS.x).z(RISER.cwS.z).l(-1, 0.62).z(44.4).x(9).z(42.5).h(0.2), at(75.6, 16, ROOF_LEVEL, 0.1).z(20.5)], live: cw });

// ---- Air ducts
const SUPPLY = '#8ec9e6';
const EXTRACT = '#b9a99a';
const FRESH = '#a9d6b5';
AHUS.forEach((a, i) => {
  const p = placementById.get(a.id)!;
  const byFloor = new Map<number, { x0: number; x1: number }>();
  for (const id of a.zone.departmentIds) {
    const d = deptById.get(id)!;
    const l = levelOf(d.floorId);
    const e = byFloor.get(l) ?? { x0: 100, x1: 0 };
    byFloor.set(l, { x0: Math.min(e.x0, d.plate.x), x1: Math.max(e.x1, d.plate.x + d.plate.w) });
  }
  const supply: Path[] = [];
  const extract: Path[] = [];
  for (const [l, e] of byFloor) {
    for (const z of [17, 46]) {
      supply.push(at(p.x + 1.8, 5, p.level, 0.25).l(l, 0.62).z(z).x(e.x1 - 3));
      extract.push(at(e.x1 - 4, z + 5, l, 0.5).x(p.x - 1.8).z(5).l(p.level, 0.25));
      if (e.x0 < p.x - 8) {
        supply.push(at(p.x + 1.8, z, l, 0.62).x(e.x0 + 3));
        extract.push(at(e.x0 + 4, z + 5, l, 0.5).x(p.x - 1.8));
      }
    }
  }
  const state = (c: LiveCtx) => {
    const s = c.hvac.ahus[i];
    return { s, state: (s.fireStop ? 'warn' : s.running ? 'ok' : 'off') as RunState, why: s.fireStop ? 'stopped by the fire panel' : s.scheduledOff ? 'off by time program' : 'stopped' };
  };
  run({ id: `sup-${a.id}`, service: 'air', name: `Supply air, ${a.zone.name}`, what: `Clean, cooled air from ${a.id} to the rooms.`, kind: 'duct', r: 0.05, color: SUPPLY, paths: supply, live: (c) => { const k = state(c); return { flow: k.s.running ? k.s.flow / a.flow : 0, state: k.state, text: flowText(k.s.running, `${k.s.flow.toFixed(1)} m³/s at ${k.s.supplyC.toFixed(1)} °C, room ${k.s.roomC.toFixed(1)} °C`, k.why) }; } });
  run({ id: `ext-${a.id}`, service: 'air', name: `Extract air, ${a.zone.name}`, what: 'Used air drawn back from the rooms.', kind: 'duct', r: 0.042, color: EXTRACT, paths: extract, live: (c) => { const k = state(c); return { flow: k.s.running ? k.s.extractPct / 100 : 0, state: k.state, text: flowText(k.s.running, `extract fan ${Math.round(k.s.extractPct)}%, ${k.s.returnC.toFixed(1)} °C`, k.why) }; } });
  run({ id: `oa-${a.id}`, service: 'air', name: `Fresh air intake of ${a.id}`, what: 'Outdoor air mixed with return air, or used alone in theatres.', kind: 'duct', r: 0.05, color: FRESH, paths: [at(p.x, -3, p.level, 0.3).z(4.4)], live: (c) => { const k = state(c); return { flow: k.s.running ? k.s.oaPct / 100 : 0, state: k.state, text: flowText(k.s.running, `${Math.round(k.s.oaPct)}% outdoor air at ${c.hvac.ambientC.toFixed(1)} °C`, k.why) }; } });
});

// ---- Electricity
const GRID = '#6fbf8b';
const GEN = '#5b9dff';
const node = (id: string, full: number) => (c: LiveCtx): RunLive => {
  const e = c.t.elec.s;
  const live = e.live[id] ?? false;
  const o = e.origin[id];
  const kw = e.nodeKw[id] ?? 0;
  return { flow: live ? 0.12 + 0.88 * clamp01(kw / full) : 0, state: live ? (o === 'ups' ? 'warn' : 'ok') : 'off', color: o === 'generator' ? GEN : GRID, text: live ? `${Math.round(kw)} kW from ${o === 'ups' ? 'the battery' : o === 'generator' ? 'the generators' : 'the grid'}` : 'no supply' };
};
const wire = (a: string, b: string, live: Run['live'], name: string, what: string, h = 0.4, r = 0.02) => run({ id: `w-${a}-${b}`, service: 'power', name, what, kind: 'cable', r, color: GRID, paths: [from(a, 0.24).h(h).to(b, 0.24)], live });
wire('GRID', 'TX-1', node('TX-1', 900), 'Grid supply to transformer 1', 'High voltage from the national grid.');
wire('GRID', 'TX-2', node('TX-2', 900), 'Grid supply to transformer 2', 'High voltage from the national grid.', 0.45);
wire('TX-1', 'MLVS-A', node('MLVS-A', 900), 'Transformer 1 to switchboard A', 'Low voltage, 400 V.');
wire('TX-2', 'MLVS-B', node('MLVS-B', 600), 'Transformer 2 to switchboard B', 'Low voltage, 400 V.', 0.45);
wire('MLVS-A', 'NE-DB', node('NE-DB', 900), 'Switchboard A to the non-essential board', 'Supplies that may stop when the grid fails.');
wire('MLVS-B', 'ATS-1', (c) => { const n = node('MLVS-B', 600)(c); const on = c.t.elec.s.ats[0].pos === 'N'; return on ? n : { ...n, flow: 0, state: 'off', text: 'transfer switch is not on the grid side' }; }, 'Grid side of the transfer switch', 'Normal supply for essential loads.', 0.45);
for (const [i, g] of ['GEN-1', 'GEN-2'].entries())
  wire(g, 'GEN-BUS', (c) => { const s = c.t.elec.s.gens[i]; return { flow: s.kw > 1 ? clamp01(s.kw / 400) : 0, state: s.closed ? 'ok' : 'off', color: GEN, text: s.closed ? `${Math.round(s.kw)} kW` : 'standing by' }; }, `Output of ${g}`, 'Diesel generator, starts by itself when the grid fails.', 0.45);
wire('GEN-BUS', 'ATS-1', (c) => { const on = c.t.elec.s.ats[0].pos === 'E'; const kw = c.t.elec.s.genKw; return { flow: on ? clamp01(kw / 500) : 0, state: on ? 'ok' : 'off', color: GEN, text: on ? `${Math.round(kw)} kW from the generators` : 'ready, not in use' }; }, 'Generator side of the transfer switch', 'Takes over essential loads within seconds.', 0.5);
wire('ATS-1', 'ESS-DB', node('ESS-DB', 500), 'Transfer switch to the essential board', 'Supplies that must come back within seconds.');
wire('ESS-DB', 'UPS-1', node('UPS-1', 100), 'Essential board to UPS-1', 'Charges the batteries.', 0.5);
wire('ESS-DB', 'UPS-2', node('UPS-2', 100), 'Essential board to UPS-2', 'Charges the batteries.', 0.55);
wire('UPS-1', 'CR-DB-1', node('CR-DB-1', 60), 'UPS-1 to critical board 1', 'Supply without any break for intensive care, emergency and newborns.');
wire('UPS-2', 'CR-DB-2', node('CR-DB-2', 60), 'UPS-2 to critical board 2', 'Supply without any break for theatres and IT.');
const BOARDS: { id: string; name: string; full: number; top: number }[] = [
  { id: 'NE-DB', name: 'Non-essential', full: 900, top: 4 },
  { id: 'ESS-DB', name: 'Essential', full: 500, top: ROOF_LEVEL },
  { id: 'CR-DB-1', name: 'Critical 1', full: 60, top: 3 },
  { id: 'CR-DB-2', name: 'Critical 2', full: 60, top: 4 },
];
BOARDS.forEach((b, i) => {
  const x = RISER.power.x + i * 1.3;
  run({ id: `riser-${b.id}`, service: 'power', name: `${b.name} riser`, what: `Cables from ${b.id} to every floor.`, kind: 'cable', r: 0.034, color: GRID, paths: [from(b.id, 0.24).h(0.6 + i * 0.04).z(18.5 + i).x(x).z(RISER.power.z).l(b.top, b.top === ROOF_LEVEL ? 0.1 : 0.7)], live: node(b.id, b.full) });
});
/** Plant loads end at a machine; the others end above their department. */
const PLANT_LOAD: Record<string, string> = { 'LD-MGAS': 'AC-2', 'LD-FIRE': 'FP-1', 'LD-WTR-ESS': 'BP-1', 'LD-LIFT-ESS': 'LGC-1', 'LD-CHL-N': 'CH-1', 'LD-HWS-N': 'CAL-1' };
/** One run per electrical load, from its board's riser. Built from the live topology, so it follows configuration. */
export function loadRuns(t: TwinEngine): Run[] {
  const { loads, links } = t.elec.cfg.topology;
  return loads.flatMap((ld): Run[] => {
    const board = links.find((l) => l.to === ld.id)?.from ?? '';
    const i = BOARDS.findIndex((b) => b.id === board);
    if (i < 0) return [];
    const x = RISER.power.x + i * 1.3;
    const target = PLANT_LOAD[ld.id];
    const paths = target
      ? [at(x, RISER.power.z, placementById.get(target)!.level, 0.72).z(28 + i * 0.5).to(target, 0.2)]
      : ld.departmentIds.flatMap((id) => {
          const d = deptById.get(id);
          return d ? [at(x, RISER.power.z, levelOf(d.floorId), 0.72).z(28 + i * 0.5).x(mid(d) + (i - 1.5) * 1.6).z(40).h(0.45), at(mid(d) + (i - 1.5) * 1.6, 28 + i * 0.5, levelOf(d.floorId), 0.72).z(12).h(0.45)] : [];
        });
    return [
      {
        id: `load-${ld.id}`, service: 'power', name: ld.name, what: `Fed by ${board}.`, kind: 'cable', r: 0.016, color: GRID, paths: paths.map((p) => p.pts),
        live: (c) => {
          const e = c.t.elec.s;
          const on = e.loadOn[ld.id];
          return { flow: on ? 0.15 + 0.7 * clamp01((e.loadKw[ld.id] ?? 0) / ld.kw) : 0, state: on ? 'ok' : 'off', color: e.origin[board] === 'generator' ? GEN : GRID, text: on ? `${Math.round(e.loadKw[ld.id] ?? 0)} kW` : e.shed.includes(ld.id) ? 'switched off to protect the generators' : 'no supply' };
        },
      },
    ];
  });
}

// ---- Water
const COLD = '#4f8fe0';
const HOT = '#d98873';
const HOT_R = '#b9826f';
const DRAIN = '#8a8f78';
const pumpFlow = (g: { items: { running: boolean; failed: boolean }[] }) => g.items.some((p) => p.running);
run({ id: 'w-main', service: 'water', name: 'Town water inlet', what: 'Arrives from the street through the meter.', kind: 'pipe', r: 0.036, color: COLD, paths: [at(-4, 50, -1, 0.05).x(12.5).z(51).h(0.3)], live: (c) => ({ flow: clamp01(c.water.mainsFlow / 45), state: !c.water.mainsAvail ? 'crit' : c.water.mainsFlow > 0.1 ? 'ok' : 'off', text: !c.water.mainsAvail ? 'no water from the street' : `${c.water.mainsFlow.toFixed(1)} m³/h, tank ${Math.round(c.water.tanks[0].levelPct)}%` }) });
run({ id: 'w-rise', service: 'water', name: 'Rising main to the roof tank', what: 'A transfer pump lifts treated water to the roof.', kind: 'pipe', r: 0.036, color: COLD, paths: [at(14, 53.4, -1, 0.05).x(18).z(50).x(35).z(47.8).h(0.55).x(RISER.waterUp.x).z(RISER.waterUp.z).l(ROOF_LEVEL, 0.12).z(43).x(43).z(46).h(0.5)], live: (c) => ({ flow: pumpFlow(c.water.transfer) ? 0.8 : 0, state: pumpFlow(c.water.transfer) ? 'ok' : 'off', text: flowText(pumpFlow(c.water.transfer), `filling the roof tank, ${Math.round(c.water.tanks[1].levelPct)}%`, `roof tank ${Math.round(c.water.tanks[1].levelPct)}%, pump resting`) }) });
const cold = (c: LiveCtx): RunLive => ({ flow: clamp01(c.water.demandM3h / 26), state: c.water.headerBar < 1 ? 'crit' : 'ok', text: `${c.water.headerBar.toFixed(1)} bar at the pumps, ${c.water.demandM3h.toFixed(1)} m³/h` });
run({ id: 'w-boost', service: 'water', name: 'Cold water down riser', what: 'Booster pumps on the roof feed every floor from above.', kind: 'pipe', r: 0.04, color: COLD, paths: [from('TK-2', 0.1).x(47).z(45).x(54).z(41.6).x(RISER.waterDown.x).z(RISER.waterDown.z).l(-1, 0.5), at(47, 46, ROOF_LEVEL, 0.1).z(48).x(54).z(45)], live: cold });
run({ id: 'w-cal', service: 'water', name: 'Cold feed to the hot water tanks', what: 'Replaces the hot water that is used.', kind: 'pipe', r: 0.026, color: COLD, paths: [at(RISER.waterDown.x, RISER.waterDown.z, -1, 0.5).z(46.6).to('CAL-2', 0.1), at(57, 46.6, -1, 0.5).to('CAL-1', 0.1)], live: (c) => ({ flow: clamp01(c.water.hotM3h / 6), state: 'ok', text: `${c.water.hotM3h.toFixed(1)} m³/h` }) });
WATER.zones.forEach((z, i) => {
  const l = levelOf(z.floorId);
  const depts = [...deptById.values()].filter((d) => d.floorId === z.floorId && d.id !== 'PLT');
  const x0 = Math.min(...depts.map((d) => mid(d)));
  const spur = (off: number, zc: number) => depts.map((d) => at(mid(d) + off, zc, l, 0.4).z(40).h(0.2));
  const live = (c: LiveCtx): RunLive => {
    const s = c.water.zones[i];
    return { flow: clamp01(s.flowM3h / (26 * z.share)), state: s.leak || s.pressureBar < 1 ? 'crit' : 'ok', text: `${s.pressureBar.toFixed(1)} bar, ${s.flowM3h.toFixed(1)} m³/h${s.leak ? ', leaking' : ''}` };
  };
  run({ id: `w-${z.id}`, service: 'water', name: `Cold water, ${z.name.toLowerCase()}`, what: 'To basins, showers and toilets.', kind: 'pipe', r: 0.02, color: COLD, paths: [at(RISER.waterDown.x, RISER.waterDown.z, l, 0.4).z(31.6).x(x0), ...spur(0, 31.6)], live });
  run({ id: `h-${z.id}`, service: 'water', name: `Hot water, ${z.name.toLowerCase()}`, what: 'Kept above 50 °C at every tap so that Legionella cannot grow.', kind: 'pipe', r: 0.018, color: HOT, paths: [at(RISER.hotS.x, RISER.hotS.z, l, 0.4).z(32.4).x(x0 + 1.4), ...spur(1.4, 32.4)], live: (c) => ({ flow: clamp01(c.water.zones[i].flowM3h / (26 * z.share)), state: c.water.hotFlowC < 55 ? 'warn' : 'ok', text: `${c.water.hotFlowC.toFixed(1)} °C leaving the tanks` }) });
});
run({ id: 'h-rise', service: 'water', name: 'Hot water riser', what: 'Leaves the storage tanks at about 60 °C.', kind: 'pipe', r: 0.032, color: HOT, paths: [from('CAL-1', 0.3).h(0.62).z(45.6).x(RISER.hotS.x).z(RISER.hotS.z).l(4, 0.4), at(57, 50, -1, 0.3).h(0.62).z(45.6)], live: (c) => ({ flow: 0.2 + 0.8 * clamp01(c.water.hotM3h / 6), state: c.water.hotFlowC < 55 ? 'warn' : 'ok', text: `${c.water.hotFlowC.toFixed(1)} °C` }) });
run({ id: 'h-back', service: 'water', name: 'Hot water return', what: 'Water keeps moving so that the far taps stay hot.', kind: 'pipe', r: 0.024, color: HOT_R, paths: [at(RISER.hotR.x, RISER.hotR.z, 4, 0.36).l(-1, 0.55).z(48).x(61).z(50).h(0.15), at(64, 48, -1, 0.55).z(50).h(0.15)], live: (c) => ({ flow: pumpFlow(c.water.hotReturn) ? 0.5 : 0, state: !pumpFlow(c.water.hotReturn) ? 'crit' : c.water.hotReturnC < 50 ? 'warn' : 'ok', text: `${c.water.hotReturnC.toFixed(1)} °C coming back${pumpFlow(c.water.hotReturn) ? '' : ', return pump stopped'}` }) });
run({ id: 'drain', service: 'water', name: 'Waste water stack', what: 'Falls by gravity to the pit at the lowest floor.', kind: 'pipe', r: 0.04, color: DRAIN, paths: [at(RISER.drain.x, RISER.drain.z, 4, 0.05).l(-1, 0.1).z(57.4).x(56).z(56)], live: (c) => ({ flow: clamp01(c.water.sumpInM3h / 25), state: 'ok', text: `pit ${Math.round(c.water.sumpPct)}% full` }) });
run({ id: 'sewer', service: 'water', name: 'Pumped waste to the street sewer', what: 'The plant level lies below the sewer, so pumps lift the waste out.', kind: 'pipe', r: 0.036, color: DRAIN, paths: [from('SP-1', 0.12).h(0.45).z(58.6).x(104)], live: (c) => ({ flow: c.water.sumpPumping > 0 ? 0.9 : 0, state: c.water.sumpPct > 85 ? 'crit' : c.water.sumpPumping > 0 ? 'ok' : 'off', text: c.water.sumpPumping > 0 ? 'pumping out' : 'waiting for the pit to fill' }) });

// ---- Medical gas
const GASES = [
  { key: 'O2' as const, name: 'Oxygen', color: '#f1f5f9', dz: 0 },
  { key: 'AIR' as const, name: 'Medical air', color: '#8e9aa8', dz: 0.8 },
  { key: 'VAC' as const, name: 'Vacuum', color: '#cdbf5e', dz: 1.6 },
  { key: 'N2O' as const, name: 'Nitrous oxide', color: '#3f73c4', dz: 2.4 },
];
run({ id: 'g-vie', service: 'gas', name: 'Oxygen from the liquid tank', what: 'Liquid at minus 183 °C turns to gas and passes the control panel.', kind: 'pipe', r: 0.024, color: '#f1f5f9', paths: [from('O2-VIE', 0.3).h(0.45).to('O2-MAN', 0.15)], live: (c) => ({ flow: c.gas.source === 'VIE' ? clamp01(c.gas.o2FlowLmin / 900) : 0, state: c.gas.source === 'VIE' ? 'ok' : 'warn', text: c.gas.source === 'VIE' ? `${Math.round(c.gas.o2FlowLmin)} L/min, tank ${Math.round(c.gas.vieLevelPct)}%` : 'not in use, cylinders are feeding' }) });
for (const [i, id] of ['AC-1', 'AC-2', 'AC-3'].entries())
  run({ id: `g-${id}`, service: 'gas', name: `Air from ${id}`, what: 'Compressed, dried and filtered.', kind: 'pipe', r: 0.02, color: '#8e9aa8', paths: [from(id, 0.2).h(0.42).z(39.4).x(40.5).z(40.3).h(0.15)], live: (c) => { const m = c.gas.compressors.items[i]; return { flow: m.running ? 0.8 : 0, state: m.failed ? 'crit' : m.running ? 'ok' : 'off', text: m.failed ? 'compressor failed' : flowText(m.running, `filling the receiver, ${c.gas.airReceiverBar.toFixed(1)} bar`, 'waiting') }; } });
for (const [i, id] of ['VP-1', 'VP-2', 'VP-3'].entries())
  run({ id: `g-${id}`, service: 'gas', name: `Suction of ${id}`, what: 'Keeps the vacuum vessel empty.', kind: 'pipe', r: 0.02, color: '#cdbf5e', paths: [at(40, 43, -1, 0.2).h(0.46).z(44.3).x(placementById.get(id)!.x).z(42.5).h(0.2)], live: (c) => { const m = c.gas.vacPumps.items[i]; return { flow: m.running ? 0.8 : 0, state: m.failed ? 'crit' : m.running ? 'ok' : 'off', text: m.failed ? 'pump failed' : flowText(m.running, `${Math.round(c.gas.vacReserveKpa)} kPa vacuum`, 'waiting') }; } });
const SOURCE = { O2: 'O2-MAN', AIR: 'AIR-MAN', VAC: 'VAC-1', N2O: 'N2O-MAN' };
const gasOk = (c: LiveCtx, g: (typeof GASES)[number]['key']) => (g === 'VAC' ? c.gas.vacReserveKpa > 30 : g === 'AIR' ? c.gas.airReceiverBar > 4.5 || c.gas.airReserveOn : true);
for (const g of GASES) {
  const x = RISER.gas.x + g.dz;
  const up = from(SOURCE[g.key], 0.2).h(0.54 + g.dz / 40).z(34).x(x).z(RISER.gas.z).l(g.key === 'N2O' ? 2 : 4, 0.56);
  run({ id: `gr-${g.key}`, service: 'gas', name: `${g.name} riser`, what: g.key === 'VAC' ? 'Suction from every ward down to the pumps.' : 'From the plant room to every clinical floor.', kind: 'pipe', r: 0.026, color: g.color, paths: [g.key === 'VAC' ? Object.assign(up, { pts: up.pts.reverse() }) : up], live: (c) => ({ flow: gasOk(c, g.key) ? 0.5 : 0, state: gasOk(c, g.key) ? 'ok' : 'crit', text: g.key === 'O2' ? `${Math.round(c.gas.o2FlowLmin)} L/min` : g.key === 'AIR' ? `receiver ${c.gas.airReceiverBar.toFixed(1)} bar` : g.key === 'VAC' ? `${Math.round(c.gas.vacReserveKpa)} kPa vacuum` : 'to theatres only' }) });
  GAS_ZONES.forEach((z, i) => {
    if (g.key === 'N2O' && z.id !== 'MGZ-THR') return;
    const paths = z.departmentIds.flatMap((id) => {
      const d = deptById.get(id)!;
      const l = levelOf(d.floorId);
      const zc = 29.8 + g.dz * 0.5;
      const xc = mid(d) + g.dz;
      const a = [at(x, RISER.gas.z, l, 0.56).z(zc).x(xc).z(42).h(0.25), at(xc, zc, l, 0.56).z(14).h(0.25)];
      if (g.key === 'VAC') for (const p of a) p.pts.reverse();
      return a;
    });
    run({ id: `gz-${g.key}-${z.id}`, service: 'gas', name: `${g.name}, ${z.name}`, what: g.key === 'VAC' ? 'Bedside suction.' : 'To the bedside outlets, through the zone valve box.', kind: 'pipe', r: 0.018, color: g.color, paths, live: (c) => {
      const v = c.gas.zones[i][g.key];
      const L = GAS_LIMITS[g.key];
      const low = v < L.lo;
      return { flow: clamp01((v / L.nominal) * 0.5), state: low ? 'crit' : 'ok', text: `${Math.round(v)} ${L.unit}${low ? ', too low' : ''}` };
    } });
  });
}

// ---- Fire
const SPR = '#b0627a';
const DET = '#d6b0b0';
run({ id: 'f-main', service: 'fire', name: 'Sprinkler riser', what: 'Always full of water under pressure.', kind: 'pipe', r: 0.036, color: SPR, paths: [from('FP-1', 0.15).h(0.68).z(46.4).x(RISER.sprinkler.x).z(RISER.sprinkler.z).l(4, 0.72), from('FP-J', 0.15).h(0.68).z(46.4).x(44)], live: (c) => ({ flow: c.fire.s.fpRunning ? 1 : c.fire.s.jockeyOn ? 0.15 : 0, state: c.fire.s.mainPressureBar < 4 ? 'crit' : 'ok', text: `${c.fire.s.mainPressureBar.toFixed(1)} bar, ${c.fire.s.fpRunning ? 'fire pump running' : 'ready'}` }) });
FIRE_ZONES.forEach((z, i) => {
  const l = levelOf(z.floorId);
  const here = (c: LiveCtx) => c.fire.s.zones[i].st === 'SIM_ALARM';
  run({ id: `f-spr-${z.floorId}`, service: 'fire', name: `Sprinklers, ${z.name.toLowerCase()}`, what: 'Each head opens on its own when the heat reaches it.', kind: 'pipe', r: 0.024, color: SPR, paths: [at(RISER.sprinkler.x, RISER.sprinkler.z, l, 0.72).z(33.4).x(94), ...[12, 37, 62, 87].flatMap((x) => [at(x, 33.4, l, 0.72).z(5), at(x, 33.4, l, 0.72).z(56)])], live: (c) => ({ flow: here(c) && c.fire.s.sprinklerFlow ? 1 : 0, state: c.fire.s.mainPressureBar < 4 ? 'crit' : 'ok', text: here(c) && c.fire.s.sprinklerFlow ? 'water flowing' : 'full and ready' }) });
  run({ id: `f-det-${z.floorId}`, service: 'fire', name: `Detector loop, ${z.name.toLowerCase()}`, what: 'Smoke detectors and call points report to the panel at reception.', kind: 'cable', r: 0.016, color: DET, paths: [at(RISER.detection.x, RISER.detection.z, l, 0.76).z(26.4).x(90).z(52).x(6).z(26.4).x(12.4)], live: (c) => { const s = c.fire.s.zones[i]; return { flow: 0.25, state: s.st === 'SIM_ALARM' ? 'crit' : s.st === 'NORMAL' ? 'ok' : 'warn', text: { SIM_ALARM: 'fire alarm (drill)', NORMAL: 'normal', FAULT: 'device fault', ISOLATED: 'partly isolated' }[s.st] }; } });
});
run({ id: 'f-net', service: 'fire', name: 'Fire panel network', what: 'Links the detector loops of all floors with the panel.', kind: 'cable', r: 0.02, color: DET, paths: [at(RISER.detection.x, RISER.detection.z, -1, 0.76).l(4, 0.76), at(RISER.detection.x, RISER.detection.z, 0, 0.66).z(32).to('FACP-1', 0.25)], live: (c) => ({ flow: 0.3, state: c.fire.s.panel === 'SIM_ALARM' ? 'crit' : c.fire.s.panel === 'FAULT' ? 'warn' : 'ok', text: c.fire.s.panel === 'SIM_ALARM' ? 'fire alarm (drill)' : c.fire.s.panel === 'FAULT' ? 'fault on the network' : 'normal' }) });
STAIR_FANS.forEach((f, i) => {
  const p = placementById.get(f.id)!;
  run({ id: `f-${f.id}`, service: 'fire', name: f.name, what: 'Pushes air into the stairs in a fire so that smoke stays out.', kind: 'duct', r: 0.07, color: '#8ec9e6', paths: [at(p.x, p.z, ROOF_LEVEL, 0.1).l(-1, 0.1)], live: (c) => { const s = c.fire.s.stairFans[i]; return { flow: s.running ? 1 : 0, state: s.running ? 'ok' : 'off', text: s.running ? `${Math.round(s.pa)} Pa in the stairs` : 'off, starts in a fire' }; } });
});

// ---- Security, nurse call and controls network
const NET = '#94b8d0';
const netOn = (c: LiveCtx) => powered(c.t, SEC_FEED);
run({ id: 'd-riser', service: 'data', name: 'Data riser', what: 'Joins the IT room to every floor. The building controllers use the same network.', kind: 'cable', r: 0.028, color: NET, paths: [from('NVR-1', 0.24).h(0.66).z(22).x(RISER.data.x).z(RISER.data.z).l(-1, 0.66), from('NCS-1', 0.24).h(0.66).z(22), from('ACS-1', 0.24).h(0.66).z(22)], live: (c) => ({ flow: netOn(c) ? 0.6 : 0, state: netOn(c) ? 'ok' : 'crit', text: netOn(c) ? 'connected' : 'no power in the IT room' }) });
for (const f of FLOORS) {
  const wards = WARDS.filter((w) => w.floorId === f.id);
  const doors = DOORS.filter((d) => d.floorId === f.id);
  const spur = (id: string) => at(RISER.data.x, RISER.data.z, f.level, 0.66).z(29.2).to(id, 0.2);
  if (doors.length)
    run({ id: `d-door-${f.id}`, service: 'data', name: `Doors and cameras, ${f.name.toLowerCase()}`, what: 'Badge readers, locks and pictures.', kind: 'cable', r: 0.013, color: NET, paths: doors.flatMap((d) => [spur(d.id), spur(d.cameraId)]), live: (c) => {
      const ds = c.sec.doors.filter((d) => doors.some((x) => x.id === d.id));
      const forced = ds.some((d) => d.st === 'FORCED');
      const off = c.sec.cameras.some((x) => !x.online && doors.some((d) => d.cameraId === x.id));
      return { flow: netOn(c) ? 0.5 : 0, state: !netOn(c) || forced ? 'crit' : off || ds.some((d) => d.st === 'HELD') ? 'warn' : 'ok', text: !netOn(c) ? 'no power' : ds.map((d) => `${d.id} ${d.st.toLowerCase()}`).join(', ') };
    } });
  if (wards.length)
    run({ id: `d-nc-${f.id}`, service: 'data', name: `Nurse call, ${f.name.toLowerCase()}`, what: 'Buttons at each bed ring at the nurse station.', kind: 'cable', r: 0.013, color: '#b7c4d6', paths: wards.map((w) => spur(`NC-${w.id}`)), live: (c) => {
      const n = wards.reduce((k, w) => k + c.sec.waiting(w.id).length, 0);
      return { flow: netOn(c) ? (n ? 1 : 0.2) : 0, state: netOn(c) ? 'ok' : 'crit', color: n ? GEN : undefined, text: n ? `${n} call${n > 1 ? 's' : ''} waiting` : 'no calls' };
    } });
}

// ---- Cold storage and IT room
{
  const live = (c: LiveCtx): RunLive => ({ flow: c.cold.room.coolKw > 0.5 ? clamp01(c.cold.room.valvePct / 100) : 0, state: c.cold.room.tempC > 32 ? 'crit' : c.cold.room.tempC > 27 ? 'warn' : 'ok', text: `room ${c.cold.room.tempC.toFixed(1)} °C, ${Math.round(c.cold.room.coolKw)} kW of cooling` });
  run({ id: 'c-itr', service: 'cold', name: 'Cooling of the IT server room', what: 'Chilled water branch to the two room coolers.', kind: 'pipe', r: 0.02, color: CHW_S, paths: [at(RISER.chwS.x, RISER.chwS.z, 4, 0.42).z(17).to('CRAC-1'), at(89.5, 17, 4, 0.42).to('CRAC-2')], live });
  run({ id: 'c-air', service: 'cold', name: 'Cold air to the servers', what: 'Blown under the floor and up in front of the racks.', kind: 'duct', r: 0.035, color: SUPPLY, paths: [from('CRAC-1', 0.05).x(95.5).z(12.4)], live });
}

export const RUNS: Run[] = RUNS_;

/** Cuts a run to one floor: only the parts on that floor stay, and risers end at its slab and ceiling. */
export function clipToLevel(path: Pt[], level: number): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  const side = (p: Pt) => Math.sign(p[2] - level);
  const cut = (p: Pt): Pt => (p[2] === level ? p : [p[0], p[1], level, p[2] > level ? 0.92 : -0.08]);
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i];
    const b = path[i + 1];
    if (side(a) === side(b) && side(a) !== 0) {
      if (cur.length) out.push(cur);
      cur = [];
      continue;
    }
    if (!cur.length) cur.push(cut(a));
    cur.push(cut(b));
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

// ---------------------------------------------------------------- Moving equipment
export interface Activity {
  /** Rotating part speed, 0 to 1. */
  spin?: number;
  /** Liquid level, 0 to 1. */
  fill?: number;
  /** Lamp or door colour. */
  lamp?: string;
}
export function activityOf(c: LiveCtx, id: string): Activity | undefined {
  const duty = [c.water.transfer, c.water.booster, c.water.hotReturn, c.water.sewage, c.gas.compressors, c.gas.vacPumps, c.cold.room.units];
  for (const g of duty) {
    const m = g.items.find((x) => x.id === id);
    if (m) return { spin: m.running ? 1 : 0 };
  }
  const p = c.hvac.pumps.find((x) => x.id === id) ?? c.hvac.cwPumps.find((x) => x.id === id) ?? c.hvac.towers.find((x) => x.id === id);
  if (p) return { spin: p.running ? Math.max(0.2, p.speedPct / 100) : 0 };
  const a = c.hvac.ahus.find((x) => x.id === id);
  if (a) return { spin: a.running ? Math.max(0.2, a.fanPct / 100) : 0 };
  const ch = c.hvac.chillers.find((x) => x.id === id);
  if (ch) return { spin: ch.running ? 0.4 + ch.loadPct / 170 : 0 };
  const g = c.t.elec.s.gens.find((x) => x.id === id);
  if (g) return { spin: g.V > 50 ? 1 : 0 };
  const tk = c.water.tanks.find((x) => x.id === id);
  if (tk) return { fill: tk.levelPct / 100 };
  const sf = c.fire.s.stairFans.find((x) => x.id === id);
  if (sf) return { spin: sf.running ? 1 : 0 };
  if (id === 'O2-VIE') return { fill: c.gas.vieLevelPct / 100 };
  if (id === 'FP-1') return { spin: c.fire.s.fpRunning ? 1 : 0 };
  if (id === 'FP-J') return { spin: c.fire.s.jockeyOn ? 1 : 0 };
  const fr = c.cold.fridges.find((x) => x.id === id);
  if (fr) return { spin: fr.running ? 1 : 0, lamp: fr.failed ? '#e5484d' : fr.door > 0.1 ? '#e0a526' : '#8ec9e6' };
  if (id === IT_ROOM) return { lamp: c.cold.room.itKw > 1 ? '#6fbf8b' : '#272d36' };
  const dr = c.sec.doors.find((x) => x.id === id);
  if (dr) return { lamp: { LOCKED: '#94a3b8', OPEN: '#e8eef4', HELD: '#e0a526', FORCED: '#e5484d', RELEASED: '#5b9dff' }[dr.st] };
  if (id.startsWith('NC-')) return { lamp: c.sec.waiting(id.slice(3)).length ? '#5b9dff' : '#475569' };
  return undefined;
}

// ---------------------------------------------------------------- Lighting
/** Lighting zone each department belongs to in the 3D view. Corridors have their own zone. */
export const LIGHT_OF: Record<string, string> = {
  GMW: 'LTG-WRD', GSW: 'LTG-WRD', MAT: 'LTG-WRD', PAE: 'LTG-WRD', SPC: 'LTG-WRD', RCP: 'LTG-LOB', THR: 'LTG-THR', ICU: 'LTG-THR', HDU: 'LTG-THR', NIC: 'LTG-THR', ED: 'LTG-THR',
  OPD: 'LTG-OPD', ADM: 'LTG-OPD', PHA: 'LTG-OPD', LAB: 'LTG-OPD', IMG: 'LTG-OPD', ITC: 'LTG-COR', SUP: 'LTG-COR', PLT: 'LTG-COR',
};
export interface Lamp {
  x: number;
  z: number;
  level: number;
  zone: string;
  /** Has a battery supply, so it lights the way out when power fails. */
  exit: boolean;
}
export const LAMPS: Lamp[] = (() => {
  const out: Lamp[] = [];
  for (const d of deptById.values()) {
    const level = levelOf(d.floorId);
    const zone = LIGHT_OF[d.id] ?? 'LTG-COR';
    const n = Math.max(1, Math.round(d.plate.w / 9));
    for (let i = 0; i < n; i++)
      for (const z of [8, 17, 40, 50]) if (z > d.plate.z && z < d.plate.z + d.plate.d) out.push({ x: d.plate.x + (d.plate.w / n) * (i + 0.5), z, level, zone, exit: false });
  }
  for (const f of FLOORS) for (let i = 0; i < 10; i++) out.push({ x: 5 + i * 10, z: 30, level: f.level, zone: 'LTG-COR', exit: i % 2 === 0 });
  return out;
})();

// ---------------------------------------------------------------- Following one system
export interface Stop {
  title: string;
  body: string;
  /** Equipment to fly to, or a place in the building. */
  asset?: string;
  spot?: { x: number; z: number; level: number };
  live: (c: LiveCtx) => string;
}
const runText = (id: string) => (c: LiveCtx) => RUNS.find((r) => r.id === id)!.live(c).text;
const spot = (r: { x: number; z: number }, level: number) => ({ ...r, level });
export const TOURS: Record<ServiceId, Stop[]> = {
  cooling: [
    { title: 'Chillers make cold water', asset: 'CH-1', body: 'A chiller works like a large fridge. It cools water to about 7 °C and moves the heat into a second water circuit.', live: runText('chw-CH-1') },
    { title: 'Pumps push it around', asset: 'CHWP-2', body: 'Three pumps for two chillers: two run, one waits. If a pump fails, the waiting one starts by itself.', live: runText('chw-CHWP-1') },
    { title: 'Up the riser', spot: spot(RISER.chwS, 1), body: 'A riser is a vertical shaft for pipes and cables. The blue pipe carries cold water up, the violet pipe brings warmer water back.', live: chwText },
    { title: 'Into an air handling unit', asset: 'AHU-THR', body: 'Here the water cools the air for the operating theatres. A valve opens more when the rooms are too warm.', live: runText('chw-s-AHU-THR') },
    { title: 'Heat leaves at the roof', asset: 'CT-1', body: 'The green circuit brings all the heat of the building to the cooling towers. Fans blow air through falling water and some of it evaporates.', live: runText('cw-up') },
  ],
  air: [
    { title: 'Fresh air comes in', spot: { x: 5, z: 1, level: 1 }, body: 'Outdoor air enters through the wall. In wards it is mixed with returned air to save energy.', live: runText('oa-AHU-WRD') },
    { title: 'The air handling unit', asset: 'AHU-WRD', body: 'Dampers mix the air, filters clean it, coils cool or heat it, and fans push it on.', live: (c) => { const a = c.hvac.ahus.find((x) => x.id === 'AHU-WRD')!; return a.running ? `supply fan ${Math.round(a.fanPct)}%, filter ${Math.round(a.filterPa)} Pa` : 'stopped'; } },
    { title: 'Supply ducts reach the rooms', spot: { x: 45, z: 46, level: 1 }, body: 'The blue duct under the ceiling carries clean air to each room.', live: runText('sup-AHU-WRD') },
    { title: 'Used air goes back', spot: { x: 25, z: 50, level: 1 }, body: 'The brown duct draws air back. Part is reused and part is thrown away outdoors.', live: runText('ext-AHU-WRD') },
    { title: 'Theatres get only outdoor air', asset: 'AHU-THR', body: 'Air pressure in theatres is kept higher than in the corridor, so dirty air cannot flow in.', live: runText('sup-AHU-THR') },
    { title: 'Smoke dampers', asset: 'SD-L2', body: 'In a fire these flaps close and the fans stop, so that ducts do not spread smoke.', live: (c) => `dampers ${Math.round(c.fire.s.dampers.find((d) => d.id === 'SD-L2')!.pos)}% open` },
  ],
  power: [
    { title: 'Power from the grid', asset: 'GRID', body: 'High voltage enters at the plant level.', live: (c) => (c.t.elec.s.grid ? `grid is on, ${Math.round(c.t.elec.s.gridKw)} kW` : 'grid has failed') },
    { title: 'Transformers', asset: 'TX-1', body: 'They bring the voltage down to 400 V. If one stops, the other can carry both sides of the switchboard.', live: runText('w-TX-1-MLVS-A') },
    { title: 'Standby generators', asset: 'GEN-1', body: 'When the grid fails, both start by themselves and are ready within seconds.', live: (c) => c.t.elec.s.gens.map((g) => `${g.id} ${g.st.toLowerCase().replace(/_/g, ' ')}`).join(', ') },
    { title: 'Transfer switch', asset: 'ATS-1', body: 'It moves the essential loads from the grid to the generators, and back when the grid is steady again.', live: (c) => ({ N: 'on the grid side', E: 'on the generator side', O: 'between both, open' })[c.t.elec.s.ats[0].pos] },
    { title: 'Batteries for critical loads', asset: 'UPS-1', body: 'Batteries bridge the seconds until the generators are ready, so monitors and ventilators never stop.', live: (c) => { const u = c.t.elec.s.ups[0]; return `battery ${Math.round(u.soc)}%, about ${Math.round(u.runtimeMin)} min`; } },
    { title: 'Cable risers to the floors', spot: spot(RISER.power, 2), body: 'Separate cables for normal, essential and critical supplies. Look which ones go dark when the grid fails.', live: runText('riser-ESS-DB') },
  ],
  water: [
    { title: 'Water arrives from the street', asset: 'WM-1', body: 'It passes the meter and fills the lower tank, which keeps the hospital going when the street supply stops.', live: runText('w-main') },
    { title: 'Transfer pumps and treatment', asset: 'TP-1', body: 'A pump lifts the water to the roof, through ultraviolet light that kills germs.', live: runText('w-rise') },
    { title: 'Roof tank', asset: 'TK-2', body: 'Floats, or here a level sensor, start and stop the pumps below.', live: (c) => `${Math.round(c.water.tanks[1].levelPct)}% full` },
    { title: 'Booster pumps', asset: 'BP-1', body: 'The top floors are too close to the tank for good pressure, so pumps help. Their speed follows demand.', live: runText('w-boost') },
    { title: 'Zone valves on each floor', asset: 'WZ-L2', body: 'Each floor has a pressure reducing valve and a meter. Leaks show here first.', live: runText('w-WZ-L2') },
    { title: 'Hot water', asset: 'CAL-1', body: 'Stored at 60 °C and kept moving, because Legionella bacteria grow in warm standing water.', live: (c) => `${runText('h-rise')(c)} out, ${c.water.hotReturnC.toFixed(1)} °C back` },
    { title: 'Waste water pit', asset: 'SP-1', body: 'Waste collects below the lowest floor and pumps lift it to the street sewer.', live: runText('drain') },
  ],
  gas: [
    { title: 'Liquid oxygen tank', asset: 'O2-VIE', body: 'One litre of liquid gives about 860 litres of gas. It is drawn inside here; real tanks stand outdoors.', live: runText('g-vie') },
    { title: 'Reserve cylinders', asset: 'O2-MAN', body: 'Two cylinder banks take over by themselves if the tank stops.', live: (c) => `bank A ${Math.round(c.gas.bankA)}%, bank B ${Math.round(c.gas.bankB)}%` },
    { title: 'Medical air compressors', asset: 'AC-2', body: 'They start and stop on the pressure in the receiver and take turns.', live: runText('gr-AIR') },
    { title: 'Vacuum pumps', asset: 'VP-2', body: 'Suction runs the other way: watch the yellow line flow down from the wards.', live: runText('gr-VAC') },
    { title: 'Zone valve box', asset: 'MGZ-ICU', body: 'Nurses can close the gas to one area here. The panel sounds an alarm when pressure leaves the safe range.', live: runText('gz-O2-MGZ-ICU') },
  ],
  fire: [
    { title: 'Fire alarm panel', asset: 'FACP-1', body: 'At reception, where the fire brigade arrives. All detectors report here.', live: runText('f-net') },
    { title: 'Detector loop', asset: 'FZ-L2', body: 'One cable passes every detector and returns, so a single break does not blind the floor.', live: runText('f-det-L2') },
    { title: 'Fire pumps', asset: 'FP-1', body: 'A small pump keeps the pressure. The big one starts when a sprinkler opens.', live: runText('f-main') },
    { title: 'Sprinkler pipes', spot: { x: 37, z: 40, level: 2 }, body: 'Full of water at all times. Only the heads near the fire open.', live: runText('f-spr-L2') },
    { title: 'Stair pressurisation', asset: 'SPF-1', body: 'Fans blow air into the stairs so that people can leave without smoke.', live: runText('f-SPF-1') },
  ],
  lifts: [
    { title: 'Lift shafts', spot: { x: 54, z: 23.5, level: 1 }, body: 'Six lifts in one core: bed lifts, passenger lifts and a service lift.', live: (c) => `${c.lifts.lifts.filter((l) => l.st === 'RUNNING').length} moving, ${c.lifts.calls.length} calls` },
    { title: 'Group controller', asset: 'LGC-1', body: 'It gives each call to the lift that can arrive first.', live: (c) => `average wait ${Math.round(c.lifts.avgWaitS)} s` },
    { title: 'In a fire', spot: { x: 54, z: 30, level: 0 }, body: 'All lifts return to a safe floor and open their doors. Nobody should ride in a fire.', live: (c) => (c.lifts.recall ? 'recall is active' : 'normal service') },
  ],
  data: [
    { title: 'Servers in the IT room', asset: 'NVR-1', body: 'Badge rules, camera recordings and nurse calls meet here, on power that never breaks.', live: (c) => `${c.sec.cameras.filter((x) => x.online).length} of ${c.sec.cameras.length} cameras on, disk ${Math.round(c.sec.storagePct)}%` },
    { title: 'Data riser', spot: spot(RISER.data, 2), body: 'The network runs down through the building. Controllers of pumps, fans and valves use it too.', live: runText('d-riser') },
    { title: 'Maternity door', asset: 'DOOR-MAT', body: 'In a fire alarm this door waits 15 seconds before it unlocks, to stop someone taking a baby.', live: (c) => c.sec.doors.find((d) => d.id === 'DOOR-MAT')!.st.toLowerCase() },
    { title: 'Nurse call', asset: 'NC-MED-A', body: 'The station turns blue when a patient calls.', live: runText('d-nc-L1') },
  ],
  lighting: [
    { title: 'Wards', spot: { x: 30, z: 45, level: 1 }, body: 'A sensor dims the lamps when daylight is enough. Change the time of day and watch.', live: (c) => { const z = c.light.zones[0]; return `lamps ${Math.round(z.level)}%, ${Math.round(z.lux)} lux`; } },
    { title: 'Corridors', spot: { x: 50, z: 30, level: 2 }, body: 'Bright by day, dimmed at night so that patients can sleep.', live: (c) => { const z = c.light.zones[2]; return `lamps ${Math.round(z.level)}%, ${Math.round(z.lux)} lux`; } },
    { title: 'Theatres', spot: { x: 75, z: 45, level: 2 }, body: 'Never switched by the building management system.', live: (c) => { const z = c.light.zones[4]; return `lamps ${Math.round(z.level)}%, ${Math.round(z.lux)} lux`; } },
    { title: 'Emergency battery', asset: 'ELB-1', body: 'When a lighting supply fails, this battery lights every second corridor lamp to show the way out.', live: (c) => `battery ${Math.round(c.light.emergency.batteryPct)}%, ${c.light.emergency.on ? 'feeding the exit lights' : 'waiting'}` },
  ],
  cold: [
    { title: 'Blood fridge', asset: 'CS-BLD', body: 'Red blood cells must stay between 2 and 6 °C, day and night.', live: (c) => { const f = c.cold.fridges[0]; return `air ${f.airC.toFixed(1)} °C, blood ${f.productC.toFixed(1)} °C`; } },
    { title: 'Vaccine fridge', asset: 'CS-VAC', body: 'Vaccines are lost if they freeze, so too cold is as bad as too warm.', live: (c) => { const f = c.cold.fridges[1]; return `air ${f.airC.toFixed(1)} °C, vaccines ${f.productC.toFixed(1)} °C`; } },
    { title: 'Kitchen cold room', asset: 'CS-KIT', body: 'Ice on the coil is melted several times a day. The temperature rises a little each time.', live: (c) => { const f = c.cold.fridges[4]; return `air ${f.airC.toFixed(1)} °C`; } },
    { title: 'IT server room', asset: IT_ROOM, body: 'One cooler runs and one waits. Without cooling the servers overheat within minutes.', live: runText('c-itr') },
  ],
};
