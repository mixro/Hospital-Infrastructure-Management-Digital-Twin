import { Hand, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { can } from '@/domain/permissions';
import type { Loop, Output, Schedule, Setpoint } from '@/engine/controls';
import { fmtNum } from '@/lib/format';
import { useTwin, useTwinStore, useUser } from '@/store/twinStore';
import { Btn, Empty } from '@/ui';

const box = 'min-h-9 rounded-md border border-line-2 bg-panel-2 px-2 font-mono text-[13.5px] text-ink disabled:opacity-60';

/** Number field that commits on Enter or blur, so typing never sends half a number. */
function NumField({ value, onCommit, label, disabled, width = 'w-[4.5rem]' }: { value: number; onCommit: (v: number) => void; label: string; disabled?: boolean; width?: string }) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text !== null && text.trim() !== '' && Number(text) !== value) onCommit(Number(text));
    setText(null);
  };
  return (
    <input
      className={`${box} ${width} text-right`}
      inputMode="decimal"
      aria-label={label}
      disabled={disabled}
      value={text ?? String(Math.round(value * 1000) / 1000)}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setText(null);
      }}
    />
  );
}

function SetpointRow({ s, disabled }: { s: Setpoint; disabled: boolean }) {
  const run = useTwinStore((x) => x.run);
  const set = (v: number) => run({ type: 'setSetpoint', pointId: s.id, value: Math.round(v * 100) / 100 });
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line py-1.5 last:border-0">
      <div className="min-w-0">
        <div>{s.label}</div>
        <div className="text-[12px] text-faint">
          {s.min} to {s.max} {s.unit}
          {s.value !== s.def && <span className="text-acc"> · default {s.def}</span>}
        </div>
      </div>
      <div className="flex items-center gap-1">
        <button className={`${box} w-9`} disabled={disabled || s.value <= s.min} onClick={() => set(Math.max(s.min, s.value - s.step))} aria-label={`Lower ${s.label}`}>
          −
        </button>
        <NumField value={s.value} onCommit={set} label={`${s.label} setpoint in ${s.unit}`} disabled={disabled} />
        <button className={`${box} w-9`} disabled={disabled || s.value >= s.max} onClick={() => set(Math.min(s.max, s.value + s.step))} aria-label={`Raise ${s.label}`}>
          +
        </button>
        <span className="w-8 text-[12.5px] text-mute">{s.unit}</span>
      </div>
    </div>
  );
}

function Seg({ on, manual, children, ...p }: { on: boolean; manual?: boolean; children: React.ReactNode; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} className={`min-h-9 min-w-11 px-2 text-[13px] disabled:cursor-not-allowed ${on ? (manual ? 'bg-[#b48cf2] font-semibold text-[#1a1326]' : 'bg-acc/25 font-semibold text-ink') : 'text-mute hover:bg-panel-2 hover:text-ink'}`} {...p}>
      {children}
    </button>
  );
}

function OutputRow({ o, disabled }: { o: Output; disabled: boolean }) {
  const run = useTwinStore((x) => x.run);
  const [drag, setDrag] = useState<number | null>(null);
  const man = o.mode === 'manual';
  const set = (mode: 'auto' | 'manual', value?: number) => run({ type: 'setOutput', pointId: o.id, mode, value });
  const digital = o.kind === 'DO';
  const commit = () => {
    if (drag !== null) set('manual', drag);
    setDrag(null);
  };
  return (
    <div className="border-b border-line py-1.5 last:border-0">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {o.label}
            {man && <Hand size={13} className="text-[#b48cf2]" aria-label="in manual" />}
          </div>
          <div className="font-mono text-[12px] text-mute">
            {digital ? `program asks: ${o.auto ? 'on' : 'off'}` : `now ${fmtNum(o.pos)}%${man ? ` · program asks ${fmtNum(o.auto)}%` : ''}`}
          </div>
        </div>
        <div role="group" aria-label={`${o.label} mode`} className="flex overflow-hidden rounded-md border border-line-2">
          <Seg on={!man} disabled={disabled} onClick={() => set('auto')}>
            Auto
          </Seg>
          {digital ? (
            <>
              <Seg on={man && o.manual === 1} manual disabled={disabled} onClick={() => set('manual', 1)}>
                On
              </Seg>
              <Seg on={man && o.manual === 0} manual disabled={disabled} onClick={() => set('manual', 0)}>
                Off
              </Seg>
            </>
          ) : (
            <Seg on={man} manual disabled={disabled} onClick={() => set('manual', Math.round(o.cmd))}>
              Manual
            </Seg>
          )}
        </div>
      </div>
      {!digital && man && (
        <div className="mt-1 flex items-center gap-2">
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            className="min-h-9 w-full accent-[#b48cf2]"
            aria-label={`${o.label} manual value, %`}
            disabled={disabled}
            value={drag ?? Math.round(o.manual)}
            onChange={(e) => setDrag(Number(e.target.value))}
            onPointerUp={commit}
            onKeyUp={commit}
            onBlur={commit}
          />
          <span className="w-12 text-right font-mono text-[13.5px]">{drag ?? Math.round(o.manual)}%</span>
        </div>
      )}
    </div>
  );
}

