import { Check, CircleDot, GraduationCap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { source, useTwin, useTwinStore } from '@/store/twinStore';
import { Btn, Panel } from '@/ui';
import type { Lesson } from './lessons';

const QUIZ_OF: Record<string, string> = {
  '/hvac': 'q-hvac',
  '/electrical': 'q-elec',
  '/water': 'q-water',
  '/medical-gas': 'q-gas',
  '/lifts': 'q-lifts',
  '/fire': 'q-fire',
  '/security': 'q-security',
  '/cold': 'q-cold',
  '/lighting': 'q-light',
  '/energy': 'q-energy',
};
const key = (id: string) => `twin.lesson.${id}`;
function load(id: string): number {
  try {
    return Number(localStorage.getItem(key(id)) ?? -1);
  } catch {
    return -1;
  }
}

/** Guided lesson that watches the live plant and ticks a step off when the student has done it. */
export default function LessonPanel({ lesson, onStart }: { lesson: Lesson; onStart?: () => void }) {
  const { twin } = useTwin();
  const run = useTwinStore((s) => s.run);
  // -1: not started. steps.length: finished.
  const [raw, setRaw] = useState(() => load(lesson.id));
  const i = Number.isInteger(raw) ? Math.max(-1, Math.min(raw, lesson.steps.length)) : -1;
  const go = (n: number) => {
    setRaw(n);
    try {
      localStorage.setItem(key(lesson.id), String(n));
    } catch {
      /* storage unavailable */
    }
  };
  const step = lesson.steps[i];
  const inRun = !!twin.rs && !twin.rs.complete;
  const met = !!step?.done?.(twin, inRun ? source.clock.speed : source.clock.labSpeed);
  // Keep a completed step ticked even if the plant moves on before the student presses Next.
  const [ticked, setTicked] = useState(-1);
  useEffect(() => {
    if (met) setTicked(i);
  }, [met, i]);
  const ready = !step?.done || met || ticked === i;
  return (
    <Panel
      storeKey="lesson"
      title={
        <span className="flex items-center gap-2">
          <GraduationCap size={18} className="text-acc" aria-hidden /> {lesson.title}
        </span>
      }
      right={step ? `step ${i + 1} of ${lesson.steps.length}` : i < 0 ? 'about 10 minutes' : 'completed'}
    >
      {step && (
        <div className="mb-3 flex gap-1" aria-hidden>
          {lesson.steps.map((s, n) => (
            <span key={s.title} className={`h-1.5 flex-1 rounded-sm ${n < i ? 'bg-acc' : n === i ? 'bg-acc/50' : 'bg-line'}`} />
          ))}
        </div>
      )}
      {!step ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-[75ch] text-[14px]">{i < 0 ? lesson.goal : 'You finished this lesson. You can repeat it, or test yourself in the Learning center.'}</p>
          <span className="flex flex-wrap items-center gap-3">
            {i >= 0 && (
              <Link className="text-[14px] text-acc hover:underline" to={`/learn?tab=quizzes&quiz=${QUIZ_OF[lesson.route] ?? ''}`}>
                Take the quiz
              </Link>
            )}
            <Btn
              kind="primary"
              onClick={() => {
                setTicked(-1);
                onStart?.();
                go(0);
              }}
            >
              {i < 0 ? 'Start lesson' : 'Repeat lesson'}
            </Btn>
          </span>
        </div>
      ) : (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 max-w-[80ch]" aria-live="polite">
            <h3 className="text-[18px]">{step.title}</h3>
            <p className="mt-1 text-[14px]">{step.body}</p>
            {step.task && (
              <p className={`mt-2 flex items-start gap-2 text-[14px] font-medium ${ready ? 'text-ok' : 'text-acc'}`}>
                {ready ? <Check size={17} className="mt-0.5 shrink-0" aria-hidden /> : <CircleDot size={17} className="mt-0.5 shrink-0" aria-hidden />}
                <span>
                  {step.task} {ready && 'Done.'}
                </span>
              </p>
            )}
            {step.live && <p className="mt-1 pl-6 font-mono text-[13px] text-mute">{step.live(twin)}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {step.act && (
              <Btn kind={ready ? 'default' : 'primary'} onClick={() => run(step.act!.cmd)}>
                {step.act.label}
              </Btn>
            )}
            <Btn kind="ghost" onClick={() => go(-1)}>
              Leave
            </Btn>
            <Btn disabled={i === 0} onClick={() => go(i - 1)}>
              Back
            </Btn>
            <Btn kind="primary" disabled={!ready} onClick={() => go(i + 1)}>
              {i === lesson.steps.length - 1 ? 'Finish' : 'Next'}
            </Btn>
          </div>
        </div>
      )}
    </Panel>
  );
}
