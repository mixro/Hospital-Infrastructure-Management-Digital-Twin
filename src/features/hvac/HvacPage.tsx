import { useSearchParams } from 'react-router-dom';
import type { HvacModel } from '@/engine/subsystems/hvac';
import { zoneOut } from '@/engine/subsystems/hvac';
import { getModel } from '@/engine/subsystems';
import { fmtNum } from '@/lib/format';
import { deptById } from '@/seed/hospital';
import { AHUS, PLANT_ID } from '@/seed/subsystemAssets';
import { useTwin } from '@/store/twinStore';
import { TrendChart } from '@/ui/charts';
import { Kpi, PageHeader, Panel, Pill, SimBadge, Tabs, Value } from '@/ui';
import AssetDetail from '../assets/AssetDetail';
import { SubsystemAlarms } from '../common/common';
import ControlPanel from '../controls/ControlPanel';
import LabBar from '../controls/LabBar';
import PointTrace from '../controls/PointTrace';
import PointsList from '../controls/PointsList';
import LessonPanel from '../lessons/LessonPanel';
import { LESSONS } from '../lessons/lessons';
import { TempLegend } from '../schematic/symbols';
import { In3D } from '../system/SystemPage';
import AhuDiagram from './AhuDiagram';
import PlantDiagram from './PlantDiagram';

type View = 'plant' | 'air' | 'zones' | 'points';
const VIEWS: { id: View; label: string }[] = [
  { id: 'plant', label: 'Chilled water plant' },
  { id: 'air', label: 'Air handling units' },
  { id: 'zones', label: 'Zones' },
  { id: 'points', label: 'Points list' },
];
const isAhu = (id: string) => AHUS.some((a) => a.id === id);
const CONTROLLERS = ['DDC-CHW', ...AHUS.map((a) => `DDC-${a.id}`)];

