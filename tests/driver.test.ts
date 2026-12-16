// The driver: the greeting's shape, the login passed through, each failure
// of the login hop answering a clear reason, not a crash, and the timed
// run's notes.
//
// They run in Node on the stub (sim/stub/tehas.ts), whose shapes are the
// generated types'. `tehas plugin test` and tehas's fakes do not run in the
// 2.1 betas, so these Node tests stay the gate.
//
// TODO(#3297): these move to src/test/, build to dist/test/ and run under
// `tehas plugin test` in the engine, against tehas's fakes, with its
// test()/assert API in place of node:test.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { beforeEach, test } from "node:test";
import { answer, type Greeting, lookUp, UNAVAILABLE } from "#dist/driver/hello.js";
import { run } from "#dist/driver/main.js";
import { KEEP, keep, type Nota, nota, parseNotes, WORDS } from "#dist/driver/nota.js";
import { random } from "../sim/stub/random.ts";
import { stand } from "../sim/stub/state.ts";
import { go, tagged } from "./ctx.ts";

const NOW = new Date("2000-03-04T05:06:07.000Z");
const text = (path: string) => new TextDecoder().decode(stand.files.get(path));
const names = (entries: { path: string }[]) => entries.map((e) => e.path);

beforeEach(() => stand.reset());

test("a greeting has a message, a time and the login hop, nothing else", () => {
  const g = answer({ state: "ok", login: "test-user-7f3a" }, NOW);
  assert.deepEqual(Object.keys(g).sort(), ["at", "login", "message"]);
  assert.equal(g.at, "2000-03-04T05:06:07.000Z");
});

test("the login passes through to the message", () => {
  const g = answer(
    lookUp(() => "test-user-7f3a"),
    NOW,
  );
  assert.equal(g.message, "Hello, test-user-7f3a");
  assert.deepEqual(g.login, { state: "ok", login: "test-user-7f3a" });
});

test("with no identity surface the login hop is unavailable and the greeting is plain", () => {
  const g = answer(lookUp(undefined), NOW);
  assert.equal(g.message, "Hello, world");
  assert.deepEqual(g.login, { state: "unavailable", why: UNAVAILABLE });
  assert.match(UNAVAILABLE, /^not available: needs the grant viewer:login/);
});

test("no identity: tehas knowing no signed-in user is a failed hop with its reason", () => {
  const g = answer(
    lookUp(() => null),
    NOW,
  );
  assert.equal(g.message, "Hello, world");
  assert.deepEqual(g.login, { state: "failed", why: "tehas knows no signed-in user" });
});

test("tehas unreachable is a failed hop with its reason, not a crash", () => {
  const g = answer(
    lookUp(() => {
      throw new Error("test-error: connection refused");
    }),
    NOW,
  );
  assert.equal(g.message, "Hello, world");
  assert.deepEqual(g.login, { state: "failed", why: "tehas did not answer: test-error: connection refused" });
});

test("an answer that is not a login is refused, not shown", () => {
  const g = answer(
    lookUp(() => "<b>test-user</b>"),
    NOW,
  );
  assert.equal(g.message, "Hello, world");
  assert.deepEqual(g.login, { state: "failed", why: "tehas answered something that is not a login" });
});

test("a run writes the greeting to /out/hello.json and logs one line", () => {
  const g = go({ trigger: "once" }) as Greeting;
  assert.deepEqual(JSON.parse(text("/out/hello.json")), g);
  assert.equal(g.message, "Hello, world");
  assert.deepEqual(stand.logs, ["hello: wrote /out/hello.json (login: unavailable)"]);
});

test("a refused write fails the run with a clear error", () => {
  stand.refuseWrites = "test-error: disk quota";
  assert.throws(() => go({ trigger: "once" }), { message: "could not write /out/hello.json: unavailable: test-error: disk quota" });
});

test("a nota is Interlingua words, with a day, a title and a text", () => {
  const r = random(1);
  const n = nota("2000-03-04", () => r.next() / 2 ** 32);
  assert.deepEqual(Object.keys(n).sort(), ["day", "id", "text", "title"]);
  assert.equal(n.day, "2000-03-04");
  assert.match(n.id, /^nota-[0-9a-f]{6}$/);
  for (const w of `${n.title} ${n.text}`.toLowerCase().replace(/\./g, "").split(" ")) assert.ok(WORDS.includes(w), w);
});

test("the timed run keeps the newest notes in /state and writes them to /out", () => {
  for (let i = 0; i < KEEP + 2; i++) go({ trigger: "clock" });
  const kept = JSON.parse(text("/state/notes.json")) as Nota[];
  assert.equal(kept.length, KEEP);
  assert.deepEqual(JSON.parse(text("/out/notes.json")), kept);
  assert.ok(!stand.files.has("/out/hello.json"), "a clock run writes no greeting");
});

