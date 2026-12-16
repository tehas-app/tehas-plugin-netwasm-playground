// The stub of the `tehas` module, for the simulator and the tests, on the
// author's machine only. The one owner of the stub: bin/sim and tests/ both
// use it, so they cannot drift apart.
//
// It is not tehas's fake. Its shapes are those of the generated types in
// src/tehas.d.ts (the tehas:plugin 2.0.0 world), and it answers only the
// calls the driver makes: fs.read, write, remove, list and stat; git.head,
// defaultBranch, tree, blob, show, diff, log, files, status and isAncestor
// for a driver with `product` or `history`; model.chat; run.module;
// wasm.load(name) for a module the manifest lists; and log.log(line).
// Nothing else exists here. Every failed call throws an Error with a
// `payload` of {tag, val}, as the host's do, and the stub's message says
// why; a driver tells failures apart by the tag. Whether the operator words
// its paths, tags and messages the same is UNVERIFIED: no operator ships
// with tehas 2.1.0-beta.3.
//
// /product is read-only, needs `product` or `history`, and is one view with
// git.*: a narrow view, its left-out paths gone. /history holds the history
// grant's raw sources, read-only. /out is always writable; /state stands for
// the grant keep. A `feed:<name>` or `live:<name>` input is read-only at
// /feed/<name>.json or /live/<name>.json: tehas writes the input, and the
// plugin reads it with fs.read. The tests and the simulator put an input in
// stand.files before a run. A live name is one of the closed list, a run
// reads each at most 10 times, and fs.list("/live") lists only the granted
// names.
import { createHash } from "node:crypto";
import fs_ from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { LIVE_NAMES, LIVE_READS } from "../../scripts/grants.ts";
import { root } from "../root.ts";
import { stand } from "./state.ts";

/** The stub's own refusals, told apart from a module's own errors by identity, not by text. */
const ours = new WeakSet<Error>();
type Tag = "not-granted" | "refused" | "missing" | "budget" | "too-large" | "timeout" | "unavailable";
/** The tag a message's opening names, as the host's error kinds do. */
function tagFor(message: string): Tag {
  if (/^(not found|no input)/.test(message)) return "missing";
  if (/^spent/.test(message)) return "budget";
  if (/^not granted: .* has \.\./.test(message)) return "refused";
  if (/^not granted/.test(message)) return "not-granted";
  return "refused";
}
/** An error the way the host throws one: an Error whose `payload` is {tag, val}. */
function fail(message: string, tag: Tag = tagFor(message)): Error {
  const e = Object.assign(new Error(message), { payload: { tag, val: message } });
  ours.add(e);
  return e;
}

const INPUT = /^\/(feed|live)\/([a-z-]{1,16})\.json$/;
/** Where a run leaves the issue draft the host offers a person to file. */
const DRAFT = "/out/_tehas/draft.json";

/** The grants the run has: stand.asks when a test sets them, else the manifest's. */
function asks(): string[] {
  return stand.asks ?? manifestAsks();
}

/** The grants the manifest in `dir` asks for. */
export function manifestAsks(dir = root): string[] {
  const manifest = JSON.parse(fs_.readFileSync(path.join(dir, "tehas-plugin.json"), "utf8")) as { asks?: string[] };
  return manifest.asks ?? [];
}

/**
 * The raw sources the `history` grant mounts read-only at /history/<name>
 * (head.json, tags.json, log.jsonl, changed.json, changelog.md): core's
 * wiki-collect makes them (floating spec part 5). From stand.historyFiles.
 */
const HISTORY_DIR = "/history/";
function historyGranted(path: string): void {
  if (path.includes("..")) throw fail(`not granted: ${path} has ..`);
  if (!asks().includes("history")) throw fail(`not granted: ${path} needs history`);
}

/** True when the run may read the product's tree: `product` or `history`. */
const readsProduct = () => asks().some((a) => a === "product" || a === "history");

