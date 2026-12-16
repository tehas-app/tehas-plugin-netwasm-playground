// The stub of the driver's identity seam, src/driver/identity.ts: the real
// one, unless a scenario makes tehas fail to answer. The resolve hook puts it
// in the real one's place for the driver.
import { type Ctx, viewerLogin as real } from "#dist/driver/identity.js";

// The ctx parser and the who answer are the real ones: a scenario fails
// the login, never the ctx or the wording.
export { parseCtx, who, lookUp, UNAVAILABLE } from "#dist/driver/identity.js";

let failure: string | null = null;

/** Makes every login call throw `why`, or, with null, answer as the real one. */
export function failIdentity(why: string | null): void {
  failure = why;
}

export function viewerLogin(ctx: Ctx): (() => string | null) | undefined {
  const why = failure;
  if (why === null) return real(ctx);
  return () => {
    throw new Error(why);
  };
}
