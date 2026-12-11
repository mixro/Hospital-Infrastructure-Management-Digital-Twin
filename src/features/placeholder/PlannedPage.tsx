import { Link } from 'react-router-dom';
import { PageHeader, Panel } from '@/ui';

/** Shown for modules scheduled in a later phase. */
export default function PlannedPage({ title, phase, items }: { title: string; phase: number; items: string[] }) {
  return (
    <div className="space-y-3">
      <PageHeader title={title} sub={`Scheduled for Phase ${phase} of the build.`} />
      <Panel title="What this module will show">
        <ul className="list-disc space-y-1 pl-5 text-[13.5px]">
          {items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
        <p className="mt-3 text-[13px] text-mute">
          It will read the same asset, location, telemetry and alarm records as the rest of the twin. Meanwhile, try the <Link to="/simulation" className="text-acc">Simulation Center</Link>.
        </p>
      </Panel>
    </div>
  );
}
