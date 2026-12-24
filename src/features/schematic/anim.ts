import { useEffect, useRef } from 'react';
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
  raf = parts.size ? requestAnimationFrame(loop) : 0;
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
    if (!raf) {
      last = performance.now();
      raf = requestAnimationFrame(loop);
    }
    return () => {
      parts.delete(fn);
    };
  }, [active]);
}
