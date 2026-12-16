---
description: How to read the NetWasm Playground corpus — what each fixture teaches about the wasm audit rules and how to check a verdict yourself
chats: [plugin]
---

# Auditing the complex-wasm corpus

This plugin carries a corpus of wasm modules under `dist/wasm`, built by
`bin/build` from the sources under `src/wasm` (each manifest `wasm` entry
names its source and recipe). The corpus is a testbench for how a plugin's
wasm is vetted (spec 2.0.0-r14, part 1.1 and H5): accepted pure-compute
modules, refusal shapes, and NetWasm components produced by the pinned
NetWasm.Playground v0.2.5 toolchain.

## The rules the corpus teaches

- **Imports are pure compute only.** A wasm32-unknown-unknown module needs
  no imports at all (`playground`); the only named import allowed is
  `env.abort` (`abort-only`). WASI preview 1 is allowed only as the null
  instantiation — `wasi-not-null` imports `path_open` and `sock_recv`,
  naming exactly the two things the null set must never provide: preopens
  and sockets. `huge-imports` carries 2000 `env.hook_*` imports: an import
  list that size is a runtime binding, not compute.
- **Threads, shared memory and memory64 are refused outright.**
  `shared-memory` imports a shared memory; it never passes layer 1.
- **A module must validate, and must carry its name section.**
  `bad-custom-section` splices a custom section whose name is the single
  byte 0xFF; `deep-types` nests a GC subtype chain past the validator's
  depth limit (wasm-tools caps sub-type hierarchies at depth 63);
  `stripped-name` was compiled without `--debug-names`, so vetting cannot
  read its function names.
- **No precompiled code from a plugin (H5).** `precompiled-cwasm` is a
  `.cwasm` under `dist/wasm`: refused by its extension, before its bytes
  are read. The file is data, never a module entry.
- **Plugin entries are core modules; components are the adapter tier.**
  The `netwasm-*` fixtures are real WASI components built from C# (hello,
  LINQ, regex, CRC32) by the pinned v0.2.5 toolchain. They are refused as
  plugin wasm entries — which is what makes them a testbench and not a
  back door. `netwasm-linq` is kept at -O0 in the 8-12 MiB band so the
  8 MiB module cap and the adapter tier's 16 MiB COMPONENT_MAX budget are
  exercised against real compiled bytes.

## Checking a verdict yourself

From a checkout with `dist/wasm` built:

```
node scripts/make-corpus.mjs            # rebuilds dist/wasm, verifies every sha256 pin
wasm-tools validate dist/wasm/{name}.wasm
```

Every fixture's bytes are measured, never faked: the sha256 pins in
`src/driver/corpus.data.ts` come from `scripts/make-corpus.mjs --record`,
and `tests/corpus.test.ts` fails the suite if a hand-written expectation in
`src/driver/corpus.ts` disagrees with what wasm-tools and the byte reader
measured. The NetWasm components need the pinned toolchain
(sha256 `0640e4cc...a708`, see `scripts/netwasm/build-component.mjs`);
without it the cached copies under `build/netwasm-cache` are used, and
tests still pass offline.
