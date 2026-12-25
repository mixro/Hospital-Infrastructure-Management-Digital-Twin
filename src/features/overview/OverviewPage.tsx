import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { NAV_ICON } from '@/app/nav';
import { can } from '@/domain/permissions';
import { STATUS_LABEL, worst } from '@/domain/status';
import type { Alarm, Status } from '@/domain/types';
import { STAGES } from '@/engine/engine';
import { getModel } from '@/engine/subsystems';
import type { HvacModel } from '@/engine/subsystems/hvac';
import { allSummaries, hospitalBedTotals, siteStatus } from '@/engine/summary';
import { fmtNum, fmtRunClock, fmtTime } from '@/lib/format';
import { useIsPhone } from '@/lib/useIsPhone';
import { HOSPITAL, WARDS, wardById } from '@/seed/hospital';
import { source, useTwin, useTwinStore, useUser } from '@/store/twinStore';
import { Btn, Panel, Pill, SectionControls, sevTone, SimBadge, statusTone, ToneIcon, toneHex, toneText, type Tone } from '@/ui';
import { Meter, TrendChart } from '@/ui/charts';
import { SubsystemIcon } from '@/ui/icons';
import { SUBSYSTEM_ROUTE } from '../alarms/AlarmsPage';
import EventList from '../alarms/EventList';
import { DepartmentImpact } from '../electrical/ElectricalPage';
import BuildingSection from './BuildingSection';
import Spark from './Spark';
import { SYSTEM_TILES } from './systems';

/** Colour only when something needs attention; otherwise the reading stays neutral. */
const alert = (t: Tone) => (t === 'warn' || t === 'crit' ? toneText[t] : 'text-ink');

function Figure({ label, value, sub, tone = 'off', to }: { label: string; value: string; sub?: string; tone?: Tone; to?: string }) {
  const body = (
    <>
      <span className="block text-[12.5px] text-mute">{label}</span>
      <span className={`block whitespace-nowrap font-display text-[24px] font-semibold leading-tight tnum ${alert(tone)}`}>{value}</span>
      {sub && <span className="block truncate text-[12.5px] text-mute">{sub}</span>}
    </>
  );
  return to ? (
    <Link to={to} className="min-w-0 px-4 py-2.5 hover:bg-panel-2">
      {body}
    </Link>
  ) : (
    <div className="min-w-0 px-4 py-2.5">{body}</div>
  );
}

/** One strip that answers: is the building all right, what is wrong, and what is it using? */
function StatusStrip({ status, active }: { status: Status; active: Alarm[] }) {
  const { twin } = useTwin();
  const e = twin.elec.s;
  const hv = getModel<HvacModel>(twin.subsystems, 'hvac').s;
  const crit = active.filter((a) => a.severity === 'critical').length;
  const warn = active.filter((a) => a.severity === 'warning').length;
  const unacked = active.filter((a) => a.state === 'active' && a.severity !== 'info').length;
  const manual = [...twin.ctl.outputs.values()].filter((o) => o.mode === 'manual').length;
  const tone = statusTone[status];
  const top = active[0];
  const bad = tone === 'warn' || tone === 'crit';
  return (
    <section aria-label="Building status" className="grid overflow-hidden rounded-md border border-line bg-panel lg:grid-cols-[minmax(270px,1.3fr)_minmax(0,4fr)]">
      <div className="flex items-center gap-3 border-b border-line px-4 py-3 lg:border-b-0 lg:border-r" style={bad ? { background: `color-mix(in srgb, ${toneHex[tone]} 16%, var(--panel))` } : undefined}>
        <span className={bad ? toneText[tone] : 'text-mute'}>
          <ToneIcon tone={tone} size={30} />
        </span>
        <div className="min-w-0">
          <div className={`font-display text-[26px] font-semibold leading-none ${alert(tone)}`}>{status === 'normal' ? 'Building normal' : status === 'critical' ? 'Critical alarm' : status === 'warning' ? 'Warning' : STATUS_LABEL[status]}</div>
          <div className="mt-1 truncate text-[13px] text-mute" title={top?.title}>
            {bad && top ? `${top.assetId}: ${top.title}` : 'Every system is within its limits'}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 divide-line sm:grid-cols-3 xl:grid-cols-6 xl:divide-x">
        <Figure to="/alarms" label="Critical alarms" value={String(crit)} sub={`${warn} warning${warn === 1 ? '' : 's'}`} tone={crit ? 'crit' : 'off'} />
        <Figure to="/alarms" label="Not acknowledged" value={String(unacked)} sub={`${active.length} open in total`} tone={unacked ? 'warn' : 'off'} />
        <Figure to="/electrical" label="Power source" value={e.grid ? 'Grid' : e.genKw > 1 ? 'Generators' : 'UPS only'} sub={`${fmtNum(e.grid ? e.gridKw : e.genKw)} kW`} tone={e.grid ? 'off' : e.genKw > 1 ? 'warn' : 'crit'} />
        <Figure to="/hvac" label="Cooling load" value={`${fmtNum(hv.loadKw)} kW`} sub={`${hv.chillers.filter((c) => c.running).length} of ${hv.chillers.length} chillers on`} />
        <Figure label="Outside air" value={`${fmtNum(hv.ambientC, 1)} °C`} sub={`${fmtNum(hv.ambientRh)}% humidity`} />
        <Figure to="/hvac?view=points" label="Outputs in manual" value={String(manual)} sub={manual ? 'check before you leave' : 'all in auto'} tone={manual ? 'warn' : 'off'} />
      </div>
    </section>
  );
}

