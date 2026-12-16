// bin/new: it renames everything on a fresh copy, replaces AGENTS.md's
// opening, keeps the make-a-plugin skill, and refuses a second run; and the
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
    assert.match(read(dir, "src/view/index.html"), /<title>Weather<\/title>[\s\S]*<plugin-weather>/);
    assert.match(read(dir, "dist/view/hello.js"), /"plugin-weather"/);
    assert.match(read(dir, "README.md"), /^# tehas-plugin-weather\n/);
    assert.doesNotMatch(read(dir, "README.md"), /example-only|connectivity check for a new factory/);
    assert.equal(read(dir, "CHANGELOG.md"), "# Changelog\n\n## Unreleased\n");
    const agents = read(dir, "AGENTS.md");
    assert.ok(agents.includes(opening("weather")));
    assert.doesNotMatch(agents, /This repository is a sample/);
    assert.ok(fs.existsSync(path.join(dir, "skills/make-a-plugin/SKILL.md")), "the make-a-plugin skill stays");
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

test("the make-a-plugin skill's path: bin/new, then bin/validate says ready, with nothing committed", { skip: nested && "inside bin/validate" }, () => {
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

test("bin/new --no-wasm removes the WebAssembly part and rust, and the plugin still validates", { skip: nested && "inside bin/validate" }, () => {
  const dir = copyTree();
  try {
    linkTools(dir);
    gitInit(dir);
    const r = sh(dir, "bin/new", ["plain", "--no-wasm"]);
    assert.equal(r.status, 0, r.out + r.err);
    assert.match(r.out, /the WebAssembly part out: src\/wasm\/score\//);
    for (const f of ["src/wasm", "dist/wasm", "src/driver/score.ts", "tests/wasm.test.ts"]) assert.ok(!fs.existsSync(path.join(dir, f)), f);
    assert.doesNotMatch(read(dir, ".tehas/tehas.toml"), /rust/);
    assert.doesNotMatch(read(dir, "src/driver/main.ts"), /score|part: wasm/);
    assert.ok(!("wasm" in (JSON.parse(read(dir, "tehas-plugin.json")) as object)), "no wasm field");
    for (const f of ["README.md", "AGENTS.md"]) {
      assert.doesNotMatch(read(dir, f), /part: wasm|WebAssembly route|scores each note|--no-wasm. removes/, f);
    }
    // The architecture test reads git's tracked files, and from v3 a tracked
    // .rs file asks for rs-escape: the removal is staged, as the new
    // plugin's first commit takes it.
    assert.equal(sh(dir, "git", ["add", "-A"]).status, 0);
    const v = sh(dir, "bin/validate");
    assert.equal(lastLine(v.out), "ready", v.out + v.err);
  } finally {
    remove(dir);
  }
});