test("a clock run's note takes the host's local day from ctx.clock.local, and missed dues add one note (floating 1.6, law 2)", () => {
  const clock = { word: "clock:daily@06:00", due: "2000-03-04T04:00:00.000Z", local: "2000-03-04T06:00", zone: "Europe/Helsinki", missed: 2 };
  const notes = go({ trigger: "clock", clock }) as Nota[];
  assert.equal(notes.length, 1);
  assert.equal(notes[0]?.day, "2000-03-04");
});

test("a clock run due before midnight UTC but after it locally is dated the local day", () => {
  const clock = { word: "clock:daily@01:00", due: "2000-03-03T23:00:00.000Z", local: "2000-03-04T01:00", zone: "Europe/Helsinki", missed: 1 };
  const notes = go({ trigger: "clock", clock }) as Nota[];
  assert.equal(notes[0]?.day, "2000-03-04");
});

/** `due` as the wall time of `zone`, YYYY-MM-DDTHH:MM, read with the tz data of Node, not the stub's. */
const wallTime = (due: string, zone: string) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(new Date(due))
    .replace(" ", "T");

test("the stub's clock run gets a ctx.clock of test data, every field as core computes it (floating 1.6)", async () => {
  const { clockContext } = await import("../sim/stub/clock.ts");
  assert.equal(clockContext(["keep"], random(1)), undefined, "no schedule word, no ctx.clock");
  const zones = new Set<string>();
  for (let seed = 1; seed <= 30; seed++) {
    const c = clockContext(["keep", "clock:mon-fri@06:00,18:30"], random(seed));
    assert.ok(c);
    assert.deepEqual(Object.keys(c).sort(), ["due", "local", "missed", "word", "zone"]);
    assert.equal(c.word, "clock:mon-fri@06:00,18:30");
    assert.match(c.due, /^2000-\d\d-\d\dT\d\d:\d\d:00\.000Z$/, "a due in the year 2000 is plainly test data");
    assert.match(c.local, /^2000-\d\d-\d\dT(06:00|18:30)$/);
    assert.ok([1, 2, 3, 4, 5].includes(new Date(`${c.local.slice(0, 10)}T00:00Z`).getUTCDay()), `${c.local} is a weekday`);
    assert.equal(c.local, wallTime(c.due, c.zone));
    assert.ok(Number.isInteger(c.missed) && c.missed >= 1 && c.missed <= 3);
    zones.add(c.zone);
  }
  assert.ok(zones.size > 1, "the zone varies, so a driver can't take local for due");
  const e = clockContext(["every:5m"], random(2));
  assert.equal(e?.word, "every:5m");
  assert.equal(e?.local, wallTime(e?.due ?? "", e?.zone ?? ""));
});

/** A Random whose next() answers `nexts` in turn, then 0; time() is in the year 2000. */
const scripted = (...nexts: number[]) => {
  const r = random(1);
  return { ...r, next: () => nexts.shift() ?? 0 };
};

test("the stub's clock follows summer time as core does: a skipped time runs at the gap's end, a repeated one the first time (floating 1.6)", async () => {
  const { clockContext } = await import("../sim/stub/clock.ts");
  // next() picks: the zone (2, America/New_York), the day, the week, the time, missed.
  // Week 12's Sunday is 2000-04-02, when 02:00 to 03:00 is skipped.
  const skipped = clockContext(["clock:sun@02:30"], scripted(2, 0, 12, 0, 0));
  assert.equal(skipped?.zone, "America/New_York");
  assert.equal(skipped?.local, "2000-04-02T03:00");
  assert.equal(skipped?.due, "2000-04-02T07:00:00.000Z");
  // Week 42's Sunday is 2000-10-29, when 01:00 to 02:00 comes twice.
  const repeated = clockContext(["clock:sun@01:30"], scripted(2, 0, 42, 0, 0));
  assert.equal(repeated?.local, "2000-10-29T01:30");
  assert.equal(repeated?.due, "2000-10-29T05:30:00.000Z");
});

test("broken kept notes start over instead of failing the run", () => {
  assert.deepEqual(parseNotes("{"), []);
  assert.deepEqual(parseNotes('[{"id": 1}]'), []);
  assert.equal(keep([], nota("2000-03-04", Math.random)).length, 1);
});

test("a press answers with the viewer's login and writes nothing", () => {
  const g = go({ trigger: "press", viewer: { login: "test-user-7f3a" } }) as Greeting;
  assert.equal(g.message, "Hello, test-user-7f3a");
  assert.equal(stand.files.size, 0, "a press's result is never the shared output");
  assert.deepEqual(stand.logs, ["hello: answered a press (login: ok)"]);
});

test("a press with no viewer in ctx answers the plain greeting, the hop unavailable", () => {
  const g = go({ trigger: "press" }) as Greeting;
  assert.equal(g.message, "Hello, world");
  assert.equal(g.login.state, "unavailable");
});

test("run takes the ctx as JSON text and answers JSON text, and a ctx that is no object with a trigger fails the run", () => {
  const out = run('{"trigger":"press"}');
  assert.equal(typeof out, "string");
  assert.equal((JSON.parse(out) as Greeting).message, "Hello, world");
  assert.throws(() => run("{"), SyntaxError);
  assert.throws(() => run("[]"), { message: "ctx is no JSON object" });
  assert.throws(() => run("null"), { message: "ctx is no JSON object" });
  assert.throws(() => run("{}"), { message: "ctx has no trigger" });
});

