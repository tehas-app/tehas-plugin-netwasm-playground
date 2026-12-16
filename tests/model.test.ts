// The views' models and their channel, without a browser: what the host's
// output and a press's answer mean, the four status lines in each state,
// the notes, and the port the channel talks on.
//
// TODO(#3297): moves to `tehas plugin test` with the driver's tests.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Greeting, Login, Seen } from "#dist/view/hello.model.js";
import { fromAnswer, fromOutput, GREETING, view, waiting } from "#dist/view/hello.model.js";
import { seenNotes, status } from "#dist/view/notes.model.js";
import { connect, type Frame } from "#dist/view/source.js";

const greeting = (login: Login): Greeting => ({
  message: login.state === "ok" ? `Hello, ${login.login}` : "Hello, world",
  at: "2000-03-04T05:06:07.000Z",
  login,
});
const lines = (v: { hops: { state: string; text: string }[] }) => v.hops.map((h) => [h.state, h.text]);
const files = (f: Record<string, string>) => ({ state: "ok" as const, value: f });
const plain = greeting({ state: "unavailable", why: "test-why" });

test("output: a greeting, none yet, and each failure", () => {
  assert.deepEqual(fromOutput(files({ [GREETING]: JSON.stringify(plain) })), { state: "ok", value: plain });
  assert.deepEqual(fromOutput(files({})), { state: "ok", value: null });
  assert.deepEqual(fromOutput(files({ [GREETING]: "{" })), { state: "failed", why: "not JSON" });
  assert.deepEqual(fromOutput(files({ [GREETING]: '{"message": 1}' })), { state: "failed", why: "not a greeting" });
  assert.deepEqual(fromOutput({ state: "failed", why: "down: test-error" }), { state: "failed", why: "down: test-error" });
});

test("answer: a greeting, and anything else refused", () => {
  const g = greeting({ state: "ok", login: "test-user-7f3a" });
  assert.deepEqual(fromAnswer({ state: "ok", value: g }), { state: "ok", value: g });
  assert.deepEqual(fromAnswer({ state: "ok", value: { message: "hi" } }), { state: "failed", why: "not a greeting" });
  assert.deepEqual(fromAnswer({ state: "failed", why: "busy: test-error" }), { state: "failed", why: "busy: test-error" });
});

test("loading: the first hop is ok and the rest wait", () => {
  const v = view(waiting);
  assert.equal(v.headline, "Loading the greeting.");
  assert.deepEqual(lines(v), [
    ["ok", "ok"],
    ["waiting", "waiting"],
    ["waiting", "waiting"],
    ["waiting", "waiting"],
  ]);
});

test("the plugin unreachable: the fallback, and the hops after it not reached", () => {
  const v = view({ output: { state: "failed", why: "down: test-error" }, answer: { state: "waiting" } });
  assert.equal(v.headline, "No greeting from the plugin.");
  assert.deepEqual(lines(v), [
    ["ok", "ok"],
    ["failed", "failed: down: test-error"],
    ["skipped", "not reached"],
    ["skipped", "not reached"],
  ]);
});

test("the output in, the press on its way: the last run's greeting, two hops waiting", () => {
  const v = view({ output: { state: "ok", value: plain }, answer: { state: "waiting" } });
  assert.equal(v.headline, "Hello, world");
  assert.deepEqual(lines(v).slice(1), [
    ["ok", "ok"],
    ["waiting", "waiting"],
    ["waiting", "waiting"],
  ]);
});

test("every hop ok: the greeting names the login", () => {
  const seen: Seen = { output: { state: "ok", value: plain }, answer: { state: "ok", value: greeting({ state: "ok", login: "test-user-7f3a" }) } };
  const v = view(seen);
  assert.equal(v.headline, "Hello, test-user-7f3a");
  assert.deepEqual(
    lines(v).map(([s]) => s),
    ["ok", "ok", "ok", "ok"],
  );
});

