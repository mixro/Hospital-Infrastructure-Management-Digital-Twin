import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { TwinEngine } from '@/engine/engine';
import { Btn, Empty, Panel, Pill, type Tone } from '@/ui';
import { RUNS, SERVICES, TOURS, liveCtx, loadRuns, serviceById, type RunState, type ServiceId, type Stop } from './services3d';

export interface Picked {
  /** Show one service at a time; otherwise services are switched on and off separately. */
  alone: boolean;
  on: Partial<Record<ServiceId, boolean>>;
}

/** Row of buttons that switch each service on its own, or several together. */
export function ServicePicker({ picked, onChange }: { picked: Picked; onChange: (p: Picked) => void }) {
  const all = SERVICES.every((s) => picked.on[s.id]);
  return (
    <div className="no-scrollbar flex items-center gap-1.5 border-b border-line px-3 py-2 max-sm:overflow-x-auto sm:flex-wrap" role="group" aria-label="Services shown">
      {SERVICES.map((s) => (
        <button
          key={s.id}
          aria-pressed={!!picked.on[s.id]}
          onClick={() => onChange(picked.alone ? { alone: true, on: { [s.id]: true } } : { alone: false, on: { ...picked.on, [s.id]: !picked.on[s.id] } })}
          className={`flex min-h-8 items-center gap-1.5 rounded-md border px-2 max-sm:min-h-10 max-sm:shrink-0 max-sm:whitespace-nowrap text-[12.5px] ${picked.on[s.id] ? 'border-acc bg-acc/15 text-ink' : 'border-line text-mute hover:text-ink'}`}
        >
          <span className="h-2.5 w-2.5 rounded-full border border-black/30" style={{ background: s.color }} aria-hidden />
          {s.label}
        </button>
      ))}
      <label className="ml-auto flex min-h-8 max-sm:shrink-0 max-sm:whitespace-nowrap items-center gap-1.5 text-[12.5px] text-mute">
        <input
          type="checkbox"
          checked={!picked.alone}
          onChange={(e) => {
            const first = SERVICES.find((s) => picked.on[s.id])?.id ?? 'cooling';
            onChange({ alone: !e.target.checked, on: e.target.checked ? picked.on : { [first]: true } });
          }}
        />
        Show several
      </label>
      {!picked.alone && (
        <button
          className="min-h-8 text-[12.5px] text-acc underline-offset-2 hover:underline"
          onClick={() => onChange({ alone: false, on: all ? {} : Object.fromEntries(SERVICES.map((s) => [s.id, true])) })}
        >
          {all ? 'none' : 'all'}
        </button>
      )}
    </div>
  );
}

const STATE: Record<RunState, { tone: Tone; label: string }> = {
  ok: { tone: 'ok', label: 'normal' },
  off: { tone: 'off', label: 'not flowing' },
  warn: { tone: 'warn', label: 'attention' },
  crit: { tone: 'crit', label: 'failed' },
};

export function RunDetail({ twin, v, id }: { twin: TwinEngine; v: number; id: string }) {
  const run = useMemo(() => RUNS.find((r) => r.id === id) ?? loadRuns(twin).find((r) => r.id === id), [twin, id]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const live = useMemo(() => run?.live(liveCtx(twin)), [run, twin, v]);
  if (!run || !live) return <Empty>Unknown run {id}.</Empty>;
  const s = serviceById.get(run.service)!;
  return (
    <div className="space-y-2 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[16px]">{run.name}</h3>
        <Pill tone={STATE[live.state].tone}>{STATE[live.state].label}</Pill>
      </div>
      <p className="text-mute">{run.what}</p>
      <p className="rounded-md border border-line bg-panel-2 px-2 py-1.5 font-mono text-[12.5px] text-ink">{live.text}</p>
      <Link className="text-acc hover:underline" to={s.route}>
        Open the {s.label.toLowerCase()} page
      </Link>
    </div>
  );
}

/** Guided walk along one service, from the plant room to the place where it is used. */
export function FollowPanel({
  twin,
  v,
  system,
  onStop,
  onSystem,
  onEnd,
}: {
  twin: TwinEngine;
  v: number;
  system: ServiceId;
  onStop: (s: Stop) => void;
  onSystem: (id: ServiceId) => void;
  onEnd: () => void;
}) {
  const [at, setAt] = useState<{ system: ServiceId; i: number } | null>(null);
  const [play, setPlay] = useState(false);
  const stops = TOURS[system];
  const i = at?.system === system ? at.i : -1;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ctx = useMemo(() => liveCtx(twin), [twin, v]);
  const go = (n: number) => {
    onSystem(system);
    setAt({ system, i: n });
    onStop(stops[n]);
  };
  useEffect(() => {
    if (!play || i < 0) return;
    const t = setTimeout(() => {
      if (i + 1 < stops.length) go(i + 1);
      else setPlay(false);
    }, 11000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play, i, system]);
  const stop = i >= 0 ? stops[i] : null;
  return (
    <Panel title="Follow a system" right={stop ? `stop ${i + 1} of ${stops.length}` : `${stops.length} stops`}>
      <div className="space-y-2 text-[13px]">
        <label className="flex items-center gap-2 text-mute">
          System
          <select
            className="min-h-9 flex-1 rounded-md border border-line bg-panel-2 px-1.5 text-ink"
            value={system}
            onChange={(e) => {
              setPlay(false);
              onSystem(e.target.value as ServiceId);
            }}
          >
            {SERVICES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        {stop ? (
          <div aria-live="polite">
            <h3 className="text-[16px]">{stop.title}</h3>
            <p className="mt-0.5 leading-relaxed">{stop.body}</p>
            <p className="mt-1.5 rounded-md border border-line bg-panel-2 px-2 py-1.5 font-mono text-[12.5px]">
              <span className="text-mute">Now: </span>
              {stop.live(ctx)}
            </p>
          </div>
        ) : (
          <p className="text-mute">Walk along one system from its plant room to the place where it is used. The camera moves with you and each stop shows live values.</p>
        )}
        <div className="flex flex-wrap gap-2">
          {stop ? (
            <>
              <Btn onClick={() => go(i - 1)} disabled={i === 0}>
                <ChevronLeft size={15} aria-hidden /> Back
              </Btn>
              {i + 1 < stops.length ? (
                <Btn kind="primary" onClick={() => go(i + 1)}>
                  Next <ChevronRight size={15} aria-hidden />
                </Btn>
              ) : (
                <Btn
                  kind="primary"
                  onClick={() => {
                    setAt(null);
                    setPlay(false);
                    onEnd();
                  }}
                >
                  Finish
                </Btn>
              )}
              {i + 1 < stops.length && (
                <Btn onClick={() => setPlay(!play)} pressed={play}>
                  {play ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />} {play ? 'Pause' : 'Play'}
                </Btn>
              )}
            </>
          ) : (
            <Btn kind="primary" onClick={() => go(0)}>
              <Play size={14} aria-hidden /> Start the walk
            </Btn>
          )}
        </div>
        <ol className="space-y-0.5">
          {stops.map((s, n) => (
            <li key={s.title}>
              <button
                onClick={() => {
                  setPlay(false);
                  go(n);
                }}
                className={`flex w-full gap-2 rounded px-1.5 py-1 text-left max-sm:py-2 hover:bg-panel-2 ${n === i ? 'bg-panel-2 ring-1 ring-acc' : 'text-mute'}`}
              >
                <span className="w-4 shrink-0 text-right font-mono">{n + 1}</span>
                {s.title}
              </button>
            </li>
          ))}
        </ol>
      </div>
    </Panel>
  );
}
