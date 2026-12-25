import { useState } from 'react';
import { can } from '@/domain/permissions';
import type { FaultInjection, RunMode } from '@/domain/types';
import { STAGES } from '@/engine/engine';
import { fmtNum, fmtRunClock, fmtTime } from '@/lib/format';
import { deptById } from '@/seed/hospital';
import { SCENARIOS } from '@/seed/scenarios';
import { useTwin, useTwinStore, useUser } from '@/store/twinStore';
import { Empty, Kpi, PageHeader, Panel, Pill, Tabs } from '@/ui';
import EventList from '../alarms/EventList';
import { DepartmentImpact } from '../electrical/ElectricalPage';
import SingleLineDiagram from '../electrical/SingleLineDiagram';
import AssetDetail from '../assets/AssetDetail';
import RunBar from './RunBar';
import SetupPanel from './SetupPanel';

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

function RunHistory() {
  const { twin } = useTwin();
  const tz = useTwinStore((s) => s.tz);
  if (twin.runs.length === 0) return <Empty>No runs yet.</Empty>;
  return (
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
  );
}

function Parameters() {
  const { twin } = useTwin();
  return (
    <>
      <p className="mb-2 text-[13px] text-mute">Configurable demonstration values, not equipment data.</p>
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
    </>
  );
}

type SideTab = 'timeline' | 'equipment';
type ResultTab = 'impact' | 'outcome' | 'history' | 'params';

export default function SimulationPage() {
  const { twin } = useTwin();
  const run = useTwinStore((s) => s.run);
  const user = useUser();
  const rs = twin.rs;
  const active = !!rs && !rs.complete;
  const [scenarioId, setScenarioId] = useState(() => (rs && !rs.scenario.hidden ? rs.scenario.id : SCENARIOS[0].id));
  const [chosenMode, setMode] = useState<RunMode>(rs && !rs.scenario.hidden ? twin.mode : 'automatic');
  const [extra, setExtra] = useState<FaultInjection[]>([]);
  const [sel, setSel] = useState('ATS-1');
  const [side, setSide] = useState<SideTab>('timeline');
  const [result, setResult] = useState<ResultTab>('impact');

  // Show the outcome as soon as a run ends, unless another tab was opened.
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (active && result === 'outcome') setResult('impact');
    else if (rs?.complete && result === 'impact') setResult('outcome');
  }

  const scenario = active ? rs.scenario : SCENARIOS.find((s) => s.id === scenarioId)!;
  const mode = active ? twin.mode : chosenMode;
  const canRun = can(user.role, 'sim.run');
  const needsRestricted = scenario.requires === 'sim.run_restricted' || extra.length > 0;
  const startBlocked = !canRun
    ? 'Your role can view runs but not start them'
    : needsRestricted && !can(user.role, 'sim.run_restricted')
      ? 'This scenario or its faults need the engineer or administrator role'
      : null;

  return (
    <div className="space-y-3">
      <PageHeader
        title="Simulation Center"
        sub="Choose a scenario, press Start and watch how the hospital reacts. Software only: nothing here controls real equipment, and timings are shortened for demonstration."
        right={startBlocked && !active && <Pill tone="warn">{startBlocked}</Pill>}
      />

      <RunBar scenarioName={scenario.name} startBlocked={startBlocked} onStart={() => run({ type: 'startRun', scenarioId, mode, faults: extra })} />

      <SetupPanel scenario={scenario} onScenario={setScenarioId} mode={mode} onMode={setMode} extra={extra} onExtra={setExtra} active={active} />

      {scenario.gridFailure && (
        <Panel title="Stages" right={!active && rs?.complete && `last run: ${rs.run.id}`}>
          <Stepper />
        </Panel>
      )}

      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel title="Live single-line diagram" right="select equipment to see its details">
          <SingleLineDiagram
            selected={sel}
            onSelect={(id) => {
              setSel(id);
              setSide('equipment');
            }}
          />
        </Panel>
        <div className="min-w-0 space-y-2">
          <Tabs<SideTab>
            label="Run details"
            value={side}
            onChange={setSide}
            tabs={[
              { id: 'timeline', label: 'Timeline' },
              { id: 'equipment', label: 'Equipment' },
            ]}
          />
          <Panel>{side === 'timeline' ? <EventList events={rs ? rs.run.events : twin.events} runClock={rs ? rs.run.startT : undefined} max={150} /> : <AssetDetail id={sel} compact />}</Panel>
        </div>
      </div>

      <div className="space-y-2">
        <Tabs<ResultTab>
          label="Results"
          value={result}
          onChange={setResult}
          tabs={[
            { id: 'impact', label: 'Department impact' },
            { id: 'outcome', label: 'Outcome' },
            { id: 'history', label: 'Run history', count: twin.runs.length },
            { id: 'params', label: 'Parameters' },
          ]}
        />
        <Panel>
          {result === 'impact' && <DepartmentImpact />}
          {result === 'outcome' && <Outcome />}
          {result === 'history' && <RunHistory />}
          {result === 'params' && <Parameters />}
        </Panel>
      </div>
    </div>
  );
}
