import { create } from 'zustand';
import { source, useTwinStore } from '@/store/twinStore';
import { LESSONS } from '../lessons/lessons';
import { EXERCISES, runOf, type Exercise } from './exercises';
import { QUIZZES } from './quizzes';

export interface ExerciseResult {
  id: string;
  title: string;
  score: number;
  where: boolean;
  cause: boolean;
  action: boolean;
  hints: number;
  /** Simulated seconds from the start to the answer. */
  seconds: number;
  at: string;
}
export interface QuizResult {
  id: string;
  title: string;
  right: number;
  total: number;
  at: string;
}
export interface Student {
  name: string;
  number: string;
  group: string;
}
interface Saved {
  student: Student;
  exercises: ExerciseResult[];
  quizzes: QuizResult[];
}
const KEY = 'twin.learn';
const EMPTY: Saved = { student: { name: '', number: '', group: '' }, exercises: [], quizzes: [] };
function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
    return { student: { ...EMPTY.student, ...s?.student }, exercises: Array.isArray(s?.exercises) ? s.exercises : [], quizzes: Array.isArray(s?.quizzes) ? s.quizzes : [] };
  } catch {
    return EMPTY;
  }
}

interface LearnStore extends Saved {
  /** Exercise in progress. Lives only as long as the simulation behind it. */
  active: { exercise: Exercise; hints: number; startT: number; runId: string } | null;
  setStudent(s: Partial<Student>): void;
  start(e: Exercise): boolean;
  hint(): void;
  stop(): void;
  addExercise(r: ExerciseResult): void;
  addQuiz(r: QuizResult): void;
  clear(): void;
}
export const useLearn = create<LearnStore>((set, get) => {
  const save = () => {
    const { student, exercises, quizzes } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ student, exercises, quizzes }));
    } catch {
      /* storage unavailable */
    }
  };
  return {
    ...load(),
    active: null,
    setStudent: (s) => {
      set({ student: { ...get().student, ...s } });
      save();
    },
    start: (e) => {
      const { run } = useTwinStore.getState();
      const r = runOf(e);
      if (!run({ type: 'startRun', scenarioId: r.scenarioId, mode: 'automatic', faults: r.faults }).ok) return false;
      set({ active: { exercise: e, hints: 0, startT: twinNow().t, runId: twinNow().run } });
      return true;
    },
    hint: () => {
      const a = get().active;
      if (a) set({ active: { ...a, hints: Math.min(a.exercise.hints.length, a.hints + 1) } });
    },
    stop: () => {
      if (!get().active) return;
      useTwinStore.getState().run({ type: 'reset' });
      set({ active: null });
    },
    addExercise: (r) => {
      set({ exercises: [...get().exercises, r] });
      save();
    },
    addQuiz: (r) => {
      set({ quizzes: [...get().quizzes, r] });
      save();
    },
    clear: () => {
      for (const l of LESSONS) localStorage.removeItem(`twin.lesson.${l.id}`);
      set({ exercises: [], quizzes: [] });
      save();
    },
  };
});

function twinNow() {
  return { t: source.twin.t, run: source.twin.rs?.run.id ?? '' };
}

export function lessonState(id: string, steps: number): { done: boolean; step: number } {
  try {
    const n = Number(localStorage.getItem(`twin.lesson.${id}`) ?? -1);
    return { done: n >= steps, step: Number.isInteger(n) ? n : -1 };
  } catch {
    return { done: false, step: -1 };
  }
}

const bestBy = <T extends { id: string }>(list: T[], value: (x: T) => number) => {
  const m = new Map<string, T>();
  for (const x of list) if (!m.has(x.id) || value(x) > value(m.get(x.id)!)) m.set(x.id, x);
  return m;
};
export const bestQuiz = (list: QuizResult[]) => bestBy(list, (q) => q.right / q.total);
/** The first attempt counts, because the explanation shows the answer afterwards. */
export const firstTry = (list: ExerciseResult[]) => {
  const m = new Map<string, ExerciseResult>();
  for (const x of list) if (!m.has(x.id)) m.set(x.id, x);
  return m;
};

// ---------------------------------------------------------------- Results file
export interface ResultsFile {
  format: 'bms-results';
  version: 1;
  madeAt: string;
  student: Student;
  lessons: { id: string; title: string; done: boolean }[];
  exercises: ExerciseResult[];
  quizzes: QuizResult[];
  summary: Summary;
  /** Finds accidental changes. It cannot stop someone who wants to cheat, because everything runs in the browser. */
  check: string;
}
export interface Summary {
  lessonsDone: number;
  lessonsTotal: number;
  exercisesDone: number;
  exercisesTotal: number;
  /** Mean of first attempts, 0 to 100. */
  exerciseScore: number;
  quizzesDone: number;
  quizzesTotal: number;
  /** Mean of the best attempts, percent. */
  quizScore: number;
}
export function summarise(lessons: { done: boolean }[], exercises: ExerciseResult[], quizzes: QuizResult[]): Summary {
  const ex = [...firstTry(exercises).values()];
  const qz = [...bestQuiz(quizzes).values()];
  const mean = (v: number[]) => (v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : 0);
  return {
    lessonsDone: lessons.filter((l) => l.done).length,
    lessonsTotal: lessons.length,
    exercisesDone: ex.length,
    exercisesTotal: EXERCISES.length,
    exerciseScore: mean(ex.map((x) => x.score)),
    quizzesDone: qz.length,
    quizzesTotal: QUIZZES.length,
    quizScore: mean(qz.map((q) => (q.right / q.total) * 100)),
  };
}
function checkOf(f: Omit<ResultsFile, 'check'>): string {
  let h = 2166136261;
  for (const c of JSON.stringify([f.format, f.version, f.madeAt, f.student, f.lessons, f.exercises, f.quizzes, f.summary])) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h.toString(16).padStart(8, '0');
}
export function makeResults(student: Student, lessons: ResultsFile['lessons'], exercises: ExerciseResult[], quizzes: QuizResult[], madeAt = new Date().toISOString()): ResultsFile {
  const f = { format: 'bms-results' as const, version: 1 as const, madeAt, student, lessons, exercises, quizzes, summary: summarise(lessons, exercises, quizzes) };
  return { ...f, check: checkOf(f) };
}
/** Reads a results file. Returns an error in plain words when it is not one. */
export function readResults(text: string): { file: ResultsFile; intact: boolean } | { error: string } {
  let f: ResultsFile;
  try {
    f = JSON.parse(text) as ResultsFile;
  } catch {
    return { error: 'This is not a results file.' };
  }
  if (f?.format !== 'bms-results' || !f.student || !Array.isArray(f.lessons) || !Array.isArray(f.exercises) || !Array.isArray(f.quizzes) || !f.summary) return { error: 'This is not a results file.' };
  // Marks are counted again, so a changed summary has no effect.
  const intact = checkOf(f) === f.check;
  return { file: { ...f, summary: summarise(f.lessons, f.exercises, f.quizzes) }, intact };
}
