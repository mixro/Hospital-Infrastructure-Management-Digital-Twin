import { Download, Printer } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Subsystem } from '@/domain/types';
import type { TwinEngine } from '@/engine/engine';
import { AVAIL_SUBSYSTEMS, type DayRow } from '@/engine/history';
import { addDays, daysBetween } from '@/engine/maintenance';
import { downloadText, fmtNum, fmtTime, humanState, toCsv } from '@/lib/format';
import { assetById } from '@/seed/assets';
import { siteHistory } from '@/seed/history';
import { WARDS } from '@/seed/hospital';
import { useTwin, useTwinStore } from '@/store/twinStore';
import { Bars, Series } from '@/ui/charts';
import { Btn, Empty, Field, inputCls, Kpi, PageHeader, Panel, Pill } from '@/ui';

type Basis = 'synthetic' | 'session' | 'records';
const BASIS_LABEL: Record<Basis, string> = {
  synthetic: 'Synthetic history (generated from the seed, not measured data)',
  session: 'This browser session (live simulated twin)',
  records: 'Synthetic maintenance records',
};

interface Ctx {
  twin: TwinEngine;
  days: DayRow[];
  from: string;
  to: string;
  tz: string;
}
interface Built {
  kpis?: { label: string; value: ReactNode; sub?: string }[];
  chart?: ReactNode;
  columns: string[];
  rows: (string | number)[][];
  note?: string;
}
interface Report {
  id: string;
  title: string;
  basis: Basis;
  build(c: Ctx): Built;
}

const n1 = (v: number) => Math.round(v * 10) / 10;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const avg = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);
const short = (d: string) => d.slice(5);

