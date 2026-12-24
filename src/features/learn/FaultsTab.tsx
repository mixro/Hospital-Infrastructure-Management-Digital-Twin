import { Check, Lightbulb, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtRunClock } from '@/lib/format';
import { useTwin } from '@/store/twinStore';
import { Btn, Field, inputCls, Panel, Pill } from '@/ui';
import { SUBSYSTEM_ROUTE } from '../alarms/AlarmsPage';
import { SubsystemIcon } from '@/ui/icons';
import { EXERCISES, HINT_COST, decodeExercise, faultType, mark, optionsFor, targetName, type Exercise, type Marks, type Option } from './exercises';
import { firstTry, useLearn } from './progress';

const LEVEL = { 1: 'Level 1', 2: 'Level 2', 3: 'Level 3' } as const;

function Choice({ title, name, options, value, onChange }: { title: string; name: string; options: Option[]; value: string; onChange: (v: string) => void }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-[14px] font-semibold">{title}</legend>
      <div className="space-y-1">
        {options.map((o) => (
          <label
            key={o.id}
            className={`flex min-h-10 cursor-pointer items-start gap-2 rounded-md border px-2.5 py-2 text-[13.5px] ${value === o.id ? 'border-acc bg-acc/10' : 'border-line hover:border-line-2'}`}
          >
            <input type="radio" className="mt-0.5" name={name} checked={value === o.id} onChange={() => onChange(o.id)} />
            <span className="min-w-0">{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function AnswerSheet({ onDone }: { onDone: (e: Exercise, m: Marks, hints: number) => void }) {
  const { twin } = useTwin();
  const a = useLearn((s) => s.active)!;
  const { hint, stop, addExercise } = useLearn.getState();
  const e = a.exercise;
  const o = useMemo(() => optionsFor(e), [e]);
  const [where, setWhere] = useState('');
  const [cause, setCause] = useState('');
  const [action, setAction] = useState('');
  const send = () => {
    const m = mark(e, { where, cause, action }, a.hints);
    addExercise({ id: e.id, title: e.title, score: m.score, where: m.where, cause: m.cause, action: m.action, hints: a.hints, seconds: Math.round(twin.t - a.startT), at: new Date().toISOString() });
    stop();
    onDone(e, m, a.hints);
  };
  return (
    <Panel title={e.title} right={<span className="font-mono">{fmtRunClock(twin.t - a.startT)} since the call</span>}>
      <div className="space-y-4">
        <div className="max-w-[80ch] space-y-2 text-[14px]">
          <p>
            <b>The call:</b> {e.report}
          </p>
          <p className="text-mute">
            Go to any page, read values, open trends and change settings. The hospital keeps running with the fault in it. Come back here with your answer.
            {e.level > 1 && ' The alarm of the faulty machine is switched off, as it sometimes is in real buildings, so the alarm list alone is not enough.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Link className="flex min-h-9 items-center rounded-md border border-line px-3 text-[13px] hover:border-acc" to={SUBSYSTEM_ROUTE[e.system]}>
              Open the system page
            </Link>
            <Link className="flex min-h-9 items-center rounded-md border border-line px-3 text-[13px] hover:border-acc" to="/alarms">
              Alarms & events
            </Link>
            <Link className="flex min-h-9 items-center rounded-md border border-line px-3 text-[13px] hover:border-acc" to="/trends">
              Trends
            </Link>
          </div>
        </div>
        <div className="space-y-1.5">
          {e.hints.slice(0, a.hints).map((h) => (
            <p key={h} className="flex items-start gap-2 text-[13.5px]">
              <Lightbulb size={16} className="mt-0.5 shrink-0 text-acc" aria-hidden /> {h}
            </p>
          ))}
          {a.hints < e.hints.length && (
            <Btn small onClick={hint}>
              <Lightbulb size={14} aria-hidden /> Show {a.hints ? 'another' : 'a'} hint (costs {HINT_COST} points)
            </Btn>
          )}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Choice title="1. Where is the fault? (40 points)" name="where" options={o.where} value={where} onChange={setWhere} />
          <Choice title="2. What is wrong? (40 points)" name="cause" options={o.cause} value={cause} onChange={setCause} />
          <Choice title="3. What do you do first? (20 points)" name="action" options={o.action} value={action} onChange={setAction} />
        </div>
        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          <Btn kind="primary" disabled={!where || !cause || !action} onClick={send}>
            Send my answer
          </Btn>
          <Btn kind="ghost" onClick={stop}>
            Give up without marks
          </Btn>
        </div>
      </div>
    </Panel>
  );
}

function Line({ ok, label, right }: { ok: boolean; label: string; right: string }) {
  return (
    <li className="flex items-start gap-2">
      {ok ? <Check size={17} className="mt-0.5 shrink-0 text-ok" aria-label="right" /> : <X size={17} className="mt-0.5 shrink-0 text-crit" aria-label="wrong" />}
      <span>
        <span className="text-mute">{label}:</span> {right}
      </span>
    </li>
  );
}

export default function FaultsTab() {
  useTwin();
  const active = useLearn((s) => s.active);
  const results = useLearn((s) => s.exercises);
  const start = useLearn((s) => s.start);
  const [done, setDone] = useState<{ e: Exercise; m: Marks; hints: number } | null>(null);
  const [code, setCode] = useState('');
  const own = code.trim() ? decodeExercise(code) : null;
  const first = firstTry(results);
  if (active) return <AnswerSheet key={active.runId} onDone={(e, m, hints) => setDone({ e, m, hints })} />;
  const begin = (e: Exercise) => {
    if (start(e)) setDone(null);
  };
  const f = done && faultType(done.e.fault.kind)!;
  return (
    <div className="space-y-3">
      {done && f && (
        <Panel title={`Your answer: ${done.e.title}`} right={<span className="font-mono text-ink">{done.m.score} of 100</span>}>
          <div className="max-w-[80ch] space-y-2 text-[14px]">
            <ul className="space-y-1">
              <Line ok={done.m.where} label="Place" right={`${done.e.fault.target}, ${targetName(done.e.fault.target)}`} />
              <Line ok={done.m.cause} label="Cause" right={f.cause} />
              <Line ok={done.m.action} label="First action" right={f.action} />
            </ul>
            {done.hints > 0 && (
              <p className="text-mute">
                Less {done.hints * HINT_COST} points for {done.hints} hint{done.hints > 1 ? 's' : ''}.
              </p>
            )}
            <p>{done.e.explain}</p>
            <p className="text-mute">The fault is repaired and the hospital runs normally again.</p>
          </div>
        </Panel>
      )}
      <Panel title="Choose an exercise" right={`${EXERCISES.filter((e) => first.has(e.id)).length} of ${EXERCISES.length} answered`}>
        <p className="mb-3 max-w-[80ch] text-[14px] text-mute">
          Somebody calls the control room. One hidden fault is in the building. Find where it is, what is wrong and what to do first. Your first answer counts for your results.
        </p>
        <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
          {EXERCISES.map((e) => {
            const r = first.get(e.id);
            return (
              <li key={e.id} className="flex items-start gap-3 rounded-md border border-line p-3">
                <SubsystemIcon subsystem={e.system} size={18} chip />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[16px]">{e.title}</h3>
                    <Pill tone="off" icon={false}>
                      {LEVEL[e.level]}
                    </Pill>
                    {r && <span className="font-mono text-[12.5px] text-mute">{r.score} points</span>}
                  </div>
                  <p className="mt-0.5 text-[13px] text-mute">{e.report}</p>
                </div>
                <Btn small kind={r ? 'default' : 'primary'} onClick={() => begin(e)}>
                  {r ? 'Again' : 'Start'}
                </Btn>
              </li>
            );
          })}
        </ul>
      </Panel>
      <Panel title="Exercise from your instructor">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 basis-72">
            <Field label="Paste the exercise code">
              <input className={`${inputCls} w-full font-mono`} value={code} onChange={(x) => setCode(x.target.value)} placeholder="BMS1-..." spellCheck={false} />
            </Field>
          </div>
          <Btn kind="primary" disabled={!own} onClick={() => own && begin(own)}>
            Start
          </Btn>
        </div>
        {code.trim() && <p className={`mt-1.5 text-[13px] ${own ? 'text-mute' : 'text-crit'}`}>{own ? `${own.title}: ${own.report}` : 'This code is not complete. Copy the whole line again.'}</p>}
      </Panel>
    </div>
  );
}
