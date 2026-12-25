import { useEffect, useLayoutEffect, useRef } from 'react';
import { source } from '@/store/twinStore';

/**
 * One shared animation loop for every moving part on the plant diagrams. Parts add up their own
 * motion from their current speed, so a pump that slows down turns slower instead of jumping.
 * Motion stops when the simulation is paused or the user prefers reduced motion.
 */
type Tick = (dt: number) => void;
const parts = new Set<Tick>();
let raf = 0;
let last = 0;
export const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function loop(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (source.clock.playing) for (const p of parts) p(dt);
  for (const g of glides) g(dt);
  raf = parts.size || glides.size ? requestAnimationFrame(loop) : 0;
}
function wake() {
  if (raf) return;
  last = performance.now();
  raf = requestAnimationFrame(loop);
}

/** Typical time between twin updates, in seconds. */
let gap = 0.5;
let emitted = 0;
source.subscribe(() => {
  const now = performance.now();
  const d = (now - emitted) / 1000;
  emitted = now;
  if (d > 0.05 && d < 1) gap += (d - gap) * 0.3;
});

/**
 * Values that move at a steady pace from one twin update to the next. The move lasts slightly longer
 * than the time between updates, so a part does not stop and start while it waits for the next one.
 */
export class Glide {
  now: number[];
  private from: number[];
  private to: number[];
  private t = 0;
  private dur = 0;
  constructor(at: readonly number[]) {
    this.now = [...at];
    this.from = this.now;
    this.to = this.now;
  }
  /** Set where to go. `jump` goes there at once. */
  aim(to: readonly number[], jump = reducedMotion) {
    if (!jump && to.every((v, i) => v === this.to[i])) return;
    this.from = this.now;
    this.to = [...to];
    this.t = 0;
    this.dur = jump ? 0 : gap * 1.15;
    if (jump) this.now = this.to;
  }
  /** Move on by dt seconds. Returns true while there is still some way to go. */
  step(dt: number): boolean {
    if (this.now === this.to) return false;
    this.t += dt;
    const k = this.dur > 0 ? this.t / this.dur : 1;
    this.now = k >= 1 ? this.to : this.from.map((a, i) => a + (this.to[i] - a) * k);
    return k < 1;
  }
}
const glides = new Set<Tick>();

/** Runs `apply` with values that glide to `target`. `apply` sets attributes that React does not set itself. */
export function useGlide(target: readonly number[], apply: (now: readonly number[]) => void) {
  const glide = useRef<Glide | null>(null);
  const ref = useRef(apply);
  const fn = useRef<Tick | null>(null);
  useLayoutEffect(() => {
    ref.current = apply;
    const g = (glide.current ??= new Glide(target));
    g.aim(target);
    apply(g.now);
    const tick = (fn.current ??= (dt) => {
      if (!glide.current!.step(dt)) glides.delete(tick);
      ref.current(glide.current!.now);
    });
    glides.add(tick);
    wake();
  });
  useEffect(
    () => () => {
      if (fn.current) glides.delete(fn.current);
    },
    [],
  );
}

export function useMotion(tick: Tick, active: boolean) {
  const ref = useRef(tick);
  useEffect(() => {
    ref.current = tick;
  });
  useEffect(() => {
    if (!active || reducedMotion) return;
    const fn: Tick = (dt) => ref.current(dt);
    parts.add(fn);
    wake();
    return () => {
      parts.delete(fn);
    };
  }, [active]);
}
