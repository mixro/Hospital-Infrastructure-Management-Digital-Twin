import { Download } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { can, PERMISSION_LABEL, ROLE_LABEL, ROLE_PERMISSIONS } from '@/domain/permissions';
import { effectiveQuality } from '@/domain/status';
import type { Permission, Role, SimParams, Ward } from '@/domain/types';
import { downloadText, fmtNum, fmtTime, toCsv } from '@/lib/format';
import { ASSETS } from '@/seed/assets';
import { DEPARTMENTS, FLOORS, HOSPITAL, ROOMS, WARDS } from '@/seed/hospital';
import { DEFAULT_PARAMS } from '@/seed/scenarios';
import { DEMO_USERS, source, useTwin, useTwinStore, useUser } from '@/store/twinStore';
import { Btn, Empty, Field, inputCls, Kpi, PageHeader, Panel, Pill, Tabs } from '@/ui';

type Tab = 'users' | 'structure' | 'simulation' | 'display' | 'audit' | 'health';
const ROLES = Object.keys(ROLE_PERMISSIONS) as Role[];
const PERMS = Object.keys(PERMISSION_LABEL) as Permission[];

export default function AdminPage() {
  const [p, setP] = useSearchParams();
  const tab = (p.get('tab') as Tab) ?? 'users';
  const setTab = (t: Tab) => {
    const q = new URLSearchParams(p);
    q.set('tab', t);
    setP(q, { replace: true });
  };
  const user = useUser();
  return (
    <div className="space-y-3">
      <PageHeader title="System administration" sub="Users and demo roles, hospital structure, simulation settings, display preferences, audit log and system health." />
      <div role="note" className="rounded-md border border-warn/50 bg-warn/10 px-3 py-2 text-[13px]">
        <b>Demo access control only.</b> This build has no backend: roles are switched in the browser and changes live only in this tab. A production deployment must authenticate users and enforce every permission on the server. You are acting as <b>{user.name}</b> ({ROLE_LABEL[user.role]}).
      </div>
      <Tabs<Tab>
        label="Administration sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'users', label: 'Users & roles' },
          { id: 'structure', label: 'Hospital structure' },
          { id: 'simulation', label: 'Simulation settings' },
          { id: 'display', label: 'Display & time' },
          { id: 'audit', label: 'Audit log' },
          { id: 'health', label: 'System health' },
        ]}
      />
      {tab === 'users' && <Users />}
      {tab === 'structure' && <Structure />}
      {tab === 'simulation' && <SimSettings />}
      {tab === 'display' && <Display />}
      {tab === 'audit' && <Audit />}
      {tab === 'health' && <Health />}
    </div>
  );
}

