// The WebAssembly route: the score module built from src/wasm/score/, loaded
// through the stub's wasm.load as the operator loads it, and called by the
// timed run. bin/new --no-wasm removes this file with the part.
//
// TODO(#3297): moves to `tehas plugin test` with the driver's tests.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, test } from "node:test";
import type { Nota } from "#dist/driver/nota.js";
import { scoreCall, scoreOf, seedOf } from "#dist/driver/score.js";
import { root } from "../sim/root.ts";
import { stand } from "../sim/stub/state.ts";
import { wasm } from "../sim/stub/tehas.ts";
import { go, tagged } from "./ctx.ts";

beforeEach(() => stand.reset());

// The module's mix, written again as the test's oracle.
function mix(len: number, seed: number): number {
  let h = (seed ^ Math.imul(len, 0x9e3779b9)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

test("the module is pure compute with scalars: no imports, no memory, its name section kept", () => {
  const mod = new WebAssembly.Module(fs.readFileSync(path.join(root, "dist/wasm/score.wasm")));
  assert.deepEqual(WebAssembly.Module.imports(mod), []);
  assert.ok(WebAssembly.Module.exports(mod).some((e) => e.name === "score" && e.kind === "function"));
  assert.equal(WebAssembly.Module.customSections(mod, "name").length, 1);
});

test("the module is built for wasm32-unknown-unknown, as the manifest's recipe says: no WASI, imports nothing, name section kept", () => {
  const toolchain = fs.readFileSync(path.join(root, "src/wasm/score/rust-toolchain.toml"), "utf8");
  assert.match(toolchain, /^targets = \["wasm32-unknown-unknown"\]$/m);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "tehas-plugin.json"), "utf8")) as { wasm: { score: { recipe: string } } };
  assert.match(manifest.wasm.score.recipe, /--target wasm32-unknown-unknown\b/);
  const mod = new WebAssembly.Module(fs.readFileSync(path.join(root, "dist/wasm/score.wasm")));
  assert.deepEqual(WebAssembly.Module.imports(mod), []);
  assert.ok(!WebAssembly.Module.exports(mod).some((e) => e.name === "_initialize"), "no WASI reactor start");
  assert.equal(WebAssembly.Module.customSections(mod, "name").length, 1);
});

test("scoreOf gives the module's score of the text's length and seed", () => {
  const score = scoreCall(wasm.load("score"));
  assert.equal(seedOf("hello"), 532);
  for (const text of ["", "hello", "Sia hereditage instruction"]) assert.equal(scoreOf(text, score), mix(text.length, seedOf(text)));
  assert.throws(() => scoreOf("hello", undefined), { message: "the score module has no score" });
});

test("the timed run scores each note's text through the module", () => {
  const n = (go({ trigger: "clock" }) as Nota[])[0];
  assert.ok(n);
  assert.equal(n.score, scoreOf(n.text, scoreCall(wasm.load("score"))));
});

test("Module.call takes and gives numbers as Float64Arrays, and an export it lacks is missing", () => {
  const module = wasm.load("score");
  assert.equal((module.call("score", new Float64Array([5, 532]))[0] ?? 0) >>> 0, mix(5, 532), "the i32 comes back as a signed number");
  assert.throws(() => module.call("nothing", new Float64Array()), tagged("missing"));
  assert.throws(() => wasm.load("other"), tagged("not-granted"));
});

test("Module.copyIn and copyOut move bytes through the module's memory, inside its bounds", () => {
  const module = wasm.load("score");
  module.copyIn(8, new Uint8Array([1, 2, 3]));
  assert.deepEqual([...module.copyOut(8, 3)], [1, 2, 3]);
  assert.throws(() => module.copyOut(0, 2 ** 31), /outside the module's memory/);
  assert.throws(() => module.copyIn(-1, new Uint8Array([1])), /outside the module's memory/);
});
