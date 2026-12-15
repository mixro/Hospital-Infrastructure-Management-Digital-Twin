import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BED_STATUS_LABEL, BED_STATUSES, BED_TRANSITIONS, OOS_REASONS } from '@/domain/beds';
import { can } from '@/domain/permissions';
import type { Bed, BedStatus } from '@/domain/types';
import { hospitalBedTotals } from '@/engine/summary';
import { fmtNum, fmtTime } from '@/lib/format';
import { DEPARTMENTS, deptById, floorById, WARDS, wardById } from '@/seed/hospital';
import { useTwin, useTwinStore, useUser } from '@/store/twinStore';
import { Bars } from '@/ui/charts';
import { Btn, Empty, Field, inputCls, Kpi, PageHeader, Panel, Pill, SimBadge, SourceBadge, type Tone } from '@/ui';

export const BED_TONE: Record<BedStatus, Tone> = { occupied: 'sim', available: 'ok', reserved: 'warn', cleaning: 'off', out_of_service: 'crit' };
const BED_FILL: Record<BedStatus, string> = {
  occupied: 'bg-sim/25 border-sim text-ink',
  available: 'bg-ok/20 border-ok text-ink',
  reserved: 'bg-warn/20 border-warn text-ink',
  cleaning: 'bg-off/20 border-off text-ink',
  out_of_service: 'bg-crit/15 border-crit text-ink',
};
const BED_GLYPH: Record<BedStatus, string> = { occupied: '●', available: '○', reserved: '◐', cleaning: '≈', out_of_service: '✕' };

