// Seeded pseudo-random numbers (mulberry32), so every scene run is reproducible.
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Arrival times of a Poisson process with `perSecond` events, in [startMs, endMs).
export function poissonArrivals(random: () => number, perSecond: number, startMs: number, endMs: number): number[] {
  const times: number[] = [];
  if (perSecond <= 0) return times;
  let t = startMs;
  for (;;) {
    t += (-Math.log(1 - random()) / perSecond) * 1000;
    if (t >= endMs) return times;
    times.push(Math.floor(t));
  }
}
