import CommandView from './CommandView';
import { Ban, BedDouble, BedSingle, BellRing, CalendarClock, Percent, Sparkles, UserRound } from 'lucide-react';
import { useMemo } from 'react';
import { useIsPhone } from '@/lib/useIsPhone';
import { SubsystemIcon } from '@/ui/icons';
import type { Subsystem } from '@/domain/types';
import { Link } from 'react-router-dom';
import { STAGES } from '@/engine/engine';
import { allSummaries, hospitalBedTotals } from '@/engine/summary';
import { STATUS_LABEL } from '@/domain/status';
import { fmtNum, fmtRunClock, fmtTime } from '@/lib/format';
import { DEPARTMENTS, FLOORS, HOSPITAL, WARDS, wardById } from '@/seed/hospital';
import { source, useTwin, useTwinStore } from '@/store/twinStore';
import { Meter, TrendChart } from '@/ui/charts';
import { Kpi, PageHeader, Panel, Pill, SectionControls, SimBadge, SourceBadge, sevTone, statusTone, ToneIcon, toneBorder, toneText } from '@/ui';
import EventList from '../alarms/EventList';
import { SUBSYSTEM_ROUTE } from '../alarms/AlarmsPage';
import { DepartmentImpact } from '../electrical/ElectricalPage';