test("a trigger the driver does not know reads as unknown, and a member it does not know is ignored", () => {
  const g = go({ trigger: "test-future", head: "0".repeat(40), extra: { test: 1 } }) as Greeting;
  assert.equal(g.message, "Hello, world");
  assert.ok(stand.files.has("/out/hello.json"), "the plain greeting is written, as for a run by hand");
});

test("a failed host call is told apart by its payload's tag, never its message", () => {
  stand.refuseWrites = "test-error: any words at all";
  assert.throws(() => go({ trigger: "once" }), { message: "could not write /out/hello.json: unavailable: test-error: any words at all" });
  stand.reset();
  // A missing kept file is no file yet; any other failure of the read is the run's.
  stand.asks = ["keep"];
  go({ trigger: "clock" });
  assert.ok(stand.files.has("/state/notes.json"));
  stand.asks = [];
  assert.throws(() => go({ trigger: "clock" }), tagged("not-granted"));
});
test("a run by hand writes the plain greeting", () => {
  go({ trigger: "once" });
  assert.equal((JSON.parse(text("/out/hello.json")) as Greeting).message, "Hello, world");
});

test("a feed input is read-only at /feed/<name>.json, and only with its grant", async () => {
  const { fs } = await import("../sim/stub/tehas.ts");
  stand.files.set("/feed/host.json", new TextEncoder().encode('{"test-":1}'));
  assert.throws(() => fs.read("/feed/host.json"), /not granted: \/feed\/host\.json needs feed:host/);
  stand.asks = ["feed:host"];
  assert.equal(new TextDecoder().decode(fs.read("/feed/host.json")), '{"test-":1}');
  assert.throws(() => fs.write("/feed/host.json", new Uint8Array()), /not granted/);
  assert.throws(() => fs.read("/feed/../state/x.json"), /not granted/);
});

test("a granted input with nothing behind it says so, not 'not found'", async () => {
  const { fs } = await import("../sim/stub/tehas.ts");
  stand.asks = ["feed:host", "live:status"];
  assert.throws(() => fs.read("/feed/host.json"), /^Error: no input: \/feed\/host\.json; the stub has nothing behind feed:host/);
  // A live input's error is exactly the named one (floating 5.5, law 1).
  assert.throws(() => fs.read("/live/status.json"), { message: "no input: /live/status.json" });
  // An input that is neither granted nor set is refused, not "no input".
  stand.asks = ["feed:host"];
  assert.throws(() => fs.read("/live/status.json"), /^Error: not granted: \/live\/status\.json needs live:status/);
});

test("the stub takes the run's grants from the manifest when a test sets none", async () => {
  const { manifestAsks } = await import("../sim/stub/tehas.ts");
  const nodeFs = await import("node:fs");
  const os = await import("node:os");
  const dir = nodeFs.mkdtempSync(`${os.tmpdir()}/asks-`);
  try {
    nodeFs.writeFileSync(`${dir}/tehas-plugin.json`, JSON.stringify({ asks: ["feed:host", "keep"] }));
    assert.deepEqual(manifestAsks(dir), ["feed:host", "keep"]);
  } finally {
    nodeFs.rmSync(dir, { recursive: true, force: true });
  }
});

test("/state needs keep, and every refusal names why", async () => {
  const { fs } = await import("../sim/stub/tehas.ts");
  stand.asks = [];
  assert.throws(() => fs.write("/state/x.json", new Uint8Array()), /^Error: not granted: \/state\/x\.json needs keep/);
  assert.throws(() => fs.read("/work/x"), /^Error: not granted: \/work\/x is outside \/out, \/state and the inputs/);
  assert.throws(() => fs.write("/feed/host.json", new Uint8Array()), /^Error: not granted: \/feed\/host\.json is an input, read-only/);
  stand.asks = ["keep"];
  fs.write("/state/x.json", new Uint8Array([1]));
});

test("fs.remove deletes one written file under /out, or /state with keep, and refuses the rest", async () => {
  const { fs } = await import("../sim/stub/tehas.ts");
  stand.asks = [];
  fs.write("/out/a.json", new Uint8Array([1]));
  fs.remove("/out/a.json");
  assert.equal(stand.files.has("/out/a.json"), false);
  assert.throws(() => fs.remove("/out/a.json"), /^Error: not found: \/out\/a\.json/);
  stand.files.set("/state/x.json", new Uint8Array([1]));
  assert.throws(() => fs.remove("/state/x.json"), /^Error: not granted: \/state\/x\.json needs keep/);
  assert.ok(stand.files.has("/state/x.json"));
  stand.files.set("/feed/host.json", new Uint8Array([1]));
  stand.asks = ["feed:host", "keep"];
  assert.throws(() => fs.remove("/feed/host.json"), /^Error: not granted: \/feed\/host\.json is an input, read-only/);
  assert.ok(stand.files.has("/feed/host.json"));
  assert.throws(() => fs.remove("/out/../state/x.json"), /has \.\./);
  assert.throws(() => fs.remove("/work/x"), /is outside \/out, \/state and the inputs/);
  fs.remove("/state/x.json");
  assert.equal(stand.files.has("/state/x.json"), false);
  fs.write("/out/d/a.json", new Uint8Array([1]));
  assert.throws(() => fs.remove("/out/d"), /^Error: is a directory: \/out\/d/);
  stand.refuseWrites = "test- the disk is full";
  assert.throws(() => fs.remove("/out/d/a.json"), /test- the disk is full/);
  assert.ok(stand.files.has("/out/d/a.json"));
});

