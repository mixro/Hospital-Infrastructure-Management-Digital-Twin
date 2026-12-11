/**
 * Seed: the fictional "Meridian Referral Hospital".
 *
 * Everything here is synthetic demonstration data. It does not represent any
 * real hospital. Change the structure here (or later in Administration) and
 * every module follows, because they all read these records by ID.
 */
import type { Department, Floor, Hospital, Room, Ward } from '@/domain/types';

export const HOSPITAL: Hospital = {
  id: 'MRH',
  name: 'Meridian Referral Hospital',
  shortName: 'Meridian RH',
  fictional: true,
  timezone: 'UTC', // display zone comes from each user's settings
  sites: [
    {
      id: 'MRH-MAIN',
      name: 'Main campus',
      buildings: [{ id: 'BLD-A', name: 'Block A (clinical tower)', floors: [] }],
    },
  ],
};

export const FLOORS: Floor[] = [
  { id: 'B1', buildingId: 'BLD-A', level: -1, name: 'Plant level (B1)' },
  { id: 'L0', buildingId: 'BLD-A', level: 0, name: 'Ground floor' },
  { id: 'L1', buildingId: 'BLD-A', level: 1, name: 'First floor' },
  { id: 'L2', buildingId: 'BLD-A', level: 2, name: 'Second floor' },
  { id: 'L3', buildingId: 'BLD-A', level: 3, name: 'Third floor' },
  { id: 'L4', buildingId: 'BLD-A', level: 4, name: 'Fourth floor' },
];
HOSPITAL.sites[0].buildings[0].floors = FLOORS;

// Plate coordinates: floor plate is 100 × 60 units, x across, z deep.
export const DEPARTMENTS: Department[] = [
  { id: 'PLT', name: 'Central plant', floorId: 'B1', critical: false, plate: { x: 0, z: 0, w: 70, d: 60 } },
  { id: 'SUP', name: 'Kitchen & laundry', floorId: 'B1', critical: false, plate: { x: 70, z: 0, w: 30, d: 60 } },

  { id: 'ED', name: 'Emergency department', floorId: 'L0', critical: true, plate: { x: 0, z: 0, w: 30, d: 60 } },
  { id: 'RCP', name: 'Reception & admissions', floorId: 'L0', critical: false, plate: { x: 30, z: 30, w: 25, d: 30 } },
  { id: 'LAB', name: 'Laboratory', floorId: 'L0', critical: false, plate: { x: 30, z: 0, w: 25, d: 30 } },
  { id: 'IMG', name: 'Imaging', floorId: 'L0', critical: false, plate: { x: 55, z: 0, w: 25, d: 60 } },
  { id: 'PHA', name: 'Pharmacy', floorId: 'L0', critical: false, plate: { x: 80, z: 0, w: 20, d: 60 } },

  { id: 'GMW', name: 'General medicine', floorId: 'L1', critical: false, plate: { x: 0, z: 0, w: 40, d: 60 } },
  { id: 'GSW', name: 'General surgery & orthopaedics', floorId: 'L1', critical: false, plate: { x: 40, z: 0, w: 35, d: 60 } },
  { id: 'OPD', name: 'Outpatients', floorId: 'L1', critical: false, plate: { x: 75, z: 0, w: 25, d: 60 } },

  { id: 'ICU', name: 'Intensive care unit', floorId: 'L2', critical: true, plate: { x: 0, z: 0, w: 30, d: 60 } },
  { id: 'HDU', name: 'High dependency unit', floorId: 'L2', critical: true, plate: { x: 30, z: 0, w: 20, d: 60 } },
  { id: 'THR', name: 'Operating theatres', floorId: 'L2', critical: true, plate: { x: 50, z: 0, w: 50, d: 60 } },

  { id: 'MAT', name: 'Maternity', floorId: 'L3', critical: true, plate: { x: 0, z: 0, w: 40, d: 60 } },
  { id: 'PAE', name: 'Paediatrics', floorId: 'L3', critical: false, plate: { x: 40, z: 0, w: 35, d: 60 } },
  { id: 'NIC', name: 'Neonatal ICU', floorId: 'L3', critical: true, plate: { x: 75, z: 0, w: 25, d: 60 } },

  { id: 'SPC', name: 'Specialist wards', floorId: 'L4', critical: false, plate: { x: 0, z: 0, w: 55, d: 60 } },
  { id: 'ADM', name: 'Administration', floorId: 'L4', critical: false, plate: { x: 55, z: 0, w: 30, d: 60 } },
  { id: 'ITC', name: 'IT & communications', floorId: 'L4', critical: true, plate: { x: 85, z: 0, w: 15, d: 60 } },
];

