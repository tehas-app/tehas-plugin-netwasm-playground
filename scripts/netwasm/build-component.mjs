// Builds one WASI component with the pinned NetWasm.Playground browser
// toolchain, from a C# source file in this repository.
//
// The toolchain is untrusted data until its bytes match the pin. This script:
//   - verifies the extracted toolchain against its content manifest
//     (the same checks as upstream's eng/toolchain-release.py verify_staged),
//   - runs the toolchain's own worker modules under node:worker_threads
//     through scripts/netwasm/worker-main.mjs (a minimal environment, cwd in
//     this project, a file-only fetch; nothing here opens a socket),
//   - runs the toolchain's tools host (wasm-tools and Binaryen) on the main
//     thread with corpus-sized limits, porting the phase order from
//     upstream's src/pipeline.ts (compile, runtime link, core link,
//     componentization) for the command project kind.
//
// usage: node scripts/netwasm/build-component.mjs --toolchain <dir> --recipe <id>
//        --source <Program.cs> --out <file.wasm> [--core-opt <O0|O1|O2|Oz>]
//        [--log <file>]
// exit: 0 the component is written; 1 the toolchain failed; 64 usage; 78 the
//       toolchain bytes do not match their pins or are missing.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { NodeChannel } from "./channel.mjs";
import { executeCoreLink } from "./core-link-executor.mjs";
import { listExports, pruneExports } from "./wasm-sections.mjs";

const here = import.meta.dirname;
const root = path.join(here, "..", "..");

function arg(name, required = true) {
  const i = process.argv.indexOf(name);
  if (i < 0) {
    if (required) {
      console.error(`netwasm: ${name} is required`);
      process.exit(64);
    }
    return undefined;
  }
  return process.argv[i + 1];
}

const toolchainDir = path.resolve(arg("--toolchain"));
const recipe = arg("--recipe");
const sourceFile = path.resolve(arg("--source"));
const outFile = path.resolve(arg("--out"));
// --core-opt <O0|O1|O2|Oz> overrides the plan's own core Optimization stage.
// The playground's own "unoptimised" profile is -O0 with debug kept, which
// is what this exposes; the plan default (v0.2.5 coreLinkPlan) is -Oz.
const coreOpt = arg("--core-opt", false);
const logFile = arg("--log", false);

// The toolchain's own index.json names its content directory; verify_staged's
// checks, so a tampered extraction stops the build.
const toolchainRoot = path.join(toolchainDir, "toolchain");
const index = JSON.parse(readFileSync(path.join(toolchainRoot, "index.json"), "utf8"));
const contentDir = path.join(toolchainRoot, index.id);
const manifestPath = path.join(contentDir, "asset-manifest.json");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
if (!/^[a-f0-9]{64}$/.test(index.id) || !/^[a-f0-9]{64}$/.test(index.manifestSha256) || sha(readFileSync(manifestPath)) !== index.manifestSha256) {
  console.error("netwasm: toolchain index or manifest hash mismatch");
  process.exit(78);
}
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
// Upstream's encoded(): json.dumps(sort_keys=True, indent=2) + "\n" — keys
// sorted at every depth (json.dumps sorts recursively; a key list sorts the
// top object only). The manifest is ASCII, so no \u escapes to reproduce.
const sortDeep = (v) =>
  Array.isArray(v)
    ? v.map(sortDeep)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, sortDeep(v[k])]),
        )
      : v;
const encoded = (v) => `${JSON.stringify(sortDeep(v), undefined, 2)}\n`;
const identity = { schemaVersion: manifest.schemaVersion, pins: manifest.pins, assets: manifest.assets, bundles: manifest.bundles };
if (sha(Buffer.from(encoded(identity), "utf8")) !== index.id) {
  console.error("netwasm: toolchain content identity mismatch");
  process.exit(78);
}

