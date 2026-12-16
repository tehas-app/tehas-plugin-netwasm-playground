// The corpus laws: every fixture parses with wasm-tools, every sha256
// matches its pin, the expected-verdict table adds up, the refusal shapes
// are refused for the rule they name, the big fixture sits in its band,
// the corpus stays under 24 MiB, and the whole suite ran offline — no
// network, no toolchain: the bytes under dist/wasm are the ones recorded.
//
// This is where the hand table (src/driver/corpus.ts), the measured facts
// (src/driver/corpus.data.ts) and the audit rules (src/driver/audit.ts)
// meet: a disagreement between any two fails the suite. Nothing here fakes
// a verdict: wasm-tools speaks for validation, and the byte reader for
// sections, imports and exports.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { corpusRules } from "#dist/driver/corpus.js";
import { corpusFacts, type CorpusFact } from "#dist/driver/corpus.data.js";
import { COMPONENT_MAX, inspect, MODULE_MAX, vet } from "#dist/driver/audit.js";
import { listExports, listImports, hasNameSection, parseSections } from "../scripts/netwasm/wasm-sections.mjs";
import { root } from "../sim/root.ts";

const manifest = JSON.parse(fs.readFileSync(path.join(root, "tehas-plugin.json"), "utf8")) as {
  wasm: Record<string, { path: string; source: string; recipe: string }>;
};

const bytesOf = (fact: CorpusFact) => fs.readFileSync(path.join(root, fact.file));
const validateOk = (file: string): boolean => {
  try {
    execFileSync("wasm-tools", ["validate", path.join(root, file)], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
};

test("every manifest wasm entry has a fact row, and vice versa", () => {
  const listed = Object.keys(manifest.wasm).sort();
  const rows = corpusFacts.map((f) => f.entry).sort();
  assert.deepEqual(rows, listed, "corpus.data.ts matches the manifest");
  assert.deepEqual(
    corpusRules.map((r) => r.entry).sort(),
    listed,
    "the rule table covers every entry, and nothing else",
  );
});

test("every sha256 matches its pin, and every size matches its record", () => {
  for (const fact of corpusFacts) {
    const bytes = bytesOf(fact);
    assert.equal(bytes.byteLength, fact.bytes, `${fact.entry}: size`);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), fact.sha256, `${fact.entry}: sha256`);
  }
});

test("every fixture that is not the H5 teacher parses with wasm-tools, for real", () => {
  for (const fact of corpusFacts) {
    if (fact.entry === "precompiled-cwasm") continue; // H5: refused by name, bytes never read
    const expected = fact.validatorOk !== false;
    assert.equal(validateOk(fact.file), expected, `${fact.entry}: wasm-tools says ${expected ? "valid" : "invalid"}, the record says otherwise`);
  }
});

test("the reader's facts match the bytes: imports, exports, memory, name section", () => {
  for (const fact of corpusFacts) {
    if (fact.component === true || fact.entry === "precompiled-cwasm") continue;
    const bytes = bytesOf(fact);
    try {
      parseSections(bytes);
    } catch (e) {
      // bad-custom-section and deep-types are shaped so the reader (like
      // any parser) gives up: the record must say so in parseError.
      assert.ok(fact.parseError !== undefined || !validateOk(fact.file), `${fact.entry}: unreadable but unrecorded: ${String(e)}`);
      continue;
    }
    const imports = listImports(bytes).map((i) => (i.kind === "memory" ? `${i.module}.${i.name}:${i.kind}${i.shared ? ":shared" : ""}` : `${i.module}.${i.name}:${i.kind}`));
    assert.deepEqual(fact.imports, imports, `${fact.entry}: imports`);
    assert.deepEqual(fact.exports, listExports(bytes), `${fact.entry}: exports`);
    assert.equal(fact.nameSection, hasNameSection(bytes), `${fact.entry}: name section`);
    assert.equal(
      fact.sharedMemory,
      listImports(bytes).some((i) => i.kind === "memory" && i.shared),
      `${fact.entry}: shared memory`,
    );
  }
});

test("every expected verdict agrees with the audit, and the table adds up", () => {
  let accepted = 0;
  let refused = 0;
  for (const rule of corpusRules) {
    const fact = corpusFacts.find((f) => f.entry === rule.entry);
    assert.ok(fact, `${rule.entry}: no facts`);
    const row = inspect(fact!, rule);
    assert.equal(row.verdict, rule.expected, `${rule.entry}: the audit says ${row.verdict}, the table expects ${rule.expected}: ${row.reasons.join(" | ")}`);
    assert.ok(row.agrees);
    if (row.verdict === "accept") accepted += 1;
    else refused += 1;
  }
  assert.ok(accepted >= 2 && refused >= 10, `the corpus teaches both ways (accepted ${accepted}, refused ${refused})`);
});

