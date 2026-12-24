/**
 * Core domain model for the hospital digital twin.
 *
 * Every entity has a stable, human-readable string ID that is shared by the
 * diagrams, the 3D model, alarms, reports and the asset register. Values always
 * carry their data source and quality so simulated values can never be
 * presented as measured ones.
 */

export type Id = string;

/** ISO-8601 UTC timestamp. Always stored in UTC, displayed in the user's time zone. */
export type IsoTime = string;

export type Status = 'normal' | 'warning' | 'critical' | 'offline' | 'unknown';
export type DataSource = 'simulated' | 'measured' | 'manual' | 'calculated';
export type Quality = 'good' | 'uncertain' | 'bad' | 'stale';
export type Severity = 'info' | 'warning' | 'critical';

export type Subsystem = 'electrical' | 'hvac' | 'medical_gas' | 'water' | 'lifts' | 'fire' | 'security' | 'cold' | 'lighting' | 'energy' | 'beds';

// ---------------------------------------------------------------------------
// Organisational structure: Hospital → Site → Building → Floor → Department → Ward/Room
// ---------------------------------------------------------------------------

export interface Hospital {
  id: Id;
  name: string;
  shortName: string;
  /** Always true for the prototype: the hospital is fictional. */
  fictional: true;
  timezone: string;
  sites: Site[];
}

export interface Site {
  id: Id;
  name: string;
  buildings: Building[];
}

export interface Building {
  id: Id;
  name: string;
  floors: Floor[];
}

export interface Floor {
  id: Id;
  buildingId: Id;
  level: number;
  name: string;
}

export interface Department {
  id: Id;
  name: string;
  floorId: Id;
  /** Departments that are clinically sensitive to supply loss (ICU, theatres...). */
  critical: boolean;
  /** Position on the floor plate for schematic views, in plate units (0-100). */
  plate: { x: number; z: number; w: number; d: number };
}

export interface Ward {
  id: Id;
  code: string;
  name: string;
  departmentId: Id;
  floorId: Id;
  configuredBeds: number;
  /** Occupancy % above which a capacity warning is raised (configurable). */
  warnOccupancyPct: number;
  /** Occupancy % above which a critical capacity alert is raised (configurable). */
  critOccupancyPct: number;
}

export interface Room {
  id: Id;
  name: string;
  departmentId?: Id;
  floorId: Id;
  kind: 'clinical' | 'plant' | 'support';
}

// ---------------------------------------------------------------------------
// Beds (operational capacity only: no patient data, ever)
// ---------------------------------------------------------------------------

export type BedStatus = 'occupied' | 'available' | 'reserved' | 'cleaning' | 'out_of_service';

export interface Bed {
  id: Id; // e.g. ICU-A-001
  wardId: Id;
  status: BedStatus;
  since: IsoTime;
  /** Only for out_of_service beds. */
  oosReason?: string;
  /** Anonymous synthetic stay reference, never a patient identifier. */
  stayRef?: string;
}

export interface BedStatusChange {
  bedId: Id;
  from: BedStatus;
  to: BedStatus;
  at: IsoTime;
  by: string;
  source: DataSource;
}

export interface WardCounts {
  configured: number;
  operational: number;
  occupied: number;
  available: number;
  reserved: number;
  cleaning: number;
  outOfService: number;
  /** occupied / operational (configured − out of service), 0-100. */
  occupancyPct: number;
  /** True when the five status counts sum to the configured total. */
  reconciled: boolean;
}

// ---------------------------------------------------------------------------
// Assets and telemetry
// ---------------------------------------------------------------------------

export interface Quantity {
  value: number;
  unit: string;
}

export interface Asset {
  id: Id;
  name: string;
  subsystem: Subsystem;
  type: string;
  category: string;
  manufacturer?: string;
  model?: string;
  serial?: string;
  locationId: Id; // floor, room or department id
  departmentId?: Id;
  installed?: string;
  rating?: Record<string, Quantity>;
  /** 1 (low) to 5 (life-safety critical). */
  criticality: 1 | 2 | 3 | 4 | 5;
  dataSource: DataSource;
  notes?: string;
  /** Position in the 3D schematic, in plate units, for assets shown in 3D. */
  plate?: { x: number; z: number };
}

/** AI/AO: analogue in/out. DI/DO: digital in/out. AV: value held in the controller, such as a setpoint. */
export type IoKind = 'AI' | 'AO' | 'DI' | 'DO' | 'AV';