const bundleCache = new Map();
function bundleBytes(name) {
  if (!bundleCache.has(name)) {
    const receipt = manifest.bundles[name];
    if (!receipt || !/^[a-f0-9]{64}$/.test(receipt.sha256) || receipt.bytes !== receipt.rawBytes) {
      console.error(`netwasm: invalid tool bundle receipt: ${name}`);
      process.exit(78);
    }
    const bytes = readFileSync(path.join(contentDir, name));
    if (bytes.byteLength !== receipt.bytes || sha(bytes) !== receipt.sha256) {
      console.error(`netwasm: tool bundle integrity failed: ${name}`);
      process.exit(78);
    }
    bundleCache.set(name, bytes);
  }
  return bundleCache.get(name);
}

/** The verified asset loader the upstream host runtimes expect. */
async function loadAsset(name) {
  if (!/^[A-Za-z0-9_.@/-]+$/.test(name) || name.startsWith("/") || name.split("/").includes("..")) {
    throw new Error(`Invalid tool asset path: ${name}`);
  }
  const entry = manifest.assets[name];
  if (!entry || !/^[a-f0-9]{64}$/.test(entry.sha256)) throw new Error(`Invalid tool asset receipt: ${name}`);
  const bytes =
    entry.bundle !== undefined ? bundleBytes(entry.bundle).subarray(entry.offset, entry.offset + entry.bytes) : readFileSync(path.join(contentDir, name));
  if (bytes.byteLength !== entry.bytes || sha(bytes) !== entry.sha256) throw new Error(`Tool asset integrity failed: ${name}`);
  return Uint8Array.from(bytes);
}

// The Binaryen host builds its CLI modules with URL.createObjectURL(new Blob).
// Node imports neither blob: nor data: modules with real module semantics
// (the Emscripten glue uses require and __filename), so record the text at
// construction and hand back a file: URL to the same text under build/.
// Only the tools host uses createObjectURL in this process.
{
  const blobDir = path.join(root, "build", "netwasm-blobs");
  mkdirSync(blobDir, { recursive: true });
  const texts = new WeakMap();
  const OriginalBlob = globalThis.Blob;
  globalThis.Blob = class PatchedBlob extends OriginalBlob {
    constructor(parts, options) {
      super(parts, options);
      texts.set(this, (parts ?? []).map((p) => (typeof p === "string" ? p : "")).join(""));
    }
  };
  // The glue is ESM (export default) but keeps its Node branches, which
  // call require() and read __dirname: neither exists in a real ES module,
  // so give it the CommonJS globals an ESM shim would.
  const preamble =
    'import { createRequire as _cr } from "node:module";\n' +
    'import { fileURLToPath as _ftp } from "node:url";\n' +
    'import { dirname as _dn } from "node:path";\n' +
    "const require = _cr(import.meta.url);\n" +
    "const __filename = _ftp(import.meta.url);\n" +
    "const __dirname = _dn(__filename);\n";
  URL.createObjectURL = (blob) => {
    const text = texts.get(blob) ?? "";
    const file = path.join(blobDir, `${sha(new TextEncoder().encode(text))}.mjs`);
    if (!existsSync(file)) writeFileSync(file, preamble + text);
    return pathToFileURL(file).href;
  };
  URL.revokeObjectURL = () => undefined;
}