/** Throws unless the run may touch `path`: /out always, /state with keep. Each refusal names why. */
function refuse(path: string): void {
  if (path.includes("..")) throw fail(`not granted: ${path} has ..`);
  if (path.startsWith("/out/")) return;
  if (path.startsWith("/state/")) {
    if (!asks().includes("keep")) throw fail(`not granted: ${path} needs keep`);
    return;
  }
  throw fail(`not granted: ${path} is outside /out, /state and the inputs`);
}

/**
 * The paths the narrow view leaves out (normative part 5): secrets and .git/,
 * plus a repository's own stand.repo.leftOut. Absent from every fs.* and
 * git.* answer, at every commit.
 */
const LEFT_OUT = [
  /(^|\/)\.env(\.[^/]*)?$/,
  /\.(pem|key|p12|keystore)$/,
  /(^|\/)(id_rsa|id_ed25519)[^/]*$/,
  /(^|\/)credentials[^/]*$/,
  /(^|\/)\.(npmrc|pypirc|netrc)$/,
  /(^|\/)\.git(\/|$)/,
];
const leftOut = (rel: string) => LEFT_OUT.some((r) => r.test(rel)) || stand.repo.leftOut.some((x) => rel === x || rel.startsWith(x.replace(/\/?$/, "/")));

/**
 * The product's tree as the run sees it, path relative to its root: the head
 * commit of stand.repo when one is set, else stand.files under /product/. One
 * view for fs.* and git.*, with the left-out paths gone.
 */
function productView(): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  if (stand.repo.head) {
    for (const [rel, data] of Object.entries(treeOf(stand.repo.head))) if (!leftOut(rel)) out.set(rel, data);
  } else {
    for (const [p, data] of stand.files) if (p.startsWith("/product/") && !leftOut(p.slice(9))) out.set(p.slice(9), data);
  }
  return out;
}

