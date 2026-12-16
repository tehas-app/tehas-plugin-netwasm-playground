// Runs one NetWasm.Playground toolchain worker (compiler, linker or tools)
// under node:worker_threads. The toolchain's own worker modules expect the
// browser worker API: `self.onmessage` and `self.postMessage`. This file is
// the host side of that contract on Node, and nothing else: it adds the
// globals the worker needs, then imports the worker module by absolute path.
//
// The toolchain bytes are untrusted inputs: this process runs them with a
// minimal environment, a cwd inside the plugin project, and a file-only
// fetch. Nothing here opens a socket: the polyfilled fetch reads only from
// the toolchain directory.
//
// env: NETWASM_WORKER       the worker module to import (absolute path)
//      NETWASM_ASSET_ROOT   the toolchain content directory (absolute path)
//
// exit: nonzero when the worker module fails to load.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parentPort } from "node:worker_threads";

const workerPath = process.env.NETWASM_WORKER;
const assetRootPath = process.env.NETWASM_ASSET_ROOT;
if (!workerPath || !assetRootPath) {
  process.stderr.write("netwasm worker: NETWASM_WORKER and NETWASM_ASSET_ROOT are required\n");
  process.exit(64);
}
const assetRoot = new URL(`file://${assetRootPath.replace(/\/+$/, "")}/`);

// The worker globals: the message bridge and the toolchain's file-backed
// origin. globalThis.fetch is replaced before the worker module is imported,
// so the asset loader's originalFetch is this file-only fetch: no network
// from this process, whatever the toolchain asks for.
globalThis.location = assetRoot;
globalThis.self = {
  onmessage: null,
  postMessage(message) {
    parentPort?.postMessage(message);
  },
};
parentPort?.on("message", (data) => {
  const handler = globalThis.self.onmessage;
  if (typeof handler === "function") handler({ data });
});

const nodeFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input), assetRoot);
  if (url.protocol !== "file:") return nodeFetch(input, init);
  const bytes = await readFile(fileURLToPath(url));
  return new Response(bytes, {
    headers: { "content-type": url.pathname.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" },
  });
};

await import(new URL(`file://${workerPath}`).href);