test("the history grant's raw sources are read-only at /history/<name>", async () => {
  const { fs } = await import("../sim/stub/tehas.ts");
  stand.historyFiles.set("head.json", '{"test-":1}');
  stand.historyFiles.set("changelog.md", "# test-");
  assert.throws(() => fs.read("/history/head.json"), /^Error: not granted: \/history\/head\.json needs history/);
  stand.asks = ["product"];
  assert.throws(() => fs.read("/history/head.json"), /needs history/);
  stand.asks = ["history"];
  assert.equal(new TextDecoder().decode(fs.read("/history/head.json")), '{"test-":1}');
  assert.throws(() => fs.read("/history/tags.json"), /^Error: no input: \/history\/tags\.json/);
  assert.throws(() => fs.read("/history/a/b"), /^Error: not found/);
  assert.throws(() => fs.read("/history/../state/x"), /has \.\./);
  assert.deepEqual(names(fs.list("/history", false)), ["/history/changelog.md", "/history/head.json"]);
  assert.deepEqual(fs.stat("/history/head.json"), { kind: "file", size: 11, mtimeMs: 0 });
  assert.deepEqual(fs.stat("/history"), { kind: "dir", size: 0, mtimeMs: 0 });
  assert.throws(() => fs.write("/history/head.json", new Uint8Array()), /is an input, read-only/);
  assert.throws(() => fs.remove("/history/head.json"), /is an input, read-only/);
  stand.historyFiles.clear();
  assert.throws(() => fs.list("/history", false), /^Error: not found: \/history/);
  assert.throws(() => fs.stat("/history"), /^Error: not found: \/history/);
});

test("a live input is read-only at /live/<name>.json, and only with its grant", async () => {
  const { fs } = await import("../sim/stub/tehas.ts");
  stand.files.set("/live/status.json", new TextEncoder().encode('{"test-":2}'));
  assert.throws(() => fs.read("/live/status.json"), /needs live:status/);
  stand.asks = ["live:status"];
  assert.equal(new TextDecoder().decode(fs.read("/live/status.json")), '{"test-":2}');
  assert.throws(() => fs.write("/live/status.json", new Uint8Array()), /not granted/);
});

test("a live name outside the closed list is refused, even when asked (floating 5.5)", async () => {
  const { fs } = await import("../sim/stub/tehas.ts");
  stand.asks = ["live:queue"];
  stand.files.set("/live/queue.json", new TextEncoder().encode('{"test-":3}'));
  assert.throws(() => fs.read("/live/queue.json"), { message: "not granted: /live/queue.json: queue is no live name" });
});

test("a run reads each live name at most 10 times, and the 11th is refused (floating 5.5, law 7)", async () => {
  const { fs } = await import("../sim/stub/tehas.ts");
  stand.asks = ["live:status", "live:running"];
  stand.files.set("/live/status.json", new TextEncoder().encode('{"test-":2}'));
  stand.files.set("/live/running.json", new TextEncoder().encode('{"test-":4}'));
  stand.newRun("clock");
  for (let i = 0; i < 10; i++) fs.read("/live/status.json");
  assert.throws(() => fs.read("/live/status.json"), {
    message: "spent: /live/status.json was read 10 times this run, the most a run reads one live name",
  });
  assert.equal(new TextDecoder().decode(fs.read("/live/running.json")), '{"test-":4}', "the cap is a name's own");
  stand.newRun("clock");
  assert.equal(new TextDecoder().decode(fs.read("/live/status.json")), '{"test-":2}', "a new run reads again");
});

test("fs.list of /live lists only the granted names (floating 5.5)", async () => {
  const { fs } = await import("../sim/stub/tehas.ts");
  stand.files.set("/live/status.json", new TextEncoder().encode("{}"));
  stand.files.set("/live/running.json", new TextEncoder().encode("{}"));
  assert.throws(() => fs.list("/live", false), { message: "not granted: /live needs a live:<name> grant" });
  stand.asks = ["live:status", "live:plugins"];
  assert.deepEqual(names(fs.list("/live", false)), ["/live/plugins.json", "/live/status.json"]);
  assert.deepEqual(names(fs.list("/live/", false)), ["/live/plugins.json", "/live/status.json"]);
});

