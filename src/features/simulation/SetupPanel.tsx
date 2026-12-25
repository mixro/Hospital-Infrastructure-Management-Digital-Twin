import { ChevronDown, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { can } from '@/domain/permissions';
import type { FaultInjection, Id, RunMode, Scenario } from '@/domain/types';
import { SCENARIOS } from '@/seed/scenarios';
import { useTwin, useTwinStore, useUser } from '@/store/twinStore';
import { Btn, inputCls, Panel } from '@/ui';
import { SUBSYSTEM_LABEL, SubsystemIcon } from '@/ui/icons';
import { EXTRA_FAULTS, groupScenarios, sameFault } from './faults';

const ALL_FAULTS = EXTRA_FAULTS.flatMap((g) => g.faults);
const heading = 'mb-1.5 text-[13px] font-medium text-ink';
const hint = 'mt-2 text-[13px] text-mute';

interface Props {
  /** The running scenario during a run, otherwise the chosen one. */
  scenario: Scenario;
  onScenario: (id: Id) => void;
  mode: RunMode;
  onMode: (m: RunMode) => void;
  extra: FaultInjection[];
  onExtra: (f: FaultInjection[]) => void;
  active: boolean;
}

/** What to run and how, in three columns: scenario, mode and extra faults. */
export default function SetupPanel({ scenario, onScenario, mode, onMode, extra, onExtra, active }: Props) {
  const { twin } = useTwin();
  const run = useTwinStore((s) => s.run);
  const user = useUser();
  const canRestricted = can(user.role, 'sim.run_restricted');
  const [open, setOpen] = useState(false);
  const groups = useMemo(() => groupScenarios(SCENARIOS, twin.assets), [twin]);
  const locked = active || !canRestricted;
  const toggle = (f: FaultInjection) => onExtra(extra.some((x) => sameFault(x, f)) ? extra.filter((x) => !sameFault(x, f)) : [...extra, { kind: f.kind, target: f.target }]);

  return (
    <Panel title="Set up the run" right={active && 'scenario and faults are locked until the run ends'}>
      <div className="grid gap-x-6 gap-y-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 md:col-span-2 xl:col-span-1">
          <label htmlFor="sim-scenario" className={`block ${heading}`}>
            Scenario
          </label>
          <select id="sim-scenario" className={`${inputCls} w-full disabled:opacity-60`} value={scenario.id} onChange={(e) => onScenario(e.target.value)} disabled={active}>
            {scenario.hidden && <option value={scenario.id}>{scenario.name}</option>}
            {groups.map((g) => (
              <optgroup key={g.group} label={g.group === 'grid' ? 'Grid failure' : SUBSYSTEM_LABEL[g.group]}>
                {g.scenarios.map((s) => (
                  <option key={s.id} value={s.id} disabled={s.requires === 'sim.run_restricted' && !canRestricted}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <p className={hint}>{scenario.description}</p>
        </div>

        <div className="min-w-0">
          <div id="sim-mode" className={heading}>
            Mode
          </div>
          <div role="group" aria-labelledby="sim-mode" className="grid grid-cols-2 overflow-hidden rounded-md border border-line-2">
            {(['guided', 'automatic'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => {
                  onMode(m);
                  if (active) run({ type: 'setMode', mode: m });
                }}
                className={`min-h-10 px-3 text-[13.5px] ${mode === m ? 'bg-acc/25 font-semibold text-ink' : 'text-mute hover:bg-panel-2 hover:text-ink'}`}
              >
                {m === 'guided' ? 'Guided' : 'Automatic'}
              </button>
            ))}
          </div>
          <p className={hint}>
            {mode === 'guided' ? 'Pauses at each stage until you press Next stage. You restore the grid.' : `Runs without stopping and restores the grid after ${twin.params.autoRestoreAfterS} s on generator.`}
          </p>
        </div>

        <div className="min-w-0">
          <div className={heading}>Extra faults (optional)</div>
          <button
            type="button"
            aria-expanded={open}
            aria-controls="sim-faults"
            onClick={() => setOpen((o) => !o)}
            className="flex min-h-10 w-full items-center justify-between gap-2 rounded-md border border-line-2 bg-panel-2 px-3 text-[13.5px] text-ink hover:border-acc"
          >
            {extra.length ? `${extra.length} added` : 'Choose faults'}
            <ChevronDown size={16} className={`text-mute transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {extra.length === 0 ? (
            <p className={hint}>{canRestricted ? 'Break more equipment on top of the scenario.' : 'Only an engineer or administrator can add faults.'}</p>
          ) : (
            <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Added faults">
              {extra.map((x) => {
                const label = ALL_FAULTS.find((f) => sameFault(f, x))?.label ?? x.target;
                return (
                  <li key={`${x.kind}-${x.target}`}>
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => toggle(x)}
                      aria-label={`Remove: ${label}`}
                      className="flex min-h-8 items-center gap-1.5 rounded-md border border-crit/50 bg-crit/12 px-2 text-left text-[12.5px] text-ink hover:border-crit disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {label} {!locked && <X size={13} className="shrink-0" aria-hidden />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {open && (
        <fieldset id="sim-faults" disabled={locked} className="mt-4 min-w-0 border-t border-line pt-3 disabled:opacity-60">
          <legend className="sr-only">Extra faults</legend>
          <div className="gap-x-6 sm:columns-2 xl:columns-3">
            {EXTRA_FAULTS.map((g) => (
              <div key={g.system} className="mb-3 break-inside-avoid">
                <div className="mb-0.5 flex items-center gap-2 text-[13px] font-medium text-ink">
                  <SubsystemIcon subsystem={g.system} size={13} chip={false} /> {SUBSYSTEM_LABEL[g.system]}
                </div>
                {g.faults.map((f) => (
                  <label key={f.label} className="flex min-h-9 cursor-pointer items-center gap-2 rounded px-1 text-[13px] hover:bg-panel-2">
                    <input type="checkbox" className="h-4 w-4 shrink-0 accent-[#ef5350]" checked={extra.some((x) => sameFault(x, f))} onChange={() => toggle(f)} />
                    {f.label}
                  </label>
                ))}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Btn small disabled={!extra.length} onClick={() => onExtra([])}>
              Clear all
            </Btn>
            <Btn small onClick={() => setOpen(false)}>
              Done
            </Btn>
          </div>
        </fieldset>
      )}
    </Panel>
  );
}
