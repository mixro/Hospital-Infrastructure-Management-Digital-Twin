/**
 * Seed: illustrative electrical architecture for the fictional hospital.
 *
 * All ratings, loads and the arrangement itself are CONFIGURABLE ASSUMPTIONS
 * for demonstration. They are not engineering recommendations or verified
 * hospital specifications. Real protection, transfer logic, generator sizing,
 * UPS autonomy and load classification must be validated by qualified
 * engineers against the real facility design and applicable standards.
 */
import type { Asset, ElecLink, ElecNode, ElectricalTopology, Load } from '@/domain/types';

export interface GeneratorSpec {
  id: string;
  kva: number;
  pf: number;
  fuelTankL: number;
  initialFuelPct: number;
  breakerNodeId: string;
}

export interface UpsSpec {
  id: string;
  kva: number;
  pf: number;
  batteryKwh: number;
}

export interface TransformerSpec {
  id: string;
  kva: number;
  breakerNodeId: string;
}

export interface ElectricalConfig {
  topology: ElectricalTopology;
  generators: GeneratorSpec[];
  upses: UpsSpec[];
  transformers: TransformerSpec[];
  /** Breaker that joins the two switchboard sections, and the sections it joins. */
  couplerNodeId: string;
  sections: [string, string];
  atsIds: string[];
  gridNodeId: string;
  nominalV: number;
  nominalHz: number;
  /** SVG viewBox size for the single-line diagram. */
  sld: { w: number; h: number };
}

const N = (id: string, kind: ElecNode['kind'], name: string, x: number, y: number, extra: Partial<ElecNode> = {}): ElecNode => ({
  id,
  kind,
  name,
  nominalV: 400,
  assetId: ['breaker', 'load'].includes(kind) ? undefined : id,
  layout: { x, y },
  ...extra,
});

const nodes: ElecNode[] = [
  N('GRID', 'grid', 'National grid incomer', 220, 44, { nominalV: 11000 }),
  N('Q-INC', 'breaker', '11 kV incomer breaker', 220, 104),
  N('TX-1', 'transformer', 'Transformer TX-1', 70, 200),
  N('TX-2', 'transformer', 'Transformer TX-2', 370, 200),
  N('Q-T1', 'breaker', 'TX-1 low voltage breaker', 70, 262),
  N('Q-T2', 'breaker', 'TX-2 low voltage breaker', 370, 262),
  N('Q-BC', 'breaker', 'Bus coupler', 285, 316, { layout: { x: 285, y: 316, tie: ['MLVS-A', 'MLVS-B'] } }),
  N('MLVS-A', 'bus', 'Main LV switchboard, section A', 135, 316, { layout: { x: 135, y: 316, w: 230 } }),
  N('MLVS-B', 'bus', 'Main LV switchboard, section B', 435, 316, { layout: { x: 435, y: 316, w: 230 } }),
  N('Q-NE', 'breaker', 'NE-DB feeder breaker', 135, 372),
  N('NE-DB', 'bus', 'Non-essential board NE-DB', 175, 424, { layout: { x: 175, y: 424, w: 310 } }),
  N('Q-ATS1N', 'breaker', 'ATS-1 normal feeder', 470, 372),
  N('GEN-1', 'generator', 'Generator GEN-1', 760, 60),
  N('GEN-2', 'generator', 'Generator GEN-2', 960, 60),
  N('Q-G1', 'breaker', 'GEN-1 breaker', 760, 142),
  N('Q-G2', 'breaker', 'GEN-2 breaker', 960, 142),
  N('GEN-BUS', 'bus', 'Generator bus', 860, 212, { layout: { x: 860, y: 212, w: 330, label: 'below' } }),
  N('ATS-1', 'ats', 'ATS-1 essential', 600, 440),
  N('ESS-DB', 'bus', 'Essential board ESS-DB', 820, 520, { layout: { x: 820, y: 520, w: 800 } }),
  N('UPS-1', 'ups', 'UPS-1 (ICU, ED, NICU)', 890, 584),
  N('UPS-2', 'ups', 'UPS-2 (theatres, IT)', 1120, 584),
  N('CR-DB-1', 'bus', 'Critical board CR-DB-1', 890, 648, { layout: { x: 890, y: 648, w: 210 } }),
  N('CR-DB-2', 'bus', 'Critical board CR-DB-2', 1120, 648, { layout: { x: 1120, y: 648, w: 210 } }),
];

/**
 * Two transformers each feed one section of the main switchboard. The bus coupler joins the sections
 * when only one transformer is available. It is written as a second, lower-priority feed to both sections.
 */
