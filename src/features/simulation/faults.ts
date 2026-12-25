import type { Asset, FaultInjection, FaultKind, Id, Scenario, Subsystem } from '@/domain/types';

export interface ExtraFault {
  kind: FaultKind;
  target: Id;
  label: string;
}

/** Faults that can be added on top of any scenario, by building system. */
export const EXTRA_FAULTS: { system: Subsystem; faults: ExtraFault[] }[] = [
  {
    system: 'electrical',
    faults: [
      { kind: 'gen_fail_to_start', target: 'GEN-1', label: 'GEN-1 fails to start' },
      { kind: 'gen_unavailable', target: 'GEN-2', label: 'GEN-2 unavailable' },
      { kind: 'gen_fail_to_reach_rated', target: 'GEN-2', label: 'GEN-2 fails to reach rated voltage' },
      { kind: 'ats_fail_to_transfer', target: 'ATS-1', label: 'ATS-1 fails to transfer' },
      { kind: 'ups_low_battery', target: 'UPS-1', label: 'UPS-1 battery nearly empty' },
      { kind: 'ups_overload', target: 'UPS-2', label: 'UPS-2 overload' },
      { kind: 'disable_load_shedding', target: 'ESS-DB', label: 'Disable automatic load shedding' },
      { kind: 'feeder_trip', target: 'LD-ICU-ESS', label: 'ICU/HDU essential feeder trips' },
      { kind: 'comms_loss', target: 'TX-1', label: 'TX-1 communication loss' },
      { kind: 'tx_trip', target: 'TX-2', label: 'Transformer TX-2 trips' },
    ],
  },
  {
    system: 'hvac',
    faults: [
      { kind: 'ahu_fan_fail', target: 'AHU-ICU', label: 'AHU-ICU supply fan fails' },
      { kind: 'filter_blocked', target: 'AHU-THR', label: 'AHU-THR filter blocking' },
      { kind: 'pump_fail', target: 'CWP-1', label: 'Condenser water pump CWP-1 fails' },
      { kind: 'tower_fan_fail', target: 'CT-1', label: 'Cooling tower CT-1 fan fails' },
      { kind: 'valve_stuck', target: 'AHU-MAT', label: 'AHU-MAT cooling valve sticks' },
      { kind: 'sensor_drift', target: 'AHU-WRD', label: 'AHU-WRD room sensor reads 3 °C low' },
    ],
  },
  {
    system: 'water',
    faults: [
      { kind: 'pump_fail', target: 'TP-1', label: 'Water transfer pump TP-1 fails' },
      { kind: 'heater_fail', target: 'CAL-1', label: 'Hot water heater CAL-1 fails' },
      { kind: 'water_main_loss', target: 'WM-1', label: 'Municipal water supply lost' },
    ],
  },
  {
    system: 'medical_gas',
    faults: [
      { kind: 'pump_fail', target: 'AC-1', label: 'Medical air compressor AC-1 fails' },
      { kind: 'pump_fail', target: 'VP-1', label: 'Vacuum pump VP-1 fails' },
    ],
  },
  { system: 'lifts', faults: [{ kind: 'lift_fault', target: 'LIFT-2', label: 'LIFT-2 stops on fault' }] },
  {
    system: 'fire',
    faults: [
      { kind: 'damper_stuck', target: 'SD-L3', label: 'Smoke dampers on floor 3 stuck open' },
      { kind: 'fire_device_fault', target: 'FZ-L2', label: 'Detector faults in zone FZ-L2' },
    ],
  },
  {
    system: 'security',
    faults: [
      { kind: 'door_open', target: 'DOOR-MAT', label: 'Maternity door held open' },
      { kind: 'camera_fail', target: 'CAM-1', label: 'Main entrance camera fails' },
    ],
  },
  {
    system: 'cold',
    faults: [
      { kind: 'fridge_fail', target: 'CS-PLS', label: 'Plasma freezer compressor fails' },
      { kind: 'pump_fail', target: 'CRAC-1', label: 'IT room cooler CRAC-1 fails' },
    ],
  },
  { system: 'lighting', faults: [{ kind: 'lamp_fail', target: 'LTG-COR', label: 'Half of the corridor lamps fail' }] },
];

export const sameFault = (a: Pick<FaultInjection, 'kind' | 'target'>, b: Pick<FaultInjection, 'kind' | 'target'>) => a.kind === b.kind && a.target === b.target;

export type ScenarioGroup = 'grid' | Subsystem;

/** Grid failures form their own group; every other scenario belongs to the system of its first fault. */
export function groupScenarios(scenarios: Scenario[], assets: ReadonlyMap<Id, Asset>): { group: ScenarioGroup; scenarios: Scenario[] }[] {
  const out = new Map<ScenarioGroup, Scenario[]>();
  for (const s of scenarios) {
    if (s.hidden) continue;
    const g: ScenarioGroup = s.gridFailure ? 'grid' : (assets.get(s.faults[0]?.target)?.subsystem ?? 'electrical');
    out.set(g, [...(out.get(g) ?? []), s]);
  }
  return [...out].map(([group, list]) => ({ group, scenarios: list }));
}
