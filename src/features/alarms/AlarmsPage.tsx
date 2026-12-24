import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ALARM_HELP } from '@/domain/alarmHelp';
import { can } from '@/domain/permissions';
import type { Alarm, Severity, Subsystem } from '@/domain/types';
import { downloadText, fmtTime, toCsv } from '@/lib/format';
import { deptById, locationName } from '@/seed/hospital';
import { useTwin, useTwinStore, useUser } from '@/store/twinStore';
import { SubsystemIcon } from '@/ui/icons';
import { Btn, Empty, inputCls, Kpi, PageHeader, Panel, Pill, SimBadge, sevTone, SourceBadge, Tabs } from '@/ui';
import EventList from './EventList';

export const SUBSYSTEM_ROUTE: Record<Subsystem, string> = {
  electrical: '/electrical',
  hvac: '/hvac',
  medical_gas: '/medical-gas',
  water: '/water',
  lifts: '/lifts',
  fire: '/fire',
  security: '/security',
  cold: '/cold',
  lighting: '/lighting',
  energy: '/energy',
  beds: '/beds',
};
const SUBS: Subsystem[] = ['electrical', 'hvac', 'medical_gas', 'water', 'lifts', 'fire', 'security', 'cold', 'lighting', 'energy', 'beds'];
const PAGE = 25;

function AlarmRow({ a }: { a: Alarm }) {
  const tz = useTwinStore((s) => s.tz);
  const run = useTwinStore((s) => s.run);
  const user = useUser();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const help = ALARM_HELP[a.code];
  const tone = a.state === 'cleared' ? 'off' : sevTone[a.severity];
  return (
    <>
      <tr className={`border-b border-line align-top ${a.severity === 'critical' && a.state === 'active' ? 'bg-crit/8' : ''}`}>
        <td className="py-2 pr-2">
          <Pill tone={sevTone[a.severity]} live={a.severity === 'critical' && a.state === 'active'}>{a.severity}</Pill>
        </td>
        <td className="py-2 pr-2">
          <div className="flex items-start gap-2">
          <SubsystemIcon subsystem={a.subsystem} size={14} />
          <div className="min-w-0">
          <div className="font-medium">{a.title}</div>
          <div className="text-[12px] text-mute">
            <Link to={`${SUBSYSTEM_ROUTE[a.subsystem]}?asset=${a.assetId}`} className="font-mono text-acc">
              {a.assetId}
            </Link>{' '}
            · {a.code} · {locationName(a.locationId)}
          </div>
          {a.affectedDepartmentIds.length > 0 && (
            <div className="text-[12px] text-mute">Affects: {a.affectedDepartmentIds.map((d) => deptById.get(d)?.name ?? d).join(', ')}</div>
          )}
          </div>
          </div>
        </td>
        <td className="py-2 pr-2">
          <Pill tone={tone} icon={false}>
            {a.state}
          </Pill>
          {a.ackBy && <div className="mt-0.5 text-[11.5px] text-mute">by {a.ackBy}</div>}
        </td>
        <td className="whitespace-nowrap py-2 pr-2 font-mono text-[12px] text-mute">
          {fmtTime(a.firstAt, tz)}
          {a.occurrences > 1 && <div className="text-faint">last {fmtTime(a.lastAt, tz)}</div>}
          {a.clearedAt && <div className="text-faint">cleared {fmtTime(a.clearedAt, tz)}</div>}
        </td>
        <td className="py-2 pr-2">
          <SourceBadge source={a.source} />
          {a.runId && <div className="font-mono text-[11px] text-sim">{a.runId}</div>}
        </td>
        <td className="py-2 text-right">
          <div className="flex flex-wrap justify-end gap-1">
            {a.state === 'active' && (
              <Btn small kind="primary" disabled={!can(user.role, 'alarm.ack')} title={can(user.role, 'alarm.ack') ? 'Acknowledge' : 'Your role cannot acknowledge alarms'} onClick={() => run({ type: 'ackAlarm', alarmId: a.id })}>
                Acknowledge
              </Btn>
            )}
            <Btn small onClick={() => setOpen((o) => !o)}>
              {open ? 'Hide' : `What to check${a.comments.length ? ` (${a.comments.length})` : ''}`}
            </Btn>
          </div>
        </td>
      </tr>
      {open && (
        <tr className="border-b border-line">
          <td colSpan={6} className="bg-panel-2 px-3 py-2">
            {help && (
              <div className="mb-2 max-w-[80ch] text-[13.5px]">
                <p>{help.means}</p>
                <ol className="mt-1 list-decimal pl-5 text-mute">
                  {help.check.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ol>
              </div>
            )}
            {a.description && <p className="mb-1 text-[12.5px] text-mute">{a.description}</p>}
            {a.comments.map((c, i) => (
              <p key={i} className="text-[12.5px]">
                <span className="font-mono text-faint">{fmtTime(c.at, tz)}</span> <b>{c.by}:</b> {c.text}
              </p>
            ))}
            <form
              className="mt-2 flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (run({ type: 'commentAlarm', alarmId: a.id, text }).ok) setText('');
              }}
            >
              <input className={`${inputCls} min-w-0 flex-1`} value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder="Add an operator comment" aria-label="Operator comment" disabled={!can(user.role, 'alarm.comment')} />
              <Btn type="submit" small disabled={!can(user.role, 'alarm.comment') || !text.trim()}>
                Add comment
              </Btn>
            </form>
          </td>
        </tr>
      )}
    </>
  );
}