const W = (
  code: string,
  name: string,
  departmentId: string,
  configuredBeds: number,
  warn = 95,
  crit = 100,
): Ward => ({
  id: code,
  code,
  name,
  departmentId,
  floorId: DEPARTMENTS.find((d) => d.id === departmentId)!.floorId,
  configuredBeds,
  warnOccupancyPct: warn,
  critOccupancyPct: crit,
});

/** 520 configured beds across 22 wards. */
export const WARDS: Ward[] = [
  W('ED-OBS', 'Emergency observation', 'ED', 24, 95, 100),
  W('MED-A', 'Medical ward A', 'GMW', 32),
  W('MED-B', 'Medical ward B', 'GMW', 32),
  W('MED-C', 'Medical ward C', 'GMW', 32),
  W('MED-D', 'Medical ward D', 'GMW', 28),
  W('SUR-A', 'Surgical ward A', 'GSW', 32),
  W('SUR-B', 'Surgical ward B', 'GSW', 32),
  W('ORT-A', 'Orthopaedic ward', 'GSW', 28),
  W('ICU-A', 'Intensive care A', 'ICU', 16, 95, 100),
  W('ICU-B', 'Intensive care B', 'ICU', 12, 95, 100),
  W('HDU-A', 'High dependency', 'HDU', 16, 95, 100),
  W('REC', 'Theatre recovery', 'THR', 14, 90, 100),
  W('MAT-A', 'Antenatal ward', 'MAT', 28),
  W('MAT-B', 'Postnatal ward', 'MAT', 32),
  W('LDR', 'Labour suite', 'MAT', 14, 95, 100),
  W('PAE-A', 'Paediatric ward A', 'PAE', 28),
  W('PAE-B', 'Paediatric ward B', 'PAE', 24),
  W('NICU', 'Neonatal intensive care', 'NIC', 20, 95, 100),
  W('CAR', 'Cardiology ward', 'SPC', 28),
  W('ONC', 'Oncology ward', 'SPC', 28),
  W('REN', 'Renal ward', 'SPC', 20),
];

/** Target occupancy used only to generate the seeded starting state. */
export const WARD_TARGET_OCCUPANCY: Record<string, number> = {
  'ED-OBS': 0.79, ICU: 0.88, HDU: 0.81, REC: 0.5, LDR: 0.64, NICU: 0.85,
};

export const ROOMS: Room[] = [
  { id: 'RM-GEN', name: 'Generator room', floorId: 'B1', departmentId: 'PLT', kind: 'plant' },
  { id: 'RM-SWG', name: 'Transformer & switchgear room', floorId: 'B1', departmentId: 'PLT', kind: 'plant' },
  { id: 'RM-UPS', name: 'UPS & battery room', floorId: 'B1', departmentId: 'PLT', kind: 'plant' },
  { id: 'RM-WTR', name: 'Water plant room', floorId: 'B1', departmentId: 'PLT', kind: 'plant' },
  { id: 'RM-HVAC', name: 'HVAC plant room', floorId: 'B1', departmentId: 'PLT', kind: 'plant' },
  { id: 'RM-MGAS', name: 'Medical gas plant room', floorId: 'B1', departmentId: 'PLT', kind: 'plant' },
  { id: 'RM-ROOF', name: 'Roof plant & lift motor rooms', floorId: 'L4', kind: 'plant' },
];

export const deptById = new Map(DEPARTMENTS.map((d) => [d.id, d]));
export const floorById = new Map(FLOORS.map((f) => [f.id, f]));
export const wardById = new Map(WARDS.map((w) => [w.id, w]));
export const roomById = new Map(ROOMS.map((r) => [r.id, r]));

/** Human-readable location name for any location id (floor, department, ward or room). */
export function locationName(id: string | undefined): string {
  if (!id) return '–';
  const r = roomById.get(id);
  if (r) return `${floorById.get(r.floorId)?.name ?? r.floorId} · ${r.name}`;
  const d = deptById.get(id);
  if (d) return `${floorById.get(d.floorId)?.name ?? d.floorId} · ${d.name}`;
  const w = wardById.get(id);
  if (w) return `${floorById.get(w.floorId)?.name ?? w.floorId} · ${w.name}`;
  const f = floorById.get(id);
  if (f) return f.name;
  return id;
}
