import { Copy, Download, EyeOff, Upload } from 'lucide-react';
import { Fragment, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { downloadText, toCsv } from '@/lib/format';
import { useTwinStore } from '@/store/twinStore';
import { Btn, Empty, Field, inputCls, Panel, Pill } from '@/ui';
import { EXERCISES, FAULTS, decodeExercise, encodeExercise, faultType, targetName } from './exercises';
import { readResults, useLearn, type ResultsFile } from './progress';
import { ResultDetail } from './ResultsTab';

function Builder() {
  const start = useLearn((s) => s.start);
  const toast = useTwinStore((s) => s.showToast);
  const nav = useNavigate();
  const [kind, setKind] = useState(FAULTS[0].kind);
  const f = faultType(kind)!;
  const [target, setTarget] = useState(f.targets[0]);
  const [title, setTitle] = useState('');
  const [report, setReport] = useState('');
  const ready = title.trim() && report.trim();
  const code = ready ? encodeExercise({ title: title.trim(), report: report.trim(), fault: { kind, target } }) : '';
  const hidden = () => {
    const e = decodeExercise(code);
    if (e && start(e)) nav('/');
  };
  return (
    <Panel title="Hide a fault for your students">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Field label="What goes wrong">
          <select
            className={`${inputCls} w-full`}
            value={kind}
            onChange={(e) => {
              const k = FAULTS.find((x) => x.kind === e.target.value)!;
              setKind(k.kind);
              setTarget(k.targets[0]);
            }}
          >
            {FAULTS.map((x) => (
              <option key={x.kind} value={x.kind}>
                {x.cause}
                {x.grid ? ' (with grid failure)' : x.with ? ' (with fire drill)' : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Where">
          <select className={`${inputCls} w-full`} value={target} onChange={(e) => setTarget(e.target.value)}>
            {f.targets.map((t) => (
              <option key={t} value={t}>
                {t} · {targetName(t)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Title the students see">
          <input className={`${inputCls} w-full`} value={title} maxLength={80} placeholder="Exercise 3" onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="The call they receive. Describe what people notice, not the fault.">
          <textarea
            className={`${inputCls} min-h-20 w-full py-2`}
            value={report}
            maxLength={600}
            placeholder="A nurse calls: it is getting warm on the ward."
            onChange={(e) => setReport(e.target.value)}
          />
        </Field>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Btn kind="primary" disabled={!ready} onClick={hidden}>
          <EyeOff size={15} aria-hidden /> Start it hidden on this computer
        </Btn>
        <Btn
          disabled={!ready}
          onClick={() =>
            navigator.clipboard.writeText(code).then(
              () => toast('Exercise code copied'),
              () => toast('Could not copy. Select the code and copy it by hand.', 'error'),
            )
          }
        >
          <Copy size={15} aria-hidden /> Copy the exercise code
        </Btn>
        {!ready && <span className="text-[13px] text-mute">Write a title and the call first.</span>}
      </div>
      {code && <p className="mt-2 select-all break-all rounded-md border border-line bg-panel-2 px-2 py-1.5 font-mono text-[12px]">{code}</p>}
      <p className="mt-2 max-w-[85ch] text-[13px] text-mute">
        Send the code to your class. Students paste it under Fault finding. The code hides the fault from a quick look, but a student with programming skills could read it.
      </p>
    </Panel>
  );
}

interface Entry {
  file: ResultsFile;
  intact: boolean;
  from: string;
}
function ClassResults() {
  const [list, setList] = useState<Entry[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const add = async (files: File[]) => {
    if (!files.length) return;
    const bad: string[] = [];
    const good: Entry[] = [];
    for (const f of files) {
      const r = f.size > 2_000_000 ? { error: 'This file is too large.' } : readResults(await f.text());
      if ('error' in r) bad.push(`${f.name}: ${r.error}`);
      else good.push({ ...r, from: f.name });
    }
    setErrors(bad);
    // A newer file of the same student replaces the older one.
    const who = (e: Entry) => `${e.file.student.number}|${e.file.student.name}|${e.file.student.group}`.toLowerCase();
    setList((old) => {
      const m = new Map(old.map((e) => [who(e), e]));
      for (const e of good) if (!m.has(who(e)) || m.get(who(e))!.file.madeAt <= e.file.madeAt) m.set(who(e), e);
      return [...m.values()].sort((a, b) => a.file.student.name.localeCompare(b.file.student.name));
    });
  };
  const csv = () =>
    downloadText(
      'bms-class-results.csv',
      toCsv([
        ['name', 'student number', 'class', 'lessons finished', 'fault exercises answered', 'fault finding score', 'quizzes taken', 'quiz percent', 'file unchanged', 'made at (UTC)'],
        ...list.map(({ file: f, intact }) => [
          f.student.name,
          f.student.number,
          f.student.group,
          f.summary.lessonsDone,
          f.summary.exercisesDone,
          f.summary.exerciseScore,
          f.summary.quizzesDone,
          f.summary.quizScore,
          intact ? 'yes' : 'no',
          f.madeAt,
        ]),
      ]),
    );
  return (
    <Panel title="Results of your class" right={list.length ? `${list.length} student${list.length > 1 ? 's' : ''}` : undefined}>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md bg-acc px-4 text-[14px] font-medium text-white focus-within:ring-2 focus-within:ring-acc">
          <Upload size={15} aria-hidden /> Open results files
          <input
            type="file"
            multiple
            accept=".json,application/json"
            className="sr-only"
            onChange={(e) => {
              void add([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </label>
        <Btn disabled={!list.length} onClick={csv}>
          <Download size={15} aria-hidden /> Class list as CSV
        </Btn>
        <span className="text-[13px] text-mute">Files are read in this browser and not stored.</span>
      </div>
      {errors.map((e) => (
        <p key={e} className="mt-2 text-[13px] text-crit">
          {e}
        </p>
      ))}
      {list.length === 0 ? (
        <div className="mt-3">
          <Empty>Open the files your students handed in. You can choose many at once.</Empty>
        </div>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="pin-first w-full min-w-[720px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] text-mute">
                {['Student', 'Number', 'Class', 'Lessons', 'Fault finding', 'Quizzes', 'File', ''].map((h) => (
                  <th key={h} className="py-1 pr-3 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map(({ file: f, intact, from }) => (
                <Fragment key={from + f.madeAt}>
                  <tr className="border-b border-line">
                    <td className="py-1.5 pr-3 font-semibold">{f.student.name}</td>
                    <td className="py-1.5 pr-3">{f.student.number}</td>
                    <td className="py-1.5 pr-3">{f.student.group}</td>
                    <td className="py-1.5 pr-3 font-mono">
                      {f.summary.lessonsDone} / {f.summary.lessonsTotal}
                    </td>
                    <td className="py-1.5 pr-3 font-mono">
                      {f.summary.exerciseScore} <span className="text-mute">({f.summary.exercisesDone})</span>
                    </td>
                    <td className="py-1.5 pr-3 font-mono">
                      {f.summary.quizScore}% <span className="text-mute">({f.summary.quizzesDone})</span>
                    </td>
                    <td className="py-1.5 pr-3">{intact ? <Pill tone="off">unchanged</Pill> : <Pill tone="warn">changed after download</Pill>}</td>
                    <td className="py-1.5 text-right">
                      <button className="min-h-8 text-acc hover:underline" onClick={() => setOpen(open === from ? null : from)}>
                        {open === from ? 'Close' : 'Details'}
                      </button>
                    </td>
                  </tr>
                  {open === from && (
                    <tr>
                      <td colSpan={8} className="bg-panel-2 p-3">
                        <ResultDetail f={f} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 max-w-[85ch] text-[13px] text-mute">
        The file check finds accidental changes only. For a graded exam, let students work in the room, because everything runs in their own browser.
      </p>
    </Panel>
  );
}

function Key() {
  const [show, setShow] = useState(false);
  return (
    <Panel title="Answers to the built-in exercises">
      {!show ? (
        <Btn onClick={() => setShow(true)}>Show the answers</Btn>
      ) : (
        <div className="overflow-x-auto">
          <table className="pin-first w-full min-w-[720px] text-[13px]">
            <tbody>
              {EXERCISES.map((e) => (
                <tr key={e.id} className="border-b border-line align-top">
                  <td className="py-1.5 pr-3 font-semibold">{e.title}</td>
                  <td className="py-1.5 pr-3 font-mono">{e.fault.target}</td>
                  <td className="py-1.5 pr-3">{faultType(e.fault.kind)!.cause}</td>
                  <td className="py-1.5 text-mute">{e.explain}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

export default function InstructorTab() {
  return (
    <div className="space-y-3">
      <Builder />
      <ClassResults />
      <Key />
    </div>
  );
}