const REPORTS: Report[] = [
  {
    id: 'occupancy',
    title: 'Bed occupancy by ward',
    basis: 'synthetic',
    build: ({ days }) => {
      const rows = WARDS.map((w) => {
        const occ = days.map((d) => d.wards[w.id]);
        const o = sum(occ.map((x) => x.occupied));
        const op = sum(occ.map((x) => x.operational));
        const daily = occ.map((x) => (x.operational ? (x.occupied / x.operational) * 100 : 0));
        return [w.code, w.name, w.configuredBeds, n1(op ? (o / op) * 100 : 0), n1(Math.max(...daily, 0)), daily.filter((p) => p >= w.critOccupancyPct).length];
      });
      const total = days.map((d) => ({ date: short(d.date), pct: (d.occupied / d.operational) * 100 }));
      return {
        kpis: [
          { label: 'Mean occupancy', value: `${fmtNum(avg(total.map((t) => t.pct)), 1)} %` },
          { label: 'Peak day', value: `${fmtNum(Math.max(...total.map((t) => t.pct), 0), 1)} %` },
          { label: 'Ward-days at critical threshold', value: sum(rows.map((r) => Number(r[5]))) },
        ],
        chart: <Series data={total} keys={[{ key: 'pct', label: 'Hospital occupancy' }]} unit="%" />,
        columns: ['Ward', 'Name', 'Configured beds', 'Mean occupancy %', 'Peak day %', 'Days at critical threshold'],
        rows,
      };
    },
  },
  {
    id: 'availability-beds',
    title: 'Bed availability',
    basis: 'synthetic',
    build: ({ days }) => {
      const data = days.map((d) => ({ date: short(d.date), available: d.available, outOfService: d.operational < 0 ? 0 : WARDS.reduce((n, w) => n + w.configuredBeds, 0) - d.operational }));
      return {
        kpis: [
          { label: 'Mean available beds', value: fmtNum(avg(days.map((d) => d.available)), 0) },
          { label: 'Lowest day', value: fmtNum(Math.min(...days.map((d) => d.available), 0)) },
        ],
        chart: (
          <Series
            data={data}
            keys={[
              { key: 'available', label: 'Available beds' },
              { key: 'outOfService', label: 'Out of service', color: '#e3a32b' },
            ]}
          />
        ),
        columns: ['Date', 'Operational beds', 'Occupied', 'Available'],
        rows: days.map((d) => [d.date, d.operational, d.occupied, d.available]),
      };
    },
  },
  {
    id: 'infra-availability',
    title: 'Infrastructure availability',
    basis: 'synthetic',
    build: ({ days }) => {
      const rows = AVAIL_SUBSYSTEMS.map((s) => {
        const a = days.map((d) => d.availability[s]);
        return [humanState(s), n1(avg(a) * 10) / 10, n1(Math.min(...a, 100)), a.filter((x) => x < 99).length];
      });
      return {
        chart: <Bars data={rows.map((r) => ({ name: String(r[0]), avail: Number(r[1]) }))} keys={[{ key: 'avail', label: 'Mean availability' }]} unit="%" />,
        columns: ['Subsystem', 'Mean availability %', 'Worst day %', 'Days below 99%'],
        rows,
        note: 'Availability is the share of time a subsystem met its service function, from synthetic daily records.',
      };
    },
  },
  {
    id: 'energy',
    title: 'Electrical energy consumption',
    basis: 'synthetic',
    build: ({ days }) => ({
      kpis: [
        { label: 'Total energy', value: `${fmtNum(sum(days.map((d) => d.gridKwh + d.genKwh)) / 1000, 1)} MWh` },
        { label: 'Daily mean', value: `${fmtNum(avg(days.map((d) => d.gridKwh + d.genKwh)))} kWh` },
        { label: 'From generators', value: `${fmtNum(sum(days.map((d) => d.genKwh)))} kWh` },
      ],
      chart: (
        <Bars
          data={days.map((d) => ({ name: short(d.date), grid: Math.round(d.gridKwh), gen: Math.round(d.genKwh) }))}
          stacked
          unit="kWh"
          keys={[
            { key: 'grid', label: 'Grid' },
            { key: 'gen', label: 'Generator', color: '#e3a32b' },
          ]}
        />
      ),
      columns: ['Date', 'Grid kWh', 'Generator kWh', 'Total kWh'],
      rows: days.map((d) => [d.date, Math.round(d.gridKwh), Math.round(d.genKwh), Math.round(d.gridKwh + d.genKwh)]),
    }),
  },
  {
    id: 'generators',
    title: 'Generator runtime and fuel',
    basis: 'synthetic',
    build: ({ days, twin }) => {
      const run = days.filter((d) => d.genRunH > 0);
      return {
        kpis: [
          { label: 'Run hours', value: `${fmtNum(sum(days.map((d) => d.genRunH)), 1)} h` },
          { label: 'Fuel used (est.)', value: `${fmtNum(sum(days.map((d) => d.fuelL)))} L` },
          { label: 'Days with runs', value: run.length },
          { label: 'Fuel in tanks now', value: `${fmtNum(sum(twin.elec.s.gens.map((g) => g.fuelL)))} L`, sub: 'live twin, both sets' },
        ],
        chart: <Bars data={days.map((d) => ({ name: short(d.date), h: n1(d.genRunH) }))} keys={[{ key: 'h', label: 'Run hours' }]} unit="h" />,
        columns: ['Date', 'Run hours', 'Generator kWh', 'Fuel L (est.)', 'Reason'],
        rows: run.map((d) => [d.date, n1(d.genRunH), Math.round(d.genKwh), Math.round(d.fuelL), d.event && /generator|outage/i.test(d.event) ? d.event : 'Scheduled test run']),
        note: 'Fuel is estimated from energy using the configured litres per kWh.',
      };
    },
  },
  {
    id: 'ups',
    title: 'UPS battery and load',
    basis: 'synthetic',
    build: ({ days }) => ({
      chart: (
        <Series
          data={days.map((d) => ({ date: short(d.date), soc: d.upsMinSocPct, kw: n1(d.upsAvgKw) }))}
          keys={[
            { key: 'soc', label: 'Lowest state of charge %' },
            { key: 'kw', label: 'Mean critical load kW', color: '#c27cf0' },
          ]}
        />
      ),
      columns: ['Date', 'Lowest SoC %', 'Mean load kW'],
      rows: days.map((d) => [d.date, d.upsMinSocPct, n1(d.upsAvgKw)]),
    }),
  },
  {
    id: 'hvac',
    title: 'HVAC performance',
    basis: 'synthetic',
    build: ({ days }) => ({
      kpis: [
        { label: 'Mean time in band', value: `${fmtNum(avg(days.map((d) => d.hvacInBandPct)), 1)} %` },
        { label: 'Days below 95%', value: days.filter((d) => d.hvacInBandPct < 95).length },
      ],
      chart: <Series data={days.map((d) => ({ date: short(d.date), pct: n1(d.hvacInBandPct) }))} keys={[{ key: 'pct', label: 'Zone-hours within band' }]} unit="%" domain={[80, 100]} />,
      columns: ['Date', 'Zone-hours in band %', 'Event'],
      rows: days.map((d) => [d.date, n1(d.hvacInBandPct), d.event ?? '']),
      note: 'Bands are illustrative placeholders, not clinical or infection-control setpoints.',
    }),
  },
  {
    id: 'water',
    title: 'Water consumption',
    basis: 'synthetic',
    build: ({ days }) => ({
      kpis: [
        { label: 'Total', value: `${fmtNum(sum(days.map((d) => d.waterM3)))} m³` },
        { label: 'Daily mean', value: `${fmtNum(avg(days.map((d) => d.waterM3)))} m³` },
        { label: 'Per occupied bed-day', value: `${fmtNum((sum(days.map((d) => d.waterM3)) * 1000) / Math.max(1, sum(days.map((d) => d.occupied))))} L` },
      ],
      chart: <Bars data={days.map((d) => ({ name: short(d.date), m3: Math.round(d.waterM3) }))} keys={[{ key: 'm3', label: 'Consumption' }]} unit="m³" />,
      columns: ['Date', 'Consumption m³', 'Occupied beds', 'Event'],
      rows: days.map((d) => [d.date, Math.round(d.waterM3), d.occupied, d.event ?? '']),
    }),
  },
  {
    id: 'downtime',
    title: 'Asset downtime',
    basis: 'records',
    build: ({ twin, from, to }) => {
      const ws = twin.maint.workOrders.filter((w) => w.completedDate && w.completedDate >= from && w.completedDate <= to && w.downtimeH > 0);
      const by = new Map<string, { planned: number; unplanned: number; jobs: number }>();
      for (const w of ws) {
        const e = by.get(w.assetId) ?? { planned: 0, unplanned: 0, jobs: 0 };
        if (w.kind === 'preventive') e.planned += w.downtimeH;
        else e.unplanned += w.downtimeH;
        e.jobs++;
        by.set(w.assetId, e);
      }
      const rows = [...by.entries()]
        .sort((a, b) => b[1].planned + b[1].unplanned - (a[1].planned + a[1].unplanned))
        .map(([id, e]) => [id, assetById.get(id)?.name ?? id, humanState(assetById.get(id)?.subsystem ?? ''), n1(e.planned), n1(e.unplanned), n1(e.planned + e.unplanned), e.jobs]);
      return {
        kpis: [
          { label: 'Planned downtime', value: `${fmtNum(sum(rows.map((r) => Number(r[3]))), 1)} h` },
          { label: 'Unplanned downtime', value: `${fmtNum(sum(rows.map((r) => Number(r[4]))), 1)} h` },
        ],
        chart: (
          <Bars
            data={rows.slice(0, 12).map((r) => ({ name: String(r[0]), planned: Number(r[3]), unplanned: Number(r[4]) }))}
            stacked
            unit="h"
            keys={[
              { key: 'planned', label: 'Planned' },
              { key: 'unplanned', label: 'Unplanned', color: '#e5484d' },
            ]}
          />
        ),
        columns: ['Asset', 'Name', 'Subsystem', 'Planned h', 'Unplanned h', 'Total h', 'Jobs'],
        rows,
      };
    },
  },
  {
    id: 'maintenance',
    title: 'Maintenance completion',
    basis: 'records',
    build: ({ twin, from, to }) => {
      const m = twin.maint;
      const due = m.workOrders.filter((w) => w.kind === 'preventive' && w.plannedDate >= from && w.plannedDate <= to && w.plannedDate <= m.today);
      const done = due.filter((w) => w.completedDate);
      const onTime = done.filter((w) => w.completedDate! <= addDays(w.plannedDate, 2));
      const weeks = new Map<string, { due: number; done: number }>();
      for (const w of due) {
        const wk = addDays(w.plannedDate, -((new Date(`${w.plannedDate}T00:00:00Z`).getUTCDay() + 6) % 7));
        const e = weeks.get(wk) ?? { due: 0, done: 0 };
        e.due++;
        if (w.completedDate) e.done++;
        weeks.set(wk, e);
      }
      const rows = [...weeks.entries()].sort().map(([wk, e]) => [wk, e.due, e.done, n1(e.due ? (e.done / e.due) * 100 : 0)]);
      return {
        kpis: [
          { label: 'Preventive tasks due', value: due.length },
          { label: 'Completed', value: `${fmtNum(due.length ? (done.length / due.length) * 100 : 0, 1)} %` },
          { label: 'On time (±2 days)', value: `${fmtNum(done.length ? (onTime.length / done.length) * 100 : 0, 1)} %` },
          { label: 'Corrective jobs raised', value: m.workOrders.filter((w) => w.kind === 'corrective' && w.plannedDate >= from && w.plannedDate <= to).length },
        ],
        chart: (
          <Bars
            data={rows.map((r) => ({ name: short(String(r[0])), due: Number(r[1]), done: Number(r[2]) }))}
            unit="tasks"
            keys={[
              { key: 'due', label: 'Due' },
              { key: 'done', label: 'Completed', color: '#3fbf7f' },
            ]}
          />
        ),
        columns: ['Week starting', 'Due', 'Completed', 'Completion %'],
        rows,
      };
    },
  },
  {
    id: 'alarms',
    title: 'Alarm frequency and response',
    basis: 'synthetic',
    build: ({ days, twin }) => {
      const live = twin.alarms.list;
      const acked = live.filter((a) => a.ackAt);
      const ackMin = acked.length ? avg(acked.map((a) => (Date.parse(a.ackAt!) - Date.parse(a.firstAt)) / 60000)) : null;
      const bySub = (['electrical', 'hvac', 'medical_gas', 'water', 'lifts', 'fire', 'security', 'cold', 'lighting', 'energy', 'beds'] as Subsystem[]).map((s) => ({ name: humanState(s), n: live.filter((a) => a.subsystem === s).length }));
      return {
        kpis: [
          { label: 'Alarms (history)', value: sum(days.map((d) => d.alarms.critical + d.alarms.warning + d.alarms.info)), sub: `${sum(days.map((d) => d.alarms.critical))} critical` },
          { label: 'Mean time to acknowledge', value: `${fmtNum(avg(days.map((d) => d.ackMin)), 1)} min`, sub: 'history' },
          { label: 'Alarms this session', value: live.length, sub: `${acked.length} acknowledged` },
          { label: 'Session time to acknowledge', value: ackMin === null ? '–' : `${fmtNum(ackMin, 1)} min`, sub: 'simulated clock' },
        ],
        chart: (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <Bars
              data={days.map((d) => ({ name: short(d.date), c: d.alarms.critical, w: d.alarms.warning, i: d.alarms.info }))}
              stacked
              keys={[
                { key: 'c', label: 'Critical', color: '#e5484d' },
                { key: 'w', label: 'Warning', color: '#e3a32b' },
                { key: 'i', label: 'Info', color: '#5b9dff' },
              ]}
            />
            <Bars data={bySub} keys={[{ key: 'n', label: 'This session by subsystem' }]} />
          </div>
        ),
        columns: ['Date', 'Critical', 'Warning', 'Info', 'Mean ack min', 'Event'],
        rows: days.map((d) => [d.date, d.alarms.critical, d.alarms.warning, d.alarms.info, n1(d.ackMin), d.event ?? '']),
      };
    },
  },
  {
    id: 'simulations',
    title: 'Simulation outcomes',
    basis: 'session',
    build: ({ twin, tz }) => {
      const runs = twin.runs;
      return {
        kpis: [
          { label: 'Runs this session', value: runs.length },
          { label: 'Completed', value: runs.filter((r) => r.outcome?.completed).length },
          { label: 'With critical load loss', value: runs.filter((r) => (r.outcome?.criticalLossS ?? 0) > 0).length },
        ],
        columns: ['Run', 'Scenario', 'Mode', 'Started', 'Duration s', 'Essential restored after s', 'Critical loss s', 'Max gen load %', 'Departments affected', 'Loads shed', 'Alarms', 'Summary'],
        rows: runs.map((r) => [
          r.id,
          r.scenarioName,
          r.mode,
          fmtTime(r.startedAt, tz, true),
          r.outcome ? Math.round(r.outcome.durationS) : 'running',
          r.outcome?.essentialRestoredAfterS !== undefined ? n1(r.outcome.essentialRestoredAfterS) : '',
          r.outcome ? n1(r.outcome.criticalLossS) : '',
          r.outcome ? Math.round(r.outcome.maxGenLoadPct) : '',
          r.outcome?.departmentsAffected.length ?? '',
          r.outcome?.loadsShed.length ?? '',
          r.outcome?.alarmsRaised ?? '',
          r.outcome?.summary ?? '',
        ]),
        note: runs.length ? undefined : 'No runs yet. Start a scenario in the Simulation Center; its outcome is recorded here when it ends.',
      };
    },
  },
];

