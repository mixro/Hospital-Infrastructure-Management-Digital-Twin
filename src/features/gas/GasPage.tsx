import type { GasModel } from '@/engine/subsystems/gas';
import { getModel } from '@/engine/subsystems';
import { fmtNum } from '@/lib/format';
import { COMPRESSORS, GAS_LIMITS, GAS_ZONES, GASES_IN, VAC_PUMPS } from '@/seed/subsystemAssets';
import { useTwin } from '@/store/twinStore';
import { Kpi } from '@/ui';
import { lessonFor } from '../lessons/lessons';
import SystemPage, { type SystemView } from '../system/SystemPage';
import { AirDiagram, OxygenDiagram, VacuumDiagram } from './GasDiagrams';

const zones = GAS_ZONES.map((z) => z.id);

export default function GasPage() {
  const { twin } = useTwin();
  const s = getModel<GasModel>(twin.subsystems, 'medical_gas').s;
  const low = s.zones.filter((z) => GASES_IN(z.id).some((g) => z[g] < GAS_LIMITS[g].lo));
  const src = s.source === 'VIE' ? 'Liquid tank' : s.source === 'BANK_A' ? 'Reserve bank A' : 'Reserve bank B';
  const ac = s.compressors.items;
  const vp = s.vacPumps.items;
  const on = (l: typeof ac) => l.filter((c) => c.running).length;
  const failed = [...ac, ...vp].filter((c) => c.failed);
  const zoneSeries = (g: string) => GAS_ZONES.map((z) => ({ pointId: `${z.id}.${g}`, label: z.name }));
  const views: SystemView[] = [
    {
      id: 'o2',
      label: 'Oxygen & nitrous oxide',
      asset: 'O2-VIE',
      point: 'MGZ-ICU.o2',
      title: 'Oxygen and nitrous oxide supply',
      assets: ['O2-VIE', 'O2-MAN', 'N2O-MAN', ...zones],
      diagram: (p) => <OxygenDiagram s={s} {...p} />,
      trends: [
        { title: 'Oxygen pressure by area', unit: 'kPa', series: zoneSeries('o2') },
        { title: 'What is left', unit: '%', domain: [0, 100], series: [{ pointId: 'O2-VIE.level', label: 'Liquid oxygen' }, { pointId: 'O2-MAN.bank_a', label: 'Reserve A' }, { pointId: 'O2-MAN.bank_b', label: 'Reserve B' }, { pointId: 'N2O-MAN.bank_1', label: 'N₂O bank 1' }, { pointId: 'N2O-MAN.bank_2', label: 'N₂O bank 2' }] },
      ],
    },
    {
      id: 'air',
      label: 'Medical air',
      asset: 'MA-1',
      point: 'MA-1.receiver',
      title: 'Medical air plant',
      assets: ['MA-1', 'AIR-MAN', ...COMPRESSORS.map((c) => c.id), ...zones],
      diagram: (p) => <AirDiagram s={s} {...p} />,
      trends: [
        { title: 'Receiver pressure', unit: 'bar', series: [{ pointId: 'MA-1.receiver', label: 'Receiver' }] },
        { title: 'Air pressure in theatres', unit: 'kPa', series: [{ pointId: 'MGZ-THR.air', label: 'To breathe' }, { pointId: 'MGZ-THR.sa7', label: 'For tools' }] },
      ],
    },
    {
      id: 'vac',
      label: 'Vacuum',
      asset: 'VAC-1',
      point: 'VAC-1.reserve',
      title: 'Medical vacuum plant',
      assets: ['VAC-1', ...VAC_PUMPS.map((c) => c.id), ...zones],
      diagram: (p) => <VacuumDiagram s={s} {...p} />,
      trends: [
        { title: 'Reservoir', unit: 'kPa vac', series: [{ pointId: 'VAC-1.reserve', label: 'Reservoir' }] },
        { title: 'Vacuum by area', unit: 'kPa vac', series: zoneSeries('vac') },
      ],
    },
  ];
  return (
    <SystemPage
      title="Medical gases"
      sub="Oxygen, nitrous oxide, medical air and vacuum, from plant room to bedside. Cylinders empty faster than in real life. Pressures are illustrative and must be set by qualified people."
      subsystem="medical_gas"
      lesson={lessonFor('/medical-gas')}
      controllers={['MON-MGAS']}
      monitorOnly="Medical gases keep patients alive, so the plant has its own safety controls that need no computer. The BMS only reads pressures and alarms. It warns the engineers, but it never opens a valve or starts a compressor. Look at how each machine starts by itself when the pressure falls to its mark."
      views={views}
      kpis={
        <>
          <Kpi label="Oxygen supply" value={src} sub={s.source === 'VIE' ? 'two cylinder banks ready' : 'running on reserve'} tone={s.source === 'VIE' ? 'off' : 'warn'} />
          <Kpi label="Liquid oxygen" value={`${fmtNum(s.vieLevelPct)}%`} sub={`using ${fmtNum(s.o2FlowLmin)} L/min`} tone={s.vieLevelPct < 15 ? 'crit' : s.vieLevelPct < 30 ? 'warn' : 'off'} />
          <Kpi label="Nitrous oxide" value={`Bank ${s.n2o.active + 1}`} sub={`${fmtNum(s.n2o.banks[s.n2o.active])}% left, other bank ${fmtNum(s.n2o.banks[1 - s.n2o.active])}%`} />
          <Kpi label="Medical air" value={`${fmtNum(s.airReceiverBar, 1)} bar`} sub={s.airPlantRunning ? `${on(ac)} of ${ac.length} compressors on` : 'no electrical supply'} tone={s.airReceiverBar < 5.5 ? 'crit' : !s.airPlantRunning || s.airReserveOn ? 'warn' : 'off'} />
          <Kpi label="Vacuum" value={`${fmtNum(s.vacReserveKpa)} kPa`} sub={s.vacPlantRunning ? `${on(vp)} of ${vp.length} pumps on` : 'no electrical supply'} tone={s.vacReserveKpa < 45 ? 'crit' : !s.vacPlantRunning ? 'warn' : 'off'} />
          <Kpi label="Areas with low pressure" value={low.length} sub={low.map((z) => GAS_ZONES.find((g) => g.id === z.id)!.name).join(', ') || failed.map((c) => `${c.id} failed`).join(', ') || 'none'} tone={low.length ? 'crit' : failed.length ? 'warn' : 'off'} />
        </>
      }
    />
  );
}
