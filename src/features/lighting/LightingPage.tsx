import type { LightingModel } from '@/engine/subsystems/lighting';
import { getModel } from '@/engine/subsystems';
import { fmtNum } from '@/lib/format';
import { EMERGENCY_LIGHTS, LIGHT_CTL, LIGHT_ZONES } from '@/seed/services';
import { useTwin } from '@/store/twinStore';
import { Kpi } from '@/ui';
import { lessonFor } from '../lessons/lessons';
import SystemPage, { type SystemView } from '../system/SystemPage';
import LightingDiagram from './LightingDiagram';

const clock = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;

export default function LightingPage() {
  const { twin } = useTwin();
  const m = getModel<LightingModel>(twin.subsystems, 'lighting');
  const hour = twin.hour();
  const installed = LIGHT_ZONES.reduce((n, z) => n + z.kw, 0);
  const dark = m.zones.filter((z) => z.lowS > 25);
  const e = m.emergency;
  const manual = m.zones.filter((z) => twin.ctl.overridden(z.id).length > 0).length;
  const views: SystemView[] = [
    {
      id: 'zones',
      label: 'Zones',
      asset: 'LTG-WRD',
      point: 'LTG-WRD.lux',
      title: 'Lighting zones',
      right: `site time ${clock(hour)}`,
      assets: [...LIGHT_ZONES.map((z) => z.id), EMERGENCY_LIGHTS],
      diagram: (p) => <LightingDiagram m={m} ctl={twin.ctl} hour={hour} {...p} />,
      trends: [
        { title: 'Lamp level', unit: '%', domain: [0, 100], series: LIGHT_ZONES.filter((z) => z.control !== 'always').map((z) => ({ pointId: `${z.id}.level`, label: z.name })) },
        { title: 'Lighting power', unit: 'kW', series: [{ pointId: `${LIGHT_CTL}.kw`, label: 'All lighting' }] },
      ],
    },
  ];
  return (
    <SystemPage
      title="Lighting"
      sub="Lamps follow daylight, people, the clock and darkness outside. The emergency battery takes over when the supply is lost."
      subsystem="lighting"
      lesson={lessonFor('/lighting')}
      controllers={[LIGHT_CTL]}
      views={views}
      kpis={
        <>
          <Kpi label="Lighting power" value={`${fmtNum(m.kw)} kW`} sub={`${fmtNum((m.kw / installed) * 100)}% of the ${installed} kW installed`} />
          <Kpi label="Outdoor light" value={m.outdoorLux > 1000 ? `${fmtNum(m.outdoorLux / 1000)} klux` : `${fmtNum(m.outdoorLux)} lux`} sub={m.outdoorLux > 80 ? 'day' : 'dark'} />
          <Kpi label="Zones too dark" value={dark.length} sub={dark.map((z) => LIGHT_ZONES.find((x) => x.id === z.id)!.name).join(', ') || 'all zones bright enough'} tone={dark.length ? 'crit' : 'off'} />
          <Kpi label="Emergency battery" value={`${fmtNum(e.batteryPct)}%`} sub={e.on ? (e.testing ? 'test in progress' : 'in use now') : 'ready'} tone={e.batteryPct < 20 ? 'crit' : e.on || e.batteryPct < 50 ? 'warn' : 'off'} />
          <Kpi label="Zones in manual" value={manual} sub={manual ? 'automatic control is off there' : 'all in automatic'} />
        </>
      }
    />
  );
}
