import type { ColdModel } from '@/engine/subsystems/cold';
import { getModel } from '@/engine/subsystems';
import { fmtNum } from '@/lib/format';
import { COLD_CTL, CRACS, FRIDGES, IT_ROOM, ITC_CTL } from '@/seed/services';
import { useTwin } from '@/store/twinStore';
import { Kpi } from '@/ui';
import { lessonFor } from '../lessons/lessons';
import SystemPage, { type SystemView } from '../system/SystemPage';
import { FridgeDiagram, ItRoomDiagram } from './ColdDiagrams';

export default function ColdPage() {
  const { twin } = useTwin();
  const m = getModel<ColdModel>(twin.subsystems, 'cold');
  const ctl = twin.ctl;
  const r = m.room;
  const bad = m.fridges.filter((f, i) => f.productC > FRIDGES[i].hi || f.productC < FRIDGES[i].lo);
  const failed = m.fridges.filter((f) => f.failed);
  const kpi = (id: string) => {
    const f = m.fridges.find((x) => x.id === id)!;
    const spec = FRIDGES.find((x) => x.id === id)!;
    const out = f.productC > spec.hi || f.productC < spec.lo;
    return <Kpi key={id} label={spec.name} value={`${fmtNum(f.productC, 1)} °C`} sub={f.exposure > 0 ? `${fmtNum(f.exposure, 1)} min outside the safe range` : `safe range ${spec.lo} to ${spec.hi} °C`} tone={out ? 'crit' : f.failed ? 'warn' : 'off'} />;
  };
  const views: SystemView[] = [
    {
      id: 'stores',
      label: 'Fridges and freezers',
      asset: 'CS-BLD',
      point: 'CS-BLD.product',
      title: 'Fridges and freezers',
      assets: FRIDGES.map((f) => f.id),
      diagram: (p) => <FridgeDiagram m={m} ctl={ctl} {...p} />,
      trends: [
        { title: 'Blood fridge: air and contents', unit: '°C', series: [{ pointId: 'CS-BLD.air', label: 'Air' }, { pointId: 'CS-BLD.product', label: 'Contents' }, { pointId: 'CS-BLD.sp', label: 'Setpoint', color: '#96a2a6' }] },
        { title: 'Plasma freezer: air and contents', unit: '°C', series: [{ pointId: 'CS-PLS.air', label: 'Air' }, { pointId: 'CS-PLS.product', label: 'Contents' }] },
      ],
    },
    {
      id: 'it',
      label: 'IT server room',
      asset: IT_ROOM,
      point: `${IT_ROOM}.temp`,
      title: 'IT server room cooling',
      assets: [IT_ROOM, ...CRACS],
      diagram: (p) => <ItRoomDiagram m={m} ctl={ctl} {...p} />,
      trends: [
        { title: 'Temperatures', unit: '°C', series: [{ pointId: `${IT_ROOM}.temp`, label: 'Room' }, { pointId: `${IT_ROOM}.rack`, label: 'Hot aisle' }, { pointId: `${IT_ROOM}.temp_sp`, label: 'Setpoint', color: '#96a2a6' }] },
        { title: 'Cooling valve', unit: '%', domain: [0, 100], series: [{ pointId: `${IT_ROOM}.valve`, label: 'Valve command' }] },
      ],
    },
  ];
  return (
    <SystemPage
      title="Cold storage and IT room"
      sub="Blood, vaccines, medicines, plasma and food, and the cooling of the server room. Temperatures move about 10 times faster than real life."
      subsystem="cold"
      lesson={lessonFor('/cold')}
      controllers={[COLD_CTL, ITC_CTL]}
      views={views}
      kpis={
        <>
          <Kpi label="Contents" value={bad.length ? `${bad.length} not safe` : 'All safe'} sub={failed.length ? `${failed.map((f) => f.id).join(', ')} compressor failed` : 'measured inside the product'} tone={bad.length ? 'crit' : failed.length ? 'warn' : 'off'} />
          {['CS-BLD', 'CS-VAC', 'CS-PLS'].map(kpi)}
          <Kpi label="IT server room" value={`${fmtNum(r.tempC, 1)} °C`} sub={`${r.units.items.filter((u) => u.running).length} of ${CRACS.length} coolers running`} tone={r.tempC > 32 ? 'crit' : r.tempC > 27 || r.units.items.some((u) => u.failed) ? 'warn' : 'off'} />
        </>
      }
    />
  );
}