export const fs = {
  read(path: string): Uint8Array {
    const inputOf = INPUT.exec(path);
    if (inputOf) {
      // An input says which of three it is, so a test that passes knows it
      // read an input that was there: not granted, granted but with nothing
      // behind it (the operator has none), or the input.
      const [, kind, name = ""] = inputOf;
      const grant = `${kind}:${name}`;
      const live = kind === "live";
      if (live && !LIVE_NAMES.includes(name)) throw fail(`not granted: ${path}: ${name} is no live name`);
      if (!asks().includes(grant)) throw fail(`not granted: ${path} needs ${grant}`);
      if (live) {
        const reads = (stand.liveReads.get(name) ?? 0) + 1;
        if (reads > LIVE_READS) throw fail(`spent: ${path} was read ${LIVE_READS} times this run, the most a run reads one live name`);
        stand.liveReads.set(name, reads);
      }
      const data = stand.files.get(path);
      // A live input's error is exactly the host's; a feed's adds the stub's hint.
      if (!data) throw fail(live ? `no input: ${path}` : `no input: ${path}; the stub has nothing behind ${grant} (set it in stand.files)`);
      return data;
    }
    if (path.startsWith(HISTORY_DIR)) {
      historyGranted(path);
      const name = path.slice(HISTORY_DIR.length);
      if (!name || name.includes("/")) throw fail(`not found: ${path}`);
      const text = stand.historyFiles.get(name);
      if (text === undefined) throw fail(`no input: ${path}; the stub has nothing behind history (set stand.historyFiles)`);
      return new TextEncoder().encode(text);
    }
    if (`${path}/`.startsWith("/product/")) {
      productGranted(path);
      const data = productView().get(path.slice(9));
      if (!data) throw fail(`not found: ${path}`);
      return data;
    }
    refuse(path);
    const data = stand.files.get(path);
    if (!data) throw fail(`not found: ${path}`);
    return data;
  },
  /** The entries under a directory of /product, /state or /out, sorted by path; under /live, the granted names. Each path is the directory's own path and the name. */
  list(path: string, recursive: boolean): { path: string; kind: "file" | "dir" | "other" }[] {
    const dir = path.endsWith("/") ? path : `${path}/`;
    const entry = (p: string, kind: "file" | "dir"): { path: string; kind: "file" | "dir" } => ({ path: p, kind });
    if (dir === "/live/") {
      const names = LIVE_NAMES.filter((n) => asks().includes(`live:${n}`))
        .map((n) => `/live/${n}.json`)
        .sort();
      if (names.length === 0) throw fail("not granted: /live needs a live:<name> grant");
      return names.map((p) => entry(p, "file"));
    }
    let keys: string[];
    if (dir === HISTORY_DIR) {
      historyGranted(path);
      keys = [...stand.historyFiles.keys()].map((n) => `${HISTORY_DIR}${n}`);
      if (keys.length === 0) throw fail(`not found: ${path}`);
    } else if (dir.startsWith("/product/")) {
      productGranted(path);
      keys = [...productView().keys()].map((r) => `/product/${r}`);
    } else {
      refuse(dir);
      keys = [...stand.files.keys()];
    }
    if (keys.includes(path)) throw fail(`not a directory: ${path}`, "refused");
    const out = new Map<string, "file" | "dir">();
    for (const p of keys) {
      if (!p.startsWith(dir)) continue;
      const parts = p.slice(dir.length).split("/");
      for (let n = 1; n <= parts.length; n++) {
        if (n > 1 && !recursive) break;
        const at = `${dir}${parts.slice(0, n).join("/")}`;
        out.set(at, n === parts.length ? "file" : "dir");
      }
    }
    out.delete(dir);
    if (out.size === 0) throw fail(`not found: ${path}`);
    return [...out].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([p, kind]) => entry(p, kind));
  },
  /** A path's kind, size and modified time, or a throw when it isn't there. The stub's files have no clock: mtimeMs is 0. */
  stat(path: string): { kind: "file" | "dir" | "other"; size: number; mtimeMs: number } {
    const dir = path.endsWith("/") ? path : `${path}/`;
    if (dir.startsWith(HISTORY_DIR)) {
      historyGranted(path);
      if (dir === HISTORY_DIR) {
        if (stand.historyFiles.size > 0) return { kind: "dir", size: 0, mtimeMs: 0 };
        throw fail(`not found: ${path}`);
      }
      const text = stand.historyFiles.get(path.slice(HISTORY_DIR.length));
      if (text !== undefined) return { kind: "file", size: new TextEncoder().encode(text).length, mtimeMs: 0 };
      throw fail(`not found: ${path}`);
    }
    let files: ReadonlyMap<string, Uint8Array>;
    if (dir.startsWith("/product/")) {
      productGranted(path);
      files = new Map([...productView()].map(([r, d]) => [`/product/${r}`, d] as const));
    } else {
      refuse(dir);
      files = stand.files;
    }
    const data = files.get(path);
    if (data) return { kind: "file", size: data.length, mtimeMs: 0 };
    if ([...files.keys()].some((p) => p.startsWith(dir))) return { kind: "dir", size: 0, mtimeMs: 0 };
    throw fail(`not found: ${path}`);
  },
  write(path: string, data: Uint8Array): void {
    if (INPUT.test(path) || path.startsWith(HISTORY_DIR)) throw fail(`not granted: ${path} is an input, read-only`);
    if (path === DRAFT) {
      // A draft is filed as the pressing person, after a confirm (floating 6.3):
      // with issue:draft, and only from a press.
      if (!asks().includes("issue:draft")) throw fail(`not granted: ${path} needs issue:draft`);
      if (stand.trigger !== null && stand.trigger !== "press")
        throw fail(`not granted: a draft from a ${stand.trigger} run is refused; only a press leaves one`);
    }
    refuse(path);
    if (stand.refuseWrites) throw fail(stand.refuseWrites, "unavailable");
    stand.files.set(path, data);
  },
  /** Deletes one written file: /out always, /state with keep (floating part 5). */
  remove(path: string): void {
    if (INPUT.test(path) || path.startsWith(HISTORY_DIR)) throw fail(`not granted: ${path} is an input, read-only`);
    refuse(path);
    if (stand.refuseWrites) throw fail(stand.refuseWrites, "unavailable");
    if (!stand.files.has(path)) {
      const dir = path.replace(/\/?$/, "/");
      if ([...stand.files.keys()].some((p) => p.startsWith(dir))) throw fail(`is a directory: ${path}; remove its files one by one`, "refused");
      throw fail(`not found: ${path}`);
    }
    stand.files.delete(path);
  },
};

