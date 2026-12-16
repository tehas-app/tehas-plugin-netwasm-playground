// Builds every module listed in the manifest `wasm` block into dist/wasm
// and (with --record) regenerates src/driver/corpus.data.ts with the facts
// the driver and tests quote: bytes, sha256, imports, exports, name
// section, and the wasm-tools verdict at build time.
//
// Nothing here is faked: every fact is measured from the bytes that this
// script just produced. Refusal fixtures are hand-authored shapes (see
// src/wasm/*) or byte splices performed below; their expected verdicts in
// src/driver/corpus.ts are the audit rules' predictions, and
// tests/corpus.test.ts checks those predictions against wasm-tools itself.
//
// NetWasm components (netwasm-* entries) are built by
// scripts/netwasm/build-component.mjs against the pinned v0.2.5 toolchain
// tarball (sha256 0640e4cc...a708). The built components are kept as
// trusted copies under testdata/netwasm/ (committed, like the .wat
// sources), so bin/build and the tests are offline without the toolchain;
// their sha256 is pinned in src/driver/corpus.data.ts and re-checked on
// every run. With NETWASM_TOOLCHAIN set, --record rebuilds each component
// from its C# source through the pinned toolchain and refreshes the copy;
// `--refresh <entry>` rebuilds just one. With no copy and no toolchain
// the script fails with the exact reason and the recipe.

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hasNameSection, listExports, listImports } from "./netwasm/wasm-sections.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const DIST = path.join(root, "dist", "wasm");
const TESTDATA = path.join(root, "testdata", "netwasm");
const SCRATCH = path.join(root, "build", "netwasm-scratch");
const RECORD = process.argv.includes("--record");
const TOOLCHAIN = process.env.NETWASM_TOOLCHAIN ?? "";
const refreshAt = process.argv.indexOf("--refresh");
const REFRESH = refreshAt >= 0 ? process.argv[refreshAt + 1] : null;

const manifest = JSON.parse(readFileSync(path.join(root, "tehas-plugin.json"), "utf8"));
const entries = Object.entries(manifest.wasm);

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function wat2wasm(watPath, outPath, flags = []) {
  execFileSync("wat2wasm", [...flags, watPath, "-o", outPath], { stdio: "pipe" });
}

function wasmToolsValidate(file) {
  const result = spawnSync("wasm-tools", ["validate", file], { stdio: "pipe" });
  return result.status === 0;
}

// ---- generated WAT sources -------------------------------------------------

/** 2000 env.* function imports: the import-list size teacher. */
function writeHugeImportsWat() {
  const dir = path.join(root, "src", "wasm", "huge-imports");
  mkdirSync(dir, { recursive: true });
  const lines = ["(module"];
  for (let i = 0; i < 2000; i += 1) lines.push(`  (import "env" "hook_${i}" (func))`);
  lines.push('  (memory (export "memory") 1)');
  lines.push('  (func (export "probe") (result i32) (i32.const 1))');
  lines.push(")");
  const file = path.join(dir, "huge-imports.wat");
  writeFileSync(file, `${lines.join("\n")}\n`);
  return file;
}

/**
 * A GC subtype chain 128 types deep with cumulative reference fields.
 * wasm-tools caps sub type hierarchies at depth 63 ("sub type hierarchy
 * too deep"), so this module is a real deep-nested-type-tree refusal,
 * measured with wasm-tools at build time.
 */
function writeDeepTypesWat(depth = 128) {
  const dir = path.join(root, "src", "wasm", "deep-types");
  mkdirSync(dir, { recursive: true });
  const lines = ["(module", "(type $t0 (sub (struct (field i32))))"];
  for (let i = 1; i < depth; i += 1) {
    const fields = ["(field i32)", ...Array.from({ length: i }, (_, j) => `(field (ref $t${j + 1}))`)];
    lines.push(`(type $t${i} (sub $t${i - 1} (struct ${fields.join(" ")})))`);
  }
  lines.push('(func (export "deep") (result i32) (i32.const 1))');
  lines.push(")");
  const file = path.join(dir, "deep-types.wat");
  writeFileSync(file, `${lines.join("\n")}\n`);
  return file;
}

