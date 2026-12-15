import {
  Activity,
  Bell,
  Box,
  BedDouble,
  Building2,
  ChevronDown,
  ClipboardList,
  Droplets,
  FileBarChart,
  Flame,
  Gauge,
  Menu,
  MoreHorizontal,
  UserRound,
  PanelLeftClose,
  PanelLeftOpen,
  Moon,
  Settings,
  ShieldAlert,
  Sun,
  ArrowUpDown,
  Wind,
  Wrench,
  X,
  Zap,
  FlaskConical,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ROLE_LABEL } from '@/domain/permissions';
import { worst } from '@/domain/status';
import type { Role, Status } from '@/domain/types';
import { STAGES } from '@/engine/engine';
import { fmtRunClock, fmtTime } from '@/lib/format';
import { HOSPITAL } from '@/seed/hospital';
import { useTwin, useTwinStore, source } from '@/store/twinStore';
import { Pill, sevTone, statusTone, ToneIcon, toneText } from '@/ui';
import { getModel } from '@/engine/subsystems';
import type { FireModel } from '@/engine/subsystems/fire';
import { FIRE_ZONES } from '@/seed/subsystemAssets';
import { DrillBanner } from '@/features/fire/FirePage';
import SpeedControl from '@/features/simulation/SpeedControl';
import { SubsystemIcon } from '@/ui/icons';
import { useLayout } from '@/store/layoutStore';
import { AlarmToasts, LiveTicker, useAlarmCounts } from './Live';

/** Every page on the phone and tablet bottom bar, in scroll order, with short labels. More stays pinned on the right. */
const BOTTOM_NAV: { to: string; label: string; icon: ReactNode }[] = [
  { to: '/', label: 'Overview', icon: <Gauge size={20} /> },
  { to: '/3d', label: '3D model', icon: <Box size={20} /> },
  { to: '/simulation', label: 'Simulation', icon: <Activity size={20} /> },
  { to: '/electrical', label: 'Electrical', icon: <Zap size={20} /> },
  { to: '/alarms', label: 'Alarms', icon: <ShieldAlert size={20} /> },
  { to: '/beds', label: 'Beds', icon: <BedDouble size={20} /> },
  { to: '/hvac', label: 'HVAC', icon: <Wind size={20} /> },
  { to: '/medical-gas', label: 'Med gas', icon: <FlaskConical size={20} /> },
  { to: '/water', label: 'Water', icon: <Droplets size={20} /> },
  { to: '/lifts', label: 'Lifts', icon: <ArrowUpDown size={20} /> },
  { to: '/fire', label: 'Fire', icon: <Flame size={20} /> },
  { to: '/assets', label: 'Assets', icon: <Wrench size={20} /> },
  { to: '/reports', label: 'Reports', icon: <FileBarChart size={20} /> },
  { to: '/admin', label: 'Admin', icon: <Settings size={20} /> },
];

export const NAV: { to: string; label: string; icon: ReactNode }[] = [
  { to: '/', label: 'Overview', icon: <Gauge size={17} /> },
  { to: '/3d', label: '3D hospital model', icon: <Box size={17} /> },
  { to: '/beds', label: 'Beds & wards', icon: <BedDouble size={17} /> },
  { to: '/electrical', label: 'Electrical', icon: <Zap size={17} /> },
  { to: '/hvac', label: 'HVAC', icon: <Wind size={17} /> },
  { to: '/medical-gas', label: 'Medical gas', icon: <FlaskConical size={17} /> },
  { to: '/water', label: 'Water', icon: <Droplets size={17} /> },
  { to: '/lifts', label: 'Lifts', icon: <ArrowUpDown size={17} /> },
  { to: '/fire', label: 'Fire & safety', icon: <Flame size={17} /> },
  { to: '/simulation', label: 'Simulation Center', icon: <Activity size={17} /> },
  { to: '/assets', label: 'Assets & maintenance', icon: <Wrench size={17} /> },
  { to: '/alarms', label: 'Alarms & events', icon: <ShieldAlert size={17} /> },
  { to: '/reports', label: 'Reports & analytics', icon: <FileBarChart size={17} /> },
  { to: '/admin', label: 'Administration', icon: <Settings size={17} /> },
];

function GlobalDrill() {
  const { twin } = useTwin();
  const loc = useLocation();
  if (loc.pathname === '/fire') return null;
  const fire = getModel<FireModel>(twin.subsystems, 'fire');
  const zones = fire.s.zones.filter((z) => z.st === 'SIM_ALARM').map((z) => FIRE_ZONES.find((x) => x.id === z.id)!.name);
  if (!zones.length) return null;
  return (
    <div className="px-3 pt-2">
      <Link to="/fire" className="block">
        <DrillBanner zones={zones} />
      </Link>
    </div>
  );
}

