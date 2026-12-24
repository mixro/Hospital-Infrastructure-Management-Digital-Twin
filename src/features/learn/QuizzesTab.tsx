import { Check, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Btn, Panel } from '@/ui';
import { SubsystemIcon } from '@/ui/icons';
import { shuffled } from './exercises';
import { bestQuiz, useLearn } from './progress';
import { QUIZZES, type Quiz } from './quizzes';

function Run({ quiz, onClose }: { quiz: Quiz; onClose: () => void }) {
  const attempts = useLearn((s) => s.quizzes).filter((q) => q.id === quiz.id).length;
  const [round, setRound] = useState(attempts);
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [right, setRight] = useState(0);
  const order = useMemo(() => shuffled(quiz.questions, `${quiz.id}${round}`), [quiz, round]);
  const q = order[i];
  const options = useMemo(() => (q ? shuffled(q.options, `${q.q}${round}`) : []), [q, round]);
  const next = () => {
    if (i + 1 === order.length) useLearn.getState().addQuiz({ id: quiz.id, title: quiz.title, right, total: order.length, at: new Date().toISOString() });
    setI(i + 1);
    setPicked(null);
  };
  if (!q)
    return (
      <Panel title={quiz.title} right="finished">
        <p className="text-[18px] font-semibold">
          {right} of {order.length} right
        </p>
        <p className="mt-1 max-w-[70ch] text-[14px] text-mute">
          {right === order.length
            ? 'Every answer was right.'
            : right >= order.length * 0.6
              ? 'Good. Repeat the lesson for the questions you missed.'
              : 'Work through the lesson again, then repeat the quiz. Your best result counts.'}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn
            kind="primary"
            onClick={() => {
              setRound(round + 1);
              setI(0);
              setRight(0);
            }}
          >
            Try again
          </Btn>
          <Btn onClick={onClose}>All quizzes</Btn>
        </div>
      </Panel>
    );
  return (
    <Panel title={quiz.title} right={`question ${i + 1} of ${order.length}`}>
      <div className="max-w-[80ch] space-y-3">
        <h3 className="text-[18px]">{q.q}</h3>
        <div className="space-y-1.5" role="group" aria-label="Answers">
          {options.map((o) => {
            const good = o === q.options[0];
            const show = picked !== null && (good || picked === o);
            return (
              <button
                key={o}
                disabled={picked !== null}
                onClick={() => {
                  setPicked(o);
                  if (good) setRight(right + 1);
                }}
                className={`flex min-h-11 w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-[14px] ${show ? (good ? 'border-ok bg-ok/10' : 'border-crit bg-crit/10') : 'border-line enabled:hover:border-acc'} ${picked !== null && !show ? 'text-mute' : ''}`}
              >
                {show && (good ? <Check size={17} className="shrink-0 text-ok" aria-label="right answer" /> : <X size={17} className="shrink-0 text-crit" aria-label="your answer, wrong" />)}
                {o}
              </button>
            );
          })}
        </div>
        <div aria-live="polite">{picked !== null && <p className="text-[14px]">{q.why}</p>}</div>
        <div className="flex gap-2">
          <Btn kind="primary" disabled={picked === null} onClick={next}>
            {i + 1 === order.length ? 'See my result' : 'Next question'}
          </Btn>
          <Btn kind="ghost" onClick={onClose}>
            Leave
          </Btn>
        </div>
      </div>
    </Panel>
  );
}

export default function QuizzesTab() {
  const [p, setP] = useSearchParams();
  const best = bestQuiz(useLearn((s) => s.quizzes));
  const quiz = QUIZZES.find((q) => q.id === p.get('quiz'));
  const open = (id?: string) => setP(id ? { tab: 'quizzes', quiz: id } : { tab: 'quizzes' }, { replace: true });
  if (quiz) return <Run key={quiz.id} quiz={quiz} onClose={() => open()} />;
  return (
    <Panel title="Ten quizzes, five questions each" right={`${best.size} of ${QUIZZES.length} taken`}>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {QUIZZES.map((q) => {
          const r = best.get(q.id);
          return (
            <li key={q.id} className="flex items-center gap-3 rounded-md border border-line p-3">
              <SubsystemIcon subsystem={q.system} size={18} chip />
              <div className="min-w-0 flex-1">
                <h3 className="text-[15.5px]">{q.title}</h3>
                <p className="text-[12.5px] text-mute">{r ? `best result ${r.right} of ${r.total}` : 'not taken yet'}</p>
              </div>
              <Btn small kind={r ? 'default' : 'primary'} onClick={() => open(q.id)}>
                {r ? 'Again' : 'Start'}
              </Btn>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
