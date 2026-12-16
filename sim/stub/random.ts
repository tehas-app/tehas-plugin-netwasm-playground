// The stub's random values: fresh on every call, and repeatable from a seed
// for the tests. Everything it makes is clearly test data: a login is
// `test-user-<hex>`, and a time falls in the year 2000.

export interface Random {
  /** A whole number in [0, 2^32). */
  next(): number;
  /** `n` hex digits. */
  hex(n: number): string;
  /** A moment in the year 2000, UTC. */
  time(): Date;
}

const Y2000 = Date.UTC(2000, 0, 1);
const YEAR_MS = 366 * 24 * 3600 * 1000;

/** mulberry32: small and good enough for test data. Never for secrets. */
export function random(seed?: number): Random {
  let s = (seed ?? crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  return {
    next,
    hex: (n) => Array.from({ length: n }, () => (next() & 15).toString(16)).join(""),
    time: () => new Date(Y2000 + (next() % YEAR_MS)),
  };
}

/** Fills each `{hex<n>}` in a stub value with fresh random hex. */
export function fill(template: string, r: Random): string {
  return template.replace(/\{hex(\d)\}/g, (_, n: string) => r.hex(Number(n)));
}