// ---- byte splices ----------------------------------------------------------

/** Prepend a custom section whose name is the single byte 0xFF (invalid). */
function spliceBadCustomSection(baseBytes, outPath) {
  const payload = Uint8Array.from([0x01, 0xff]); // name length 1, byte 0xFF
  const header = baseBytes.subarray(0, 8); // magic + version
  const rest = baseBytes.subarray(8);
  const section = Uint8Array.from([0, payload.length, ...payload]);
  writeFileSync(outPath, Uint8Array.from([...header, ...section, ...rest]));
}

/** A wasmtime.precompiled custom section on a small module: H5 teacher. */
function writePrecompiledCwasm(baseBytes, outPath) {
  const nameText = new TextEncoder().encode("wasmtime.precompiled");
  const marker = new TextEncoder().encode("netwasm-playground H5 teaching fixture: not a module entry, refused by extension at vetting");
  const payload = [...varuintBytes(nameText.length), ...nameText, ...marker];
  const header = baseBytes.subarray(0, 8);
  const rest = baseBytes.subarray(8);
  const section = Uint8Array.from([0, ...varuintBytes(payload.length), ...payload]);
  writeFileSync(outPath, Uint8Array.from([...header, ...section, ...rest]));
}

function varuintBytes(value) {
  const out = [];
  let v = value;
  for (;;) {
    const byte = v & 0x7f;
    v = Math.floor(v / 128);
    out.push(byte | (v > 0 ? 0x80 : 0));
    if (v === 0) return out;
  }
}

// ---- NetWasm component tier ------------------------------------------------

function buildComponent(entry, conf) {
  const sourceDirPath = path.join(root, conf.source.replace(/\/$/, ""));
  const programCs = path.join(sourceDirPath, "Program.cs");
  if (!existsSync(programCs)) throw new Error(`${entry}: missing ${programCs}`);
  const recipe = conf.recipe.match(/--recipe ([a-z-]+)/)?.[1] ?? entry.replace(/^netwasm-/, "");
  // An entry is an unoptimised fixture when its manifest recipe names the
  // playground's own -O0 core profile (see build-component.mjs --core-opt).
  const coreOpt = /core-opt\s+O0/.test(conf.recipe) ? "O0" : "";
  const fixture = path.join(TESTDATA, `${entry}.wasm`);
  const outPath = path.join(root, conf.path);
  // The copy is rebuilt from the toolchain when it is missing, when it is
  // the named --refresh entry, or on any --record run that has the
  // toolchain: then every component is freshly compiled from its C#.
  const rebuild = !existsSync(fixture) || REFRESH === entry || (RECORD && TOOLCHAIN !== "");
  if (!rebuild) {
    // The trusted copy, pinned by sha256 in src/driver/corpus.data.ts and
    // rehashed on every run below. bin/build stays offline without the
    // toolchain: the copy is its own input, like the .wat sources are.
    copyFileSync(fixture, outPath);
    return;
  }
  if (!TOOLCHAIN) {
    throw new Error(
      `${entry}: no trusted copy at ${path.relative(root, fixture)} and no toolchain set; export NETWASM_TOOLCHAIN=/path/to/extracted/v0.2.5/toolchain root (tarball sha256 0640e4cc893174d1a3ccd7dd0d7deeb81f91791596c660f6109109df4cd1a708) and rerun bin/build`,
    );
  }
  const sourceHash = sha256(readFileSync(programCs)).slice(0, 16);
  const key = `${entry}-${recipe}-${coreOpt || "run"}-${sourceHash}`;
  mkdirSync(SCRATCH, { recursive: true });
  mkdirSync(TESTDATA, { recursive: true });
  const built = path.join(SCRATCH, `${key}.wasm`);
  const args = [
    path.join(here, "netwasm", "build-component.mjs"),
    "--toolchain",
    TOOLCHAIN,
    "--recipe",
    recipe,
    "--source",
    programCs,
    "--out",
    built,
    "--log",
    `${built}.log`,
  ];
  if (coreOpt) args.push("--core-opt", coreOpt);
  execFileSync(process.execPath, args, { cwd: root, stdio: "inherit" });
  copyFileSync(built, fixture);
  copyFileSync(built, outPath);
}

