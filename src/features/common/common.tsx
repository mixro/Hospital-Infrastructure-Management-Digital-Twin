import type { Subsystem } from '@/domain/types';
import { fmtTime } from '@/lib/format';
import { useTwin, useTwinStore } from '@/store/twinStore';
import { Empty, Pill, sevTone } from '@/ui';

export function SubsystemAlarms({ subsystem, max = 12 }: { subsystem: Subsystem; max?: number }) {
  const { twin } = useTwin();
  const tz = useTwinStore((s) => s.tz);
  const list = twin.alarms.list.filter((a) => a.subsystem === subsystem).slice(0, max);
  if (!list.length) return <Empty>No alarms recorded for this subsystem.</Empty>;
  return (
    <ul className="space-y-1 text-[13px]">
      {list.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center gap-2 border-b border-line py-1 last:border-0">
          <Pill tone={a.state === 'cleared' ? 'off' : sevTone[a.severity]} live={a.state === 'active' && a.severity === 'critical'}>
            {a.state === 'cleared' ? 'cleared' : a.severity}
          </Pill>
          <span className="min-w-0 flex-1">
            <b className="font-mono text-[12px]">{a.assetId}</b> {a.title}
          </span>
          <span className="font-mono text-[11.5px] text-faint">{fmtTime(a.firstAt, tz)}</span>
        </li>
      ))}
    </ul>
  );
}
