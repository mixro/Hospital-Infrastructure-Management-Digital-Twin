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
];