export default function ReportsPage() {
  const { twin, v } = useTwin();
  const tz = useTwinStore((s) => s.tz);
  const [p, setP] = useSearchParams();
  const all = siteHistory(twin.epochMs);
  const first = all[0].date;
  const last = all[all.length - 1].date;
  const id = p.get('r') ?? 'occupancy';
  const from = p.get('from') ?? addDays(last, -29);
  const to = p.get('to') ?? last;
  const set = (k: Record<string, string>) => {
    const q = new URLSearchParams(p);
    for (const [a, b] of Object.entries(k)) q.set(a, b);
    setP(q, { replace: true });
  };
  const report = REPORTS.find((r) => r.id === id) ?? REPORTS[0];
  const days = all.filter((d) => d.date >= from && d.date <= to);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const built = useMemo(() => report.build({ twin, days, from, to, tz }), [report, from, to, tz, twin, v]);
  const exportCsv = () =>
    downloadText(`${report.id}_${from}_${to}.csv`, toCsv([[`# ${report.title}`], [`# Basis: ${BASIS_LABEL[report.basis]}`], [`# Range: ${from} to ${to}`], built.columns, ...built.rows]));
  const rangeApplies = report.basis !== 'session';
  return (
    <div className="space-y-3">
      <PageHeader
        title="Reports & analytics"
        sub="Filterable reports with CSV export and a printable layout. Each report states whether it comes from synthetic history, synthetic records or this session's simulated twin."
      />
      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[240px_minmax(0,1fr)]">
        <nav className="no-print rounded-md border border-line bg-panel p-1.5" aria-label="Reports">
          {REPORTS.map((r) => (
            <button
              key={r.id}
              onClick={() => set({ r: r.id })}
              aria-current={r.id === report.id ? 'page' : undefined}
              className={`block w-full rounded px-2 py-1.5 text-left text-[13.5px] ${r.id === report.id ? 'bg-acc/15 text-ink' : 'text-mute hover:bg-panel-2 hover:text-ink'}`}
            >
              {r.title}
            </button>
          ))}
        </nav>
        <div className="min-w-0 space-y-3">
          <Panel
            title={report.title}
            storeKey="report"
            right={
              <div className="no-print flex flex-wrap gap-1.5">
                <Btn small onClick={exportCsv}>
                  <Download size={14} aria-hidden /> CSV
                </Btn>
                <Btn small onClick={() => window.print()}>
                  <Printer size={14} aria-hidden /> Print
                </Btn>
              </div>
            }
          >
            <div className="flex flex-wrap items-end gap-3">
              <Pill tone={report.basis === 'session' ? 'sim' : 'warn'}>{report.basis === 'session' ? 'Simulated session data' : 'Synthetic data'}</Pill>
              <span className="text-[12.5px] text-mute">{BASIS_LABEL[report.basis]}</span>
            </div>
            {rangeApplies && (
              <div className="no-print mt-3 flex flex-wrap items-end gap-2">
                <Field label="From">
                  <input type="date" className={inputCls} min={first} max={to} value={from} onChange={(e) => e.target.value && set({ from: e.target.value })} />
                </Field>
                <Field label="To">
                  <input type="date" className={inputCls} min={from} max={last} value={to} onChange={(e) => e.target.value && set({ to: e.target.value })} />
                </Field>
                {[7, 30, 90].map((n) => (
                  <Btn key={n} small onClick={() => set({ from: addDays(last, -(n - 1)) < first ? first : addDays(last, -(n - 1)), to: last })}>
                    Last {n} days
                  </Btn>
                ))}
              </div>
            )}
            <p className="mt-2 text-[12.5px] text-mute">{rangeApplies ? `${from} to ${to} · ${daysBetween(from, to) + 1} days` : 'All runs in this browser session'}</p>
          </Panel>
          {built.kpis && (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2">
              {built.kpis.map((k) => (
                <Kpi key={k.label} label={k.label} value={k.value} sub={k.sub} />
              ))}
            </div>
          )}
          {built.chart && <Panel title="Chart">{rangeApplies && !days.length ? <Empty>No days in the selected range.</Empty> : built.chart}</Panel>}
          <Panel title="Data" right={`${built.rows.length} rows`} pad={false}>
            {built.note && <p className="border-b border-line px-3 py-2 text-[12.5px] text-mute">{built.note}</p>}
            <div className="max-h-[520px] overflow-auto print:max-h-none">
              <table className="w-full min-w-[640px] text-[13px]">
                <thead className="sticky top-0 bg-panel">
                  <tr className="border-b border-line text-left text-[12px] text-mute">
                    {built.columns.map((c) => (
                      <th key={c} className="px-2 py-1.5 font-medium">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {built.rows.map((r, i) => (
                    <tr key={i} className="border-b border-line">
                      {r.map((c, j) => (
                        <td key={j} className={`px-2 py-1 ${typeof c === 'number' ? 'font-mono tnum' : ''}`}>
                          {typeof c === 'number' ? fmtNum(c, Number.isInteger(c) ? 0 : 1) : c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {!built.rows.length && <Empty>No rows for this selection.</Empty>}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
