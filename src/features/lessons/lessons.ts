import type { TwinEngine } from '@/engine/engine';
import type { FireModel } from '@/engine/subsystems/fire';
import type { GasModel } from '@/engine/subsystems/gas';
import type { HvacModel } from '@/engine/subsystems/hvac';
import type { LiftModel } from '@/engine/subsystems/lifts';
import { getModel } from '@/engine/subsystems';
import type { Command } from '@/source/TwinSource';

export interface LessonStep {
  title: string;
  body: string;
  /** What the student should do, shown as an instruction. */
  task?: string;
  /** Watches the live plant; the step completes by itself when this becomes true. */
  done?: (t: TwinEngine, labSpeed: number) => boolean;
  /** Button that starts or ends a simulated fault for this step. */
  act?: { label: string; cmd: Command };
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
const gas = (t: TwinEngine) => getModel<GasModel>(t.subsystems, 'medical_gas').s;
const lifts = (t: TwinEngine) => getModel<LiftModel>(t.subsystems, 'lifts');
const fire = (t: TwinEngine) => getModel<FireModel>(t.subsystems, 'fire');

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
  {
    id: 'medical-gas',
    title: 'Lesson 4: Gases that must never stop',
    goal: 'Follow medical gases from the plant to the bed, then lose machines one by one and see how each reserve takes over.',
    route: '/medical-gas',
    asset: 'MA-1',
    point: 'MA-1.receiver',
    steps: [
      {
        title: 'Follow the air',
        body: 'Three compressors take clean air from the roof and push it into the receiver, a large steel tank. Dryers remove water. Two regulators then make 4 bar for patients to breathe and 7 bar to drive surgical tools.',
      },
      {
        title: 'See how compressors take turns',
        body: 'The marks on the receiver are pressures. The first compressor starts at 8.5 bar and stops at 10 bar. The next time, another compressor goes first, so all of them wear equally. This is called duty rotation.',
        task: 'Wait until a compressor is running.',
        done: (t) => gas(t).compressors.items.some((c) => c.running),
        live: (t) => `Receiver ${gas(t).airReceiverBar.toFixed(1)} bar`,
      },
      {
        title: 'Lose two compressors',
        body: 'Good design expects failure. The plant is sized so that one compressor can still carry the hospital.',
        task: 'Press the button to start the fault, then wait for the first failed compressor.',
        act: { label: 'Start the fault', cmd: { type: 'startRun', scenarioId: 'compressor-fail', mode: 'automatic' } },
        done: (t) => gas(t).compressors.items.some((c) => c.failed),
        live: (t) => `Receiver ${gas(t).airReceiverBar.toFixed(1)} bar`,
      },
      {
        title: 'Check the patients, not only the machines',
        body: 'An alarm says that a compressor failed. Before you hurry, look at the area panels on the right. Are the pressures for patients still normal? A good operator asks this first.',
      },
      {
        title: 'Lose the whole air plant',
        body: 'Now no compressor runs. The receiver keeps supplying for a few minutes while it empties.',
        task: 'Start the second fault, set the speed to ×5 and wait until the reserve cylinders open.',
        act: { label: 'Start the second fault', cmd: { type: 'startRun', scenarioId: 'air-plant-fail', mode: 'automatic' } },
        done: (t) => gas(t).airReserveOn,
        live: (t) => `Receiver ${gas(t).airReceiverBar.toFixed(1)} bar, reserve ${Math.round(gas(t).airReservePct)}%`,
      },
      {
        title: 'Decide what matters most',
        body: 'The cylinders protect breathing air. Pressure for surgical tools is falling, so theatres must be told. The reserve only buys time: somebody must repair the plant before it is empty.',
        task: 'Put the plant back to normal.',
        act: { label: 'End the fault', cmd: { type: 'reset' } },
        done: (t) => !gas(t).compressors.items.some((c) => c.failed) && gas(t).airReceiverBar > 7,
      },
      {
        title: 'What you learned',
        body: 'Medical gas has three layers: duty machines, standby machines and cylinders. The BMS starts none of them. It tells people which layer is in use and how long it will last. Now open the oxygen view and find its three layers yourself.',
      },
    ],
  },
  {
    id: 'lift-group',
    title: 'Lesson 5: How lifts work as a team',
    goal: 'See how a group controller answers calls, and why lifts must not be used in a fire.',
    route: '/lifts',
    asset: 'LGC-1',
    point: 'LGC-1.waiting',
    steps: [
      {
        title: 'Look inside the shaft',
        body: 'The motor at the top turns a wheel, and ropes connect the car to a counterweight. When the car goes up, the counterweight comes down. The motor lifts only the difference, which saves a lot of energy.',
      },
      {
        title: 'Watch a call being answered',
        body: 'People wait on the landing and a blue arrow lights up. The group controller compares the lifts and sends the one that can arrive soonest. A small blue mark on the shaft shows the next stop.',
        task: 'Wait until several calls have been answered.',
        done: (t) => lifts(t).answered >= 5,
        live: (t) => `${lifts(t).answered} answered, ${lifts(t).calls.length} waiting, average wait ${Math.round(lifts(t).avgWaitS)} s`,
      },
      {
        title: 'Find the lift that is missing',
        body: 'LIFT-6 is in planned maintenance, so two lifts do the work of three. Compare the waiting time with the 45 second limit on the trend. Long waits are often the first sign that something is wrong.',
      },
      {
        title: 'Start a fire drill',
        body: 'In a fire, shafts can fill with smoke and doors could open on the burning floor. The fire panel therefore takes the lifts away from the passengers.',
        task: 'Start the drill and wait until every lift is recalled.',
        act: { label: 'Start the fire drill', cmd: { type: 'startRun', scenarioId: 'fire-drill', mode: 'automatic' } },
        done: (t) => lifts(t).recall && lifts(t).lifts.every((l) => ['RECALL', 'MAINTENANCE'].includes(l.st)),
        live: (t) => `${lifts(t).lifts.filter((l) => l.st === 'RECALL').length} of 5 recalled`,
      },
      {
        title: 'Read the result',
        body: 'The cars stand at the ground floor with open doors, so firefighters can see that nobody is inside. If the fire were on the ground floor, the lifts would go to the first floor instead.',
        task: 'End the drill.',
        act: { label: 'End the drill', cmd: { type: 'reset' } },
        done: (t) => !lifts(t).recall,
      },
      {
        title: 'What you learned',
        body: 'Lifts have their own certified controller. The BMS watches waiting times, faults and supply, and it proves that the fire recall worked. It never moves a car. To go further, run a grid failure and see which lifts keep working.',
      },
    ],
  },
  {
    id: 'fire-chain',
    title: 'Lesson 6: One alarm, many actions',
    goal: 'Follow the chain of actions after a fire alarm, and use the cause and effect table to find the one that failed.',
    route: '/fire',
    asset: 'FACP-1',
    point: 'SPF-1.pressure',
    steps: [
      {
        title: 'Read the table before the fire',
        body: 'Scroll to the cause and effect table. Each row is a floor in alarm and each column is something that must happen. Engineers agree on this table with the fire authority and test every row.',
      },
      {
        title: 'Start a drill',
        body: 'This drill is only a simulation inside your browser. A detector on the third floor sees smoke.',
        task: 'Start the drill and wait until the smoke dampers are closed.',
        act: { label: 'Start the fire drill', cmd: { type: 'startRun', scenarioId: 'fire-drill', mode: 'automatic' } },
        done: (t) => fire(t).proof('dampers') === 'proven',
        live: (t) => `${Math.round(fire(t).s.alarmS)} s since the alarm`,
      },
      {
        title: 'Why each action helps',
        body: 'Dampers and stopped fans keep smoke in one compartment. The stair fans push clean air into the stairs, so smoke cannot follow the people who leave. "Proven" means that a separate sensor confirmed the action. A command alone proves nothing.',
        task: 'Wait until the stair pressure is above 40 Pa.',
        done: (t) => fire(t).s.stairFans.every((f) => f.pa > 40),
        live: (t) => `${fire(t).s.stairFans.map((f) => `${f.id} ${Math.round(f.pa)} Pa`).join(', ')}`,
      },
      {
        title: 'Watch the sprinklers',
        body: 'Open the Sprinklers view. A sprinkler opens from heat, not from the alarm, and only above the fire. Water flows, pressure falls below 6 bar, and that starts the fire pump.',
        task: 'Wait until the fire pump is proven.',
        done: (t) => fire(t).s.fpRunning,
        live: (t) => `Sprinkler main ${fire(t).s.mainPressureBar.toFixed(1)} bar`,
      },
      {
        title: 'Now find the fault',
        body: 'The same drill again, but one thing is broken. Go back to the Smoke control view, and look for smoke where it should not be.',
        task: 'Start the second drill and wait until the table shows a failure.',
        act: { label: 'Start the second drill', cmd: { type: 'startRun', scenarioId: 'fire-drill-damper', mode: 'automatic' } },
        done: (t) => fire(t).proof('dampers') === 'failed',
        live: (t) => `${Math.round(fire(t).s.alarmS)} s since the alarm`,
      },
      {
        title: 'Say what it means',
        body: 'The dampers on the third floor did not close, so smoke moves into the compartments beside the fire. Staff planned to move patients there. They must now move further, or down one floor.',
        task: 'End the drill.',
        act: { label: 'End the drill', cmd: { type: 'reset' } },
        done: (t) => !fire(t).source(),
      },
      {
        title: 'What you learned',
        body: 'A fire alarm is one cause with many effects across ventilation, lifts and water. Each effect needs its own proof. The fire panel does the work alone, and the BMS shows the result.',
      },
    ],
  },
];

export const lessonFor = (route: string): Lesson | undefined => LESSONS.find((l) => l.route === route);
