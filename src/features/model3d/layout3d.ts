/**
 * Pure layout and status logic for the schematic 3D model. Every mesh is keyed by
 * the same stable IDs used everywhere else (department, floor and asset IDs), so
 * the 3D view, alarms, diagrams and the asset register all point at one record.
 */
import { worst } from '@/domain/status';
import type { Asset, Department, Status, Subsystem } from '@/domain/types';
import type { TwinEngine } from '@/engine/engine';
import type { DeptPowerState } from '@/engine/electricalTelemetry';
import { ASSETS } from '@/seed/assets';
import { DEPARTMENTS, FLOORS, ROOMS, WARDS, deptById, floorById, roomById } from '@/seed/hospital';

/** Plate units (100 × 60) to world units. */
export const S = 0.1;
export const PLATE_W = 100;
export const PLATE_D = 60;
export const ROOF_LEVEL = 5;
export const toWorld = (x: number, z: number): [number, number] => [(x - PLATE_W / 2) * S, (z - PLATE_D / 2) * S];
export const floorY = (level: number, exploded: boolean) => (level + 1) * (exploded ? 1.9 : 0.9);

/** Plant rooms are not departments, so their footprint is defined here (B1 plant area, roof). */
export const ROOM_PLATE: Record<string, { x: number; z: number; w: number; d: number }> = {
  'RM-GEN': { x: 3, z: 3, w: 24, d: 15 },
  'RM-SWG': { x: 29, z: 3, w: 20, d: 15 },
  'RM-UPS': { x: 51, z: 3, w: 17, d: 15 },
  'RM-HVAC': { x: 3, z: 35, w: 24, d: 10 },
  'RM-MGAS': { x: 29, z: 35, w: 20, d: 10 },
  'RM-WTR': { x: 3, z: 47, w: 65, d: 11 },
  'RM-ROOF': { x: 40, z: 18, w: 34, d: 24 },
};

/** Building cores shared by every floor: lifts north of the corridor, a stair at each end. */
export const CORRIDOR = { z0: 27, z1: 33 };
export const CORE = { x: 44, z: 20, w: 20, d: 7 };
export const STAIRS = [
  { x: 2, z: 21, w: 6, d: 6 },
  { x: 92, z: 21, w: 6, d: 6 },
];
export function LIFT_X(i: number) {
  return CORE.x + (CORE.w / 6) * (i + 0.5);
}

