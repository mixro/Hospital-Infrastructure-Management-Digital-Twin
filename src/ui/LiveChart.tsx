import { useLayoutEffect, useRef, useState } from 'react';
import { fmtNum, fmtTime } from '@/lib/format';
import { nearest, niceScale, timeTicks } from './chartScale';

export interface LiveSeries {
  id: string;
  label: string;
  color: string;
}

const LEFT = 52;
const RIGHT = 12;
const TOP = 6;
const AXIS = 26;

/**
 * Trend line chart for live data. It is plain SVG, because it is drawn again all day long while other
 * things move on the page: one update takes well under a frame, where a full chart library takes several.
 */
export default function LiveChart({
  rows,
  series,
  height,
  unit,
  domain,
  legend,
  tz,
  iso,
}: {
  /** Samples in time order; `t` is the simulated time and the other keys are series ids. */
  rows: Record<string, number>[];
  series: LiveSeries[];
  height: number;
  unit?: string;
  domain: [number | 'auto', number | 'auto'];
  legend: boolean;
  tz: string;
  iso: (t: number) => string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [{ width, h }, setSize] = useState({ width: 0, h: 0 });
  const [at, setAt] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const read = () => setSize({ width: el.clientWidth, h: el.clientHeight });
    read();
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const showLegend = legend && series.length > 1;
  const x0 = LEFT;
  const x1 = Math.max(x0 + 10, width - RIGHT);
  const y1 = Math.max(TOP + 10, h - AXIS);
  const t0 = rows[0].t;
  const t1 = rows[rows.length - 1].t;
  const y = niceScale(rows, series.map((s) => s.id), domain);
  const px = (t: number) => x0 + ((t - t0) / (t1 - t0 || 1)) * (x1 - x0);
  const py = (v: number) => y1 - ((v - y.lo) / (y.hi - y.lo)) * (y1 - TOP);
  const line = (id: string) => {
    let d = '';
    for (const r of rows) if (r[id] !== undefined) d += `${d ? 'L' : 'M'}${px(r.t).toFixed(1)} ${py(Math.max(y.lo, Math.min(y.hi, r[id]))).toFixed(1)}`;
    return d;
  };
  // The pointed-at time is kept, not the row, so the reading stays put while new samples arrive.
  const row = at === null ? null : rows[nearest(rows, at)];
  const rx = row ? px(row.t) : 0;

  return (
    <div style={{ height }} className="flex w-full flex-col">
      <div ref={box} className="relative min-h-0 flex-1 overflow-hidden">
        {width > 0 && (
          <svg
            width={width}
            height={h}
            className="block"
            role="img"
            aria-label={`Trend of ${series.map((s) => s.label).join(', ')}${unit ? ` in ${unit}` : ''}`}
            onPointerMove={(e) => {
              const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
              setAt(t0 + ((Math.max(x0, Math.min(x1, x)) - x0) / (x1 - x0)) * (t1 - t0));
            }}
            onPointerLeave={() => setAt(null)}
          >
            <g fontSize={11.5} fill="var(--faint)">
              {y.ticks.map((v) => (
                <g key={v}>
                  <path d={`M${x0} ${py(v)} H${x1}`} stroke="var(--line)" />
                  <text x={x0 - 7} y={py(v) + 4} textAnchor="end">
                    {fmtNum(v, y.digits)}
                  </text>
                </g>
              ))}
              <path d={`M${x0} ${TOP} V${y1} H${x1}`} fill="none" stroke="var(--faint)" />
              {timeTicks(Date.parse(iso(t0)), t1 - t0, (x1 - x0) / 72).map((s) => (
                <text key={s} x={px(t0 + s)} y={y1 + 17} textAnchor="middle">
                  {fmtTime(iso(t0 + s), tz).slice(0, 5)}
                </text>
              ))}
            </g>
            {series.map((s) => (
              <path key={s.id} d={line(s.id)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
            ))}
            {row && (
              <g pointerEvents="none">
                <path d={`M${rx} ${TOP} V${y1}`} stroke="var(--line-2)" />
                {series.map((s) => row[s.id] !== undefined && <circle key={s.id} cx={rx} cy={py(row[s.id])} r={3.5} fill={s.color} stroke="var(--panel)" strokeWidth={1.5} />)}
              </g>
            )}
          </svg>
        )}
        {row && (
          <div
            className="pointer-events-none absolute top-2 z-10 whitespace-nowrap rounded-md border border-line-2 bg-panel px-2.5 py-1.5 text-[12.5px] text-ink"
            style={rx > width / 2 ? { right: width - rx + 10 } : { left: rx + 10 }}
          >
            <div className="text-mute">{fmtTime(iso(row.t), tz)}</div>
            {series.map(
              (s) =>
                row[s.id] !== undefined && (
                  <div key={s.id} style={{ color: s.color }}>
                    {s.label}: {fmtNum(row[s.id], 1)}
                    {unit ? ` ${unit}` : ''}
                  </div>
                ),
            )}
          </div>
        )}
      </div>
      {showLegend && (
        <div className="flex flex-wrap items-center justify-center gap-x-3 pt-0.5 text-[12px]">
          {series.map((s) => (
            <span key={s.id} className="flex max-w-full items-center gap-1.5" style={{ color: s.color }}>
              <span className="h-0.5 w-3.5 shrink-0" style={{ background: s.color }} aria-hidden />
              <span className="truncate" title={s.label}>
                {s.label}
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
