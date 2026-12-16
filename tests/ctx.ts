// How a test runs the driver: `run` takes the ctx as JSON text and answers
// JSON text, as the host's world gives it, so a test hands it an object and
// reads the answer back as data.
import { run } from "#dist/driver/main.js";

/** Runs the driver with `ctx` as JSON, and parses its JSON answer. */
export const go = (ctx: Record<string, unknown>): unknown => JSON.parse(run(JSON.stringify(ctx)));

/** A check for `assert.throws`: the error is a host error with this tag, as a driver tells failures apart. */
export const tagged =
  (tag: string) =>
  (e: unknown): boolean =>
    (e as { payload?: { tag?: unknown } } | null)?.payload?.tag === tag;
