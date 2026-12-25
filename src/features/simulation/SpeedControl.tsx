import { FastForward } from 'lucide-react';
import { can } from '@/domain/permissions';
import { SPEEDS } from '@/source/TwinSource';
import { source, useTwinStore, useUser } from '@/store/twinStore';

/**
 * Segmented 1× / 2× / 5× / 10× … buttons that set how fast a simulation run plays.
 * `banner` is the compact white-on-stripes look used in the simulation banner.
 * `fill` stretches the buttons evenly over the available width.
 */
export default function SpeedControl({ variant = 'panel', fill = false }: { variant?: 'panel' | 'banner'; fill?: boolean }) {
  const run = useTwinStore((s) => s.run);
  const user = useUser();
  const allowed = can(user.role, 'sim.run');
  const speed = source.clock.speed;
  const banner = variant === 'banner';
  return (
    <div
      role="group"
      aria-label="Simulation speed"
      title={allowed ? 'Simulation speed' : 'Your role cannot change the simulation speed'}
      className={banner ? 'inline-flex items-center overflow-hidden rounded border border-white/60' : `${fill ? 'flex w-full' : 'inline-flex'} max-w-full items-center overflow-x-auto rounded-md border border-line-2`}
    >
      {!banner && (
        <span className="flex min-h-10 items-center pl-2.5 pr-1 text-mute" aria-hidden>
          <FastForward size={15} />
        </span>
      )}
      {SPEEDS.map((s) => {
        const on = speed === s;
        return (
          <button
            key={s}
            type="button"
            aria-pressed={on}
            aria-label={`${s} times speed`}
            disabled={!allowed}
            onClick={() => run({ type: 'setSpeed', speed: s })}
            className={
              banner
                ? `px-1.5 py-0.5 font-mono tabular-nums disabled:cursor-not-allowed ${on ? 'bg-white text-[#16324f]' : 'hover:bg-white/15'}`
                : `min-h-10 ${fill ? 'min-w-10 flex-1 px-1' : 'min-w-11 px-2'} font-mono text-[13.5px] tabular-nums disabled:cursor-not-allowed disabled:opacity-60 ${on ? 'bg-acc/25 font-semibold text-ink' : 'text-mute hover:bg-panel-2 hover:text-ink'}`
            }
          >
            ×{s}
          </button>
        );
      })}
    </div>
  );
}

