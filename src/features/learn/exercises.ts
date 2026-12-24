import type { FaultInjection, FaultKind, Subsystem } from '@/domain/types';
import { ASSETS } from '@/seed/assets';
import { ELECTRICAL } from '@/seed/electrical';

/** What can go wrong, in words a student can choose from. */
export interface FaultType {
  kind: FaultKind;
  system: Subsystem;
  /** The cause, as an answer option. */
  cause: string;
  /** The right first action on site. */
  action: string;
  /** Equipment it can happen to. */
  targets: string[];
  /** Causes that are easy to mistake for this one. */
  like: FaultKind[];
  /** Needs the grid to be off to show. */
  grid?: boolean;
  /** Other fault that must run with it to show. */
  with?: (target: string) => FaultInjection;
}
const ahus = ['AHU-THR', 'AHU-ICU', 'AHU-ED', 'AHU-MAT', 'AHU-WRD', 'AHU-OPD'];
const pumps = ['CHWP-1', 'CHWP-2', 'CWP-1', 'CWP-2', 'TP-1', 'BP-1', 'HWP-1', 'SP-1', 'AC-1', 'AC-2', 'VP-1', 'CRAC-1'];

export const FAULTS: FaultType[] = [
  {
    kind: 'ahu_fan_fail',
    system: 'hvac',
    cause: 'The supply fan has failed',
    action: 'Isolate the unit and check the fan motor and belt',
    targets: ahus,
    like: ['filter_blocked', 'valve_stuck', 'sensor_drift'],
  },
  {
    kind: 'filter_blocked',
    system: 'hvac',
    cause: 'The air filter is clogged',
    action: 'Change the filter and compare the pressure drop with a clean one',
    targets: ahus,
    like: ['ahu_fan_fail', 'sensor_drift', 'valve_stuck'],
  },
  {
    kind: 'valve_stuck',
    system: 'hvac',
    cause: 'The cooling valve does not follow its command',
    action: 'Check the valve actuator and its linkage',
    targets: ahus,
    like: ['sensor_drift', 'filter_blocked', 'ahu_fan_fail'],
  },
  {
    kind: 'sensor_drift',
    system: 'hvac',
    cause: 'A sensor reads wrong, so the controller acts on a false value',
    action: 'Compare the sensor with a calibrated hand-held meter',
    targets: [...ahus, 'LTG-WRD', 'LTG-LOB'],
    like: ['valve_stuck', 'ahu_fan_fail', 'lamp_fail'],
  },
  {
    kind: 'pump_fail',
    system: 'hvac',
    cause: 'The machine was commanded on but does not run',
    action: 'Confirm that the standby carries the load, then isolate and repair the failed one',
    targets: pumps,
    like: ['tower_fan_fail', 'water_leak', 'comms_loss'],
  },
  {
    kind: 'tower_fan_fail',
    system: 'hvac',
    cause: 'A cooling tower fan has failed',
    action: 'Watch the condenser temperature and repair the tower fan',
    targets: ['CT-1', 'CT-2'],
    like: ['pump_fail', 'chiller_trip', 'valve_stuck'],
  },
  {
    kind: 'chiller_trip',
    system: 'hvac',
    cause: 'The chiller has tripped on a safety device',
    action: 'Read the trip reason, correct it, then reset the chiller',
    targets: ['CH-1', 'CH-2'],
    like: ['pump_fail', 'tower_fan_fail', 'comms_loss'],
  },
  {
    kind: 'water_main_loss',
    system: 'water',
    cause: 'No water arrives from the street',
    action: 'Call the water company, save water and watch the tank levels',
    targets: ['WM-1'],
    like: ['pump_fail', 'water_leak', 'heater_fail'],
  },
  {
    kind: 'water_leak',
    system: 'water',
    cause: 'A pipe on the floor is leaking',
    action: 'Close the zone valve and send someone to find the leak',
    targets: ['WZ-L0', 'WZ-L1', 'WZ-L2', 'WZ-L3', 'WZ-L4'],
    like: ['pump_fail', 'water_main_loss', 'comms_loss'],
  },
  {
    kind: 'heater_fail',
    system: 'water',
    cause: 'The heater in the hot water tank has failed',
    action: 'Check the heater supply and element, and watch the outlet temperature for Legionella risk',
    targets: ['CAL-1', 'CAL-2'],
    like: ['pump_fail', 'sensor_drift', 'water_leak'],
  },
  {
    kind: 'gas_pipeline_leak',
    system: 'medical_gas',
    cause: 'The gas pipeline of this zone is leaking',
    action: 'Warn the ward, have cylinders ready and isolate the zone with the clinical lead',
    targets: ['MGZ-ICU', 'MGZ-THR', 'MGZ-ED', 'MGZ-MAT', 'MGZ-WRD'],
    like: ['pump_fail', 'o2_vie_low', 'comms_loss'],
  },
  {
    kind: 'o2_vie_low',
    system: 'medical_gas',
    cause: 'The liquid oxygen tank is nearly empty',
    action: 'Order an urgent delivery and count the reserve cylinders',
    targets: ['O2-VIE'],
    like: ['gas_pipeline_leak', 'pump_fail', 'comms_loss'],
  },
  {
    kind: 'gen_fail_to_start',
    system: 'electrical',
    cause: 'The generator does not start',
    action: 'Check the starting battery and fuel, and keep the load on the other set',
    targets: ['GEN-1', 'GEN-2'],
    like: ['gen_fail_to_reach_rated', 'ats_fail_to_transfer', 'comms_loss'],
    grid: true,
  },
  {
    kind: 'gen_fail_to_reach_rated',
    system: 'electrical',
    cause: 'The engine runs but the voltage never becomes steady',
    action: 'Check the voltage regulator and speed governor',
    targets: ['GEN-1', 'GEN-2'],
    like: ['gen_fail_to_start', 'ats_fail_to_transfer', 'tx_trip'],
    grid: true,
  },
  {
    kind: 'ats_fail_to_transfer',
    system: 'electrical',
    cause: 'The transfer switch did not change over',
    action: 'Send a trained person to transfer by hand',
    targets: ['ATS-1'],
    like: ['gen_fail_to_start', 'gen_fail_to_reach_rated', 'feeder_trip'],
    grid: true,
  },
  {
    kind: 'tx_trip',
    system: 'electrical',
    cause: 'The transformer has tripped',
    action: 'Leave it off, find the cause, and watch the load of the other transformer',
    targets: ['TX-1', 'TX-2'],
    like: ['feeder_trip', 'comms_loss', 'ats_fail_to_transfer'],
  },
  {
    kind: 'feeder_trip',
    system: 'electrical',
    cause: 'The breaker of one supply cable has tripped',
    action: 'Find the fault on that circuit before closing the breaker',
    targets: ['LD-THR-ESS', 'LD-ICU-ESS', 'LD-LAB-ESS', 'LD-MGAS'],
    like: ['tx_trip', 'comms_loss', 'ats_fail_to_transfer'],
  },
  {
    kind: 'comms_loss',
    system: 'electrical',
    cause: 'The equipment works but its readings no longer arrive',
    action: 'Check the data cable and meter, and read the equipment on site',
    targets: ['TX-1', 'TX-2'],
    like: ['tx_trip', 'feeder_trip', 'sensor_drift'],
  },
  {
    kind: 'lift_fault',
    system: 'lifts',
    cause: 'The lift has stopped on its safety circuit',
    action: 'Check for trapped passengers and call the lift company',
    targets: ['LIFT-1', 'LIFT-2', 'LIFT-3', 'LIFT-4', 'LIFT-5', 'LIFT-6'],
    like: ['comms_loss', 'feeder_trip', 'door_open'],
  },
  {
    kind: 'damper_stuck',
    system: 'fire',
    cause: 'The smoke dampers did not close',
    action: 'Repair the damper actuators and repeat the test of the whole floor',
    targets: ['SD-L0', 'SD-L1', 'SD-L2', 'SD-L3', 'SD-L4'],
    like: ['fire_device_fault', 'ahu_fan_fail', 'comms_loss'],
    with: (t) => ({ kind: 'fire_alarm_drill', target: t.replace('SD-', 'FZ-') }),
  },
  {
    kind: 'fire_device_fault',
    system: 'fire',
    cause: 'Detectors on this floor report a fault',
    action: 'Replace the detectors and keep a fire watch on the floor until then',
    targets: ['FZ-L0', 'FZ-L1', 'FZ-L2', 'FZ-L3', 'FZ-L4'],
    like: ['damper_stuck', 'comms_loss', 'feeder_trip'],
  },
  {
    kind: 'fridge_fail',
    system: 'cold',
    cause: 'The compressor does not run',
    action: 'Move the contents to another fridge, then call the technician',
    targets: ['CS-BLD', 'CS-VAC', 'CS-PHA', 'CS-PLS', 'CS-KIT'],
    like: ['door_open', 'sensor_drift', 'feeder_trip'],
  },
  {
    kind: 'door_open',
    system: 'cold',
    cause: 'The door was left open',
    action: 'Close the door and check the temperature of the contents',
    targets: ['CS-BLD', 'CS-VAC', 'CS-PHA', 'CS-KIT', 'DOOR-MAT', 'DOOR-ICU'],
    like: ['fridge_fail', 'door_forced', 'sensor_drift'],
  },
  {
    kind: 'door_forced',
    system: 'security',
    cause: 'The door was opened without a badge',
    action: 'Send security staff and look at the camera',
    targets: ['DOOR-PHA', 'DOOR-ITC', 'DOOR-MAT', 'DOOR-PLT'],
    like: ['door_open', 'camera_fail', 'comms_loss'],
  },
  {
    kind: 'camera_fail',
    system: 'security',
    cause: 'The camera sends no picture',
    action: 'Check the camera supply and data cable',
    targets: ['CAM-1', 'CAM-2', 'CAM-3', 'CAM-4'],
    like: ['comms_loss', 'door_forced', 'feeder_trip'],
  },
  {
    kind: 'lamp_fail',
    system: 'lighting',
    cause: 'Half of the lamps have failed',
    action: 'Replace the lamps and check their circuit',
    targets: ['LTG-WRD', 'LTG-LOB', 'LTG-COR', 'LTG-THR'],
    like: ['sensor_drift', 'feeder_trip', 'comms_loss'],
  },
];
export const faultType = (kind: FaultKind) => FAULTS.find((f) => f.kind === kind);

