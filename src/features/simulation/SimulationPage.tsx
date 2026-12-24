import { Pause, Play, RotateCcw, SkipForward, Square, Zap } from 'lucide-react';
import { useState } from 'react';
import { can } from '@/domain/permissions';
import type { FaultInjection, FaultKind, RunMode } from '@/domain/types';
import { STAGES } from '@/engine/engine';
import { fmtNum, fmtRunClock, fmtTime } from '@/lib/format';
import { deptById } from '@/seed/hospital';
import { SCENARIOS } from '@/seed/scenarios';
import { source, useTwin, useTwinStore, useUser } from '@/store/twinStore';
import { Btn, Empty, Field, inputCls, Kpi, PageHeader, Panel, Pill } from '@/ui';
import EventList from '../alarms/EventList';
import { DepartmentImpact } from '../electrical/ElectricalPage';
import SingleLineDiagram from '../electrical/SingleLineDiagram';
import AssetDetail from '../assets/AssetDetail';
import SpeedControl from './SpeedControl';

const EXTRA_FAULTS: { kind: FaultKind; target: string; label: string }[] = [
  { kind: 'gen_fail_to_start', target: 'GEN-1', label: 'GEN-1 fails to start' },
  { kind: 'gen_unavailable', target: 'GEN-2', label: 'GEN-2 unavailable' },
  { kind: 'gen_fail_to_reach_rated', target: 'GEN-2', label: 'GEN-2 fails to reach rated voltage' },
  { kind: 'ats_fail_to_transfer', target: 'ATS-1', label: 'ATS-1 fails to transfer' },
  { kind: 'ups_low_battery', target: 'UPS-1', label: 'UPS-1 battery nearly empty' },
  { kind: 'ups_overload', target: 'UPS-2', label: 'UPS-2 overload' },
  { kind: 'disable_load_shedding', target: 'ESS-DB', label: 'Disable automatic load shedding' },
  { kind: 'feeder_trip', target: 'LD-ICU-ESS', label: 'ICU/HDU essential feeder trips' },
  { kind: 'comms_loss', target: 'TX-1', label: 'TX-1 communication loss' },
  { kind: 'ahu_fan_fail', target: 'AHU-ICU', label: 'AHU-ICU supply fan fails' },
  { kind: 'filter_blocked', target: 'AHU-THR', label: 'AHU-THR filter blocking' },
  { kind: 'pump_fail', target: 'CWP-1', label: 'Condenser water pump CWP-1 fails' },
  { kind: 'tower_fan_fail', target: 'CT-1', label: 'Cooling tower CT-1 fan fails' },
  { kind: 'valve_stuck', target: 'AHU-MAT', label: 'AHU-MAT cooling valve sticks' },
  { kind: 'sensor_drift', target: 'AHU-WRD', label: 'AHU-WRD room sensor reads 3 °C low' },
  { kind: 'tx_trip', target: 'TX-2', label: 'Transformer TX-2 trips' },
  { kind: 'pump_fail', target: 'TP-1', label: 'Water transfer pump TP-1 fails' },
  { kind: 'heater_fail', target: 'CAL-1', label: 'Hot water heater CAL-1 fails' },
  { kind: 'water_main_loss', target: 'WM-1', label: 'Municipal water supply lost' },
  { kind: 'pump_fail', target: 'AC-1', label: 'Medical air compressor AC-1 fails' },
  { kind: 'pump_fail', target: 'VP-1', label: 'Vacuum pump VP-1 fails' },
  { kind: 'lift_fault', target: 'LIFT-2', label: 'LIFT-2 stops on fault' },
  { kind: 'damper_stuck', target: 'SD-L3', label: 'Smoke dampers on floor 3 stuck open' },
  { kind: 'door_open', target: 'DOOR-MAT', label: 'Maternity door held open' },
  { kind: 'camera_fail', target: 'CAM-1', label: 'Main entrance camera fails' },
  { kind: 'fridge_fail', target: 'CS-PLS', label: 'Plasma freezer compressor fails' },
  { kind: 'pump_fail', target: 'CRAC-1', label: 'IT room cooler CRAC-1 fails' },
  { kind: 'lamp_fail', target: 'LTG-COR', label: 'Half of the corridor lamps fail' },
  { kind: 'fire_device_fault', target: 'FZ-L2', label: 'Detector faults in zone FZ-L2' },
];

