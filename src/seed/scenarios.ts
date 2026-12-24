/**
 * Seed: simulation parameters and scenarios.
 *
 * Timings are compressed for demonstration and are NOT real equipment timings.
 * Every value is configurable.
 */
import type { Scenario, SimParams } from '@/domain/types';

export const SEED = 20261211;

export const DEFAULT_PARAMS: SimParams = {
  gen: {
    crankS: 4,
    rampS: 6,
    stableS: 3,
    maxStartAttempts: 3,
    reachRatedTimeoutS: 20,
    cooldownS: 20,
    vBand: [380, 420],
    fBand: [49.5, 50.5],
    loadLimit: 1.0,
    overloadTrip: 1.1,
    overloadTripS: 8,
    fuelLPerKwh: 0.27,
  },
  ats: {
    lossDetectS: 2,
    transferDelayS: 2,
    neutralS: 1,
    retransferS: 15,
  },
  ups: {
    rechargeKw: 10,
    efficiency: 0.95,
    lowSocPct: 20,
  },
  autoRestoreAfterS: 90,
  loadShedding: true,
};

export const SCENARIOS: Scenario[] = [
  {
    id: 'grid-failure',
    name: 'National grid failure',
    description: 'Grid supply is lost. UPS systems hold critical loads, both generators start, ATS-1 transfers the essential board, then the grid returns and the system retransfers.',
    gridFailure: true,
    faults: [],
    requires: 'sim.run',
  },
  {
    id: 'one-gen-unavailable',
    name: 'Grid failure, GEN-1 out for maintenance',
    description: 'GEN-1 is locked out before the failure. GEN-2 alone cannot carry the full essential load, so sheddable loads are shed by priority.',
    gridFailure: true,
    faults: [{ kind: 'gen_unavailable', target: 'GEN-1' }],
    requires: 'sim.run',
  },
  {
    id: 'gen-fail-to-start',
    name: 'Grid failure, GEN-1 fails to start',
    description: 'GEN-1 cranks three times and latches a fail-to-start alarm. GEN-2 picks up the essential board with load shedding.',
    gridFailure: true,
    faults: [{ kind: 'gen_fail_to_start', target: 'GEN-1' }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'gen-fail-to-reach-rated',
    name: 'Grid failure, GEN-2 fails to reach rated voltage',
    description: 'GEN-2 starts but its voltage never enters the acceptance band, so it is never allowed onto the bus. GEN-1 carries the load.',
    gridFailure: true,
    faults: [{ kind: 'gen_fail_to_reach_rated', target: 'GEN-2' }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'ats-fail-to-transfer',
    name: 'Grid failure, ATS-1 fails to transfer',
    description: 'Generators are ready but ATS-1 does not transfer. The essential board stays dead and the UPS batteries run down in modelled time.',
    gridFailure: true,
    faults: [{ kind: 'ats_fail_to_transfer', target: 'ATS-1' }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'ups-low-battery',
    name: 'Grid failure with UPS-1 battery at 1%',
    description: 'UPS-1 starts the event with a nearly empty battery and cannot bridge the gap until the generators take over.',
    gridFailure: true,
    faults: [{ kind: 'ups_low_battery', target: 'UPS-1' }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'ups-overload',
    name: 'UPS-2 overload',
    description: 'Critical load on UPS-2 rises above its rating. On mains it goes to static bypass; if mains is lost it shuts down.',
    gridFailure: false,
    faults: [{ kind: 'ups_overload', target: 'UPS-2', atS: 5 }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'gen-overload',
    name: 'Grid failure, GEN-2 overload (no load shedding)',
    description: 'GEN-1 is unavailable and automatic load shedding is disabled. GEN-2 is overloaded and trips on its overload protection.',
    gridFailure: true,
    faults: [
      { kind: 'gen_unavailable', target: 'GEN-1' },
      { kind: 'disable_load_shedding', target: 'ESS-DB' },
    ],
    requires: 'sim.run_restricted',
  },
  {
    id: 'feeder-fault',
    name: 'Essential feeder fault: theatre HVAC',
    description: 'The theatre HVAC feeder on ESS-DB trips on a fault while the grid is healthy.',
    gridFailure: false,
    faults: [{ kind: 'feeder_trip', target: 'LD-THR-ESS', atS: 5 }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'comms-loss',
    name: 'Transformer monitoring communication loss',
    description: 'TX-1 stops reporting. Its values turn stale instead of staying green.',
    gridFailure: false,
    faults: [{ kind: 'comms_loss', target: 'TX-1', atS: 3 }],
    requires: 'sim.run',
  },
  {
    id: 'transformer-trip',
    name: 'Electrical: transformer TX-1 trips',
    description: 'One of the two transformers stops. The bus coupler closes and TX-2 carries the whole hospital on its own.',
    gridFailure: false,
    faults: [{ kind: 'tx_trip', target: 'TX-1', atS: 5 }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'theatre-ahu-fail',
    name: 'HVAC: theatre AHU supply fan failure',
    description: 'AHU-THR loses its supply fan. Theatre pressure differential collapses and temperature drifts out of the illustrative band.',
    gridFailure: false,
    faults: [{ kind: 'ahu_fan_fail', target: 'AHU-THR', atS: 3 }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'chiller-trip',
    name: 'HVAC: both chillers trip',
    description: 'CH-1 and CH-2 trip. Chilled water warms up and zone temperatures rise across the hospital.',
    gridFailure: false,
    faults: [
      { kind: 'chiller_trip', target: 'CH-1', atS: 3 },
      { kind: 'chiller_trip', target: 'CH-2', atS: 3 },
    ],
    requires: 'sim.run_restricted',
  },
  {
    id: 'chw-pump-fail',
    name: 'HVAC: duty chilled water pump fails',
    description: 'CHWP-1 is commanded on but does not run. The controller waits, raises an alarm and starts the standby pump.',
    gridFailure: false,
    faults: [{ kind: 'pump_fail', target: 'CHWP-1', atS: 5 }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'tower-fan-fail',
    name: 'HVAC: both cooling tower fans fail',
    description: 'Condenser water heats up until the chillers trip on high condenser pressure, and the building slowly warms.',
    gridFailure: false,
    faults: [
      { kind: 'tower_fan_fail', target: 'CT-1', atS: 5 },
      { kind: 'tower_fan_fail', target: 'CT-2', atS: 5 },
    ],
    requires: 'sim.run_restricted',
  },
  {
    id: 'valve-stuck',
    name: 'HVAC: ICU cooling valve sticks nearly closed',
    description: 'The controller asks AHU-ICU for more and more cooling, but the valve does not follow. Compare its command with its position.',
    gridFailure: false,
    faults: [{ kind: 'valve_stuck', target: 'AHU-ICU', atS: 5 }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'sensor-drift',
    name: 'HVAC: theatre room sensor reads 3 °C low',
    description: 'No equipment has failed and no alarm appears, yet the theatre becomes too warm. Compare the room sensor with the return air sensor.',
    gridFailure: false,
    faults: [{ kind: 'sensor_drift', target: 'AHU-THR', atS: 5 }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'o2-vie-depletion',
    name: 'Medical gas: liquid oxygen runs low',
    description: 'The VIE contents fall quickly, the manifold changes over to reserve bank A, then bank B.',
    gridFailure: false,
    faults: [{ kind: 'o2_vie_low', target: 'O2-VIE' }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'gas-leak-icu',
    name: 'Medical gas: oxygen pipeline leak in ICU zone',
    description: 'Oxygen pressure in the ICU & HDU zone falls below its illustrative low limit.',
    gridFailure: false,
    faults: [{ kind: 'gas_pipeline_leak', target: 'MGZ-ICU', atS: 3 }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'compressor-fail',
    name: 'Medical gas: two air compressors fail',
    description: 'AC-1 and AC-2 do not run when called. The third compressor must carry the hospital alone. Watch the receiver pressure.',
    gridFailure: false,
    faults: [
      { kind: 'pump_fail', target: 'AC-1', atS: 5 },
      { kind: 'pump_fail', target: 'AC-2', atS: 5 },
    ],
    requires: 'sim.run_restricted',
  },
  {
    id: 'air-plant-fail',
    name: 'Medical gas: all air compressors fail',
    description: 'No compressor runs. The receiver empties, then reserve cylinders keep breathing air flowing. Surgical air cannot be kept up.',
    gridFailure: false,
    faults: [1, 2, 3].map((n) => ({ kind: 'pump_fail' as const, target: `AC-${n}`, atS: 5 })),
    requires: 'sim.run_restricted',
  },
  {
    id: 'water-mains-loss',
    name: 'Water: municipal supply lost with a leak on the first floor',
    description: 'The hospital runs on stored water while a leak on the first floor increases consumption.',
    gridFailure: false,
    faults: [
      { kind: 'water_main_loss', target: 'WM-1' },
      { kind: 'water_leak', target: 'WZ-L1', atS: 10 },
    ],
    requires: 'sim.run_restricted',
  },
  {
    id: 'booster-pump-fail',
    name: 'Water: duty booster pump fails',
    description: 'BP-1 stops although it is commanded on. Pressure falls on the top floors first, then the standby pump starts.',
    gridFailure: false,
    faults: [{ kind: 'pump_fail', target: 'BP-1', atS: 5 }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'hot-water-heaters-fail',
    name: 'Water: hot water heaters fail',
    description: 'Both calorifier heaters stop. Stored hot water cools into the range where bacteria can grow.',
    gridFailure: false,
    faults: [
      { kind: 'heater_fail', target: 'CAL-1', atS: 5 },
      { kind: 'heater_fail', target: 'CAL-2', atS: 5 },
    ],
    requires: 'sim.run_restricted',
  },
  {
    id: 'sewage-pumps-fail',
    name: 'Water: both sewage pumps fail',
    description: 'The basement sump keeps filling because neither pump runs.',
    gridFailure: false,
    faults: [
      { kind: 'pump_fail', target: 'SP-1', atS: 5 },
      { kind: 'pump_fail', target: 'SP-2', atS: 5 },
    ],
    requires: 'sim.run_restricted',
  },
  {
    id: 'lift-fault',
    name: 'Lifts: bed lift 1 stops on fault',
    description: 'LIFT-1 stops between floors. The platform shows the alarm; it offers no remote recovery or rescue control.',
    gridFailure: false,
    faults: [{ kind: 'lift_fault', target: 'LIFT-1', atS: 2 }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'fire-drill',
    name: 'Fire: simulated alarm drill on the third floor',
    description: 'A clearly labelled simulated fire alarm in zone FZ-L3. It must never be mistaken for a real alarm.',
    gridFailure: false,
    faults: [{ kind: 'fire_alarm_drill', target: 'FZ-L3', atS: 2 }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'ward-short-staffed',
    name: 'Nurse call: one ward has too few staff',
    description: 'Medical ward A has almost nobody free to answer. Calls pile up and patients wait. The board shows it before anyone complains.',
    gridFailure: false,
    faults: [{ kind: 'staff_short', target: 'NC-MED-A', atS: 5 }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'door-forced',
    name: 'Security: pharmacy door forced and its camera lost',
    description: 'The pharmacy store opens without a badge, and its camera shows no picture. Two alarms together mean more than one alone.',
    gridFailure: false,
    faults: [{ kind: 'door_forced', target: 'DOOR-PHA', atS: 5 }, { kind: 'camera_fail', target: 'CAM-3', atS: 5 }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'blood-fridge-fail',
    name: 'Cold storage: blood fridge compressor fails',
    description: 'The air warms first and the blood follows slowly. There is time to move it, if somebody reacts to the first alarm.',
    gridFailure: false,
    faults: [{ kind: 'fridge_fail', target: 'CS-BLD', atS: 5 }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'vaccine-door-open',
    name: 'Cold storage: vaccine fridge door left open',
    description: 'The compressor runs without a break but cannot win. Find the cause before the vaccines are lost.',
    gridFailure: false,
    faults: [{ kind: 'door_open', target: 'CS-VAC', atS: 5 }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'it-room-hot',
    name: 'IT room: both coolers fail',
    description: '18 kW of servers heat a small room within minutes. At 40 °C the servers begin to switch themselves off.',
    gridFailure: false,
    faults: [{ kind: 'pump_fail', target: 'CRAC-1', atS: 5 }, { kind: 'pump_fail', target: 'CRAC-2', atS: 5 }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'light-sensor-dirty',
    name: 'Lighting: dirty light sensor in the wards',
    description: 'The sensor sees only half of the light, so the lamps stay too bright. Nobody complains, but the energy meter notices.',
    gridFailure: false,
    faults: [{ kind: 'sensor_drift', target: 'LTG-WRD', atS: 5 }],
    requires: 'sim.run_restricted',
  },
  {
    id: 'fire-drill-damper',
    name: 'Fire: simulated drill with a smoke damper stuck open',
    description: 'The same drill, but the smoke dampers on the third floor do not close, so simulated smoke spreads to the next compartments.',
    gridFailure: false,
    faults: [
      { kind: 'fire_alarm_drill', target: 'FZ-L3', atS: 2 },
      { kind: 'damper_stuck', target: 'SD-L3' },
    ],
    requires: 'sim.run_restricted',
  },
  // Fault-finding exercises bring their own faults, so these two only set the stage.
  { id: 'exercise', name: 'Fault-finding exercise', description: 'Started from the Learning center.', gridFailure: false, faults: [], requires: 'sim.run', hidden: true },
  { id: 'exercise-grid', name: 'Fault-finding exercise', description: 'Started from the Learning center. The grid stays off until the exercise ends.', gridFailure: true, faults: [], params: { autoRestoreAfterS: 100000 }, requires: 'sim.run', hidden: true },
];

export function mergeParams(base: SimParams, over?: Scenario['params']): SimParams {
  if (!over) return structuredClone(base);
  const out = structuredClone(base) as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(over)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = { ...(out[k] as object), ...v };
    else if (v !== undefined) out[k] = v;
  }
  return out as unknown as SimParams;
}
