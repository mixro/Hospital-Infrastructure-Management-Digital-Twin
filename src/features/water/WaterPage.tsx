import type { WaterModel } from '@/engine/subsystems/water';
import { getModel } from '@/engine/subsystems';
import { fmtNum } from '@/lib/format';
import { WATER } from '@/seed/subsystemAssets';
import { useTwin } from '@/store/twinStore';
import { TrendChart } from '@/ui/charts';
import { Kpi, PageHeader, Panel, Pill, SimBadge, Value, toneHex, type Tone } from '@/ui';
import AssetDetail from '../assets/AssetDetail';
import { Pipe, SBox, Schematic, SubsystemAlarms, useSelectedAsset } from '../common/common';

const tankTone = (p: number): Tone => (p < 20 ? 'crit' : p < 40 ? 'warn' : 'ok');

function Tank({ x, y, id, pct, cap, sel, onClick }: { x: number; y: number; id: string; pct: number; cap: number; sel: boolean; onClick: () => void }) {
  const h = 150;
  const fill = (Math.max(0, Math.min(100, pct)) / 100) * (h - 4);
  return (
    <g className={`eq ${sel ? 'sel' : ''}`} role="button" tabIndex={0} aria-label={`${id} ${Math.round(pct)}%`} onClick={onClick} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onClick()}>
      <rect className="ring" x={x} y={y} width={130} height={h} rx={6} fill="var(--panel-2)" stroke={sel ? undefined : toneHex[tankTone(pct)]} strokeWidth={2.5} />
      <rect x={x + 2} y={y + h - 2 - fill} width={126} height={fill} rx={4} fill="#3b82f6" opacity={0.45} />
      {fill > 6 && <path className="wave" d={`M${x + 4} ${y + h - 2 - fill + 3} q 15 -5 30 0 t 30 0 t 30 0 t 30 0`} fill="none" stroke="#93c5fd" strokeWidth={1.5} opacity={0.8} />}
      <text x={x + 8} y={y - 8} className="lbl">{id}</text>
      <text x={x + 65} y={y + h / 2} textAnchor="middle" className="lbl">{fmtNum(pct)}%</text>
      <text x={x + 65} y={y + h / 2 + 16} textAnchor="middle" className="val">{fmtNum((pct / 100) * cap)} / {cap} m³</text>
    </g>
  );
}

