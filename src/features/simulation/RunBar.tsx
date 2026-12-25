import { Pause, Play, RotateCcw, SkipForward, Square, Zap } from 'lucide-react';
import { can } from '@/domain/permissions';
import { fmtRunClock } from '@/lib/format';
import { source, useTwin, useTwinStore, useUser } from '@/store/twinStore';
import { Btn } from '@/ui';
import SpeedControl from './SpeedControl';

/**
 * Run controls. The bar stays at the top while the page scrolls, and every button keeps
 * its place: one that does not apply right now is disabled instead of hidden.
 */
export default function RunBar({ scenarioName, startBlocked, onStart }: { scenarioName: string; startBlocked: string | null; onStart: () => void }) {
  const { twin } = useTwin();
  const run = useTwinStore((s) => s.run);
  const canRun = can(useUser().role, 'sim.run');
  const rs = twin.rs;
  const active = !!rs && !rs.complete;
  const playing = source.clock.playing;
  const waitingOnGrid = active && !twin.elec.s.grid && (rs.stage === 'GEN_OPERATION' || !!rs.blocked);
  const staged = active && rs.scenario.gridFailure;
  const canNext = waitingOnGrid || (staged && !playing);
  const nextHint = waitingOnGrid
    ? 'Bring the grid supply back'
    : canNext
      ? 'Continue to the next stage'
      : !active
        ? 'Available during a run'
        : staged
          ? 'The run is already moving to the next stage'
          : 'This scenario has no stages';

  return (
    <section aria-label="Run controls" className="no-print sticky top-0 z-30 overflow-hidden [@media(max-height:500px)]:static rounded-md border border-line-2 bg-panel shadow-lg">
      {active && (
        <p className="sim-stripes px-3 py-1 font-mono whitespace-nowrap text-[10px] font-semibold text-white sm:text-[11.5px]" role="status">
          SIMULATION MODE — VALUES ARE NOT LIVE EQUIPMENT DATA
        </p>
      )}
      <div className="grid gap-x-4 gap-y-2 p-2.5 sm:p-3 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-center 2xl:grid-cols-[minmax(0,1fr)_auto_auto]">
        <div className="flex min-w-0 items-baseline justify-between gap-3 xl:col-span-2 2xl:col-span-1">
          <b className="min-w-0 truncate text-[14.5px] text-ink" title={scenarioName}>
            {scenarioName}
          </b>
          <span className={`shrink-0 font-mono text-[12.5px] tnum ${active ? 'text-sim' : 'text-mute'}`}>
            {active && <span className="max-sm:hidden">{rs.run.id} · </span>}
            {active ? `${fmtRunClock(twin.t - rs.run.startT)} · ${playing ? 'running' : 'paused'}` : 'Ready'}
          </span>
        </div>
        <div role="group" aria-label="Run" className="grid grid-cols-4 gap-2 whitespace-nowrap xl:w-[560px]">
          {!active ? (
            <Btn kind="primary" disabled={!!startBlocked} title={startBlocked ?? 'Start the chosen scenario'} onClick={onStart}>
              <Zap size={15} className="shrink-0 max-sm:hidden" aria-hidden /> Start
            </Btn>
          ) : playing ? (
            <Btn onClick={() => run({ type: 'pause' })} disabled={!canRun}>
              <Pause size={15} className="shrink-0 max-sm:hidden" aria-hidden /> Pause
            </Btn>
          ) : (
            <Btn kind={canNext ? 'default' : 'primary'} onClick={() => run({ type: 'resume' })} disabled={!canRun}>
              <Play size={15} className="shrink-0 max-sm:hidden" aria-hidden /> Resume
            </Btn>
          )}
          <Btn kind={canNext ? 'primary' : 'default'} title={nextHint} onClick={() => run({ type: 'next' })} disabled={!canRun || !canNext}>
            <SkipForward size={15} className="shrink-0 max-sm:hidden" aria-hidden /> <span>
              {waitingOnGrid ? 'Restore' : 'Next'}
              <span className="max-sm:sr-only"> {waitingOnGrid ? 'grid' : 'stage'}</span>
            </span>
          </Btn>
          <Btn title={active ? 'Stop here and keep the result' : 'Available during a run'} onClick={() => run({ type: 'endRun' })} disabled={!canRun || !active}>
            <Square size={14} className="shrink-0 max-sm:hidden" aria-hidden />
            <span>
              End<span className="max-sm:sr-only"> run</span>
            </span>
          </Btn>
          <Btn kind="danger" title="Return the hospital to its normal state" onClick={() => run({ type: 'reset' })} disabled={!canRun}>
            <RotateCcw size={15} className="shrink-0 max-sm:hidden" aria-hidden /> Reset
          </Btn>
        </div>
        <SpeedControl fill />
      </div>
    </section>
  );
}
