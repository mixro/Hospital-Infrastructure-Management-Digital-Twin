import type { ReactNode } from 'react';
import { Boxes } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import type { Subsystem } from '@/domain/types';
import { TrendChart } from '@/ui/charts';
import { PageHeader, Panel, Pill, SimBadge, Tabs } from '@/ui';
import AssetDetail from '../assets/AssetDetail';
import { SubsystemAlarms } from '../common/common';
import ControlPanel from '../controls/ControlPanel';
import LabBar from '../controls/LabBar';
import PointTrace from '../controls/PointTrace';
import PointsList from '../controls/PointsList';
import LessonPanel from '../lessons/LessonPanel';
import type { Lesson } from '../lessons/lessons';

export interface DiagramProps {
  sel: string;
  onSelect: (assetId: string) => void;
  point: string;
  onPoint: (pointId: string) => void;
}
export interface SystemView {
  id: string;
  label: string;
  /** Equipment and reading shown when the view opens. */
  asset: string;
  point: string;
  /** Diagram panel title. */
  title: string;
  right?: ReactNode;
  diagram: (p: DiagramProps) => ReactNode;
  trends?: { title: string; right?: string; unit: string; domain?: [number, number]; series: { pointId: string; label: string; color?: string }[] }[];
  /** Extra panels under the diagram, full width. */
  below?: ReactNode;
  /** Equipment that belongs to this view, so links from alarms and the 3D model open the right one. */
  assets: string[];
}

/** The service each system shows in the 3D model. */
const IN_3D: Partial<Record<Subsystem, string>> = { hvac: 'cooling', electrical: 'power', energy: 'power', water: 'water', medical_gas: 'gas', fire: 'fire', lifts: 'lifts', security: 'data', lighting: 'lighting', cold: 'cold' };

export function In3D({ subsystem }: { subsystem: Subsystem }) {
  return (
    <Link to={`/3d?system=${IN_3D[subsystem] ?? 'cooling'}`} className="flex min-h-9 items-center gap-1.5 rounded-md border border-line px-3 text-[13px] text-ink hover:border-acc">
      <Boxes size={15} aria-hidden /> Follow it in 3D
    </Link>
  );
}

/** Page frame shared by the building systems: lesson, key figures, animated diagram, operation, points and alarms. */
export default function SystemPage({ title, sub, subsystem, lesson, note, kpis, views, controllers, monitorOnly }: { title: string; sub: string; subsystem: Subsystem; lesson?: Lesson; note?: ReactNode; kpis: ReactNode; views: SystemView[]; controllers: string[]; monitorOnly?: string }) {
  const [q, setQ] = useSearchParams();
  const set = (p: Record<string, string>) => {
    const n = new URLSearchParams(q);
    for (const [k, v] of Object.entries(p)) n.set(k, v);
    setQ(n, { replace: true });
  };
  const wanted = q.get('asset') ?? '';
  const list = q.get('view') === 'points';
  const view = views.find((v) => v.id === q.get('view')) ?? views.find((v) => v.assets.includes(wanted)) ?? views[0];
  const sel = view.assets.includes(wanted) ? wanted : view.asset;
  const point = q.get('point') ?? view.point;
  const onPoint = (id: string) => set({ view: list ? 'points' : view.id, point: id });
  const onSelect = (id: string) => {
    const v = view.assets.includes(id) ? view : views.find((x) => x.assets.includes(id));
    if (v) set({ view: v.id, asset: id });
  };
  const ddc = q.get('ddc');
  return (
    <div className="space-y-3">
      <PageHeader
        title={title}
        sub={sub}
        right={
          <>
            {monitorOnly && <Pill tone="off">Monitoring only</Pill>}
            <In3D subsystem={subsystem} />
            <SimBadge />
          </>
        }
      />
      {note}
      {lesson && (
        <LessonPanel
          key={lesson.id}
          lesson={lesson}
          onStart={() => {
            const v = views.find((x) => x.assets.includes(lesson.asset)) ?? views[0];
            set({ view: v.id, asset: lesson.asset, point: lesson.point ?? v.point });
          }}
        />
      )}
      <LabBar />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(165px,1fr))] max-sm:grid-cols-2 gap-2">{kpis}</div>
      <Tabs
        label={`${title} views`}
        tabs={[...views.map((v) => ({ id: v.id, label: v.label })), { id: 'points', label: 'Points list' }]}
        value={list ? 'points' : view.id}
        onChange={(id) => {
          const v = views.find((x) => x.id === id);
          set(v ? { view: id, asset: v.asset, point: v.point } : { view: id });
        }}
      />
      {list ? (
        <>
          <Panel title="Follow the reading" right="device → controller → network → screen">
            <PointTrace pointId={point} />
          </Panel>
          <Panel title="Points list" right="inputs and outputs of each controller" pad={false}>
            <PointsList controllers={controllers} value={ddc && controllers.includes(ddc) ? ddc : controllers[0]} onChange={(c) => set({ view: 'points', ddc: c })} selected={point} onSelect={onPoint} />
          </Panel>
        </>
      ) : (
        <>
          {/* On phones and tablets the controls come right after the diagram they operate. */}
          <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_360px]">
            <div className="contents min-w-0 xl:block xl:space-y-3">
              <Panel title={view.title} storeKey={`diagram-${subsystem}-${view.id}`} right={view.right}>
                {view.diagram({ sel, onSelect, point, onPoint })}
              </Panel>
              <Panel className="max-xl:order-2" title="Follow the reading" right="device → controller → network → screen">
                <PointTrace pointId={point} />
              </Panel>
              {!!view.trends?.length && (
                <div className="grid min-w-0 grid-cols-1 gap-3 max-xl:order-3 lg:grid-cols-2">
                  {view.trends.map((x) => (
                    <Panel key={x.title} title={x.title} right={x.right ?? `${x.unit}, last 30 min`}>
                      <TrendChart windowS={1800} unit={x.unit} domain={x.domain} series={x.series} />
                    </Panel>
                  ))}
                </div>
              )}
            </div>
            <div className="contents min-w-0 xl:block xl:space-y-3">
              {monitorOnly ? (
                <Panel className="max-xl:order-1" title="Why there are no controls" storeKey="operate">
                  <p className="text-[13.5px]">{monitorOnly}</p>
                </Panel>
              ) : (
                <Panel className="max-xl:order-1" title={`Operate ${sel}`} storeKey="operate">
                  <ControlPanel assetId={sel} />
                </Panel>
              )}
              <Panel className="max-xl:order-1" title="Equipment details" storeKey="details">
                <AssetDetail id={sel} compact />
              </Panel>
            </div>
          </div>
          {view.below}
        </>
      )}
      <Panel title="Alarms of this system">
        <SubsystemAlarms subsystem={subsystem} />
      </Panel>
    </div>
  );
}