function SimBanner() {
  const { twin } = useTwin();
  const run = useTwinStore((s) => s.run);
  const rs = twin.rs;
  if (!rs || rs.complete) return null;
  const st = STAGES.find((s) => s.id === rs.stage)!;
  const playing = source.clock.playing;
  return (
    <div className="sim-stripes no-print sticky top-0 z-30 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-1.5 font-mono text-[12.5px] font-semibold text-white" role="status">
      <span>SIMULATION MODE — VALUES ARE NOT LIVE EQUIPMENT DATA</span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>
          {rs.run.id} · {rs.scenario.name}
        </span>
        <span>{fmtRunClock(twin.t - rs.run.startT)}</span>
        {rs.scenario.gridFailure && (
          <span>
            Stage {st.n}: {st.label}
            {rs.blocked ? ' (blocked)' : ''}
          </span>
        )}
        <span>{playing ? 'running' : 'paused'}</span>
        <SpeedControl variant="banner" />
        <Link to="/simulation" className="underline">
          Controls
        </Link>
        <button className="rounded border border-white/60 px-2 py-0.5 hover:bg-white/15" onClick={() => run({ type: 'reset' })}>
          Reset
        </button>
      </span>
    </div>
  );
}

function SystemStatus() {
  const { twin, v } = useTwin();
  const status: Status = useMemo(() => {
    void v;
    const act = twin.alarms.active();
    return worst(act.map((a) => (a.severity === 'critical' ? 'critical' : a.severity === 'warning' ? 'warning' : 'normal')));
  }, [twin, v]);
  const tone = statusTone[status];
  return (
    <span className={`hidden shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px] lg:inline-flex ${toneText[tone]}`} title="Worst active alarm severity across all subsystems">
      <ToneIcon tone={tone} /> System {status === 'normal' ? 'normal' : status}
    </span>
  );
}

