import { Link } from 'react-router-dom';
import { USES, type EnergyModel } from '@/engine/subsystems/energy';
import { getModel } from '@/engine/subsystems';
import { fmtNum } from '@/lib/format';
import { ENERGY } from '@/seed/services';
import { useTwin } from '@/store/twinStore';
import { Kpi, Panel } from '@/ui';
import { lessonFor } from '../lessons/lessons';
import SystemPage, { type SystemView } from '../system/SystemPage';
import EnergyDiagram, { USE_COLOR } from './EnergyDiagram';

/** Actual use against the usual use for the hour. */
function Compare({ m }: { m: EnergyModel }) {
  const rows = USES.filter((u) => m.expected(u.id) > 0);
  const max = Math.max(...rows.flatMap((u) => [m.avg[u.id], m.expected(u.id)])) * 1.1;
  return (
    <Panel title="Compared with a usual day" right="one minute average, kW">
      <ul className="space-y-3">
        {rows.map((u) => {
          const e = m.expected(u.id);
          const a = m.avg[u.id];
          const over = a > e * 1.25 + 5;
          return (
            <li key={u.id} className="grid grid-cols-[minmax(110px,170px)_minmax(0,1fr)_auto] items-center gap-3 text-[13.5px]">
              {u.route ? (
                <Link to={u.route} className="text-acc hover:underline">
                  {u.label}
                </Link>
              ) : (
                u.label
              )}
              <div className="relative h-6 rounded-sm bg-panel-2" role="img" aria-label={`${u.label}: ${fmtNum(a)} kW, usual ${fmtNum(e)} kW`}>
                <div className="h-full rounded-sm" style={{ width: `${(a / max) * 100}%`, background: over ? '#e3a32b' : USE_COLOR[u.id] }} />
                <div className="absolute inset-y-[-3px] w-[3px] bg-ink" style={{ left: `${(e / max) * 100}%` }} />
              </div>
              <span className={`whitespace-nowrap font-mono tnum ${over ? 'font-semibold text-warn' : ''}`}>
                {fmtNum(a)} <span className="font-normal text-mute">usual {fmtNum(e)}</span>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-[13px] text-mute">The upright mark is the usual value for this hour and this weather. A bar far beyond it means that something may be left on. Hot water heaters work in bursts, so their bar moves more.</p>
    </Panel>
  );
}

export default function EnergyPage() {
  const { twin } = useTwin();
  const m = getModel<EnergyModel>(twin.subsystems, 'energy');
  const limit = twin.ctl.sp(`${ENERGY}.limit`);
  const over = m.over();
  const P = (k: string) => `${ENERGY}.${k}`;
  const views: SystemView[] = [
    {
      id: 'flow',
      label: 'Where it goes',
      asset: ENERGY,
      point: P('total'),
      title: 'Where the electricity goes',
      right: 'live',
      assets: [ENERGY],
      diagram: (p) => <EnergyDiagram m={m} {...p} />,
      trends: [
        { title: 'Total power', unit: 'kW', series: [{ pointId: P('total'), label: 'Total' }] },
        { title: 'Power by use', unit: 'kW', series: USES.filter((u) => u.id !== 'other').map((u) => ({ pointId: P(u.id), label: u.label })) },
      ],
      below: <Compare m={m} />,
    },
  ];
  return (
    <SystemPage
      title="Energy"
      sub="Meters on every board, divided by purpose and compared with what is usual for the hour. Price and carbon figures are examples."
      subsystem="energy"
      lesson={lessonFor('/energy')}
      controllers={[ENERGY]}
      views={views}
      kpis={
        <>
          <Kpi label="Power now" value={`${fmtNum(m.totalKw)} kW`} sub={`limit ${fmtNum(limit)} kW`} tone={m.totalKw > limit ? 'warn' : 'off'} />
          <Kpi label="Highest demand" value={`${fmtNum(m.peakKw)} kW`} sub="since the simulation started" />
          <Kpi label="Energy since start" value={`${fmtNum(m.todayKwh)} kWh`} sub={`${fmtNum(m.costPerH())} $ per hour now`} />
          <Kpi label="Carbon" value={`${fmtNum(m.co2PerH())} kg/h`} sub="0.45 kg for each kWh from the grid" />
          <Kpi label="Compared with usual" value={over.length ? 'Above' : 'Normal'} sub={over.map((u) => u.label.toLowerCase()).join(', ') || 'for this hour and weather'} tone={over.length ? 'warn' : 'off'} />
        </>
      }
    />
  );
}
