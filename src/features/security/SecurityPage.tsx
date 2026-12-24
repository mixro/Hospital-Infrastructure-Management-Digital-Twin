import type { SecurityModel } from '@/engine/subsystems/security';
import { getModel } from '@/engine/subsystems';
import { fmtNum } from '@/lib/format';
import { WARDS } from '@/seed/hospital';
import { DOORS } from '@/seed/services';
import { useTwin } from '@/store/twinStore';
import { Kpi } from '@/ui';
import { lessonFor } from '../lessons/lessons';
import SystemPage, { type SystemView } from '../system/SystemPage';
import { CameraDiagram, DoorDiagram, NurseDiagram } from './SecurityDiagrams';

export default function SecurityPage() {
  const { twin } = useTwin();
  const m = getModel<SecurityModel>(twin.subsystems, 'security');
  const held = m.doors.filter((d) => d.st === 'HELD').length;
  const forced = m.doors.filter((d) => d.st === 'FORCED').length;
  const online = m.cameras.filter((c) => c.online).length;
  const wait = m.waiting();
  const longest = wait.reduce((n, c) => Math.max(n, c.waitS), 0);
  const views: SystemView[] = [
    {
      id: 'nurse',
      label: 'Nurse call',
      asset: 'NCS-1',
      point: 'NCS-1.waiting',
      title: 'Calls from patients, by ward',
      assets: ['NCS-1', ...WARDS.map((w) => `NC-${w.id}`)],
      diagram: (p) => <NurseDiagram m={m} {...p} />,
      trends: [
        { title: 'Average time to answer', unit: 's', series: [{ pointId: 'NCS-1.answer', label: 'Average' }] },
        { title: 'Calls waiting', unit: 'calls', series: [{ pointId: 'NCS-1.waiting', label: 'All wards' }] },
      ],
    },
    {
      id: 'doors',
      label: 'Doors',
      asset: 'ACS-1',
      point: 'ACS-1.secure',
      title: 'Controlled doors',
      assets: ['ACS-1', ...DOORS.map((d) => d.id)],
      diagram: (p) => <DoorDiagram m={m} {...p} />,
      trends: [{ title: 'Doors locked', unit: 'doors', domain: [0, DOORS.length], series: [{ pointId: 'ACS-1.secure', label: 'Locked' }] }],
    },
    {
      id: 'cameras',
      label: 'Cameras',
      asset: 'NVR-1',
      point: 'NVR-1.storage',
      title: 'Camera pictures',
      assets: ['NVR-1', ...DOORS.map((d) => d.cameraId)],
      diagram: (p) => <CameraDiagram m={m} {...p} />,
      trends: [{ title: 'Recording space used', unit: '%', domain: [0, 100], series: [{ pointId: 'NVR-1.storage', label: 'Disk' }] }],
    },
  ];
  return (
    <SystemPage
      title="Security and nurse call"
      sub="Doors with badge readers, cameras and patient calls. All people, badges and calls are invented by the simulation."
      subsystem="security"
      lesson={lessonFor('/security')}
      controllers={['NCS-1', 'ACS-1', 'NVR-1']}
      monitorOnly="Security and nurse call have their own servers and their own trained users. The BMS checks that they work and shows their alarms beside the others, so one operator can see the whole building. It never opens a door or answers a patient."
      views={views}
      kpis={
        <>
          <Kpi label="Calls waiting" value={wait.length} sub={wait.length ? `longest ${fmtNum(longest)} s` : 'every call is answered'} tone={longest > 300 ? 'crit' : longest > 180 ? 'warn' : 'off'} />
          <Kpi label="Average answer" value={`${fmtNum(m.avgAnswerS)} s`} sub={`${m.answered} calls answered`} tone={m.avgAnswerS > 180 ? 'warn' : 'off'} />
          <Kpi label="Doors" value={m.released ? 'Released' : forced ? `${forced} forced` : held ? `${held} open too long` : 'Secure'} sub={m.released ? 'by the fire alarm (drill)' : `${m.doors.filter((d) => d.st === 'LOCKED').length} of ${m.doors.length} locked now`} tone={forced ? 'crit' : held || m.released ? 'warn' : 'off'} />
          <Kpi label="Badges refused" value={m.doors.reduce((n, d) => n + d.refused, 0)} sub={`${m.doors.reduce((n, d) => n + d.entries, 0)} entries since start`} />
          <Kpi label="Cameras online" value={`${online} of ${m.cameras.length}`} sub={`${fmtNum(m.storagePct)}% of recording space used`} tone={online < m.cameras.length ? 'warn' : 'off'} />
        </>
      }
    />
  );
}