// ---- main ------------------------------------------------------------------

mkdirSync(DIST, { recursive: true });
const built = [];
for (const [entry, conf] of entries) {
  const outPath = path.join(root, conf.path);
  mkdirSync(path.dirname(outPath), { recursive: true });
  switch (entry) {
    case "playground":
      if (!existsSync(outPath)) throw new Error("playground: build the crate first (bin/build runs cargo; make-corpus only measures it)");
      break;
    case "abort-only":
      wat2wasm(path.join(root, "src/wasm/abort-only/abort-only.wat"), outPath, ["--debug-names"]);
      break;
    case "wasi-not-null":
      wat2wasm(path.join(root, "src/wasm/wasi-not-null/wasi-not-null.wat"), outPath, ["--debug-names"]);
      break;
    case "shared-memory":
      wat2wasm(path.join(root, "src/wasm/shared-memory/shared-memory.wat"), outPath, ["--enable-threads", "--debug-names"]);
      break;
    case "stripped-name":
      wat2wasm(path.join(root, "src/wasm/stripped-name/stripped-name.wat"), outPath);
      break;
    case "bad-custom-section":
      spliceBadCustomSection(readFileSync(path.join(DIST, "stripped-name.wasm")), outPath);
      break;
    case "huge-imports":
      wat2wasm(writeHugeImportsWat(), outPath, ["--debug-names"]);
      break;
    case "deep-types":
      execFileSync("wasm-tools", ["parse", writeDeepTypesWat(), "-o", outPath], { stdio: "pipe" });
      break;
    case "precompiled-cwasm":
      writePrecompiledCwasm(readFileSync(path.join(DIST, "stripped-name.wasm")), outPath);
      break;
    default:
      if (!entry.startsWith("netwasm-")) throw new Error(`${entry}: no generator registered`);
      buildComponent(entry, conf);
  }
  const bytes = readFileSync(outPath);
  const facts = { bytes: bytes.byteLength, sha256: sha256(bytes) };
  try {
    facts.component = !(
      bytes.length >= 8 &&
      bytes[0] === 0x00 &&
      bytes[1] === 0x61 &&
      bytes[2] === 0x73 &&
      bytes[3] === 0x6d &&
      bytes[4] === 0x01 &&
      bytes[5] === 0x00 &&
      bytes[6] === 0x00 &&
      bytes[7] === 0x00
    );
    if (facts.component) {
      // A component's section table is the component grammar; the driver
      // never loads one, so only the validator's word is measured here.
      facts.imports = [];
      facts.importKinds = [];
      facts.exports = [];
      facts.nameSection = false;
    } else {
      facts.imports = listImports(bytes).map((i) =>
        i.kind === "memory" ? `${i.module}.${i.name}:${i.kind}${i.shared ? ":shared" : ""}` : `${i.module}.${i.name}:${i.kind}`,
      );
      facts.importKinds = listImports(bytes).map((i) => i.kind);
      facts.sharedMemory = listImports(bytes).some((i) => i.kind === "memory" && i.shared);
      facts.memory64 = listImports(bytes).some((i) => i.kind === "memory" && i.memory64);
      facts.exports = listExports(bytes);
      facts.exportedMemory = facts.exports.includes("memory");
      facts.nameSection = hasNameSection(bytes);
    }
    facts.validatorOk = conf.path.endsWith(".cwasm") ? null : wasmToolsValidate(outPath);
  } catch (error) {
    facts.parseError = String(error?.message ?? error);
    facts.validatorOk = false;
  }
  built.push({ entry, file: conf.path, ...facts });
}