const loadName = new Map(ELECTRICAL.topology.loads.map((l) => [l.id, l.name]));
const assetName = new Map(ASSETS.map((a) => [a.id, a.name]));
export const targetName = (id: string) => assetName.get(id) ?? (loadName.has(id) ? `Supply cable: ${loadName.get(id)}` : id);

export interface Exercise {
  id: string;
  title: string;
  level: 1 | 2 | 3;
  system: Subsystem;
  /** What people in the hospital report. Never names the fault. */
  report: string;
  /** The fault to find. */
  fault: FaultInjection;
  /** Other equipment that carries the same fault and is accepted too. */
  also?: string[];
  hints: string[];
  /** Shown after the answer. */
  explain: string;
}

export const EXERCISES: Exercise[] = [
  {
    id: 'theatre-still',
    title: 'The theatre is too quiet',
    level: 1,
    system: 'hvac',
    report: 'The theatre nurse says there is no sound of air any more and the pressure light at the door is red.',
    fault: { kind: 'ahu_fan_fail', target: 'AHU-THR' },
    hints: ['Open HVAC, Air handling units, and choose the unit that serves the theatres.', 'Compare the fan speed command with the air flow.', 'The program still asks for air, but nothing moves.'],
    explain:
      'The controller asked for full speed and got no air. Without supply air the theatre loses its pressure, and dirty air can enter from the corridor. Surgery must stop until it is repaired.',
  },
  {
    id: 'quiet-pump',
    title: 'A quiet machine in the plant room',
    level: 1,
    system: 'hvac',
    report: 'The building is comfortable, but the night technician noticed that a different pump than usual is running.',
    fault: { kind: 'pump_fail', target: 'CHWP-1' },
    hints: ['Look at the chilled water plant in HVAC.', 'Three pumps serve two chillers. Which one should run and does not?', 'Read the alarm list: a standby has started. Why?'],
    explain: 'The standby pump took over so well that nobody felt anything. That is the danger: the plant now has no spare. A good operator repairs the first failure before the second one comes.',
  },
  {
    id: 'warm-vaccines',
    title: 'Warm vaccines',
    level: 1,
    system: 'cold',
    report: 'The pharmacist says that the display on one fridge keeps rising, although the door is shut.',
    fault: { kind: 'fridge_fail', target: 'CS-VAC' },
    hints: ['Open Cold storage and compare the five stores.', 'Look at the compressor of each fridge.', 'The air warms first, and the contents follow later.'],
    explain: 'The compressor stopped. The contents stay safe for a short time because they warm slowly, so the first action is to move them and only then to repair.',
  },
  {
    id: 'lift-wait',
    title: 'Long waits at the lifts',
    level: 1,
    system: 'lifts',
    report: 'Porters complain that beds wait much longer for a lift than yesterday.',
    fault: { kind: 'lift_fault', target: 'LIFT-2' },
    hints: ['Open Lifts and look at the state of each car.', 'Two lifts carry beds.', 'One car does not move at all.'],
    explain: 'Only two lifts are large enough for beds. With one of them stopped, every bed call waits for the other. Always check first whether someone is inside.',
  },
  {
    id: 'half-power',
    title: 'One half of the switchboard',
    level: 2,
    system: 'electrical',
    report: 'Nothing is dark, but the load on one transformer has almost doubled.',
    fault: { kind: 'tx_trip', target: 'TX-1' },
    hints: ['Open Electrical and follow the power from the grid.', 'Is the bus coupler open or closed?', 'Which transformer carries no load?'],
    explain: 'The transformer tripped and the bus coupler closed, so one transformer now feeds both halves. The hospital is supplied but has no spare.',
  },
  {
    id: 'dark-start',
    title: 'Only one engine',
    level: 2,
    system: 'electrical',
    report: 'The grid has failed. The guard hears one engine running, but there should be two.',
    fault: { kind: 'gen_fail_to_start', target: 'GEN-2' },
    hints: ['Open Electrical, Generators.', 'Count the start attempts.', 'Look at what the hospital switched off to protect the other set.'],
    explain: 'After three attempts the generator gave up. The other set cannot carry all essential loads alone, so the less important ones were switched off in order of priority.',
  },
  {
    id: 'hot-tap',
    title: 'Lukewarm showers',
    level: 2,
    system: 'water',
    report: 'Patients on the top floor say the showers are not as hot as last week.',
    fault: { kind: 'heater_fail', target: 'CAL-1' },
    hints: ['Open Water, Hot water.', 'Compare the two storage tanks.', 'One tank asks for full heat and gets none.'],
    explain: 'One of two tanks no longer heats. Mixed water leaves cooler, and below 50 °C at the taps Legionella can grow. This is a safety fault, not a comfort fault.',
  },
  {
    id: 'wet-floor',
    title: 'The meter that never rests',
    level: 2,
    system: 'water',
    report: 'Water use is higher than it should be, and a ward says the taps are weak.',
    fault: { kind: 'water_leak', target: 'WZ-L2' },
    hints: ['Open Water, Distribution, and compare the floors.', 'High flow with low pressure is unusual.', 'Which zone uses far more than its neighbours?'],
    explain: 'More flow normally means more use. More flow together with less pressure means that water escapes. The zone meter tells you which floor to search.',
  },
  {
    id: 'air-plant',
    title: 'The compressors take turns, or do they?',
    level: 2,
    system: 'medical_gas',
    report: 'Medical air is fine on every ward, but the plant room log shows that the same two machines now do all the work.',
    fault: { kind: 'pump_fail', target: 'AC-1' },
    hints: ['Open Medical gas, Air and vacuum.', 'Wait until the receiver pressure calls for a compressor.', 'Which one is skipped?'],
    explain: 'Duty rotation hides a failed machine, because the next one takes its place. Look at running hours and failure alarms, not only at the pressure.',
  },
  {
    id: 'ed-gas',
    title: 'Pressure in emergency',
    level: 2,
    system: 'medical_gas',
    report: 'The gas alarm panel in the emergency department is sounding. Other wards are normal.',
    fault: { kind: 'gas_pipeline_leak', target: 'MGZ-ED' },
    hints: ['Is the oxygen source normal?', 'Compare the zones with each other.', 'Several gases are low in one place only.'],
    explain: 'The source is healthy and the other zones are normal, so the loss is in the pipework of this one zone. Clinical staff decide with you before any valve is closed.',
  },
  {
    id: 'smoke-door',
    title: 'The drill that did not pass',
    level: 2,
    system: 'fire',
    report: 'A fire drill is running on the third floor. The report says that one of the automatic actions was not confirmed.',
    fault: { kind: 'damper_stuck', target: 'SD-L3' },
    hints: ['Open Fire & safety, Cause and effect.', 'Find the row without a confirmation.', 'Watch how far the smoke spreads on the floor.'],
    explain: 'Every action needs a proof signal. The dampers never confirmed that they closed, so smoke could pass from one compartment to the next.',
  },
  {
    id: 'babies-warm',
    title: 'The setting has no effect',
    level: 3,
    system: 'hvac',
    report: 'Maternity says the temperature no longer follows the setting. They have already tried two different settings.',
    fault: { kind: 'valve_stuck', target: 'AHU-MAT' },
    hints: ['Compare each command with its feedback.', 'The controller works harder and harder without a result.', 'Change the setpoint by 2 °C and watch which part does not move.'],
    explain: 'The command moved but the valve did not. Comparing command with position is the fastest way to tell a control problem from a mechanical one.',
  },
  {
    id: 'ward-hot',
    title: 'The screen says it is fine',
    level: 3,
    system: 'hvac',
    report: 'Patients in the general wards say it is far too warm. The screen shows the wanted temperature.',
    fault: { kind: 'sensor_drift', target: 'AHU-WRD' },
    hints: [
      'Do not trust one number. Which other readings describe the same room?',
      'The return air comes from the same room as the sensor.',
      'Compare the room sensor with the return air temperature.',
    ],
    explain:
      'The room sensor reads about 3 °C too low, so the controller kept heating until its false reading was right. No alarm comes, because the system believes that all is well. People were the better sensor.',
  },
  {
    id: 'tired-fan',
    title: 'A fan that works too hard',
    level: 3,
    system: 'hvac',
    report: 'The energy report shows that one air handling unit uses more electricity every hour.',
    fault: { kind: 'filter_blocked', target: 'AHU-ICU' },
    hints: ['Fans speed up to keep the air flow the same.', 'What makes it harder for air to pass?', 'Compare the pressure drop across the filters of all units.'],
    explain: 'A clogged filter resists the air, so the fan runs faster to keep the flow. You pay for it in electricity first, and lose air flow later.',
  },
  {
    id: 'bright-day',
    title: 'Lamps in full sunshine',
    level: 3,
    system: 'lighting',
    report: 'The wards are bright and sunny, but the lamps stay nearly at full power.',
    fault: { kind: 'sensor_drift', target: 'LTG-WRD' },
    hints: [
      'Open Lighting and compare the wards with the entrance hall.',
      'What does the light sensor report, and what is the real light level?',
      'A dirty lens makes a room look dark to the controller.',
    ],
    explain: 'The dirty sensor sees half of the light, so the controller adds lamps that nobody needs. Clean sensors save energy.',
  },
  {
    id: 'silent-tx',
    title: 'A value that never changes',
    level: 3,
    system: 'electrical',
    report: 'One reading on the electrical page has been exactly the same for several minutes.',
    fault: { kind: 'comms_loss', target: 'TX-2' },
    hints: ['Real measurements always move a little.', 'Look for values marked as old.', 'Is the load behind it still supplied?'],
    explain: 'The transformer works, but its readings stopped. An old value that looks normal is dangerous, because you would not see a real problem. Read it on site until the data link is repaired.',
  },
];

