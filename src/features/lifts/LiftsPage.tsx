import type { LiftModel, LiftState } from '@/engine/subsystems/lifts';
import { fireActions } from '@/engine/subsystems/fire';
import { getModel } from '@/engine/subsystems';
import { fmtNum } from '@/lib/format';
import { LIFTS } from '@/seed/subsystemAssets';
import { useTwin } from '@/store/twinStore';
import { Kpi, Panel, Pill, type Tone } from '@/ui';
import { lessonFor } from '../lessons/lessons';
import SystemPage, { type SystemView } from '../system/SystemPage';
import LiftDiagram, { FLOOR_LABEL, LIFT_TEXT } from './LiftDiagram';

const ST_TONE: Record<LiftState, Tone> = { IDLE: 'ok', RUNNING: 'ok', DOORS: 'ok', RECALL: 'warn', FAULT: 'crit', MAINTENANCE: 'off', NO_POWER: 'warn' };
const IN_SERVICE: LiftState[] = ['IDLE', 'RUNNING', 'DOORS'];

function LiftTable({ m, onSelect }: { m: LiftModel; onSelect?: (id: string) => void }) {
  return (
    <Panel title="Lift status" pad={false}>
      <div className="overflow-x-auto">
        <table className="pin-first w-full min-w-[720px] text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[12px] text-mute">
              {['Lift', 'Type', 'Floors served', 'Floor', 'Direction', 'Next stop', 'Door', 'State', 'Supply', 'Trips'].map((h) => (
                <th key={h} className="px-2 py-1.5 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {m.lifts.map((l) => {
              const spec = LIFTS.find((x) => x.id === l.id)!;
              return (
                <tr key={l.id} className="border-b border-line" onClick={() => onSelect?.(l.id)}>
                  <td className="px-2 py-1.5 font-mono">{l.id}</td>
                  <td className="px-2 py-1.5">{spec.name}</td>
                  <td className="px-2 py-1.5 text-mute">{spec.serves.map((f) => FLOOR_LABEL[f]).join(' ')}</td>
                  <td className="px-2 py-1.5 font-mono">{FLOOR_LABEL[l.floor]}</td>
                  <td className="px-2 py-1.5">{l.dir === 'none' ? '–' : l.dir}</td>
                  <td className="px-2 py-1.5 font-mono">{l.target === null ? '–' : FLOOR_LABEL[l.target]}</td>
                  <td className="px-2 py-1.5">{l.door}</td>
                  <td className="px-2 py-1.5">
                    <Pill tone={ST_TONE[l.st]}>{LIFT_TEXT[l.st]}</Pill>
                  </td>
                  <td className="px-2 py-1.5 font-mono text-mute">{spec.feed}</td>
                  <td className="px-2 py-1.5 font-mono tnum">{l.trips}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export default function LiftsPage() {
  const { twin } = useTwin();
  const m = getModel<LiftModel>(twin.subsystems, 'lifts');
  const home = fireActions(twin)?.recallTo ?? null;
  const ls = m.lifts;
  const ok = ls.filter((l) => IN_SERVICE.includes(l.st));
  const bed = ok.filter((l) => LIFTS.find((x) => x.id === l.id)!.kind === 'bed').length;
  const faults = ls.filter((l) => l.st === 'FAULT').length;
  const dead = ls.filter((l) => l.st === 'NO_POWER').length;
  const views: SystemView[] = [
    {
      id: 'shafts',
      label: 'Shafts',
      asset: 'LGC-1',
      point: 'LGC-1.waiting',
      title: 'Lifts and landing calls',
      assets: ['LGC-1', ...LIFTS.map((l) => l.id)],
      diagram: (p) => <LiftDiagram m={m} home={home} {...p} />,
      trends: [
        { title: 'Average waiting time', unit: 's', series: [{ pointId: 'LGC-1.avg_wait', label: 'Average wait' }] },
        { title: 'Calls waiting', unit: 'calls', series: [{ pointId: 'LGC-1.waiting', label: 'Waiting' }] },
      ],
      below: <LiftTable m={m} />,
    },
  ];
  return (
    <SystemPage
      title="Lifts"
      sub="Cars, doors, counterweights and landing calls. Bed lifts and the service lift are important for patients and supplies. Bed lifts are on the essential supply."
      subsystem="lifts"
      lesson={lessonFor('/lifts')}
      controllers={['LGC-1']}
      monitorOnly="Lift safety is handled by the lift's own controller, which is tested and certified. The BMS only watches: position, doors, faults and supply. It never moves a car, and people trapped in a lift are released by trained staff who follow the site procedure."
      views={views}
      kpis={
        <>
          <Kpi label="Lifts in service" value={`${ok.length} of ${ls.length}`} sub={home !== null ? 'recalled by the fire alarm (drill)' : 'one is in planned maintenance'} tone={ok.length < ls.length - 1 ? 'warn' : 'off'} />
          <Kpi label="Bed lifts available" value={`${bed} of 2`} sub="needed to move patients" tone={bed === 0 ? 'crit' : bed < 2 ? 'warn' : 'off'} />
          <Kpi label="People waiting" value={m.calls.length} sub="landing calls not yet answered" />
          <Kpi label="Average wait" value={`${fmtNum(m.avgWaitS)} s`} sub={`${m.answered} calls answered`} tone={m.avgWaitS > 45 ? 'warn' : 'off'} />
          <Kpi label="Faults" value={faults} sub={dead ? `${dead} without supply` : 'possible people trapped if above 0'} tone={faults ? 'crit' : dead ? 'warn' : 'off'} />
        </>
      }
    />
  );
}
