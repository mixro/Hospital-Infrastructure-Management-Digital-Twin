/**
 * Live infrastructure command view: a site health index, a power-and-utilities topology
 * with animated energy flows, and live telemetry traces. Every value comes from the
 * simulated twin; the health index is a calculated, illustrative score, not a standard.
 */
import { Activity, ArrowUpDown, Battery, Building2, Cable, Droplets, Factory, Flame, FlaskConical, HeartPulse, Shuffle, Thermometer, Wind, Zap, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { Status } from '@/domain/types';
import type { TwinEngine } from '@/engine/engine';
import { allSummaries } from '@/engine/summary';
import { DEPARTMENTS } from '@/seed/hospital';
import { useTwin } from '@/store/twinStore';
import { Panel, SourceBadge } from '@/ui';

const COL: Record<Status, string> = { normal: 'var(--color-ok)', warning: 'var(--color-warn)', critical: 'var(--color-crit)', offline: 'var(--faint)', unknown: 'var(--faint)' };
const WORD: Record<Status, string> = { normal: 'NORMAL', warning: 'WARNING', critical: 'CRITICAL', offline: 'OFFLINE', unknown: 'UNKNOWN' };
const SCORE: Record<Status, number> = { normal: 100, unknown: 70, offline: 60, warning: 55, critical: 10 };

// Health index ---------------------------------------------------------------

function HealthGauge({ score, status, stats, beside = false }: { score: number; status: Status; stats: { label: string; value: string; tone?: Status }[]; beside?: boolean }) {
  const R = 78;
  const C = 2 * Math.PI * R;
  const arc = 0.75; // 270° gauge
  const filled = (score / 100) * arc * C;
  const col = score >= 85 ? 'var(--color-ok)' : score >= 60 ? 'var(--color-warn)' : 'var(--color-crit)';
  return (
    <div className={beside ? 'grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] items-center gap-3' : 'flex flex-col items-center'}>
      <svg viewBox="0 0 200 200" className={beside ? 'mx-auto h-auto w-full max-w-[200px]' : 'h-[200px] w-[200px]'} role="img" aria-label={`Site health index ${Math.round(score)} of 100, ${WORD[status].toLowerCase()}`}>
        <defs>
          <radialGradient id="hg-glow" cx="50%" cy="50%" r="50%">
            <stop offset="55%" stopColor={col} stopOpacity="0" />
            <stop offset="100%" stopColor={col} stopOpacity="0.16" />
          </radialGradient>
        </defs>
        <circle cx="100" cy="100" r="96" fill="url(#hg-glow)" />
        {Array.from({ length: 61 }, (_, i) => {
          const a = ((135 + (i / 60) * 270) * Math.PI) / 180;
          const major = i % 10 === 0;
          const r1 = major ? 88 : 91;
          const lit = i / 60 <= score / 100;
          return (
            <line
              key={i}
              x1={100 + Math.cos(a) * r1}
              y1={100 + Math.sin(a) * r1}
              x2={100 + Math.cos(a) * 95}
              y2={100 + Math.sin(a) * 95}
              stroke={lit ? col : 'var(--line-2)'}
              strokeWidth={major ? 2 : 1}
              opacity={lit ? 0.9 : 0.6}
            />
          );
        })}
        <g transform="rotate(135 100 100)">
          <circle cx="100" cy="100" r={R} fill="none" stroke="var(--line)" strokeWidth="9" strokeDasharray={`${arc * C} ${C}`} strokeLinecap="round" />
          <circle
            cx="100"
            cy="100"
            r={R}
            fill="none"
            stroke={col}
            strokeWidth="9"
            strokeDasharray={`${filled} ${C}`}
            strokeLinecap="round"
            style={{ transition: 'stroke-dasharray 0.8s ease, stroke 0.4s' }}
          />
        </g>
        {/* Rotating radar sweep: decorative, stops under reduced motion. */}
        <g className="spin-slow" style={{ transformOrigin: '100px 100px', transformBox: 'view-box', animationDuration: '6s' }} aria-hidden>
          <path d={`M100 100 L100 ${100 - 66} A66 66 0 0 1 ${100 + 66 * Math.sin(0.5)} ${100 - 66 * Math.cos(0.5)} Z`} fill={col} opacity="0.12" />
        </g>
        <circle cx="100" cy="100" r="64" fill="var(--panel)" stroke="var(--line)" />
        <text x="100" y="98" textAnchor="middle" className="font-display" fontSize="44" fontWeight="700" fill="var(--ink)">
          {Math.round(score)}
        </text>
        <text x="100" y="118" textAnchor="middle" fontSize="9" letterSpacing="1.6" fill="var(--mute)">
          SITE HEALTH INDEX
        </text>
        <text x="100" y="136" textAnchor="middle" fontSize="10.5" fontWeight="700" letterSpacing="1.2" fill={COL[status]}>
          {WORD[status]}
        </text>
      </svg>
      <dl className={`grid w-full text-center ${beside ? 'gap-1.5' : 'mt-1 grid-cols-3 gap-1'}`}>
        {stats.map((s) => (
          <div key={s.label} className="rounded border border-line bg-panel-2 px-1 py-1">
            <dd className="font-mono text-[15px] font-semibold tnum" style={{ color: s.tone && s.tone !== 'normal' ? COL[s.tone] : undefined }}>
              {s.value}
            </dd>
            <dt className="text-[10.5px] leading-tight text-mute">{s.label}</dt>
          </div>
        ))}
      </dl>
    </div>
  );
}

// Topology -------------------------------------------------------------------

interface Node {
  id: string;
  x: number;
  y: number;
  label: string;
  value: string;
  status: Status;
  icon: LucideIcon;
  to: string;
}
interface Edge {
  from: string;
  to: string;
  live: boolean;
  /** Flow speed: busier feeders animate faster. */
  rate?: number;
  /** x of the vertical run, for feeders that fan out to a column. */
  mx?: number;
}

const NW = 140;
const NH = 50;

function edgePath(a: Node, b: Node, fixedMx?: number): string {
  const x1 = a.x + NW / 2;
  const y1 = a.y;
  const x2 = b.x - NW / 2;
  const y2 = b.y;
  if (Math.abs(y1 - y2) < 1) return `M${x1} ${y1} H${x2}`;
  if (x2 <= x1 + 4) {
    // Vertical drop between stacked nodes.
    const ax = a.x;
    return `M${ax} ${y1 + (y2 > y1 ? NH / 2 : -NH / 2)} V${y2 + (y2 > y1 ? -NH / 2 : NH / 2)}`;
  }
  const mx = fixedMx ?? x1 + (x2 - x1) / 2;
  return `M${x1} ${y1} H${mx - 8} Q${mx} ${y1} ${mx} ${y1 + Math.sign(y2 - y1) * 8} V${y2 - Math.sign(y2 - y1) * 8} Q${mx} ${y2} ${mx + 8} ${y2} H${x2}`;
}

/** Phone positions: grid supply and the services down the left, standby and critical supply down the right. */
const PORTRAIT: Record<string, [x: number, y: number]> = {
  grid: [85, 30],
  tx: [85, 100],
  mlvs: [85, 170],
  hvac: [85, 250],
  water: [85, 312],
  lifts: [85, 374],
  gas: [85, 436],
  fire: [85, 498],
  gen: [255, 30],
  ats: [255, 170],
  ess: [255, 250],
  ups: [255, 336],
  crit: [255, 422],
};

function portraitEdgePath(a: Node, b: Node): string {
  if (a.x === b.x) {
    const step = b.y - a.y;
    if (a.id !== 'mlvs') return `M${a.x} ${a.y + NH / 2} V${a.y + step - NH / 2}`;
    // Main board to its services: down a rail on the outer left edge.
    const left = a.x - NW / 2;
    return `M${left} ${a.y} H7 V${b.y} H${left}`;
  }
  if (a.y === b.y) return `M${a.x + NW / 2} ${a.y} H${b.x - NW / 2}`;
  // Essential bus to its services: down the gutter between the columns.
  return `M${a.x - NW / 2} ${a.y} H170 V${b.y} H${b.x + NW / 2}`;
}

function Topology({ nodes: placed, edges, portrait = false }: { nodes: Node[]; edges: Edge[]; portrait?: boolean }) {
  const nodes = portrait ? placed.map((n) => ({ ...n, x: PORTRAIT[n.id][0], y: PORTRAIT[n.id][1] })) : placed;
  const by = new Map(nodes.map((n) => [n.id, n]));
  const [w, h] = portrait ? [340, 530] : [860, 340];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={`h-auto w-full ${portrait ? 'mx-auto max-w-[460px]' : 'min-w-[640px]'}`} role="img" aria-label="Simplified power and utilities topology with live status">
      <defs>
        <pattern id="cv-grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M20 0H0V20" fill="none" stroke="var(--line)" strokeWidth="0.5" opacity="0.6" />
        </pattern>
        <filter id="cv-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="2.2" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <rect width={w} height={h} fill="url(#cv-grid)" />
      {!portrait && [
        ['SUPPLY', 76],
        ['DISTRIBUTION', 318],
        ['ESSENTIAL & CRITICAL', 558],
        ['SERVICES', 784],
      ].map(([t, x]) => (
        <text key={t} x={x} y="14" textAnchor="middle" fontSize="9" letterSpacing="1.6" fill="var(--faint)">
          {t}
        </text>
      ))}
      {edges.map((e) => {
        const a = by.get(e.from)!;
        const b = by.get(e.to)!;
        const d = portrait ? portraitEdgePath(a, b) : edgePath(a, b, e.mx);
        // The glow filter is sized from the path's bounding box, so it would hide a straight line.
        const glow = !portrait && d.includes('Q') ? 'url(#cv-glow)' : undefined;
        const col = e.live ? COL[b.status === 'normal' ? 'normal' : b.status] : 'var(--line-2)';
        return (
          <g key={`${e.from}-${e.to}`}>
            <path d={d} fill="none" stroke={col} strokeWidth={e.live ? 3 : 1.5} opacity={e.live ? 0.28 : 0.8} strokeDasharray={e.live ? undefined : '4 5'} />
            {e.live && <path d={d} className="flowfx" style={{ stroke: col, strokeWidth: 2.2, animationDuration: `${(1.1 / (e.rate ?? 1)).toFixed(2)}s` }} filter={glow} />}
          </g>
        );
      })}
      {nodes.map((n) => {
        const Icon = n.icon;
        const col = COL[n.status];
        const alarm = n.status === 'critical' || n.status === 'warning';
        return (
          <Link key={n.id} to={n.to} aria-label={`${n.label}: ${n.value}, ${WORD[n.status].toLowerCase()}`}>
            <g transform={`translate(${n.x - NW / 2} ${n.y - NH / 2})`} className="cursor-pointer [&:hover>rect:first-child]:stroke-[var(--acc)]">
              <rect width={NW} height={NH} rx="7" fill="var(--panel-2)" stroke={alarm ? col : 'var(--line-2)'} strokeWidth={alarm ? 1.6 : 1} />
              <rect width="4" height={NH - 12} x="0" y="6" rx="2" fill={col} />
              {n.status === 'critical' && <rect width={NW} height={NH} rx="7" fill="none" stroke={col} strokeWidth="2" className="blink" opacity="0.7" style={{ animationDuration: '1.4s' }} />}
              <Icon x={12} y={9} width={16} height={16} color={col} strokeWidth={2} />
              <text x="34" y="22" fontSize="13" fontWeight="600" fill="var(--ink)">
                {n.label}
              </text>
              <text x="12" y="41" fontSize="11.5" fill="var(--mute)" className="font-mono">
                {n.value}
              </text>
              <circle cx={NW - 10} cy="10" r="3.2" fill={col} className={n.status === 'normal' ? '' : 'blink'} />
            </g>
          </Link>
        );
      })}
    </svg>
  );
}

// Telemetry traces -----------------------------------------------------------

function Trace({ twin, pointId, label, icon: Icon, color }: { twin: TwinEngine; pointId: string; label: string; icon: LucideIcon; color: string }) {
  const p = twin.tel.points.get(pointId);
  const data = (twin.tel.trends.get(pointId) ?? []).slice(-90);
  const cur = twin.tel.num(pointId);
  const W = 220;
  const H = 40;
  let d = '';
  let area = '';
  if (data.length > 1) {
    const vs = data.map((s) => s.v);
    let lo = Math.min(...vs);
    let hi = Math.max(...vs);
    if (hi - lo < 1e-6) {
      lo -= 1;
      hi += 1;
    }
    const pad = (hi - lo) * 0.15;
    lo -= pad;
    hi += pad;
    const pts = data.map((s, i) => [(i / (data.length - 1)) * W, H - ((s.v - lo) / (hi - lo)) * H] as const);
    d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
    area = `${d} L${W} ${H} L0 ${H} Z`;
  }
  const last = d ? d.split(' ').slice(-2) : null;
  return (
    <div className="rounded-md border border-line bg-panel-2 px-2.5 py-2">
      <div className="flex items-center justify-between gap-2 text-[11.5px] text-mute">
        <span className="flex items-center gap-1.5">
          <Icon size={13} style={{ color }} aria-hidden /> {label}
        </span>
        <span className="hidden truncate font-mono text-[10.5px] md:inline">{pointId}</span>
      </div>
      <div className="flex items-baseline gap-1">
        <span className="font-mono text-[19px] font-semibold tnum text-ink">{Number.isFinite(cur) ? cur.toFixed(p?.decimals ?? 1) : '–'}</span>
        <span className="text-[11.5px] text-mute">{p?.unit}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-10 w-full" preserveAspectRatio="none" aria-hidden>
        <defs>
          <linearGradient id={`tr-${pointId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {area && <path d={area} fill={`url(#tr-${pointId})`} />}
        {d && <path d={d} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />}
        {last && <circle cx={Number(last[0].slice(1))} cy={Number(last[1])} r="2.6" fill={color} />}
      </svg>
    </div>
  );
}

// Assembly -------------------------------------------------------------------

/** The full view on wide screens; phones show each part as its own section so the page can order them. */
export default function CommandView({ part = 'all' }: { part?: 'all' | 'health' | 'flow' | 'readings' }) {
  const { twin, v } = useTwin();
  const m = useMemo(() => {
    void v;
    const sums = allSummaries(twin);
    const st = (id: string): Status => sums.find((s) => s.id === id)?.status ?? 'unknown';
    const e = twin.elec.s;
    const score = sums.reduce((a, s) => a + SCORE[s.status], 0) / Math.max(1, sums.length);
    const worstSt: Status = sums.some((s) => s.status === 'critical') ? 'critical' : sums.some((s) => s.status === 'warning') ? 'warning' : 'normal';
    const crit = DEPARTMENTS.filter((d) => d.critical);
    const critOk = crit.filter((d) => {
      const p = twin.deptPower.find((x) => x.departmentId === d.id);
      return !p || p.state === 'grid' || p.state === 'generator' || p.state === 'not_modelled';
    }).length;
    const open = twin.alarms.active().length;
    const ats = e.ats[0];
    const minSoc = Math.min(...e.ups.map((u) => u.soc));
    const essLive = !!e.live['ESS-DB'];
    const critLive = !!(e.live['CR-DB-1'] || e.live['CR-DB-2']);
    const tx = twin.tel.num('TX-1.loading');
    const gens = e.gens.filter((g) => g.st === 'READY').length;
    const critStatus: Status = critOk === crit.length ? 'normal' : critOk === 0 ? 'critical' : 'warning';
    const nodes: Node[] = [
      { id: 'grid', x: 76, y: 55, label: 'Grid incomer', value: e.grid ? `${Math.round(e.gridKw)} kW` : 'LOST', status: st('grid'), icon: Zap, to: '/electrical' },
      { id: 'gen', x: 76, y: 295, label: 'Generators', value: gens ? `${gens}/2 · ${Math.round(e.genKw)} kW` : `standby · ${e.gens.length} sets`, status: st('gen'), icon: Factory, to: '/electrical' },
      { id: 'tx', x: 240, y: 55, label: 'Transformer', value: e.grid ? `${Math.round(tx)}% load` : 'de-energised', status: st('tx'), icon: Cable, to: '/electrical' },
      { id: 'mlvs', x: 404, y: 55, label: 'Main LV board', value: e.live['MLVS'] ? 'energised' : 'dead', status: st('mlvs'), icon: Activity, to: '/electrical' },
      {
        id: 'ats',
        x: 404,
        y: 295,
        label: 'ATS-1',
        value: ats ? `on ${ats.pos === 'N' ? 'normal' : ats.pos === 'E' ? 'emergency' : 'neutral'}` : '–',
        status: st('ats'),
        icon: Shuffle,
        to: '/electrical',
      },
      { id: 'ess', x: 558, y: 295, label: 'Essential bus', value: essLive ? 'energised' : 'dead', status: essLive ? 'normal' : 'critical', icon: Zap, to: '/electrical' },
      { id: 'ups', x: 558, y: 205, label: 'UPS', value: `${Math.round(minSoc)}% min SoC`, status: st('ups'), icon: Battery, to: '/electrical' },
      { id: 'crit', x: 558, y: 120, label: 'Critical care', value: `${critOk}/${crit.length} areas fed`, status: critStatus, icon: HeartPulse, to: '/3d' },
      { id: 'hvac', x: 784, y: 40, label: 'HVAC', value: sums.find((s) => s.id === 'hvac')?.detail.split(' · ')[0] ?? '', status: st('hvac'), icon: Wind, to: '/hvac' },
      { id: 'water', x: 784, y: 102, label: 'Water', value: sums.find((s) => s.id === 'water')?.detail.split(' · ')[1] ?? '', status: st('water'), icon: Droplets, to: '/water' },
      { id: 'lifts', x: 784, y: 164, label: 'Lifts', value: sums.find((s) => s.id === 'lifts')?.detail ?? '', status: st('lifts'), icon: ArrowUpDown, to: '/lifts' },
      { id: 'gas', x: 784, y: 236, label: 'Medical gas', value: sums.find((s) => s.id === 'gas')?.detail.split(' · ')[0] ?? '', status: st('gas'), icon: FlaskConical, to: '/medical-gas' },
      { id: 'fire', x: 784, y: 298, label: 'Fire systems', value: sums.find((s) => s.id === 'fire')?.detail.split(' · ')[0] ?? '', status: st('fire'), icon: Flame, to: '/fire' },
    ];
    const mlvsLive = !!e.live['MLVS'];
    const edges: Edge[] = [
      { from: 'grid', to: 'tx', live: e.grid, rate: 1.4 },
      { from: 'tx', to: 'mlvs', live: e.grid && mlvsLive, rate: 1.4 },
      { from: 'mlvs', to: 'ats', live: mlvsLive && ats?.pos === 'N' },
      { from: 'gen', to: 'ats', live: e.genKw > 1, rate: 1.2 },
      { from: 'ats', to: 'ess', live: essLive },
      { from: 'ess', to: 'ups', live: essLive },
      { from: 'ups', to: 'crit', live: critLive, rate: 0.8 },
      { from: 'mlvs', to: 'hvac', mx: 700, live: mlvsLive },
      { from: 'mlvs', to: 'water', mx: 700, live: mlvsLive },
      { from: 'ess', to: 'lifts', mx: 700, live: essLive },
      { from: 'ess', to: 'gas', mx: 700, live: essLive },
      { from: 'ess', to: 'fire', mx: 700, live: essLive },
    ];
    return {
      score,
      worstSt,
      nodes,
      edges,
      stats: [
        { label: 'Critical areas fed', value: `${critOk}/${crit.length}`, tone: critStatus },
        { label: 'Systems normal', value: `${sums.filter((s) => s.status === 'normal').length}/${sums.length}`, tone: worstSt },
        { label: 'Open alarms', value: String(open), tone: (open ? 'warning' : 'normal') as Status },
      ],
    };
  }, [twin, v]);

  const traces = (
    <>
      <Trace twin={twin} pointId="GRID.kw" label="Site import" icon={Building2} color="#5b9dff" />
      <Trace twin={twin} pointId="CH-1.chw_supply" label="Chilled water supply" icon={Thermometer} color="#38bdf8" />
      <Trace twin={twin} pointId="O2-VIE.line" label="Oxygen line pressure" icon={FlaskConical} color="#a78bfa" />
      <Trace twin={twin} pointId="TK-2.level" label="Roof tank level" icon={Droplets} color="#60a5fa" />
    </>
  );

  if (part === 'health')
    return (
      <Panel title="Site health" right={<SourceBadge source="calculated" />} className="cmd-view overflow-hidden">
        <HealthGauge score={m.score} status={m.worstSt} stats={m.stats} beside />
      </Panel>
    );
  if (part === 'flow')
    return (
      <Panel title="Power and utilities flow" right={<SourceBadge source="simulated" />} className="cmd-view overflow-hidden">
        <Topology nodes={m.nodes} edges={m.edges} portrait />
        <p className="mt-2 text-[11.5px] text-faint">Flowing lines are energised feeders, dashed grey lines are dead. Tap any block to open its page.</p>
      </Panel>
    );
  if (part === 'readings')
    return (
      <Panel title="Live readings" right={<SourceBadge source="simulated" />} className="cmd-view overflow-hidden">
        <div className="grid grid-cols-2 gap-2">{traces}</div>
      </Panel>
    );
  return (
    <Panel title="Live infrastructure command view" right={<SourceBadge source="simulated" />} className="cmd-view overflow-hidden">
      <div className="grid grid-cols-1 items-center gap-4 xl:grid-cols-[220px_minmax(0,1fr)_240px]">
        <HealthGauge score={m.score} status={m.worstSt} stats={m.stats} />
        <div className="min-w-0 overflow-x-auto">
          <Topology nodes={m.nodes} edges={m.edges} />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1">
          {traces}
        </div>
      </div>
      <p className="mt-2 border-t border-line pt-1.5 text-[11.5px] text-faint">
        Simplified topology: flowing lines are energised feeders, dashed grey lines are dead. The health index is a calculated, illustrative score from subsystem status (normal 100, warning 55,
        critical 10), not an engineering standard. Click any block to open its page.
      </p>
    </Panel>
  );
}
