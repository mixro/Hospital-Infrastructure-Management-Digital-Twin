import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtNum, fmtRunClock, humanState } from '@/lib/format';
import { deptById } from '@/seed/hospital';
import { useTwin } from '@/store/twinStore';
import { Bars, Meter, TrendChart } from '@/ui/charts';
import { Kpi, PageHeader, Panel, Pill, SimBadge, statusTone, toneBorder, Value, type Tone } from '@/ui';
import AssetDetail from '../assets/AssetDetail';
import EventList from '../alarms/EventList';
import { ATS_STATE_LABEL, GEN_STATE_LABEL, genLoadPct, nodeTone, UPS_MODE_LABEL } from './elecView';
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
  const [sel, setSel] = useState<string | null>('GEN-1');
  const s = twin.elec.s;
  const cfg = twin.elec.cfg;
  const crit = cfg.topology.loads.filter((l) => l.cls === 'critical_ups');
  const critOn = crit.filter((l) => s.loadOn[l.id]).length;
  const ready = s.gens.filter((g) => g.st === 'READY');
  const minRt = Math.min(...s.ups.map((u) => u.runtimeMin));
  const ess = s.origin['ESS-DB'];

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
      const design = ls.reduce((a, l) => a + l.kw, 0);
      return { name, served: Math.round(served), unserved: Math.max(0, Math.round(design - served)) };
    });
  }, [v, cfg, s]);

  const phaseData = useMemo(() => {
    void v;
    return cfg.topology.nodes
      .filter((n) => n.kind === 'bus')
      .map((n) => ({ name: n.id, a: twin.tel.num(`${n.id}.i_a`) || 0, b: twin.tel.num(`${n.id}.i_b`) || 0, c: twin.tel.num(`${n.id}.i_c`) || 0 }));
  }, [v, cfg, twin]);

  const elecEvents = twin.events.filter((e) => e.subsystem === 'electrical');

  return (
    <div className="space-y-3">
      <PageHeader
        title="Electrical infrastructure"
        sub="Configured supply and distribution architecture, from the grid incomer through transformers, ATS, generators and UPS to department loads. Ratings and loads are illustrative assumptions."
        right={
          <>
            <SimBadge />
            {twin.rs && !twin.rs.complete && (
              <Link to="/simulation" className="text-[13px] text-sim underline">
                {twin.rs.run.id} running · {fmtRunClock(twin.t - twin.rs.run.startT)}
              </Link>
            )}
          </>
        }
      />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2">
        <Kpi label="Grid incomer" value={s.grid ? 'Available' : 'Lost'} sub={s.grid ? <Value pointId="GRID.v_ll" showSource={false} /> : '0 V, no supply'} tone={s.grid ? 'ok' : 'crit'} source="simulated" />
        <Kpi label="Essential board source" value={!s.live['ESS-DB'] ? 'Dead' : ess === 'generator' ? 'Generator' : 'Grid'} sub={ATS_STATE_LABEL[s.ats[0].st]} tone={!s.live['ESS-DB'] ? 'crit' : ess === 'generator' ? 'sim' : 'ok'} />
        <Kpi
          label="Generators on load"
          value={`${ready.length} / ${s.gens.length}`}
          sub={ready.length ? `${fmtNum((s.genKw / s.genCapKw) * 100)}% of ${fmtNum(s.genCapKw)} kW` : s.gens.map((g) => humanState(g.st)).join(' · ')}
          tone={s.gens.some((g) => g.st === 'FAULT') ? 'crit' : ready.length ? 'ok' : s.gens.some((g) => g.st === 'UNAVAILABLE') ? 'warn' : 'off'}
        />
        <Kpi label="Shortest UPS runtime" value={minRt > 600 ? '>10 h' : `${fmtNum(minRt, 1)} min`} sub={s.ups.map((u) => `${u.id} ${UPS_MODE_LABEL[u.mode].toLowerCase()}`).join(' · ')} tone={s.ups.some((u) => u.mode === 'DEPLETED' || u.mode === 'SHUTDOWN') ? 'crit' : s.ups.some((u) => u.mode === 'BATTERY' || u.mode === 'BYPASS') ? 'warn' : 'ok'} source="calculated" />
        <Kpi label="Critical loads supplied" value={`${critOn} / ${crit.length}`} sub={s.ups.some((u) => u.mode === 'BATTERY') ? 'some on battery' : 'normal path'} tone={critOn < crit.length ? 'crit' : s.ups.some((u) => u.mode === 'BATTERY') ? 'warn' : 'ok'} />
        <Kpi label="Site demand" value={`${fmtNum(s.gridKw + (ess === 'generator' ? s.genKw : 0))} kW`} sub={`${fmtNum(s.energyKwh, 1)} kWh grid since start`} tone="sim" source="calculated" />
      </div>

      <Panel title="Single-line diagram · Block A main plant" right={<SimBadge />}>
        <SingleLineDiagram selected={sel} onSelect={setSel} />
      </Panel>

      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[400px_minmax(0,1fr)]">
        <Panel title="Selected equipment" right={sel && <span className="font-mono">{sel}</span>} className="xl:sticky xl:top-12">
          {sel ? <AssetDetail id={sel} /> : null}
        </Panel>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {s.gens.map((g) => {
          const spec = twin.elec.genSpec(g.id);
          const node = twin.elec.g.byId.get(g.id)!;
          return (
            <Panel key={g.id} title={`${g.id} · ${spec.kva} kVA generator`} right={<Pill tone={nodeTone(twin, node)}>{GEN_STATE_LABEL[g.st]}</Pill>}>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
                <span className="text-mute">Voltage</span>
                <Value pointId={`${g.id}.v_ll`} />
                <span className="text-mute">Frequency</span>
                <Value pointId={`${g.id}.freq`} />
                <span className="text-mute">Active power</span>
                <Value pointId={`${g.id}.kw`} />
                <span className="text-mute">Coolant / oil</span>
                <span className="flex flex-wrap gap-2">
                  <Value pointId={`${g.id}.coolant`} showSource={false} /> <Value pointId={`${g.id}.oil`} showSource={false} />
                </span>
                <span className="text-mute">Starts / runtime</span>
                <span className="flex flex-wrap gap-2">
                  <Value pointId={`${g.id}.starts`} showSource={false} /> <Value pointId={`${g.id}.run_h`} showSource={false} />
                </span>
              </div>
              <div className="mt-2 space-y-1">
                <Meter label="Loading" value={genLoadPct(twin, g.id)} tone={genLoadPct(twin, g.id) > 100 ? 'crit' : genLoadPct(twin, g.id) > 90 ? 'warn' : 'sim'} right={`${fmtNum(genLoadPct(twin, g.id))}% · ${fmtNum(Math.max(0, spec.kva * spec.pf - g.kw))} kW spare`} />
                <Meter label="Fuel" value={(g.fuelL / spec.fuelTankL) * 100} tone={(g.fuelL / spec.fuelTankL) * 100 < 40 ? 'warn' : 'ok'} />
              </div>
              {g.faultReason && (g.st === 'FAULT' || g.st === 'UNAVAILABLE') && <p className="mt-2 text-[12.5px] text-crit">Fault: {g.faultReason}</p>}
            </Panel>
          );
        })}
        {s.ats.map((a) => (
          <Panel key={a.id} title={`${a.id} · automatic transfer switch`} right={<Pill tone={nodeTone(twin, twin.elec.g.byId.get(a.id)!)}>{ATS_STATE_LABEL[a.st]}</Pill>}>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
              <span className="text-mute">Normal source</span>
              <Value pointId={`${a.id}.normal_avail`} />
              <span className="text-mute">Emergency source</span>
              <Value pointId={`${a.id}.emerg_avail`} />
              <span className="text-mute">Switch position</span>
              <Value pointId={`${a.id}.position`} />
              <span className="text-mute">Failure to transfer</span>
              <Value pointId={`${a.id}.ftt`} />
              <span className="text-mute">Transfers (since reset)</span>
              <Value pointId={`${a.id}.transfers`} />
            </div>
            <div className="mt-2 text-[12.5px]">
              <div className="text-mute">Transfer history</div>
              {a.history.length === 0 ? (
                <p className="text-faint">No transfers since reset.</p>
              ) : (
                <ul className="font-mono text-[12px]">
                  {a.history.slice(-6).map((h, i) => (
                    <li key={i}>
                      {fmtRunClock(h.t - (twin.rs?.run.startT ?? 0))} {h.from} → {h.to}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Panel>
        ))}
        {s.ups.map((u) => {
          const spec = twin.elec.upsSpec(u.id);
          return (
            <Panel key={u.id} title={`${u.id} · ${spec.kva} kVA UPS`} right={<Pill tone={nodeTone(twin, twin.elec.g.byId.get(u.id)!)}>{UPS_MODE_LABEL[u.mode]}</Pill>}>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
                <span className="text-mute">Input V / Hz</span>
                <span className="flex flex-wrap gap-2">
                  <Value pointId={`${u.id}.v_in`} showSource={false} /> <Value pointId={`${u.id}.f_in`} showSource={false} />
                </span>
                <span className="text-mute">Output V / Hz</span>
                <span className="flex flex-wrap gap-2">
                  <Value pointId={`${u.id}.v_out`} showSource={false} /> <Value pointId={`${u.id}.f_out`} showSource={false} />
                </span>
                <span className="text-mute">Output power</span>
                <Value pointId={`${u.id}.out_kw`} />
                <span className="text-mute">Estimated runtime</span>
                <Value pointId={`${u.id}.runtime`} />
                <span className="text-mute">Bypass</span>
                <Value pointId={`${u.id}.bypass`} />
              </div>
              <div className="mt-2 space-y-1">
                <Meter label="Battery charge" value={u.soc} tone={u.soc < 20 ? 'crit' : u.mode === 'BATTERY' ? 'warn' : 'ok'} />
                <Meter label="Load" value={u.loadPct} tone={u.loadPct > 100 ? 'crit' : u.loadPct > 85 ? 'warn' : 'sim'} />
              </div>
            </Panel>
          );
        })}
      </div>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Panel title="Load by classification" right="served vs not served, kW">
          <Bars data={classData} keys={[{ key: 'served', label: 'Served', color: '#3fbf7f' }, { key: 'unserved', label: 'Not served', color: '#ef5350' }]} stacked unit="kW" />
        </Panel>
        <Panel title="Phase current comparison" right="per bus, A">
          <Bars data={phaseData} keys={[{ key: 'a', label: 'Phase A' }, { key: 'b', label: 'Phase B' }, { key: 'c', label: 'Phase C' }]} unit="A" />
        </Panel>
        <Panel title="Voltage trend" right="last 10 min (simulated clock)">
          <TrendChart series={[{ pointId: 'GRID.v_ll', label: 'Grid' }, { pointId: 'GEN-1.v_ll', label: 'GEN-1' }, { pointId: 'GEN-2.v_ll', label: 'GEN-2' }, { pointId: 'ESS-DB.v', label: 'ESS-DB bus' }]} unit="V" />
        </Panel>
        <Panel title="Frequency trend" right="last 10 min">
          <TrendChart series={[{ pointId: 'GRID.freq', label: 'Grid' }, { pointId: 'GEN-1.freq', label: 'GEN-1' }, { pointId: 'GEN-2.freq', label: 'GEN-2' }]} unit="Hz" />
        </Panel>
        <Panel title="Power trend" right="grid import and generator output, kW">
          <TrendChart series={[{ pointId: 'GRID.kw', label: 'Grid import' }, { pointId: 'GEN-1.kw', label: 'GEN-1' }, { pointId: 'GEN-2.kw', label: 'GEN-2' }, { pointId: 'ESS-DB.kw', label: 'Essential board' }]} unit="kW" />
        </Panel>
        <Panel title="UPS battery trend" right="state of charge, %">
          <TrendChart series={[{ pointId: 'UPS-1.soc', label: 'UPS-1' }, { pointId: 'UPS-2.soc', label: 'UPS-2' }]} unit="%" domain={[0, 100]} />
        </Panel>
      </div>

      <Panel title="Department impact" right="from configured load-to-department mapping">
        <DepartmentImpact />
      </Panel>

      <Panel title="Electrical events" right={<Link to="/alarms" className="text-acc">All alarms & events</Link>}>
        <EventList events={elecEvents} max={40} />
      </Panel>
    </div>
  );
}