/** Where each asset physically sits on its floor plate (plant room, department corridor wall, riser...), in plate units. */
export const SPOT: Record<string, { x: number; z: number }> = {
  // B1 generator room
  'GEN-1': { x: 9, z: 7 },
  'GEN-2': { x: 9, z: 13.5 },
  'GEN-BUS': { x: 21, z: 10 },
  // B1 transformer & switchgear room
  GRID: { x: 31, z: 5 },
  'TX-1': { x: 33.5, z: 9.5 },
  'TX-2': { x: 33.5, z: 14 },
  'MLVS-A': { x: 40, z: 6 },
  'MLVS-B': { x: 44, z: 6 },
  'ATS-1': { x: 40, z: 13 },
  'ESS-DB': { x: 44, z: 13 },
  'NE-DB': { x: 47, z: 9 },
  // B1 UPS & battery room
  'UPS-1': { x: 55, z: 7 },
  'UPS-2': { x: 60, z: 7 },
  'CR-DB-1': { x: 65.5, z: 6 },
  'CR-DB-2': { x: 65.5, z: 12 },
  // B1 HVAC plant room
  'CH-1': { x: 9, z: 38 },
  'CH-2': { x: 9, z: 42.5 },
  'CHW-PLANT': { x: 4.5, z: 40.2 },
  'CHWP-1': { x: 16, z: 37.5 },
  'CHWP-2': { x: 20, z: 37.5 },
  'CHWP-3': { x: 24, z: 37.5 },
  'CWP-1': { x: 16, z: 42.5 },
  'CWP-2': { x: 20, z: 42.5 },
  'CWP-3': { x: 24, z: 42.5 },
  // B1 medical gas plant room
  'AC-1': { x: 31, z: 37 },
  'AC-2': { x: 34, z: 37 },
  'AC-3': { x: 37, z: 37 },
  'MA-1': { x: 39.5, z: 37.5 },
  'AIR-MAN': { x: 40.5, z: 40.3 },
  'VP-1': { x: 31, z: 42.5 },
  'VP-2': { x: 34, z: 42.5 },
  'VP-3': { x: 37, z: 42.5 },
  'VAC-1': { x: 40, z: 43 },
  'O2-MAN': { x: 44, z: 36.7 },
  'N2O-MAN': { x: 47.3, z: 36.7 },
  'O2-VIE': { x: 45.5, z: 41.5 },
  // B1 water plant room
  'WM-1': { x: 6, z: 50 },
  'TK-1': { x: 12.5, z: 52.5 },
  'TP-1': { x: 20, z: 50 },
  'TP-2': { x: 24, z: 50 },
  'UV-1': { x: 35, z: 51 },
  'WTR-CTRL': { x: 30, z: 48.5 },
  'CAL-1': { x: 53, z: 50 },
  'CAL-2': { x: 57, z: 50 },
  'HWP-1': { x: 61, z: 50 },
  'HWP-2': { x: 64, z: 50 },
  'HWS-CTRL': { x: 66.5, z: 48.5 },
  'SUMP-1': { x: 56, z: 55.5 },
  'SP-1': { x: 61, z: 55.5 },
  'SP-2': { x: 64, z: 55.5 },
  'FP-1': { x: 44, z: 50 },
  'FP-J': { x: 48, z: 50 },
  // Roof
  'TK-2': { x: 41, z: 46 },
  'BP-1': { x: 48.5, z: 45 },
  'BP-2': { x: 48.5, z: 48 },
  'LGC-1': { x: 66, z: 21.5 },
  'SPF-1': { x: 5, z: 24 },
  'SPF-2': { x: 95, z: 24 },
  'CT-1': { x: 74, z: 15 },
  'CT-2': { x: 86.5, z: 15 },
  'FACP-1': { x: 40, z: 32.5 },
  'ELB-1': { x: 56.5, z: 14 },
  'EMS-1': { x: 36, z: 5 },
  // Controlled doors with a camera beside each
  'DOOR-ENT': { x: 69, z: 58.6 },
  'CAM-1': { x: 73, z: 58.6 },
  'DOOR-ED': { x: 1.6, z: 38 },
  'CAM-2': { x: 1.6, z: 42 },
  'DOOR-PHA': { x: 83, z: 27.4 },
  'CAM-3': { x: 86, z: 27.4 },
  'DOOR-ICU': { x: 24, z: 27.4 },
  'CAM-4': { x: 27, z: 27.4 },
  'DOOR-THR': { x: 67, z: 27.4 },
  'CAM-5': { x: 70, z: 27.4 },
  'DOOR-MAT': { x: 29, z: 27.4 },
  'CAM-6': { x: 32, z: 27.4 },
  'DOOR-ITC': { x: 85.5, z: 24 },
  'CAM-7': { x: 85.5, z: 20 },
  'DOOR-PLT': { x: 69, z: 28.5 },
  'CAM-8': { x: 69, z: 31.5 },
  ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`LIFT-${i + 1}`, { x: LIFT_X(i), z: CORE.z + CORE.d / 2 }])),
};
/** Plate x of the water riser and fire zone panels on each floor's corridor wall. */
const WZ_X = 88.5;
const FZ_X = 11;

export function levelOfLocation(loc: string): number {
  const room = roomById.get(loc);
  if (room) return room.id === 'RM-ROOF' ? ROOF_LEVEL : (floorById.get(room.floorId)?.level ?? 0);
  const f = floorById.get(loc);
  if (f) return f.level;
  const d = deptById.get(loc);
  if (d) return floorById.get(d.floorId)?.level ?? 0;
  return 0;
}

