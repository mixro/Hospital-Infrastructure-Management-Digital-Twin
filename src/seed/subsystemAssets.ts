/**
 * Seed: HVAC, medical gas, water, lift and fire assets plus their configuration.
 *
 * Every limit below is an ILLUSTRATIVE, CONFIGURABLE placeholder. They are not
 * clinical, infection-control, medical-gas or fire-safety setpoints and must be
 * set by qualified facility personnel for any real use.
 */
import type { Asset } from '@/domain/types';

const A = (id: string, name: string, subsystem: Asset['subsystem'], type: string, category: string, locationId: string, criticality: Asset['criticality'], extra: Partial<Asset> = {}): Asset => ({
  id, name, subsystem, type, category, locationId, criticality, dataSource: 'simulated', ...extra,
});

// ---------------------------------------------------------------- HVAC
export interface AhuSpec {
  id: string;
  name: string;
  feed: string; // electrical load id that powers it
  /** Design supply air flow, m³/s. */
  flow: number;
  /** Outdoor air damper position while the fan runs, %. Theatres run on 100% outdoor air. */
  oaMinPct: number;
  /** Relative humidity limit the controller holds by over-cooling and reheating, %. */
  rhSet: number;
  /** Sensible room gain at design, expressed as the K of supply air temperature lift it causes. */
  gainK: number;
  /** Time schedule default. Clinical areas run 24 h. */
  schedule: { enabled: boolean; startH: number; stopH: number };
  zone: { id: string; name: string; departmentIds: string[]; tempSet: number; tempBand: [number, number]; rhBand: [number, number]; dpSetPa: number; dpMinPa?: number };
  floorId: string;
}
const H24 = { enabled: false, startH: 6, stopH: 20 };
export const AHUS: AhuSpec[] = [
  { id: 'AHU-THR', name: 'AHU theatres', feed: 'LD-THR-ESS', floorId: 'L2', flow: 6, oaMinPct: 100, rhSet: 55, gainK: 3, schedule: H24, zone: { id: 'HZ-THR', name: 'Theatre suite', departmentIds: ['THR'], tempSet: 20, tempBand: [18, 24], rhBand: [40, 60], dpSetPa: 25, dpMinPa: 15 } },
  { id: 'AHU-ICU', name: 'AHU ICU/HDU', feed: 'LD-ICU-ESS', floorId: 'L2', flow: 4, oaMinPct: 50, rhSet: 55, gainK: 3.5, schedule: H24, zone: { id: 'HZ-ICU', name: 'ICU & HDU', departmentIds: ['ICU', 'HDU'], tempSet: 22, tempBand: [20, 25], rhBand: [40, 60], dpSetPa: 10, dpMinPa: 5 } },
  { id: 'AHU-ED', name: 'AHU emergency', feed: 'LD-ED-ESS', floorId: 'L0', flow: 4, oaMinPct: 30, rhSet: 58, gainK: 4, schedule: H24, zone: { id: 'HZ-ED', name: 'Emergency department', departmentIds: ['ED'], tempSet: 22, tempBand: [20, 26], rhBand: [35, 65], dpSetPa: 0 } },
  { id: 'AHU-MAT', name: 'AHU maternity & NICU', feed: 'LD-MAT-ESS', floorId: 'L3', flow: 5, oaMinPct: 40, rhSet: 55, gainK: 3.5, schedule: H24, zone: { id: 'HZ-MAT', name: 'Maternity & NICU', departmentIds: ['MAT', 'NIC'], tempSet: 23, tempBand: [21, 26], rhBand: [40, 60], dpSetPa: 8, dpMinPa: 4 } },
  { id: 'AHU-WRD', name: 'AHU general wards', feed: 'LD-WRD-N', floorId: 'L1', flow: 12, oaMinPct: 25, rhSet: 60, gainK: 4, schedule: H24, zone: { id: 'HZ-WRD', name: 'General wards', departmentIds: ['GMW', 'GSW', 'PAE', 'SPC'], tempSet: 23, tempBand: [20, 27], rhBand: [30, 70], dpSetPa: 0 } },
  { id: 'AHU-OPD', name: 'AHU outpatients & admin', feed: 'LD-OPD-N', floorId: 'L1', flow: 8, oaMinPct: 25, rhSet: 60, gainK: 4, schedule: { enabled: true, startH: 6, stopH: 20 }, zone: { id: 'HZ-OPD', name: 'Outpatients & admin', departmentIds: ['OPD', 'ADM', 'RCP'], tempSet: 23, tempBand: [20, 28], rhBand: [30, 70], dpSetPa: 0 } },
];
/** Asset that owns the plant-wide sensors, setpoints and sequences. */
export const PLANT_ID = 'CHW-PLANT';
export const CHILLERS = [
  { id: 'CH-1', name: 'Chiller CH-1', kwCool: 700, feed: 'LD-CHL-N' },
  { id: 'CH-2', name: 'Chiller CH-2', kwCool: 700, feed: 'LD-CHL-N' },
];
/** Three pumps for two chillers: two duty, one standby. The standby starts when a duty pump fails. */
export const CHW_PUMPS = [1, 2, 3].map((n) => ({ id: `CHWP-${n}`, name: `Chilled water pump ${n}`, feed: 'LD-CHL-N' }));
export const CW_PUMPS = [1, 2, 3].map((n) => ({ id: `CWP-${n}`, name: `Condenser water pump ${n}`, feed: 'LD-CHL-N' }));
export const TOWERS = [
  { id: 'CT-1', name: 'Cooling tower CT-1', kwReject: 880, feed: 'LD-CHL-N' },
  { id: 'CT-2', name: 'Cooling tower CT-2', kwReject: 880, feed: 'LD-CHL-N' },
];