function Users() {
  const role = useTwinStore((s) => s.role);
  const setRole = useTwinStore((s) => s.setRole);
  return (
    <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[420px_minmax(0,1fr)]">
      <Panel title="Demo users" pad={false}>
        <ul>
          {ROLES.map((r) => (
            <li key={r} className="flex items-center gap-2 border-b border-line px-3 py-2 last:border-0">
              <span className="min-w-0 flex-1">
                <b>{DEMO_USERS[r].name}</b>
                <span className="block text-[12.5px] text-mute">
                  {ROLE_LABEL[r]} · {DEMO_USERS[r].id}
                </span>
              </span>
              {role === r ? (
                <Pill tone="ok">active</Pill>
              ) : (
                <Btn small onClick={() => setRole(r)}>
                  Act as
                </Btn>
              )}
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Role permissions" pad={false}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] text-mute">
                <th className="px-2 py-1.5 font-medium">Permission</th>
                {ROLES.map((r) => (
                  <th key={r} className="px-2 py-1.5 text-center font-medium">
                    {ROLE_LABEL[r]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-line">
                <td className="px-2 py-1.5">View dashboards, diagrams and reports</td>
                {ROLES.map((r) => (
                  <td key={r} className="px-2 py-1.5 text-center text-ok">
                    ✓ <span className="sr-only">allowed</span>
                  </td>
                ))}
              </tr>
              {PERMS.map((perm) => (
                <tr key={perm} className="border-b border-line">
                  <td className="px-2 py-1.5">{PERMISSION_LABEL[perm]}</td>
                  {ROLES.map((r) => (
                    <td key={r} className={`px-2 py-1.5 text-center ${can(r, perm) ? 'text-ok' : 'text-faint'}`}>
                      {can(r, perm) ? '✓' : '–'}
                      <span className="sr-only">{can(r, perm) ? 'allowed' : 'not allowed'}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

function WardRow({ w }: { w: Ward }) {
  const run = useTwinStore((s) => s.run);
  const user = useUser();
  const allowed = can(user.role, 'config.edit');
  const [warn, setWarn] = useState(String(w.warnOccupancyPct));
  const [crit, setCrit] = useState(String(w.critOccupancyPct));
  const dirty = warn !== String(w.warnOccupancyPct) || crit !== String(w.critOccupancyPct);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (run({ type: 'setWardThresholds', wardId: w.id, warnPct: Number(warn), critPct: Number(crit) }).ok) useTwinStore.getState().showToast(`${w.name}: thresholds saved`);
  };
  return (
    <tr className="border-b border-line">
      <td className="px-2 py-1 font-mono">{w.code}</td>
      <td className="px-2 py-1">{w.name}</td>
      <td className="px-2 py-1 font-mono">{w.configuredBeds}</td>
      <td className="px-2 py-1" colSpan={3}>
        <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-[12px] text-mute">
            warn
            <input type="number" min={1} max={120} className={`${inputCls} min-h-8 w-20`} value={warn} disabled={!allowed} onChange={(e) => setWarn(e.target.value)} />%
          </label>
          <label className="flex items-center gap-1 text-[12px] text-mute">
            critical
            <input type="number" min={1} max={120} className={`${inputCls} min-h-8 w-20`} value={crit} disabled={!allowed} onChange={(e) => setCrit(e.target.value)} />%
          </label>
          {allowed && dirty && (
            <Btn small type="submit" kind="primary">
              Save
            </Btn>
          )}
        </form>
      </td>
    </tr>
  );
}

function Structure() {
  const user = useUser();
  return (
    <div className="space-y-3">
      <Panel title={HOSPITAL.name} right="fictional demonstration site">
        <p className="text-[13px] text-mute">
          {HOSPITAL.sites.length} site · {HOSPITAL.sites[0].buildings.length} building · {FLOORS.length} floors · {DEPARTMENTS.length} departments · {WARDS.length} wards ({WARDS.reduce((n, w) => n + w.configuredBeds, 0)} beds) · {ROOMS.length} plant rooms · {ASSETS.length} assets
        </p>
        <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
          {[...FLOORS].reverse().map((f) => (
            <div key={f.id} className="rounded-md border border-line p-2 text-[13px]">
              <div className="font-display font-semibold">
                {f.id} · {f.name}
              </div>
              <ul className="mt-1 space-y-0.5">
                {DEPARTMENTS.filter((d) => d.floorId === f.id).map((d) => (
                  <li key={d.id}>
                    <span className="font-mono text-[12px] text-mute">{d.id}</span> {d.name}
                    {d.critical && (
                      <span className="ml-1">
                        <Pill tone="warn">critical area</Pill>
                      </span>
                    )}
                    {WARDS.filter((w) => w.departmentId === d.id).length > 0 && <span className="block pl-8 text-[12px] text-mute">{WARDS.filter((w) => w.departmentId === d.id).map((w) => `${w.code} (${w.configuredBeds})`).join(' · ')}</span>}
                  </li>
                ))}
                {ROOMS.filter((r) => r.floorId === f.id).map((r) => (
                  <li key={r.id} className="text-mute">
                    <span className="font-mono text-[12px]">{r.id}</span> {r.name}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Panel>
      <Panel title="Ward capacity thresholds" right={can(user.role, 'config.edit') ? 'editable' : 'read only for your role'} pad={false}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] text-mute">
                <th className="px-2 py-1.5 font-medium">Ward</th>
                <th className="px-2 py-1.5 font-medium">Name</th>
                <th className="px-2 py-1.5 font-medium">Beds</th>
                <th className="px-2 py-1.5 font-medium" colSpan={3}>
                  Occupancy alert thresholds
                </th>
              </tr>
            </thead>
            <tbody>
              {WARDS.map((w) => (
                <WardRow key={w.id} w={w} />
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

type NumPath = [keyof SimParams, string] | [keyof SimParams];
const PARAM_FIELDS: { path: NumPath; label: string; unit: string; step?: number }[] = [
  { path: ['gen', 'crankS'], label: 'Generator crank time', unit: 's' },
  { path: ['gen', 'rampS'], label: 'Generator ramp to rated', unit: 's' },
  { path: ['gen', 'stableS'], label: 'Stable V/f before ready', unit: 's' },
  { path: ['gen', 'maxStartAttempts'], label: 'Start attempts', unit: '' },
  { path: ['gen', 'loadLimit'], label: 'Load limit before shedding', unit: '× rating', step: 0.05 },
  { path: ['gen', 'fuelLPerKwh'], label: 'Fuel consumption', unit: 'L/kWh', step: 0.01 },
  { path: ['ats', 'lossDetectS'], label: 'ATS loss-of-mains detection', unit: 's' },
  { path: ['ats', 'transferDelayS'], label: 'ATS transfer delay', unit: 's' },
  { path: ['ats', 'retransferS'], label: 'ATS retransfer delay', unit: 's' },
  { path: ['ups', 'lowSocPct'], label: 'UPS low-battery alarm', unit: '%' },
  { path: ['ups', 'rechargeKw'], label: 'UPS recharge power', unit: 'kW' },
  { path: ['autoRestoreAfterS'], label: 'Automatic mode: grid returns after', unit: 's' },
];
const getP = (p: SimParams, path: NumPath) => (path.length === 1 ? (p[path[0]] as number) : ((p[path[0]] as unknown as Record<string, number>)[path[1]] as number));

function SimSettings() {
  const { twin } = useTwin();
  const run = useTwinStore((s) => s.run);
  const user = useUser();
  const allowed = can(user.role, 'config.edit');
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(PARAM_FIELDS.map((f) => [f.path.join('.'), String(getP(twin.baseParams, f.path))])));
  const running = !!twin.rs && !twin.rs.complete;
  const save = (from: Record<string, string>) => {
    const next = structuredClone(twin.baseParams) as unknown as Record<string, unknown>;
    for (const f of PARAM_FIELDS) {
      const v = Number(from[f.path.join('.')]);
      if (!Number.isFinite(v) || v < 0) {
        useTwinStore.getState().showToast(`${f.label}: enter a number of 0 or more`, 'error');
        return;
      }
      if (f.path.length === 1) next[f.path[0]] = v;
      else (next[f.path[0]] as Record<string, number>)[f.path[1]!] = v;
    }
    if (run({ type: 'setSimParams', params: next as unknown as SimParams }).ok) useTwinStore.getState().showToast('Simulation parameters saved');
  };
  return (
    <Panel title="Simulation parameters" right="site defaults; scenarios may override some values">
      <p className="mb-3 text-[13px] text-mute">Illustrative, configurable values used by the simulated electrical model. They are not manufacturer data or a design standard. Changes apply to the next run.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(draft);
        }}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"
      >
        {PARAM_FIELDS.map((f) => {
          const k = f.path.join('.');
          return (
            <Field key={k} label={`${f.label}${f.unit ? ` (${f.unit})` : ''}`}>
              <input type="number" min={0} step={f.step ?? 1} className={inputCls} value={draft[k]} disabled={!allowed} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
            </Field>
          );
        })}
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2 xl:col-span-3">
          <Btn type="submit" kind="primary" disabled={!allowed || running}>
            Save parameters
          </Btn>
          <Btn
            disabled={!allowed || running}
            onClick={() => {
              const d = Object.fromEntries(PARAM_FIELDS.map((f) => [f.path.join('.'), String(getP(DEFAULT_PARAMS, f.path))]));
              setDraft(d);
              save(d);
            }}
          >
            Restore defaults
          </Btn>
          {!allowed && <span className="text-[12.5px] text-mute">Your role can view these settings but not change them.</span>}
          {running && <span className="text-[12.5px] text-warn">End the running simulation to change parameters.</span>}
        </div>
      </form>
    </Panel>
  );
}

const ZONES = ['UTC', 'Africa/Blantyre', 'Africa/Johannesburg', 'Africa/Nairobi', 'Africa/Lagos', 'Europe/London', 'Europe/Berlin', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Australia/Sydney', 'America/New_York', 'America/Chicago', 'America/Los_Angeles'];

function Display() {
  const tz = useTwinStore((s) => s.tz);
  const setTz = useTwinStore((s) => s.setTz);
  const theme = useTwinStore((s) => s.theme);
  const setTheme = useTwinStore((s) => s.setTheme);
  const { twin } = useTwin();
  const zones = ZONES.includes(tz) ? ZONES : [tz, ...ZONES];
  return (
    <Panel title="Display & time">
      <div className="grid grid-cols-1 max-w-2xl gap-3 sm:grid-cols-2">
        <Field label="Display time zone">
          <select className={inputCls} value={tz} onChange={(e) => setTz(e.target.value)}>
            {zones.map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
        </Field>
        <Field label="Theme">
          <select className={inputCls} value={theme} onChange={(e) => setTheme(e.target.value as 'dark' | 'light')}>
            <option value="dark">Dark (control room)</option>
            <option value="light">Light</option>
          </select>
        </Field>
      </div>
      <p className="mt-3 text-[13px] text-mute">
        Times are stored in UTC and shown in the display zone. Now: <span className="font-mono text-ink">{fmtTime(twin.iso(), tz, true)}</span> ({tz}) · <span className="font-mono">{twin.iso()}</span> (UTC).
      </p>
    </Panel>
  );
}

function Audit() {
  const user = useUser();
  const tz = useTwinStore((s) => s.tz);
  useTwin();
  const [onlyDenied, setOnlyDenied] = useState(false);
  if (!can(user.role, 'audit.view')) return <Empty>Only the system administrator role can view the audit log. Use “Users & roles” to act as the administrator in this demo.</Empty>;
  const rows = source.audit.filter((a) => !onlyDenied || !a.allowed);
  return (
    <Panel
      title="Audit log"
      pad={false}
      right={
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={onlyDenied} onChange={(e) => setOnlyDenied(e.target.checked)} /> denied only
          </label>
          <Btn small onClick={() => downloadText('audit-log.csv', toCsv([['id', 'time_utc', 'user', 'role', 'action', 'target', 'allowed'], ...rows.map((a) => [a.id, a.at, a.user, a.role, a.action, a.target, a.allowed])]))}>
            <Download size={14} aria-hidden /> CSV
          </Btn>
        </div>
      }
    >
      <p className="border-b border-line px-3 py-2 text-[12.5px] text-mute">Every command sent to the twin is recorded, including those refused for lack of permission. Kept in memory for this tab (latest 500).</p>
      {rows.length === 0 ? (
        <div className="p-3">
          <Empty>No commands recorded yet. Acknowledge an alarm or start a simulation to see entries.</Empty>
        </div>
      ) : (
        <div className="max-h-[600px] overflow-auto">
          <table className="w-full min-w-[720px] text-[13px]">
            <thead className="sticky top-0 bg-panel">
              <tr className="border-b border-line text-left text-[12px] text-mute">
                {['Time', 'User', 'Role', 'Action', 'Target', 'Result'].map((h) => (
                  <th key={h} className="px-2 py-1.5 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className="border-b border-line">
                  <td className="px-2 py-1 font-mono text-[12px]">{fmtTime(a.at, tz, true)}</td>
                  <td className="px-2 py-1">{a.user}</td>
                  <td className="px-2 py-1 text-mute">{ROLE_LABEL[a.role]}</td>
                  <td className="px-2 py-1 font-mono text-[12px]">{a.action}</td>
                  <td className="px-2 py-1 font-mono text-[12px]">{a.target || '–'}</td>
                  <td className="px-2 py-1">{a.allowed ? <Pill tone="ok">allowed</Pill> : <Pill tone="crit">denied</Pill>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function Health() {
  const { twin } = useTwin();
  const h = (() => {
    let good = 0;
    let stale = 0;
    let bad = 0;
    for (const [id, p] of twin.tel.points) {
      const q = effectiveQuality(twin.tel.readings.get(id), p, twin.t);
      if (q === 'good') good++;
      else if (q === 'stale') stale++;
      else bad++;
    }
    return { good, stale, bad };
  })();
  const open = twin.alarms.list.filter((a) => a.state !== 'cleared').length;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2">
        <Kpi label="Data source" value={source.kind === 'simulated' ? 'In-browser simulation' : 'Remote'} tone="sim" source="simulated" />
        <Kpi label="Clock" value={source.clock.playing ? 'Running' : 'Paused'} sub={`run speed ×${source.clock.speed}`} tone={source.clock.playing ? 'ok' : 'warn'} />
        <Kpi label="Simulated uptime" value={`${fmtNum(twin.t / 60, 1)} min`} sub={`seed ${twin.seed}`} />
        <Kpi label="Telemetry points" value={twin.tel.points.size} sub={`${h.good} good · ${h.stale} stale · ${h.bad} bad`} tone={h.stale || h.bad ? 'warn' : 'ok'} />
        <Kpi label="Comms lost" value={twin.tel.silenced.size} sub={[...twin.tel.silenced].join(', ') || 'none'} tone={twin.tel.silenced.size ? 'warn' : 'ok'} />
        <Kpi label="Alarms" value={twin.alarms.list.length} sub={`${open} open`} />
        <Kpi label="Events" value={twin.events.length} />
        <Kpi label="Simulation runs" value={twin.runs.length} />
      </div>
      <Panel title="Build & deployment">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[13px]">
          <dt className="text-mute">Mode</dt>
          <dd>{import.meta.env.MODE}</dd>
          <dt className="text-mute">Architecture</dt>
          <dd>Static single-page app. The twin engine runs in the browser behind a data-source interface, so a remote source (REST + WebSocket with server-side permissions) can replace it later.</dd>
          <dt className="text-mute">Persistence</dt>
          <dd>Role, time zone and theme are kept in this browser. Twin state resets on reload.</dd>
          <dt className="text-mute">Safety</dt>
          <dd>Monitoring and simulation only. No command can reach real equipment.</dd>
        </dl>
      </Panel>
    </div>
  );
}
