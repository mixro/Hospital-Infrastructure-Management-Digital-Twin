import { FastForward, Pause, Play } from 'lucide-react';
import { can } from '@/domain/permissions';
import { fmtTime } from '@/lib/format';
import { source, useTwin, useTwinStore, useUser } from '@/store/twinStore';
import SpeedControl from '../simulation/SpeedControl';
import { RestoreDefaults } from './ControlPanel';

const LAB_SPEEDS = [1, 5, 20, 60];

/** Clock and speed for hands-on work. Outside a scenario it sets the lab speed; during one, the run speed. */
export default function LabBar() {
  const { twin } = useTwin();
  const tz = useTwinStore((s) => s.tz);
  const run = useTwinStore((s) => s.run);
  const ok = can(useUser().role, 'sim.run');
  const inRun = !!twin.rs && !twin.rs.complete;
  const playing = source.clock.playing;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-line bg-panel px-3 py-2 text-[13px]">
      <span className="text-mute max-sm:mr-auto">
        Simulated time <b className="ml-1 font-mono text-[15px] text-ink">{fmtTime(twin.iso(), tz)}</b>
      </span>
      <button className="flex min-h-9 items-center gap-1.5 rounded-md border border-line-2 bg-panel-2 px-3 disabled:opacity-60" disabled={!ok} onClick={() => run({ type: playing ? 'pause' : 'resume' })}>
        {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />} {playing ? 'Pause' : 'Resume'}
      </button>
      {inRun ? (
        <div className="max-w-full max-sm:w-full">
          <SpeedControl fill />
        </div>
      ) : (
        <div role="group" aria-label="Speed" className="inline-flex items-center overflow-hidden rounded-md border border-line-2 max-sm:min-w-[210px] max-sm:flex-1">
          <FastForward size={15} className="mx-2 text-mute" aria-hidden />
          {LAB_SPEEDS.map((s) => (
            <button key={s} aria-pressed={source.clock.labSpeed === s} aria-label={`${s} times speed`} disabled={!ok} onClick={() => run({ type: 'setLabSpeed', speed: s })} className={`min-h-9 min-w-10 px-1 font-mono max-sm:flex-1 sm:min-w-11 sm:px-2 text-[13.5px] disabled:opacity-60 ${source.clock.labSpeed === s ? 'bg-acc/25 font-semibold text-ink' : 'text-mute hover:bg-panel-2 hover:text-ink'}`}>
              ×{s}
            </button>
          ))}
        </div>
      )}
      <span className="hidden flex-1 sm:block" />
      <RestoreDefaults />
    </div>
  );
}
