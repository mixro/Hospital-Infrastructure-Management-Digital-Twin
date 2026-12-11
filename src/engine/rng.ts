/** Seeded, deterministic PRNG (mulberry32). Same seed → same sequence. */
export interface Rng {
  next(): number;
  /** Uniform in [-a, a]. */
  jitter(a: number): number;
  int(lo: number, hi: number): number;
  pick<T>(list: readonly T[]): T;
  state(): number;
}

export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    jitter: (amp) => (next() * 2 - 1) * amp,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (list) => list[Math.floor(next() * list.length)],
    state: () => a,
  };
}
