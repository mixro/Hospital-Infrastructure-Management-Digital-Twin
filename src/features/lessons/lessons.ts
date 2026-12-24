import type { TwinEngine } from '@/engine/engine';
import type { ColdModel } from '@/engine/subsystems/cold';
import type { EnergyModel } from '@/engine/subsystems/energy';
import type { FireModel } from '@/engine/subsystems/fire';
import type { GasModel } from '@/engine/subsystems/gas';
import type { HvacModel } from '@/engine/subsystems/hvac';
import type { LiftModel } from '@/engine/subsystems/lifts';
import type { LightingModel } from '@/engine/subsystems/lighting';
import type { SecurityModel } from '@/engine/subsystems/security';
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
const sec = (t: TwinEngine) => getModel<SecurityModel>(t.subsystems, 'security');
const cold = (t: TwinEngine) => getModel<ColdModel>(t.subsystems, 'cold');
const light = (t: TwinEngine) => getModel<LightingModel>(t.subsystems, 'lighting');
const energy = (t: TwinEngine) => getModel<EnergyModel>(t.subsystems, 'energy');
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
  {
    id: 'nurse-call',
    title: 'Lesson 7: When a patient calls',
    goal: 'Read a nurse call board, spot a ward that needs help, and see how security and fire safety work together.',
    route: '/security',
    asset: 'NCS-1',
    point: 'NCS-1.answer',
    steps: [
      {
        title: 'Read the board',
        body: 'Each box is a ward. A coloured card is a patient who called. Blue is a normal call, amber means that staff ask for help, and red is an emergency. A tick means that a nurse is at the bed.',
      },
      {
        title: 'A ward without enough staff',
        body: 'The server does not only ring. It also measures how long each patient waits, so managers can see where staff are missing.',
        task: 'Start the fault, set the speed to ×5 or faster, and wait for the first alarm about a long wait.',
        act: { label: 'Start the fault', cmd: { type: 'startRun', scenarioId: 'ward-short-staffed', mode: 'automatic' } },
        done: (t) => t.alarms.isOpen('CALL_WAIT', 'NC-MED-A') || t.alarms.isOpen('CALL_EMERGENCY', 'NC-MED-A'),
        live: (t) => `Medical ward A: ${sec(t).waiting('MED-A').length} waiting, longest ${Math.round(t.tel.num('NC-MED-A.longest'))} s`,
      },
      {
        title: 'What the BMS can and cannot do',
        body: 'The BMS cannot help the patient. It can show the problem to the right person early, and keep a record. That record is often the reason why a ward gets more staff.',
        task: 'End the fault.',
        act: { label: 'End the fault', cmd: { type: 'reset' } },
        done: (t) => sec(t).waiting('MED-A').length < 3,
      },
      {
        title: 'Doors that must open',
        body: 'Open the Doors view. Locks protect medicines and babies, but in a fire nobody may be locked in. The fire panel therefore releases the locks.',
        task: 'Start a fire drill and wait until every door is released.',
        act: { label: 'Start the fire drill', cmd: { type: 'startRun', scenarioId: 'fire-drill', mode: 'automatic' } },
        done: (t) => sec(t).doors.every((d) => d.st === 'RELEASED'),
        live: (t) => `${sec(t).doors.filter((d) => d.st === 'RELEASED').length} of 8 released`,
      },
      {
        title: 'Why one door waited',
        body: 'The maternity door opened about 15 seconds later than the others. The delay gives staff time to look, because a false alarm can be used to steal a baby. Safety and security often pull in different directions, and engineers must agree the balance.',
        task: 'End the drill.',
        act: { label: 'End the drill', cmd: { type: 'reset' } },
        done: (t) => !sec(t).released,
      },
      {
        title: 'What you learned',
        body: 'Different systems share one building. The nurse call measures care, the locks protect people, and the fire panel is always stronger than the locks. The BMS brings their alarms to one screen.',
      },
    ],
  },
  {
    id: 'cold-chain',
    title: 'Lesson 8: Keep the blood cold',
    goal: 'Learn why a fridge has two temperatures, and decide what to do when one fails.',
    route: '/cold',
    asset: 'CS-BLD',
    point: 'CS-BLD.product',
    steps: [
      {
        title: 'Two temperatures',
        body: 'The blue pointer shows the air and the dark pointer shows the contents. Air changes in seconds when the door opens. The blood changes slowly, because it is heavy. Only the contents tell you whether the blood is safe.',
      },
      {
        title: 'Watch the compressor',
        body: 'It starts when the air is 1 degree above the setpoint and stops 1 degree below. This gap stops it from starting too often, which would wear it out.',
        task: 'Set the speed to ×5 or faster and wait until the blood fridge compressor has started three times.',
        done: (t) => cold(t).fridges[0].starts >= 3,
        live: (t) => `Air ${t.tel.num('CS-BLD.air').toFixed(1)} °C, contents ${t.tel.num('CS-BLD.product').toFixed(1)} °C`,
      },
      {
        title: 'The compressor fails',
        body: 'It is told to run, but it does not. The air warms first.',
        task: 'Start the fault and wait for the first alarm.',
        act: { label: 'Start the fault', cmd: { type: 'startRun', scenarioId: 'blood-fridge-fail', mode: 'automatic' } },
        done: (t) => t.alarms.isOpen('COMP_FAIL', 'CS-BLD') || t.alarms.isOpen('COLD_AIR', 'CS-BLD'),
        live: (t) => `Air ${t.tel.num('CS-BLD.air').toFixed(1)} °C, contents ${t.tel.num('CS-BLD.product').toFixed(1)} °C`,
      },
      {
        title: 'How much time do you have?',
        body: 'Look at the trend of the contents. The blood is still below 6 °C, so it is still safe. This is the time to move it to another fridge. Follow the line and guess when it will reach 6 °C.',
        task: 'Wait until the contents pass 6 °C.',
        done: (t) => t.tel.num('CS-BLD.product') > 6,
        live: (t) => `Contents ${t.tel.num('CS-BLD.product').toFixed(1)} °C`,
      },
      {
        title: 'Too late',
        body: 'Now the alarm is critical and the blood must not be used. The first alarm was the useful one. An alarm is only worth something if somebody acts while there is still time.',
        task: 'End the fault.',
        act: { label: 'End the fault', cmd: { type: 'reset' } },
        done: (t) => t.tel.num('CS-BLD.product') < 6,
      },
      {
        title: 'What you learned',
        body: 'Measure what matters, which is the product and not the air. Early warnings give time to act, and records prove that a medicine was always kept safe. To go further, open the IT server room view and stop both coolers.',
      },
    ],
  },
  {
    id: 'daylight',
    title: 'Lesson 9: Light only where it is needed',
    goal: 'See how lamps follow daylight and people, find the waste, and test the emergency lights.',
    route: '/lighting',
    asset: 'LTG-WRD',
    point: 'LTG-WRD.level',
    steps: [
      {
        title: 'Six zones, five ideas',
        body: 'Read the line under each room. Some zones follow daylight, one follows people and opening hours, corridors dim at night, and outdoor lamps wait for darkness. Theatres are never switched by the BMS, because a surgeon must never lose light.',
      },
      {
        title: 'Daylight saves energy',
        body: 'The ward needs 300 lux on the beds. A sensor measures daylight and lamps together, and the controller adds only what is missing.',
        task: 'Set the ward light level to 200 lux and wait until the lamps dim.',
        done: (t) => t.ctl.sp('LTG-WRD.sp') <= 200 && light(t).zones[0].lux < 280,
        live: (t) => `Lamps ${Math.round(light(t).zones[0].level)}%, light ${Math.round(light(t).zones[0].lux)} lux`,
      },
      {
        title: 'Leave a light on',
        body: 'Somebody switched the outdoor lamps to manual for a repair and forgot them.',
        task: 'Select "Outside and car park" and set its lamps to Manual, 100%.',
        done: (t) => t.ctl.out('LTG-EXT.level').mode === 'manual' && t.ctl.out('LTG-EXT.level').manual >= 95,
        live: (t) => `All lighting ${light(t).kw.toFixed(0)} kW`,
      },
      {
        title: 'What it costs',
        body: 'Those lamps use 12 kW, day and night. In one year, burning by day alone wastes about 50,000 kWh. The BMS shows a violet M on every output in manual, so that somebody finds it.',
        task: 'Set the lamps back to Auto, and the ward back to 300 lux.',
        done: (t) => t.ctl.out('LTG-EXT.level').mode === 'auto' && t.ctl.sp('LTG-WRD.sp') === 300,
      },
      {
        title: 'Test the emergency lights',
        body: 'When the supply fails, exit lights run from a battery so that people can leave. A battery that is never tested may be dead when it is needed.',
        task: 'Select the emergency lighting battery and set the test to On.',
        done: (t) => light(t).emergency.testing && light(t).emergency.on,
        live: (t) => `Battery ${Math.round(light(t).emergency.batteryPct)}%`,
      },
      {
        title: 'End the test',
        body: 'In real buildings a short test is done every month and a full test every year. The results are kept for the fire authority.',
        task: 'Set the test back to Auto.',
        done: (t) => t.ctl.out('ELB-1.test').mode === 'auto',
      },
      {
        title: 'What you learned',
        body: 'Good lighting control gives enough light, never too much, and only where people are. To go further, run a grid failure in the Simulation Center and watch which rooms go dark.',
      },
    ],
  },
  {
    id: 'energy-hunt',
    title: 'Lesson 10: Hunt the wasted energy',
    goal: 'Use the energy meters to find something that was left on, and see what it costs.',
    route: '/energy',
    asset: 'EMS-1',
    point: 'EMS-1.total',
    steps: [
      {
        title: 'Read the picture',
        body: 'Electricity enters on the left and leaves as useful work on the right. The thickness shows the power. Find the three thickest bands. Small savings there are worth more than large savings in a thin one.',
      },
      {
        title: 'Compare with a usual day',
        body: 'A number alone says little. Is 160 kW for air handling a lot? The comparison table below the picture shows what is usual for this hour and this weather.',
      },
      {
        title: 'Create some waste',
        body: 'Air handling units use fans, and then heat air again so that it is not too cold for patients.',
        task: 'Open the HVAC page, select AHU-WRD, set its supply fan and its reheat to Manual at 100%, and come back here.',
        done: (t) => ['fan', 'reheat'].every((k) => t.ctl.out(`AHU-WRD.${k}`).mode === 'manual' && t.ctl.out(`AHU-WRD.${k}`).manual >= 95),
        live: (t) => `Air handling ${Math.round(t.tel.num('EMS-1.air'))} kW`,
      },
      {
        title: 'Let the meter find it',
        body: 'The energy system does not know what you changed. It only sees that air handling uses more than usual.',
        task: 'Wait until the energy page reports more energy than usual.',
        done: (t) => t.alarms.isOpen('ENERGY_WASTE', 'EMS-1'),
        live: (t) => `Air handling ${Math.round(energy(t).avg.air)} kW, usual ${Math.round(energy(t).expected('air'))} kW`,
      },
      {
        title: 'The hidden cost',
        body: 'The wards now receive hot air, so the chillers must work harder too. One forgotten switch makes two systems fight each other. This is one of the most common faults in real buildings.',
        task: 'Set both outputs of AHU-WRD back to Auto.',
        done: (t) => ['fan', 'reheat'].every((k) => t.ctl.out(`AHU-WRD.${k}`).mode === 'auto'),
      },
      {
        title: 'What you learned',
        body: 'Metering turns a feeling into a fact. First compare with what is usual, then follow the difference to one system, one machine and one switch. You have now completed all the system lessons.',
      },
    ],
  },
];

export const lessonFor = (route: string): Lesson | undefined => LESSONS.find((l) => l.route === route);