const links: ElecLink[] = [
  { id: 'l-grid', from: 'GRID', to: 'Q-INC' },
  { id: 'l-inc1', from: 'Q-INC', to: 'TX-1' },
  { id: 'l-inc2', from: 'Q-INC', to: 'TX-2' },
  { id: 'l-tx1', from: 'TX-1', to: 'Q-T1' },
  { id: 'l-tx2', from: 'TX-2', to: 'Q-T2' },
  { id: 'l-qt1', from: 'Q-T1', to: 'MLVS-A' },
  { id: 'l-qt2', from: 'Q-T2', to: 'MLVS-B' },
  { id: 'l-bc1', from: 'Q-T1', to: 'Q-BC', role: 'backup' },
  { id: 'l-bc2', from: 'Q-T2', to: 'Q-BC', role: 'backup' },
  { id: 'l-bca', from: 'Q-BC', to: 'MLVS-A', role: 'backup' },
  { id: 'l-bcb', from: 'Q-BC', to: 'MLVS-B', role: 'backup' },
  { id: 'l-qne', from: 'MLVS-A', to: 'Q-NE' },
  { id: 'l-ne', from: 'Q-NE', to: 'NE-DB' },
  { id: 'l-qatsn', from: 'MLVS-B', to: 'Q-ATS1N' },
  { id: 'l-atsn', from: 'Q-ATS1N', to: 'ATS-1', role: 'normal' },
  { id: 'l-g1', from: 'GEN-1', to: 'Q-G1' },
  { id: 'l-g2', from: 'GEN-2', to: 'Q-G2' },
  { id: 'l-qg1', from: 'Q-G1', to: 'GEN-BUS' },
  { id: 'l-qg2', from: 'Q-G2', to: 'GEN-BUS' },
  { id: 'l-atse', from: 'GEN-BUS', to: 'ATS-1', role: 'emergency' },
  { id: 'l-ess', from: 'ATS-1', to: 'ESS-DB' },
  { id: 'l-ups1', from: 'ESS-DB', to: 'UPS-1' },
  { id: 'l-ups2', from: 'ESS-DB', to: 'UPS-2' },
  { id: 'l-cr1', from: 'UPS-1', to: 'CR-DB-1' },
  { id: 'l-cr2', from: 'UPS-2', to: 'CR-DB-2' },
];

const boardOf: Record<string, string> = {};
const L = (
  id: string,
  board: string,
  name: string,
  kw: number,
  cls: Load['cls'],
  departmentIds: string[],
  shedPriority?: number,
): Load => {
  boardOf[id] = board;
  return { id, nodeId: id, name, kw, pf: 0.9, cls, departmentIds, shedPriority };
};

