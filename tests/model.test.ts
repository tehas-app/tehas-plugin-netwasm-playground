// The inspector's pure model: what the host's output and the press's answer
// mean, and the wasm reader that only reads bytes. The reader is held to
// the build-side twin, scripts/netwasm/wasm-sections.mjs, over every
// embedded fixture: the frame and the build must never disagree about a
// module's shape.
import assert from "node:assert/strict";
import { test } from "node:test";
import { corpusFacts } from "#dist/driver/corpus.data.js";
import type { Answer } from "#dist/view/inspector.model.js";
import { fromAnswer, fromOutput, readWasm, size, unbase64 } from "#dist/view/inspector.model.js";
import type { Files, Frame } from "#dist/view/source.js";
import { connect } from "#dist/view/source.js";
import { hasNameSection, listExports, listImports } from "../scripts/netwasm/wasm-sections.mjs";

const files = (value: Files): { state: "ok"; value: Files } => ({ state: "ok", value });

const row = (entry: string) => ({
  entry,
  file: `dist/wasm/.wasm`,
  bytes: 100,
  sha256: "0".repeat(64),
  verdict: "accept" as const,
  reasons: [],
  expected: "accept" as const,
  agrees: true,
  what: "test",
  rule: "test",
  spec: "test",
});

test("output: a corpus report, none yet, and each failure", () => {
  assert.deepEqual(fromOutput(files({})), { state: "ok", value: null });
  const report = { spec: "2.0.0-r14", totalBytes: 100, totalBudgetBytes: 1048576, rows: [row("a")], embeds: [] };
  assert.deepEqual(fromOutput(files({ "corpus.json": JSON.stringify(report) })), { state: "ok", value: report });
  assert.deepEqual(fromOutput(files({ "corpus.json": "{" })), { state: "failed", why: "corpus.json is no JSON" });
  assert.deepEqual(fromOutput(files({ "corpus.json": '{"rows": 1}' })), { state: "failed", why: "not a corpus report" });
  assert.deepEqual(fromOutput({ state: "failed", why: "down: test" }), { state: "failed", why: "down: test" });
});

test("answer: an inspect answer, and anything else refused", () => {
  const a: Answer = { kind: "inspect", for: "test-user", rows: [{ entry: "a", verdict: "accept", agrees: true }] };
  assert.deepEqual(fromAnswer({ state: "ok", value: a }), { state: "ok", value: a });
  assert.deepEqual(fromAnswer({ state: "ok", value: { kind: "inspect", rows: [] } }), { state: "failed", why: "not an inspect answer" });
  assert.deepEqual(fromAnswer({ state: "ok", value: null }), { state: "failed", why: "not an inspect answer" });
});

const MODULE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 2, 13, 1, 3, 101, 110, 118, 5, 97, 98, 111, 114, 116, 0, 0, 3, 3, 1, 0, 1, 7, 10, 1, 6, 109, 101, 109, 111,
  114, 121, 2, 0, 10, 4, 1, 2, 0, 11,
]); // magic+version, type, env.abort import, memory, memory export, empty code

test("the reader: a core module's sections, imports and exports", () => {
  const facts = readWasm(MODULE);
  assert.equal(facts.shape, "core");
  assert.deepEqual(facts.imports, ["env.abort:func"]);
  assert.deepEqual(facts.exports, ["memory"]);
  assert.equal(facts.error, undefined);
  assert.equal(facts.sections.length, 5);
});

test("the reader: garbage is reported, never thrown", () => {
  assert.equal(readWasm(new Uint8Array([1, 2, 3])).error, "not a wasm module (bad magic)");
  assert.equal(readWasm(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 7, 200])).error, "truncated section header");
});

test("the reader agrees with the build's twin over every embedded fixture", () => {
  for (const fact of corpusFacts) {
    if (fact.embed === null) continue;
    const bytes = unbase64(fact.embed);
    if (bytes === null) throw new Error(`${fact.entry}: embed is not base64`);
    const facts = readWasm(bytes);
    const buildImports = listImports(bytes).map((i) => `${i.module}.${i.name}:${i.kind}`);
    const buildExports = listExports(bytes);
    if (fact.entry === "bad-custom-section") {
      assert.notEqual(facts.error, undefined, "the malformed section must stop the reader too");
      continue;
    }
    assert.equal(facts.error, undefined, `${fact.entry}: `);
    assert.deepEqual(facts.imports, buildImports, `${fact.entry}: imports`);
    assert.deepEqual(facts.exports, buildExports, `${fact.entry}: exports`);
    assert.equal(facts.hasNameSection, hasNameSection(bytes), `${fact.entry}: name section`);
    assert.equal(facts.shape, fact.component === true ? "component" : "core", `${fact.entry}: shape`);
  }
});

test("the reader: shared memory shows as the refused shape", () => {
  // (module (import "env" "memory" (memory 1 1 shared))) — one import, shared flag set.
  const shared = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 2, 9, 1, 3, 101, 110, 118, 6, 109, 101, 109, 111, 114, 121, 2, 3, 1, 1]);
  const facts = readWasm(shared);
  assert.equal(facts.sharedMemoryImport, true);
});

test("unbase64 and size", () => {
  assert.deepEqual([...(unbase64("AGFzbQEAAAA=") ?? [])], [0, 97, 115, 109, 1, 0, 0, 0]);
  assert.equal(unbase64("###"), null);
  assert.equal(size(100), "100 B");
  assert.equal(size(2048), "2.0 KiB");
  assert.equal(size(3 * 1048576), "3.00 MiB");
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
