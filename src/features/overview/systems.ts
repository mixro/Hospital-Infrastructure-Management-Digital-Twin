import type { TwinEngine } from '@/engine/engine';

/** What each system tile shows: one headline reading with its trend, and one supporting fact. */
export interface SystemTile {
  route: string;
  name: string;
  point: string;
  label: string;
  sub: (t: TwinEngine) => string;
}
const n = (t: TwinEngine, id: string, d = 0) => {
  const v = t.tel.num(id);
  return Number.isFinite(v) ? v.toFixed(d) : '–';
};
export const SYSTEM_TILES: SystemTile[] = [
  { route: '/electrical', name: 'Electrical', point: 'GRID.kw', label: 'Grid import', sub: (t) => `UPS charge ${n(t, 'UPS-1.soc')}% and ${n(t, 'UPS-2.soc')}%` },
  { route: '/hvac', name: 'HVAC', point: 'CHW-PLANT.chws', label: 'Chilled water supply', sub: (t) => `Cooling load ${n(t, 'CHW-PLANT.load')} kW` },
  { route: '/water', name: 'Water', point: 'TK-2.level', label: 'Roof tank level', sub: (t) => `Ground tank ${n(t, 'TK-1.level')}%` },
  { route: '/medical-gas', name: 'Medical gas', point: 'MGZ-ICU.o2', label: 'Oxygen at ICU', sub: (t) => `Liquid oxygen ${n(t, 'O2-VIE.level')}%` },
  { route: '/lifts', name: 'Lifts', point: 'LIFT-1.trips', label: 'Bed lift 1 trips', sub: () => 'Six lifts, two for beds' },
  { route: '/fire', name: 'Fire & safety', point: 'FP-J.pressure', label: 'Sprinkler pressure', sub: () => 'Six detection zones' },
  { route: '/security', name: 'Security & nurse call', point: 'NCS-1.waiting', label: 'Patient calls waiting', sub: (t) => `Answered in ${n(t, 'NCS-1.answer')} s on average` },
  { route: '/cold', name: 'Cold & IT room', point: 'CS-BLD.product', label: 'Blood fridge', sub: (t) => `IT room ${n(t, 'ITR-1.temp', 1)} °C` },
  { route: '/lighting', name: 'Lighting', point: 'LCP-1.kw', label: 'All lighting', sub: (t) => `Emergency battery ${n(t, 'ELB-1.battery')}%` },
  { route: '/energy', name: 'Energy', point: 'EMS-1.total', label: 'Total power', sub: (t) => `Highest ${n(t, 'EMS-1.peak')} kW` },
];
