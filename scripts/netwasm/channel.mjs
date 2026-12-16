// One request channel to a toolchain worker running under node:worker_threads.
// Ported from NetWasm.Playground's src/worker-channel.ts (the playground's
// own request protocol: post {…payload, id}, answer {id, result} or
// {id, error}, with stage/console/assets progress in between), adapted for
// Node workers and stripped to what the corpus build uses. The bootstrap
// queue of the browser version is not needed: node workers take their module
// path directly.
//
// Ported from: https://github.com/zion-sati/NetWasm.Playground
// (MIT, Copyright (c) 2026 zion-sati).
import { Worker } from "node:worker_threads";

export class NodeChannel {
  #worker;
  #sequence = 0;
  #generation = 0;
  #pending = new Map();

  /** @param {{workerPath: string, env: Record<string, string>}} options */
  constructor(options) {
    this.options = options;
  }

  /** The protocol messages the host forwards; replies and errors do not. */
  #isProgress(data) {
    return Boolean(data?.stage || data?.console || data?.assets);
  }

  #ensure() {
    if (this.#worker) return this.#worker;
    const worker = new Worker(this.options.workerPath, { env: { ...process.env, ...this.options.env }, stdout: true, stderr: true });
    worker.on("message", (data) => {
      const call = this.#pending.get(data?.id);
      if (!call) return;
      if (this.#isProgress(data)) return;
      clearTimeout(call.timer);
      this.#pending.delete(data.id);
      if (data.error) call.reject(new Error(String(data.error)));
      else call.resolve(data.result);
    });
    worker.on("error", (error) => this.reset(error));
    worker.on("exit", (code) => {
      if (code !== 0) this.reset(new Error(`worker exited with code ${code}`));
    });
    this.#worker = worker;
    return worker;
  }

  /** Sends one payload and waits for its reply; progress lines call onStage. */
  request(payload, timeoutMs = 20 * 60 * 1000) {
    const worker = this.#ensure();
    const id = ++this.#sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.reset(new Error(`worker stage timed out after ${timeoutMs} ms`)), timeoutMs);
      this.#pending.set(id, { resolve, reject, timer });
      worker.postMessage({ ...payload, id });
    });
  }

  /** Ends the worker and fails every call in flight; the next request starts fresh. */
  reset(reason = new Error("stopped")) {
    this.#generation += 1;
    this.#worker?.terminate();
    this.#worker = undefined;
    for (const call of this.#pending.values()) {
      clearTimeout(call.timer);
      call.reject(reason);
    }
    this.#pending.clear();
  }
}
