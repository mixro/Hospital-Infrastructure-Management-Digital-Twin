/**
 * Seed: security, nurse call, cold storage, IT room cooling, lighting and energy metering.
 * All values are illustrative and configurable, like the rest of the fictional hospital.
 */
import type { Asset } from '@/domain/types';
import { WARDS } from './hospital';

const A = (id: string, name: string, subsystem: Asset['subsystem'], type: string, category: string, locationId: string, criticality: Asset['criticality'], extra: Partial<Asset> = {}): Asset => ({
  id, name, subsystem, type, category, locationId, criticality, dataSource: 'simulated', ...extra,
});

// ---------------------------------------------------------------- Security
export interface DoorSpec {
  id: string;
  name: string;
  locationId: string;
  floorId: string;
  /** Badge readings per minute at the busiest hour. */
  busy: number;
  /** Seconds the lock waits after a fire alarm. Baby units use a short delay to prevent abduction. */
  releaseDelayS: number;
  cameraId: string;
}
export const DOORS: DoorSpec[] = [
  { id: 'DOOR-ENT', name: 'Main entrance', locationId: 'RCP', floorId: 'L0', busy: 6, releaseDelayS: 0, cameraId: 'CAM-1' },
  { id: 'DOOR-ED', name: 'Emergency staff door', locationId: 'ED', floorId: 'L0', busy: 4, releaseDelayS: 0, cameraId: 'CAM-2' },
  { id: 'DOOR-PHA', name: 'Pharmacy store', locationId: 'PHA', floorId: 'L0', busy: 1, releaseDelayS: 0, cameraId: 'CAM-3' },
  { id: 'DOOR-ICU', name: 'Intensive care', locationId: 'ICU', floorId: 'L2', busy: 2.5, releaseDelayS: 0, cameraId: 'CAM-4' },
  { id: 'DOOR-THR', name: 'Operating theatres', locationId: 'THR', floorId: 'L2', busy: 2.5, releaseDelayS: 0, cameraId: 'CAM-5' },
  { id: 'DOOR-MAT', name: 'Maternity and babies', locationId: 'MAT', floorId: 'L3', busy: 2, releaseDelayS: 15, cameraId: 'CAM-6' },
  { id: 'DOOR-ITC', name: 'IT server room', locationId: 'ITC', floorId: 'L4', busy: 0.4, releaseDelayS: 0, cameraId: 'CAM-7' },
  { id: 'DOOR-PLT', name: 'Plant level', locationId: 'PLT', floorId: 'B1', busy: 0.8, releaseDelayS: 0, cameraId: 'CAM-8' },
];
export const SEC_FEED = 'LD-ITC-CRIT';

// ---------------------------------------------------------------- Cold storage and IT room
export interface FridgeSpec {
  id: string;
  name: string;
  contents: string;
  locationId: string;
  feed: string;
  sp: number;
  lo: number;
  hi: number;
  /** Temperature of the room around it. */
  roomC: number;
  /** Door openings per hour. */
  openings: number;
  defrost?: boolean;
}
export const FRIDGES: FridgeSpec[] = [
  { id: 'CS-BLD', name: 'Blood fridge', contents: 'red blood cells', locationId: 'LAB', feed: 'LD-LAB-ESS', sp: 4, lo: 2, hi: 6, roomC: 22, openings: 14 },
  { id: 'CS-VAC', name: 'Vaccine fridge', contents: 'vaccines, which must never freeze', locationId: 'PHA', feed: 'LD-LAB-ESS', sp: 5, lo: 2, hi: 8, roomC: 22, openings: 10 },
  { id: 'CS-PHA', name: 'Pharmacy cold room', contents: 'insulin and other medicines', locationId: 'PHA', feed: 'LD-LAB-ESS', sp: 5, lo: 2, hi: 8, roomC: 22, openings: 16 },
  { id: 'CS-PLS', name: 'Plasma freezer', contents: 'frozen plasma', locationId: 'LAB', feed: 'LD-LAB-ESS', sp: -30, lo: -40, hi: -25, roomC: 22, openings: 4, defrost: true },
  { id: 'CS-KIT', name: 'Kitchen cold room', contents: 'food for patients', locationId: 'SUP', feed: 'LD-SUP-N', sp: 2.5, lo: 0, hi: 6, roomC: 25, openings: 20, defrost: true },
];
export const IT_ROOM = 'ITR-1';
export const CRACS = ['CRAC-1', 'CRAC-2'];
export const COLD_CTL = 'DDC-COLD';
export const ITC_CTL = 'DDC-ITC';
export const CRAC_FEED = 'ESS-DB';
export const IT_KW = 18;

