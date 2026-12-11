import { useRef } from 'react';
import type { TwinEvent } from '@/domain/types';
import { EVENT_ICON, SubsystemIcon } from '@/ui/icons';
import { fmtRunClock, fmtTime } from '@/lib/format';
import { useTwinStore } from '@/store/twinStore';
import { Empty, sevTone, ToneIcon, toneText } from '@/ui';

/** Chronological event timeline, newest first. Run events show the run clock. */
export default function EventList({ events, max = 50, runClock }: { events: TwinEvent[]; max?: number; runClock?: number }) {
  const tz = useTwinStore((s) => s.tz);
  const list = events.slice(-max).reverse();
  // Rows that arrive after the list first rendered get a brief highlight.
  const initial = useRef<Set<string> | null>(null);
  if (!initial.current) initial.current = new Set(list.map((e) => e.id));
  if (!list.length) return <Empty>No events yet.</Empty>;
  return (
    <ol className="max-h-[420px] overflow-auto font-mono text-[12.5px]" aria-label="Event log">
      {list.map((e) => {
        const tone = e.kind === 'stage' && e.severity === 'info' ? 'sim' : sevTone[e.severity];
        return (
          <li key={e.id} className={`grid grid-cols-[72px_22px_16px_minmax(0,1fr)] items-start gap-1.5 border-b border-line py-1 last:border-0 ${initial.current!.has(e.id) ? '' : 'row-in'}`}>
            <time className="text-faint" dateTime={e.at} title={fmtTime(e.at, tz, true)}>
              {runClock !== undefined ? fmtRunClock(e.t - runClock) : fmtTime(e.at, tz)}
            </time>
            <SubsystemIcon subsystem={e.subsystem} size={11} />
            <span className={toneText[tone]} title={e.kind}>
              {(() => {
                const I = e.kind === 'alarm' || e.kind === 'clear' ? null : EVENT_ICON[e.kind];
                return I ? <I size={13} aria-hidden /> : <ToneIcon tone={tone} size={13} />;
              })()}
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