// ---------------------------------------------------------------- Medical gas
export type GasKind = 'O2' | 'AIR' | 'VAC' | 'SA7' | 'N2O';
export const GAS_LABEL: Record<GasKind, string> = { O2: 'Oxygen', AIR: 'Medical air', VAC: 'Medical vacuum', SA7: 'Surgical air', N2O: 'Nitrous oxide' };
/** Gases piped to an area. Theatres also have surgical air for tools and nitrous oxide for anaesthesia. */
export const GASES_IN = (zoneId: string): GasKind[] => (zoneId === 'MGZ-THR' ? ['O2', 'AIR', 'VAC', 'SA7', 'N2O'] : ['O2', 'AIR', 'VAC']);
export const GAS_ZONES = [
  { id: 'MGZ-ICU', name: 'ICU & HDU', departmentIds: ['ICU', 'HDU'], floorId: 'L2' },
  { id: 'MGZ-THR', name: 'Theatres', departmentIds: ['THR'], floorId: 'L2' },
  { id: 'MGZ-ED', name: 'Emergency', departmentIds: ['ED'], floorId: 'L0' },
  { id: 'MGZ-MAT', name: 'Maternity & NICU', departmentIds: ['MAT', 'NIC'], floorId: 'L3' },
  { id: 'MGZ-WRD', name: 'Wards', departmentIds: ['GMW', 'GSW', 'PAE', 'SPC'], floorId: 'L1' },
];
/**
 * Pipeline pressures and alarm limits, kPa (vacuum: kPa below atmosphere). Nominal values follow common
 * hospital practice, 400 kPa for gases patients breathe and 700 kPa for surgical tools, with alarms at 20 %.
 */
export const GAS_LIMITS: Record<GasKind, { nominal: number; lo: number; hi: number; unit: string }> = {
  O2: { nominal: 410, lo: 320, hi: 480, unit: 'kPa' },
  AIR: { nominal: 400, lo: 320, hi: 480, unit: 'kPa' },
  VAC: { nominal: 60, lo: 48, hi: 90, unit: 'kPa vac' },
  SA7: { nominal: 700, lo: 560, hi: 840, unit: 'kPa' },
  N2O: { nominal: 400, lo: 320, hi: 480, unit: 'kPa' },
};
export const GAS_FEED = 'LD-MGAS';
export const COMPRESSORS = [1, 2, 3].map((n) => ({ id: `AC-${n}`, name: `Medical air compressor AC-${n}` }));
export const VAC_PUMPS = [1, 2, 3].map((n) => ({ id: `VP-${n}`, name: `Vacuum pump VP-${n}` }));