test("the refusal shapes are refused for the rule they name", () => {
  const byEntry = new Map(corpusFacts.map((f) => [f.entry, f]));
  const reasons = (entry: string) => vet(byEntry.get(entry)!).reasons.join(" | ");
  assert.match(reasons("wasi-not-null"), /wasi_snapshot_preview1\./);
  assert.match(reasons("wasi-not-null"), /preopens, no sockets/);
  assert.match(reasons("shared-memory"), /shared imported memory/);
  assert.match(reasons("stripped-name"), /name section/);
  assert.match(reasons("bad-custom-section"), /cannot even be read|does not validate/);
  assert.match(reasons("huge-imports"), /2000|outside the allowed list/);
  assert.match(reasons("deep-types"), /does not validate|cannot even be read/);
  assert.match(reasons("precompiled-cwasm"), /H5: precompiled code/);
  for (const entry of ["netwasm-hello", "netwasm-linq", "netwasm-regex", "netwasm-json", "netwasm-generated", "netwasm-hashing"]) {
    assert.match(reasons(entry), /core modules only for plugins/);
  }
  assert.match(reasons("netwasm-linq"), /8 MiB per-module cap/);
});

test("the accepted shapes are accepted for being clean: the purest module imports nothing", () => {
  const playground = corpusFacts.find((f) => f.entry === "playground")!;
  assert.deepEqual(playground.imports, []);
  assert.ok(playground.nameSection);
  assert.deepEqual(vet(playground).reasons, []);
  const abortOnly = corpusFacts.find((f) => f.entry === "abort-only")!;
  assert.deepEqual(abortOnly.imports, ["env.abort:func"]);
  assert.equal(vet(abortOnly).verdict, "accept");
});

test("the big component sits in its 8-12 MiB band, under COMPONENT_MAX, over the module cap", () => {
  const band = corpusFacts.find((f) => f.entry === "netwasm-generated")!;
  assert.ok(band.component, "the band fixture is a real component");
  assert.ok(
    band.bytes >= 8 * 1048576 && band.bytes <= 12 * 1048576,
    `netwasm-generated is ${(band.bytes / 1048576).toFixed(2)} MiB, outside the 8-12 MiB band`,
  );
  assert.ok(band.bytes > MODULE_MAX && band.bytes < COMPONENT_MAX);
});

test("the corpus fits its 24 MiB budget", () => {
  const total = corpusFacts.reduce((sum, f) => sum + f.bytes, 0);
  assert.ok(total <= 24 * 1048576, `corpus is ${(total / 1048576).toFixed(2)} MiB`);
});

test("the playground's CRC-32 is the IEEE one: the hashing fixture's number, measured", () => {
  // crc32_of over the bytes of "123456789" must be 0xCBF43926 — the check
  // value System.IO.Hashing's Crc32 prints for the same input, and the one
  // the `netwasm-hashing` component computes in C#.
  const mod = new WebAssembly.Module(fs.readFileSync(path.join(root, "dist/wasm/playground.wasm")));
  const instance = new WebAssembly.Instance(mod, {});
  const memory = instance.exports.memory as WebAssembly.Memory;
  const crcOf = instance.exports.crc32_of as (offset: number, len: number) => number;
  const bytes = new TextEncoder().encode("123456789");
  new Uint8Array(memory.buffer, 4096, bytes.length).set(bytes);
  assert.equal(crcOf(4096, bytes.length) >>> 0, 0xcbf43926);
  // And the score module stays pure compute at the boundary the operator uses.
  assert.deepEqual(WebAssembly.Module.imports(mod), []);
});

test("small fixtures carry their bytes for the view, big ones do not", () => {
  for (const fact of corpusFacts) {
    if (fact.entry === "precompiled-cwasm") {
      assert.equal(fact.embed, null, "the H5 teacher never travels as a module payload");
      continue;
    }
    if (fact.embed !== null) {
      assert.ok(fact.bytes <= 4096, `${fact.entry}: embedded but ${fact.bytes} bytes`);
      const round = Buffer.from(fact.embed, "base64");
      assert.deepEqual([...round], [...bytesOf(fact)], `${fact.entry}: the payload is the file`);
    } else {
      assert.ok(fact.bytes > 4096 || fact.entry === "precompiled-cwasm", `${fact.entry}: small but unembedded`);
    }
  }
});

test("every entry names its source and recipe, and the sources exist", () => {
  for (const [name, entry] of Object.entries(manifest.wasm)) {
    assert.match(entry.path, /^dist\/wasm\/[A-Za-z0-9._-]+$/, `${name}: path`);
    assert.match(entry.source, /^src(\/[A-Za-z0-9._-]+)+\/?$/, `${name}: source`);
    assert.ok(entry.recipe.length > 10, `${name}: recipe`);
    assert.ok(fs.existsSync(path.join(root, entry.source)), `${name}: ${entry.source} exists`);
  }
});
