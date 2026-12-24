import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { fmtNum, humanState } from '@/lib/format';
import { deptById } from '@/seed/hospital';
import { useTwin } from '@/store/twinStore';
import { Bars } from '@/ui/charts';
import { Kpi, Panel, Pill, statusTone, toneBorder, Value, type Tone } from '@/ui';
import EventList from '../alarms/EventList';
import { lessonFor } from '../lessons/lessons';
import SystemPage, { type SystemView } from '../system/SystemPage';
import { ATS_STATE_LABEL, UPS_MODE_LABEL } from './elecView';
import { GeneratorDiagram, UpsDiagram } from './PowerDiagrams';
import SingleLineDiagram from './SingleLineDiagram';

export function DepartmentImpact({ limit }: { limit?: number }) {
  const { twin } = useTwin();
  const rows = [...twin.deptPower].sort((a, b) => rank(b.status) - rank(a.status));
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-1.5">
      {rows.slice(0, limit ?? rows.length).map((d) => {
        const tone: Tone = d.state === 'generator' ? 'sim' : d.state === 'not_modelled' ? 'off' : statusTone[d.status];
        return (
          <li key={d.departmentId} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded border-l-4 bg-panel-2 px-2 py-1.5 text-[13px] ${toneBorder[tone]}`}>
            <span className="min-w-0">
              <span className="block truncate">{deptById.get(d.departmentId)?.name}</span>
              <span className="block truncate text-[11.5px] text-mute" title={d.detail}>
                {d.detail}
              </span>
            </span>
            <Pill tone={tone}>{d.label}</Pill>
          </li>
        );
      })}
    </ul>
  );
}
const rank = (s: string) => ({ critical: 4, warning: 3, offline: 2, unknown: 1, normal: 0 })[s] ?? 0;

export default function ElectricalPage() {
  const { twin, v } = useTwin();
  const s = twin.elec.s;
  const cfg = twin.elec.cfg;
  const crit = cfg.topology.loads.filter((l) => l.cls === 'critical_ups');
  const critOn = crit.filter((l) => s.loadOn[l.id]).length;
  const ready = s.gens.filter((g) => g.st === 'READY');
  const minRt = Math.min(...s.ups.map((u) => u.runtimeMin));
  const ess = s.origin['ESS-DB'];
  const tx = cfg.transformers.map((x) => twin.tel.num(`${x.id}.loading`) || 0);

  const classData = useMemo(() => {
    void v;
    const classes = [
      ['critical_ups', 'Critical (UPS)'],
      ['essential_gen', 'Essential'],
      ['sheddable', 'Sheddable'],
      ['normal', 'Normal'],
    ] as const;
    return classes.map(([c, name]) => {
      const ls = cfg.topology.loads.filter((l) => l.cls === c);
      const served = ls.reduce((a, l) => a + (s.loadKw[l.id] ?? 0), 0);
      const lost = ls.filter((l) => !s.loadOn[l.id]).reduce((a, l) => a + l.kw, 0);
      return { name, served: Math.round(served), unserved: Math.round(lost) };
    });
  }, [v, cfg, s]);
  const phaseData = useMemo(() => {
    void v;
    return cfg.topology.nodes
      .filter((n) => n.kind === 'bus')
      .map((n) => ({ name: n.id, a: twin.tel.num(`${n.id}.i_a`) || 0, b: twin.tel.num(`${n.id}.i_b`) || 0, c: twin.tel.num(`${n.id}.i_c`) || 0 }));
  }, [v, cfg, twin]);

  const drawn = cfg.topology.nodes.filter((n) => n.kind !== 'breaker').map((n) => n.id);
  const views: SystemView[] = [
    {
      id: 'sld',
      label: 'Single-line diagram',
      asset: 'MLVS-A',
      point: 'GRID.kw',
      title: 'Single-line diagram',
      right: 'from the grid to every load',
      assets: drawn,
      diagram: (p) => <SingleLineDiagram selected={p.sel} onSelect={p.onSelect} />,
      trends: [
        { title: 'Power', unit: 'kW', series: [{ pointId: 'GRID.kw', label: 'Grid import' }, { pointId: 'GEN-1.kw', label: 'GEN-1' }, { pointId: 'GEN-2.kw', label: 'GEN-2' }, { pointId: 'ESS-DB.kw', label: 'Essential board' }] },
        { title: 'Transformer loading', unit: '%', domain: [0, 100], series: [{ pointId: 'TX-1.loading', label: 'TX-1' }, { pointId: 'TX-2.loading', label: 'TX-2' }] },
      ],
      below: (
        <>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <Panel title="Load by importance" right="supplied and not supplied, kW">
              <Bars data={classData} keys={[{ key: 'served', label: 'Supplied', color: '#8d9ba1' }, { key: 'unserved', label: 'Not supplied', color: '#ef5350' }]} stacked unit="kW" />
            </Panel>
            <Panel title="Current in each phase" right="per board, A">
              <Bars data={phaseData} keys={[{ key: 'a', label: 'Phase A' }, { key: 'b', label: 'Phase B' }, { key: 'c', label: 'Phase C' }]} unit="A" />
            </Panel>
          </div>
          <Panel title="What each department has" right="from the load to department map">
            <DepartmentImpact />
          </Panel>
          <Panel title="Electrical events" right={<Link to="/alarms" className="text-acc">All alarms & events</Link>}>
            <EventList events={twin.events.filter((e) => e.subsystem === 'electrical')} max={40} />
          </Panel>
        </>
      ),
    },
    {
      id: 'gen',
      label: 'Generators',
      asset: 'GEN-1',
      point: 'GEN-1.freq',
      title: 'Standby generators and transfer switch',
      assets: ['GEN-1', 'GEN-2', 'GEN-BUS', 'ATS-1'],
      diagram: (p) => <GeneratorDiagram twin={twin} ctl={twin.ctl} {...p} />,
      trends: [
        { title: 'Voltage', unit: 'V', series: [{ pointId: 'GEN-1.v_ll', label: 'GEN-1' }, { pointId: 'GEN-2.v_ll', label: 'GEN-2' }, { pointId: 'ESS-DB.v', label: 'Essential board' }] },
        { title: 'Frequency', unit: 'Hz', series: [{ pointId: 'GEN-1.freq', label: 'GEN-1' }, { pointId: 'GEN-2.freq', label: 'GEN-2' }] },
      ],
    },
    {
      id: 'ups',
      label: 'UPS & batteries',
      asset: 'UPS-1',
      point: 'UPS-1.soc',
      title: 'Uninterruptible power supplies',
      assets: ['UPS-1', 'UPS-2', 'CR-DB-1', 'CR-DB-2'],
      diagram: (p) => <UpsDiagram twin={twin} {...p} />,
      trends: [
        { title: 'Battery charge', unit: '%', domain: [0, 100], series: [{ pointId: 'UPS-1.soc', label: 'UPS-1' }, { pointId: 'UPS-2.soc', label: 'UPS-2' }] },
        { title: 'Output power', unit: 'kW', series: [{ pointId: 'UPS-1.out_kw', label: 'UPS-1' }, { pointId: 'UPS-2.out_kw', label: 'UPS-2' }] },
      ],
    },
  ];
  const coupled = !!s.breakers[cfg.couplerNodeId];
  return (
    <SystemPage
      title="Electrical power"
      sub="From the grid through two transformers, standby generators and UPS to the load of every department. Ratings and loads are illustrative."
      subsystem="electrical"
      lesson={lessonFor('/electrical')}
      controllers={['GW-ELEC']}
      views={views}
      kpis={
        <>
          <Kpi label="Grid supply" value={s.grid ? 'Available' : 'Lost'} sub={s.grid ? <Value pointId="GRID.v_ll" showSource={false} /> : 'no voltage'} tone={s.grid ? 'off' : 'crit'} />
          <Kpi label="Transformers" value={coupled ? 'One in use' : s.grid ? 'Both in use' : 'No supply'} sub={`TX-1 ${fmtNum(tx[0])}% · TX-2 ${fmtNum(tx[1])}%`} tone={coupled && s.grid ? 'warn' : 'off'} />
          <Kpi label="Essential board" value={!s.live['ESS-DB'] ? 'Dead' : ess === 'generator' ? 'On generator' : 'On grid'} sub={ATS_STATE_LABEL[s.ats[0].st]} tone={!s.live['ESS-DB'] ? 'crit' : ess === 'generator' ? 'sim' : 'off'} />
          <Kpi
            label="Generators running"
            value={`${ready.length} of ${s.gens.length}`}
            sub={ready.length && s.genKw > 1 ? `${fmtNum((s.genKw / s.genCapKw) * 100)}% of ${fmtNum(s.genCapKw)} kW` : s.gens.map((g) => humanState(g.st)).join(' · ')}
            tone={s.gens.some((g) => g.st === 'FAULT') ? 'crit' : s.gens.some((g) => g.st === 'UNAVAILABLE') ? 'warn' : ready.length ? 'sim' : 'off'}
          />
          <Kpi label="Shortest UPS runtime" value={minRt > 600 ? '>10 h' : `${fmtNum(minRt, 1)} min`} sub={s.ups.map((u) => UPS_MODE_LABEL[u.mode].toLowerCase()).join(' · ')} tone={s.ups.some((u) => u.mode === 'DEPLETED' || u.mode === 'SHUTDOWN') ? 'crit' : s.ups.some((u) => u.mode === 'BATTERY' || u.mode === 'BYPASS') ? 'warn' : 'off'} />
          <Kpi label="Critical loads supplied" value={`${critOn} of ${crit.length}`} sub={`${fmtNum(s.gridKw + (ess === 'generator' ? s.genKw : 0))} kW hospital demand`} tone={critOn < crit.length ? 'crit' : 'off'} />
        </>
      }
    />
  );
}