function SystemTiles({ active }: { active: Alarm[] }) {
  const { twin, v } = useTwin();
  const sums = useMemo(() => {
    void v;
    return allSummaries(twin);
  }, [twin, v]);
  return (
    <Panel title="Systems" right="reading and last 30 minutes">
      <ul className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 xl:grid-cols-5">
        {SYSTEM_TILES.map((s) => {
          const st = worst(sums.filter((x) => x.route === s.route).map((x) => x.status));
          const tone = statusTone[st];
          const bad = tone === 'warn' || tone === 'crit';
          const n = active.filter((a) => SUBSYSTEM_ROUTE[a.subsystem] === s.route && a.severity !== 'info').length;
          const p = twin.tel.points.get(s.point);
          const val = twin.tel.num(s.point);
          const Icon = NAV_ICON[s.route];
          return (
            <li key={s.route} className="min-w-0">
              <Link to={s.route} className="block h-full rounded-md border bg-panel-2 px-3 py-2.5 hover:border-acc" style={{ borderColor: bad ? toneHex[tone] : 'var(--line)' }}>
                <div className="flex items-center gap-2">
                  {Icon && <Icon size={16} className="shrink-0 text-mute" aria-hidden />}
                  <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
                  <span className={`flex items-center gap-1 text-[12.5px] ${bad ? toneText[tone] : 'text-mute'}`}>
                    {bad && <ToneIcon tone={tone} size={13} />}
                    {n ? `${n} alarm${n === 1 ? '' : 's'}` : STATUS_LABEL[st]}
                  </span>
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-2">
                  <span className="truncate text-[12.5px] text-mute">{s.label}</span>
                  <span className="whitespace-nowrap font-mono text-[17px] font-semibold tnum">
                    {Number.isFinite(val) ? fmtNum(val, p?.decimals ?? 0) : '–'} <span className="text-[12px] font-normal text-mute">{p?.unit}</span>
                  </span>
                </div>
                <Spark data={twin.tel.trends.get(s.point) ?? []} tone={bad ? toneHex[tone] : undefined} />
                <div className="mt-1 truncate text-[12.5px] text-mute">{s.sub(twin)}</div>
              </Link>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function AlarmList({ active, max }: { active: Alarm[]; max: number }) {
  const tz = useTwinStore((s) => s.tz);
  const run = useTwinStore((s) => s.run);
  const ack = can(useUser().role, 'alarm.ack');
  return (
    <Panel title="Active alarms" right={<Link to="/alarms" className="text-acc">{active.length > max ? `All ${active.length} alarms` : 'Alarm list'}</Link>} pad={false}>
      {active.length === 0 ? (
        <p className="p-3 text-[13px] text-mute">No active alarms.</p>
      ) : (
        <ul className="text-[13px]">
          {active.slice(0, max).map((a) => (
            <li key={a.id} className="flex items-start gap-2 border-b border-line px-3 py-2 last:border-0">
              <span className={`mt-0.5 ${a.severity === 'info' ? 'text-mute' : toneText[sevTone[a.severity]]}`}>
                <ToneIcon tone={sevTone[a.severity]} size={16} />
                <span className="sr-only">{a.severity}</span>
              </span>
              <Link to={`${SUBSYSTEM_ROUTE[a.subsystem]}?asset=${a.assetId}`} className="min-w-0 flex-1 leading-snug hover:underline">
                {a.title}
                <span className="block text-[12px] text-mute">
                  <span className="font-mono">{a.assetId}</span> · {fmtTime(a.firstAt, tz)}
                </span>
              </Link>
              {a.state === 'active' && a.severity !== 'info' ? (
                <Btn small disabled={!ack} title={ack ? 'Acknowledge this alarm' : 'Your role cannot acknowledge alarms'} onClick={() => run({ type: 'ackAlarm', alarmId: a.id })}>
                  Ack
                </Btn>
              ) : (
                <SubsystemIcon subsystem={a.subsystem} size={12} />
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export default function OverviewPage() {
  const { twin, v } = useTwin();
  const phone = useIsPhone();
  const { total, wards } = useMemo(() => {
    void v;
    return hospitalBedTotals(twin);
  }, [twin, v]);
  const rank = { critical: 0, warning: 1, info: 2 };
  const active = twin.alarms
    .active()
    .slice()
    .sort((a, b) => rank[a.severity] - rank[b.severity] || b.firstT - a.firstT);
  const rs = twin.rs;
  const full = [...wards].sort((a, b) => b.counts.occupancyPct - a.counts.occupancyPct).slice(0, 6);

  const strip = <StatusStrip status={siteStatus(twin)} active={active} />;
  const section = (
    <Panel title="Building section" right="live services · click any part to open it">
      <BuildingSection compact={phone} />
      <p className="mt-2 text-[12.5px] text-mute">Lines move while a service is flowing and turn grey when it stops. A department outlined in blue is on generator, in amber has a warning, and in red has a critical alarm.</p>
    </Panel>
  );
  const alarms = <AlarmList active={active} max={phone ? 4 : 7} />;
  const events = (
    <Panel title="Recent events" right={<Link to="/alarms" className="text-acc">Event history</Link>}>
      <div className={phone ? '' : '[&_ol]:max-h-[230px]'}>
        <EventList events={twin.events} max={phone ? 6 : 20} />
      </div>
    </Panel>
  );
  const energy = (
    <Panel title="Electrical load" right="kW, last 30 min">
      <TrendChart windowS={1800} height={210} series={[{ pointId: 'GRID.kw', label: 'Grid import' }, { pointId: 'ESS-DB.kw', label: 'Essential board', color: '#4fc1c6' }, { pointId: 'CHW-PLANT.kw', label: 'Cooling plant', color: '#ef8a62' }]} unit="kW" />
    </Panel>
  );
  const beds = (
    <Panel title="Beds" right={<Link to="/beds" className="text-acc">Beds & wards</Link>}>
      <p className="mb-2 text-[13.5px]">
        <b className="font-display text-[22px]">{fmtNum(total.occupancyPct)}%</b> occupied, <b>{total.available}</b> of {total.configured} beds available in {WARDS.length} wards. Fullest wards:
      </p>
      <div className="space-y-1">
        {full.map((w) => {
          const ward = wardById.get(w.id)!;
          const pct = w.counts.occupancyPct;
          return <Meter key={w.id} narrowLabel={phone} label={ward.code} value={pct} tone={pct >= ward.critOccupancyPct ? 'crit' : pct >= ward.warnOccupancyPct ? 'warn' : 'off'} right={`${fmtNum(pct)}% · ${w.counts.available} free`} />;
        })}
      </div>
    </Panel>
  );
  const departments = (
    <Panel title="Department power supply" right={<Link to="/electrical" className="text-acc">Electrical</Link>}>
      <DepartmentImpact limit={phone ? 5 : 12} />
    </Panel>
  );
  return (
    <div className="space-y-3">
      <header className="flex items-start sm:items-end justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h1 className="text-[24px] text-ink sm:text-[28px]">{HOSPITAL.name}</h1>
          <p className="mt-0.5 text-[13px] text-mute">Building management overview of a fictional hospital</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <SimBadge />
          <SectionControls compact={phone} />
        </div>
      </header>
      {rs && !rs.complete && (
        <Link to="/simulation" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-sim bg-sim/10 px-3 py-2 text-[13.5px]">
          <span>
            <b className="text-sim">Simulation running:</b> {rs.scenario.name} · {fmtRunClock(twin.t - rs.run.startT)}
            {rs.scenario.gridFailure && ` · Stage ${STAGES.find((x) => x.id === rs.stage)!.n}: ${STAGES.find((x) => x.id === rs.stage)!.label}`}
            {rs.blocked && <Pill tone="crit">blocked: {rs.blocked}</Pill>}
          </span>
          <span className="text-sim underline">{source.clock.playing ? 'Open Simulation Center' : 'Paused, open Simulation Center'}</span>
        </Link>
      )}
      {strip}
      {phone ? (
        <>
          {alarms}
          {section}
          <SystemTiles active={active} />
          {energy}
          {beds}
          {departments}
          {events}
        </>
      ) : (
        <>
          <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,2.4fr)_minmax(320px,1fr)]">
            {section}
            <div className="min-w-0 space-y-3">
              {alarms}
              {events}
            </div>
          </div>
          <SystemTiles active={active} />
          <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            {energy}
            {beds}
          </div>
          {departments}
        </>
      )}
    </div>
  );
}