const toolsRuntime = await import(pathToFileURL(path.join(contentDir, "hosts/tools-runtime.mjs")).href);
const corpusLimits = {
  maximumInputBytes: 96 * 1048576,
  maximumOutputBytes: 96 * 1048576,
  maximumDiagnosticBytes: 1024 * 1024,
  maximumArgumentBytes: 64 * 1024,
  maximumAssetBytes: 128 * 1048576,
  maximumFiles: 128,
  maximumPathBytes: 255,
  maximumMemoryBytes: 4096 * 1048576,
};
const wasmTools = toolsRuntime.createWasmToolsHost({ loadAsset, wasiShim: toolsRuntime.wasiShim, limits: corpusLimits });
const binaryen = toolsRuntime.createBinaryenHost({ loadAsset, limits: corpusLimits });
async function runTool(tool, args, files, outputs) {
  const request = { args, files, outputs };
  const result = tool === "wasm-tools" ? await wasmTools.run(request) : await binaryen.run(tool, request);
  if (result.exitCode !== 0) {
    throw new Error(`${tool} exited ${result.exitCode}: ${(result.stderr || result.stdout || result.failure || "").slice(0, 2000)}`);
  }
  // FS.readFile hands back a string when the file was written as text; the
  // tools' outputs must be bytes, and emscripten strings are one byte per
  // code unit (latin1), not UTF-8.
  for (const [name, value] of Object.entries(result.files)) {
    if (typeof value === "string") result.files[name] = Uint8Array.from(Buffer.from(value, "latin1"));
  }
  return result.files;
}

const workerEnv = { NETWASM_ASSET_ROOT: contentDir };
const compiler = new NodeChannel({
  workerPath: path.join(here, "worker-main.mjs"),
  env: { ...workerEnv, NETWASM_WORKER: path.join(contentDir, "workers/compiler-worker.mjs") },
});
const linker = new NodeChannel({
  workerPath: path.join(here, "worker-main.mjs"),
  env: { ...workerEnv, NETWASM_WORKER: path.join(contentDir, "workers/lld-worker.mjs") },
});

const progress = [];
const log = (line) => {
  progress.push(line);
  if (logFile) {
    mkdirSync(path.dirname(path.resolve(logFile)), { recursive: true });
    writeFileSync(logFile, `${progress.join("\n")}\n`);
  }
};

const source = readFileSync(sourceFile, "utf8");
log(`compile ${recipe}`);
const compilation = await compiler.request({ operation: "compile", recipe, source }, 30 * 60 * 1000);
if (!compilation.success)
  throw new Error(`compile failed: ${compilation.error ?? compilation.stage ?? "unknown"} ${JSON.stringify(compilation.diagnostics ?? "").slice(0, 2000)}`);
const application = Uint8Array.from(compilation.application);
const runtimePlan = compilation.runtimeLinkPlan;
const corePlan = compilation.coreLinkPlan;
if (!runtimePlan || !corePlan) throw new Error("compiler returned no runtime or core link plan");
if (coreOpt) {
  if (!/^O[0-2z]$/.test(coreOpt)) throw new Error(`bad --core-opt ${coreOpt}`);
  if (corePlan.Optimization?.ToolId !== "wasm-opt") throw new Error("plan carries no wasm-opt Optimization stage");
  corePlan.Optimization.Arguments = corePlan.Optimization.Arguments.map((a) => (a === "-Oz" || /^-O[0-2z]$/.test(a) ? `-${coreOpt}` : a)).filter(
    (a) => !(coreOpt === "O0" && a === "--strip-debug"),
  );
  log(`core optimization profile: -${coreOpt}${coreOpt === "O0" ? " (debug kept)" : ""}`);
}
const dumpPlan = arg("--dump-plan", false);
if (dumpPlan) {
  writeFileSync(dumpPlan, JSON.stringify({ planKeys: Object.keys(compilation), runtimePlanKeys: Object.keys(runtimePlan), coreLinkPlan: corePlan }, null, 1));
}

log("runtime link");
const runtime = await linker.request({ operation: "link", plan: structuredClone(runtimePlan), files: {} }, 20 * 60 * 1000);
if (!runtime.success) throw new Error(`runtime link failed: ${runtime.error ?? runtime.stderr ?? "unknown"}`);
const runtimeBytes = Uint8Array.from(runtime.bytes);
log(`runtime ${runtimeBytes.byteLength} bytes`);