export interface TelemetryPoint {
  id: Id; // `${assetId}.${key}`
  assetId: Id;
  key: string;
  label: string;
  unit: string;
  decimals: number;
  limits?: { loLo?: number; lo?: number; hi?: number; hiHi?: number };
  /** Controller input/output type for points that belong to a BMS controller. */
  io?: IoKind;
  /** Controller that owns the point, e.g. `DDC-AHU-THR`. */
  controller?: Id;
  /** Seconds without an update before the value is treated as stale. */
  staleAfterS: number;
}

export interface Reading {
  pointId: Id;
  ts: IsoTime;
  /** Simulation clock seconds at which the reading was produced. */
  t: number;
  value: number | string | boolean;
  quality: Quality;
  source: DataSource;
  runId?: Id;
}

export interface TrendSample {
  t: number;
  v: number;
}

// ---------------------------------------------------------------------------
// Electrical topology
// ---------------------------------------------------------------------------

export type ElecNodeKind = 'grid' | 'generator' | 'breaker' | 'transformer' | 'bus' | 'ats' | 'ups' | 'load';

export interface ElecNode {
  id: Id;
  kind: ElecNodeKind;
  name: string;
  assetId?: Id;
  nominalV: number;
  /** Schematic layout on the single-line diagram (SVG units). */
  /** `tie` marks a bus coupler, drawn between the two buses it joins. */
  layout?: { x: number; y: number; w?: number; label?: 'above' | 'below'; tie?: [Id, Id] };
}

export interface ElecLink {
  id: Id;
  from: Id;
  to: Id;
  /** For links entering an ATS: which input they are. `backup` feeds a bus only while its first feed is dead. */
  role?: 'normal' | 'emergency' | 'backup';
}

export type LoadClass = 'critical_ups' | 'essential_gen' | 'normal' | 'sheddable';

export interface Load {
  id: Id;
  nodeId: Id; // the load node in the topology
  name: string;
  kw: number;
  pf: number;
  cls: LoadClass;
  /** Lower numbers are shed first. Undefined = never shed automatically. */
  shedPriority?: number;
  departmentIds: Id[];
}

export interface ElectricalTopology {
  nodes: ElecNode[];
  links: ElecLink[];
  loads: Load[];
}

// ---------------------------------------------------------------------------
// Alarms and events
// ---------------------------------------------------------------------------

export type AlarmState = 'active' | 'acknowledged' | 'cleared';

export interface AlarmComment {
  at: IsoTime;
  by: string;
  text: string;
}

export interface Alarm {
  id: Id;
  code: string;
  assetId: Id;
  subsystem: Subsystem;
  title: string;
  description: string;
  severity: Severity;
  state: AlarmState;
  firstAt: IsoTime;
  lastAt: IsoTime;
  /** Simulation clock second of first occurrence. */
  firstT: number;
  occurrences: number;
  ackBy?: string;
  ackAt?: IsoTime;
  clearedAt?: IsoTime;
  comments: AlarmComment[];
  source: DataSource;
  runId?: Id;
  locationId?: Id;
  affectedDepartmentIds: Id[];
}

export type EventKind = 'stage' | 'state' | 'alarm' | 'clear' | 'command' | 'info';

export interface TwinEvent {
  id: Id;
  t: number;
  at: IsoTime;
  kind: EventKind;
  severity: Severity | 'ok';
  subsystem: Subsystem | 'system';
  assetId?: Id;
  text: string;
  runId?: Id;
}

// ---------------------------------------------------------------------------
// Simulation
// ---------------------------------------------------------------------------

export type ScenarioStage =
  | 'NORMAL'
  | 'GRID_FAILURE'
  | 'GEN_START'
  | 'ATS_TRANSFER'
  | 'GEN_OPERATION'
  | 'RESTORATION';

export type FaultKind =
  | 'gen_fail_to_start'
  | 'gen_fail_to_reach_rated'
  | 'gen_unavailable'
  | 'ats_fail_to_transfer'
  | 'ups_low_battery'
  | 'ups_overload'
  | 'disable_load_shedding'
  | 'feeder_trip'
  | 'comms_loss'
  | 'ahu_fan_fail'
  | 'chiller_trip'
  | 'filter_blocked'
  | 'pump_fail'
  | 'tower_fan_fail'
  | 'valve_stuck'
  | 'sensor_drift'
  | 'o2_vie_low'
  | 'gas_pipeline_leak'
  | 'tx_trip'
  | 'heater_fail'
  | 'water_main_loss'
  | 'water_leak'
  | 'lift_fault'
  | 'fire_alarm_drill'
  | 'damper_stuck'
  | 'fire_device_fault'
  | 'door_open'
  | 'door_forced'
  | 'camera_fail'
  | 'staff_short'
  | 'fridge_fail'
  | 'lamp_fail';

