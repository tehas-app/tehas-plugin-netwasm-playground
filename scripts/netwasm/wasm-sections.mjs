// Minimal wasm binary reader: section table, export listing and byte-level
// export pruning (rewrite only the export section; every other section is
// copied untouched). Used by the core link host for the ExportPruning
// stage of the v0.2.5 plan, and by corpus tooling for import/export facts.

function readVaruint(bytes, state) {
  let value = 0,
    shift = 0;
  for (;;) {
    const byte = bytes[state.pos++];
    if (byte === undefined) throw Error("truncated varuint in wasm module");
    value += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) return value;
    shift += 7;
    if (shift > 49) throw Error("varuint too large");
  }
}

function writeVaruint(value) {
  const out = [];
  let v = value;
  for (;;) {
    const byte = v & 0x7f;
    v = Math.floor(v / 128);
    out.push(byte | (v > 0 ? 0x80 : 0));
    if (v === 0) return Uint8Array.from(out);
  }
}

export function parseSections(bytes) {
  if (bytes.length < 8 || bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
    throw Error("not a wasm module (bad magic)");
  }
  const sections = [];
  const state = { pos: 8 };
  while (state.pos < bytes.length) {
    const id = readVaruint(bytes, state);
    const size = readVaruint(bytes, state);
    const start = state.pos;
    sections.push({ id, start, end: start + size });
    state.pos = start + size;
  }
  return sections;
}

/**
 * Import descriptors in order: {module, name, kind} where kind is
 * "func" | "table" | "memory" | "global", plus {shared, memory64} for
 * memory imports and a limits flag reading for tables/globals omitted.
 */
export function listImports(bytes) {
  const imports = [];
  for (const section of parseSections(bytes)) {
    if (section.id !== 2) continue;
    const state = { pos: section.start };
    const count = readVaruint(bytes, state);
    for (let i = 0; i < count; i++) {
      const moduleLen = readVaruint(bytes, state);
      const moduleName = new TextDecoder().decode(bytes.subarray(state.pos, state.pos + moduleLen));
      state.pos += moduleLen;
      const fieldLen = readVaruint(bytes, state);
      const fieldName = new TextDecoder().decode(bytes.subarray(state.pos, state.pos + fieldLen));
      state.pos += fieldLen;
      const kind = readVaruint(bytes, state);
      const entry = { module: moduleName, name: fieldName, kind: ["func", "table", "memory", "global"][kind] ?? `kind${kind}` };
      if (kind === 0) {
        readVaruint(bytes, state); // type index
      } else if (kind === 1) {
        readVaruint(bytes, state); // element type
        readLimits(bytes, state);
      } else if (kind === 2) {
        const flag = readVaruint(bytes, state);
        entry.shared = (flag & 2) === 2;
        entry.memory64 = (flag & 4) === 4;
        readVaruint(bytes, state); // initial
        if ((flag & 1) === 1) readVaruint(bytes, state); // maximum
      } else if (kind === 3) {
        state.pos += 2; // valtype + mut
      } else {
        throw Error(`unknown import kind ${kind}`);
      }
      imports.push(entry);
    }
  }
  return imports;
}

function readLimits(bytes, state) {
  const flag = readVaruint(bytes, state);
  readVaruint(bytes, state); // initial
  if ((flag & 1) === 1) readVaruint(bytes, state); // maximum
}

/** True when the module carries a non-empty name custom section. */
export function hasNameSection(bytes) {
  for (const section of parseSections(bytes)) {
    if (section.id !== 0) continue;
    const state = { pos: section.start };
    const length = readVaruint(bytes, state);
    const name = new TextDecoder().decode(bytes.subarray(state.pos, state.pos + length));
    if (name === "name") return true;
  }
  return false;
}

/** Names in the export section, in order. */
export function listExports(bytes) {
  const names = [];
  for (const section of parseSections(bytes)) {
    if (section.id !== 7) continue;
    const state = { pos: section.start };
    const count = readVaruint(bytes, state);
    for (let i = 0; i < count; i++) {
      const length = readVaruint(bytes, state);
      const name = new TextDecoder().decode(bytes.subarray(state.pos, state.pos + length));
      state.pos += length;
      readVaruint(bytes, state); // kind
      readVaruint(bytes, state); // index
      names.push(name);
    }
  }
  return names;
}

/**
 * Rewrite the export section keeping only names accepted by keep(name).
 * All other bytes are copied verbatim, so indices and segments stay valid.
 */
export function pruneExports(bytes, keep) {
  const head = bytes.subarray(0, 8); // magic + version
  const parts = [head];
  let removed = 0;
  for (const section of parseSections(bytes)) {
    if (section.id !== 7) {
      const headerSize = varuintSize(section.id) + varuintSize(section.end - section.start);
      parts.push(bytes.subarray(section.start - headerSize, section.end));
      continue;
    }
    const state = { pos: section.start };
    const count = readVaruint(bytes, state);
    const entries = [];
    for (let i = 0; i < count; i++) {
      const entryStart = state.pos;
      const length = readVaruint(bytes, state);
      const name = new TextDecoder().decode(bytes.subarray(state.pos, state.pos + length));
      state.pos += length;
      readVaruint(bytes, state);
      readVaruint(bytes, state);
      if (keep(name)) entries.push(bytes.subarray(entryStart, state.pos));
      else removed += 1;
    }
    const body = [writeVaruint(entries.length), ...entries];
    const bodyBytes = concat(body);
    parts.push(Uint8Array.from([7]), writeVaruint(bodyBytes.length), bodyBytes);
  }
  const result = concat(parts);
  return { bytes: result, removed };
}

function varuintSize(value) {
  let size = 1;
  let v = value;
  while (v >= 128) {
    v = Math.floor(v / 128);
    size += 1;
  }
  return size;
}

function concat(parts) {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}
