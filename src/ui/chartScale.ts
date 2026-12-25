/** Axis arithmetic for the live trend chart. */
type Row = Record<string, number>;

/** Round tick spacing (1, 2, 2.5 or 5 times a power of ten) that splits `span` into about `n` parts. */
export function niceStep(span: number, n: number): number {
  const raw = span / n;
  const p = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 2.5, 5].find((k) => k * p >= raw * 0.999) ?? 10) * p;
}

/** Vertical range and ticks. A steady value gets a minimum span, so sensor noise does not look like a swing. */
export function niceScale(rows: Row[], keys: string[], domain: [number | 'auto', number | 'auto'] = ['auto', 'auto']): { lo: number; hi: number; ticks: number[]; digits: number } {
  let lo = Infinity;
  let hi = -Infinity;
  for (const r of rows)
    for (const k of keys)
      if (r[k] !== undefined) {
        lo = Math.min(lo, r[k]);
        hi = Math.max(hi, r[k]);
      }
  if (lo > hi) [lo, hi] = [0, 1];
  const mid = (lo + hi) / 2;
  const min = Math.abs(mid) * 0.05 || 1;
  if (hi - lo < min) [lo, hi] = [mid - min / 2, mid + min / 2];
  const from = domain[0] === 'auto' ? lo : domain[0];
  const to = domain[1] === 'auto' ? Math.max(hi, from + min) : domain[1];
  const step = niceStep(to - from, 4);
  const bottom = domain[0] === 'auto' ? Math.floor(from / step + 1e-9) * step : from;
  const top = domain[1] === 'auto' ? Math.ceil(to / step - 1e-9) * step : to;
  const ticks: number[] = [];
  for (let i = Math.ceil(bottom / step - 1e-9); i * step <= top + step * 1e-6; i++) ticks.push(Number((i * step).toPrecision(12)));
  const digits = [0, 1, 2, 3].find((d) => Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) < 1e-6) ?? 3;
  return { lo: bottom, hi: top, ticks, digits };
}

const MINUTES = [1, 2, 5, 10, 15, 30, 60, 120, 240, 360, 720];

/** Times to label, in seconds after the start, on whole minutes of the clock. At most about `max` of them. */
export function timeTicks(startMs: number, spanS: number, max: number): number[] {
  const step = (MINUTES.find((m) => spanS / (m * 60) <= Math.max(1, max)) ?? 1440) * 60;
  const start = startMs / 1000;
  const out: number[] = [];
  for (let t = Math.ceil(start / step) * step - start; t <= spanS; t += step) out.push(t);
  return out.length ? out : [0];
}

/** Index of the row closest in time. */
export function nearest(rows: Row[], t: number): number {
  let a = 0;
  let b = rows.length - 1;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (rows[m].t < t) a = m;
    else b = m;
  }
  return t - rows[a].t <= rows[b].t - t ? a : b;
}
