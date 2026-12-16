// The driver's verbs, as pure functions over the generated facts and the
// hand table: `modules`, `info`, `explain`. main.ts wires them to triggers
// and is the only driver file that touches the host.
import { corpusRules, ruleFor } from "./corpus.js";
import { inspect, MODULE_MAX, COMPONENT_MAX, type Inspection } from "./audit.js";
import { corpusFacts, type CorpusFact } from "./corpus.data.js";

/** What `modules` answers: every row, measured and judged, in manifest order. */
export interface ModulesReport {
  /** The plugin's spec version, for the view's header line. */
  spec: string;
  totalBytes: number;
  /** The corpus budget: 24 MiB for a plugin's whole dist/wasm. */
  totalBudgetBytes: number;
  rows: Inspection[];
}

/** `modules`: the whole corpus, facts joined with the audit and the rule table. */
export function modules(): ModulesReport {
  const rows = corpusFacts.map((fact) => inspect(fact, ruleFor(fact.entry)));
  return {
    spec: "2.0.0-r14",
    totalBytes: corpusFacts.reduce((sum, f) => sum + f.bytes, 0),
    totalBudgetBytes: 24 * 1048576,
    rows,
  };
}

/** `info <name>`: everything measured about one module, plus its limits context. */
export interface ModuleInfo {
  entry: string;
  file: string;
  bytes: number;
  sha256: string;
  imports: string[];
  exports: string[];
  exportedMemory: boolean;
  sharedMemory: boolean;
  memory64: boolean;
  nameSection: boolean;
  validatorOk: boolean | null;
  component: boolean;
  /** Which size rules its bytes sit against, whatever the verdict. */
  sizeLimits: { moduleMaxBytes: number; componentMaxBytes: number; overModuleMax: boolean; overComponentMax: boolean };
}

export function info(entry: string): ModuleInfo | null {
  const fact = corpusFacts.find((f) => f.entry === entry);
  if (!fact) return null;
  return {
    entry: fact.entry,
    file: fact.file,
    bytes: fact.bytes,
    sha256: fact.sha256,
    imports: fact.imports ?? [],
    exports: fact.exports ?? [],
    exportedMemory: fact.exportedMemory === true,
    sharedMemory: fact.sharedMemory === true,
    memory64: fact.memory64 === true,
    nameSection: fact.nameSection === true,
    validatorOk: fact.validatorOk ?? null,
    component: fact.component === true,
    sizeLimits: {
      moduleMaxBytes: MODULE_MAX,
      componentMaxBytes: COMPONENT_MAX,
      overModuleMax: fact.bytes > MODULE_MAX,
      overComponentMax: fact.bytes > COMPONENT_MAX,
    },
  };
}

/** `explain <name>`: the verdict with the rules named, for a person reading the inspector. */
export interface Explanation {
  entry: string;
  verdict: "accept" | "refuse";
  reasons: string[];
  what: string;
  rule: string;
  spec: string;
  /** True when the hand table's expectation and the measured verdict agree. */
  agrees: boolean;
}

export function explain(entry: string): Explanation | null {
  const fact = corpusFacts.find((f) => f.entry === entry);
  if (!fact) return null;
  const row = inspect(fact, ruleFor(fact.entry));
  return { entry: row.entry, verdict: row.verdict, reasons: row.reasons, what: row.what, rule: row.rule, spec: row.spec, agrees: row.agrees };
}

/** Every explanation, for the press answer: the whole table, read aloud. */
export function explainAll(): Explanation[] {
  return corpusRules.map((rule) => explain(rule.entry)).filter((e): e is Explanation => e !== null);
}

/** The small fixtures' bytes, base64, for the view's in-browser parser. */
export function embeds(): { entry: string; base64: string }[] {
  return corpusFacts
    .filter((f): f is CorpusFact & { embed: string } => typeof f.embed === "string")
    .map((f) => ({ entry: f.entry, base64: f.embed }));
}