function Notifications() {
  const { twin, v } = useTwin();
  const tz = useTwinStore((s) => s.tz);
  const [open, setOpen] = useState(false);
  const act = useMemo(() => {
    void v;
    return twin.alarms
      .active()
      .slice()
      .sort((a, b) => (a.severity === b.severity ? b.firstT - a.firstT : a.severity === 'critical' ? -1 : b.severity === 'critical' ? 1 : a.severity === 'warning' ? -1 : 1));
  }, [twin, v]);
  const crit = act.filter((a) => a.severity === 'critical').length;
  // Shake the bell when the number of critical alarms goes up.
  const prevCrit = useRef(crit);
  const [shakeKey, setShakeKey] = useState(0);
  useEffect(() => {
    if (crit > prevCrit.current) setShakeKey((k) => k + 1);
    prevCrit.current = crit;
  }, [crit]);
  return (
    <div className="relative shrink-0">
      <button
        className="relative flex h-10 w-10 items-center justify-center rounded-md border border-line hover:border-acc"
        aria-label={`Notifications: ${act.length} active alarms`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Bell size={18} key={shakeKey} className={shakeKey ? 'shake' : ''} />
        {act.length > 0 && (
          <span className={`absolute -right-1.5 -top-1.5 min-w-5 rounded-full px-1 text-center font-mono text-[11px] font-bold text-white ${crit ? 'bg-crit' : 'bg-warn'}`}>{act.length}</span>
        )}
      </button>
      {open && (
        <div className="fixed inset-x-3 top-16 z-40 rounded-md border border-line bg-panel shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-[380px]">
          <div className="flex items-center justify-between border-b border-line px-3 py-2 text-[13px]">
            <b>Active alarms ({act.length})</b>
            <Link to="/alarms" className="text-acc" onClick={() => setOpen(false)}>
              Open alarm list
            </Link>
          </div>
          <ul className="max-h-[60vh] overflow-auto">
            {act.length === 0 && <li className="p-3 text-[13px] text-mute">No active alarms.</li>}
            {act.slice(0, 12).map((a) => (
              <li key={a.id} className="flex gap-2 border-b border-line px-3 py-2 text-[13px] last:border-0">
                <SubsystemIcon subsystem={a.subsystem} size={14} />
                <span className={`pt-0.5 ${toneText[sevTone[a.severity]]}`}>
                  <ToneIcon tone={sevTone[a.severity]} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    <b>{a.assetId}</b> {a.title}
                  </span>
                  <span className="text-[12px] text-mute">
                    {fmtTime(a.firstAt, tz)} · {a.state} {a.runId ? `· ${a.runId}` : ''}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const role = useTwinStore((s) => s.role);
  const setRole = useTwinStore((s) => s.setRole);
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        className="flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-line px-2.5 text-[13px] hover:border-acc sm:gap-2"
        aria-expanded={open}
        aria-label={`Role: ${ROLE_LABEL[role]}`}
        title={`Role: ${ROLE_LABEL[role]}`}
        onClick={() => setOpen((o) => !o)}
      >
        <UserRound size={16} className="sm:hidden" aria-hidden />
        <span className="hidden text-mute lg:inline">Role:</span> <span className="sr-only whitespace-nowrap sm:not-sr-only">{ROLE_LABEL[role]}</span> <ChevronDown size={14} />
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-[min(18rem,calc(100vw-1.5rem))] rounded-md border border-line bg-panel p-2 shadow-xl">
          <p className="mb-2 rounded bg-warn/10 p-2 text-[12px] text-warn">Demo roles only. This frontend-only build checks permissions in the browser, so it is not a security control.</p>
          {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
            <button
              key={r}
              className={`block w-full rounded px-2 py-2 text-left text-[13.5px] hover:bg-panel-2 ${r === role ? 'text-acc' : ''}`}
              onClick={() => {
                setRole(r);
                setOpen(false);
              }}
            >
              {ROLE_LABEL[r]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Toast() {
  const toast = useTwinStore((s) => s.toast);
  if (!toast) return null;
  return (
    <div
      role="alert"
      className={`fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-1/2 z-[70] max-w-[calc(100vw-1.5rem)] -translate-x-1/2 lg:bottom-4 rounded-md border px-4 py-2 text-[13.5px] shadow-xl ${toast.tone === 'error' ? 'border-crit bg-[#3a1717] text-white' : 'border-ok bg-[#143325] text-white'}`}
    >
      {toast.text}
    </div>
  );
}

export default function Layout({ children }: { children: ReactNode }) {
  const [drawer, setDrawer] = useState(false);
  const counts = useAlarmCounts();
  const theme = useTwinStore((s) => s.theme);
  const setTheme = useTwinStore((s) => s.setTheme);
  const { twin } = useTwin();
  const tz = useTwinStore((s) => s.tz);
  const loc = useLocation();
  const slim = useLayout((s) => s.sidebar);
  const toggleSidebar = useLayout((s) => s.toggleSidebar);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer]);
  const navList = (rail: boolean) => (
    <nav aria-label="Main" className="flex flex-col gap-0.5 p-2">
      {NAV.map((n) => (
        <NavLink
          key={n.to}
          to={n.to}
          end={n.to === '/'}
          onClick={() => setDrawer(false)}
          title={rail ? n.label : undefined}
          className={({ isActive }) =>
            `relative flex min-h-9 items-center gap-2.5 rounded-md text-[13.5px] ${rail ? 'justify-center px-0' : 'px-2.5'} ${isActive ? 'bg-panel-2 text-ink shadow-[inset_3px_0_0_var(--acc)]' : 'text-mute hover:bg-panel-2 hover:text-ink'}`
          }
        >
          {n.icon}
          <span className={rail ? 'sr-only' : 'min-w-0 flex-1 truncate'}>{n.label}</span>
          {rail && counts[n.to] && (
            <span
              className={`absolute right-1 top-1 h-2 w-2 rounded-full ${counts[n.to].crit ? 'bg-crit' : 'bg-warn'}`}
              title={`${counts[n.to].n} active alarm(s)`}
              aria-label={`${counts[n.to].n} active alarm(s)`}
            />
          )}
          {!rail && counts[n.to] && (
            <span
              className={`flex items-center gap-1 rounded-full px-1.5 font-mono text-[10.5px] font-bold ${counts[n.to].crit ? 'bg-crit/20 text-crit' : 'bg-warn/20 text-warn'}`}
              title={`${counts[n.to].n} active alarm(s)`}
            >
              {counts[n.to].crit && <span className="live-dot h-1.5! w-1.5!" aria-hidden />}
              {counts[n.to].n}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  );
  return (
    <div data-theme={theme} className="flex min-h-full bg-bg text-ink">
      <aside className={`no-print sticky top-0 hidden h-screen shrink-0 flex-col overflow-y-auto border-r border-line bg-panel lg:flex ${slim ? 'w-14' : 'w-60'}`}>
        {slim ? (
          <Link to="/" className="flex h-[61px] items-center justify-center border-b border-line text-acc" title={`${HOSPITAL.shortName} twin`}>
            <ClipboardList size={20} aria-hidden />
            <span className="sr-only">{HOSPITAL.shortName} twin, overview</span>
          </Link>
        ) : (
          <Brand />
        )}
        {navList(slim)}
        <button
          className="mx-2 mb-2 mt-auto flex min-h-9 items-center justify-center gap-2 rounded-md border border-line text-[12.5px] text-mute hover:text-ink"
          onClick={toggleSidebar}
          aria-label={slim ? 'Expand sidebar' : 'Collapse sidebar'}
          title={slim ? 'Expand sidebar' : 'Collapse sidebar to icons for more room'}
        >
          {slim ? <PanelLeftOpen size={16} aria-hidden /> : <PanelLeftClose size={16} aria-hidden />}
          {!slim && 'Collapse sidebar'}
        </button>
      </aside>
      {drawer && (
        <div id="side-menu" className="drawer-in fixed inset-x-0 top-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Side menu">
          <div className="flex w-[min(17rem,82vw)] flex-col overflow-y-auto border-r border-line bg-panel shadow-2xl">
            <div className="flex items-center justify-between pr-2">
              <Brand />
              <button aria-label="Close menu" className="p-2" onClick={() => setDrawer(false)}>
                <X size={18} />
              </button>
            </div>
            <label className="mx-2 mt-2 flex items-center gap-2 text-[13px] sm:hidden">
              <Building2 size={16} className="shrink-0 text-mute" aria-hidden />
              <span className="sr-only">Site</span>
              <SiteSelect className="w-full" />
            </label>
            {navList(false)}
          </div>
          <button aria-label="Close menu" className="flex-1 bg-black/55 backdrop-blur-[1px]" onClick={() => setDrawer(false)} />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0">
        <SimBanner />
        <GlobalDrill />
        <header className="no-print flex items-center gap-2 border-b border-line bg-panel px-3 py-2 lg:flex-wrap">
          <button
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-line hover:border-acc lg:hidden"
            aria-label={drawer ? 'Close side menu' : 'Open side menu'}
            aria-expanded={drawer}
            aria-controls="side-menu"
            onClick={() => setDrawer(!drawer)}
          >
            <Menu size={18} />
          </button>
          <button
            className="hidden h-10 w-10 items-center justify-center rounded-md border border-line text-mute hover:text-ink lg:flex"
            aria-label={slim ? 'Expand sidebar' : 'Collapse sidebar'}
            title={slim ? 'Expand sidebar' : 'Collapse sidebar for more room'}
            onClick={toggleSidebar}
          >
            {slim ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
          <label className="hidden items-center gap-2 text-[13px] sm:flex">
            <Building2 size={16} className="text-mute" aria-hidden />
            <span className="sr-only">Site</span>
            <SiteSelect />
          </label>
          <Pill tone="sim">Demo data</Pill>
          <SystemStatus />
          <LiveTicker />
          <span className="ml-auto hidden whitespace-nowrap font-mono text-[12.5px] text-mute lg:inline" title="Simulated clock, shown in your time zone">
            {fmtTime(twin.iso(), tz)} {tz}
          </span>
          <span className="flex-1 lg:hidden" aria-hidden />
          <button
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-line hover:border-acc"
            aria-label="Toggle light or dark theme"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <Notifications />
          <UserMenu />
        </header>
        <main key={loc.pathname} className="min-w-0 flex-1 p-3 md:p-4">
          {children}
        </main>
        <footer className="no-print border-t border-line px-4 py-3 text-[12px] text-faint">
          {HOSPITAL.name} is fictional. All values are simulated demonstration data, not engineering, clinical or regulatory guidance. Monitoring and simulation only: no control of real equipment.
        </footer>
      </div>
      <BottomNav counts={counts} drawer={drawer} setDrawer={setDrawer} />
      <Toast />
      <AlarmToasts />
    </div>
  );
}

function Brand() {
  return (
    <Link to="/" className="block border-b border-line px-4 py-3">
      <span className="flex items-center gap-2 font-display text-[17px] font-semibold text-ink">
        <ClipboardList size={18} className="text-acc" aria-hidden /> {HOSPITAL.shortName} twin
      </span>
      <span className="block text-[12px] text-mute">Infrastructure digital twin · fictional site</span>
    </Link>
  );
}

function SiteSelect({ className = '' }: { className?: string }) {
  return (
    <select className={`min-h-10 rounded-md border border-line bg-panel-2 px-2 text-[13.5px] ${className}`} defaultValue={HOSPITAL.sites[0].id} aria-label="Hospital site">
      {HOSPITAL.sites.map((s) => (
        <option key={s.id} value={s.id}>
          {HOSPITAL.shortName} · {s.name}
        </option>
      ))}
    </select>
  );
}

/** Phone and tablet tab bar: every page in a row that scrolls sideways (no scrollbar), with More pinned on the right to open or close the side menu. */
function BottomNav({ counts, drawer, setDrawer }: { counts: Record<string, { n: number; crit: boolean }>; drawer: boolean; setDrawer: (o: boolean) => void }) {
  const { twin, v } = useTwin();
  const loc = useLocation();
  const activeAlarms = useMemo(() => {
    void v;
    const act = twin.alarms.active();
    return { n: act.length, crit: act.some((a) => a.severity === 'critical') };
  }, [twin, v]);
  const scroller = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: true });
  const updateEdge = () => {
    const el = scroller.current;
    if (!el) return;
    setEdge({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  };
  // Keep the current page's tab in view, e.g. after opening a page from the side menu.
  useEffect(() => {
    const el = scroller.current?.querySelector<HTMLElement>('[aria-current="page"]');
    el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    updateEdge();
  }, [loc.pathname]);
  useEffect(() => {
    window.addEventListener('resize', updateEdge);
    return () => window.removeEventListener('resize', updateEdge);
  }, []);
  const item = 'relative flex shrink-0 flex-col items-center justify-center gap-0.5 pt-1 text-[10.5px] font-medium leading-tight';
  return (
    <nav
      aria-label="Quick navigation"
      className="no-print fixed inset-x-0 bottom-0 z-[60] border-t border-line bg-panel/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_18px_rgba(0,0,0,0.18)] backdrop-blur-md lg:hidden"
    >
      <div className="flex h-16 items-stretch">
        <div className="relative min-w-0 flex-1">
          <div ref={scroller} onScroll={updateEdge} className="no-scrollbar flex h-full snap-x items-stretch overflow-x-auto overscroll-x-contain px-1">
            {BOTTOM_NAV.map((n) => {
              const badge = n.to === '/alarms' ? (activeAlarms.n ? activeAlarms : undefined) : counts[n.to];
              return (
                <NavLink
                  key={n.to}
                  to={n.to}
                  end={n.to === '/'}
                  onClick={() => setDrawer(false)}
                  className={({ isActive }) => `${item} w-[64px] snap-start ${isActive && !drawer ? 'text-acc' : 'text-mute active:text-ink'}`}
                >
                  {({ isActive }) => (
                    <>
                      {isActive && !drawer && <span className="absolute inset-x-3 top-0 h-[3px] rounded-b bg-acc" aria-hidden />}
                      <span className={`relative flex h-8 w-12 items-center justify-center rounded-full transition-colors ${isActive && !drawer ? 'bg-acc/14' : ''}`}>
                        {n.icon}
                        {badge && n.to === '/alarms' && (
                          <span
                            className={`absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full px-1 text-center font-mono text-[10px] font-bold leading-[16px] text-white ${badge.crit ? 'bg-crit' : 'bg-warn'}`}
                          >
                            {badge.n > 99 ? '99+' : badge.n}
                          </span>
                        )}
                        {badge && n.to !== '/alarms' && <span className={`absolute right-1.5 top-1 h-2 w-2 rounded-full ring-2 ring-panel ${badge.crit ? 'bg-crit' : 'bg-warn'}`} aria-hidden />}
                      </span>
                      <span className="max-w-full truncate px-0.5">{n.label}</span>
                      {badge && <span className="sr-only">, {badge.n} active alarm(s)</span>}
                    </>
                  )}
                </NavLink>
              );
            })}
          </div>
          {/* Fades hint that the row scrolls */}
          <span className={`pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-panel to-transparent transition-opacity ${edge.left ? 'opacity-100' : 'opacity-0'}`} aria-hidden />
          <span
            className={`pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-panel to-transparent transition-opacity ${edge.right ? 'opacity-100' : 'opacity-0'}`}
            aria-hidden
          />
        </div>
        <button
          type="button"
          className={`${item} w-[64px] border-l border-line ${drawer ? 'text-acc' : 'text-mute active:text-ink'}`}
          aria-label={drawer ? 'Close side menu' : 'More: open side menu'}
          aria-expanded={drawer}
          aria-controls="side-menu"
          onClick={() => setDrawer(!drawer)}
        >
          {drawer && <span className="absolute inset-x-3 top-0 h-[3px] rounded-b bg-acc" aria-hidden />}
          <span className={`relative flex h-8 w-12 items-center justify-center rounded-full transition-colors ${drawer ? 'bg-acc/14' : ''}`}>
            {drawer ? <X size={20} /> : <MoreHorizontal size={20} />}
          </span>
          <span>{drawer ? 'Close' : 'More'}</span>
        </button>
      </div>
    </nav>
  );
}
