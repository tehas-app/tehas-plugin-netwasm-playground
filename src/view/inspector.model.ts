// The inspector's model (the kit's island contract: a pure model): what the
// host's output and the press's answer mean, and a wasm reader that only
// reads bytes — it never evaluates, compiles or instantiates what it
// parses, which is the whole point of an inspector (H5 in the browser too).
// No DOM, no Solid, no network and no clock.
import type { Files, Read } from "./source.js";

export type Step<T> = { state: "waiting" } | { state: "ok"; value: T } | { state: "failed"; why: string };

/** One corpus row as the driver wrote it (src/driver/audit.ts Inspection). */
export interface Row {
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

export interface Report {
  spec: string;
  totalBytes: number;
  totalBudgetBytes: number;
  rows: Row[];
  embeds: { entry: string; base64: string }[];
  checksumOf?: { at: string; trigger: string; who: string; rows: number; corpusBytes: number; checksum: number };
}

export interface Answer {
  kind: string;
  /** Who the press answered for: the login, or why there is none. */
  for: string;
  rows: { entry: string; verdict: string; agrees: boolean }[];
}

export const CORPUS = "corpus.json";
/** The press that asks the driver to read the corpus aloud (the manifest's actions). */
export const INSPECT = "inspect";

export const waiting: Step<Report | null> = { state: "waiting" };

function isRow(v: unknown): v is Row {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.entry === "string" &&
    typeof r.file === "string" &&
    typeof r.bytes === "number" &&
    typeof r.sha256 === "string" &&
    (r.verdict === "accept" || r.verdict === "refuse") &&
    Array.isArray(r.reasons) &&
    (r.expected === "accept" || r.expected === "refuse") &&
    typeof r.agrees === "boolean"
  );
}

export function isReport(v: unknown): v is Report {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  return typeof r.spec === "string" && typeof r.totalBytes === "number" && Array.isArray(r.rows) && r.rows.every(isRow);
}

/** The driver's report in the last run's output: /out/corpus.json. */
export function fromOutput(r: Read<Files>): Step<Report | null> {
  if (r.state === "failed") return r;
  const text = r.value[CORPUS];
  if (text === undefined) return { state: "ok", value: null };
  try {
    const v: unknown = JSON.parse(text);
    return isReport(v) ? { state: "ok", value: v } : { state: "failed", why: "not a corpus report" };
  } catch {
    return { state: "failed", why: "corpus.json is no JSON" };
  }
}

export function fromAnswer(r: Read<unknown>): Step<Answer> {
  if (r.state === "failed") return r;
  const a = r.value as { kind?: unknown; for?: unknown; rows?: unknown } | null;
  if (a === null || a.kind !== "inspect" || typeof a.for !== "string" || !Array.isArray(a.rows)) return { state: "failed", why: "not an inspect answer" };
  return { state: "ok", value: { kind: "inspect", for: a.for, rows: a.rows as Answer["rows"] } };
}

// ---------------------------------------------------------------------------
// The wasm reader: bytes in, facts out. Parse only — nothing here builds a
// WebAssembly.Module. scripts/netwasm/wasm-sections.mjs is the build-side
// twin; tests/view.test.ts runs both over the same bytes.

export interface WasmFacts {
  /** "core" or "component", by the version field, or "not-wasm". */
  shape: "core" | "component" | "not-wasm";
  /** Section id and byte size, in file order; custom sections name themselves. */
  sections: { id: number; size: number; name?: string }[];
  imports: string[];
  exports: string[];
  sharedMemoryImport: boolean;
  hasNameSection: boolean;
  /** Why the reader gave up, when it did. */
  error?: string;
}

// Fatal decoding: a name that is not valid UTF-8 is a finding, not a U+FFFD,
// which is how wasm-tools reads it (spec 1.1, audit layer 1).
const dec = new TextDecoder("utf-8", { fatal: true });

/** A varuint from a position; null when the bytes run out or the value is absurd. */
function varuint(bytes: Uint8Array, pos: { i: number }): number | null {
  let value = 0;
  let shift = 0;
  for (;;) {
    const byte = bytes[pos.i];
    if (byte === undefined) return null;
    pos.i++;
    value += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) return value;
    shift += 7;
    if (shift > 49) return null;
  }
}