// ---------------------------------------------------------------- Exercises written by an instructor
const B64 = { enc: (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))), dec: (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0))) };
const PREFIX = 'BMS1-';
/** Packs an exercise in one line of text. It hides the answer from a quick look; it is not encryption. */
export function encodeExercise(e: { title: string; report: string; fault: FaultInjection }): string {
  return (
    PREFIX +
    B64.enc(JSON.stringify([e.title, e.report, e.fault.kind, e.fault.target]))
      .split('')
      .reverse()
      .join('')
  );
}
export function decodeExercise(code: string): Exercise | null {
  try {
    const c = code.trim();
    if (!c.startsWith(PREFIX)) return null;
    const [title, report, kind, target] = JSON.parse(B64.dec(c.slice(PREFIX.length).split('').reverse().join(''))) as string[];
    const f = FAULTS.find((x) => x.kind === kind);
    if (!f || !f.targets.includes(target) || typeof title !== 'string' || typeof report !== 'string') return null;
    let h = 0;
    for (const ch of c) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0;
    const a = ASSETS.find((x) => x.id === target);
    return {
      id: `own-${h.toString(36)}`,
      title: title.slice(0, 80) || 'Exercise from your instructor',
      level: 2,
      system: a?.subsystem ?? f.system,
      report: report.slice(0, 600),
      fault: { kind: f.kind, target },
      hints: ['Start with the alarm list and the events.', 'Compare the equipment with a similar one that works.', 'Compare each command with its feedback.'],
      explain: `${f.cause}. First action: ${f.action.charAt(0).toLowerCase()}${f.action.slice(1)}.`,
    };
  } catch {
    return null;
  }
}

