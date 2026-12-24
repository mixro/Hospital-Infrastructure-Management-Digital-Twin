import { Download, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { can } from '@/domain/permissions';
import { worst } from '@/domain/status';
import type { Asset, Status, Subsystem, WorkOrder, WorkOrderStatus } from '@/domain/types';
import { addDays, daysBetween, TEAMS } from '@/engine/maintenance';
import type { TwinEngine } from '@/engine/engine';
import { downloadText, fmtNum, fmtTime, humanState, toCsv } from '@/lib/format';
import { ASSETS, assetById } from '@/seed/assets';
import { locationName } from '@/seed/hospital';
import { useTwin, useTwinStore, useUser } from '@/store/twinStore';
import { Bars } from '@/ui/charts';
import { Btn, Empty, Field, inputCls, Kpi, PageHeader, Panel, Pill, SimBadge, statusTone, Tabs, type Tone } from '@/ui';
import AssetDetail from './AssetDetail';

type Tab = 'register' | 'orders' | 'schedules' | 'dashboard';
const SUBS: Subsystem[] = ['electrical', 'hvac', 'medical_gas', 'water', 'lifts', 'fire', 'security', 'cold', 'lighting', 'energy'];
export const WO_TONE: Record<WorkOrderStatus, Tone> = { planned: 'off', in_progress: 'sim', overdue: 'crit', completed: 'ok' };
const WO_LABEL: Record<WorkOrderStatus, string> = { planned: 'planned', in_progress: 'in progress', overdue: 'overdue', completed: 'completed' };
const MAINT_TONE = { overdue: 'crit', in_progress: 'sim', due_soon: 'warn', ok: 'ok', none: 'off' } as const;
const SEV = { critical: 'critical', warning: 'warning', info: 'normal' } as const;

export function assetState(t: TwinEngine, id: string): Status {
  if (t.tel.silenced.has(id)) return 'offline';
  return worst(t.alarms.list.filter((a) => a.assetId === id && a.state !== 'cleared').map((a) => SEV[a.severity]));
}

function lastComms(t: TwinEngine, id: string): string | null {
  let best: string | null = null;
  for (const p of t.tel.pointsOf(id)) {
    const r = t.tel.readings.get(p.id);
    if (r && (!best || r.ts > best)) best = r.ts;
  }
  return best;
}

function WoStatus({ s }: { s: WorkOrderStatus }) {
  return <Pill tone={WO_TONE[s]}>{WO_LABEL[s]}</Pill>;
}

export default function AssetsPage() {
  const { twin } = useTwin();
  const [p, setP] = useSearchParams();
  const tab = (p.get('tab') as Tab) ?? 'register';
  const setTab = (t: Tab) => {
    const q = new URLSearchParams(p);
    q.set('tab', t);
    setP(q, { replace: true });
  };
  const m = twin.maint;
  const wos = m.workOrders;
  const today = m.today;
  const stats = (() => {
    const st = wos.map((w) => m.statusOf(w));
    const in90 = wos.filter((w) => w.completedDate && daysBetween(w.completedDate, today) <= 90);
    return {
      overdue: st.filter((s) => s === 'overdue').length,
      inProgress: st.filter((s) => s === 'in_progress').length,
      dueSoon: wos.filter((w) => w.status === 'planned' && w.plannedDate >= today && daysBetween(today, w.plannedDate) <= 14).length,
      done30: wos.filter((w) => w.completedDate && daysBetween(w.completedDate, today) <= 30).length,
      downtime90: in90.reduce((n, w) => n + w.downtimeH, 0),
      critIssues: ASSETS.filter((a) => a.criticality === 5 && (assetState(twin, a.id) !== 'normal' || m.assetMaintenance(a.id).state === 'overdue')).length,
    };
  })();
  return (
    <div className="space-y-3">
      <PageHeader title="Assets & maintenance" sub="Asset register with live simulated state, plus synthetic maintenance schedules and work orders. Ratings, makes and maintenance records are illustrative, not real equipment data." right={<SimBadge />} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(155px,1fr))] gap-2">
        <Kpi label="Assets" value={ASSETS.length} sub={`${ASSETS.filter((a) => a.criticality === 5).length} life-safety critical`} />
        <Kpi label="Critical assets at risk" value={stats.critIssues} tone={stats.critIssues ? 'crit' : 'ok'} />
        <Kpi label="Overdue work" value={stats.overdue} tone={stats.overdue ? 'crit' : 'ok'} />
        <Kpi label="Due in 14 days" value={stats.dueSoon} tone={stats.dueSoon ? 'warn' : 'ok'} />
        <Kpi label="In progress" value={stats.inProgress} tone="sim" />
        <Kpi label="Completed, 30 days" value={stats.done30} tone="ok" />
        <Kpi label="Downtime, 90 days" value={`${fmtNum(stats.downtime90)} h`} />
      </div>
      <Tabs<Tab>
        label="Assets and maintenance views"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'register', label: 'Asset register', count: ASSETS.length },
          { id: 'orders', label: 'Work orders', count: wos.length },
          { id: 'schedules', label: 'Preventive schedules', count: m.schedules.length },
          { id: 'dashboard', label: 'Maintenance dashboard' },
        ]}
      />
      {tab === 'register' && <Register />}
      {tab === 'orders' && <WorkOrders />}
      {tab === 'schedules' && <Schedules />}
      {tab === 'dashboard' && <Dashboard />}
    </div>
  );
}