test("the login hop failed or unavailable: its reason, and the plain greeting", () => {
  const failed = view({
    output: { state: "ok", value: null },
    answer: { state: "ok", value: greeting({ state: "failed", why: "tehas did not answer: test-error" }) },
  });
  assert.equal(failed.headline, "Hello, world");
  assert.deepEqual(lines(failed)[2], ["failed", "failed: tehas did not answer: test-error"]);
  const why = "not available: needs the grant viewer:login, which an admin gives by hand";
  const unavailable = view({ output: { state: "ok", value: null }, answer: { state: "ok", value: greeting({ state: "unavailable", why }) } });
  assert.deepEqual(lines(unavailable)[2], ["unavailable", why]);
});

test("a refused press: the login hop not reached, the last hop failed", () => {
  const v = view({ output: { state: "ok", value: plain }, answer: { state: "failed", why: "busy: test-error" } });
  assert.deepEqual(lines(v).slice(2), [
    ["skipped", "not reached"],
    ["failed", "failed: busy: test-error"],
  ]);
});

test("the hops are named in order", () => {
  assert.deepEqual(
    view(waiting).hops.map((h) => h.name),
    ["1. The view loads", "2. The view reaches the plugin", "3. The plugin reaches tehas for the login", "4. The plugin answers"],
  );
});

test("the notes: none yet, a list, and each failure", () => {
  assert.deepEqual(seenNotes(files({})), { state: "ok", notes: [] });
  assert.equal(status({ state: "ok", notes: [] }), "No notes yet: the timed run has not run.");
  const n = { id: "nota-0a1b2c", day: "2000-03-04", title: "Sia hereditage", text: "Nos e servi." };
  assert.deepEqual(seenNotes(files({ "notes.json": JSON.stringify([n]) })), { state: "ok", notes: [n] });
  assert.equal(status({ state: "ok", notes: [n] }), "1 notes, newest first.");
  assert.deepEqual(seenNotes(files({ "notes.json": '[{"id": 1}]' })), { state: "failed", why: "not a list of notes" });
  assert.equal(status(seenNotes({ state: "failed", why: "down: test-error" })), "No notes: down: test-error.");
  assert.equal(status({ state: "waiting" }), "Loading the notes.");
});

/** A frame whose parent hands it `ports`, as a host element would. */
function frameWith(parent: object) {
  const listeners = new Set<(e: MessageEvent) => void>();
  const frame: Frame = {
    parent,
    addEventListener: (_type, fn) => listeners.add(fn),
    removeEventListener: (_type, fn) => listeners.delete(fn),
  };
  // Node's MessageEvent takes only a MessagePort as its source, so the test
  // hands the listeners the event's fields as a browser would fill them.
  const deliver = (source: object, ports: MessagePort[], data: unknown = { type: "port", v: 1 }) => {
    for (const fn of [...listeners]) fn({ data, source, ports } as unknown as MessageEvent);
  };
  return { frame, deliver };
}

test("the channel: ready on the host's port, output in, each press on the host's nonce", async () => {
  const parent = {};
  const { frame, deliver } = frameWith(parent);
  const ch = connect(frame, 1000);
  const host = new MessageChannel();
  const seen: { type: string; nonce?: string }[] = [];
  host.port1.onmessage = (e: MessageEvent) => {
    const m = e.data as { type: string; nonce?: string };
    seen.push(m);
    if (m.type === "ready")
      host.port1.postMessage({ type: "output", v: 1, run: { id: "test-run", at: "2000-01-01T00:00:00Z" }, files: { a: "b" }, next: "test-nonce-1" });
    if (m.type === "press") host.port1.postMessage({ type: "answer", v: 1, nonce: m.nonce, result: 42, next: "test-nonce-2" });
  };
  deliver(parent, [host.port2]);
  assert.deepEqual(await ch.output, { state: "ok", value: { a: "b" } });
  assert.deepEqual(await ch.press("hello", {}), { state: "ok", value: 42 });
  const a = seen.find((m) => m.type === "press")?.nonce;
  const b = (await (async () => {
    await ch.press("hello", {});
    return seen.filter((m) => m.type === "press")[1]?.nonce;
  })()) as string;
  assert.equal(a, "test-nonce-1", "a press spends the nonce the host issued");
  assert.equal(b, "test-nonce-2", "the next press spends the answer's next");
  host.port1.close();
  host.port2.close();
});