let finalRuntime = runtimeBytes;
// v0.2.5's plan carries no OptimizationArguments; later revisions do.
if (Array.isArray(runtimePlan.OptimizationArguments) && runtimePlan.OptimizationArguments.length > 0) {
  const args = runtimePlan.OptimizationArguments.map((a) => (a.startsWith("/netwasm-link/") ? path.basename(a) : a));
  const outputIndex = args.lastIndexOf("-o") + 1;
  if (outputIndex <= 0 || outputIndex >= args.length) throw new Error("runtime optimization plan has no output");
  const outName = "runtime-optimized.wasm";
  args[outputIndex] = outName;
  const files = await runTool("wasm-opt", args, { "runtime.wasm": runtimeBytes }, [outName]);
  finalRuntime = files[outName];
  log(`runtime optimized ${finalRuntime.byteLength} bytes`);
}

log("core link");
const linkedMap = await executeCoreLink(
  corePlan,
  { "/netwasm-link/application.wasm": application, "/netwasm-link/runtime.wasm": finalRuntime },
  {
    text: async (text) =>
      (await runTool("wasm-tools", ["parse", "input.wat", "--output", "output.wasm"], { "input.wat": new TextEncoder().encode(text) }, ["output.wasm"]))[
        "output.wasm"
      ],
    tool: async (id, args, files, outputs) => {
      const result = await runTool(id, args, files, outputs);
      if (process.env.NETWASM_DEBUG) {
        const debugDir = path.join(root, "build", "spike", "tools");
        mkdirSync(debugDir, { recursive: true });
        for (const [name, bytes] of Object.entries(result)) writeFileSync(path.join(debugDir, `${id}-${name}`), bytes);
      }
      return result;
    },
    exports: (module) => listExports(module),
    pruneExports: async (module, prefix) => {
      log(`prune input: ${module?.constructor?.name} ${module?.length ?? "?"} bytes head=${Array.from(module?.slice(0, 8) ?? [])}`);
      const { bytes, removed } = pruneExports(module, (name) => name.startsWith(prefix));
      log(`export pruning kept exports with prefix "${prefix}" (removed ${removed})`);
      return bytes;
    },
  },
);
const linkedPath = "/netwasm-link/linked.wasm";
const linked = linkedMap.get(linkedPath) ?? (linkedMap.size === 1 ? linkedMap.values().next().value : undefined);
if (!(linked instanceof Uint8Array)) throw new Error(`core link plan did not publish ${linkedPath}`);
log(`linked core module ${linked.byteLength} bytes`);

log("componentization");
const witName = "command.wit.wasm";
const wit = await loadAsset(witName);
const embedded = (
  await runTool(
    "wasm-tools",
    ["component", "embed", witName, "linked.wasm", "--encoding", "utf8", "--output", "embedded.wasm", "--world", "command"],
    { [witName]: wit, "linked.wasm": linked },
    ["embedded.wasm"],
  )
)["embedded.wasm"];
const packaged = (
  await runTool("wasm-tools", ["component", "new", "embedded.wasm", "--output", "component-unstripped.wasm"], { "embedded.wasm": embedded }, [
    "component-unstripped.wasm",
  ])
)["component-unstripped.wasm"];
const component = (
  await runTool("wasm-tools", ["strip", "--all", "component-unstripped.wasm", "--output", "component.wasm"], { "component-unstripped.wasm": packaged }, [
    "component.wasm",
  ])
)["component.wasm"];
// No wasm-opt pass on the component itself: this toolchain's wasm-opt is a
// pre-component-format Binaryen build and refuses components outright
// ("this looks like a wasm component, which Binaryen does not support yet",
// binaryen#6728). The optimisation profile is the core stage above.
await runTool("wasm-tools", ["validate", "component.wasm", "--features", "all"], { "component.wasm": component }, []);

mkdirSync(path.dirname(outFile), { recursive: true });
writeFileSync(outFile, component);
console.log(`netwasm: ${outFile}: ${component.byteLength} bytes (recipe ${recipe}${coreOpt ? `, core -${coreOpt}` : ""})`);
compiler.reset();
linker.reset();