export default function WaterPage() {
  const { twin } = useTwin();
  const m = getModel<WaterModel>(twin.subsystems, 'water');
  const s = m.s;
  const [sel, setSel] = useSelectedAsset('TK-1');
  const [tk1, tk2] = s.tanks;
  const stored = WATER.tanks.reduce((n, t, i) => n + (s.tanks[i].levelPct / 100) * t.capacityM3, 0);
  const autonomyH = s.demandM3h > 0 ? stored / s.demandM3h : 0;
  const [tp1, tp2, bp] = s.pumps;
  const lowP = s.zones.filter((z) => z.pressureBar < 2);
  const leaks = s.zones.filter((z) => z.leak);
  return (
    <div className="space-y-3">
      <PageHeader title="Water management" sub="Mains connection, storage, transfer and booster pumping, and floor distribution zones. Tank dynamics run accelerated (×30) so changes are visible within minutes." right={<SimBadge />} />
      <div role="note" className="rounded-md border border-warn/50 bg-warn/10 px-3 py-2 text-[13px]">
        <b>Not a water quality monitor.</b> Levels, flows and pressures shown here say nothing about potability or microbiological safety. Water safety remains with the site's water safety plan and laboratory testing.
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2">
        <Kpi label="Municipal supply" value={s.mainsAvail ? 'Available' : 'Lost'} sub={`${fmtNum(s.mainsFlow, 1)} m³/h inlet`} tone={s.mainsAvail ? 'ok' : 'warn'} source="simulated" />
        <Kpi label="Stored water" value={`${fmtNum(stored)} m³`} sub={`TK-1 ${fmtNum(tk1.levelPct)}% · TK-2 ${fmtNum(tk2.levelPct)}%`} tone={tankTone(Math.min(tk1.levelPct, tk2.levelPct))} />
        <Kpi label="Demand" value={`${fmtNum(s.demandM3h, 1)} m³/h`} sub={`autonomy ≈ ${fmtNum(autonomyH, 1)} h (real time)`} tone="off" />
        <Kpi label="Pumps" value={`${s.pumps.filter((p) => p.running).length} running`} sub={bp.running ? 'booster on' : 'booster without supply'} tone={bp.running ? 'ok' : 'warn'} />
        <Kpi label="Zone alerts" value={lowP.length + leaks.length} sub={[...leaks.map((z) => `${z.id} leak`), ...lowP.map((z) => `${z.id} low P`)].join(', ') || 'none'} tone={lowP.some((z) => z.pressureBar < 1.2) ? 'crit' : lowP.length || leaks.length ? 'warn' : 'ok'} />
      </div>
      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel title="Water schematic" right="mains → storage → transfer → roof tank → booster → zones">
          <Schematic w={1000} h={470} label="Water schematic">
            <SBox x={20} y={80} w={130} h={60} label="WM-1" lines={[s.mainsAvail ? `${fmtNum(s.mainsFlow, 1)} m³/h` : 'NO SUPPLY']} tone={s.mainsAvail ? 'ok' : 'warn'} selected={sel === 'WM-1'} onClick={() => setSel('WM-1')} />
            <Pipe d="M150 110 H190" on={s.mainsAvail} flow={s.mainsAvail} />
            <Tank x={190} y={40} id="TK-1" pct={tk1.levelPct} cap={WATER.tanks[0].capacityM3} sel={sel === 'TK-1'} onClick={() => setSel('TK-1')} />
            <Pipe d="M320 150 H360 M360 150 V320 H400 M360 150 V230 H400" on={tk1.levelPct > 5} flow={tp1.running || tp2.running} />
            <SBox x={400} y={205} w={120} h={50} label="TP-1" lines={[tp1.running ? 'running' : 'stopped']} tone={tp1.running ? 'ok' : bp.running ? 'off' : 'warn'} selected={sel === 'TP-1'} onClick={() => setSel('TP-1')} rotor="pump" running={tp1.running} />
            <SBox x={400} y={295} w={120} h={50} label="TP-2" lines={[tp2.running ? 'running' : 'standby']} tone={tp2.running ? 'ok' : 'off'} selected={sel === 'TP-2'} onClick={() => setSel('TP-2')} rotor="pump" running={tp2.running} />
            <SBox x={400} y={385} w={120} h={50} label="UV-1" lines={[bp.running ? 'running' : 'no supply']} tone={bp.running ? 'ok' : 'warn'} selected={sel === 'UV-1'} onClick={() => setSel('UV-1')} />
            <Pipe d="M520 230 H560 V120 H580" on={tp1.running || tp2.running} flow={tp1.running || tp2.running} />
            <Tank x={580} y={40} id="TK-2" pct={tk2.levelPct} cap={WATER.tanks[1].capacityM3} sel={sel === 'TK-2'} onClick={() => setSel('TK-2')} />
            <Pipe d="M645 190 V240" on={tk2.levelPct > 1} flow={tk2.levelPct > 1} />
            <SBox x={590} y={240} w={110} h={50} label="BP-1" lines={[bp.running ? 'running' : 'no supply']} tone={bp.running ? 'ok' : 'warn'} selected={sel === 'BP-1'} onClick={() => setSel('BP-1')} rotor="pump" running={bp.running} />
            <Pipe d="M700 265 H740 V40 M740 450 V265" on={tk2.levelPct > 1} flow={bp.running} />
            {WATER.zones.map((wz, i) => {
              const z = s.zones.find((x) => x.id === wz.id)!;
              const y = 20 + i * 72;
              const t: Tone = z.pressureBar < 1.2 ? 'crit' : z.pressureBar < 2 || z.leak ? 'warn' : 'ok';
              return (
                <g key={wz.id}>
                  <Pipe d={`M740 ${y + 28} H770`} on={tk2.levelPct > 1} flow={bp.running} />
                  <SBox x={770} y={y} w={210} h={56} label={`${wz.id}${z.leak ? ' · LEAK' : ''}`} lines={[`${fmtNum(z.pressureBar, 2)} bar · ${fmtNum(z.flowM3h, 1)} m³/h`]} tone={t} selected={sel === wz.id} onClick={() => setSel(wz.id)} />
                </g>
              );
            })}
          </Schematic>
        </Panel>
        <Panel title="Selected equipment">
          <AssetDetail id={sel} compact />
        </Panel>
      </div>
      <Panel title="Distribution zones" pad={false}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] text-mute">
                {['Zone', 'Area', 'Pressure', 'Flow', 'Share of demand', 'Status'].map((h) => (
                  <th key={h} className="px-2 py-1.5 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {WATER.zones.map((wz) => {
                const z = s.zones.find((x) => x.id === wz.id)!;
                return (
                  <tr key={wz.id} className="cursor-pointer border-b border-line hover:bg-panel-2" onClick={() => setSel(wz.id)}>
                    <td className="px-2 py-1.5 font-mono">{wz.id}</td>
                    <td className="px-2 py-1.5">{wz.name}</td>
                    <td className="px-2 py-1.5"><Value pointId={`${wz.id}.pressure`} showSource={false} /></td>
                    <td className="px-2 py-1.5"><Value pointId={`${wz.id}.flow`} showSource={false} /></td>
                    <td className="px-2 py-1.5 font-mono text-mute">{Math.round(wz.share * 100)}%</td>
                    <td className="px-2 py-1.5">{z.leak ? <Pill tone="warn">abnormal flow</Pill> : z.pressureBar < 1.2 ? <Pill tone="crit">pressure very low</Pill> : z.pressureBar < 2 ? <Pill tone="warn">pressure low</Pill> : <Pill tone="ok">normal</Pill>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Panel title="Tank levels" right="%">
          <TrendChart series={WATER.tanks.map((t) => ({ pointId: `${t.id}.level`, label: t.id }))} unit="%" domain={[0, 100]} />
        </Panel>
        <Panel title="Zone pressure" right="bar">
          <TrendChart series={WATER.zones.map((z) => ({ pointId: `${z.id}.pressure`, label: z.id }))} unit="bar" />
        </Panel>
      </div>
      <Panel title="Water alarms">
        <SubsystemAlarms subsystem="water" />
      </Panel>
    </div>
  );
}
