import type { LiftModel, LiftState } from '@/engine/subsystems/lifts';
import { getModel } from '@/engine/subsystems';
import { LIFTS } from '@/seed/subsystemAssets';
import { useTwin } from '@/store/twinStore';
import { Kpi, PageHeader, Panel, Pill, SimBadge, toneHex, type Tone } from '@/ui';
import AssetDetail from '../assets/AssetDetail';
import { Schematic, SubsystemAlarms, useSelectedAsset } from '../common/common';

const FLOOR_LABEL: Record<number, string> = { [-1]: 'B1', 0: 'L0', 1: 'L1', 2: 'L2', 3: 'L3', 4: 'L4' };
const ST_TONE: Record<LiftState, Tone> = { IDLE: 'ok', RUNNING: 'ok', DOORS: 'ok', FAULT: 'crit', MAINTENANCE: 'off', NO_POWER: 'warn' };
const ST_TEXT: Record<LiftState, string> = { IDLE: 'idle', RUNNING: 'running', DOORS: 'doors open', FAULT: 'FAULT', MAINTENANCE: 'maintenance', NO_POWER: 'no supply' };
const FLOORS = [4, 3, 2, 1, 0, -1];
const ROW = 58;
const TOP = 50;
const yOf = (pos: number) => TOP + (4 - pos) * ROW;

export default function LiftsPage() {
  const { twin } = useTwin();
  const m = getModel<LiftModel>(twin.subsystems, 'lifts');
  const [sel, setSel] = useSelectedAsset('LIFT-1');
  const ls = m.lifts;
  const inSvc = ls.filter((l) => ['IDLE', 'RUNNING', 'DOORS'].includes(l.st)).length;
  const bedSvc = ls.filter((l) => LIFTS.find((x) => x.id === l.id)!.kind === 'bed' && ['IDLE', 'RUNNING', 'DOORS'].includes(l.st)).length;
  return (
    <div className="space-y-3">
      <PageHeader
        title="Lift management"
        sub="Simulated car position, direction, door and run state. Display only: there is no remote control, call or rescue function in this platform."
        right={<SimBadge />}
      />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2">
        <Kpi label="Lifts in service" value={`${inSvc} / ${ls.length}`} tone={inSvc < ls.length - 1 ? 'warn' : 'ok'} source="simulated" />
        <Kpi label="Bed lifts available" value={`${bedSvc} / 2`} sub="needed for patient transfers" tone={bedSvc === 0 ? 'crit' : bedSvc < 2 ? 'warn' : 'ok'} />
        <Kpi label="Faults" value={ls.filter((l) => l.st === 'FAULT').length} sub="possible entrapment" tone={ls.some((l) => l.st === 'FAULT') ? 'crit' : 'ok'} />
        <Kpi label="No supply" value={ls.filter((l) => l.st === 'NO_POWER').length} sub="on the normal supply only" tone={ls.some((l) => l.st === 'NO_POWER') ? 'warn' : 'ok'} />
        <Kpi label="Trips this run" value={ls.reduce((n, l) => n + l.trips, 0)} />
      </div>
      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel title="Shaft view" right="car position updates every tick">
          <Schematic w={860} h={440} label="Lift shafts">
            {FLOORS.map((f) => (
              <g key={f}>
                <line x1={60} x2={840} y1={yOf(f) + ROW / 2} y2={yOf(f) + ROW / 2} stroke="var(--line)" strokeDasharray="3 5" />
                <text x={20} y={yOf(f) + 6} className="lbl">
                  {FLOOR_LABEL[f]}
                </text>
              </g>
            ))}
            {ls.map((l, i) => {
              const spec = LIFTS.find((x) => x.id === l.id)!;
              const x = 90 + i * 125;
              const tone = ST_TONE[l.st];
              const minF = Math.min(...spec.serves);
              return (
                <g
                  key={l.id}
                  className={`eq ${sel === l.id ? 'sel' : ''}`}
                  role="button"
                  tabIndex={0}
                  aria-label={`${l.id} ${ST_TEXT[l.st]} at ${FLOOR_LABEL[l.floor]}`}
                  onClick={() => setSel(l.id)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setSel(l.id)}
                >
                  <rect x={x} y={yOf(4) - 22} width={90} height={yOf(minF) - yOf(4) + 44} fill="var(--panel-2)" stroke="var(--line)" rx={3} />
                  <text x={x + 45} y={20} textAnchor="middle" className="lbl">
                    {l.id}
                  </text>
                  <g className="glide" style={{ transform: `translate(0px, ${yOf(l.pos)}px)` }}>
                    <rect
                      className={`ring ${l.st === 'FAULT' ? 'blink' : ''}`}
                      x={x + 4}
                      y={-18}
                      width={82}
                      height={36}
                      rx={3}
                      fill={toneHex[tone]}
                      fillOpacity={0.25}
                      stroke={sel === l.id ? undefined : toneHex[tone]}
                      strokeWidth={2.5}
                    />
                    <text x={x + 45} y={-2} textAnchor="middle" className={`lbl ${l.dir !== 'none' ? 'blink' : ''}`}>
                      {l.dir === 'up' ? '▲' : l.dir === 'down' ? '▼' : l.door === 'open' ? '◀▶' : '■'}
                    </text>
                    <text x={x + 45} y={12} textAnchor="middle" className="val">
                      {ST_TEXT[l.st]}
                    </text>
                  </g>
                  <text x={x + 45} y={yOf(minF) + 40} textAnchor="middle" className="val">
                    {spec.kind}
                  </text>
                </g>
              );
            })}
          </Schematic>
          <p className="mt-1 text-[12px] text-faint">▲▼ travelling · ◀▶ doors open · ■ stopped. Bed lifts and the service lift are on the essential supply; passenger lifts are not.</p>
        </Panel>
        <Panel title="Selected lift">
          <AssetDetail id={sel} compact />
        </Panel>
      </div>
      <Panel title="Lift status" pad={false}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] text-mute">
                {['Lift', 'Type', 'Floors served', 'Floor', 'Direction', 'Door', 'State', 'Supply', 'Trips'].map((h) => (
                  <th key={h} className="px-2 py-1.5 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ls.map((l) => {
                const spec = LIFTS.find((x) => x.id === l.id)!;
                return (
                  <tr key={l.id} className="cursor-pointer border-b border-line hover:bg-panel-2" onClick={() => setSel(l.id)}>
                    <td className="px-2 py-1.5 font-mono">{l.id}</td>
                    <td className="px-2 py-1.5">{spec.name}</td>
                    <td className="px-2 py-1.5 text-mute">{spec.serves.map((f) => FLOOR_LABEL[f]).join(' ')}</td>
                    <td className="px-2 py-1.5 font-mono">{FLOOR_LABEL[l.floor]}</td>
                    <td className="px-2 py-1.5">{l.dir === 'none' ? '–' : l.dir}</td>
                    <td className="px-2 py-1.5">{l.door}</td>
                    <td className="px-2 py-1.5">
                      <Pill tone={ST_TONE[l.st]}>{ST_TEXT[l.st]}</Pill>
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
      <Panel title="Lift alarms">
        <SubsystemAlarms subsystem="lifts" />
      </Panel>
    </div>
  );
}