const total = built.reduce((sum, row) => sum + row.bytes, 0);
console.log(`corpus: ${built.length} modules, ${(total / 1048576).toFixed(2)} MiB total`);
for (const row of built) {
  console.log(`${row.entry}\t${row.bytes}\t${row.sha256.slice(0, 12)}\timports=${JSON.stringify(row.imports ?? [])}\tvalid=${row.validatorOk}`);
}
if (total > 24 * 1048576) throw new Error(`corpus exceeds the 24 MiB budget: ${(total / 1048576).toFixed(2)} MiB`);

if (RECORD) {
  const EMBED_LIMIT = 4096;
  const rows = built.map((row) => ({
    ...row,
    embed:
      row.bytes <= EMBED_LIMIT && row.parseError === undefined && !row.file.endsWith(".cwasm")
        ? Buffer.from(readFileSync(path.join(root, row.file))).toString("base64")
        : null,
  }));
  const banner = [
    "// Generated by scripts/make-corpus.mjs --record. Do not edit by hand:",
    "// the bytes come from dist/wasm, which bin/build produces from the",
    "// sources under src/wasm (see each manifest wasm entry's recipe).",
    "// The embed field carries base64 of modules small enough for the view",
    "// to parse in browser JS; larger rows are table-only.",
  ].join("\n");
  writeFileSync(
    path.join(root, "src", "driver", "corpus.data.ts"),
    `${banner}\nexport interface CorpusFact {\n  entry: string;\n  file: string;\n  bytes: number;\n  sha256: string;\n  component?: boolean;\n  imports?: string[];\n  importKinds?: string[];\n  sharedMemory?: boolean;\n  memory64?: boolean;\n  exports?: string[];\n  exportedMemory?: boolean;\n  nameSection?: boolean;\n  validatorOk?: boolean | null;\n  parseError?: string;\n  embed: string | null;\n}\n\nexport const corpusFacts: CorpusFact[] = ${JSON.stringify(rows, null, 1)};\n`,
  );
  console.log("recorded src/driver/corpus.data.ts");
} else {
  // Verify pins against the recorded table when it exists.
  const dataFile = path.join(root, "src", "driver", "corpus.data.ts");
  if (existsSync(dataFile)) {
    // Read the pins straight from the table text, so the check works
    // however the file's object keys are quoted (a formatter's business).
    const text = readFileSync(dataFile, "utf8").replace(/^[\s\S]*?export const corpusFacts[^[]*/, "");
    const recorded = [...text.matchAll(/"?entry"?:\s*"([^"]+)",[\s\S]*?"?sha256"?:\s*"([0-9a-f]{64})"/g)].map((m) => ({
      entry: m[1],
      sha256: m[2],
    }));
    for (const row of built) {
      const pin = recorded.find((r) => r.entry === row.entry);
      if (!pin) throw new Error(`${row.entry}: not in the recorded pins (rerun make-corpus --record)`);
      if (pin.sha256 !== row.sha256)
        throw new Error(`${row.entry}: sha256 ${row.sha256.slice(0, 12)}... does not match the recorded pin ${pin.sha256.slice(0, 12)}...`);
    }
    console.log("verified all sha256 pins against src/driver/corpus.data.ts");
  }
}

// Clean up any stray files under dist/wasm not named by the manifest.
const declared = new Set(entries.map(([, conf]) => path.basename(conf.path)));
for (const name of readdirSync(DIST)) {
  if (!declared.has(name) && statSync(path.join(DIST, name)).isFile()) rmSync(path.join(DIST, name));
}
