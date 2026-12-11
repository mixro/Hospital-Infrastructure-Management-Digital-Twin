import type { TwinEngine } from '../engine';

/** Is the electrical load (or node) that feeds this equipment energised? */
export function powered(t: TwinEngine, feed: string): boolean {
  return t.elec.s.loadOn[feed] ?? t.elec.s.live[feed] ?? false;
}

/** 0..1 daily demand profile from the simulated wall-clock hour (UTC-based, illustrative). */
export function dayProfile(iso: string): number {
  const h = new Date(iso).getUTCHours() + new Date(iso).getUTCMinutes() / 60;
  return 0.55 + 0.45 * Math.max(0, Math.sin(((h - 6) / 24) * 2 * Math.PI));
}

/** First-order approach of `v` towards `target` with time constant `tau` seconds. */
export function approach(v: number, target: number, dt: number, tau: number) {
  return v + (target - v) * Math.min(1, dt / tau);
}
