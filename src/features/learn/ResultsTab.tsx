import { Download, Printer, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { downloadText, fmtRunClock } from '@/lib/format';
import { Btn, Field, inputCls, Kpi, Panel } from '@/ui';
import { LESSONS } from '../lessons/lessons';
import { lessonState, makeResults, summarise, useLearn, type ResultsFile } from './progress';

/** Marks of one results file, for the student and the instructor alike. */
export function ResultDetail({ f }: { f: Pick<ResultsFile, 'lessons' | 'exercises' | 'quizzes'> }) {
  return (
    <div className="grid grid-cols-1 gap-4 text-[13px] xl:grid-cols-3">
      <div>
        <h3 className="mb-1 text-[15px]">Lessons</h3>
        <ul>
          {f.lessons.map((l) => (
            <li key={l.id} className="flex justify-between gap-3 border-b border-line py-1">
              <span className="min-w-0">{l.title}</span>
              <span className={l.done ? 'text-ink' : 'text-faint'}>{l.done ? 'finished' : 'open'}</span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="mb-1 text-[15px]">Fault finding, every attempt</h3>
        {f.exercises.length === 0 && <p className="text-mute">None yet.</p>}
        <ul>
          {f.exercises.map((e, i) => (
            <li key={`${e.id}${i}`} className="border-b border-line py-1">
              <span className="flex justify-between gap-3">
                <span className="min-w-0">{e.title}</span>
                <span className="font-mono">{e.score}</span>
              </span>
              <span className="text-[12px] text-mute">
                {[
                  e.where ? 'place right' : 'place wrong',
                  e.cause ? 'cause right' : 'cause wrong',
                  e.action ? 'action right' : 'action wrong',
                  `${e.hints} hint${e.hints === 1 ? '' : 's'}`,
                  fmtRunClock(e.seconds).slice(2),
                ].join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="mb-1 text-[15px]">Quizzes, every attempt</h3>
        {f.quizzes.length === 0 && <p className="text-mute">None yet.</p>}
        <ul>
          {f.quizzes.map((q, i) => (
            <li key={`${q.id}${i}`} className="flex justify-between gap-3 border-b border-line py-1">
              <span className="min-w-0">{q.title}</span>
              <span className="font-mono">
                {q.right} / {q.total}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function ResultsTab() {
  const { student, exercises, quizzes, setStudent, clear } = useLearn();
  const [sure, setSure] = useState(false);
  const lessons = LESSONS.map((l) => ({ id: l.id, title: l.title, done: lessonState(l.id, l.steps.length).done }));
  const s = summarise(lessons, exercises, quizzes);
  const file = () => {
    const slug =
      student.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'student';
    downloadText(`bms-results-${slug}.json`, JSON.stringify(makeResults(student, lessons, exercises, quizzes), null, 2), 'application/json');
  };
  return (
    <div className="space-y-3">
      <Panel title="Hand in your results">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Your name">
            <input className={`${inputCls} w-full`} value={student.name} maxLength={80} autoComplete="name" onChange={(e) => setStudent({ name: e.target.value })} />
          </Field>
          <Field label="Student number">
            <input className={`${inputCls} w-full`} value={student.number} maxLength={40} onChange={(e) => setStudent({ number: e.target.value })} />
          </Field>
          <Field label="Class">
            <input className={`${inputCls} w-full`} value={student.group} maxLength={40} onChange={(e) => setStudent({ group: e.target.value })} />
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Btn kind="primary" disabled={!student.name.trim()} onClick={file}>
            <Download size={15} aria-hidden /> Download my results file
          </Btn>
          <Btn onClick={() => window.print()}>
            <Printer size={15} aria-hidden /> Print
          </Btn>
          <span className="text-[13px] text-mute">{student.name.trim() ? 'Give this file to your instructor. Nothing is sent from here.' : 'Write your name first.'}</span>
        </div>
      </Panel>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2">
        <Kpi label="Lessons finished" value={`${s.lessonsDone} / ${s.lessonsTotal}`} sub="one for each system" />
        <Kpi label="Fault finding" value={s.exercisesDone ? `${s.exerciseScore} / 100` : '-'} sub={`${s.exercisesDone} answered, first answer counts`} />
        <Kpi label="Quizzes" value={s.quizzesDone ? `${s.quizScore}%` : '-'} sub={`${s.quizzesDone} of ${s.quizzesTotal} taken, best result counts`} />
      </div>
      <Panel title="Details">
        <ResultDetail f={{ lessons, exercises, quizzes }} />
      </Panel>
      <Panel title="Start again">
        <div className="flex flex-wrap items-center gap-3 text-[13.5px]">
          <span className="text-mute">For the next student on this computer. Download the results file first, because this deletes all marks here.</span>
          {sure ? (
            <>
              <Btn
                kind="danger"
                onClick={() => {
                  clear();
                  setStudent({ name: '', number: '', group: '' });
                  setSure(false);
                }}
              >
                <Trash2 size={15} aria-hidden /> Yes, delete all marks
              </Btn>
              <Btn onClick={() => setSure(false)}>Keep them</Btn>
            </>
          ) : (
            <Btn onClick={() => setSure(true)}>Delete my marks</Btn>
          )}
        </div>
      </Panel>
    </div>
  );
}
