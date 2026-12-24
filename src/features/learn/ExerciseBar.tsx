import { Search } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { source, useTwin } from '@/store/twinStore';
import { useLearn } from './progress';

/** Stays on every page while a fault-finding exercise runs, with the report and the way to the answer sheet. */
export default function ExerciseBar() {
  useTwin();
  const active = useLearn((s) => s.active);
  const loc = useLocation();
  const rs = source.twin.rs;
  const alive = !!active && !!rs && !rs.complete && rs.run.id === active.runId;
  useEffect(() => {
    // Reset or a new simulation from another page ends the exercise.
    if (active && !alive) useLearn.setState({ active: null });
  }, [active, alive]);
  if (!active || !alive || loc.pathname === '/learn') return null;
  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-line bg-panel-2 px-3 py-2 text-[13.5px]" role="status">
      <span className="flex min-w-0 flex-1 basis-72 items-start gap-2">
        <Search size={16} className="mt-0.5 shrink-0 text-acc" aria-hidden />
        <span className="min-w-0">
          <b>{active.exercise.title}.</b> {active.exercise.report}
        </span>
      </span>
      <Link to="/learn?tab=faults" className="flex min-h-9 shrink-0 items-center rounded-md bg-acc px-3 font-medium text-white">
        Give your answer
      </Link>
    </div>
  );
}
