import type { WaterModel } from '@/engine/subsystems/water';
import { getModel } from '@/engine/subsystems';
import { fmtNum } from '@/lib/format';
import { HWS_CTL, WATER, WATER_CTL } from '@/seed/subsystemAssets';
import { useTwin } from '@/store/twinStore';
import { Kpi } from '@/ui';
import { lessonFor } from '../lessons/lessons';
import { TempLegend } from '../schematic/symbols';
import SystemPage, { type SystemView } from '../system/SystemPage';
import { ColdWaterDiagram, DrainageDiagram, HotWaterDiagram } from './WaterDiagrams';

export default function WaterPage() {
  const { twin } = useTwin();
  const m = getModel<WaterModel>(twin.subsystems, 'water');
  const s = m.s;
  const [tk1, tk2] = s.tanks;
  const stored = WATER.tanks.reduce((n, t, i) => n + (s.tanks[i].levelPct / 100) * t.capacityM3, 0);
  const hours = s.demandM3h > 0 ? stored / s.demandM3h : 0;
  const lowP = s.zones.filter((z) => z.pressureBar < 2);
  const leaks = s.zones.filter((z) => z.leak);
  const failed = m.pumps().filter((p) => p.failed);
  const cool = s.calorifiers.some((k) => k.tempC < 57);
  const tank = Math.min(tk1.levelPct, tk2.levelPct);

  const views: SystemView[] = [
    {
      id: 'cold',
      label: 'Cold water',
      asset: WATER_CTL,
      point: `${WATER_CTL}.press`,
      title: 'Cold water storage and boosting',
      assets: [WATER_CTL, 'WM-1', 'TK-1', 'TK-2', 'TP-1', 'TP-2', 'BP-1', 'BP-2', 'UV-1', ...WATER.zones.map((z) => z.id)],
      diagram: (p) => <ColdWaterDiagram s={s} ctl={twin.ctl} {...p} />,
      trends: [
        { title: 'Tank levels', unit: '%', domain: [0, 100], series: [{ pointId: 'TK-1.level', label: 'Ground tank' }, { pointId: 'TK-2.level', label: 'Roof tank' }] },
        { title: 'Pressure by floor', unit: 'bar', series: WATER.zones.map((z) => ({ pointId: `${z.id}.pressure`, label: z.name })) },
      ],
    },
    {
      id: 'hot',
      label: 'Hot water',
      asset: HWS_CTL,
      point: `${HWS_CTL}.flow_t`,
      title: 'Hot water storage and circulation',
      right: <TempLegend />,
      assets: [HWS_CTL, 'CAL-1', 'CAL-2', 'HWP-1', 'HWP-2'],
      diagram: (p) => <HotWaterDiagram s={s} ctl={twin.ctl} {...p} />,
      trends: [
        { title: 'Temperatures', unit: '°C', series: [{ pointId: 'CAL-1.temp', label: 'CAL-1' }, { pointId: 'CAL-2.temp', label: 'CAL-2' }, { pointId: `${HWS_CTL}.return_t`, label: 'Return' }, { pointId: `${HWS_CTL}.store_sp`, label: 'Setpoint', color: '#96a2a6' }] },
        { title: 'Heater power', unit: 'kW', series: [{ pointId: 'CAL-1.kw', label: 'CAL-1' }, { pointId: 'CAL-2.kw', label: 'CAL-2' }] },
      ],
    },
    {
      id: 'drainage',
      label: 'Drainage',
      asset: 'SUMP-1',
      point: 'SUMP-1.level',
      title: 'Basement drainage',
      assets: ['SUMP-1', 'SP-1', 'SP-2'],
      diagram: (p) => <DrainageDiagram s={s} ctl={twin.ctl} {...p} />,
    },
  ];
  return (
    <SystemPage
      title="Water management"
      sub="Cold water, hot water and basement drainage. Tanks move 30 times faster than real life, hot water and the sump 10 times faster, so that changes show within minutes."
      subsystem="water"
      lesson={lessonFor('/water')}
      note={
        <p className="text-[13px] text-mute">
          <b className="text-ink">Not a water quality monitor.</b> Levels, flows and temperatures do not prove that water is safe to drink. That needs a water safety plan and laboratory tests.
        </p>
      }
      controllers={['DDC-WTR', 'DDC-HWS']}
      views={views}
      kpis={
        <>
          <Kpi label="Mains supply" value={s.mainsAvail ? 'Available' : 'Lost'} sub={`${fmtNum(s.mainsFlow, 1)} m³/h arriving`} tone={s.mainsAvail ? 'off' : 'warn'} />
          <Kpi label="Stored water" value={`${fmtNum(stored)} m³`} sub={`about ${fmtNum(hours)} h at this demand`} tone={tank < 20 ? 'crit' : tank < 40 ? 'warn' : 'off'} />
          <Kpi label="Lowest floor pressure" value={`${fmtNum(Math.min(...s.zones.map((z) => z.pressureBar)), 1)} bar`} sub={[...leaks.map((z) => `leak in ${z.id}`), ...lowP.map((z) => `${z.id} low`)].join(', ') || 'all floors in range'} tone={lowP.some((z) => z.pressureBar < 1.2) ? 'crit' : lowP.length || leaks.length ? 'warn' : 'off'} />
          <Kpi label="Stored hot water" value={`${fmtNum(Math.min(...s.calorifiers.map((k) => k.tempC)), 1)} °C`} sub={`returns at ${fmtNum(s.hotReturnC, 1)} °C`} tone={s.calorifiers.some((k) => k.tempC < 50) ? 'crit' : cool || s.hotReturnC < 50 ? 'warn' : 'off'} />
          <Kpi label="Sewage sump" value={`${fmtNum(s.sumpPct)}%`} sub={s.sewage.items.some((p) => p.running) ? 'pumping out' : 'filling'} tone={s.sumpPct > 95 ? 'crit' : s.sumpPct > 80 ? 'warn' : 'off'} />
          <Kpi label="Pumps running" value={`${m.pumps().filter((p) => p.running).length} of ${m.pumps().length}`} sub={failed.map((p) => `${p.id} failed`).join(', ') || 'no failures'} tone={failed.length ? 'warn' : 'off'} />
        </>
      }
    />
  );
}
