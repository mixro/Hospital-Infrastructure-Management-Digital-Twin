import type { SubsystemModel } from './engine';
import { FireModel } from './subsystems/fire';
import { GasModel } from './subsystems/gas';
import { HvacModel } from './subsystems/hvac';
import { LiftModel } from './subsystems/lifts';
import { WaterModel } from './subsystems/water';

/** Subsystem models plugged into the engine; they react to the electrical model's state. */
export function createSubsystems(): SubsystemModel[] {
  return [new HvacModel(), new GasModel(), new WaterModel(), new LiftModel(), new FireModel()];
}

export function getModel<T extends SubsystemModel>(list: SubsystemModel[], id: string): T {
  return list.find((m) => m.id === id) as T;
}
