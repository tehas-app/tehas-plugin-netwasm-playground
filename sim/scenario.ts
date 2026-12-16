// A scenario: stub data in sim/scenarios/<name>.json, played through the real
// driver on the stub: a run by hand, three timed runs, each with a
// ctx.clock, and a press. Its result is the stub host's plan: the output files it pushes
// and the answer to the press.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Plan } from "./gate.ts";
import { root } from "./root.ts";
import { clockContext, useClock } from "./stub/clock.ts";
import { failIdentity } from "./stub/identity.ts";
import { fill, random } from "./stub/random.ts";
import { stand } from "./stub/state.ts";
import { manifestAsks } from "./stub/tehas.ts";

export interface Scenario {
  what: string;
  /**
   * The viewer's login a press's run gets in ctx (null: no viewer in ctx,
   * as when the admin has not given viewer:login), or an error tehas
   * answers with.
   * Each `{hex<n>}` is filled with fresh random hex on every call, and a
   * value must start with `test-`.
   */
  identity: { login: string | null } | { error: string };
  /** "down": the host cannot reach the plugin, and says so on the port. */
  backend: "up" | "down";
  /** The hop states the view should show, in order. */
  expect: string[];
}

const dir = path.join(root, "sim", "scenarios");

export const SCENARIOS = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.slice(0, -5))
  .sort();

const MARK = "test-";

export function load(name: string): Scenario {
  if (!SCENARIOS.includes(name)) throw new Error(`no scenario ${name}; there are ${SCENARIOS.join(", ")}`);
  const s = JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), "utf8")) as Scenario;
  const value = "error" in s.identity ? s.identity.error : s.identity.login;
  if (value !== null && !value.startsWith(MARK)) throw new Error(`${name}.json: a stub value must start with ${MARK}: ${value}`);
  return s;
}

/** Runs the driver under `scenario` and gives the stub host's plan. */
export async function play(scenario: Scenario, seed?: number): Promise<Plan> {
  if (scenario.backend === "down") return { output: { error: { code: "down", text: "test-error: the plugin is not running" } } };
  const r = random(seed);
  const id = scenario.identity;
  // A press's run gets the viewer's login in ctx with the grant viewer:login,
  // and no viewer without it. The ctx never holds a null.
  const viewer = "error" in id ? { login: "test-user-error" } : id.login === null ? undefined : { login: fill(id.login, r) };
  const press = viewer ? { trigger: "press", viewer } : { trigger: "press" };
  failIdentity("error" in id ? fill(id.error, r) : null);
  stand.reset();
  const restore = useClock(r);
  const realRandom = Math.random;
  // The operator answers the engine's random; here the stub.
  Math.random = () => r.next() / 2 ** 32;
  let result: unknown;
  try {
    // bin/sim runs each play in a fresh process, so a rebuild is picked up.
    const url = `${pathToFileURL(path.join(root, "dist", "driver", "main.js")).href}?play=${Date.now()}`;
    const { run } = (await import(url)) as typeof import("#dist/driver/main.js");
    // Each run starts its own model budget, as each run on the host does.
    // The ctx goes in as JSON text and the answer comes out as JSON text.
    const once = (ctx: Record<string, unknown> & { trigger: string }): unknown => {
      stand.newRun(ctx.trigger);
      return JSON.parse(run(JSON.stringify(ctx)));
    };
    once({ trigger: "once" });
    // The host computes each clock run's ctx.clock; the stub makes one of test data.
    for (let i = 0; i < 3; i++) {
      const clock = clockContext(manifestAsks(), r);
      once(clock ? { trigger: "clock", clock } : { trigger: "clock" });
    }
    result = once(press);
  } finally {
    Math.random = realRandom;
    restore();
    failIdentity(null);
  }
  const files: Record<string, string> = {};
  // The output's files are named relative to the run's out folder.
  for (const [p, bytes] of stand.files) if (p.startsWith("/out/")) files[p.slice("/out/".length)] = new TextDecoder().decode(bytes);
  return { output: { files }, answer: { result } };
}