const loads: Load[] = [
  // Critical, UPS-backed
  L('LD-ICU-CRIT', 'CR-DB-1', 'ICU & HDU bedside power', 32, 'critical_ups', ['ICU', 'HDU']),
  L('LD-ED-CRIT', 'CR-DB-1', 'ED resuscitation bays', 10, 'critical_ups', ['ED']),
  L('LD-NIC-CRIT', 'CR-DB-1', 'NICU incubators & monitors', 12, 'critical_ups', ['NIC']),
  L('LD-THR-CRIT', 'CR-DB-2', 'Theatre critical power', 26, 'critical_ups', ['THR']),
  L('LD-ITC-CRIT', 'CR-DB-2', 'IT, nurse call & comms', 18, 'critical_ups', ['ITC']),
  // Essential, generator-backed (lower shedPriority is shed first)
  L('LD-MGAS', 'ESS-DB', 'Medical gas plant', 30, 'essential_gen', ['PLT']),
  L('LD-FIRE', 'ESS-DB', 'Fire pumps & life safety', 8, 'essential_gen', ['PLT']),
  L('LD-ED-ESS', 'ESS-DB', 'ED essential power & lighting', 50, 'essential_gen', ['ED']),
  L('LD-ICU-ESS', 'ESS-DB', 'ICU/HDU HVAC & power', 55, 'essential_gen', ['ICU', 'HDU']),
  L('LD-THR-ESS', 'ESS-DB', 'Theatre HVAC & power', 70, 'essential_gen', ['THR']),
  L('LD-MAT-ESS', 'ESS-DB', 'Maternity & NICU essential', 35, 'essential_gen', ['MAT', 'NIC']),
  L('LD-WTR-ESS', 'ESS-DB', 'Water booster pumps', 15, 'sheddable', ['PLT'], 6),
  L('LD-LAB-ESS', 'ESS-DB', 'Lab & pharmacy cold chain', 30, 'sheddable', ['LAB', 'PHA'], 5),
  L('LD-IMG-ESS', 'ESS-DB', 'Imaging essential (X-ray, CT)', 25, 'sheddable', ['IMG'], 4),
  L('LD-LIFT-ESS', 'ESS-DB', 'Bed lifts', 30, 'sheddable', ['PLT'], 3),
  L('LD-WRD-ESS', 'ESS-DB', 'Ward essential lighting & sockets', 40, 'sheddable', ['GMW', 'GSW', 'PAE', 'SPC'], 2),
  // Normal, grid-only
  L('LD-WRD-N', 'NE-DB', 'Ward general power', 160, 'normal', ['GMW', 'GSW', 'PAE', 'SPC', 'MAT']),
  L('LD-OPD-N', 'NE-DB', 'Outpatients', 90, 'normal', ['OPD']),
  L('LD-CHL-N', 'NE-DB', 'Comfort cooling chillers', 240, 'normal', ['PLT']),
  L('LD-HWS-N', 'NE-DB', 'Hot water heaters', 180, 'normal', ['PLT']),
  L('LD-IMG-N', 'NE-DB', 'MRI & imaging (non-essential)', 110, 'normal', ['IMG']),
  L('LD-SUP-N', 'NE-DB', 'Kitchen & laundry', 85, 'normal', ['SUP']),
  L('LD-ADM-N', 'NE-DB', 'Administration offices', 60, 'normal', ['ADM']),
  L('LD-ED-N', 'NE-DB', 'ED general power', 35, 'normal', ['ED']),
  L('LD-LAB-N', 'NE-DB', 'Lab analysers', 30, 'normal', ['LAB']),
  L('LD-RCP-N', 'NE-DB', 'Reception & admissions', 15, 'normal', ['RCP']),
  L('LD-PHA-N', 'NE-DB', 'Pharmacy general', 10, 'normal', ['PHA']),
];

// Every load hangs off its board in the topology.
for (const l of loads) {
  const board = boardOf[l.id];
  nodes.push({ id: l.id, kind: 'load', name: l.name, nominalV: 400 });
  links.push({ id: `l-${l.id}`, from: board, to: l.id });
}

export const ELECTRICAL: ElectricalConfig = {
  topology: { nodes, links, loads },
  generators: [
    { id: 'GEN-1', kva: 500, pf: 0.8, fuelTankL: 2000, initialFuelPct: 91, breakerNodeId: 'Q-G1' },
    { id: 'GEN-2', kva: 500, pf: 0.8, fuelTankL: 2000, initialFuelPct: 86, breakerNodeId: 'Q-G2' },
  ],
  upses: [
    { id: 'UPS-1', kva: 120, pf: 0.9, batteryKwh: 25 },
    { id: 'UPS-2', kva: 100, pf: 0.9, batteryKwh: 20 },
  ],
  transformers: [
    { id: 'TX-1', kva: 2000, breakerNodeId: 'Q-T1' },
    { id: 'TX-2', kva: 2000, breakerNodeId: 'Q-T2' },
  ],
  couplerNodeId: 'Q-BC',
  sections: ['MLVS-A', 'MLVS-B'],
  atsIds: ['ATS-1'],
  gridNodeId: 'GRID',
  nominalV: 400,
  nominalHz: 50,
  sld: { w: 1260, h: 780 },
};