function productGranted(path: string): void {
  if (path.includes("..")) throw fail(`not granted: ${path} has ..`);
  if (!readsProduct()) throw fail(`not granted: ${path} needs product`);
}

/** One commit as git.log gives it. */
export interface Commit {
  sha: string;
  subject: string;
  author: string;
  /** Seconds since the Unix epoch. */
  time: number;
  paths: string[];
}

/** An entry of a commit's tree: one level of a directory. */
export interface TreeEntry {
  path: string;
  kind: "blob" | "tree" | "commit";
  sha: string;
}

/** One file's change in the working tree. */
export interface Change {
  path: string;
  kind: "added" | "modified" | "deleted" | "renamed" | "other";
}

const hash = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex").slice(0, 40);
const byPath = ([a]: [string, unknown], [b]: [string, unknown]) => (a < b ? -1 : a > b ? 1 : 0);

/** The tree of `commit` in stand.repo, its own keys only, or a throw naming it. */
function treeOf(commit: string): Record<string, Uint8Array> {
  if (!Object.hasOwn(stand.repo.trees, commit)) throw fail(`not found: commit ${commit}`);
  return stand.repo.trees[commit] as Record<string, Uint8Array>;
}

/** A path stand.repo.ignored holds: literal paths and their folders, no patterns. */
function ignoredPath(p: string): boolean {
  for (const x of stand.repo.ignored) if (/[*?[]|^\//.test(x)) throw fail(`stand: stand.repo.ignored "${x}" is a pattern; give literal paths`);
  return stand.repo.ignored.some((x) => p === x || p.startsWith(x.replace(/\/?$/, "/")));
}

/** The files of a commit as the run sees them: own keys, left-out paths gone. */
function seen(commit: string): Map<string, Uint8Array> {
  const t = treeOf(commit);
  return new Map(
    Object.keys(t)
      .filter((rel) => Object.hasOwn(t, rel) && !leftOut(rel))
      .map((rel) => [rel, t[rel] as Uint8Array]),
  );
}

/** Each git.* call checks its grant, and the stub's one history. */
function gitGranted(call: string): void {
  if (!readsProduct()) throw fail(`not granted: git.${call} needs product`);
  const newest = stand.gitLog[0];
  if (stand.repo.head && newest && newest.sha !== stand.repo.head)
    throw fail(`stand: stand.gitLog's newest commit ${newest.sha} is not stand.repo.head ${stand.repo.head}; give the stub one history`);
}

const lines = (data: Uint8Array | undefined) =>
  data === undefined
    ? []
    : new TextDecoder()
        .decode(data)
        .split("\n")
        .filter((l, i, a) => i < a.length - 1 || l !== "");

export const git = {
  /** The product's head commit. */
  head(): string {
    gitGranted("head");
    if (!stand.repo.head) throw fail("no input: git.head; the stub has no stand.repo.head");
    return stand.repo.head;
  },
  /** The product's default branch. */
  defaultBranch(): string {
    gitGranted("defaultBranch");
    return stand.repo.defaultBranch;
  },
  /** The entries directly under `path` ("" is the root) at `rev`, sorted by path: files as blobs, folders as trees. */
  tree(rev: string, path: string): TreeEntry[] {
    gitGranted("tree");
    const dir = path === "" ? "" : path.replace(/\/?$/, "/");
    const out = new Map<string, TreeEntry>();
    for (const [rel, data] of seen(rev)) {
      if (!rel.startsWith(dir)) continue;
      const [name = "", ...rest] = rel.slice(dir.length).split("/");
      const at = `${dir}${name}`;
      if (rest.length === 0) out.set(at, { path: at, kind: "blob", sha: hash(data) });
      else if (!out.has(at)) out.set(at, { path: at, kind: "tree", sha: hash(`tree:${at}`) });
    }
    if (path !== "" && out.size === 0) throw fail(`not found: ${rev}:${path}`);
    return [...out].sort(byPath).map(([, e]) => e);
  },
  /** A blob's bytes, by the sha git.tree gave; only a blob some seen path holds. */
  blob(sha: string): Uint8Array {
    gitGranted("blob");
    for (const c of Object.keys(stand.repo.trees)) for (const data of seen(c).values()) if (hash(data) === sha) return data;
    throw fail(`not found: blob ${sha}`);
  },
  /** A file as it is at a commit. A left-out path is refused. */
  show(rev: string, path: string): Uint8Array {
    gitGranted("show");
    if (leftOut(path)) throw fail(`not granted: ${path} is left out`, "refused");
    const data = seen(rev).get(path);
    if (!data) throw fail(`not found: ${rev}:${path}`);
    return data;
  },
  /** The working tree's changes at head, from stand.repo.status; left-out paths gone. */
  status(): Change[] {
    gitGranted("status");
    return stand.repo.status.filter((s) => !leftOut(s.path) && !(s.kind === "other" && ignoredPath(s.path))).map((s) => ({ path: s.path, kind: s.kind }));
  },
  /** The tracked files at `rev` that aren't ignored, sorted. */
  files(rev: string): string[] {
    gitGranted("files");
    return [...seen(rev).keys()].filter((p) => !ignoredPath(p)).sort();
  },
  /** The unified diff text from `base` to `head`: each changed file whole, removed lines then added lines. The stub writes no smarter hunks. */
  diff(base: string, head: string): string {
    gitGranted("diff");
    const a = seen(base);
    const b = seen(head);
    let out = "";
    for (const p of [...new Set([...a.keys(), ...b.keys()])].sort()) {
      const x = a.get(p);
      const y = b.get(p);
      if (x && y && hash(x) === hash(y)) continue;
      const old = lines(x);
      const now = lines(y);
      out += `diff --git a/${p} b/${p}\n--- ${x ? `a/${p}` : "/dev/null"}\n+++ ${y ? `b/${p}` : "/dev/null"}\n`;
      out += `@@ -${old.length ? 1 : 0},${old.length} +${now.length ? 1 : 0},${now.length} @@\n`;
      out += [...old.map((l) => `-${l}`), ...now.map((l) => `+${l}`)].map((l) => `${l}\n`).join("");
    }
    return out;
  },
  /**
   * At most `max` commits from `rev` back, newest first, touching `path`
   * when given (a directory matches what is under it). Left-out paths are
   * gone from each commit's paths. From stand.gitLog, whose newest commit
   * must be stand.repo.head when both are set.
   */
  log(rev: string, path: string | undefined, max: number): Commit[] {
    gitGranted("log");
    if (!Number.isInteger(max) || max < 0) throw fail(`git.log: max ${max} is no whole number from 0 up`);
    if (path !== undefined && leftOut(path)) return [];
    const from = stand.gitLog.findIndex((c) => c.sha === rev);
    if (from < 0) throw fail(`not found: commit ${rev}`);
    const dir = path === undefined ? "" : path.replace(/\/?$/, "/");
    return stand.gitLog
      .slice(from)
      .map((c) => ({ ...c, paths: c.paths.filter((p) => !leftOut(p)) }))
      .filter((c) => path === undefined || c.paths.some((p) => p === path || p.startsWith(dir)))
      .slice(0, max);
  },
  /**
   * Whether `ancestor` is `rev` or one of its ancestors, as
   * `git merge-base --is-ancestor` answers it. stand.gitLog stands in for one
   * line of history, newest first. A commit it doesn't hold is a throw.
   */
  isAncestor(ancestor: string, rev: string): boolean {
    gitGranted("isAncestor");
    const at = (c: string) => {
      const i = stand.gitLog.findIndex((x) => x.sha === c);
      if (i >= 0) return i;
      if (c === stand.repo.head || Object.hasOwn(stand.repo.trees, c))
        throw fail(`stand: commit ${c} is in stand.repo but not in stand.gitLog; give the stub one history`);
      throw fail(`not found: commit ${c}`);
    };
    return at(ancestor) >= at(rev);
  },
};

/** The run's per-run model budget: the n of its model:<n> grant, or null when it has none. */
function modelBudget(): number | null {
  const g = asks().find((a) => /^model:[0-9]+$/.test(a));
  return g ? Number(g.slice(6)) : null;
}

export const model = {
  /**
   * One model call. The answer is the next of stand.modelReplies. Its tokens
   * count against the run's model:<n> budget, up to what is left, and a call
   * with nothing left fails, not the run. Text in, text out: no tools, no
   * images, no temperature.
   */
  chat(req: { messages: { role: "system" | "user" | "assistant"; content: string }[]; maxTokens: number }): { text: string; tokens: number } {
    const budget = modelBudget();
    if (budget === null) throw fail("not granted: model.chat needs model:<tokens>");
    if (!Array.isArray(req.messages) || req.messages.length === 0) throw fail("model.chat: no messages");
    for (const m of req.messages)
      if (!["system", "user", "assistant"].includes(m.role) || typeof m.content !== "string") throw fail("model.chat: a message is no {role, content} of text");
    if (!Number.isInteger(req.maxTokens) || req.maxTokens < 1 || req.maxTokens > 16384)
      throw fail(`model.chat: maxTokens ${req.maxTokens} is not a whole number from 1 to 16384`);
    const bytes = new TextEncoder().encode(JSON.stringify(req)).length;
    if (bytes > 1024 * 1024) throw fail(`model.chat: the request is ${bytes} bytes, over 1 MiB`, "too-large");
    // The host can't know an answer's size before the call: it refuses a
    // call only when nothing is left, and counts an answer up to what was.
    const left = budget - stand.modelSpent;
    if (left <= 0) throw fail(`spent: model:${budget} has 0 tokens left`);
    const reply = stand.modelReplies.shift();
    if (!reply) throw fail("no input: model.chat; the stub has no reply left (set stand.modelReplies)", "unavailable");
    if (!Number.isInteger(reply.tokens) || reply.tokens < 1)
      throw fail(`model.chat: a stand.modelReplies entry has tokens ${reply.tokens}; a call costs 1 or more`);
    stand.modelSpent += Math.min(reply.tokens, left);
    stand.modelCalls.push(req);
    return reply;
  },
};

const requireHere = createRequire(import.meta.url);

export const run = {
  /**
   * Runs one dist/ entry of this plugin with `argv` and `env` (pairs of name
   * and value), under the run's grants, and returns `{stdout, code}`. The
   * entry exports `main(argv, env)` returning them, `env` as an object here;
   * a throw is code 1. The host gives each call a fresh instance; the stub
   * can't (Node keeps the module), so don't rely on a module's state across
   * calls. The entry loads by a synchronous require of ESM (Node 22.12 and
   * up), so one with top-level await throws.
   */
  module(entry: string, argv: string[], env: [string, string][]): { stdout: string; code: number } {
    if (!/^dist\/[A-Za-z0-9_./-]+\.js$/.test(entry) || entry.split("/").includes(".."))
      throw fail(`not granted: run.module ${entry} is no dist/ entry of this plugin`, "refused");
    const base = stand.moduleRoot ?? root;
    const file = path.join(base, entry);
    if (!fs_.existsSync(file)) throw fail(`not found: run.module ${entry}`);
    // A link may not lead out of dist/: the real file must be under the real dist/.
    if (!fs_.realpathSync(file).startsWith(fs_.realpathSync(path.join(base, "dist")) + path.sep))
      throw fail(`not granted: run.module ${entry} leads out of dist/`, "refused");
    const vars = Object.fromEntries(env);
    stand.moduleCalls.push({ entry, argv: [...argv], env: { ...vars } });
    const m = requireHere(file) as { main?: (a: string[], e: Record<string, string>) => { stdout: string; code: number } };
    if (typeof m.main !== "function") throw fail(`run.module: ${entry} exports no main(argv, env)`, "missing");
    try {
      const r = m.main([...argv], { ...vars });
      if (typeof r?.stdout !== "string" || !Number.isInteger(r?.code)) throw fail(`run.module: ${entry}'s main returned no {stdout, code}`);
      return { stdout: r.stdout, code: r.code };
    } catch (e) {
      // A refusal of the stub's (a grant, a spent budget, a stand mistake) is
      // the host's and surfaces; only the module's own error is its code 1.
      if (e instanceof Error && ours.has(e)) throw e;
      return { stdout: "", code: 1 };
    }
  },
};

/** The `log` namespace of the host: `log.log(line)`; the namespace is not itself callable. */
export const log = {
  log(line: string): void {
    stand.logs.push(line);
  },
};

type Call = (...args: number[]) => number;

/** An instance of a module the manifest lists, as the host's Module resource: numbers through `call`, bytes through `copyIn` and `copyOut`. */
export class Module {
  readonly #calls: Record<string, Call>;
  readonly #memory: WebAssembly.Memory | undefined;
  private constructor(instance: WebAssembly.Instance) {
    this.#calls = {};
    for (const [k, f] of Object.entries(instance.exports)) if (typeof f === "function" && !k.startsWith("_")) this.#calls[k] = f as Call;
    const memory = instance.exports.memory;
    this.#memory = memory instanceof WebAssembly.Memory ? memory : undefined;
  }
  /** A fresh instance of the manifest's module `name`. */
  static load(name: string): Module {
    const manifest = JSON.parse(fs_.readFileSync(path.join(root, "tehas-plugin.json"), "utf8")) as { wasm?: Record<string, { path: string }> };
    const entry = manifest.wasm?.[name];
    if (!entry) throw fail(`not granted: wasm ${name} is not in the manifest`);
    return new Module(new WebAssembly.Instance(new WebAssembly.Module(fs_.readFileSync(path.join(root, entry.path))), {}));
  }
  /** Calls an export with numbers in and numbers out (none out for an export that gives none). */
  call(name: string, args: Float64Array): Float64Array {
    const f = this.#calls[name];
    if (!f) throw fail(`not found: export ${name}`);
    const out = f(...args);
    return new Float64Array(out === undefined ? [] : [out]);
  }
  /** Copies bytes into the module's memory at `offset`. */
  copyIn(offset: number, data: Uint8Array): void {
    new Uint8Array(this.#need(offset, data.length)).set(data, offset);
  }
  /** Copies `len` bytes out of the module's memory at `offset`. */
  copyOut(offset: number, len: number): Uint8Array {
    return new Uint8Array(this.#need(offset, len)).slice(offset, offset + len);
  }
  [Symbol.dispose](): void {
    // Nothing to let go of: the stub keeps no resource.
  }
  #need(offset: number, len: number): ArrayBuffer {
    const buffer = this.#memory?.buffer;
    if (!buffer) throw fail("not found: the module exports no memory");
    if (!Number.isInteger(offset) || !Number.isInteger(len) || offset < 0 || len < 0 || offset + len > buffer.byteLength)
      throw fail(`wasm: ${len} bytes at ${offset} are outside the module's memory`);
    return buffer;
  }
}

export const wasm = { load: Module.load };

// A compile-time tie to the generated types: if either side drifts, tsc fails here.
// (The generated Module class has a private constructor, so its `load` is
// compared, and its instances by shape.)
type Host = typeof import("tehas");
export const _shape = { fs, git, log, model, run, wasm } satisfies Pick<Host, "fs" | "git" | "log" | "model" | "run"> & { wasm: Pick<Host["wasm"], "load"> };