export default function HvacPage() {
  const { twin } = useTwin();
  const s = getModel<HvacModel>(twin.subsystems, 'hvac').s;
  const [q, setQ] = useSearchParams();
  const set = (p: Record<string, string>) => {
    const n = new URLSearchParams(q);
    for (const [k, v] of Object.entries(p)) n.set(k, v);
    setQ(n, { replace: true });
  };
  const asset = q.get('asset') ?? '';
  // Links from alarms and the 3D model carry only an asset, so the right diagram opens for it.
  const view = VIEWS.find((v) => v.id === q.get('view'))?.id ?? (isAhu(asset) ? 'air' : 'plant');
  const ahuId = isAhu(asset) ? asset : 'AHU-THR';
  const plantSel = asset && !isAhu(asset) ? asset : PLANT_ID;
  const sel = view === 'plant' ? plantSel : ahuId;
  const point = q.get('point') ?? (view === 'air' ? `${ahuId}.room` : `${PLANT_ID}.chws`);
  const onPoint = (id: string) => set({ view, point: id });

  const chOn = s.chillers.filter((c) => c.running).length;
  const down = s.ahus.filter((a) => !a.running && !a.scheduledOff);
  const outZones = s.ahus.filter((a) => zoneOut(a) && !a.scheduledOff);
  const chBad = s.chillers.some((c) => c.fault || c.mode === 'NO_POWER');
  const manual = [...twin.ctl.outputs.values()].filter((o) => o.mode === 'manual');
  const a = s.ahus.find((x) => x.id === ahuId)!;
  const spec = AHUS.find((x) => x.id === ahuId)!;

  return (
    <div className="space-y-3">
      <PageHeader title="HVAC management" sub="Watch and operate the simulated cooling plant and air handling units. Design values are illustrative and compressed in time, not clinical or infection-control setpoints." right={<><In3D subsystem="hvac" /><SimBadge /></>} />
      <LessonPanel lesson={LESSONS[0]} onStart={() => set({ view: 'air', asset: LESSONS[0].asset, point: `${LESSONS[0].asset}.room` })} />
      <LabBar />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(165px,1fr))] max-sm:grid-cols-2 gap-2">
        <Kpi label="Cooling load" value={`${fmtNum(s.loadKw)} kW`} sub={`${chOn} of ${s.chillers.length} chillers running`} tone={chBad ? 'crit' : 'off'} />
        <Kpi label="Chilled water supply" value={`${fmtNum(s.chwsC, 1)} °C`} sub={`setpoint ${fmtNum(twin.ctl.sp(`${PLANT_ID}.chws_sp`), 1)} °C`} tone={s.chwsC > 12 ? 'crit' : s.chwsC > 9 ? 'warn' : 'off'} />
        <Kpi label="Plant electricity" value={`${fmtNum(s.plantKw)} kW`} sub={s.plantKw > 1 ? `${fmtNum(s.coolingKw / s.plantKw, 1)} kW cooling per kW` : 'plant stopped'} />
        <Kpi label="Air handling units" value={`${s.ahus.filter((x) => x.running).length} / ${s.ahus.length}`} sub={down.map((x) => x.id).join(', ') || (s.ahus.some((x) => x.scheduledOff) ? 'others off by schedule' : 'all running')} tone={down.length ? 'crit' : 'off'} />
        <Kpi label="Zones out of band" value={outZones.length} sub={outZones.map((x) => x.id).join(', ') || 'none'} tone={outZones.length ? 'warn' : 'off'} />
        <Kpi label="In manual" value={manual.length} sub={[...new Set(manual.map((o) => o.assetId))].join(', ') || 'everything in auto'} tone={manual.length ? 'sim' : 'off'} />
      </div>
      <Tabs label="HVAC views" tabs={VIEWS} value={view} onChange={(v) => set({ view: v, point: v === 'air' ? `${ahuId}.room` : `${PLANT_ID}.chws` })} />

      {view === 'air' && (
        <div role="group" aria-label="Air handling unit" className="flex flex-wrap gap-1">
          {AHUS.map((x) => {
            const st = s.ahus.find((y) => y.id === x.id)!;
            const bad = down.includes(st) ? 'text-crit' : outZones.includes(st) ? 'text-warn' : '';
            return (
              <button key={x.id} aria-pressed={x.id === ahuId} onClick={() => set({ view: 'air', asset: x.id, point: `${x.id}.room` })} className={`min-h-9 rounded-md border px-3 text-left text-[13px] ${x.id === ahuId ? 'border-acc bg-acc/15' : 'border-line bg-panel hover:border-line-2'}`}>
                <b className="font-mono">{x.id.slice(4)}</b> <span className={bad || 'text-mute'}>{st.scheduledOff ? 'off' : `${fmtNum(st.roomSensorC, 1)} °C`}</span>
              </button>
            );
          })}
        </div>
      )}

      {(view === 'plant' || view === 'air') && (
        <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="contents min-w-0 xl:block xl:space-y-3">
            <Panel title={view === 'plant' ? 'Chilled water plant' : spec.name} storeKey={`diagram-${view}`} right={<TempLegend />}>
              {view === 'plant' ? (
                <PlantDiagram s={s} ctl={twin.ctl} sel={plantSel} onSelect={(id) => set(isAhu(id) ? { view: 'air', asset: id, point: `${id}.room` } : { view: 'plant', asset: id })} point={point} onPoint={onPoint} />
              ) : (
                <AhuDiagram a={a} spec={spec} s={s} ctl={twin.ctl} point={point} onPoint={onPoint} />
              )}
            </Panel>
            <Panel className="max-xl:order-2" title="Follow the reading" right="device → controller → network → screen">
              <PointTrace pointId={point} />
            </Panel>
            {view === 'air' ? (
              <div className="grid min-w-0 grid-cols-1 gap-3 max-xl:order-3 lg:grid-cols-2">
                <Panel title="Temperatures" right="°C, last 30 min">
                  <TrendChart windowS={1800} unit="°C" series={[{ pointId: `${ahuId}.room`, label: 'Room' }, { pointId: `${ahuId}.room_sp`, label: 'Room setpoint', color: '#96a2a6' }, { pointId: `${ahuId}.supply`, label: 'Supply air', color: '#4fc1c6' }, { pointId: `${ahuId}.return`, label: 'Return air', color: '#c27cf0' }]} />
                </Panel>
                <Panel title="Controller outputs" right="%, last 30 min">
                  <TrendChart windowS={1800} unit="%" domain={[0, 100]} series={[{ pointId: `${ahuId}.clg_valve`, label: 'Cooling valve command' }, { pointId: `${ahuId}.clg_fb`, label: 'Cooling valve position', color: '#4fc1c6' }, { pointId: `${ahuId}.reheat`, label: 'Reheat', color: '#ef8a62' }, { pointId: `${ahuId}.fan`, label: 'Supply fan', color: '#c27cf0' }]} />
                </Panel>
              </div>
            ) : (
              <div className="grid min-w-0 grid-cols-1 gap-3 max-xl:order-3 lg:grid-cols-2">
                <Panel title="Water temperatures" right="°C, last 30 min">
                  <TrendChart windowS={1800} unit="°C" series={[{ pointId: `${PLANT_ID}.chws`, label: 'Chilled supply' }, { pointId: `${PLANT_ID}.chwr`, label: 'Chilled return', color: '#4fc1c6' }, { pointId: `${PLANT_ID}.cws`, label: 'Condenser to chillers', color: '#ef8a62' }, { pointId: `${PLANT_ID}.cwr`, label: 'Condenser to towers', color: '#c27cf0' }]} />
                </Panel>
                <Panel title="Load and power" right="kW, last 30 min">
                  <TrendChart windowS={1800} unit="kW" series={[{ pointId: `${PLANT_ID}.load`, label: 'Cooling load' }, { pointId: `${PLANT_ID}.kw`, label: 'Electrical power', color: '#ef8a62' }]} />
                </Panel>
              </div>
            )}
          </div>
          <div className="contents min-w-0 xl:block xl:space-y-3">
            <Panel className="max-xl:order-1" title={`Operate ${sel}`} storeKey="operate">
              <ControlPanel assetId={sel} />
            </Panel>
            <Panel className="max-xl:order-1" title="Equipment details" storeKey="details">
              <AssetDetail id={sel} compact />
            </Panel>
          </div>
        </div>
      )}

      {view === 'points' && (
        <>
          <Panel title="Follow the reading" right="device → controller → network → screen">
            <PointTrace pointId={point} />
          </Panel>
          <Panel title="Points list" right="inputs and outputs of each controller" pad={false}>
            <PointsList
              controllers={CONTROLLERS}
              value={q.get('ddc') && CONTROLLERS.includes(q.get('ddc')!) ? q.get('ddc')! : CONTROLLERS[0]}
              onChange={(c) => set({ view: 'points', ddc: c })}
              selected={point}
              onSelect={onPoint}
            />
          </Panel>
        </>
      )}

      {view === 'zones' && (
        <>
          <Panel title="Zones" right="illustrative, configurable bands" pad={false}>
            <div className="overflow-x-auto">
              <table className="pin-first w-full min-w-[900px] text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[12px] text-mute">
                    {['Zone', 'Departments', 'AHU', 'Room temp.', 'Setpoint', 'Band', 'RH', 'Pressure diff.', 'Status'].map((h) => (
                      <th key={h} className="px-3 py-1.5 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {AHUS.map((x) => {
                    const st = s.ahus.find((y) => y.id === x.id)!;
                    const z = x.zone;
                    const dpLow = z.dpMinPa !== undefined && st.dpPa < z.dpMinPa;
                    return (
                      <tr key={x.id} className="cursor-pointer border-b border-line hover:bg-panel-2" onClick={() => set({ view: 'air', asset: x.id, point: `${x.id}.room` })}>
                        <td className="px-3 py-1.5 font-medium">{z.name}</td>
                        <td className="px-3 py-1.5 text-mute">{z.departmentIds.map((d) => deptById.get(d)?.name).join(', ')}</td>
                        <td className="px-3 py-1.5 font-mono">
                          <button className="text-acc hover:underline">{x.id}</button>
                        </td>
                        <td className="px-3 py-1.5">
                          <Value pointId={`${x.id}.room`} showSource={false} />
                        </td>
                        <td className="px-3 py-1.5 font-mono">{fmtNum(twin.ctl.sp(`${x.id}.room_sp`), 1)} °C</td>
                        <td className="px-3 py-1.5 font-mono text-mute">
                          {z.tempBand[0]}–{z.tempBand[1]} °C
                        </td>
                        <td className="px-3 py-1.5">
                          <Value pointId={`${x.id}.rh`} showSource={false} />
                        </td>
                        <td className="px-3 py-1.5">{z.dpSetPa ? <Value pointId={`${x.id}.dp`} showSource={false} /> : <span className="text-faint">not controlled</span>}</td>
                        <td className="px-3 py-1.5">
                          {st.scheduledOff ? <Pill tone="off">off by schedule</Pill> : !st.running ? <Pill tone={z.dpMinPa ? 'crit' : 'warn'}>AHU off</Pill> : dpLow ? <Pill tone="crit">pressure low</Pill> : zoneOut(st) ? <Pill tone="warn">out of band</Pill> : <Pill tone="ok">in band</Pill>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <Panel title="Zone temperatures" right="°C, last 30 min">
              <TrendChart windowS={1800} series={AHUS.map((x) => ({ pointId: `${x.id}.room`, label: x.zone.name }))} unit="°C" />
            </Panel>
            <Panel title="Critical-area pressure differential" right="Pa, last 30 min">
              <TrendChart windowS={1800} series={AHUS.filter((x) => x.zone.dpMinPa).map((x) => ({ pointId: `${x.id}.dp`, label: x.zone.name }))} unit="Pa" />
            </Panel>
          </div>
        </>
      )}
      <Panel title="HVAC alarms">
        <SubsystemAlarms subsystem="hvac" />
      </Panel>
    </div>
  );
}
