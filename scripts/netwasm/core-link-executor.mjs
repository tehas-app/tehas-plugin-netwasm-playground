// Executes the core link plan shape emitted by the NetWasm.Playground
// v0.2.5 toolchain: TextModules, Merge, ExportPruning, Optimization and
// CleanupPaths over a byte map.
//
// The executor's role and host grammar follow NetWasm.Playground's
// src/core-link-executor.mjs (MIT, Copyright (c) 2026 zion-sati):
// https://github.com/zion-sati/NetWasm.Playground at
// b88e36d5bd14ca948c442058e340903718d920e2. Upstream HEAD drives a newer
// schemaVersion-1 operation grammar; this file implements the older
// fixed-stage grammar that the pinned v0.2.5 toolchain actually emits,
// with tool files mapped to the flat virtual names the tool hosts
// require (hosts/tools-runtime.mjs rejects path separators).
// Text-to-binary, export listing/pruning and tool runs stay in the host.

/** Basename used as the flat virtual filename the tool hosts accept. */
function flat(virtualPath) {
  const name = virtualPath.slice(virtualPath.lastIndexOf("/") + 1);
  if (!/^[a-zA-Z0-9_.-]+$/.test(name)) throw Error("Unsupported core link path");
  return name;
}

/** Rewrite one tool argument so it names the flat virtual file, not the path. */
function mapArgument(argument) {
  return argument.startsWith("/netwasm-link/") ? flat(argument) : argument;
}

/** Run one tool stage: args reference /netwasm-link paths; files keyed flat. */
async function runStage(host, plan, stage, files) {
  if (!stage || typeof stage.ToolId !== "string" || !Array.isArray(stage.Arguments)) {
    throw Error("Invalid core link tool stage");
  }
  const args = stage.Arguments.map(mapArgument);
  const inputs = Object.create(null);
  const outputs = [];
  for (const argument of stage.Arguments) {
    if (argument.startsWith("/netwasm-link/")) {
      const bytes = files.get(argument);
      if (bytes instanceof Uint8Array) inputs[flat(argument)] = bytes;
    }
  }
  const outputIndex = args.indexOf("--output");
  if (outputIndex < 0 || outputIndex + 1 >= args.length) throw Error("Core link stage has no output");
  const outPath = stage.Arguments[outputIndex + 1];
  if (!outPath.startsWith("/netwasm-link/")) throw Error("Core link stage output is outside the link directory");
  outputs.push(flat(outPath));
  const result = await host.tool(stage.ToolId, [...args], inputs, outputs);
  const bytes = result[outputs[0]];
  if (!(bytes instanceof Uint8Array)) throw Error("Core link tool did not produce its declared output");
  files.set(outPath, bytes);
  return outPath;
}

/**
 * Execute a v0.2.5 core link plan.
 *
 * inputs maps virtual paths ("/netwasm-link/application.wasm",
 * "/netwasm-link/runtime.wasm") to bytes. The host supplies:
 *   text(text)                -> Uint8Array   (wat -> binary)
 *   tool(id, args, files, outputs) -> { name: Uint8Array }
 *   exports(bytes)            -> string[]
 *   pruneExports(bytes, prefix) -> Uint8Array
 * Returns the map of virtual path -> bytes after all stages, minus
 * CleanupPaths.
 */
export async function executeCoreLink(plan, inputs, host) {
  if (!plan || typeof plan !== "object" || !plan.Merge || !plan.ExportPruning || !plan.Optimization) {
    throw Error("Unsupported core link contract");
  }
  const files = new Map();
  for (const [path, bytes] of Object.entries(inputs)) {
    if (!(bytes instanceof Uint8Array)) throw Error("Missing core link input");
    files.set(path, bytes.slice());
  }
  for (const module of plan.TextModules ?? []) {
    if (!module || typeof module.OutputPath !== "string" || typeof module.Text !== "string") {
      throw Error("Invalid core link text module");
    }
    files.set(module.OutputPath, await host.text(module.Text));
  }
  await runStage(host, plan, plan.Merge, files);
  const pruned = await host.pruneExports(
    read(files, plan.ExportPruning.InputPath),
    plan.ExportPruning.Prefix,
  );
  files.set(plan.ExportPruning.OutputPath, pruned);
  await runStage(host, plan, plan.Optimization, files);
  for (const path of plan.CleanupPaths ?? []) files.delete(path);
  return files;
}

function read(files, path) {
  const bytes = files.get(path);
  if (!(bytes instanceof Uint8Array)) throw Error("Missing core link artifact");
  return bytes;
}
