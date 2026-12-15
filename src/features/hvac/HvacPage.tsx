import type { HvacModel } from '@/engine/subsystems/hvac';
import { getModel } from '@/engine/subsystems';
import { fmtNum } from '@/lib/format';
import { deptById } from '@/seed/hospital';
import { AHUS, CHILLERS } from '@/seed/subsystemAssets';
import { useTwin } from '@/store/twinStore';
import { TrendChart } from '@/ui/charts';
import { Kpi, PageHeader, Panel, Pill, SimBadge, Value } from '@/ui';
import AssetDetail from '../assets/AssetDetail';
import { Pipe, SBox, Schematic, SubsystemAlarms, useSelectedAsset } from '../common/common';

export default function HvacPage() {
  const { twin } = useTwin();
  const m = getModel<HvacModel>(twin.subsystems, 'hvac');
  const [sel, setSel] = useSelectedAsset('AHU-THR');
  const s = m.s;
  const chOn = s.chillers.filter((c) => c.running).length;
  const ahuOn = s.ahus.filter((a) => a.running).length;
  const outBand = s.ahus.filter((a) => {
    const z = AHUS.find((x) => x.id === a.id)!.zone;
    return a.roomC > z.tempBand[1] || a.roomC < z.tempBand[0];
  });
  const chw = Math.min(...s.chillers.map((c) => c.chwSupplyC));
  return (
    <div className="space-y-3">
      <PageHeader title="HVAC management" sub="Chilled water plant, air handling units and the zones they serve. Environmental bands are illustrative placeholders to be set by qualified facility personnel, not clinical or infection-control setpoints." right={<SimBadge />} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2">
        <Kpi label="Chillers running" value={`${chOn} / ${s.chillers.length}`} sub={s.chillers.map((c) => `${c.id} ${fmtNum(c.loadPct)}%`).join(' · ')} tone={chOn === 0 ? 'crit' : chOn < s.chillers.length ? 'warn' : 'ok'} />
        <Kpi label="Chilled water supply" value={`${fmtNum(chw, 1)} °C`} sub="lowest chiller leaving temperature" tone={chw > 12 ? 'crit' : chw > 9 ? 'warn' : 'ok'} source="simulated" />
        <Kpi label="AHUs running" value={`${ahuOn} / ${s.ahus.length}`} tone={ahuOn < s.ahus.length ? 'warn' : 'ok'} />
        <Kpi label="Zones out of band" value={outBand.length} sub={outBand.map((a) => a.id).join(', ') || 'none'} tone={outBand.length ? 'warn' : 'ok'} />
      </div>
      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel title="HVAC schematic" right="chilled water plant → AHUs → zones">
          <Schematic w={1000} h={470} label="HVAC schematic">
            {CHILLERS.map((c, i) => {
              const st = s.chillers.find((x) => x.id === c.id)!;
              return <SBox key={c.id} x={30} y={40 + i * 110} w={170} h={80} label={c.id} lines={[st.fault ?? (st.running ? 'running' : 'stopped'), `${fmtNum(st.loadPct)}% · CHW ${fmtNum(st.chwSupplyC, 1)} °C`]} tone={st.fault ? 'crit' : st.running ? 'ok' : 'off'} selected={sel === c.id} onClick={() => setSel(c.id)} rotor="fan" running={st.running} />;
            })}
            {s.pumps.map((p, i) => (
              <SBox key={p.id} x={240} y={60 + i * 110} w={120} h={46} label={p.id} lines={[p.running ? 'running' : 'stopped']} tone={p.running ? 'ok' : 'off'} selected={sel === p.id} onClick={() => setSel(p.id)} rotor="pump" running={p.running} />
            ))}
            <Pipe d="M200 80 H240 M200 190 H240" on={chOn > 0} flow={chOn > 0} />
            <Pipe d="M360 83 H400 V420 M360 193 H400" on={chOn > 0} flow={chOn > 0} />
            <text x={300} y={445} className="val">
              chilled water loop
            </text>
            {AHUS.map((a, i) => {
              const st = s.ahus.find((x) => x.id === a.id)!;
              const y = 30 + i * 70;
              const z = a.zone;
              const out = st.roomC > z.tempBand[1] || st.roomC < z.tempBand[0];
              const dpLow = z.dpMinPa !== undefined && st.dpPa < z.dpMinPa;
              return (
                <g key={a.id}>
                  <Pipe d={`M400 ${y + 26} H440`} on={chOn > 0} flow={chOn > 0 && st.running} />
                  <SBox x={440} y={y} w={210} h={56} label={a.id} lines={[st.fault ?? (st.running ? `fan ${fmtNum(st.fanPct)}% · supply ${fmtNum(st.supplyC, 1)} °C` : 'stopped')]} tone={st.fault ? 'crit' : st.running ? 'ok' : 'warn'} selected={sel === a.id} onClick={() => setSel(a.id)} rotor="fan" running={st.running} />
                  <Pipe d={`M650 ${y + 28} H700`} on={st.running} flow={st.running} />
                  <SBox x={700} y={y} w={280} h={56} label={z.name} lines={[`${fmtNum(st.roomC, 1)} °C · ${fmtNum(st.rh)}% RH${z.dpSetPa ? ` · ${fmtNum(st.dpPa, 1)} Pa` : ''}`]} tone={dpLow ? 'crit' : out ? 'warn' : 'ok'} selected={sel === a.id} onClick={() => setSel(a.id)} />
                </g>
              );
            })}
          </Schematic>
        </Panel>
        <Panel title="Selected equipment">
          <AssetDetail id={sel} compact />
        </Panel>
      </div>
      <Panel title="Zones" right="illustrative, configurable bands" pad={false}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] text-mute">
                {['Zone', 'Departments', 'AHU', 'Room temp.', 'Band', 'RH', 'Pressure diff.', 'Filter ΔP', 'Status'].map((h) => (
                  <th key={h} className="px-2 py-1.5 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {AHUS.map((a) => {
                const st = s.ahus.find((x) => x.id === a.id)!;
                const z = a.zone;
                const out = st.roomC > z.tempBand[1] || st.roomC < z.tempBand[0];
                const dpLow = z.dpMinPa !== undefined && st.dpPa < z.dpMinPa;
                return (
                  <tr key={a.id} className="cursor-pointer border-b border-line hover:bg-panel-2" onClick={() => setSel(a.id)}>
                    <td className="px-2 py-1.5 font-medium">{z.name}</td>
                    <td className="px-2 py-1.5 text-mute">{z.departmentIds.map((d) => deptById.get(d)?.name).join(', ')}</td>
                    <td className="px-2 py-1.5 font-mono">{a.id}</td>
                    <td className="px-2 py-1.5">
                      <Value pointId={`${a.id}.room`} showSource={false} />
                    </td>
                    <td className="px-2 py-1.5 font-mono text-mute">
                      {z.tempBand[0]}–{z.tempBand[1]} °C
                    </td>
                    <td className="px-2 py-1.5">
                      <Value pointId={`${a.id}.rh`} showSource={false} />
                    </td>
                    <td className="px-2 py-1.5">{z.dpSetPa ? <Value pointId={`${a.id}.dp`} showSource={false} /> : <span className="text-faint">not controlled</span>}</td>
                    <td className="px-2 py-1.5">
                      <Value pointId={`${a.id}.filter`} showSource={false} />
                    </td>
                    <td className="px-2 py-1.5">{!st.running ? <Pill tone={z.dpMinPa ? 'crit' : 'warn'}>AHU off</Pill> : dpLow ? <Pill tone="crit">pressure low</Pill> : out ? <Pill tone="warn">out of band</Pill> : <Pill tone="ok">in band</Pill>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Panel title="Zone temperatures" right="°C, last 10 min">
          <TrendChart series={AHUS.map((a) => ({ pointId: `${a.id}.room`, label: a.zone.name }))} unit="°C" />
        </Panel>
        <Panel title="Critical-area pressure differential" right="Pa">
          <TrendChart series={AHUS.filter((a) => a.zone.dpMinPa).map((a) => ({ pointId: `${a.id}.dp`, label: a.zone.name }))} unit="Pa" />
        </Panel>
      </div>
      <Panel title="HVAC alarms">
        <SubsystemAlarms subsystem="hvac" />
      </Panel>
    </div>
  );
}