// ---------------------------------------------------------------- Water
/** Assets that own the water controllers' setpoints, loops and shared sensors. */
export const WATER_CTL = 'WTR-CTRL';
export const HWS_CTL = 'HWS-CTRL';
export const WATER = {
  tanks: [
    { id: 'TK-1', name: 'Ground storage tank TK-1', capacityM3: 500, initialPct: 78 },
    { id: 'TK-2', name: 'Roof break tank TK-2', capacityM3: 120, initialPct: 72 },
  ],
  pumps: [
    { id: 'TP-1', name: 'Transfer pump TP-1', role: 'transfer' as const, room: 'RM-WTR' },
    { id: 'TP-2', name: 'Transfer pump TP-2', role: 'transfer' as const, room: 'RM-WTR' },
    { id: 'BP-1', name: 'Booster pump BP-1', role: 'booster' as const, room: 'RM-ROOF' },
    { id: 'BP-2', name: 'Booster pump BP-2', role: 'booster' as const, room: 'RM-ROOF' },
    { id: 'HWP-1', name: 'Hot water return pump HWP-1', role: 'hot' as const, room: 'RM-WTR' },
    { id: 'HWP-2', name: 'Hot water return pump HWP-2', role: 'hot' as const, room: 'RM-WTR' },
    { id: 'SP-1', name: 'Sewage pump SP-1', role: 'sewage' as const, room: 'RM-WTR' },
    { id: 'SP-2', name: 'Sewage pump SP-2', role: 'sewage' as const, room: 'RM-WTR' },
  ],
  /** Hot water storage heaters (calorifiers), each with its own electric heater. */
  calorifiers: [
    { id: 'CAL-1', name: 'Hot water calorifier CAL-1', volumeM3: 3, kw: 90 },
    { id: 'CAL-2', name: 'Hot water calorifier CAL-2', volumeM3: 3, kw: 90 },
  ],
  feed: 'LD-WTR-ESS',
  heatFeed: 'LD-HWS-N',
  transferM3h: 45,
  sumpM3: 6,
  sewagePumpM3h: 30,
  zones: [
    { id: 'WZ-L0', name: 'Ground floor', floorId: 'L0', share: 0.24 },
    { id: 'WZ-L1', name: 'First floor', floorId: 'L1', share: 0.2 },
    { id: 'WZ-L2', name: 'Second floor', floorId: 'L2', share: 0.18 },
    { id: 'WZ-L3', name: 'Third floor', floorId: 'L3', share: 0.2 },
    { id: 'WZ-L4', name: 'Fourth floor', floorId: 'L4', share: 0.1 },
    { id: 'WZ-B1', name: 'Plant, kitchen & laundry', floorId: 'B1', share: 0.08 },
  ],
  /** Most the inlet can pass with its valve fully open. */
  mainsFlowM3h: 45,
  /** Base hospital demand (m³/h) before the daily profile is applied. */
  baseDemandM3h: 26,
};

// ---------------------------------------------------------------- Lifts
export const LIFTS = [
  { id: 'LIFT-1', name: 'Bed lift 1', kind: 'bed', feed: 'LD-LIFT-ESS', serves: [-1, 0, 1, 2, 3, 4] },
  { id: 'LIFT-2', name: 'Bed lift 2', kind: 'bed', feed: 'LD-LIFT-ESS', serves: [-1, 0, 1, 2, 3, 4] },
  { id: 'LIFT-3', name: 'Passenger lift 3', kind: 'passenger', feed: 'LD-OPD-N', serves: [0, 1, 2, 3, 4] },
  { id: 'LIFT-4', name: 'Passenger lift 4', kind: 'passenger', feed: 'LD-OPD-N', serves: [0, 1, 2, 3, 4] },
  { id: 'LIFT-5', name: 'Service lift 5', kind: 'service', feed: 'LD-SUP-N', serves: [-1, 0, 1, 2, 3, 4] },
  { id: 'LIFT-6', name: 'Passenger lift 6', kind: 'passenger', feed: 'LD-OPD-N', serves: [0, 1, 2, 3, 4], inMaintenance: true },
];

