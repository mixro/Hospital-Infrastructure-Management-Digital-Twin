import { useMemo } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend, Bar, BarChart } from 'recharts';
import { fmtNum, fmtTime } from '@/lib/format';
import { useTwin, useTwinStore } from '@/store/twinStore';
import { Empty } from '.';

/** No green, amber or red here: those mean normal, warning and critical everywhere else. */
export const SERIES_COLORS = ['#5b9dff', '#ef8a62', '#4fc1c6', '#c27cf0', '#c2b25c', '#e58fb4', '#8fa3ad', '#8d7bff'];

const axis = { stroke: 'var(--faint)', fontSize: 11.5, tickLine: false } as const;
const tip = {
  contentStyle: { background: 'var(--panel)', border: '1px solid var(--line-2)', borderRadius: 6, fontSize: 12.5, color: 'var(--ink)' },
  labelStyle: { color: 'var(--mute)' },
};

/** Axis range and tick decimals. A steady value gets a minimum span, so sensor noise does not look like a swing. */
function yScale(rows: Record<string, number>[], keys: string[]): { domain: [number | 'auto', number | 'auto']; digits: number } {
  let lo = Infinity;
  let hi = -Infinity;
  for (const r of rows)
    for (const k of keys)
      if (r[k] !== undefined) {
        lo = Math.min(lo, r[k]);
        hi = Math.max(hi, r[k]);
      }
  const mid = (lo + hi) / 2;
  const min = Math.abs(mid) * 0.05;
  const digits = (span: number) => (span < 1 ? 2 : span < 10 ? 1 : 0);
  if (!(hi - lo < min)) return { domain: ['auto', 'auto'], digits: digits(hi - lo) };
  const step = 10 ** Math.floor(Math.log10(min));
  const a = Math.floor((mid - min / 2) / step) * step;
  const b = Math.ceil((mid + min / 2) / step) * step;
  return { domain: [a, b], digits: digits(b - a) };
}

