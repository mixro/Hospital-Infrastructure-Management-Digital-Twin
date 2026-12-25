import { Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import { NAV_ICON } from '@/app/nav';
import { Panel } from '@/ui';
import { LESSONS } from '../lessons/lessons';
import { lessonState } from './progress';

export default function LessonsTab() {
  const states = LESSONS.map((l) => lessonState(l.id, l.steps.length));
  return (
    <Panel title="Ten lessons, one for each system" right={`${states.filter((s) => s.done).length} of ${LESSONS.length} finished`}>
      <ol className="grid grid-cols-1 gap-2 lg:grid-cols-2">
        {LESSONS.map((l, i) => {
          const s = states[i];
          const Icon = NAV_ICON[l.route];
          return (
            <li key={l.id}>
              <Link to={l.route} className="flex h-full flex-wrap items-start gap-x-3 gap-y-1 rounded-md border border-line p-3 hover:border-acc">
                {Icon && <Icon size={20} className="mt-0.5 shrink-0 text-mute" aria-hidden />}
                <span className="min-w-0 flex-1 max-sm:basis-[70%]">
                  <span className="block font-display text-[16px] font-semibold">{l.title}</span>
                  <span className="block text-[13px] text-mute">{l.goal}</span>
                </span>
                <span className={`flex shrink-0 items-center gap-1 max-sm:w-full max-sm:pl-8 text-[12.5px] ${s.done ? 'text-ok' : 'text-mute'}`}>
                  {s.done && <Check size={15} aria-hidden />}
                  {s.done ? 'finished' : s.step >= 0 ? `step ${s.step + 1} of ${l.steps.length}` : 'not started'}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}
