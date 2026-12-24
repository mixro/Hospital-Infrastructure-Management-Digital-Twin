import type { TwinEngine } from '@/engine/engine';
import type { HvacModel } from '@/engine/subsystems/hvac';
import { getModel } from '@/engine/subsystems';

export interface LessonStep {
  title: string;
  body: string;
  /** What the student should do, shown as an instruction. */
  task?: string;
  /** Watches the live plant; the step completes by itself when this becomes true. */
  done?: (t: TwinEngine, labSpeed: number) => boolean;
  /** Live figure shown while waiting. */
  live?: (t: TwinEngine) => string;
}
export interface Lesson {
  id: string;
  title: string;
  goal: string;
  route: string;
  asset: string;
  /** Reading to follow when the lesson starts. */
  point?: string;
  steps: LessonStep[];
}

const ID = 'AHU-THR';
const ahu = (t: TwinEngine) => getModel<HvacModel>(t.subsystems, 'hvac').s.ahus.find((a) => a.id === ID)!;
const room = (t: TwinEngine) => `Theatre is ${ahu(t).roomSensorC.toFixed(1)} °C, cooling valve ${Math.round(ahu(t).clgPct)}% open`;

export const LESSONS: Lesson[] = [
  {
    id: 'control-loop',
    title: 'Lesson 1: How a control loop works',
    goal: 'See how a sensor, a controller and a valve keep an operating theatre at the right temperature, then break the loop and repair it.',
    route: '/hvac',
    asset: ID,
    steps: [
      {
        title: 'Find the three parts of the loop',
        body: 'On the diagram, find the room sensor on the right, the controller DDC-AHU-THR at the bottom, and the cooling valve below the cooling coil. The dotted lines are control signals. The sensor measures, the controller decides, and the valve acts.',
      },
      {
        title: 'Speed up the clock',
        body: 'Rooms warm and cool slowly. Running the simulation faster lets you see the whole response.',
        task: 'Set the speed to ×20 or faster.',
        done: (_t, v) => v >= 20,
      },
      {
        title: 'Change the setpoint',
        body: 'The setpoint is the temperature we ask for. The controller compares it with the room sensor. The difference between them is called the error.',
        task: 'In Setpoints, raise the room temperature to 22 °C.',
        done: (t) => t.ctl.sp(`${ID}.room_sp`) >= 22,
        live: (t) => `Setpoint is ${t.ctl.sp(`${ID}.room_sp`)} °C`,
      },
      {
        title: 'Watch the controller respond',
        body: 'The room is now colder than the setpoint, so the controller asks for warmer supply air. The cooling valve closes a little and the reheat coil adds heat. The valve does not close fully, because it is also drying the air.',
        task: 'Wait until the room reaches about 22 °C.',
        done: (t) => ahu(t).roomSensorC > 21.7,
        live: room,
      },
      {
        title: 'Break the loop',
        body: 'In manual, the controller still calculates but nobody listens. This is called an open loop.',
        task: 'In Equipment modes, set the cooling valve to Manual and move it to 0%.',
        done: (t) => t.ctl.out(`${ID}.clg_valve`).mode === 'manual' && t.ctl.out(`${ID}.clg_valve`).manual <= 5,
      },
      {
        title: 'See what happens without control',
        body: 'Warm outdoor air now reaches the theatre uncooled. Look at "program asks" beside the valve: the controller has seen the problem but cannot act.',
        task: 'Wait for the high temperature alarm.',
        done: (t) => t.alarms.isOpen('ZONE_TEMP', ID),
        live: room,
      },
      {
        title: 'Close the loop again',
        body: 'Equipment left in manual is one of the most common faults found in real buildings. Operators check for it every day.',
        task: 'Return the cooling valve to Auto and set the room temperature back to 20 °C.',
        done: (t) => t.ctl.out(`${ID}.clg_valve`).mode === 'auto' && Math.abs(t.ctl.sp(`${ID}.room_sp`) - 20) < 0.01,
      },
      {
        title: 'Confirm the recovery',
        body: 'The valve opens wide while the error is large, then settles as the room comes back to the setpoint. The room may go slightly past it first. That is called overshoot.',
        task: 'Wait until the room is back near 20 °C.',
        done: (t) => ahu(t).roomSensorC < 20.8,
        live: room,
      },
      {
        title: 'What you learned',
        body: 'Measure, compare, act, and measure again: that is feedback control. To go further, open "Control loops and tuning", raise the gain of the humidity loop from 4 to 50, and follow the cooling valve: it starts to hunt, swinging up and down without settling. In this theatre the valve is often opened by the humidity loop, because fresh air must be dried. Restore defaults when you finish.',
      },
    ],
  },
  {
    id: 'standby-power',
    title: 'Lesson 2: How a hospital keeps its power',
    goal: 'Test the standby generators under load, then switch off a transformer and see how the switchboard keeps every department supplied.',
    route: '/electrical',
    asset: 'ATS-1',
    point: 'ESS-DB.kw',
    steps: [
      {
        title: 'Follow the power',
        body: 'Start at the grid symbol and follow the lines down. Two transformers each feed one half of the main switchboard. The transfer switch ATS-1 chooses between the grid and the generators for the essential board. The two UPS units protect critical care.',
      },
      {
        title: 'Start a transfer test',
        body: 'Hospitals test their generators regularly with real load. The transfer switch pretends that the grid has failed.',
        task: 'Select ATS-1 and set "Transfer test with load" to On.',
        done: (t) => t.ctl.out('ATS-1.test').cmd > 0,
      },
      {
        title: 'Watch the generators start',
        body: 'Open the Generators view. The engines crank, build up speed, and are connected only when voltage and frequency are steady.',
        task: 'Wait until the transfer switch is on the emergency side.',
        done: (t) => t.elec.s.ats[0].pos === 'E',
        live: (t) => t.elec.s.gens.map((g) => `${g.id} ${Math.round(g.V)} V, ${g.f.toFixed(1)} Hz`).join(' · '),
      },
      {
        title: 'Notice the short gap',
        body: 'The switch opens one side before it closes the other, so the essential board was dead for about a second. The UPS batteries covered that gap for critical care. Look for the events "input lost" and "input restored".',
      },
      {
        title: 'Return to the grid',
        body: 'The switch waits until the grid has been healthy for a while before it goes back. The engines then run without load to cool down.',
        task: 'Set the transfer test back to Auto and wait until ATS-1 is on normal.',
        done: (t) => t.ctl.out('ATS-1.test').mode === 'auto' && t.elec.s.ats[0].st === 'ON_NORMAL',
        live: (t) => `Switch position ${t.elec.s.ats[0].pos}`,
      },
      {
        title: 'Take a transformer out of service',
        body: 'Maintenance needs a transformer switched off while the hospital stays open. Half of the switchboard loses its supply for a moment, then the bus coupler joins the two halves.',
        task: 'Select TX-1 on the single-line diagram and set its breaker to Off.',
        done: (t) => !t.elec.s.breakers['Q-T1'] && !!t.elec.s.breakers['Q-BC'],
        live: (t) => `TX-2 is ${Math.round(t.tel.num('TX-2.loading'))}% loaded`,
      },
      {
        title: 'Put it back',
        body: 'One transformer now carries everything, with no spare. The coupler must open before the breaker closes, because two supplies must never be joined by accident. This rule is called an interlock.',
        task: 'Set the TX-1 breaker back to Auto.',
        done: (t) => t.ctl.out('TX-1.cb').mode === 'auto' && !!t.elec.s.breakers['Q-T1'] && !t.elec.s.breakers['Q-BC'],
      },
      {
        title: 'What you learned',
        body: 'Hospitals keep power by having two of everything important: two transformers, two generators and two UPS units. Automatic switching connects them, and interlocks stop dangerous combinations. To go further, run "National grid failure" in the Simulation Center.',
      },
    ],
  },
  {
    id: 'safe-hot-water',
    title: 'Lesson 3: Keeping hot water safe',
    goal: 'Learn why hospitals store hot water above 60 °C and keep it moving, and see what happens when someone saves energy in the wrong place.',
    route: '/water',
    asset: 'HWS-CTRL',
    point: 'HWS-CTRL.flow_t',
    steps: [
      {
        title: 'Follow the hot water',
        body: 'Cold water enters the bottom of two storage heaters, called calorifiers. Hot water leaves at the top, passes every floor and returns to be heated again. A pump keeps it moving day and night.',
      },
      {
        title: 'Speed up the clock',
        body: 'Large volumes of water change temperature slowly.',
        task: 'Set the speed to ×20 or faster.',
        done: (_t, v) => v >= 20,
      },
      {
        title: 'Try to save energy',
        body: 'Someone suggests storing the water at 50 °C to save electricity.',
        task: 'Set the hot water storage temperature to 50 °C or lower.',
        done: (t) => t.ctl.sp('HWS-CTRL.store_sp') <= 50,
      },
      {
        title: 'See the risk',
        body: 'Legionella bacteria grow between about 20 and 45 °C and survive for hours at 50 °C. In a hospital, patients with weak immunity can die from it. At 60 °C the bacteria are killed quickly.',
        task: 'Wait for the "too cool" alarm on a calorifier.',
        done: (t) => t.alarms.isOpen('HWS_COOL', 'CAL-1'),
        live: (t) => `Stored at ${t.tel.num('CAL-1.temp').toFixed(1)} °C`,
      },
      {
        title: 'Make it safe again',
        body: 'The heaters go to full power. That is the cost of cooling a large store.',
        task: 'Set the storage temperature back to 62 °C and wait until it passes 60 °C.',
        done: (t) => t.ctl.sp('HWS-CTRL.store_sp') >= 60 && t.tel.num('CAL-1.temp') >= 60,
        live: (t) => `Stored at ${t.tel.num('CAL-1.temp').toFixed(1)} °C, heater ${Math.round(t.tel.num('CAL-1.kw'))} kW`,
      },
      {
        title: 'Stop the circulation',
        body: 'Hot storage is not enough. Water standing in the pipes cools down.',
        task: 'Switch both return pumps, HWP-1 and HWP-2, to Off.',
        done: (t) => ['HWP-1', 'HWP-2'].every((p) => t.ctl.out(`${p}.start`).mode === 'manual' && t.ctl.out(`${p}.start`).manual === 0),
      },
      {
        title: 'Watch the far taps',
        body: 'The calorifiers are still hot, but the return temperature falls. The return is the best single sign of a healthy hot water system.',
        task: 'Wait for the return temperature alarm.',
        done: (t) => t.alarms.isOpen('HWS_RETURN', 'HWS-CTRL'),
        live: (t) => `Return is ${t.tel.num('HWS-CTRL.return_t').toFixed(1)} °C`,
      },
      {
        title: 'Restore the pumps',
        body: 'One pump works and the other waits. If the working pump fails, the controller starts the other. This is called duty and standby.',
        task: 'Set both pumps back to Auto and wait until the return is above 50 °C.',
        done: (t) => ['HWP-1', 'HWP-2'].every((p) => t.ctl.out(`${p}.start`).mode === 'auto') && t.tel.num('HWS-CTRL.return_t') > 50,
        live: (t) => `Return is ${t.tel.num('HWS-CTRL.return_t').toFixed(1)} °C`,
      },
      {
        title: 'What you learned',
        body: 'Three numbers keep water safe: store at 60 °C or more, return at 50 °C or more, and keep cold water below 20 °C. A BMS records them all day, so problems are found before patients are harmed.',
      },
    ],
  },
];

export const lessonFor = (route: string): Lesson | undefined => LESSONS.find((l) => l.route === route);
