import type { AuditEntry, BedStatus, DemoUser, FaultInjection, Id, RunMode, SimParams } from '@/domain/types';
import type { NewWorkOrder } from '@/engine/maintenance';
import type { TwinEngine } from '@/engine/engine';

export type Command =
  | { type: 'startRun'; scenarioId: Id; mode: RunMode; faults?: FaultInjection[] }
  | { type: 'next' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'endRun' }
  | { type: 'reset' }
  | { type: 'setSpeed'; speed: number }
  | { type: 'setMode'; mode: RunMode }
  | { type: 'ackAlarm'; alarmId: Id }
  | { type: 'commentAlarm'; alarmId: Id; text: string }
  | { type: 'setBedStatus'; bedId: Id; to: BedStatus; reason?: string }
  | { type: 'createWorkOrder'; wo: NewWorkOrder }
  | { type: 'advanceWorkOrder'; workOrderId: Id; to: 'in_progress' | 'completed'; note?: string; downtimeH?: number }
  | { type: 'setWardThresholds'; wardId: Id; warnPct: number; critPct: number }
  | { type: 'setSimParams'; params: SimParams }
  | { type: 'setLabSpeed'; speed: number }
  | { type: 'setSetpoint'; pointId: Id; value: number }
  | { type: 'setOutput'; pointId: Id; mode: 'auto' | 'manual'; value?: number }
  | { type: 'tuneLoop'; pointId: Id; kp: number; ti: number }
  | { type: 'setSchedule'; pointId: Id; enabled: boolean; startH: number; stopH: number }
  | { type: 'resetControls' };

/** Run speeds offered in the UI: how many simulated seconds pass per real second. */
export const SPEEDS = [1, 2, 5, 10, 20, 50, 100] as const;
export const MAX_SPEED = 100;

export type CommandResult = { ok: true } | { ok: false; error: string };

export interface ClockState {
  playing: boolean;
  /** Speed of a simulation run. */
  speed: number;
  /** Speed while no run is active, so slow plant can be watched without starting a scenario. */
  labSpeed: number;
}

/**
 * The only way the UI talks to the twin. Today it is backed by the in-browser
 * simulation (SimulatedSource). A future RemoteSource can implement the same
 * interface over REST + WebSocket, with permissions enforced server-side.
 */
export interface TwinSource {
  readonly kind: 'simulated' | 'remote';
  readonly twin: TwinEngine;
  readonly clock: ClockState;
  readonly audit: AuditEntry[];
  subscribe(fn: () => void): () => void;
  command(cmd: Command, user: DemoUser): CommandResult;
  start(): void;
  stop(): void;
}