export interface AssetPlacement {
  asset: Asset;
  level: number;
  x: number;
  z: number;
}

/** Places every asset on the plate: its own position if seeded, else a grid inside its room, department or floor edge. */
export function placeAssets(assets: Asset[] = ASSETS): AssetPlacement[] {
  const counters = new Map<string, number>();
  const next = (k: string) => {
    const n = counters.get(k) ?? 0;
    counters.set(k, n + 1);
    return n;
  };
  return assets.map((asset) => {
    const level = levelOfLocation(asset.locationId);
    const spot = SPOT[asset.id] ?? floorSpot(asset);
    if (spot) return { asset, level, ...spot };
    if (asset.plate) return { asset, level, ...asset.plate };
    const room = ROOM_PLATE[asset.locationId];
    if (room) {
      const i = next(asset.locationId);
      const cols = Math.max(1, Math.floor(room.w / 5));
      return { asset, level, x: room.x + 2.5 + (i % cols) * 5, z: room.z + 3 + Math.floor(i / cols) * 5 };
    }
    const dept = deptById.get(asset.departmentId ?? asset.locationId);
    if (dept) {
      const i = next(`d:${dept.id}`);
      return { asset, level, x: dept.plate.x + dept.plate.w / 2 - 3 + (i % 3) * 3, z: dept.plate.z + 8 + Math.floor(i / 3) * 3 };
    }
    const i = next(`f:${asset.locationId}:${asset.subsystem}`);
    const row = asset.subsystem === 'fire' ? 54 : asset.subsystem === 'water' ? 57 : 51;
    return { asset, level, x: 92 - i * 4, z: row };
  });
}

/** Floor-located equipment: AHUs in each department's plant corner, panels on the corridor walls. */
function floorSpot(a: Asset): { x: number; z: number } | null {
  const dept = a.departmentId ? deptById.get(a.departmentId) : undefined;
  if (dept && a.type === 'Air handling unit') return { x: dept.plate.x + 5, z: 5 };
  if (dept && a.subsystem === 'medical_gas') return { x: dept.plate.x + dept.plate.w / 2, z: CORRIDOR.z0 + 0.5 };
  if (a.subsystem === 'water' && floorById.has(a.locationId)) return { x: WZ_X, z: CORRIDOR.z1 - 0.5 };
  if (a.type === 'Smoke damper group') return { x: 36, z: CORRIDOR.z0 + 0.5 };
  if (a.subsystem === 'fire' && floorById.has(a.locationId)) return { x: FZ_X, z: CORRIDOR.z1 - 0.5 };
  return null;
}

export const PLACEMENTS = placeAssets();
export const placementById = new Map(PLACEMENTS.map((p) => [p.asset.id, p]));

export interface DeptState {
  status: Status;
  reasons: string[];
}

const SEV_STATUS = { critical: 'critical', warning: 'warning', info: 'normal' } as const;

/** Department status from its electrical supply, open alarms that affect it and its wards' capacity. */
export function departmentStates(t: TwinEngine, depts: Department[] = DEPARTMENTS): Map<string, DeptState> {
  const out = new Map<string, DeptState>();
  const open = t.alarms.list.filter((a) => a.state !== 'cleared' && a.severity !== 'info');
  const assetDept = new Map(ASSETS.filter((a) => a.departmentId).map((a) => [a.id, a.departmentId!]));
  for (const d of depts) {
    const statuses: Status[] = [];
    const reasons: string[] = [];
    const p = t.deptPower.find((x) => x.departmentId === d.id);
    if (p && p.status !== 'normal' && p.status !== 'unknown') {
      statuses.push(p.status);
      reasons.push(`Power: ${p.label}`);
    }
    for (const a of open) {
      if (a.affectedDepartmentIds.includes(d.id) || a.locationId === d.id || assetDept.get(a.assetId) === d.id) {
        statuses.push(SEV_STATUS[a.severity]);
        if (!reasons.includes(a.title)) reasons.push(a.title);
      }
    }
    out.set(d.id, { status: worst(statuses), reasons });
  }
  return out;
}