// ---------------------------------------------------------------- Fire
export const FIRE_ZONES = [
  { id: 'FZ-B1', name: 'Plant level', floorId: 'B1', smoke: 42, heat: 18, mcp: 8, sounders: 12 },
  { id: 'FZ-L0', name: 'Ground floor', floorId: 'L0', smoke: 96, heat: 10, mcp: 14, sounders: 22 },
  { id: 'FZ-L1', name: 'First floor', floorId: 'L1', smoke: 104, heat: 6, mcp: 12, sounders: 20 },
  { id: 'FZ-L2', name: 'Second floor', floorId: 'L2', smoke: 88, heat: 8, mcp: 12, sounders: 18 },
  { id: 'FZ-L3', name: 'Third floor', floorId: 'L3', smoke: 92, heat: 6, mcp: 12, sounders: 20 },
  { id: 'FZ-L4', name: 'Fourth floor', floorId: 'L4', smoke: 80, heat: 12, mcp: 10, sounders: 16 },
];

/** Which air handling units serve each floor: they stop when that floor is in alarm. */
export const AHUS_ON = (floorId: string) => AHUS.filter((a) => a.floorId === floorId).map((a) => a.id);
export const STAIR_FANS = [
  { id: 'SPF-1', name: 'Stair pressurisation fan, west stair' },
  { id: 'SPF-2', name: 'Stair pressurisation fan, east stair' },
];
export const SMOKE_DAMPERS = FIRE_ZONES.filter((z) => z.floorId !== 'B1').map((z) => ({ id: `SD-${z.floorId}`, name: `Smoke dampers, ${z.name.toLowerCase()}`, floorId: z.floorId }));

