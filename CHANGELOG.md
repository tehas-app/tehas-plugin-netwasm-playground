# Changelog

## Unreleased

- First release shape: the NetWasm Playground testbench for the plugin
  wasm audit. The corpus (`dist/wasm`, built by `bin/build` from
  `src/wasm`) carries accepted pure-compute modules, hand-authored
  refusal shapes, a `.cwasm` H5 teacher, and WASI components compiled
  from C# by the pinned NetWasm.Playground v0.2.5 toolchain. The driver
  answers `modules`, `info` and `explain` over the measured facts; the
  inspector dock reads the corpus and parses the small fixtures' bytes
  in browser JS without ever evaluating them. Started from the tehas
  example plugin template (spec 2.0.0-r14); the ported parts are named
  in `NOTICE`.