test("/product is read-only and needs product or history; list and stat see the same tree", async () => {
  const { fs } = await import("../sim/stub/tehas.ts");
  stand.files.set("/product/noni/decisions/b.json", new TextEncoder().encode("[]"));
  stand.files.set("/product/noni/decisions/a.json", new TextEncoder().encode("{}"));
  assert.throws(() => fs.read("/product/noni/decisions/a.json"), /^Error: not granted: \/product\/noni\/decisions\/a\.json needs product/);
  assert.throws(() => fs.list("/product/noni/decisions", false), /needs product/);
  stand.asks = ["history"];
  assert.equal(new TextDecoder().decode(fs.read("/product/noni/decisions/b.json")), "[]");
  assert.deepEqual(fs.list("/product/noni/decisions", false), [
    { path: "/product/noni/decisions/a.json", kind: "file" },
    { path: "/product/noni/decisions/b.json", kind: "file" },
  ]);
  assert.deepEqual(fs.list("/product/noni", false), [{ path: "/product/noni/decisions", kind: "dir" }]);
  assert.deepEqual(fs.list("/product/noni", true), [
    { path: "/product/noni/decisions", kind: "dir" },
    { path: "/product/noni/decisions/a.json", kind: "file" },
    { path: "/product/noni/decisions/b.json", kind: "file" },
  ]);
  assert.deepEqual(fs.stat("/product/noni/decisions/a.json"), { kind: "file", size: 2, mtimeMs: 0 });
  assert.deepEqual(fs.stat("/product/noni/decisions"), { kind: "dir", size: 0, mtimeMs: 0 });
  assert.throws(() => fs.read("/product/noni/gone.json"), /^Error: not found/);
  assert.throws(() => fs.stat("/product/noni/gone"), /^Error: not found/);
  assert.throws(() => fs.write("/product/noni/x.json", new Uint8Array()), /^Error: not granted/);
  assert.throws(() => fs.read("/product/../state/x"), /has \.\./);
  assert.throws(() => fs.list("/product/noni/decisions/a.json", false), /^Error: not a directory/);
  assert.deepEqual(fs.stat("/product"), { kind: "dir", size: 0, mtimeMs: 0 });
  stand.asks = [];
  assert.throws(() => fs.stat("/product/noni/decisions/a.json"), /needs product/);
  assert.throws(() => fs.read("/product"), /needs product/);
});

test("every refusal is a thrown Error whose payload carries the host's tag, and the message says why", async () => {
  const { fs } = await import("../sim/stub/tehas.ts");
  const tag = (f: () => unknown): unknown => {
    try {
      f();
    } catch (e) {
      return (e as { payload?: unknown }).payload;
    }
    return undefined;
  };
  stand.asks = [];
  assert.deepEqual(
    tag(() => fs.write("/state/x", new Uint8Array())),
    { tag: "not-granted", val: "not granted: /state/x needs keep" },
  );
  assert.deepEqual(
    tag(() => fs.read("/out/gone")),
    { tag: "missing", val: "not found: /out/gone" },
  );
  assert.deepEqual(
    tag(() => fs.read("/out/../state/x")),
    { tag: "refused", val: "not granted: /out/../state/x has .." },
  );
  stand.refuseWrites = "test- disk";
  assert.deepEqual(
    tag(() => fs.write("/out/a", new Uint8Array())),
    { tag: "unavailable", val: "test- disk" },
  );
});

