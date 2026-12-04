// Seeded PRNG (mulberry32). Every random choice in the engine goes through this, so (instance, seed) always
// reproduces the same schedule (INV-8). Same generator as the spike, so results match it bit for bit.
export type Rand = () => number;
export function mulberry32(seed: number): Rand {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const randInt = (rand: Rand, n: number) => Math.floor(rand() * n);
