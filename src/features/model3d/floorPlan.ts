/**
 * Pure floor-plan data for the interior (cut-away) view: wall segments, room labels and
 * bed positions for every floor. Everything is in plate units (100 × 60), like layout3d.
 * The plan is schematic: one corridor, a lift core and two stairs per floor, rooms split
 * evenly inside each department, and the B1 plant rooms drawn from ROOM_PLATE.
 */
import type { Department } from '@/domain/types';
import { DEPARTMENTS, FLOORS, ROOMS, WARDS, deptById, roomById } from '@/seed/hospital';
import { CORE, CORRIDOR, PLACEMENTS, PLATE_D, PLATE_W, ROOF_LEVEL, ROOM_PLATE, STAIRS, LIFT_X, type AssetPlacement } from './layout3d';

export interface Seg {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}
export interface Rect {
  x: number;
  z: number;
  w: number;
  d: number;
}
export interface RoomLabel {
  x: number;
  z: number;
  text: string;
  kind: 'plant' | 'core' | 'room';
}

const DOOR = 1.8;
const LIFT_DOOR = 1.6;

/** Splits a straight wall at the given door centres. */
function withGaps(a: number, b: number, gaps: { c: number; w: number }[], make: (s: number, e: number) => Seg): Seg[] {
  const out: Seg[] = [];
  let s = a;
  for (const g of [...gaps].filter((g) => g.c > a && g.c < b).sort((p, q) => p.c - q.c)) {
    const e = g.c - g.w / 2;
    if (e > s + 0.2) out.push(make(s, e));
    s = Math.max(s, g.c + g.w / 2);
  }
  if (b > s + 0.2) out.push(make(s, b));
  return out;
}
const hz =
  (z: number) =>
  (s: number, e: number): Seg => ({ x1: s, z1: z, x2: e, z2: z });
const vx =
  (x: number) =>
  (s: number, e: number): Seg => ({ x1: x, z1: s, x2: x, z2: e });

function rectWalls(r: Rect, door?: { side: 'n' | 's' | 'e' | 'w'; at?: number; w?: number }): Seg[] {
  const gap = (side: string, mid: number) => (door && door.side === side ? [{ c: door.at ?? mid, w: door.w ?? DOOR }] : []);
  return [
    ...withGaps(r.x, r.x + r.w, gap('n', r.x + r.w / 2), hz(r.z)),
    ...withGaps(r.x, r.x + r.w, gap('s', r.x + r.w / 2), hz(r.z + r.d)),
    ...withGaps(r.z, r.z + r.d, gap('w', r.z + r.d / 2), vx(r.x)),
    ...withGaps(r.z, r.z + r.d, gap('e', r.z + r.d / 2), vx(r.x + r.w)),
  ];
}

const inX = (x: number, r: Rect) => x > r.x - 0.01 && x < r.x + r.w + 0.01;
const BLOCKS: Rect[] = [CORE, ...STAIRS];

/** Departments split into rooms on each side of the corridor. */
export function roomsOf(d: Department): { band: 'n' | 's'; rect: Rect }[] {
  const out: { band: 'n' | 's'; rect: Rect }[] = [];
  const n = Math.max(1, Math.round(d.plate.w / 9));
  const w = d.plate.w / n;
  const bands: ['n' | 's', number, number][] = [];
  if (d.plate.z < CORRIDOR.z0) bands.push(['n', Math.max(0, d.plate.z), CORRIDOR.z0]);
  if (d.plate.z + d.plate.d > CORRIDOR.z1) bands.push(['s', CORRIDOR.z1, Math.min(PLATE_D, d.plate.z + d.plate.d)]);
  for (const [band, z0, z1] of bands) for (let i = 0; i < n; i++) out.push({ band, rect: { x: d.plate.x + i * w, z: z0, w, d: z1 - z0 } });
  return out;
}

const isPlantFloor = (floorId: string) => floorId === 'B1';
const PLANT = { x: 0, w: 70 }; // the open plant hall on B1 (department PLT)