/** Read one UTF-8 string; undefined on a truncated read or bytes that are not UTF-8. */
function name(bytes: Uint8Array, pos: { i: number }): string | undefined {
  const len = varuint(bytes, pos);
  if (len === null || pos.i + len > bytes.length) return undefined;
  let s: string;
  try {
    s = dec.decode(bytes.subarray(pos.i, pos.i + len));
  } catch {
    return undefined; // the fatal decoder throws; garbage is a finding, never a throw
  }
  pos.i += len;
  return s;
}

/** Read a wasm module's sections, imports and exports from its bytes. */
export function readWasm(bytes: Uint8Array): WasmFacts {
  const facts: WasmFacts = { shape: "not-wasm", sections: [], imports: [], exports: [], sharedMemoryImport: false, hasNameSection: false };
  if (bytes.length < 8 || bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
    facts.error = "not a wasm module (bad magic)";
    return facts;
  }
  facts.shape = bytes[4] === 0x01 ? "core" : "component";
  const pos = { i: 8 };
  while (pos.i < bytes.length) {
    const id = varuint(bytes, pos);
    const size = varuint(bytes, pos);
    if (id === null || size === null || pos.i + size > bytes.length) {
      facts.error = "truncated section header";
      return facts;
    }
    const bodyStart = pos.i;
    const section: { id: number; size: number; name?: string } = { id, size };
    if (id === 0) {
      // Custom section: its name is the first field. A name that is not
      // valid UTF-8 stops the reader, as it stops wasm-tools; the row's
      // reasons carry why the driver refused it.
      const n = name(bytes, pos);
      if (n === undefined) {
        facts.error = "malformed custom section: its name is not valid UTF-8";
        return facts;
      }
      section.name = n;
      if (n === "name") facts.hasNameSection = true;
    } else if (id === 2 && facts.shape === "core") {
      const save = { i: bodyStart };
      const count = varuint(bytes, save);
      if (count === null) {
        facts.error = "truncated import section";
        return facts;
      }
      for (let k = 0; k < count; k += 1) {
        const mod = name(bytes, save);
        const fld = name(bytes, save);
        const kind = varuint(bytes, save);
        if (mod === undefined || fld === undefined || kind === null) {
          facts.error = "truncated import";
          return facts;
        }
        facts.imports.push(`${mod}.${fld}:${["func", "table", "memory", "global"][kind] ?? `kind${kind}`}`);
        if (kind === 0) varuint(bytes, save);
        else if (kind === 1) {
          varuint(bytes, save);
          limits(bytes, save);
        } else if (kind === 2) {
          const flag = varuint(bytes, save);
          if (flag === null) {
            facts.error = "truncated memory import";
            return facts;
          }
          if ((flag & 2) === 2) facts.sharedMemoryImport = true;
          varuint(bytes, save);
          if ((flag & 1) === 1) varuint(bytes, save);
        } else if (kind === 3) {
          varuint(bytes, save);
          varuint(bytes, save);
        }
      }
    } else if (id === 7 && facts.shape === "core") {
      const save = { i: bodyStart };
      const count = varuint(bytes, save);
      if (count === null) {
        facts.error = "truncated export section";
        return facts;
      }
      for (let k = 0; k < count; k += 1) {
        const n = name(bytes, save);
        const kind = varuint(bytes, save);
        const idx = varuint(bytes, save);
        if (n === undefined || kind === null || idx === null) {
          facts.error = "truncated export";
          return facts;
        }
        facts.exports.push(n);
      }
    }
    facts.sections.push(section);
    pos.i = bodyStart + size;
  }
  return facts;
}

function limits(bytes: Uint8Array, pos: { i: number }): void {
  const flag = varuint(bytes, pos);
  if (flag === null) return;
  varuint(bytes, pos);
  if ((flag & 1) === 1) varuint(bytes, pos);
}

/** A base64 payload back to bytes, or null when it is no base64. */
export function unbase64(text: string): Uint8Array | null {
  try {
    const bin = atob(text);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

/** Byte size as a person reads it. */
export function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1048576).toFixed(2)} MiB`;
}