export interface FaultInjection {
  kind: FaultKind;
  /** Asset or load id the fault applies to. */
  target: Id;
  /** Simulation second after run start at which the fault takes effect (default 0). */
  atS?: number;
  /** The alarms of this equipment are switched off, so the student has to read the plant itself. */
  quiet?: boolean;
}

export interface SimParams {
  gen: {
    crankS: number;
    rampS: number;
    stableS: number;
    maxStartAttempts: number;
    /** Max time in STABILISING before fail-to-reach-rated. */
    reachRatedTimeoutS: number;
    cooldownS: number;
    vBand: [number, number];
    fBand: [number, number];
    /** Max fraction of rating before load shedding (0-1.2). */
    loadLimit: number;
    /** Fraction of rating above which an overload trip timer runs. */
    overloadTrip: number;
    overloadTripS: number;
    fuelLPerKwh: number;
  };
  ats: {
    lossDetectS: number;
    transferDelayS: number;
    neutralS: number;
    retransferS: number;
  };
  ups: {
    rechargeKw: number;
    efficiency: number;
    lowSocPct: number;
  };
  /** Automatic mode: grid is restored after this long on generator. */
  autoRestoreAfterS: number;
  loadShedding: boolean;
}

export interface ScriptStep {
  atS: number;
  action: 'grid_off' | 'grid_on';
}

export interface Scenario {
  id: Id;
  name: string;
  description: string;
  /** Whether the scenario starts with a grid failure. */
  gridFailure: boolean;
  faults: FaultInjection[];
  /** Used by fault-finding exercises: not listed, and the event log does not name the faults. */
  hidden?: boolean;
  params?: Partial<{ [K in keyof SimParams]: Partial<SimParams[K]> | SimParams[K] }>;
  requires?: Permission;
}

export type RunMode = 'guided' | 'automatic';

export interface RunOutcome {
  completed: boolean;
  durationS: number;
  essentialRestoredAfterS?: number;
  criticalLossS: number;
  maxGenLoadPct: number;
  departmentsAffected: Id[];
  loadsShed: Id[];
  alarmsRaised: number;
  transfers: number;
  summary: string;
}

export interface SimRun {
  id: Id;
  scenarioId: Id;
  scenarioName: string;
  seed: number;
  mode: RunMode;
  params: SimParams;
  faults: FaultInjection[];
  startedAt: IsoTime;
  endedAt?: IsoTime;
  startT: number;
  events: TwinEvent[];
  stages: { stage: ScenarioStage; t: number }[];
  outcome?: RunOutcome;
}

// ---------------------------------------------------------------------------
// Maintenance
// ---------------------------------------------------------------------------

export type WorkOrderStatus = 'planned' | 'in_progress' | 'overdue' | 'completed';
export type WorkOrderKind = 'preventive' | 'corrective';

export interface WorkOrder {
  id: Id;
  assetId: Id;
  kind: WorkOrderKind;
  title: string;
  reportedFault?: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: WorkOrderStatus;
  team: string;
  plannedDate: string; // YYYY-MM-DD
  completedDate?: string;
  downtimeH: number;
  notes: string;
  costEstimate?: number;
}

export interface MaintenanceSchedule {
  id: Id;
  assetId: Id;
  task: string;
  intervalDays: number;
  lastDone: string;
  team: string;
}

// ---------------------------------------------------------------------------
// Users and permissions
// ---------------------------------------------------------------------------

export type Role = 'admin' | 'engineer' | 'facility_manager' | 'ward_manager' | 'viewer';

export type Permission =
  | 'sim.run'
  | 'sim.run_restricted'
  | 'alarm.ack'
  | 'alarm.comment'
  | 'bed.update'
  | 'config.edit'
  | 'user.manage'
  | 'audit.view'
  | 'maintenance.edit'
  | 'control.operate';

export interface DemoUser {
  id: Id;
  name: string;
  role: Role;
}

export interface AuditEntry {
  id: Id;
  at: IsoTime;
  user: string;
  role: Role;
  action: string;
  target: string;
  allowed: boolean;
}
