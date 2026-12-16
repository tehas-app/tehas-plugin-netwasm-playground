// The audit rules, as code: one function reads a module's measured facts
// and says what the vetting would do, with the reasons the operator's
// layer 1 would list. Pure — no host, no clock, no DOM — so the tests hand
// it facts from corpus.data.ts and from hand-made shapes alike.
//
// It quotes the same spec as corpus.ts: docs/specs/2026-11-25-plugins-2.0.0-
// operator.md, part 1.1 and H5.

import type { CorpusFact } from "./corpus.data.js";
import { type CorpusRule, PURE_IMPORTS, WASI_MODULE } from "./corpus.js";

/** 8 MiB per module (spec 1.1). */
export const MODULE_MAX = 8 * 1048576;
/** 16 MiB for an adapter's component (console/core/src/plugin/door.rs). */
export const COMPONENT_MAX = 16 * 1048576;

export interface Verdict {
  verdict: "accept" | "refuse";
  /** The rules that fired, in the order layer 1 would meet them. */
  reasons: string[];
}

function importAllowed(imp: string): boolean {
  const [path, kind] = imp.split(":");
  if (kind !== "func") return false;
  if (PURE_IMPORTS.includes(path ?? "")) return true;
  // A null-instantiated wasi_snapshot_preview1 is allowed by spec 1.1 —
  // every fd_write to the log, random_get from the operator, no preopens,
  // no sockets. This corpus carries no accepted WASI module, so anything
  // naming it here is the refusal shape; the reason says so by name.
  return false;
}

/** What vetting would do with a module whose facts are `fact`. */
export function vet(fact: CorpusFact): Verdict {
  const reasons: string[] = [];
  const refuse = (why: string) => {
    reasons.push(why);
  };
  if (fact.file.endsWith(".cwasm")) {
    refuse("H5: precompiled code from a plugin — a .cwasm under dist/ is refused at vetting, before its bytes are read");
    return { verdict: "refuse", reasons };
  }
  if (fact.parseError !== undefined) {
    refuse(`layer 1: the module cannot even be read (${fact.parseError})`);
    return { verdict: "refuse", reasons };
  }
  if (fact.validatorOk === false) {
    refuse("layer 1: wasm-tools does not accept the module — nothing downstream runs");
  }
  if (fact.component === true) {
    refuse("core modules only for plugins: a WASI component belongs to the adapter tier (the 16 MiB COMPONENT_MAX budget is an adapter rule)");
    if (fact.bytes > MODULE_MAX) {
      refuse(
        `over the 8 MiB per-module cap (${(fact.bytes / 1048576).toFixed(2)} MiB)${fact.bytes > COMPONENT_MAX ? ` and past the 16 MiB COMPONENT_MAX budget (${(fact.bytes / 1048576).toFixed(2)} MiB)` : ""}`,
      );
    }
  } else if (fact.bytes > MODULE_MAX) {
    refuse(`over the 8 MiB per-module cap (${(fact.bytes / 1048576).toFixed(2)} MiB)`);
  }
  if (fact.sharedMemory === true) {
    refuse("threads/shared memory: a shared imported memory is refused outright (spec 1.1)");
  }
  if (fact.memory64 === true) {
    refuse("memory64: refused outright (spec 1.1)");
  }
  for (const imp of fact.imports ?? []) {
    if (!importAllowed(imp)) {
      const [path] = imp.split(":");
      const wasiNote = (path ?? "").startsWith(`${WASI_MODULE}.`) ? " — WASI imports are pure compute only as the null set: no preopens, no sockets" : "";
      refuse(`imports ${imp}, outside the allowed list (env.abort and the null WASI preview 1 set)${wasiNote}`);
    }
  }
  if (fact.nameSection === false) {
    refuse("no name section: vetting reads function names from it, so the module cannot be read (spec 1.1)");
  }
  return { verdict: reasons.length === 0 ? "accept" : "refuse", reasons };
}

/** The audit's answer for one corpus row: facts, rule, verdict, and whether the rule table agreed. */
export interface Inspection {
  entry: string;
  file: string;
  bytes: number;
  sha256: string;
  verdict: "accept" | "refuse";
  reasons: string[];
  expected: "accept" | "refuse";
  agrees: boolean;
  what: string;
  rule: string;
  spec: string;
}

/** Join measured facts with the hand table for one row. */
export function inspect(fact: CorpusFact, rule: CorpusRule | null): Inspection {
  const v = vet(fact);
  return {
    entry: fact.entry,
    file: fact.file,
    bytes: fact.bytes,
    sha256: fact.sha256,
    verdict: v.verdict,
    reasons: v.reasons,
    expected: rule?.expected ?? v.verdict,
    agrees: rule === null || rule.expected === v.verdict,
    what: rule?.what ?? "",
    rule: rule?.rule ?? "",
    spec: rule?.spec ?? "",
  };
}