export function assetStatus(t: TwinEngine, assetId: string): Status {
  return worst(t.alarms.list.filter((a) => a.assetId === assetId && a.state !== 'cleared').map((a) => SEV_STATUS[a.severity]));
}

/** Occupancy % across a department's wards, or null if it has none. */
export function deptOccupancy(t: TwinEngine, deptId: string): number | null {
  const wards = WARDS.filter((w) => w.departmentId === deptId);
  if (!wards.length) return null;
  let occ = 0;
  let op = 0;
  for (const w of wards) {
    const c = t.beds.wardCounts(w);
    occ += c.occupied;
    op += c.operational;
  }
  return op > 0 ? (occ / op) * 100 : 0;
}

export type Overlay = 'status' | 'power' | 'occupancy';
export const OVERLAYS: { id: Overlay; label: string }[] = [
  { id: 'status', label: 'Overall status' },
  { id: 'power', label: 'Electrical supply' },
  { id: 'occupancy', label: 'Bed occupancy' },
];

/** Colours for the 3D scene. Normal is deliberately calm so abnormal areas stand out; labels repeat the state in text. */
export const C = {
  normal: '#3d5068',
  warning: '#e0a526',
  critical: '#e5484d',
  offline: '#272d36',
  unknown: '#4b5563',
  generator: '#4f8ff7',
  grid: '#2f9e6e',
};

export function overlayColor(o: Overlay, t: TwinEngine, d: Department, st: DeptState): { color: string; text: string } {
  if (o === 'status') return { color: C[st.status], text: st.status === 'normal' ? 'normal' : st.status };
  if (o === 'power') {
    const p = t.deptPower.find((x) => x.departmentId === d.id);
    const s: DeptPowerState = p?.state ?? 'not_modelled';
    const col: Record<DeptPowerState, string> = { grid: C.grid, generator: C.generator, ups_battery: C.warning, partial: C.warning, no_supply: C.critical, not_modelled: C.unknown };
    return { color: col[s], text: p?.label ?? 'not modelled' };
  }
  const pct = deptOccupancy(t, d.id);
  if (pct === null) return { color: C.unknown, text: 'no beds' };
  return { color: pct >= 100 ? C.critical : pct >= 90 ? C.warning : C.grid, text: `${Math.round(pct)}% occupied` };
}

export const LEGEND: Record<Overlay, { color: string; label: string }[]> = {
  status: [
    { color: C.normal, label: 'Normal' },
    { color: C.warning, label: 'Warning' },
    { color: C.critical, label: 'Critical' },
  ],
  power: [
    { color: C.grid, label: 'Grid' },
    { color: C.generator, label: 'Generator' },
    { color: C.warning, label: 'UPS / partial' },
    { color: C.critical, label: 'No supply' },
    { color: C.unknown, label: 'Not modelled' },
  ],
  occupancy: [
    { color: C.grid, label: 'Below 90%' },
    { color: C.warning, label: '90–99%' },
    { color: C.critical, label: '100%' },
    { color: C.unknown, label: 'No beds' },
  ],
};

export const SUBSYSTEM_MARKERS: { id: Subsystem; label: string; color: string }[] = [
  { id: 'electrical', label: 'Electrical', color: '#f5c542' },
  { id: 'hvac', label: 'HVAC', color: '#38bdf8' },
  { id: 'medical_gas', label: 'Medical gas', color: '#a78bfa' },
  { id: 'water', label: 'Water', color: '#60a5fa' },
  { id: 'fire', label: 'Fire', color: '#fb7185' },
  { id: 'security', label: 'Security & nurse call', color: '#94b8d0' },
  { id: 'cold', label: 'Cold storage & IT', color: '#7dd3fc' },
  { id: 'lighting', label: 'Lighting', color: '#fde68a' },
];

export { DEPARTMENTS, FLOORS, ROOMS };
