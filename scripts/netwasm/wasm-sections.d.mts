// Types for the build-side wasm section reader (wasm-sections.mjs). The
// tests hold the view's parser twin to it; the scripts are plain JS.

/** One section of a core module: id, and its payload's byte range. */
export interface Section {
  id: number;
  start: number;
  size: number;
  end: number;
}

/** One import of a core module, as the reader records it. */
export interface ImportFact {
  module: string;
  name: string;
  kind: "func" | "table" | "memory" | "global";
  shared?: boolean;
  memory64?: boolean;
}

export function parseSections(bytes: Uint8Array): Section[];
export function listImports(bytes: Uint8Array): ImportFact[];
export function listExports(bytes: Uint8Array): string[];
export function hasNameSection(bytes: Uint8Array): boolean;
export function pruneExports(
  bytes: Uint8Array,
  keep: (name: string) => boolean,
): { bytes: Uint8Array; removed: number };