export default function OverviewPage() {
  const { twin, v } = useTwin();
  const tz = useTwinStore((s) => s.tz);
  const phone = useIsPhone();
  const { total, wards } = useMemo(() => {
    void v;
    return hospitalBedTotals(twin);
  }, [twin, v]);
  const summaries = useMemo(() => {
    void v;
    return allSummaries(twin);
  }, [twin, v]);
  const active = twin.alarms
    .active()
    .slice()
    .sort((a, b) => (a.severity === b.severity ? b.firstT - a.firstT : a.severity === 'critical' ? -1 : b.severity === 'critical' ? 1 : a.severity === 'warning' ? -1 : 1));
  const opAlerts = active.filter((a) => a.subsystem === 'beds').length;
  const s = twin.elec.s;
  const rs = twin.rs;
  const critLoads = twin.elec.cfg.topology.loads.filter((l) => l.cls === 'critical_ups');
  const essLoads = twin.elec.cfg.topology.loads.filter((l) => l.cls === 'essential_gen' || l.cls === 'sheddable');
  const util = [
    { label: 'Normal power (grid)', ok: s.grid, text: s.grid ? 'available' : 'lost' },
    { label: 'Essential power', ok: essLoads.every((l) => s.loadOn[l.id]), text: `${essLoads.filter((l) => s.loadOn[l.id]).length}/${essLoads.length} loads` },
    { label: 'Critical power', ok: critLoads.every((l) => s.loadOn[l.id]), text: `${critLoads.filter((l) => s.loadOn[l.id]).length}/${critLoads.length} loads` },
    ...summaries.filter((x) => ['water', 'gas', 'hvac'].includes(x.id)).map((x) => ({ label: x.label, ok: x.status === 'normal', text: x.detail })),
  ];

  const alarms = (
    <Panel title="Active alarms" right={<Link to="/alarms" className="text-acc">{phone && active.length > 4 ? `All ${active.length} alarms` : 'All alarms'}</Link>}>
      {active.length === 0 ? (
        <p className="text-[13px] text-mute">No active alarms.</p>
      ) : (
        <ul className={`space-y-1 text-[13px] ${phone ? '' : 'max-h-[300px] overflow-auto'}`}>
          {active.slice(0, phone ? 4 : 20).map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line py-1 last:border-0 md:flex-nowrap md:items-start">
              <SubsystemIcon subsystem={a.subsystem} size={12} />
              <Pill tone={sevTone[a.severity]} live={a.severity === 'critical'}>{a.severity}</Pill>
              <Link to={`${SUBSYSTEM_ROUTE[a.subsystem]}?asset=${a.assetId}`} className="order-last w-full min-w-0 leading-snug md:order-none md:w-auto md:flex-1">
                <b className="font-mono text-[12.5px]">{a.assetId}</b> {a.title}
              </Link>
              <span className="ml-auto whitespace-nowrap font-mono text-[11.5px] text-faint md:ml-0">{fmtTime(a.firstAt, tz)}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
  const events = (
    <Panel title="Recent events" right={<Link to="/alarms" className="text-acc">Event history</Link>}>
      <EventList events={twin.events} max={phone ? 6 : 30} />
    </Panel>
  );
  const trend = (
    <Panel title="Electrical load trend" right="kW, last 10 min (simulated clock)">
      <TrendChart series={[{ pointId: 'GRID.kw', label: 'Grid import' }, { pointId: 'ESS-DB.kw', label: 'Essential board' }, { pointId: 'GEN-1.kw', label: 'GEN-1' }, { pointId: 'GEN-2.kw', label: 'GEN-2' }]} unit="kW" />
      <p className="mt-1 text-[12px] text-mute">
        Energy imported since start: <span className="font-mono">{fmtNum(s.energyKwh, 1)} kWh</span> · generator energy <span className="font-mono">{fmtNum(s.genEnergyKwh, 1)} kWh</span>
      </p>
    </Panel>
  );
  const occupancy = (
    <Panel title="Bed occupancy by ward" right={<Link to="/beds" className="text-acc">Beds & wards</Link>}>
      <div className={`space-y-1 ${phone ? '' : 'max-h-[290px] overflow-auto pr-1'}`}>
        {wards.map((w) => {
          const ward = wardById.get(w.id)!;
          const pct = w.counts.occupancyPct;
          return <Meter key={w.id} narrowLabel={phone} label={ward.code} value={pct} tone={pct >= ward.critOccupancyPct ? 'crit' : pct >= ward.warnOccupancyPct ? 'warn' : 'sim'} right={`${fmtNum(pct)}% · ${w.counts.available} free`} />;
        })}
      </div>
    </Panel>
  );
  const utilities = (
    <Panel title="Utility availability">
      <ul className="space-y-1.5 text-[13px]">
        {util.map((u) => (
          <li key={u.label} className="flex items-center justify-between gap-2 border-b border-line pb-1.5 last:border-0">
            <span className={`flex items-center gap-1.5 ${u.ok ? 'text-ok' : 'text-crit'}`}>
              <ToneIcon tone={u.ok ? 'ok' : 'crit'} /> <span className="text-ink">{u.label}</span>
            </span>
            <span className="text-mute">{u.text}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
  const departments = (
    <Panel title="Department power status" right={<Link to="/electrical" className="text-acc">Electrical</Link>}>
      <DepartmentImpact limit={phone ? 5 : 12} />
    </Panel>
  );
  const floors = (
    <Panel title="Floors and departments" right="quick navigation">
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
        {[...FLOORS].reverse().map((f) => (
          <div key={f.id} className="rounded-md border border-line bg-panel-2 p-2">
            <div className="mb-1 flex items-center justify-between">
              <b className="font-display text-[15px]">{f.name}</b>
              <Link to={`/3d?floor=${f.id}`} className="text-[12px] text-acc">
                Show in 3D
              </Link>
            </div>
            <div className="flex flex-wrap gap-1">
              {DEPARTMENTS.filter((d) => d.floorId === f.id).map((d) => {
                const dp = twin.deptPower.find((x) => x.departmentId === d.id);
                const tone = dp ? (dp.state === 'generator' ? 'sim' : statusTone[dp.status]) : 'off';
                return (
                  <Link key={d.id} to={WARDS.some((w) => w.departmentId === d.id) ? `/beds?dept=${d.id}` : `/3d?dept=${d.id}`} className={`inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-[12.5px] hover:border-acc ${toneText[tone]}`}>
                    <ToneIcon tone={tone} size={12} />
                    <span className="text-ink">{d.name}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
  const simRun = rs && !rs.complete && (
        <Link to="/simulation" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-sim bg-sim/10 px-3 py-2 text-[13.5px]">
          <span>
            <b className="text-sim">Simulation running:</b> {rs.scenario.name} · {fmtRunClock(twin.t - rs.run.startT)}
            {rs.scenario.gridFailure && ` · Stage ${STAGES.find((x) => x.id === rs.stage)!.n}: ${STAGES.find((x) => x.id === rs.stage)!.label}`}
            {rs.blocked && <span className="text-crit"> · blocked: {rs.blocked}</span>}
          </span>
          <span className="text-sim underline">{source.clock.playing ? 'Open Simulation Center' : 'Paused, open Simulation Center'}</span>
        </Link>
      );

  // Phones read top to bottom, so the order there is: is the site healthy, what is wrong,
  // are there beds, which system, and only then the detail.
  if (phone)
    return (
      <div className="space-y-3">
        <header className="flex items-center gap-2.5">
          <div className="min-w-0 flex-1">
            <h1 className="text-[22px] text-ink">{HOSPITAL.name}</h1>
            <p className="mt-0.5 text-[13px] text-mute">Command overview · simulated data</p>
          </div>
          <SectionControls compact />
        </header>
        {simRun}
        <CommandView part="health" />
        {alarms}

        <section aria-label="Hospital operational KPIs" className="grid grid-cols-6 gap-2 *:col-span-2 [&>:nth-child(-n+2)]:col-span-3">
          <Kpi icon={<Percent size={14} aria-hidden />} label="Bed occupancy" value={`${fmtNum(total.occupancyPct, 1)}%`} sub="of usable beds" tone={total.occupancyPct > 92 ? 'warn' : 'ok'} />
          <Kpi icon={<BedSingle size={14} aria-hidden />} label="Available" value={total.available} sub={`of ${total.configured} beds`} tone="ok" />
          <Kpi label="Occupied" value={total.occupied} tone="sim" />
          <Kpi label="Reserved" value={total.reserved} tone="warn" />
          <Kpi label="Bed alerts" value={opAlerts} tone={opAlerts ? 'warn' : 'ok'} />
          <Kpi label="Cleaning" value={total.cleaning} />
          <Kpi label="Out of use" value={total.outOfService} tone="crit" />
          <Kpi label="Wards" value={WARDS.length} />
        </section>

        <Panel title="Infrastructure status" right={<SourceBadge source="simulated" />}>
          <ul className="grid grid-cols-2 gap-2">
            {summaries.map((x) => {
              const tone = statusTone[x.status];
              const n = active.filter((a) => x.assetIds.includes(a.assetId)).length;
              return (
                <li key={x.id} className="min-w-0 last:odd:col-span-2">
                  <Link to={x.route} className={`block h-full rounded-md border border-line border-l-4 bg-panel-2 px-2.5 py-2 active:border-acc ${toneBorder[tone]}`}>
                    <span className="block text-[13.5px] font-medium leading-tight">{x.label}</span>
                    <span className={`mt-1 flex items-center gap-1.5 text-[12.5px] ${toneText[tone]}`}>
                      <ToneIcon tone={tone} size={13} /> {STATUS_LABEL[x.status]}
                      {n > 0 && <span className="ml-auto whitespace-nowrap text-mute">{n} alarm{n === 1 ? '' : 's'}</span>}
                    </span>
                    <span className="block truncate text-[12px] text-mute">{x.detail}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Panel>

        <CommandView part="flow" />
        <CommandView part="readings" />
        {utilities}
        {departments}
        {occupancy}
        {trend}
        {events}
        {floors}
      </div>
    );

  return (
    <div className="space-y-3">
      <PageHeader
        title={`${HOSPITAL.name} · command overview`}
        sub="Hospital operations and engineering infrastructure on one shared model. Every value below is simulated demonstration data for a fictional hospital."
        right={<SimBadge />}
      />

      {simRun}

      <CommandView />

      <section aria-label="Hospital operational KPIs" className="grid grid-cols-[repeat(auto-fit,minmax(155px,1fr))] gap-2">
        <Kpi icon={<BedDouble size={14} aria-hidden />} label="Configured beds" value={total.configured} sub={`${WARDS.length} wards · ${DEPARTMENTS.length} departments`} source="simulated" />
        <Kpi icon={<UserRound size={14} aria-hidden />} label="Occupied" value={total.occupied} tone="sim" />
        <Kpi icon={<BedSingle size={14} aria-hidden />} label="Available" value={total.available} tone="ok" />
        <Kpi icon={<CalendarClock size={14} aria-hidden />} label="Reserved" value={total.reserved} tone="warn" />
        <Kpi icon={<Sparkles size={14} aria-hidden />} label="Awaiting cleaning" value={total.cleaning} />
        <Kpi icon={<Ban size={14} aria-hidden />} label="Out of service" value={total.outOfService} tone="crit" />
        <Kpi icon={<Percent size={14} aria-hidden />} label="Bed occupancy" value={`${fmtNum(total.occupancyPct, 1)}%`} sub="occupied ÷ operational" tone={total.occupancyPct > 92 ? 'warn' : 'ok'} source="calculated" />
        <Kpi icon={<BellRing size={14} aria-hidden />} label="Operational alerts" value={opAlerts} sub={`${active.length} alarms open in total`} tone={opAlerts ? 'warn' : 'ok'} />
      </section>

      <Panel title="Infrastructure status" right="status · active alarms · last update · data source">
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-2">
          {summaries.map((x) => {
            const tone = statusTone[x.status];
            const alarms = active.filter((a) => x.assetIds.includes(a.assetId)).length;
            const last = x.assetIds
              .flatMap((id) => twin.tel.pointsOf(id).map((p) => twin.tel.readings.get(p.id)?.ts ?? ''))
              .reduce((m, t) => (t > m ? t : m), '');
            return (
              <li key={x.id}>
                <Link to={x.route} className={`block rounded-md border border-line border-l-4 bg-panel-2 px-3 py-2 hover:border-acc ${toneBorder[tone]}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <SubsystemIcon subsystem={(Object.entries(SUBSYSTEM_ROUTE).find(([, r]) => r === x.route)?.[0] ?? 'electrical') as Subsystem} size={14} />
                      <span className="truncate font-medium">{x.label}</span>
                    </span>
                    <SourceBadge source="simulated" />
                  </div>
                  <div className={`flex items-center gap-1.5 text-[13px] ${toneText[tone]}`}>
                    <ToneIcon tone={tone} /> {STATUS_LABEL[x.status]}
                  </div>
                  <div className="truncate text-[12.5px] text-mute" title={x.detail}>
                    {x.detail}
                  </div>
                  <div className="mt-0.5 flex justify-between text-[11.5px] text-faint">
                    <span>
                      {alarms} active alarm{alarms === 1 ? '' : 's'}
                    </span>
                    <span className="font-mono">{last ? fmtTime(last, tz) : 'no data'}</span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </Panel>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {alarms}
        {events}
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        {trend}
        {occupancy}
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        {utilities}
        {departments}
      </div>

      {floors}
    </div>
  );
}
