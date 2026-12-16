// The hello view's model (the kit's island contract: a pure model): what the
// host's output and the press's answer mean, and the status line of each hop
// of the round trip. No DOM, no Solid, no network and no clock.
import type { Files, Read } from "./source.js";

export type Login = { state: "ok"; login: string } | { state: "failed" | "unavailable"; why: string };
export interface Greeting {
  message: string;
  at: string;
  login: Login;
}
export type Step<T> = { state: "waiting" } | { state: "ok"; value: T } | { state: "failed"; why: string };
/** What the view has seen: the last run's greeting, then its press's answer. */
export interface Seen {
  output: Step<Greeting | null>;
  answer: Step<Greeting>;
}
export type HopState = "ok" | "failed" | "waiting" | "unavailable" | "skipped";
export interface Hop {
  name: string;
  state: HopState;
  text: string;
}

/** The driver's greeting in the last run's output: /out/hello.json, named relative to the out folder. */
export const GREETING = "hello.json";
/** The press that asks the driver for a greeting (the manifest's `actions`). */
export const HELLO = "hello";

export const waiting: Seen = { output: { state: "waiting" }, answer: { state: "waiting" } };

export function isGreeting(v: unknown): v is Greeting {
  if (typeof v !== "object" || v === null) return false;
  const g = v as Record<string, unknown>;
  if (typeof g.message !== "string" || typeof g.at !== "string") return false;
  const l = g.login as Record<string, unknown> | null;
  if (typeof l !== "object" || l === null) return false;
  if (l.state === "ok") return typeof l.login === "string";
  return (l.state === "failed" || l.state === "unavailable") && typeof l.why === "string";
}

/** The greeting in the host's output: none before the first run. */
export function fromOutput(r: Read<Files>): Step<Greeting | null> {
  if (r.state === "failed") return r;
  const text = r.value[GREETING];
  if (text === undefined) return { state: "ok", value: null };
  try {
    const v: unknown = JSON.parse(text);
    return isGreeting(v) ? { state: "ok", value: v } : { state: "failed", why: "not a greeting" };
  } catch {
    return { state: "failed", why: "not JSON" };
  }
}

/** The greeting in a press's answer. */
export function fromAnswer(r: Read<unknown>): Step<Greeting> {
  if (r.state === "failed") return r;
  return isGreeting(r.value) ? { state: "ok", value: r.value } : { state: "failed", why: "not a greeting" };
}

const NAMES = ["1. The view loads", "2. The view reaches the plugin", "3. The plugin reaches tehas for the login", "4. The plugin answers"] as const;

type Line = Omit<Hop, "name">;
const ok: Line = { state: "ok", text: "ok" };
const wait: Line = { state: "waiting", text: "waiting" };
const skipped: Line = { state: "skipped", text: "not reached" };
const failed = (why: string): Line => ({ state: "failed", text: `failed: ${why}` });

function loginLine(l: Login): Line {
  if (l.state === "ok") return ok;
  return l.state === "failed" ? failed(l.why) : { state: "unavailable", text: l.why };
}

/** The headline and the four hops. The view's own hop is ok: this code runs. */
export function view(seen: Seen): { headline: string; hops: Hop[] } {
  const { output, answer } = seen;
  let headline: string;
  let rest: [Line, Line, Line];
  if (output.state === "waiting") {
    headline = "Loading the greeting.";
    rest = [wait, wait, wait];
  } else if (output.state === "failed") {
    headline = "No greeting from the plugin.";
    rest = [failed(output.why), skipped, skipped];
  } else if (answer.state === "waiting") {
    headline = output.value?.message ?? "Loading the greeting.";
    rest = [ok, wait, wait];
  } else if (answer.state === "failed") {
    headline = output.value?.message ?? "No greeting from the plugin.";
    rest = [ok, skipped, failed(answer.why)];
  } else {
    headline = answer.value.message;
    rest = [ok, loginLine(answer.value.login), ok];
  }
  const lines: Line[] = [ok, ...rest];
  return { headline, hops: lines.map((h, i) => ({ name: NAMES[i] ?? "", ...h })) };
}