function Register() {
  const { twin } = useTwin();
  const tz = useTwinStore((s) => s.tz);
  const [p, setP] = useSearchParams();
  const sel = p.get('asset');
  const [q, setQ] = useState('');
  const [sub, setSub] = useState<Subsystem | ''>('');
  const [minCrit, setMinCrit] = useState(1);
  const [maint, setMaint] = useState('');
  const m = twin.maint;
  const rows = ASSETS.filter((a) => (!sub || a.subsystem === sub) && a.criticality >= minCrit && (!q || `${a.id} ${a.name} ${a.type}`.toLowerCase().includes(q.toLowerCase())) && (!maint || m.assetMaintenance(a.id).state === maint));
  const select = (id: string) => {
    const n = new URLSearchParams(p);
    n.set('asset', id);
    setP(n, { replace: true });
  };
  const exportCsv = () => {
    downloadText(
      `asset-register-${m.today}.csv`,
      toCsv([
        ['asset_id', 'name', 'subsystem', 'type', 'category', 'location', 'criticality', 'state', 'maintenance', 'last_communication_utc', 'data_source'],
        ...rows.map((a) => [a.id, a.name, a.subsystem, a.type, a.category, locationName(a.locationId), a.criticality, assetState(twin, a.id), m.assetMaintenance(a.id).label, lastComms(twin, a.id) ?? '', a.dataSource]),
      ]),
    );
  };
  return (
    <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_400px]">
      <Panel
        title="Asset register"
        pad={false}
        right={
          <Btn small onClick={exportCsv}>
            <Download size={14} aria-hidden /> CSV
          </Btn>
        }
      >
        <div className="flex flex-wrap gap-2 border-b border-line p-2">
          <input className={`${inputCls} min-w-[200px] flex-1`} placeholder="Search ID, name or type" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search assets" />
          <select className={inputCls} value={sub} onChange={(e) => setSub(e.target.value as Subsystem | '')} aria-label="Subsystem">
            <option value="">All subsystems</option>
            {SUBS.map((s) => (
              <option key={s} value={s}>
                {humanState(s)}
              </option>
            ))}
          </select>
          <select className={inputCls} value={minCrit} onChange={(e) => setMinCrit(Number(e.target.value))} aria-label="Minimum criticality">
            <option value={1}>Any criticality</option>
            <option value={4}>Criticality 4+</option>
            <option value={5}>Criticality 5 only</option>
          </select>
          <select className={inputCls} value={maint} onChange={(e) => setMaint(e.target.value)} aria-label="Maintenance state">
            <option value="">Any maintenance state</option>
            <option value="overdue">Overdue</option>
            <option value="in_progress">Work in progress</option>
            <option value="due_soon">Due in 14 days</option>
            <option value="ok">Up to date</option>
          </select>
        </div>
        <div className="max-h-[640px] overflow-auto">
          <table className="w-full min-w-[860px] text-[13px]">
            <thead className="sticky top-0 bg-panel">
              <tr className="border-b border-line text-left text-[12px] text-mute">
                {['ID', 'Name', 'Subsystem', 'Location', 'Crit.', 'State', 'Maintenance', 'Last comms'].map((h) => (
                  <th key={h} className="px-2 py-1.5 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const st = assetState(twin, a.id);
                const mm = m.assetMaintenance(a.id);
                const lc = lastComms(twin, a.id);
                return (
                  <tr key={a.id} className={`cursor-pointer border-b border-line hover:bg-panel-2 ${sel === a.id ? 'bg-panel-2' : ''}`} onClick={() => select(a.id)}>
                    <td className="px-2 py-1.5 font-mono">{a.id}</td>
                    <td className="px-2 py-1.5">{a.name}</td>
                    <td className="px-2 py-1.5 text-mute">{humanState(a.subsystem)}</td>
                    <td className="px-2 py-1.5 text-mute">{locationName(a.locationId)}</td>
                    <td className="px-2 py-1.5 font-mono">{a.criticality}</td>
                    <td className="px-2 py-1.5">
                      <Pill tone={statusTone[st]}>{st}</Pill>
                    </td>
                    <td className="px-2 py-1.5">
                      <Pill tone={MAINT_TONE[mm.state]}>{mm.label}</Pill>
                    </td>
                    <td className="px-2 py-1.5 font-mono text-[12px] text-mute">{lc ? fmtTime(lc, tz) : 'no telemetry'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!rows.length && <Empty>No assets match these filters.</Empty>}
        </div>
      </Panel>
      <div className="space-y-3">
        <Panel title="Selected asset">{sel ? <AssetDetail id={sel} compact /> : <Empty>Select an asset to see its details, telemetry and work orders.</Empty>}</Panel>
        {sel && assetById.get(sel) && <AssetWork asset={assetById.get(sel)!} />}
      </div>
    </div>
  );
}

function AssetWork({ asset }: { asset: Asset }) {
  const { twin } = useTwin();
  const list = twin.maint.workOrders.filter((w) => w.assetId === asset.id);
  const sched = twin.maint.schedules.filter((s) => s.assetId === asset.id);
  return (
    <Panel title="Maintenance for this asset" right={`${list.length} work orders`}>
      {sched.length > 0 && (
        <ul className="mb-2 space-y-0.5 text-[13px]">
          {sched.map((s) => {
            const d = twin.maint.scheduleDue(s);
            return (
              <li key={s.id} className="flex justify-between gap-2">
                <span>{s.task}</span>
                <span className={`font-mono text-[12px] ${d.days < 0 ? 'text-crit' : 'text-mute'}`}>{d.days < 0 ? `${-d.days} d overdue` : `due ${d.due}`}</span>
              </li>
            );
          })}
        </ul>
      )}
      <ul className="space-y-1 text-[13px]">
        {list.slice(0, 6).map((w) => (
          <li key={w.id} className="flex flex-wrap items-center gap-2 border-t border-line pt-1">
            <WoStatus s={twin.maint.statusOf(w)} />
            <span className="min-w-0 flex-1">{w.title}</span>
            <span className="font-mono text-[12px] text-faint">{w.completedDate ?? w.plannedDate}</span>
          </li>
        ))}
      </ul>
      <NewWorkOrder asset={asset} />
    </Panel>
  );
}

function NewWorkOrder({ asset }: { asset: Asset }) {
  const { twin } = useTwin();
  const run = useTwinStore((s) => s.run);
  const user = useUser();
  const allowed = can(user.role, 'maintenance.edit');
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [fault, setFault] = useState('');
  const [priority, setPriority] = useState<WorkOrder['priority']>('medium');
  const [date, setDate] = useState(addDays(twin.maint.today, 1));
  if (!open)
    return (
      <div className="mt-2">
        <Btn small disabled={!allowed} title={allowed ? 'Raise a corrective work order' : 'Your role cannot raise work orders'} onClick={() => setOpen(true)}>
          <Plus size={14} aria-hidden /> Raise work order
        </Btn>
      </div>
    );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const r = run({ type: 'createWorkOrder', wo: { assetId: asset.id, kind: 'corrective', title: title || `Repair: ${fault}`, reportedFault: fault || undefined, priority, team: TEAMS[asset.subsystem as Subsystem] ?? 'Estates helpdesk', plannedDate: date } });
    if (r.ok) {
      setOpen(false);
      setTitle('');
      setFault('');
    }
  };
  return (
    <form onSubmit={submit} className="mt-2 grid grid-cols-1 gap-2 rounded-md border border-line p-2">
      <Field label="Reported fault">
        <input className={inputCls} value={fault} maxLength={120} onChange={(e) => setFault(e.target.value)} placeholder="What was observed" />
      </Field>
      <Field label="Work order title">
        <input className={inputCls} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder={fault ? `Repair: ${fault}` : 'Short description'} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Priority">
          <select className={inputCls} value={priority} onChange={(e) => setPriority(e.target.value as WorkOrder['priority'])}>
            {(['low', 'medium', 'high', 'urgent'] as const).map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="Planned date">
          <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <div className="flex gap-2">
        <Btn type="submit" kind="primary" small disabled={!title.trim() && !fault.trim()}>
          Create
        </Btn>
        <Btn small kind="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Btn>
      </div>
    </form>
  );
}

function WorkOrders() {
  const { twin } = useTwin();
  const run = useTwinStore((s) => s.run);
  const user = useUser();
  const allowed = can(user.role, 'maintenance.edit');
  const m = twin.maint;
  const [status, setStatus] = useState<WorkOrderStatus | 'open' | ''>('open');
  const [kind, setKind] = useState('');
  const [sub, setSub] = useState('');
  const [q, setQ] = useState('');
  const [completing, setCompleting] = useState<string | null>(null);
  const [downtime, setDowntime] = useState('0');
  const [note, setNote] = useState('');
  const rows = m.workOrders.filter((w) => {
    const s = m.statusOf(w);
    const a = assetById.get(w.assetId);
    return (!status || (status === 'open' ? s !== 'completed' : s === status)) && (!kind || w.kind === kind) && (!sub || a?.subsystem === sub) && (!q || `${w.id} ${w.assetId} ${w.title} ${w.team}`.toLowerCase().includes(q.toLowerCase()));
  });
  const exportCsv = () =>
    downloadText(
      `work-orders-${m.today}.csv`,
      toCsv([
        ['work_order', 'asset_id', 'kind', 'title', 'reported_fault', 'priority', 'status', 'team', 'planned', 'completed', 'downtime_h', 'cost_estimate', 'notes'],
        ...rows.map((w) => [w.id, w.assetId, w.kind, w.title, w.reportedFault ?? '', w.priority, m.statusOf(w), w.team, w.plannedDate, w.completedDate ?? '', w.downtimeH, w.costEstimate ?? '', w.notes]),
      ]),
    );
  return (
    <Panel
      title="Work orders"
      pad={false}
      right={
        <Btn small onClick={exportCsv}>
          <Download size={14} aria-hidden /> CSV
        </Btn>
      }
    >
      <div className="flex flex-wrap gap-2 border-b border-line p-2">
        <input className={`${inputCls} min-w-[200px] flex-1`} placeholder="Search work order, asset, title or team" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search work orders" />
        <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as WorkOrderStatus | 'open' | '')} aria-label="Status">
          <option value="open">Open (not completed)</option>
          <option value="">All statuses</option>
          <option value="overdue">Overdue</option>
          <option value="planned">Planned</option>
          <option value="in_progress">In progress</option>
          <option value="completed">Completed</option>
        </select>
        <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">
          <option value="">Preventive and corrective</option>
          <option value="preventive">Preventive</option>
          <option value="corrective">Corrective</option>
        </select>
        <select className={inputCls} value={sub} onChange={(e) => setSub(e.target.value)} aria-label="Subsystem">
          <option value="">All subsystems</option>
          {SUBS.map((s) => (
            <option key={s} value={s}>
              {humanState(s)}
            </option>
          ))}
        </select>
      </div>
      <div className="max-h-[680px] overflow-auto">
        <table className="w-full min-w-[980px] text-[13px]">
          <thead className="sticky top-0 bg-panel">
            <tr className="border-b border-line text-left text-[12px] text-mute">
              {['Work order', 'Asset', 'Kind', 'Title', 'Priority', 'Status', 'Team', 'Planned', 'Completed', 'Downtime', ''].map((h) => (
                <th key={h} className="px-2 py-1.5 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 300).map((w) => {
              const s = m.statusOf(w);
              return (
                <tr key={w.id} className="border-b border-line align-top">
                  <td className="px-2 py-1.5 font-mono">{w.id}</td>
                  <td className="px-2 py-1.5 font-mono">{w.assetId}</td>
                  <td className="px-2 py-1.5 text-mute">{w.kind}</td>
                  <td className="px-2 py-1.5">
                    {w.title}
                    {w.notes && <div className="whitespace-pre-line text-[12px] text-faint">{w.notes}</div>}
                    {completing === w.id && (
                      <form
                        className="mt-1 flex flex-wrap items-end gap-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (run({ type: 'advanceWorkOrder', workOrderId: w.id, to: 'completed', downtimeH: Number(downtime) || 0, note }).ok) setCompleting(null);
                        }}
                      >
                        <Field label="Downtime (h)">
                          <input type="number" min={0} step={0.5} className={`${inputCls} w-24`} value={downtime} onChange={(e) => setDowntime(e.target.value)} />
                        </Field>
                        <Field label="Completion note">
                          <input className={`${inputCls} w-56`} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
                        </Field>
                        <Btn type="submit" small kind="primary">
                          Complete
                        </Btn>
                        <Btn small kind="ghost" onClick={() => setCompleting(null)}>
                          Cancel
                        </Btn>
                      </form>
                    )}
                  </td>
                  <td className="px-2 py-1.5">{w.priority}</td>
                  <td className="px-2 py-1.5">
                    <WoStatus s={s} />
                  </td>
                  <td className="px-2 py-1.5 text-mute">{w.team}</td>
                  <td className="px-2 py-1.5 font-mono text-[12px]">{w.plannedDate}</td>
                  <td className="px-2 py-1.5 font-mono text-[12px]">{w.completedDate ?? '–'}</td>
                  <td className="px-2 py-1.5 font-mono text-[12px]">{w.downtimeH ? `${w.downtimeH} h` : '–'}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">
                    {s !== 'completed' && (
                      <div className="flex gap-1">
                        {w.status === 'planned' && (
                          <Btn small disabled={!allowed} title={allowed ? 'Start work' : 'Your role cannot change work orders'} onClick={() => run({ type: 'advanceWorkOrder', workOrderId: w.id, to: 'in_progress' })}>
                            Start
                          </Btn>
                        )}
                        <Btn
                          small
                          disabled={!allowed}
                          title={allowed ? 'Complete work' : 'Your role cannot change work orders'}
                          onClick={() => {
                            setCompleting(w.id);
                            setDowntime('0');
                            setNote('');
                          }}
                        >
                          Complete
                        </Btn>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <Empty>No work orders match these filters.</Empty>}
        {rows.length > 300 && <p className="p-2 text-[12px] text-mute">Showing 300 of {rows.length}. Narrow the filters or export CSV for all.</p>}
      </div>
    </Panel>
  );
}

function Schedules() {
  const { twin } = useTwin();
  const m = twin.maint;
  const rows = [...m.schedules].map((s) => ({ s, d: m.scheduleDue(s) })).sort((a, b) => a.d.days - b.d.days);
  return (
    <Panel title="Preventive maintenance schedules" right="intervals are illustrative" pad={false}>
      <div className="max-h-[680px] overflow-auto">
        <table className="w-full min-w-[820px] text-[13px]">
          <thead className="sticky top-0 bg-panel">
            <tr className="border-b border-line text-left text-[12px] text-mute">
              {['Schedule', 'Asset', 'Task', 'Every', 'Last done', 'Next due', 'Status', 'Team'].map((h) => (
                <th key={h} className="px-2 py-1.5 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ s, d }) => (
              <tr key={s.id} className="border-b border-line">
                <td className="px-2 py-1.5 font-mono">{s.id}</td>
                <td className="px-2 py-1.5 font-mono">{s.assetId}</td>
                <td className="px-2 py-1.5">{s.task}</td>
                <td className="px-2 py-1.5 text-mute">{s.intervalDays} d</td>
                <td className="px-2 py-1.5 font-mono text-[12px]">{s.lastDone}</td>
                <td className="px-2 py-1.5 font-mono text-[12px]">{d.due}</td>
                <td className="px-2 py-1.5">{d.days < 0 ? <Pill tone="crit">{-d.days} d overdue</Pill> : d.days <= 14 ? <Pill tone="warn">due in {d.days} d</Pill> : <Pill tone="ok">in {d.days} d</Pill>}</td>
                <td className="px-2 py-1.5 text-mute">{s.team}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function Dashboard() {
  const { twin } = useTwin();
  const m = twin.maint;
  const today = m.today;
  const overdue = m.workOrders.filter((w) => m.statusOf(w) === 'overdue');
  const upcoming = m.workOrders.filter((w) => w.status === 'planned' && w.plannedDate >= today && daysBetween(today, w.plannedDate) <= 14).sort((a, b) => (a.plannedDate < b.plannedDate ? -1 : 1));
  const corr = m.workOrders.filter((w) => w.kind === 'corrective' && daysBetween(w.plannedDate, today) <= 180);
  const byAssetFault = new Map<string, { assetId: string; fault: string; n: number; last: string }>();
  for (const w of corr) {
    const k = `${w.assetId}|${w.reportedFault}`;
    const e = byAssetFault.get(k) ?? { assetId: w.assetId, fault: w.reportedFault ?? w.title, n: 0, last: w.plannedDate };
    e.n++;
    if (w.plannedDate > e.last) e.last = w.plannedDate;
    byAssetFault.set(k, e);
  }
  const recurring = [...byAssetFault.values()].filter((e) => e.n >= 2).sort((a, b) => b.n - a.n);
  const downtime = SUBS.map((s) => {
    const ws = m.workOrders.filter((w) => w.completedDate && daysBetween(w.completedDate, today) <= 90 && assetById.get(w.assetId)?.subsystem === s);
    return { name: humanState(s), preventive: ws.filter((w) => w.kind === 'preventive').reduce((n, w) => n + w.downtimeH, 0), corrective: ws.filter((w) => w.kind === 'corrective').reduce((n, w) => n + w.downtimeH, 0) };
  });
  const topDown = [...ASSETS]
    .map((a) => ({ a, h: m.workOrders.filter((w) => w.assetId === a.id && w.completedDate && daysBetween(w.completedDate, today) <= 90).reduce((n, w) => n + w.downtimeH, 0) }))
    .filter((x) => x.h > 0)
    .sort((a, b) => b.h - a.h)
    .slice(0, 8);
  const List = ({ list, empty }: { list: WorkOrder[]; empty: string }) =>
    list.length ? (
      <ul className="space-y-1 text-[13px]">
        {list.slice(0, 10).map((w) => (
          <li key={w.id} className="flex flex-wrap items-center gap-2 border-b border-line pb-1 last:border-0">
            <WoStatus s={m.statusOf(w)} />
            <span className="font-mono text-[12px]">{w.assetId}</span>
            <span className="min-w-0 flex-1">{w.title}</span>
            <span className="font-mono text-[12px] text-mute">{w.plannedDate}</span>
          </li>
        ))}
        {list.length > 10 && <li className="text-[12px] text-mute">+{list.length - 10} more in Work orders</li>}
      </ul>
    ) : (
      <Empty>{empty}</Empty>
    );
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      <Panel title="Overdue" right={`${overdue.length}`}>
        <List list={overdue} empty="Nothing overdue." />
      </Panel>
      <Panel title="Upcoming, next 14 days" right={`${upcoming.length}`}>
        <List list={upcoming} empty="Nothing due in the next 14 days." />
      </Panel>
      <Panel title="Downtime by subsystem" right="hours, last 90 days">
        <Bars
          data={downtime}
          stacked
          unit="h"
          keys={[
            { key: 'preventive', label: 'Planned (preventive)' },
            { key: 'corrective', label: 'Unplanned (corrective)', color: '#e5484d' },
          ]}
        />
      </Panel>
      <Panel title="Recurring faults" right="2+ corrective jobs, 180 days">
        {recurring.length ? (
          <ul className="space-y-1 text-[13px]">
            {recurring.map((r) => (
              <li key={r.assetId + r.fault} className="flex flex-wrap items-center gap-2 border-b border-line pb-1 last:border-0">
                <Pill tone="warn">{r.n}×</Pill>
                <span className="font-mono text-[12px]">{r.assetId}</span>
                <span className="min-w-0 flex-1">{r.fault}</span>
                <span className="font-mono text-[12px] text-mute">last {r.last}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No recurring faults.</Empty>
        )}
      </Panel>
      <Panel title="Most downtime by asset" right="hours, last 90 days">
        <ul className="space-y-1 text-[13px]">
          {topDown.map(({ a, h }) => (
            <li key={a.id} className="flex justify-between gap-2">
              <span>
                <b className="font-mono text-[12px]">{a.id}</b> {a.name}
              </span>
              <span className="font-mono">{fmtNum(h, 1)} h</span>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Critical assets (criticality 5)">
        <ul className="grid grid-cols-1 gap-1 text-[13px] sm:grid-cols-2">
          {ASSETS.filter((a) => a.criticality === 5).map((a) => {
            const st = assetState(twin, a.id);
            const mm = m.assetMaintenance(a.id);
            return (
              <li key={a.id} className="flex items-center gap-2">
                <Pill tone={statusTone[st]}>{st}</Pill>
                <span className="min-w-0 flex-1 truncate font-mono text-[12px]" title={a.name}>
                  {a.id}
                </span>
                {mm.state === 'overdue' && <Pill tone="crit">PM overdue</Pill>}
              </li>
            );
          })}
        </ul>
      </Panel>
    </div>
  );
}