export const ELECTRICAL_ASSETS: Asset[] = [
  { id: 'GRID', name: 'National grid incomer', subsystem: 'electrical', type: 'Utility incomer', category: 'Supply', locationId: 'RM-SWG', criticality: 5, dataSource: 'simulated', rating: { voltage: { value: 11, unit: 'kV' } }, manufacturer: 'Utility', notes: 'Incoming 11 kV feeder with protection and metering (illustrative).' },
  { id: 'TX-1', name: 'Transformer TX-1', subsystem: 'electrical', type: 'Transformer', category: 'Distribution', locationId: 'RM-SWG', criticality: 5, dataSource: 'simulated', rating: { apparent: { value: 2000, unit: 'kVA' } }, manufacturer: 'Synthetic Power Co.', model: 'ONAN 11/0.4 kV', serial: 'TX-24-0117', installed: '2016-03-14' },
  { id: 'TX-2', name: 'Transformer TX-2', subsystem: 'electrical', type: 'Transformer', category: 'Distribution', locationId: 'RM-SWG', criticality: 5, dataSource: 'simulated', rating: { apparent: { value: 2000, unit: 'kVA' } }, manufacturer: 'Synthetic Power Co.', model: 'ONAN 11/0.4 kV', serial: 'TX-24-0118', installed: '2016-03-14' },
  { id: 'MLVS-A', name: 'Main LV switchboard, section A', subsystem: 'electrical', type: 'Switchboard', category: 'Distribution', locationId: 'RM-SWG', criticality: 5, dataSource: 'simulated', rating: { current: { value: 3200, unit: 'A' } }, installed: '2016-03-14' },
  { id: 'MLVS-B', name: 'Main LV switchboard, section B', subsystem: 'electrical', type: 'Switchboard', category: 'Distribution', locationId: 'RM-SWG', criticality: 5, dataSource: 'simulated', rating: { current: { value: 3200, unit: 'A' } }, installed: '2016-03-14' },
  { id: 'NE-DB', name: 'Non-essential board NE-DB', subsystem: 'electrical', type: 'Distribution board', category: 'Distribution', locationId: 'RM-SWG', criticality: 2, dataSource: 'simulated', rating: { current: { value: 2000, unit: 'A' } } },
  { id: 'GEN-1', name: 'Standby generator GEN-1', subsystem: 'electrical', type: 'Diesel generator set', category: 'Standby source', locationId: 'RM-GEN', criticality: 5, dataSource: 'simulated', rating: { apparent: { value: 500, unit: 'kVA' }, fuel: { value: 2000, unit: 'L' } }, manufacturer: 'Synthetic Gensets', model: 'SG-500', serial: 'SG5-19-0441', installed: '2019-07-02' },
  { id: 'GEN-2', name: 'Standby generator GEN-2', subsystem: 'electrical', type: 'Diesel generator set', category: 'Standby source', locationId: 'RM-GEN', criticality: 5, dataSource: 'simulated', rating: { apparent: { value: 500, unit: 'kVA' }, fuel: { value: 2000, unit: 'L' } }, manufacturer: 'Synthetic Gensets', model: 'SG-500', serial: 'SG5-19-0442', installed: '2019-07-02' },
  { id: 'GEN-BUS', name: 'Generator bus', subsystem: 'electrical', type: 'Bus section', category: 'Distribution', locationId: 'RM-GEN', criticality: 5, dataSource: 'simulated' },
  { id: 'ATS-1', name: 'ATS-1 essential transfer switch', subsystem: 'electrical', type: 'Automatic transfer switch', category: 'Transfer', locationId: 'RM-SWG', criticality: 5, dataSource: 'simulated', rating: { current: { value: 1600, unit: 'A' } }, manufacturer: 'Synthetic Switchgear', model: 'ATS-4P-1600', installed: '2019-07-02' },
  { id: 'ESS-DB', name: 'Essential board ESS-DB', subsystem: 'electrical', type: 'Distribution board', category: 'Distribution', locationId: 'RM-SWG', criticality: 5, dataSource: 'simulated', rating: { current: { value: 1600, unit: 'A' } } },
  { id: 'UPS-1', name: 'UPS-1 (ICU, ED, NICU)', subsystem: 'electrical', type: 'Online UPS', category: 'Critical power', locationId: 'RM-UPS', criticality: 5, dataSource: 'simulated', rating: { apparent: { value: 120, unit: 'kVA' }, battery: { value: 25, unit: 'kWh' } }, manufacturer: 'Synthetic UPS Ltd', model: 'DC-120', installed: '2021-01-20' },
  { id: 'UPS-2', name: 'UPS-2 (theatres, IT)', subsystem: 'electrical', type: 'Online UPS', category: 'Critical power', locationId: 'RM-UPS', criticality: 5, dataSource: 'simulated', rating: { apparent: { value: 100, unit: 'kVA' }, battery: { value: 20, unit: 'kWh' } }, manufacturer: 'Synthetic UPS Ltd', model: 'DC-100', installed: '2021-01-20' },
  { id: 'CR-DB-1', name: 'Critical board CR-DB-1', subsystem: 'electrical', type: 'Distribution board', category: 'Critical power', locationId: 'RM-UPS', criticality: 5, dataSource: 'simulated' },
  { id: 'CR-DB-2', name: 'Critical board CR-DB-2', subsystem: 'electrical', type: 'Distribution board', category: 'Critical power', locationId: 'RM-UPS', criticality: 5, dataSource: 'simulated' },
];
