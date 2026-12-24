import type { TrendSample } from '@/domain/types';

/** Small trend line. `span` is the smallest range drawn, so steady readings look steady. */
export default function Spark({ data, tone, h = 34 }: { data: TrendSample[]; tone?: string; h?: number }) {
  if (data.length < 2) return <div style={{ height: h }} />;
  const W = 200;
  const step = Math.max(1, Math.floor(data.length / 100));
  const vs = data.filter((_, i) => i % step === 0 || i === data.length - 1);
  let lo = Math.min(...vs.map((s) => s.v));
  let hi = Math.max(...vs.map((s) => s.v));
  const min = Math.max(0.2, Math.abs(hi + lo) * 0.03);
  if (hi - lo < min) {
    const m = (hi + lo) / 2;
    lo = m - min / 2;
    hi = m + min / 2;
  }
  const t0 = vs[0].t;
  const dt = vs[vs.length - 1].t - t0 || 1;
  const d = vs.map((s, i) => `${i ? 'L' : 'M'}${(((s.t - t0) / dt) * W).toFixed(1)} ${(h - 3 - ((s.v - lo) / (hi - lo)) * (h - 6)).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${h}`} preserveAspectRatio="none" className="block w-full" style={{ height: h }} aria-hidden>
      <path d={`M0 ${h - 1} H${W}`} stroke="var(--line)" vectorEffect="non-scaling-stroke" />
      <path d={d} fill="none" stroke={tone ?? 'var(--mute)'} strokeWidth={1.6} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}