test("the channel: a port from anyone but the parent is ignored, and no port is a reason", async () => {
  const { frame, deliver } = frameWith({});
  const ch = connect(frame, 200);
  const stranger = new MessageChannel();
  deliver({}, [stranger.port2]);
  assert.deepEqual(await ch.output, { state: "failed", why: "no port from the host" });
  assert.deepEqual(await ch.press("hello", {}), { state: "failed", why: "no port from the host" });
  stranger.port1.close();
});

test("the channel: the host's error comes back as the reason, and one press is in flight", async () => {
  const parent = {};
  const { frame, deliver } = frameWith(parent);
  const ch = connect(frame, 1000);
  const host = new MessageChannel();
  host.port1.onmessage = (e: MessageEvent) => {
    const m = e.data as { type: string };
    if (m.type === "ready") host.port1.postMessage({ type: "output", v: 1, run: { id: "r", at: "t" }, files: {}, next: "test-nonce-1" });
    if (m.type === "press") setTimeout(() => host.port1.postMessage({ type: "error", v: 1, code: "busy", text: "test-error" }), 50);
  };
  deliver(parent, [host.port2]);
  await ch.output;
  const first = ch.press("hello", {});
  assert.deepEqual(await ch.press("hello", {}), { state: "failed", why: "a press is in flight" });
  assert.deepEqual(await first, { state: "failed", why: "busy: test-error" });
  assert.deepEqual(await ch.press("hello", {}), { state: "failed", why: "no nonce from the host" }, "a spent nonce is not reused");
  host.port1.close();
  host.port2.close();
});

test('the channel: a port on anything but {type: "port", v: 1} is dropped', async () => {
  const parent = {};
  const { frame, deliver } = frameWith(parent);
  const ch = connect(frame, 200);
  const wrong = new MessageChannel();
  deliver(parent, [wrong.port2], { type: "ready", v: 1 });
  deliver(parent, [wrong.port2], { type: "port", v: 2 });
  assert.deepEqual(await ch.output, { state: "failed", why: "no port from the host" });
  wrong.port1.close();
});

test("the channel: close() lets go of the window listener and the port, and a press in flight fails", async () => {
  const parent = {};
  const listeners = new Set<(e: MessageEvent) => void>();
  const frame: Frame = {
    parent,
    addEventListener: (_type, fn) => listeners.add(fn),
    removeEventListener: (_type, fn) => listeners.delete(fn),
  };
  const before = connect(frame, 1000);
  assert.equal(listeners.size, 1);
  before.close();
  assert.equal(listeners.size, 0, "closed before the port came: no listener left");
  assert.deepEqual(await before.output, { state: "failed", why: "the view closed" });
  const ch = connect(frame, 1000);
  const host = new MessageChannel();
  let pressed = 0;
  host.port1.onmessage = (e: MessageEvent) => {
    const m = e.data as { type: string };
    if (m.type === "ready") host.port1.postMessage({ type: "output", v: 1, run: { id: "test-run", at: "2000-01-01T00:00:00Z" }, files: {}, next: "test-n" });
    if (m.type === "press") pressed++;
  };
  for (const fn of [...listeners]) fn({ data: { type: "port", v: 1 }, source: parent, ports: [host.port2] } as unknown as MessageEvent);
  await ch.output;
  const inFlight = ch.press("hello", {});
  ch.close();
  assert.deepEqual(await inFlight, { state: "failed", why: "the view closed" });
  assert.deepEqual(await ch.press("hello", {}), { state: "failed", why: "the view closed" });
  assert.equal(listeners.size, 0);
  assert.equal(pressed <= 1, true);
  host.port1.close();
});