/** Line chart of telemetry trend buffers (simulated clock on the x axis). */
export function TrendChart({
  series,
  height = 220,
  windowS = 600,
  unit,
  domain,
  legend = true,
}: {
  legend?: boolean;
  series: { pointId: string; label: string; color?: string }[];
  height?: number;
  windowS?: number;
  unit?: string;
  domain?: [number | 'auto', number | 'auto'];
}) {
  const { twin, v } = useTwin();
  const tz = useTwinStore((s) => s.tz);
  const data = useMemo(() => {
    void v;
    const from = twin.t - windowS;
    const map = new Map<number, Record<string, number>>();
    for (const s of series) {
      for (const p of twin.tel.trends.get(s.pointId) ?? []) {
        if (p.t < from) continue;
        const row = map.get(p.t) ?? { t: p.t };
        row[s.pointId] = p.v;
        map.set(p.t, row);
      }
    }
    return [...map.values()].sort((a, b) => a.t - b.t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [twin, v, windowS, series.map((s) => s.pointId).join()]);
  const y = yScale(data, series.map((s) => s.pointId));
  if (data.length < 2) return <Empty>Collecting trend data…</Empty>;
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 6, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--line)" vertical={false} />
          <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={(t) => fmtTime(twin.iso(t), tz).slice(0, 5)} {...axis} minTickGap={40} />
          <YAxis {...axis} width={52} domain={domain ?? y.domain} tickFormatter={(x) => fmtNum(x, domain ? 0 : y.digits)} />
          <Tooltip {...tip} labelFormatter={(t) => fmtTime(twin.iso(Number(t)), tz)} formatter={(val, name) => [`${fmtNum(Number(val), 1)}${unit ? ` ${unit}` : ''}`, series.find((s) => s.pointId === name)?.label ?? name]} />
          {legend && series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} formatter={(name) => series.find((s) => s.pointId === name)?.label ?? name} />}
          {series.map((s, i) => (
            <Line key={s.pointId} dataKey={s.pointId} stroke={s.color ?? SERIES_COLORS[i % SERIES_COLORS.length]} dot={false} strokeWidth={2} isAnimationActive={false} connectNulls />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Simple bar chart for categorical data. */
export function Bars({
  data,
  keys,
  height = 220,
  unit,
  xKey = 'name',
  stacked,
}: {
  data: Record<string, string | number>[];
  keys: { key: string; label: string; color?: string }[];
  height?: number;
  unit?: string;
  xKey?: string;
  stacked?: boolean;
}) {
  if (!data.length) return <Empty>No data.</Empty>;
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--line)" vertical={false} />
          <XAxis dataKey={xKey} {...axis} interval={data.length > 20 ? 'preserveStartEnd' : 0} minTickGap={data.length > 20 ? 24 : 0} angle={data.length > 8 && data.length <= 20 ? -35 : 0} textAnchor={data.length > 8 && data.length <= 20 ? 'end' : 'middle'} height={data.length > 8 && data.length <= 20 ? 56 : 24} />
          <YAxis {...axis} width={44} />
          <Tooltip {...tip} cursor={{ fill: 'var(--panel-2)' }} formatter={(val, name) => [`${fmtNum(Number(val), 1)}${unit ? ` ${unit}` : ''}`, keys.find((k) => k.key === name)?.label ?? name]} />
          {keys.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} formatter={(name) => keys.find((k) => k.key === name)?.label ?? name} />}
          {keys.map((k, i) => (
            <Bar key={k.key} dataKey={k.key} fill={k.color ?? SERIES_COLORS[i % SERIES_COLORS.length]} stackId={stacked ? 's' : undefined} isAnimationActive={false} radius={stacked ? 0 : [2, 2, 0, 0]} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Horizontal HTML meter row. */
export function Meter({ label, value, max = 100, unit = '%', tone = 'sim', right, narrowLabel = false }: { label: string; value: number; max?: number; unit?: string; tone?: 'ok' | 'warn' | 'crit' | 'sim' | 'off'; right?: string; narrowLabel?: boolean }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  const col = { ok: 'bg-ok', warn: 'bg-warn', crit: 'bg-crit', sim: 'bg-sim', off: 'bg-off' }[tone];
  return (
    <div className={`grid items-center gap-2 text-[12.5px] ${narrowLabel ? 'grid-cols-[3.75rem_minmax(0,1fr)_6.75rem]' : 'grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto]'}`}>
      <span className="truncate text-mute" title={label}>
        {label}
      </span>
      <span className="h-2.5 overflow-hidden rounded-sm bg-panel-2" role="meter" aria-valuenow={value} aria-valuemax={max} aria-label={label}>
        <span className={`block h-full ${col}`} style={{ width: `${pct}%` }} />
      </span>
      <span className="whitespace-nowrap text-right font-mono tnum">{right ?? `${fmtNum(value, 0)}${unit}`}</span>
    </div>
  );
}

/** Line chart for plain data rows (reports, history), unlike TrendChart which reads telemetry buffers. */
export function Series({
  data,
  keys,
  height = 240,
  unit,
  xKey = 'date',
  domain,
}: {
  data: Record<string, string | number>[];
  keys: { key: string; label: string; color?: string }[];
  height?: number;
  unit?: string;
  xKey?: string;
  domain?: [number | 'auto', number | 'auto'];
}) {
  if (!data.length) return <Empty>No data in the selected range.</Empty>;
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--line)" vertical={false} />
          <XAxis dataKey={xKey} {...axis} minTickGap={28} />
          <YAxis {...axis} width={52} domain={domain ?? ['auto', 'auto']} tickFormatter={(v) => fmtNum(Number(v), Math.abs(Number(v)) < 10 ? 1 : 0)} />
          <Tooltip {...tip} formatter={(val, name) => [`${fmtNum(Number(val), 1)}${unit ? ` ${unit}` : ''}`, keys.find((k) => k.key === name)?.label ?? name]} />
          {keys.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} formatter={(name) => keys.find((k) => k.key === name)?.label ?? name} />}
          {keys.map((k, i) => (
            <Line key={k.key} type="monotone" dataKey={k.key} stroke={k.color ?? SERIES_COLORS[i % SERIES_COLORS.length]} strokeWidth={1.8} dot={false} isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