export default function AlarmsPage() {
  const { twin, v } = useTwin();
  const [sub, setSub] = useState<Subsystem | ''>('');
  const [sev, setSev] = useState<Severity | ''>('');
  const [state, setState] = useState<'open' | 'all' | 'active' | 'acknowledged' | 'cleared'>('open');
  const [dept, setDept] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const [tab, setTab] = useState<'alarms' | 'events'>('alarms');

  const list = useMemo(() => {
    void v;
    const rank = { critical: 0, warning: 1, info: 2 };
    return twin.alarms.list
      .filter((a) => !sub || a.subsystem === sub)
      .filter((a) => !sev || a.severity === sev)
      .filter((a) => (state === 'all' ? true : state === 'open' ? a.state !== 'cleared' : a.state === state))
      .filter((a) => !dept || a.affectedDepartmentIds.includes(dept) || a.locationId === dept)
      .filter((a) => !q || `${a.assetId} ${a.title} ${a.code}`.toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => (a.state === 'cleared') !== (b.state === 'cleared') ? (a.state === 'cleared' ? 1 : -1) : rank[a.severity] - rank[b.severity] || b.firstT - a.firstT);
  }, [twin, v, sub, sev, state, dept, q]);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const active = twin.alarms.active();
  const count = (x: Severity) => active.filter((a) => a.severity === x).length;

  const exportCsv = () =>
    downloadText(
      'alarms-simulated.csv',
      toCsv([
        ['id', 'severity', 'state', 'asset', 'code', 'title', 'subsystem', 'first (UTC)', 'last (UTC)', 'cleared (UTC)', 'ack by', 'source', 'run'],
        ...list.map((a) => [a.id, a.severity, a.state, a.assetId, a.code, a.title, a.subsystem, a.firstAt, a.lastAt, a.clearedAt, a.ackBy, a.source, a.runId]),
      ]),
    );

  return (
    <div className="space-y-3">
      <PageHeader
        title="Alarms & events"
        sub="Every system reports here. Open an alarm to see what it means and what to check first."
        right={
          <>
            <SimBadge />
            <Pill tone={active.some((a) => a.severity === 'critical') ? 'crit' : active.length ? 'warn' : 'ok'}>{active.length} open</Pill>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Kpi label="Critical" value={count('critical')} sub="act now" tone={count('critical') ? 'crit' : 'off'} />
        <Kpi label="Warning" value={count('warning')} sub="act this shift" tone={count('warning') ? 'warn' : 'off'} />
        <Kpi label="Not acknowledged" value={active.filter((a) => a.state === 'active' && a.severity !== 'info').length} sub="nobody has taken these yet" />
        <Kpi label="Cleared" value={twin.alarms.list.filter((a) => a.state === 'cleared').length} sub="since the app opened" />
      </div>
      <Tabs
        label="Alarm views"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'alarms', label: 'Alarms', count: active.length },
          { id: 'events', label: 'Event history' },
        ]}
      />
      {tab === 'alarms' ? (
        <Panel
          title="Alarm list"
          right={
            <Btn small onClick={exportCsv}>
              Export CSV
            </Btn>
          }
        >
          <div className="mb-3 flex flex-wrap gap-2">
            <select className={inputCls} value={sub} onChange={(e) => setSub(e.target.value as Subsystem | '')} aria-label="Subsystem">
              <option value="">All subsystems</option>
              {SUBS.map((s) => (
                <option key={s} value={s}>
                  {s.replace('_', ' ')}
                </option>
              ))}
            </select>
            <select className={inputCls} value={sev} onChange={(e) => setSev(e.target.value as Severity | '')} aria-label="Severity">
              <option value="">All severities</option>
              <option value="critical">Critical</option>
              <option value="warning">Warning</option>
              <option value="info">Informational</option>
            </select>
            <select className={inputCls} value={state} onChange={(e) => setState(e.target.value as typeof state)} aria-label="State">
              <option value="open">Open (active + acknowledged)</option>
              <option value="active">Active</option>
              <option value="acknowledged">Acknowledged</option>
              <option value="cleared">Cleared</option>
              <option value="all">All states</option>
            </select>
            <select className={inputCls} value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Location or department">
              <option value="">All locations</option>
              {[...deptById.values()].map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <input className={`${inputCls} min-w-0 flex-1`} placeholder="Search asset, code or title" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search alarms" />
          </div>
          {list.length === 0 ? (
            <Empty>No alarms match these filters.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[12px] text-mute">
                    <th className="py-1.5 font-medium">Severity</th>
                    <th className="py-1.5 font-medium">Alarm</th>
                    <th className="py-1.5 font-medium">State</th>
                    <th className="py-1.5 font-medium">First seen</th>
                    <th className="py-1.5 font-medium">Source</th>
                    <th className="py-1.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {list.slice(cur * PAGE, cur * PAGE + PAGE).map((a) => (
                    <AlarmRow key={a.id} a={a} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-2 flex items-center justify-between text-[12.5px] text-mute">
            <span>
              {list.length} alarm{list.length === 1 ? '' : 's'}
            </span>
            <span className="flex items-center gap-2">
              <Btn small disabled={cur === 0} onClick={() => setPage(cur - 1)}>
                Previous
              </Btn>
              Page {cur + 1} of {pages}
              <Btn small disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>
                Next
              </Btn>
            </span>
          </div>
        </Panel>
      ) : (
        <Panel title="Event history" right="newest first, last 200">
          <EventList events={twin.events.filter((e) => !sub || e.subsystem === sub)} max={200} />
        </Panel>
      )}
    </div>
  );
}
