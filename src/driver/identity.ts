// Who is signed in: the viewer's login, from ctx.
//
// The grant viewer:login, which only an admin gives, by hand: turning a
// plugin on never gives it. A run started by a person's press then gets
// ctx.viewer.login, the login only, with no token. A ctx with no viewer
// means the grant was not given (or the run is no press), and the hop says
// it is not available. Never read cookies or tokens instead.

/** A clock run's schedule, every field computed by the host (api/plugin-ctx.schema.json). */
export interface Clock {
  /** The granted word, such as `clock:daily@06:00` or `every:5m`. */
  word: string;
  /** When the run was due, ISO 8601 in UTC. */
  due: string;
  /** The same moment as the host's wall time, `YYYY-MM-DDTHH:MM`, no offset. */
  local: string;
  /** The host's IANA zone, or `UTC`. */
  zone: string;
  /** The dues this one run stands for. */
  missed: number;
}

/**
 * The run's context, the JSON string `run` is called with, by
 * api/plugin-ctx.schema.json: why it started, for a press its viewer, and
 * for a clock run its schedule. Its members only ever grow, so a driver
 * ignores one it does not know. It has no action and no arguments: a press
 * does not say which action it is.
 */
export interface Ctx {
  /** `clock`, `press`, `once` and others; a word this driver does not know reads as unknown. */
  trigger: string;
  viewer?: { login?: string };
  clock?: Clock;
}

/** The ctx in the string `run` is given. A string that is no JSON object with a trigger is an error. */
export function parseCtx(text: string): Ctx {
  const v: unknown = JSON.parse(text);
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Error("ctx is no JSON object");
  if (typeof (v as { trigger?: unknown }).trigger !== "string") throw new Error("ctx has no trigger");
  return v as Ctx;
}

/** The call that gives the viewer's login, or undefined with no viewer:login. */
export function viewerLogin(ctx: Ctx): (() => string | null) | undefined {
  const viewer = ctx.viewer;
  if (viewer === undefined) return undefined;
  return () => viewer.login ?? null;
}

export const UNAVAILABLE = "not available: needs the grant viewer:login, which an admin gives by hand";

export type Login = { state: "ok"; login: string } | { state: "failed"; why: string } | { state: "unavailable"; why: string };

// GitHub's rule for a login. An answer is shown in kept state, so nothing else passes.
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

/** Asks tehas for the signed-in login through `call`, and says how it went. */
export function lookUp(call: (() => string | null) | undefined): Login {
  if (call === undefined) return { state: "unavailable", why: UNAVAILABLE };
  let login: string | null;
  try {
    login = call();
  } catch (e) {
    return { state: "failed", why: `tehas did not answer: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (login === null || login === "") return { state: "failed", why: "tehas knows no signed-in user" };
  if (!LOGIN.test(login)) return { state: "failed", why: "tehas answered something that is not a login" };
  return { state: "ok", login };
}

/** Who a run answers to: the login, or why there is none. */
export function who(call: (() => string | null) | undefined): string {
  const login = lookUp(call);
  return login.state === "ok" ? login.login : login.why;
}