function BedEditor({ bed, onDone }: { bed: Bed; onDone: () => void }) {
  const run = useTwinStore((s) => s.run);
  const tz = useTwinStore((s) => s.tz);
  const user = useUser();
  const [reason, setReason] = useState(OOS_REASONS[0]);
  const allowed = can(user.role, 'bed.update');
  return (
    <div className="space-y-2 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-mono text-[17px]">{bed.id}</h3>
        <Pill tone={BED_TONE[bed.status]}>{BED_STATUS_LABEL[bed.status]}</Pill>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-mute">
        <dt>Ward</dt>
        <dd className="text-ink">{wardById.get(bed.wardId)?.name}</dd>
        <dt>Status since</dt>
        <dd className="font-mono text-ink">{fmtTime(bed.since, tz, true)}</dd>
        {bed.stayRef && (
          <>
            <dt>Stay reference</dt>
            <dd className="font-mono text-ink">
              {bed.stayRef} <span className="font-sans text-faint">(anonymous, synthetic)</span>
            </dd>
          </>
        )}
        {bed.oosReason && (
          <>
            <dt>Out-of-service reason</dt>
            <dd className="text-ink">{bed.oosReason}</dd>
          </>
        )}
      </dl>
      <p className="text-[12px] text-faint">Operational data only. The prototype holds no patient names, diagnoses or record numbers.</p>
      <div className="border-t border-line pt-2">
        <div className="mb-1 text-mute">Change status {allowed ? '' : '(ward manager or admin only)'}</div>
        {BED_TRANSITIONS[bed.status].includes('out_of_service') && (
          <Field label="Reason if taking out of service">
            <select className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} disabled={!allowed}>
              {OOS_REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </Field>
        )}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {BED_TRANSITIONS[bed.status].map((to) => (
            <Btn
              key={to}
              small
              disabled={!allowed}
              onClick={() => {
                if (run({ type: 'setBedStatus', bedId: bed.id, to, reason: to === 'out_of_service' ? reason : undefined }).ok) onDone();
              }}
            >
              {BED_GLYPH[to]} {BED_STATUS_LABEL[to]}
            </Btn>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function BedsPage() {
  const { twin, v } = useTwin();
  const tz = useTwinStore((s) => s.tz);
  const [params, setParams] = useSearchParams();
  const dept = params.get('dept') ?? '';
  const [wardId, setWardId] = useState(params.get('ward') ?? WARDS.find((w) => !dept || w.departmentId === dept)?.id ?? WARDS[0].id);
  const [bedId, setBedId] = useState<string | null>(null);

  const { total, wards } = useMemo(() => {
    void v;
    return hospitalBedTotals(twin);
  }, [twin, v]);
  const rows = wards.filter((w) => !dept || wardById.get(w.id)!.departmentId === dept);
  const ward = wardById.get(wardId)!;
  const beds = twin.beds.wardBeds(wardId);
  const bed = beds.find((b) => b.id === bedId);

  const byDept = useMemo(() => {
    void v;
    return DEPARTMENTS.map((d) => {
      const ws = wards.filter((w) => wardById.get(w.id)!.departmentId === d.id);
      return { name: d.id, available: ws.reduce((a, w) => a + w.counts.available, 0), occupied: ws.reduce((a, w) => a + w.counts.occupied, 0) };
    }).filter((d) => d.available + d.occupied > 0);
  }, [wards, v]);
  const oos = useMemo(() => {
    void v;
    const m = new Map<string, number>();
    for (const b of twin.beds.beds) if (b.status === 'out_of_service') m.set(b.oosReason ?? 'Unspecified', (m.get(b.oosReason ?? 'Unspecified') ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [twin, v]);

  const lastUpdate = (id: string) => twin.beds.wardBeds(id).reduce((m, b) => (b.since > m ? b.since : m), '');

  return (
    <div className="space-y-3">
      <PageHeader
        title="Beds & ward management"
        sub="Operational capacity, not clinical records. Occupancy = occupied ÷ operational beds, where operational = configured − out of service. A bed counts as available only when its status is Available."
        right={
          <>
            <SimBadge />
            <select className={inputCls} value={dept} onChange={(e) => setParams(e.target.value ? { dept: e.target.value } : {})} aria-label="Filter by department">
              <option value="">All departments</option>
              {DEPARTMENTS.filter((d) => WARDS.some((w) => w.departmentId === d.id)).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </>
        }
      />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2">
        <Kpi label="Configured beds" value={total.configured} sub={`${WARDS.length} wards`} tone="off" source="simulated" />
        <Kpi label="Occupied" value={total.occupied} tone="sim" />
        <Kpi label="Available" value={total.available} tone="ok" />
        <Kpi label="Reserved" value={total.reserved} tone="warn" />
        <Kpi label="Cleaning" value={total.cleaning} tone="off" />
        <Kpi label="Out of service" value={total.outOfService} tone="crit" />
        <Kpi
          label="Occupancy"
          value={`${fmtNum(total.occupancyPct, 1)}%`}
          sub={`${total.occupied} of ${total.operational} operational`}
          tone={total.occupancyPct > 92 ? 'warn' : 'ok'}
          source="calculated"
        />
        <Kpi label="Counts reconcile" value={total.reconciled ? 'Yes' : 'No'} sub="status sum = configured" tone={total.reconciled ? 'ok' : 'crit'} source="calculated" />
      </div>

      <Panel title="Wards" right={`${rows.length} ward${rows.length === 1 ? '' : 's'} · click a ward to see its beds`} pad={false}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] text-mute">
                {['Ward', 'Department', 'Floor · building', 'Configured', 'Operational', 'Occupied', 'Available', 'Reserved', 'Cleaning', 'Out of service', 'Occupancy', 'Last update'].map((h, i) => (
                  <th key={h} className={`px-2 py-1.5 font-medium ${i >= 3 && i <= 10 ? 'text-right' : ''}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ id, counts: c }) => {
                const w = wardById.get(id)!;
                const tone: Tone = c.occupancyPct >= w.critOccupancyPct ? 'crit' : c.occupancyPct >= w.warnOccupancyPct ? 'warn' : 'ok';
                return (
                  <tr key={id} onClick={() => setWardId(id)} className={`cursor-pointer border-b border-line hover:bg-panel-2 ${id === wardId ? 'bg-acc/10' : ''}`}>
                    <td className="px-2 py-1.5">
                      <button className="text-left" onClick={() => setWardId(id)}>
                        <span className="font-medium">{w.name}</span> <span className="font-mono text-[12px] text-mute">{w.code}</span>
                      </button>
                    </td>
                    <td className="px-2 py-1.5">{deptById.get(w.departmentId)?.name}</td>
                    <td className="px-2 py-1.5 text-mute">{floorById.get(w.floorId)?.name} · Block A</td>
                    {[c.configured, c.operational, c.occupied, c.available, c.reserved, c.cleaning, c.outOfService].map((n, i) => (
                      <td key={i} className="px-2 py-1.5 text-right font-mono tnum">
                        {n}
                      </td>
                    ))}
                    <td className="px-2 py-1.5 text-right">
                      <Pill tone={tone}>{fmtNum(c.occupancyPct, 0)}%</Pill>
                      {!c.reconciled && <Pill tone="crit">mismatch</Pill>}
                    </td>
                    <td className="px-2 py-1.5 font-mono text-[12px] text-mute">{lastUpdate(id) ? fmtTime(lastUpdate(id), tz) : '–'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Panel
          title={`${ward.name} · bed layout`}
          storeKey="bed-layout"
          right={
            <span className="flex flex-wrap gap-2">
              {BED_STATUSES.map((s) => (
                <span key={s} className="inline-flex items-center gap-1">
                  <span className={`inline-block h-3 w-3 rounded-sm border ${BED_FILL[s]}`} /> {BED_GLYPH[s]} {BED_STATUS_LABEL[s]}
                </span>
              ))}
            </span>
          }
        >
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(98px,1fr))] gap-1.5" aria-label={`Beds in ${ward.name}`}>
            {beds.map((b) => (
              <li key={b.id}>
                <button
                  onClick={() => setBedId(b.id)}
                  aria-pressed={bedId === b.id}
                  aria-label={`${b.id}: ${BED_STATUS_LABEL[b.status]}`}
                  className={`flex w-full flex-col rounded border px-2 py-1.5 text-left ${BED_FILL[b.status]} ${bedId === b.id ? 'ring-2 ring-acc' : ''}`}
                >
                  <span className="font-mono text-[12px]">{b.id}</span>
                  <span className="text-[11.5px] text-mute">
                    {BED_GLYPH[b.status]} {BED_STATUS_LABEL[b.status]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Bed details">{bed ? <BedEditor bed={bed} onDone={() => undefined} /> : <Empty>Select a bed to see its operational status.</Empty>}</Panel>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Panel title="Occupancy by ward" right="% of operational beds">
          <Bars data={rows.map((w) => ({ name: w.id, occupancy: Math.round(w.counts.occupancyPct) }))} keys={[{ key: 'occupancy', label: 'Occupancy' }]} unit="%" height={260} />
        </Panel>
        <Panel title="Beds by department" right="available vs occupied">
          <Bars
            data={byDept}
            keys={[
              { key: 'occupied', label: 'Occupied', color: '#5b9dff' },
              { key: 'available', label: 'Available', color: '#3fbf7f' },
            ]}
            stacked
            height={260}
          />
        </Panel>
        <Panel title="Occupancy trend, last 14 days" right={<SourceBadge source="simulated" />}>
          <div className="h-[220px]">
            <ResponsiveContainer>
              <LineChart data={[...twin.beds.days.map((d) => ({ date: d.date.slice(5), occ: Number(d.occupancyPct.toFixed(1)) })), { date: 'now', occ: Number(total.occupancyPct.toFixed(1)) }]}>
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis dataKey="date" stroke="var(--faint)" fontSize={11.5} tickLine={false} />
                <YAxis stroke="var(--faint)" fontSize={11.5} tickLine={false} domain={[60, 100]} width={36} unit="%" />
                <Tooltip contentStyle={{ background: 'var(--panel)', border: '1px solid var(--line-2)', fontSize: 12.5 }} />
                <Line dataKey="occ" name="Occupancy %" stroke="#5b9dff" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="Admissions and discharges per day" right={<SourceBadge source="simulated" />}>
          <Bars
            data={twin.beds.days.map((d) => ({ name: d.date.slice(5), admissions: d.admissions, discharges: d.discharges }))}
            keys={[
              { key: 'admissions', label: 'Admissions', color: '#5b9dff' },
              { key: 'discharges', label: 'Discharges', color: '#3fbf7f' },
            ]}
          />
        </Panel>
        <Panel title="Out-of-service reasons">
          {oos.length === 0 ? (
            <Empty>No beds out of service.</Empty>
          ) : (
            <ul className="space-y-1 text-[13px]">
              {oos.map(([r, n]) => (
                <li key={r} className="flex justify-between border-b border-line py-1">
                  <span>{r}</span>
                  <span className="font-mono">{n}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Recent bed status changes">
          {twin.beds.history.length === 0 ? (
            <Empty>No changes yet.</Empty>
          ) : (
            <ul className="max-h-[260px] overflow-auto font-mono text-[12px]">
              {twin.beds.history.slice(0, 60).map((h, i) => (
                <li key={i} className="grid grid-cols-[64px_minmax(0,1fr)_auto] gap-2 border-b border-line py-1">
                  <span className="text-faint">{fmtTime(h.at, tz)}</span>
                  <span>
                    {h.bedId} {BED_STATUS_LABEL[h.from]} → {BED_STATUS_LABEL[h.to]}
                  </span>
                  <SourceBadge source={h.source} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
