import type { FaultInjection, FaultKind, Id, SimParams, TwinEvent } from '@/domain/types';
import type { AlarmBook, AlarmCtx } from './alarms';
import type { Rng } from './rng';
import type { Telemetry } from './telemetry';

/** Faults currently in effect (activated by the scenario at their `atS`). */
export class FaultSet {
  private active: FaultInjection[] = [];
  set(list: FaultInjection[]) {
    this.active = list;
  }
  has(kind: FaultKind, target?: Id): boolean {
    return this.active.some((f) => f.kind === kind && (target === undefined || f.target === target));
  }
  list() {
    return this.active;
  }
}

/** Everything a subsystem model needs during one tick. */
export interface TickCtx extends AlarmCtx {
  dt: number;
  rng: Rng;
  params: SimParams;
  faults: FaultSet;
  alarms: AlarmBook;
  tel: Telemetry;
  log: (e: Omit<TwinEvent, 'id' | 't' | 'at' | 'runId'>) => void;
}