// ---------------------------------------------------------------- Lighting
export interface LightZone {
  id: string;
  name: string;
  floorId: string;
  /** Installed power with every lamp at full output. */
  kw: number;
  feed: string;
  /** Light level at full output without daylight, lux. */
  fullLux: number;
  /** Wanted light level, lux. */
  sp: number;
  /** Part of the outdoor light that reaches the desks. */
  daylight: number;
  control: 'daylight' | 'night' | 'occupancy' | 'dusk' | 'always';
  how: string;
}
export const LIGHT_ZONES: LightZone[] = [
  { id: 'LTG-WRD', name: 'Wards', floorId: 'L1', kw: 34, feed: 'LD-WRD-N', fullLux: 360, sp: 300, daylight: 0.0045, control: 'daylight', how: 'dims when daylight is enough' },
  { id: 'LTG-LOB', name: 'Entrance hall', floorId: 'L0', kw: 10, feed: 'LD-RCP-N', fullLux: 420, sp: 350, daylight: 0.009, control: 'daylight', how: 'dims when daylight is enough' },
  { id: 'LTG-COR', name: 'Corridors', floorId: 'L2', kw: 18, feed: 'LD-WRD-ESS', fullLux: 240, sp: 200, daylight: 0, control: 'night', how: 'dimmed at night so patients can sleep' },
  { id: 'LTG-OPD', name: 'Outpatients and offices', floorId: 'L1', kw: 26, feed: 'LD-OPD-N', fullLux: 560, sp: 500, daylight: 0.004, control: 'occupancy', how: 'on when people are there, in opening hours' },
  { id: 'LTG-THR', name: 'Theatres and critical care', floorId: 'L2', kw: 14, feed: 'LD-THR-ESS', fullLux: 1000, sp: 900, daylight: 0, control: 'always', how: 'never switched by the BMS' },
  { id: 'LTG-EXT', name: 'Outside and car park', floorId: 'L0', kw: 12, feed: 'LD-RCP-N', fullLux: 30, sp: 20, daylight: 1, control: 'dusk', how: 'on from dusk to dawn' },
];
export const EMERGENCY_LIGHTS = 'ELB-1';
export const LIGHT_CTL = 'LCP-1';

// ---------------------------------------------------------------- Energy
export const ENERGY = 'EMS-1';

export const SERVICE_ASSETS: Asset[] = [
  A('ACS-1', 'Access control panel', 'security', 'Access control panel', 'Access control', 'ITC', 4),
  ...DOORS.map((d) => A(d.id, d.name, 'security', 'Controlled door', 'Access control', d.locationId, d.releaseDelayS ? 5 : 3)),
  A('NVR-1', 'Video recorder', 'security', 'Video recorder', 'CCTV', 'ITC', 3),
  ...DOORS.map((d) => A(d.cameraId, `Camera, ${d.name.toLowerCase()}`, 'security', 'Camera', 'CCTV', d.locationId, 2)),
  A('NCS-1', 'Nurse call system', 'security', 'Nurse call server', 'Nurse call', 'ITC', 5),
  ...WARDS.map((w) => A(`NC-${w.id}`, `Nurse call, ${w.name.toLowerCase()}`, 'security', 'Nurse call station', 'Nurse call', w.departmentId, 4, { departmentId: w.departmentId })),
  ...FRIDGES.map((f) => A(f.id, f.name, 'cold', f.sp < -10 ? 'Freezer' : 'Medical refrigerator', 'Cold storage', f.locationId, f.id === 'CS-KIT' ? 3 : 5, { notes: `Holds ${f.contents}. Safe range ${f.lo} to ${f.hi} °C (illustrative).` })),
  A(IT_ROOM, 'IT server room', 'cold', 'Server room', 'IT cooling', 'ITC', 5, { rating: { heat: { value: IT_KW, unit: 'kW' } } }),
  ...CRACS.map((id, i) => A(id, `Computer room cooler ${i + 1}`, 'cold', 'Computer room air conditioner', 'IT cooling', 'ITC', 4, { rating: { cooling: { value: 24, unit: 'kW' } } })),
  ...LIGHT_ZONES.map((z) => A(z.id, `Lighting, ${z.name.toLowerCase()}`, 'lighting', 'Lighting zone', 'Lighting', z.floorId, z.control === 'always' ? 5 : 2, { rating: { installed: { value: z.kw, unit: 'kW' } } })),
  A(EMERGENCY_LIGHTS, 'Emergency lighting battery', 'lighting', 'Central battery system', 'Emergency lighting', 'RM-UPS', 5),
  A(ENERGY, 'Energy meter gateway', 'energy', 'Energy meter gateway', 'Metering', 'RM-SWG', 3),
];