export const SUBSYSTEM_ASSETS: Asset[] = [
  ...CHILLERS.map((c) => A(c.id, c.name, 'hvac', 'Water-cooled chiller', 'Cooling plant', 'RM-HVAC', 3, { rating: { cooling: { value: c.kwCool, unit: 'kW' } }, manufacturer: 'Synthetic Cooling', model: 'WC-700', plate: { x: 20, z: 15 } })),
  A(PLANT_ID, 'Chilled water plant controller', 'hvac', 'Plant controller', 'Controls', 'RM-HVAC', 4),
  ...CHW_PUMPS.map((p) => A(p.id, p.name, 'hvac', 'Chilled water pump', 'Cooling plant', 'RM-HVAC', 3)),
  ...CW_PUMPS.map((p) => A(p.id, p.name, 'hvac', 'Condenser water pump', 'Cooling plant', 'RM-HVAC', 3)),
  ...TOWERS.map((c) => A(c.id, c.name, 'hvac', 'Cooling tower', 'Heat rejection', 'RM-ROOF', 3, { rating: { rejection: { value: c.kwReject, unit: 'kW' } } })),
  ...AHUS.map((a) => A(a.id, a.name, 'hvac', 'Air handling unit', 'Air handling', a.floorId, a.zone.departmentIds.some((d) => ['THR', 'ICU', 'NIC'].includes(d)) ? 5 : 3, { departmentId: a.zone.departmentIds[0], notes: `Serves zone ${a.zone.name}. Environmental limits are illustrative placeholders.` })),
  A('O2-VIE', 'Liquid oxygen VIE', 'medical_gas', 'Vacuum-insulated evaporator', 'Oxygen supply', 'RM-MGAS', 5, { rating: { capacity: { value: 10000, unit: 'L LOX' } }, plate: { x: 55, z: 50 } }),
  A('O2-MAN', 'Oxygen manifold (reserve banks A/B)', 'medical_gas', 'Cylinder manifold', 'Oxygen reserve', 'RM-MGAS', 5, { plate: { x: 60, z: 50 } }),
  A('N2O-MAN', 'Nitrous oxide manifold', 'medical_gas', 'Cylinder manifold', 'Anaesthetic gas', 'RM-MGAS', 4),
  A('AIR-MAN', 'Medical air reserve manifold', 'medical_gas', 'Cylinder manifold', 'Medical air', 'RM-MGAS', 5),
  ...COMPRESSORS.map((c) => A(c.id, c.name, 'medical_gas', 'Air compressor', 'Medical air', 'RM-MGAS', 4)),
  ...VAC_PUMPS.map((c) => A(c.id, c.name, 'medical_gas', 'Vacuum pump', 'Medical vacuum', 'RM-MGAS', 4)),
  A('MA-1', 'Medical air compressor plant', 'medical_gas', 'Compressor plant', 'Medical air', 'RM-MGAS', 5, { plate: { x: 50, z: 40 } }),
  A('VAC-1', 'Medical vacuum plant', 'medical_gas', 'Vacuum plant', 'Medical vacuum', 'RM-MGAS', 5, { plate: { x: 60, z: 40 } }),
  ...GAS_ZONES.map((z) => A(z.id, `Medical gas zone ${z.name}`, 'medical_gas', 'Pipeline zone & area alarm panel', 'Distribution', z.floorId, 5, { departmentId: z.departmentIds[0] })),
  A('WM-1', 'Municipal water connection', 'water', 'Mains connection & meter', 'Supply', 'RM-WTR', 4, { plate: { x: 5, z: 50 } }),
  ...WATER.tanks.map((t) => A(t.id, t.name, 'water', 'Storage tank', 'Storage', t.id === 'TK-1' ? 'RM-WTR' : 'RM-ROOF', 4, { rating: { capacity: { value: t.capacityM3, unit: 'm³' } }, plate: t.id === 'TK-1' ? { x: 10, z: 45 } : { x: 50, z: 30 } })),
  ...WATER.pumps.map((p) => A(p.id, p.name, 'water', { transfer: 'Transfer pump', booster: 'Booster pump', hot: 'Hot water return pump', sewage: 'Sewage pump' }[p.role], 'Pumping', p.room, p.role === 'sewage' ? 3 : 4)),
  A(WATER_CTL, 'Water plant controller', 'water', 'Plant controller', 'Controls', 'RM-WTR', 4),
  A(HWS_CTL, 'Hot water controller', 'water', 'Plant controller', 'Controls', 'RM-WTR', 4),
  ...WATER.calorifiers.map((c) => A(c.id, c.name, 'water', 'Calorifier', 'Hot water', 'RM-WTR', 4, { rating: { volume: { value: c.volumeM3, unit: 'm³' }, heater: { value: c.kw, unit: 'kW' } } })),
  A('SUMP-1', 'Basement sewage sump', 'water', 'Sump', 'Drainage', 'RM-WTR', 3),
  A('UV-1', 'Filtration & UV treatment', 'water', 'Treatment skid', 'Treatment', 'RM-WTR', 3, { plate: { x: 28, z: 50 } }),
  ...WATER.zones.map((z) => A(z.id, `Water zone ${z.name}`, 'water', 'Distribution zone', 'Distribution', z.floorId, 3)),
  ...LIFTS.map((l, i) => A(l.id, l.name, 'lifts', `${l.kind[0].toUpperCase()}${l.kind.slice(1)} lift`, 'Vertical transport', 'RM-ROOF', l.kind === 'bed' ? 4 : 2, { plate: { x: 46 + i * 3, z: 28 } })),
  A('LGC-1', 'Lift group controller', 'lifts', 'Group controller', 'Vertical transport', 'RM-ROOF', 4),
  A('FACP-1', 'Main fire alarm control panel', 'fire', 'Addressable fire panel', 'Fire detection', 'L0', 5, { plate: { x: 40, z: 55 } }),
  A('FP-1', 'Fire pump FP-1', 'fire', 'Electric fire pump', 'Suppression', 'RM-WTR', 5, { plate: { x: 35, z: 50 } }),
  A('FP-J', 'Jockey pump', 'fire', 'Pressure maintenance pump', 'Suppression', 'RM-WTR', 4, { plate: { x: 38, z: 50 } }),
  ...STAIR_FANS.map((f) => A(f.id, f.name, 'fire', 'Stair pressurisation fan', 'Smoke control', 'RM-ROOF', 5)),
  ...SMOKE_DAMPERS.map((d) => A(d.id, d.name, 'fire', 'Smoke damper group', 'Smoke control', d.floorId, 5)),
  ...FIRE_ZONES.map((z) => A(z.id, `Fire detection zone ${z.name}`, 'fire', 'Detection zone', 'Fire detection', z.floorId, 5)),
];
