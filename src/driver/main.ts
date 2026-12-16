// The driver's entry, and its one shell module: every host call is made
// here, and the other modules stay pure. `run` takes the ctx as a JSON
// string and answers a JSON string, synchronously. One run does one verb,
// by ctx.trigger:
//
// - "once" (and any trigger this driver does not know): `modules` — it
//   writes /out/corpus.json for the inspector view (the measured facts, the
//   audit verdicts, the rule table, and the small fixtures' bytes as base64
//   for the view's in-browser parser) and stamps /state/last-inspect.json
//   with a CRC-32 the wasm computes (the grant keep);
// - "press": `explain` read aloud — the answer for the pressing view: every
//   row's verdict with the spec rule named. A press's result is the shared
//   output's twin, never the output itself, so a press writes nothing but
//   the who-and-when of the inspection in /state/last-inspect.json, and it
//   records the viewer's login there (the grant viewer:login, which an
//   admin gives by hand; with no grant the state says so honestly);
// - "clock": this plugin asks no clock, so a clock run answers that it did
//   nothing. An answer is never an error: the host retried what failed.
//
// A failed host call throws an Error whose `payload` is {tag, val}; the tag
// is what a driver tells failures apart by, never the message.
import { fs, log, wasm } from "tehas";
import { corpusFacts } from "./corpus.data.js";
import { type Ctx, parseCtx, viewerLogin, who } from "./identity.js";
import { embeds, explainAll, modules } from "./inspect.js";

const CORPUS_OUT = "/out/corpus.json";
const INSPECT_STATE = "/state/last-inspect.json";

/** The tag of a host error, or null for any other throw. */
const tagOf = (e: unknown): string | null => {
  const p = (e as { payload?: { tag?: unknown } } | null)?.payload;
  return typeof p?.tag === "string" ? p.tag : null;
};
/** Why a call failed: a host error's tag then its text; the tag alone decides what it is. */
const reason = (e: unknown) => {
  const tag = tagOf(e);
  if (tag === null) return e instanceof Error ? e.message : String(e);
  const val = (e as { payload: { val?: unknown } }).payload.val;
  return typeof val === "string" && val !== "" ? `${tag}: ${val}` : tag;
};
const json = (v: unknown) => new TextEncoder().encode(`${JSON.stringify(v, null, 2)}\n`);

function write(path: string, v: unknown): void {
  try {
    fs.write(path, json(v));
  } catch (e) {
    const err = new Error(`could not write ${path}: ${reason(e)}`) as Error & { payload?: { tag: string; val?: unknown } };
    // A driver tells host failures apart by the tag, never the message, so
    // the host's tag rides along on the plain-language error.
    const payload = (e as { payload?: { tag?: unknown; val?: unknown } } | null)?.payload;
    if (payload && typeof payload.tag === "string") err.payload = { tag: payload.tag, val: payload.val };
    throw err;
  }
}

/** The CRC-32 of `bytes`, computed inside the manifest's own compute module. */
function crcOf(bytes: Uint8Array): number {
  try {
    const mod = wasm.load("playground");
    const OFFSET = 4096; // inside the module's 64 KiB arena, clear of anything else
    mod.copyIn(OFFSET, bytes);
    const out = mod.call("crc32_of", new Float64Array([OFFSET, bytes.length]))[0];
    if (out === undefined) throw new Error("crc32_of returned no result");
    return out >>> 0;
  } catch (e) {
    throw new Error(`could not checksum through wasm: ${reason(e)}`);
  }
}

interface LastInspect {
  at: string;
  trigger: string;
  /** The signed-in login for a press, or why there is none. */
  who: string;
  rows: number;
  corpusBytes: number;
  /** CRC-32 of the row table, through the manifest's compute module. */
  checksum: number;
}

function stamp(trigger: string, who: string): LastInspect {
  const report = modules();
  const table = JSON.stringify(report.rows.map((r) => `${r.entry}:${r.sha256}:${r.verdict}`));
  return {
    at: new Date().toISOString(),
    trigger,
    who,
    rows: report.rows.length,
    corpusBytes: report.totalBytes,
    checksum: crcOf(new TextEncoder().encode(table)),
  };
}

/** Who the run answers to: the viewer's login, or why there is none. */
function whoOf(ctx: Ctx): string {
  return who(viewerLogin(ctx));
}

export function modulesRun(ctx: Ctx): unknown {
  const report = { ...modules(), embeds: embeds(), checksumOf: stamp("once", "host run") };
  write(CORPUS_OUT, report);
  write(INSPECT_STATE, stamp("once", "host run"));
  log.log(`modules: wrote ${CORPUS_OUT} (${report.rows.length} rows, ${report.totalBytes} bytes of corpus)`);
  void ctx;
  return { rows: report.rows.length, totalBytes: report.totalBytes };
}

export function inspectRun(ctx: Ctx): unknown {
  // A press writes nothing to /out: its result is the answer. The kept
  // state records the inspection and who it was for.
  const who = whoOf(ctx);
  write(INSPECT_STATE, stamp("press", who));
  const rows = explainAll();
  log.log(`inspect: answered a press (${rows.length} rows, login: ${who})`);
  return { kind: "inspect", for: who, rows };
}

/** The ctx's work for its trigger: the answer, as data. */
export function work(ctx: Ctx): unknown {
  if (ctx.trigger === "press") return inspectRun(ctx);
  if (ctx.trigger === "clock") return { ok: "no scheduled work: this plugin asks no clock" };
  return modulesRun(ctx);
}

/** Runs once: the ctx in as JSON text, the answer out as JSON text. */
export function run(ctx: string): string {
  return JSON.stringify(work(parseCtx(ctx)));
}

void corpusFacts; // the generated table is read through inspect.ts; this names the dependency