/** The simulation run behind an exercise. From level 2 the faulty machine raises no alarm itself. */
export function runOf(e: Exercise): { scenarioId: string; faults: FaultInjection[] } {
  const f = faultType(e.fault.kind);
  const all = [e.fault, ...(e.also ?? []).map((target) => ({ kind: e.fault.kind, target }))];
  if (f?.with) all.push(f.with(e.fault.target));
  return { scenarioId: f?.grid ? 'exercise-grid' : 'exercise', faults: all.map((x) => ({ ...x, atS: 2, quiet: e.level > 1 && x.kind === e.fault.kind })) };
}

// ---------------------------------------------------------------- Answering and marks
export interface Option {
  id: string;
  label: string;
}
/** Repeatable shuffle, so the right answer has no fixed place and the options do not jump. */
export function shuffled<T>(list: T[], seed: string): T[] {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    h = (Math.imul(h ^ (h >>> 13), 1274126177) + 0x9e3779b9) >>> 0;
    const j = h % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
export function optionsFor(e: Exercise): { where: Option[]; cause: Option[]; action: Option[] } {
  const f = faultType(e.fault.kind)!;
  const kinds = [f, ...f.like.map((k) => faultType(k)!).filter(Boolean)];
  const same = f.targets.filter((t) => t !== e.fault.target && !e.also?.includes(t) && t.split('-')[0] === e.fault.target.split('-')[0]);
  const sys = (id: string) => ASSETS.find((a) => a.id === id)?.subsystem ?? 'electrical';
  const near = FAULTS.flatMap((x) => x.targets).filter((t) => sys(t) === e.system);
  const others = [...new Set([...same.slice(0, 3), ...shuffled(near, e.id)])].filter((t) => t !== e.fault.target && !e.also?.includes(t)).slice(0, 5);
  return {
    where: shuffled([e.fault.target, ...others], `${e.id}w`).map((id) => ({ id, label: `${id} · ${targetName(id)}` })),
    cause: shuffled(kinds, `${e.id}c`).map((k) => ({ id: k.kind, label: k.cause })),
    action: shuffled(kinds, `${e.id}a`).map((k) => ({ id: k.kind, label: k.action })),
  };
}
export interface Answer {
  where: string;
  cause: string;
  action: string;
}
export interface Marks {
  where: boolean;
  cause: boolean;
  action: boolean;
  score: number;
}
export const HINT_COST = 10;
/** 40 points for the place, 40 for the cause, 20 for the first action, less 10 for each hint used. */
export function mark(e: Exercise, a: Answer, hints: number): Marks {
  const where = a.where === e.fault.target || !!e.also?.includes(a.where);
  const cause = a.cause === e.fault.kind;
  const action = a.action === e.fault.kind;
  return { where, cause, action, score: Math.max(0, (where ? 40 : 0) + (cause ? 40 : 0) + (action ? 20 : 0) - hints * HINT_COST) };
}