function Stepper() {
  const { twin } = useTwin();
  const rs = twin.rs;
  const ci = STAGES.findIndex((s) => s.id === (rs?.stage ?? 'NORMAL'));
  const reached = new Set(rs?.run.stages.map((s) => s.stage));
  return (
    <ol className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-6" aria-label="Scenario stages">
      {STAGES.map((s, i) => {
        const cur = rs && !rs.complete && i === ci;
        const blocked = cur && !!rs?.blocked;
        const done = !!rs && (rs.complete || reached.has(s.id)) && !cur;
        const at = rs?.run.stages.filter((x) => x.stage === s.id).at(-1);
        return (
          <li
            key={s.id}
            aria-current={cur ? 'step' : undefined}
            className={`relative overflow-hidden rounded-md border px-2.5 py-2 text-[13px] transition-colors ${blocked ? 'crit-glow border-crit bg-crit/12' : cur ? 'border-sim bg-sim/12' : done ? 'border-line bg-panel-2' : 'border-line text-mute'}`}
          >
            <div className={`font-mono text-[11.5px] font-semibold ${blocked ? 'text-crit' : cur ? 'text-sim' : done ? 'text-ok' : 'text-faint'}`}>
              STAGE {s.n}
              {cur ? (blocked ? ' · BLOCKED' : ' · NOW') : done ? ' · DONE' : ''}
            </div>
            {cur && !blocked && <span className="progress-stripes absolute inset-x-0 bottom-0 h-1 bg-sim" aria-hidden />}
            <div className="leading-tight">{blocked ? rs!.blocked : s.label}</div>
            {at && <div className="font-mono text-[11px] text-faint">{fmtRunClock(at.t)}</div>}
          </li>
        );
      })}
    </ol>
  );
}

function Outcome() {
  const { twin } = useTwin();
  const run = twin.runs[0];
  if (!run?.outcome) return <Empty>The outcome summary appears when a run completes or is ended.</Empty>;
  const o = run.outcome;
  return (
    <div className="space-y-2 text-[13px]">
      <p>
        <b>{run.id}</b> · {run.scenarioName} · {o.completed ? 'completed' : 'ended early'}
      </p>
      <p className="text-mute">{o.summary.charAt(0).toUpperCase() + o.summary.slice(1)}</p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-2">
        <Kpi label="Run duration" value={fmtRunClock(o.durationS).slice(2)} tone="sim" />
        <Kpi
          label="Essential restored after"
          value={o.essentialRestoredAfterS !== undefined ? `${fmtNum(o.essentialRestoredAfterS, 1)} s` : 'never'}
          tone={o.essentialRestoredAfterS !== undefined ? 'ok' : 'crit'}
        />
        <Kpi label="Critical load lost" value={`${fmtNum(o.criticalLossS)} s`} tone={o.criticalLossS > 0 ? 'crit' : 'ok'} />
        <Kpi label="Peak generator load" value={`${fmtNum(o.maxGenLoadPct)}%`} tone={o.maxGenLoadPct > 100 ? 'crit' : o.maxGenLoadPct > 90 ? 'warn' : 'ok'} />
        <Kpi label="ATS transfers" value={o.transfers} tone="sim" />
        <Kpi label="Alarms raised" value={o.alarmsRaised} tone={o.alarmsRaised ? 'warn' : 'ok'} />
      </div>
      {o.departmentsAffected.length > 0 && <p className="text-mute">Departments affected: {o.departmentsAffected.map((d) => deptById.get(d)?.name ?? d).join(', ')}</p>}
      {o.loadsShed.length > 0 && <p className="text-mute">Loads shed: {o.loadsShed.map((id) => twin.elec.g.loadById.get(id)?.name ?? id).join(', ')}</p>}
    </div>
  );
}