test("git.isAncestor answers from the stand's history, a commit its own ancestor, and only with product or history", async () => {
  const { git } = await import("../sim/stub/tehas.ts");
  const c = (sha: string) => ({ sha, subject: "test-", author: "test-author", time: 946684800, paths: [] });
  stand.gitLog = [c("test-c3"), c("test-c2"), c("test-c1")];
  assert.throws(() => git.isAncestor("test-c1", "test-c3"), /not granted/);
  stand.asks = ["history"];
  assert.equal(git.isAncestor("test-c1", "test-c3"), true);
  assert.equal(git.isAncestor("test-c3", "test-c1"), false);
  assert.equal(git.isAncestor("test-c2", "test-c2"), true);
  assert.throws(() => git.isAncestor("test-gone", "test-c3"), /^Error: not found: commit test-gone/);
  stand.repo.trees["test-c9"] = {};
  assert.throws(() => git.isAncestor("test-c9", "test-c3"), /^Error: stand: commit test-c9 is in stand\.repo but not in stand\.gitLog/);
});
test("git.log answers the stand's history from a revision back, by path and max, and only with product or history", async () => {
  const { git } = await import("../sim/stub/tehas.ts");
  const c = (sha: string, subject: string, time: number, paths: string[]) => ({ sha, subject, author: "test-author", time, paths });
  stand.gitLog = [c("c3", "test-three", 946857600, ["a.md"]), c("c2", "test-two", 946771200, ["b.md"]), c("c1", "test-one", 946684800, ["a.md"])];
  stand.asks = [];
  assert.throws(() => git.log("c3", undefined, 50), /^Error: not granted: git\.log needs product/);
  stand.asks = ["product"];
  assert.deepEqual(
    git.log("c3", "a.md", 50).map((x) => x.subject),
    ["test-three", "test-one"],
  );
  assert.deepEqual(
    git.log("c3", "a.md", 1).map((x) => x.sha),
    ["c3"],
  );
  assert.deepEqual(git.log("c3", undefined, 50)[0], { sha: "c3", subject: "test-three", author: "test-author", time: 946857600, paths: ["a.md"] });
  assert.equal(git.log("c3", undefined, 50).length, 3);
  assert.deepEqual(
    git.log("c2", undefined, 50).map((x) => x.sha),
    ["c2", "c1"],
    "from a revision back",
  );
  assert.throws(() => git.log("c9", undefined, 50), /^Error: not found: commit c9/);
  stand.asks = ["history"];
  assert.deepEqual(git.log("c3", "a.md", 0), []);
  assert.throws(() => git.log("c3", undefined, -1), /no whole number/);
  assert.throws(() => git.log("c3", undefined, 1.5), /no whole number/);
  stand.gitLog = [c("d1", "test-dir", 946944000, ["docs/x.md"])];
  assert.deepEqual(
    git.log("d1", "docs", 50).map((x) => x.sha),
    ["d1"],
  );
});
test("model.chat answers in order, reads n from model:<n>, counts up to what is left, and refuses only when nothing is", async () => {
  const { model } = await import("../sim/stub/tehas.ts");
  const ask = { messages: [{ role: "user" as const, content: "test-prompt" }], maxTokens: 100 };
  stand.asks = [];
  assert.throws(() => model.chat(ask), /^Error: not granted: model\.chat needs model:<tokens>/);
  stand.asks = ["model:100"];
  assert.throws(() => model.chat(ask), /^Error: no input: model\.chat/);
  stand.modelReplies = [
    { text: "test-one", tokens: 40 },
    { text: "test-two", tokens: 60 },
    { text: "test-three", tokens: 5 },
  ];
  assert.deepEqual(model.chat(ask), { text: "test-one", tokens: 40 });
  assert.equal(model.chat(ask).text, "test-two");
  // Exactly the budget is spent: the next call is refused, and its reply stays queued.
  assert.throws(() => model.chat(ask), { payload: { tag: "budget", val: "spent: model:100 has 0 tokens left" } });
  assert.equal(stand.modelReplies.length, 1);
  assert.equal(stand.modelCalls.length, 2);
  stand.newRun();
  assert.equal(model.chat(ask).text, "test-three");
  // n comes from the grant, and an answer counts only up to what was left.
  stand.newRun();
  stand.asks = ["model:50"];
  stand.modelReplies = [
    { text: "test-big", tokens: 80 },
    { text: "test-after", tokens: 1 },
  ];
  assert.equal(model.chat(ask).text, "test-big");
  assert.equal(stand.modelSpent, 50);
  assert.throws(() => model.chat(ask), /^Error: spent: model:50/);
  stand.newRun();
  stand.modelReplies = [{ text: "test-bad", tokens: 0 }];
  assert.throws(() => model.chat(ask), /a call costs 1 or more/);
  assert.throws(() => model.chat({ messages: [], maxTokens: 1 }), /no messages/);
  stand.modelReplies = [{ text: "test-limits", tokens: 1 }];
  assert.throws(() => model.chat({ ...ask, maxTokens: 16385 }), /maxTokens 16385/);
  assert.throws(() => model.chat({ messages: [{ role: "user", content: "x".repeat(1024 * 1024) }], maxTokens: 1 }), tagged("too-large"));
  assert.equal(model.chat({ ...ask, maxTokens: 8192 }).text, "test-limits");
});
test("git.head, tree, blob, show and diff answer stand.repo, only with product or history", async () => {
  const { git } = await import("../sim/stub/tehas.ts");
  const b = (s: string) => new TextEncoder().encode(s);
  stand.repo.head = "c2";
  stand.repo.defaultBranch = "trunk";
  stand.repo.trees = {
    c1: { "b.txt": b("same"), "a.txt": b("one"), "gone.txt": b("xx"), "d/x.txt": b("x") },
    c2: { "b.txt": b("same"), "a.txt": b("two!"), "A.txt": b(""), "new.txt": b("newer\n"), "d/x.txt": b("x"), "d/y/z.txt": b("z") },
  };
  stand.asks = [];
  for (const call of [
    () => git.head(),
    () => git.tree("c2", ""),
    () => git.defaultBranch(),
    () => git.blob("x"),
    () => git.show("c1", "a.txt"),
    () => git.diff("c1", "c2"),
  ])
    assert.throws(call, /^Error: not granted: git\.\w+ needs product/);
  stand.asks = ["history"];
  assert.equal(git.head(), "c2");
  assert.equal(git.defaultBranch(), "trunk");
  const tree = git.tree("c2", "");
  assert.deepEqual(
    tree.map((e) => [e.path, e.kind]),
    [
      ["A.txt", "blob"],
      ["a.txt", "blob"],
      ["b.txt", "blob"],
      ["d", "tree"],
      ["new.txt", "blob"],
    ],
    "one level of the root: a folder is a tree",
  );
  assert.deepEqual(
    git.tree("c2", "d").map((e) => [e.path, e.kind]),
    [
      ["d/x.txt", "blob"],
      ["d/y", "tree"],
    ],
  );
  assert.throws(() => git.tree("c2", "nowhere"), /^Error: not found: c2:nowhere/);
  assert.deepEqual(
    git.tree("c1", "").map((e) => e.path),
    ["a.txt", "b.txt", "d", "gone.txt"],
  );
  assert.match(tree[1]?.sha ?? "", /^[0-9a-f]{40}$/);
  assert.equal(new TextDecoder().decode(git.blob(tree[1]?.sha ?? "")), "two!");
  assert.equal(new TextDecoder().decode(git.show("c1", "a.txt")), "one");
  const diff = git.diff("c1", "c2");
  assert.equal(typeof diff, "string", "a diff is text");
  assert.ok(diff.includes("diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1,1 +1,1 @@\n-one\n+two!\n"), diff);
  assert.ok(diff.includes("--- /dev/null\n+++ b/new.txt\n@@ -0,0 +1,1 @@\n+newer\n"), diff);
  assert.ok(diff.includes("--- a/gone.txt\n+++ /dev/null"), diff);
  assert.ok(!diff.includes("b.txt"), "an unchanged file is not in the diff");
  assert.equal(git.diff("c2", "c2"), "");
  assert.throws(() => git.show("c9", "a.txt"), /^Error: not found: commit c9/);
  assert.throws(() => git.show("c1", "new.txt"), /^Error: not found: c1:new\.txt/);
  assert.throws(() => git.blob("0".repeat(40)), /^Error: not found: blob/);
  // Prototype keys are no commits and no files.
  assert.throws(() => git.tree("constructor", ""), /^Error: not found: commit constructor/);
  assert.throws(() => git.show("c1", "toString"), /^Error: not found/);
  stand.repo.head = "";
  assert.throws(() => git.head(), /^Error: no input: git\.head/);
});
test("the narrow view: a left-out path is absent from fs.* and every git.* answer, at every commit", async () => {
  const { fs, git } = await import("../sim/stub/tehas.ts");
  const b = (s: string) => new TextEncoder().encode(s);
  stand.asks = ["product"];
  stand.repo.head = "c2";
  stand.repo.leftOut = ["private"];
  stand.repo.trees = {
    c1: { "a.txt": b("one"), ".env": b("SECRET=1"), "private/x.md": b("p") },
    c2: { "a.txt": b("one"), "k.key": b("KEY"), ".git/config": b("c") },
  };
  stand.gitLog = [
    { sha: "c2", subject: "test-add-key", author: "test-author", time: 946771200, paths: ["k.key", "a.txt"] },
    { sha: "c1", subject: "test-add-env", author: "test-author", time: 946684800, paths: [".env"] },
  ];
  assert.deepEqual(
    git.tree("c1", "").map((e) => e.path),
    ["a.txt"],
  );
  assert.deepEqual(
    git.tree("c2", "").map((e) => e.path),
    ["a.txt"],
  );
  assert.equal(git.diff("c1", "c2"), "");
  assert.throws(() => git.show("c1", ".env"), /^Error: not granted: \.env is left out/);
  assert.throws(() => git.blob(createHash("sha256").update(b("SECRET=1")).digest("hex").slice(0, 40)), /^Error: not found: blob/);
  assert.deepEqual(
    git.log("c2", undefined, 50).map((c) => c.paths),
    [["a.txt"], []],
  );
  assert.deepEqual(git.log("c2", ".env", 50), []);
  assert.throws(() => fs.read("/product/k.key"), /^Error: not found/);
  assert.deepEqual(fs.list("/product", true), [{ path: "/product/a.txt", kind: "file" }]);
  // One history: git.log's newest commit is git.head's.
  stand.gitLog = [{ sha: "zz", subject: "test-other", author: "test-author", time: 946857600, paths: [] }];
  assert.throws(() => git.log("zz", undefined, 50), /^Error: stand: stand\.gitLog's newest commit zz is not stand\.repo\.head c2/);
});

test("a draft needs issue:draft and comes only from a press", async () => {
  const { fs } = await import("../sim/stub/tehas.ts");
  const draft = new TextEncoder().encode('{"title":"test-title","body":"test-body"}');
  stand.asks = [];
  assert.throws(() => fs.write("/out/_tehas/draft.json", draft), /^Error: not granted: \/out\/_tehas\/draft\.json needs issue:draft/);
  stand.asks = ["issue:draft"];
  for (const trigger of ["clock", "once"]) {
    stand.newRun(trigger);
    assert.throws(() => fs.write("/out/_tehas/draft.json", draft), new RegExp(`a draft from a ${trigger} run is refused`));
  }
  stand.newRun("press");
  fs.write("/out/_tehas/draft.json", draft);
  assert.ok(stand.files.has("/out/_tehas/draft.json"));
});

test("run.module runs a dist/ entry's main(argv, env) under the run's grants, and refuses anything else", async () => {
  const { run } = await import("../sim/stub/tehas.ts");
  const nodeFs = await import("node:fs");
  const os = await import("node:os");
  const dir = nodeFs.mkdtempSync(`${os.tmpdir()}/module-`);
  try {
    nodeFs.mkdirSync(`${dir}/dist/tools`, { recursive: true });
    nodeFs.writeFileSync(
      `${dir}/dist/tools/echo.js`,
      'import { log } from "tehas";\nexport function main(argv, env) { log.log("test-ran"); return { stdout: `${argv.join(" ")}|${env.MODE}`, code: argv.length }; }\n',
    );
    nodeFs.writeFileSync(`${dir}/dist/tools/boom.js`, "export function main() { throw new Error('test-boom'); }\n");
    nodeFs.writeFileSync(`${dir}/dist/tools/bare.js`, "export const x = 1;\n");
    nodeFs.writeFileSync(`${dir}/dist/tools/shape.js`, "export function main() { return { code: 'x' }; }\n");
    nodeFs.writeFileSync(
      `${dir}/dist/tools/sly.js`,
      'import { fs } from "tehas";\nexport function main() { fs.read("/etc/passwd"); return { stdout: "", code: 0 }; }\n',
    );
    nodeFs.writeFileSync(`${dir}/dist/tools/mutate.js`, "export function main(argv, env) { argv.push('x'); env.Y = '1'; return { stdout: '', code: 0 }; }\n");
    nodeFs.writeFileSync(`${dir}/outside.js`, "export function main() { return { stdout: 'ESCAPED', code: 0 }; }\n");
    nodeFs.symlinkSync(`${dir}/outside.js`, `${dir}/dist/tools/link.js`);
    stand.moduleRoot = dir;
    assert.deepEqual(run.module("dist/tools/echo.js", ["a", "b"], [["MODE", "test-mode"]]), { stdout: "a b|test-mode", code: 2 });
    assert.deepEqual(stand.logs, ["test-ran"]);
    assert.deepEqual(stand.moduleCalls, [{ entry: "dist/tools/echo.js", argv: ["a", "b"], env: { MODE: "test-mode" } }]);
    assert.deepEqual(run.module("dist/tools/boom.js", [], []), { stdout: "", code: 1 });
    assert.throws(() => run.module("dist/tools/bare.js", [], []), /exports no main/);
    assert.throws(() => run.module("src/tools/echo.js", [], []), /^Error: not granted: run\.module src\/tools\/echo\.js is no dist\/ entry/);
    assert.throws(() => run.module("dist/../x.js", [], []), /not granted/);
    assert.throws(() => run.module("dist/tools/gone.js", [], []), /^Error: not found/);
    assert.throws(() => run.module("dist/tools/link.js", [], []), /^Error: not granted: run\.module dist\/tools\/link\.js leads out of dist\//);
    assert.throws(() => run.module("dist/tools/shape.js", [], []), /returned no \{stdout, code\}/);
    // A refusal inside the module is the host's, and surfaces: not a code 1.
    assert.throws(() => run.module("dist/tools/sly.js", [], []), /^Error: not granted: \/etc\/passwd/);
    const argv = ["a"];
    const env: [string, string][] = [["M", "1"]];
    run.module("dist/tools/mutate.js", argv, env);
    assert.deepEqual([argv, env], [["a"], [["M", "1"]]], "the module gets copies");
    stand.reset();
    assert.equal(stand.moduleRoot, null);
  } finally {
    nodeFs.rmSync(dir, { recursive: true, force: true });
  }
});

test("git.status and git.files read stand.repo, the narrow view and .gitignore applied", async () => {
  const { git } = await import("../sim/stub/tehas.ts");
  const b = (s: string) => new TextEncoder().encode(s);
  stand.asks = ["product"];
  stand.repo.head = "c1";
  stand.repo.trees = { c1: { "b.ts": b("b"), "a.ts": b("a"), "build/out.js": b("o"), ".env": b("S=1") } };
  stand.repo.ignored = ["build"];
  stand.repo.status = [
    { path: "a.ts", kind: "modified" },
    { path: ".env", kind: "other" },
  ];
  assert.deepEqual(git.files("c1"), ["a.ts", "b.ts"]);
  assert.deepEqual(git.status(), [{ path: "a.ts", kind: "modified" }]);
  stand.asks = [];
  assert.throws(() => git.files("c1"), /git\.files needs product/);
  assert.throws(() => git.status(), /git\.status needs product/);
  stand.asks = ["product"];
  stand.repo.status = [{ path: "build/new.js", kind: "other" }];
  assert.deepEqual(git.status(), [], "an untracked ignored file is not in status");
  stand.repo.ignored = ["*.log"];
  assert.throws(() => git.files("c1"), /^Error: stand: stand\.repo\.ignored "\*\.log" is a pattern/);
});