/** Wall segments for one floor. */
export function wallsForFloor(floorId: string): Seg[] {
  const segs: Seg[] = [];
  const depts = DEPARTMENTS.filter((d) => d.floorId === floorId && !(isPlantFloor(floorId) && d.id === 'PLT'));
  const xMin = isPlantFloor(floorId) ? PLANT.x + PLANT.w : 0;
  // Department rooms: boundaries and partitions, cut short where a core sits.
  const doorsN: { c: number; w: number }[] = [];
  const doorsS: { c: number; w: number }[] = [];
  const seen = new Set<string>();
  for (const d of depts) {
    for (const { band, rect } of roomsOf(d)) {
      const mid = rect.x + rect.w / 2;
      const blocked = band === 'n' && BLOCKS.some((b) => inX(mid, b));
      if (!blocked) (band === 'n' ? doorsN : doorsS).push({ c: mid, w: DOOR });
      for (const x of [rect.x, rect.x + rect.w]) {
        if (x <= 0.01 || x >= PLATE_W - 0.01) continue;
        const key = `${band}${x.toFixed(2)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        let z1 = rect.z + rect.d;
        if (band === 'n') for (const b of BLOCKS) if (inX(x, b)) z1 = Math.min(z1, b.z);
        segs.push({ x1: x, z1: rect.z, x2: x, z2: z1 });
      }
    }
  }
  // Corridor walls with room doors, lift doors and stair doors.
  const lifts = Array.from({ length: 6 }, (_, i) => ({ c: LIFT_X(i), w: LIFT_DOOR }));
  const stairs = STAIRS.map((s) => ({ c: s.x + s.w / 2, w: DOOR }));
  segs.push(...withGaps(xMin, PLATE_W, [...doorsN, ...lifts, ...stairs], hz(CORRIDOR.z0)));
  segs.push(...withGaps(xMin, PLATE_W, doorsS, hz(CORRIDOR.z1)));
  // Lift core: back wall and shaft dividers. Stairs: closed boxes with a corridor door.
  segs.push(hz(CORE.z)(CORE.x, CORE.x + CORE.w), vx(CORE.x)(CORE.z, CORE.z + CORE.d), vx(CORE.x + CORE.w)(CORE.z, CORE.z + CORE.d));
  for (let i = 1; i < 6; i++) segs.push(vx(CORE.x + (CORE.w / 6) * i)(CORE.z, CORE.z + CORE.d));
  for (const s of STAIRS) segs.push(...rectWalls(s).filter((w) => !(w.z1 === s.z + s.d && w.z2 === s.z + s.d)));
  // B1 plant rooms, each with a door onto the plant hall.
  if (isPlantFloor(floorId)) {
    for (const r of ROOMS.filter((r) => r.floorId === 'B1' && ROOM_PLATE[r.id])) {
      const p = ROOM_PLATE[r.id];
      segs.push(...rectWalls(p, { side: p.z < CORRIDOR.z0 ? 's' : 'n', w: 3 }));
    }
    segs.push(vx(PLANT.w)(0, CORRIDOR.z0), vx(PLANT.w)(CORRIDOR.z1, PLATE_D));
  }
  // Perimeter (low parapet inside the curtain wall).
  segs.push(...rectWalls({ x: 0, z: 0, w: PLATE_W, d: PLATE_D }, { side: 's', at: 69, w: 4 }));
  return segs;
}

/** Text labels for plant rooms and cores on one floor. */
export function roomLabelsForFloor(floorId: string): RoomLabel[] {
  const out: RoomLabel[] = [
    { x: CORE.x + CORE.w / 2, z: CORE.z + CORE.d / 2, text: 'Lifts', kind: 'core' },
    ...STAIRS.map((s, i) => ({ x: s.x + s.w / 2, z: s.z + s.d / 2, text: `Stair ${i === 0 ? 'W' : 'E'}`, kind: 'core' as const })),
  ];
  if (isPlantFloor(floorId)) {
    for (const r of ROOMS.filter((r) => r.floorId === 'B1' && ROOM_PLATE[r.id])) {
      const p = ROOM_PLATE[r.id];
      out.push({ x: p.x + p.w / 2, z: p.z < CORRIDOR.z0 ? p.z + p.d + 1 : p.z - 1, text: r.name, kind: 'plant' });
    }
  }
  return out;
}

/** Areas beds must keep clear of on a floor: cores and the corner each AHU stands in. */
function bedBlocks(floorId: string): Rect[] {
  const level = FLOORS.find((f) => f.id === floorId)?.level;
  const ahus = PLACEMENTS.filter((p) => p.level === level && p.asset.type === 'Air handling unit').map((p) => ({ x: p.x - 4, z: p.z - 3.5, w: 8, d: 7 }));
  return [...BLOCKS.map((b) => ({ x: b.x - 1, z: b.z - 1, w: b.w + 2, d: b.d + 1 })), ...ahus];
}
const overlaps = (x: number, z: number, r: Rect) => x > r.x - 0.8 && x < r.x + r.w + 0.8 && z > r.z - 1.3 && z < r.z + r.d + 1.3;

const BED_DX = 2.5;
const BED_DZ = 3.6;
/** Bed slots for a department, filled south of the corridor first, then north. */
function deptSlots(d: Department): { x: number; z: number }[] {
  const blocks = bedBlocks(d.floorId);
  const slots: { x: number; z: number }[] = [];
  const rooms = roomsOf(d).sort((a, b) => (a.band === b.band ? a.rect.x - b.rect.x : a.band === 's' ? -1 : 1));
  for (const { rect } of rooms) {
    const cols = Math.floor((rect.w - 1.6) / BED_DX);
    const rows = Math.floor((rect.d - 1.4) / BED_DZ);
    const x0 = rect.x + (rect.w - (cols - 1) * BED_DX) / 2;
    const z0 = rect.z + (rect.d - (rows - 1) * BED_DZ) / 2;
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const x = x0 + c * BED_DX;
        const z = z0 + r * BED_DZ;
        if (!blocks.some((b) => overlaps(x, z, b))) slots.push({ x, z });
      }
  }
  return slots;
}

/** Plate position of every configured bed, by ward: index i is the ward's i-th bed. */
export const BED_SLOTS: Map<string, { x: number; z: number }[]> = (() => {
  const out = new Map<string, { x: number; z: number }[]>();
  for (const d of DEPARTMENTS) {
    const slots = deptSlots(d);
    let k = 0;
    for (const w of WARDS.filter((w) => w.departmentId === d.id)) {
      out.set(w.id, slots.slice(k, k + w.configuredBeds));
      k += w.configuredBeds;
    }
  }
  return out;
})();

export const WALLS: Map<string, Seg[]> = new Map(FLOORS.map((f) => [f.id, wallsForFloor(f.id)]));
export const ROOM_LABELS: Map<string, RoomLabel[]> = new Map(FLOORS.map((f) => [f.id, roomLabelsForFloor(f.id)]));

/** Floor the finder focuses for a placement: a floor ID, or RF for the roof. */
export function floorIdOfLevel(level: number): string {
  return level === ROOF_LEVEL ? 'RF' : (FLOORS.find((f) => f.level === level)?.id ?? 'L0');
}

/** Plain-language location of a placement, for the finder and labels. */
export function whereIs(p: AssetPlacement): string {
  const a = p.asset;
  const fl = floorIdOfLevel(p.level);
  const room = roomById.get(a.locationId);
  if (a.subsystem === 'lifts') return `Lift core shaft ${a.id.slice(-1)} · motor room on roof`;
  if (room) return `${room.name}${fl === 'RF' ? ' · Roof' : ` · ${fl}`}`;
  const dept = a.departmentId ? deptById.get(a.departmentId) : undefined;
  if (dept && a.type === 'Air handling unit') return `${dept.name} plant corner · ${fl}`;
  if (dept) return `${dept.name} corridor wall · ${fl}`;
  if (a.id === 'FACP-1') return `Reception corridor · ${fl}`;
  if (a.subsystem === 'water') return `East riser, corridor wall · ${fl}`;
  if (a.subsystem === 'fire') return `West stair lobby · ${fl}`;
  return fl;
}