export default function SimulationPage() {
  const { twin } = useTwin();
  const run = useTwinStore((s) => s.run);
  const tz = useTwinStore((s) => s.tz);
  const user = useUser();
  const [scenarioId, setScenarioId] = useState(SCENARIOS[0].id);
  const [mode, setMode] = useState<RunMode>('guided');
  const [extra, setExtra] = useState<FaultInjection[]>([]);
  const [sel, setSel] = useState<string | null>('ATS-1');
  const rs = twin.rs;
  const active = !!rs && !rs.complete;
  const sc = SCENARIOS.find((s) => s.id === scenarioId)!;
  const canRun = can(user.role, 'sim.run');
  const canRestricted = can(user.role, 'sim.run_restricted');
  const needsRestricted = sc.requires === 'sim.run_restricted' || extra.length > 0;
  const playing = source.clock.playing;
  const waitingOnGrid = active && !twin.elec.s.grid && (rs!.stage === 'GEN_OPERATION' || !!rs!.blocked);

  return (
    <div className="space-y-3">
      <PageHeader
        title="Simulation Center"
        sub="Software-only scenarios. Nothing here sends commands to equipment, timings are compressed for demonstration and are not real equipment timings, and the modelled architecture is not a validated design."
        right={!canRun && <Pill tone="warn">Your role can view runs but not start them</Pill>}
      />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[380px_minmax(0,1fr)]">
        <Panel title="Scenario">
          <div className="space-y-3">
            <Field label="Scenario">
              <select className={inputCls} value={scenarioId} onChange={(e) => setScenarioId(e.target.value)} disabled={active}>
                {SCENARIOS.filter((s) => !s.hidden).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.requires === 'sim.run_restricted' ? ' (fault injection)' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <p className="text-[13px] text-mute">{sc.description}</p>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Mode">
                <div className="inline-flex overflow-hidden rounded-md border border-line-2" role="group">
                  {(['guided', 'automatic'] as const).map((m) => (
                    <button
                      key={m}
                      aria-pressed={(active ? twin.mode : mode) === m}
                      onClick={() => {
                        setMode(m);
                        if (active) run({ type: 'setMode', mode: m });
                      }}
                      className={`min-h-10 px-3 text-[13.5px] ${(active ? twin.mode : mode) === m ? 'bg-acc/25 text-ink' : 'text-mute'}`}
                    >
                      {m === 'guided' ? 'Guided' : 'Automatic'}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Speed">
                <SpeedControl />
              </Field>
            </div>
            <p className="text-[12px] text-faint">
              Speed sets how many simulated seconds pass per real second during a run (×1 is real time) and can be changed while it runs, here or in the banner on any page. Guided mode pauses at each stage until you press Next; you restore the grid. Automatic mode runs through and restores the grid after {twin.params.autoRestoreAfterS} s on generator.
            </p>
            <fieldset disabled={active}>
              <legend className="mb-1 text-[12.5px] text-mute">Additional fault injection {canRestricted ? '' : '(engineer or admin only)'}</legend>
              <div className="grid grid-cols-1 gap-0.5">
                {EXTRA_FAULTS.map((f) => {
                  const on = extra.some((x) => x.kind === f.kind && x.target === f.target);
                  return (
                    <label key={f.label} className="flex min-h-8 items-center gap-2 text-[13px]">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[#ef5350]"
                        checked={on}
                        disabled={!canRestricted}
                        onChange={() => setExtra((xs) => (on ? xs.filter((x) => !(x.kind === f.kind && x.target === f.target)) : [...xs, { kind: f.kind, target: f.target }]))}
                      />
                      {f.label}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <div className="flex flex-wrap gap-2 border-t border-line pt-3">
              {!active ? (
                <Btn kind="primary" disabled={!canRun || (needsRestricted && !canRestricted)} onClick={() => run({ type: 'startRun', scenarioId, mode, faults: extra })}>
                  <Zap size={15} /> Start simulation
                </Btn>
              ) : (
                <>
                  {playing ? (
                    <Btn onClick={() => run({ type: 'pause' })} disabled={!canRun}>
                      <Pause size={15} /> Pause
                    </Btn>
                  ) : (
                    <Btn kind="primary" onClick={() => run({ type: 'resume' })} disabled={!canRun}>
                      <Play size={15} /> Resume
                    </Btn>
                  )}
                  <Btn kind={waitingOnGrid ? 'primary' : 'default'} onClick={() => run({ type: 'next' })} disabled={!canRun}>
                    <SkipForward size={15} /> {waitingOnGrid ? 'Restore grid' : 'Next stage'}
                  </Btn>
                  <Btn onClick={() => run({ type: 'endRun' })} disabled={!canRun}>
                    <Square size={14} /> End run
                  </Btn>
                </>
              )}
              <Btn kind="danger" onClick={() => run({ type: 'reset' })} disabled={!canRun}>
                <RotateCcw size={15} /> Reset
              </Btn>
            </div>
          </div>
        </Panel>

        <div className="min-w-0 space-y-3">
          <Panel
            storeKey="run"
            title={active ? `${rs!.run.id} · ${rs!.scenario.name}` : rs?.complete ? `Last run: ${rs.run.id}` : 'No simulation running'}
            right={
              active ? (
                <span className="font-mono text-sim">
                  {fmtRunClock(twin.t - rs!.run.startT)} · {playing ? `running ${source.clock.speed}×` : 'paused'} · {twin.mode}
                </span>
              ) : (
                'twin is running live simulated data'
              )
            }
          >
            <Stepper />
          </Panel>
          <Panel title="Live single-line diagram" right="same state as the Electrical page">
            <SingleLineDiagram selected={sel} onSelect={setSel} />
          </Panel>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Panel title="Simulation event timeline" right={rs ? 'run clock' : 'local time'}>
          <EventList events={rs ? rs.run.events : twin.events} runClock={rs ? rs.run.startT : undefined} max={150} />
        </Panel>
        <Panel title="Selected equipment">{sel && <AssetDetail id={sel} compact />}</Panel>
      </div>

      <Panel title="Department impact">
        <DepartmentImpact />
      </Panel>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Panel title="Scenario outcome">
          <Outcome />
        </Panel>
        <Panel title="Run history" right="this browser session">
          {twin.runs.length === 0 ? (
            <Empty>No runs yet.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[12px] text-mute">
                    <th className="py-1 font-medium">Run</th>
                    <th className="py-1 font-medium">Scenario</th>
                    <th className="py-1 font-medium">Started</th>
                    <th className="py-1 font-medium">Seed</th>
                    <th className="py-1 font-medium">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {twin.runs.map((r) => (
                    <tr key={r.id} className="border-b border-line">
                      <td className="py-1 font-mono">{r.id}</td>
                      <td className="py-1">{r.scenarioName}</td>
                      <td className="py-1 font-mono text-[12px]">{fmtTime(r.startedAt, tz)}</td>
                      <td className="py-1 font-mono text-[12px]">{r.seed}</td>
                      <td className="py-1">
                        {r.outcome ? (
                          <Pill tone={r.outcome.criticalLossS > 0 ? 'crit' : r.outcome.completed ? 'ok' : 'off'}>{r.outcome.completed ? 'completed' : 'ended'}</Pill>
                        ) : (
                          <Pill tone="sim">running</Pill>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <Panel title="Simulation parameters in use" right="configurable demonstration values, not equipment data">
        <div className="grid grid-cols-1 gap-x-6 gap-y-1 text-[13px] sm:grid-cols-2 xl:grid-cols-4">
          {[
            ['Generator crank time', `${twin.params.gen.crankS} s`],
            ['Start attempts', `${twin.params.gen.maxStartAttempts}`],
            ['Voltage ramp', `${twin.params.gen.rampS} s`],
            ['Stable in band for', `${twin.params.gen.stableS} s`],
            ['Voltage band', `${twin.params.gen.vBand.join('–')} V`],
            ['Frequency band', `${twin.params.gen.fBand.join('–')} Hz`],
            ['Generator load limit', `${twin.params.gen.loadLimit * 100}%`],
            ['Overload trip', `${twin.params.gen.overloadTrip * 100}% for ${twin.params.gen.overloadTripS} s`],
            ['Cooldown', `${twin.params.gen.cooldownS} s`],
            ['ATS loss confirmation', `${twin.params.ats.lossDetectS} s`],
            ['ATS transfer delay', `${twin.params.ats.transferDelayS} s`],
            ['ATS neutral time', `${twin.params.ats.neutralS} s`],
            ['Retransfer after stable grid', `${twin.params.ats.retransferS} s`],
            ['UPS recharge', `${twin.params.ups.rechargeKw} kW`],
            ['UPS low battery alarm', `${twin.params.ups.lowSocPct}%`],
            ['Automatic load shedding', twin.params.loadShedding ? 'enabled' : 'disabled'],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-2 border-b border-line py-1">
              <span className="text-mute">{k}</span>
              <span className="font-mono">{v}</span>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