function LoopRow({ l, disabled }: { l: Loop; disabled: boolean }) {
  const run = useTwinStore((x) => x.run);
  const tune = (kp: number, ti: number) => run({ type: 'tuneLoop', pointId: l.id, kp, ti });
  return (
    <div className="border-b border-line py-2 last:border-0">
      <div>{l.label}</div>
      <div className="mt-1 grid grid-cols-3 gap-1 font-mono text-[12.5px]">
        <span className="rounded bg-panel-2 px-1.5 py-1">
          <span className="block font-sans text-[11.5px] text-mute">measured</span>
          {fmtNum(l.pv, 1)} {l.unit}
        </span>
        <span className="rounded bg-panel-2 px-1.5 py-1">
          <span className="block font-sans text-[11.5px] text-mute">setpoint</span>
          {fmtNum(l.sp, 1)} {l.unit}
        </span>
        <span className="rounded bg-panel-2 px-1.5 py-1">
          <span className="block font-sans text-[11.5px] text-mute">output</span>
          {fmtNum(l.out, 1)}
        </span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-mute">
        <label className="flex items-center gap-1.5">
          Gain
          <NumField value={l.kp} onCommit={(v) => tune(v, l.ti)} label={`${l.id} gain`} disabled={disabled} />
        </label>
        <label className="flex items-center gap-1.5">
          Integral time
          <NumField value={l.ti} onCommit={(v) => tune(l.kp, v)} label={`${l.id} integral time in seconds`} disabled={disabled} />s
        </label>
        {(l.kp !== l.defKp || l.ti !== l.defTi) && (
          <button className="text-acc hover:underline" disabled={disabled} onClick={() => tune(l.defKp, l.defTi)}>
            Default ({l.defKp}, {l.defTi} s)
          </button>
        )}
      </div>
    </div>
  );
}

function ScheduleRow({ s, disabled }: { s: Schedule; disabled: boolean }) {
  const run = useTwinStore((x) => x.run);
  const set = (p: Partial<Schedule>) => run({ type: 'setSchedule', pointId: s.id, enabled: s.enabled, startH: s.startH, stopH: s.stopH, ...p });
  const hours = Array.from({ length: 25 }, (_, i) => i);
  const sel = (label: string, v: number, k: 'startH' | 'stopH') => (
    <select className={box} aria-label={label} value={v} disabled={disabled || !s.enabled} onChange={(e) => set({ [k]: Number(e.target.value) })}>
      {hours.map((h) => (
        <option key={h} value={h}>
          {String(h).padStart(2, '0')}:00
        </option>
      ))}
    </select>
  );
  return (
    <div className="flex flex-wrap items-center gap-2 py-1.5">
      <label className="flex min-h-9 items-center gap-2">
        <input type="checkbox" className="h-4 w-4" checked={s.enabled} disabled={disabled} onChange={(e) => set({ enabled: e.target.checked })} />
        Run to a schedule
      </label>
      {s.enabled ? (
        <span className="flex items-center gap-1.5 text-mute">
          {sel('Start hour', s.startH, 'startH')} to {sel('Stop hour', s.stopH, 'stopH')}
        </span>
      ) : (
        <span className="text-mute">24 hours a day</span>
      )}
    </div>
  );
}

const Head = ({ children }: { children: React.ReactNode }) => <h3 className="mb-0.5 mt-3 text-[15px] first:mt-0">{children}</h3>;

/** Everything an operator can change on one item of plant: setpoints, modes, schedule and loop tuning. */
export default function ControlPanel({ assetId }: { assetId: string }) {
  const { twin } = useTwin();
  const user = useUser();
  const allowed = can(user.role, 'control.operate');
  const c = twin.ctl;
  const [tuning, setTuning] = useState(false);
  useEffect(() => setTuning(false), [assetId]);
  const sps = c.of(c.setpoints, assetId);
  const outs = c.of(c.outputs, assetId);
  const loops = c.of(c.loops, assetId);
  const sch = c.schedules.get(assetId);
  if (!sps.length && !outs.length) return <Empty>This item has nothing to operate.</Empty>;
  return (
    <div className="text-[13.5px]">
      {!allowed && <p className="mb-2 rounded border border-line-2 p-2 text-[13px] text-mute">Your role can look but not operate. Switch to Hospital engineer to change controls.</p>}
      {sps.length > 0 && (
        <>
          <Head>Setpoints</Head>
          {sps.map((s) => (
            <SetpointRow key={s.id} s={s} disabled={!allowed} />
          ))}
        </>
      )}
      {outs.length > 0 && (
        <>
          <Head>Equipment modes</Head>
          {outs.map((o) => (
            <OutputRow key={o.id} o={o} disabled={!allowed} />
          ))}
        </>
      )}
      {sch && (
        <>
          <Head>Schedule</Head>
          <ScheduleRow s={sch} disabled={!allowed} />
        </>
      )}
      {loops.length > 0 && (
        <>
          <button className="mt-3 flex min-h-9 w-full items-center justify-between rounded-md border border-line-2 bg-panel-2 px-3 text-left hover:border-acc" aria-expanded={tuning} onClick={() => setTuning(!tuning)}>
            Control loops and tuning <span className="font-mono text-mute">{tuning ? '−' : `+ ${loops.length}`}</span>
          </button>
          {tuning && loops.map((l) => <LoopRow key={l.id} l={l} disabled={!allowed} />)}
        </>
      )}
    </div>
  );
}

export function RestoreDefaults() {
  const run = useTwinStore((x) => x.run);
  const user = useUser();
  return (
    <Btn small disabled={!can(user.role, 'control.operate')} onClick={() => run({ type: 'resetControls' })} title="Return every setpoint, mode, schedule and tuning value to its default">
      <RotateCcw size={14} aria-hidden />
      <span>
        Restore<span className="max-sm:sr-only"> defaults</span>
      </span>
    </Btn>
  );
}
