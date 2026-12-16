// bin/new: it renames everything on a fresh copy, replaces AGENTS.md's
// opening, keeps the audit skill, and refuses a second run; and the
// skill's path, bin/new then bin/validate, ends ready.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { opening } from "../scripts/new.ts";
import { copyTree, gitInit, lastLine, linkTools, nested, remove, sh } from "./tree.ts";

const read = (dir: string, f: string) => fs.readFileSync(path.join(dir, f), "utf8");

test("bin/new renames the copy, resets it, and refuses a second run", () => {
  const dir = copyTree();
  try {
    linkTools(dir);
    const r = sh(dir, "bin/new", ["weather"]);
    assert.equal(r.status, 0, r.out + r.err);
    const pkg = JSON.parse(read(dir, "package.json")) as { name: string; version: string };
    assert.deepEqual([pkg.name, pkg.version], ["tehas-plugin-weather", "0.0.0"]);
    const m = JSON.parse(read(dir, "tehas-plugin.json")) as { name: string; label: string };
    assert.deepEqual([m.name, m.label], ["weather", "Weather"]);
    assert.match(read(dir, "src/view/index.html"), /<title>Weather<\/title>[\s\S]*<plugin-weather-inspector>/);
    assert.match(read(dir, "dist/view/inspector.js"), /"plugin-weather-inspector"/);
    assert.match(read(dir, "README.md"), /^# tehas-plugin-weather\n/);
    assert.doesNotMatch(read(dir, "README.md"), /example-only|connectivity check for a new factory/);
    assert.equal(read(dir, "CHANGELOG.md"), "# Changelog\n\n## Unreleased\n");
    const agents = read(dir, "AGENTS.md");
    assert.ok(agents.includes(opening("weather")));
    assert.doesNotMatch(agents, /This repository is a sample/);
    assert.ok(fs.existsSync(path.join(dir, "skills/audit/SKILL.md")), "the audit skill stays");
    assert.ok(!fs.existsSync(path.join(dir, "tests/new.test.ts")), "bin/new's own tests go with the template");

    const again = sh(dir, "bin/new", ["other"]);
    assert.equal(again.status, 1);
    assert.match(again.err, /already the plugin tehas-plugin-weather; bin\/new runs once/);
  } finally {
    remove(dir);
  }
});

test("bin/new refuses a bad name", () => {
  const dir = copyTree();
  try {
    linkTools(dir);
    const r = sh(dir, "bin/new", ["Not-A-Name"]);
    assert.equal(r.status, 1);
    assert.match(r.err, /the name must be 1 to 12 lowercase letters and digits/);
  } finally {
    remove(dir);
  }
});

test("the audit skill's path: bin/new, then bin/validate says ready, with nothing committed", { skip: nested && "inside bin/validate" }, () => {
  const dir = copyTree();
  try {
    linkTools(dir);
    // A fresh clone of the template: a git repository, as the architecture
    // test reads its tracked files. What bin/new changes stays uncommitted.
    gitInit(dir);
    assert.equal(sh(dir, "bin/new", ["weather"]).status, 0);
    const r = sh(dir, "bin/validate");
    assert.equal(lastLine(r.out), "ready", r.out + r.err);
  } finally {
    remove(dir);
  }
});

test("bin/new --no-wasm is refused: here the WebAssembly part is the plugin", { skip: nested && "inside bin/validate" }, () => {
  // The template ships wasm as an optional part. This plugin is its
  // WebAssembly part: the inspector exists to read wasm, so there is no
  // wasm-less plugin to validate. bin/new says so instead of pretending.
  const dir = copyTree();
  try {
    linkTools(dir);
    gitInit(dir);
    const r = sh(dir, "bin/new", ["plain", "--no-wasm"]);
    assert.equal(r.status, 1, r.out + r.err);
    assert.match(r.err, /--no-wasm does not apply/);
    // Nothing was changed: the copy is still the template, wasm and all.
    assert.ok(fs.existsSync(path.join(dir, "src/wasm/playground/src/lib.rs")), "the crate stays");
    assert.ok("wasm" in (JSON.parse(read(dir, "tehas-plugin.json")) as object), "the wasm field stays");
  } finally {
    remove(dir);
  }
});
