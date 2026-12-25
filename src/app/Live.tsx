import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { Alarm, Subsystem } from '@/domain/types';
import { SUBSYSTEM_ROUTE } from '@/features/alarms/AlarmsPage';
import { fmtTime } from '@/lib/format';
import { locationName } from '@/seed/hospital';
import { useTwin, useTwinStore } from '@/store/twinStore';
import { sevTone, toneText } from '@/ui';
import { EVENT_ICON, SubsystemIcon } from '@/ui/icons';

/** "LIVE" indicator plus the most recent twin event, sliding in as events arrive. */
export function LiveTicker() {
  const { twin } = useTwin();
  const tz = useTwinStore((s) => s.tz);
  const e = twin.events[twin.events.length - 1];
  const running = !!twin.rs && !twin.rs.complete;
  return (
    <div className="hidden min-w-0 flex-1 items-center gap-2 overflow-hidden lg:flex" aria-live="off">
      <span className={`flex shrink-0 items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold ${running ? 'border-sim/60 text-sim' : 'border-ok/50 text-ok'}`}>
        <span className="live-dot" aria-hidden /> {running ? 'SIM RUN' : 'LIVE'}
      </span>
      {e && (
        <Link to="/alarms" key={e.id} className="slide-in flex min-w-0 items-center gap-1.5 text-[12.5px] text-mute hover:text-ink" title={e.text}>
          <SubsystemIcon subsystem={e.subsystem} size={12} />
          {(() => {
            const I = EVENT_ICON[e.kind];
            return <I size={13} aria-hidden className={e.severity === 'ok' ? 'text-ok' : toneText[sevTone[e.severity]]} />;
          })()}
          <span className="font-mono text-[11.5px] text-faint">{fmtTime(e.at, tz)}</span>
          <span className="truncate">{e.text}</span>
        </Link>
      )}
    </div>
  );
}

interface ToastItem {
  alarm: Alarm;
  at: number;
}
const MAX_TOASTS = 3;

/** Pop-up cards for newly raised warning and critical alarms. */
export function AlarmToasts() {
  const { twin, v } = useTwin();
  const onSimulation = useLocation().pathname === '/simulation';
  const seen = useRef<Set<string> | null>(null);
  const [items, setItems] = useState<ToastItem[]>([]);
  const [more, setMore] = useState(0);
  const itemsRef = useRef<ToastItem[]>([]);
  useEffect(() => {
    const list = twin.alarms.list;
    if (!seen.current) {
      // Do not replay alarms that already existed when the page opened.
      seen.current = new Set(list.map((a) => a.id));
      return;
    }
    const fresh = list.filter((a) => !seen.current!.has(a.id));
    if (!fresh.length) return;
    for (const a of fresh) seen.current.add(a.id);
    const show = fresh.filter((a) => a.severity !== 'info' && a.state === 'active').sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'critical' ? -1 : 1));
    if (!show.length) return;
    // A burst (for example a grid failure) shows the most severe few and a count of the rest.
    const next = [...show.map((alarm) => ({ alarm, at: Date.now() })), ...itemsRef.current];
    if (next.length > MAX_TOASTS) setMore((m) => m + next.length - MAX_TOASTS);
    itemsRef.current = next.slice(0, MAX_TOASTS);
    setItems(itemsRef.current);
  }, [twin, v]);
  useEffect(() => {
    if (!items.length) return;
    const t = setTimeout(() => {
      itemsRef.current = itemsRef.current.filter((i) => Date.now() - i.at < 7000);
      setItems(itemsRef.current);
      if (!itemsRef.current.length) setMore(0);
    }, 1000);
    return () => clearTimeout(t);
  }, [items]);
  const dismiss = (id: string) => {
    itemsRef.current = itemsRef.current.filter((i) => i.alarm.id !== id);
    setItems(itemsRef.current);
  };
  if (!items.length && !more) return null;
  return (
    // Phones show one alarm at a time above the tab bar, clear of the run banner. The Simulation Center keeps its
    // run controls at the top, so alarms appear at the bottom there on every screen.
    <div
      className={`no-print fixed right-3 z-50 flex w-[min(360px,calc(100vw-1.5rem))] flex-col gap-2 max-sm:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] max-sm:[&>[role=status]:not(:first-child)]:hidden ${onSimulation ? 'sm:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-4' : 'sm:top-16'}`}
      aria-live="polite"
    >
      {items.map(({ alarm: a }) => {
        const crit = a.severity === 'critical';
        return (
          <div key={a.id} role="status" className={`toast-in flex gap-2 rounded-md border bg-panel p-2.5 shadow-2xl ${crit ? 'crit-glow border-crit' : 'border-warn'}`}>
            <SubsystemIcon subsystem={a.subsystem as Subsystem} size={16} />
            <div className="min-w-0 flex-1 text-[13px]">
              <div className={`font-mono text-[11px] font-bold uppercase ${crit ? 'text-crit' : 'text-warn'}`}>{crit ? 'Critical' : 'Warning'} alarm · simulated</div>
              <Link to={`${SUBSYSTEM_ROUTE[a.subsystem]}?asset=${a.assetId}`} className="block leading-snug hover:underline" onClick={() => dismiss(a.id)}>
                <b className="font-mono text-[12px]">{a.assetId}</b> {a.title}
              </Link>
              <div className="truncate text-[11.5px] text-mute">{locationName(a.locationId)}</div>
            </div>
            <button className="-m-1.5 h-9 w-9 shrink-0 rounded sm:m-0 sm:h-6 sm:w-6 text-mute hover:text-ink" aria-label="Dismiss" onClick={() => dismiss(a.id)}>
              <X size={14} className="mx-auto" />
            </button>
          </div>
        );
      })}
      {more > 0 && (
        <Link to="/alarms" onClick={() => setMore(0)} className="toast-in rounded-md border border-line bg-panel px-3 py-2 text-center text-[12.5px] text-mute shadow-xl hover:text-ink">
          +{more} more new alarm{more === 1 ? '' : 's'} · open the alarm list
        </Link>
      )}
    </div>
  );
}

/** Active alarm counts per subsystem, for navigation badges. */
export function useAlarmCounts(): Record<string, { n: number; crit: boolean }> {
  const { twin } = useTwin();
  const out: Record<string, { n: number; crit: boolean }> = {};
  for (const a of twin.alarms.active()) {
    if (a.severity === 'info') continue;
    const r = SUBSYSTEM_ROUTE[a.subsystem];
    const e = (out[r] ??= { n: 0, crit: false });
    e.n++;
    if (a.severity === 'critical') e.crit = true;
  }
  return out;
}
