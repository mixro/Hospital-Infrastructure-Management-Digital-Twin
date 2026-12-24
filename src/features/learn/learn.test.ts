import { describe, expect, it } from 'vitest';
import { makeEngine } from '@/engine/testkit';
import { createSubsystems } from '@/engine/subsystems';
import { ASSETS } from '@/seed/assets';
import { EXERCISES, FAULTS, decodeExercise, encodeExercise, mark, optionsFor, runOf, targetName } from './exercises';
import { makeResults, readResults, type ExerciseResult } from './progress';
import { QUIZZES } from './quizzes';

describe('fault-finding exercises', () => {
  it.each(EXERCISES.map((e) => [e.id, e] as const))(
    '%s shows a symptom without naming the fault',
    (_id, e) => {
      const t = makeEngine(createSubsystems());
      for (let i = 0; i < 40; i++) t.tick(0.5);
      const before = new Set(t.alarms.active().map((a) => a.id));
      const r = runOf(e);
      t.startRun(r.scenarioId, 'automatic', r.faults);
      const raised = () => t.alarms.active().filter((a) => a.severity !== 'info' && !before.has(a.id));
      for (let i = 0; i < 600 && !(e.level === 1 && raised().length); i++) t.tick(0.5);
      // Level 1 announces itself. From level 2 the machine stays silent and only its effects show.
      if (e.level === 1) expect(raised().length).toBeGreaterThan(0);
      else expect(raised().map((a) => a.assetId)).not.toContain(e.fault.target);
      expect(t.rs!.complete).toBe(false);
      for (const ev of t.rs!.run.events) expect(ev.text).not.toMatch(/Fault injected|faults:/);
    },
    60000,
  );

  it('offers the right answer once among several, and marks it', () => {
    for (const e of EXERCISES) {
      const o = optionsFor(e);
      expect(o.where.length, e.id).toBeGreaterThanOrEqual(4);
      expect(
        o.where.filter((x) => x.id === e.fault.target),
        e.id,
      ).toHaveLength(1);
      expect(new Set(o.where.map((x) => x.id)).size, e.id).toBe(o.where.length);
      expect(o.cause, e.id).toHaveLength(4);
      expect(new Set(o.action.map((x) => x.id)).size, e.id).toBe(4);
      const right = { where: e.fault.target, cause: e.fault.kind, action: e.fault.kind };
      expect(mark(e, right, 0).score).toBe(100);
      expect(mark(e, right, 2).score).toBe(80);
      expect(mark(e, { ...right, where: 'NOPE' }, 0).score).toBe(60);
    }
  });
  it('only names equipment that exists', () => {
    const ids = new Set(ASSETS.map((a) => a.id));
    for (const f of FAULTS) for (const x of f.targets) expect(ids.has(x) || targetName(x) !== x, `${f.kind} ${x}`).toBe(true);
  });
  it('packs and reads an exercise code', () => {
    const code = encodeExercise({ title: 'Prüfung 1', report: 'Too warm', fault: { kind: 'valve_stuck', target: 'AHU-ED' } });
    expect(code).not.toContain('AHU');
    const e = decodeExercise(` ${code}\n`)!;
    expect(e.title).toBe('Prüfung 1');
    expect(e.fault).toEqual({ kind: 'valve_stuck', target: 'AHU-ED' });
    expect(decodeExercise('BMS1-xyz')).toBeNull();
    expect(decodeExercise(encodeExercise({ title: 'x', report: 'y', fault: { kind: 'valve_stuck', target: 'GEN-1' } }))).toBeNull();
  });
});

describe('quizzes and results', () => {
  it('has complete questions', () => {
    expect(QUIZZES).toHaveLength(10);
    for (const q of QUIZZES.flatMap((x) => x.questions)) {
      expect(q.options, q.q).toHaveLength(4);
      expect(new Set(q.options).size, q.q).toBe(4);
      expect(q.why.length).toBeGreaterThan(10);
    }
  });
  it('counts the first attempt, notices changes and counts marks again', () => {
    const x = (score: number): ExerciseResult => ({ id: 'a', title: 'A', score, where: true, cause: true, action: true, hints: 0, seconds: 60, at: '' });
    const f = makeResults({ name: 'N', number: '1', group: 'G' }, [{ id: 'l', title: 'L', done: true }], [x(60), x(100)], [{ id: 'q', title: 'Q', right: 4, total: 5, at: '' }]);
    expect(f.summary).toMatchObject({ exerciseScore: 60, quizScore: 80, lessonsDone: 1 });
    const ok = readResults(JSON.stringify(f));
    expect('intact' in ok && ok.intact).toBe(true);
    const bad = readResults(JSON.stringify({ ...f, summary: { ...f.summary, exerciseScore: 100 } }));
    expect('intact' in bad && !bad.intact && bad.file.summary.exerciseScore).toBe(60);
    expect(readResults('hello')).toHaveProperty('error');
  });
});
