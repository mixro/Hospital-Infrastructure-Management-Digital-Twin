import type { TwinEvent } from '@/domain/types';
import { fmtRunClock, fmtTime } from '@/lib/format';
import { useTwinStore } from '@/store/twinStore';
import { Empty, sevTone, ToneIcon, toneText } from '@/ui';

/** Chronological event timeline, newest first. Run events show the run clock. */
export default function EventList({ events, max = 50, runClock }: { events: TwinEvent[]; max?: number; runClock?: number }) {
  const tz = useTwinStore((s) => s.tz);
  const list = events.slice(-max).reverse();
  if (!list.length) return <Empty>No events yet.</Empty>;
  return (
    <ol className="max-h-[420px] overflow-auto font-mono text-[12.5px]" aria-label="Event log">
      {list.map((e) => {
        const tone = e.kind === 'stage' && e.severity === 'info' ? 'sim' : sevTone[e.severity];
        return (
          <li key={e.id} className="grid grid-cols-[72px_18px_minmax(0,1fr)] gap-1.5 border-b border-line py-1 last:border-0">
            <time className="text-faint" dateTime={e.at} title={fmtTime(e.at, tz, true)}>
              {runClock !== undefined ? fmtRunClock(e.t - runClock) : fmtTime(e.at, tz)}
            </time>
            <span className={toneText[tone]}>
              <ToneIcon tone={tone} size={13} />
            </span>
            <span className={e.kind === 'stage' ? `font-semibold ${toneText[tone]}` : e.severity === 'info' ? 'text-ink' : toneText[tone]}>
              {e.text}
              {e.runId && runClock === undefined && <span className="ml-1 text-faint">[{e.runId}]</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
