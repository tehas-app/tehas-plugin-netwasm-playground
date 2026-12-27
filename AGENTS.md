# AGENTS.md

This repository follows tehas-standard std4 (`.tehas/tehas.toml`):
https://github.com/tehas-app/tehas-standard/tree/std4/std4, the std4 line,
followed: each run of the architecture test resolves its latest stamp.
It is built to the plugin standard of that line (`plugins.md`,
`coding.md`). Following the line is not conformance: conformance is
graded in review (repository conventions §6), and no grade is claimed
here.

<!-- opening -->
This repository is the NetWasm Playground: a complex-wasm testbench for
the plugin wasm audit (spec v2 part 1.1 and H5). Its corpus is a small
hand-written set of accepted pure-compute modules and refusal shapes
(bad imports, shared memory, missing name section, malformed sections,
an oversized import list, an over-deep type tree, a `.cwasm`), plus real
WASI components compiled from C# by the pinned NetWasm.Playground v0.2.5
toolchain. Every fixture is measured, never faked: the pins and facts in
`src/driver/corpus.data.ts` come from `scripts/make-corpus.mjs --record`,
and a fixture whose behaviour disagrees with its rule row fails the
suite. The inspector view reads the small fixtures' bytes in browser JS
and never hands anything to WebAssembly. Do not fake a fixture and do
not weaken a test to make one pass; when the corpus must change, rerun
`--record` and let the tests compare the change against the rule table.
<!-- /opening -->

The plugin follows plugin spec v2, revision 14 (the operator). `README.md` has the map
and the commands; `skills/audit/SKILL.md` has the corpus and how to check
a verdict by hand; the template it started from is
tehas-app/tehas-plugin-example.

## What a plugin is

A plugin is files. `src/` is the source people read; `dist/` is what tehas
vets and runs, made by `bin/build` and committed with `src/`. tehas never
builds a plugin. A plugin may hold many parts (views, timed runs, skills, a
WebAssembly module). They share the stub in `sim/stub/` and one test set.
To add a part, copy the nearest one; to remove one, delete its files, its
manifest entry, its grant and its tests.

## The rules

- **R1 to R10**, the architecture method: one owner for each piece of
  knowledge; outside systems behind ports; a pure core with effects at the
  edge; typed seams; deep modules; failures in the adapter; tests at the
  interface; dependencies inward; expand then contract; small steps.
- **R11, the kit.** A view is static HTML, or one custom element drawn
  with the kit's Solid (HTML and JS, or JSX), and nothing else but libraries
  verified in `dist/vendor/`. Each view kind is `<name>.ts`, a pure
  `<name>.model.ts` and the one drawing file `<name>.render.tsx`.
- **R12, typed sources.** TypeScript 7 in `src/`, strict, checked against
  `tehas.d.ts`; the module's Rust under clippy. No escape hatches.
  `dist/` is readable: not minified, no `eval`, no `new Function`, no
  source maps, no line over 1,000 characters, in every part but the
  verified `dist/vendor/`. Nothing is bundled; the spec's one allowance is
  floorplan's builder aliasing `node:*` to its shim (floating spec part 5,
  the floorplan block).
- **R13, pure models.** The view models and the driver's core read no DOM,
  network, clock or storage; every host call is made in `main.ts`, the one
  shell module `run(ctx)` drives.
- **R14, the host's surfaces.** Files, state and the model only through the
  `tehas` module; heavy compute in the plugin's own WebAssembly module.
- **A driver imports only `tehas`** and its own files. Never `node:`, never a
  package. Packages are fine in `bin/`, `scripts/`, `sim/`, `tests/` and the
  build.
- **Grants.** Each entry in `asks` is used by a part, and each host call is
  covered by a grant. Ask for the least. Writing to `/out` needs no grant.
- **No network, no secrets.** A driver reaches only the `tehas` module; a
  view reaches nothing but its port (`connect-src 'none'`). No tokens in code, logs or tests. Stub data is
  random and marked `test-`.
- **Fail closed.** A missing or malformed setting stops with a clear
  message and an exit status, never a default.
- **Tests first.** Every behaviour change comes with a test, written first,
  at the interface, on the stub. A test that moves to `tehas plugin test`
  says `TODO(#3297)`. The Node tests stay the gate until
  `tehas plugin test` runs in a release.
- **Style.** TypeScript strict and formatted; bash with `set -euo pipefail`,
  a header comment (what, usage, exit statuses) and shellcheck clean; prose
  plain, in short sentences, with no em dashes; comments terse, saying why.
- **Do not edit your own gates** in a work cycle: `AGENTS.md`,
  `.github/`, `scripts/architecture.py`, `scripts/architecture_test.py`,
  `scripts/validate.ts`, `biome.json` and `.tehas/architecture.toml`. Say in the
  pull request when one is wrong. The architecture scripts are the same in
  every tehas repository and change in all of them together.

## What enforces each rule

| Rule | Checked by |
| --- | --- |
| R1, R2, R3, R4, R8: driver imports; no computed `import(`, `require(`, `eval` or `Function(`; no `globalThis` or network in a driver; no `any`; no global state | `scripts/architecture.py` (`.tehas/architecture.toml`); `bin/build` for `dist/` |
| R11: no `fetch` in the views, no raw HTML, Solid only in views | `scripts/architecture.py`; `bin/build` (view imports) |
| R12: tsc strict; clippy; no `@ts-ignore`, `#[allow(`, `shellcheck disable` | `bin/build`, `bin/validate` (types), check.yml `types`, `scripts/architecture.py` |
| R13: the models and the driver's core are pure | `scripts/architecture.py` (`model-pure`) |
| R14: no provider host or key; `dist/` never tracked, shipped in the release package (plugin standard §3a) | `scripts/architecture.py`, `bin/validate` (dist, package), check.yml `plugin` |
| The manifest against its schema; every part's file; skills well formed | `bin/validate` |
| Grants declared against grants used; modules listed, named and pure | `bin/validate` |
| `.tehas/tehas.toml`; exact pins with a lockfile; TypeScript 7.x; actions pinned by sha | `bin/validate` (`scripts/validate.ts`); `scripts/architecture.py` reads `.tehas/tehas.toml`'s `[standard]` and `[platform]` |
| Formatting and lint (the rules in `biome.json`); shellcheck | `bin/validate`, check.yml |
| Tests pass | `bin/test`, `bin/validate`, check.yml |
| R5, R6, R7, R9, R10; tests first; fail closed; no secrets; prose style; gates not edited | review |

`bin/validate` runs every check above and ends `ready`, or names the first
thing to fix. check.yml runs the same steps on each pull request.

## The gate

```
bin/validate   # build, checks, lint, tests, architecture, simulator
```

Run it before you say a change is done, and quote its last line.

## Front end

Before you change a page or a view, and again in review, read the
[Modern Web Guidance](https://github.com/GoogleChrome/modern-web-guidance) 1.x
guides for the features you touch. Use existing code first, then what the
browser has natively. It is coding rule R16 of tehas-standard, which has the details.
Run its tool at an exact version, with `DISABLE_TELEMETRY=1`.

## Views, the port and presses

A view runs in the host's sandboxed frame and talks only on the one
MessagePort the host transfers on each frame load, never on
`parent.postMessage` (spec v2 part 6.3; the `port` handshake of rev 6:
the first message is `port`, and the view drops anything before it). It takes the first port
and ignores any other; a new load is a new port, and its old nonces are
dead. It sends `ready` and `press`, and gets `output`, `answer` and
`error`. The host issues each press's single-use nonce (`next` in `output`
and `answer`), caps message size and rate, and allows one press in flight;
a drop comes back as `error` (`too-large`, `too-many`, `busy`). `src/view/source.ts` is the one
module that talks on the port.

A press that acts as the person (an `issue:*` grant) gets a confirm the
host draws. The plugin's one press, `inspect`, acts as nobody, so it
needs none; it records its viewer in `/state/last-inspect.json` (the
grants `keep` and `viewer:login`) and answers with the corpus read aloud.

## Commits and releases

One logical change per commit, the subject a plain statement of what
changed, with no prefix and no issue number. A change that needs a minor or
major version bump carries a `Release: minor` or `Release: major` trailer;
anything else is a patch. On main, `bin/tag` tags the next version once
`bin/validate` says `ready`; `release.yml` runs it on each push.

## The signed list

A plugin of ours reaches factories through tehas's signed vetted list (spec
v2 part 4, tehas-factory#3302): open a pull request to the list's
repository that adds the plugin as `building`. A person reviews it; once it
is merged, the list's vetting workflow audits the pinned commit and signs
the entry when it passes. Nothing merges on its own: open a pull request
and stop.

## Appendix: TypeScript practice

Rules marked *lint* are in `biome.json`; the rest are for review.

- **Strict, no `any`, `unknown` at the edges** (*lint*: `noExplicitAny`;
  tsc: `strict`, `noUncheckedIndexedAccess`).
  `const body: unknown = await res.json();`, then narrow it.
- **One type per seam.** `Report` is the one shape of `/out/corpus.json`.
- **Pure core, effects at the edge, host calls behind one module.**
  `vet(fact)` is pure; only `main.ts` calls `fs.write` or
  `wasm.load` (and `model-pure` in `.tehas/architecture.toml` checks it).
- **Errors as values, no swallowed catch** (*lint*:
  `noEmptyBlockStatements`). `lookUp` returns `{ state: "failed", why }`.
- **No default exports, small modules** (*lint*: `noDefaultExport`).
  `export function explain(entry)`, one subject to a file.
- **Readonly and const, no global state** (*lint*: `useConst`,
  `noParameterAssign`; `.tehas/architecture.toml`'s `global-state` refuses a
  top-level `let` or `var`). `export const WORDS: readonly string[]`.
- **No clever generics** (review). A type parameter earns its place by
  having two callers; `Step<T>` does, a conditional type to save a line
  does not.
- **ISO dates at the seam.** `at: now.toISOString()`, never a local string.
- **Tests at the interface.** Test `run(ctx)` and what it writes, on the
  stub, not a private helper.

<!-- part: wasm -->
## Appendix: WebAssembly modules

Spec v2 parts 1.1 and 6.1, standard v3 §8.

- **Source.** Each module is a Rust `cdylib` crate in `src/wasm/<name>/`
  with its own `rust-toolchain.toml` (the channel, `targets = ["<target>"]`
  on one line), `Cargo.lock`, and its crates vendored in its `vendor/`.
  `bin/build` builds it offline with exactly that Rust into
  `dist/wasm/<name>.wasm`, keeping the name section, and the manifest lists
  it under `wasm` with its source and recipe. `bin/validate` and CI clippy
  each crate with `-D warnings`.
- **The driver.** `wasm.load("<name>")` gives a fresh `Module`. Numbers go
  through `module.call(export, Float64Array)`, which gives a
  `Float64Array`; bytes go in and out with `module.copyIn(offset, bytes)`
  and `module.copyOut(offset, len)`, through the module's memory.
- **A view** would put its module in `dist/view/wasm/<name>.wasm`, list it
  as a view module, and get its bytes over the port in a `module` message,
  never by fetch (rev 6, 6.1): it compiles them with `WebAssembly.compile`,
  in a classic `blob:` worker, never on the view's main thread (H9), under
  the frame's own policy,
  `connect-src 'none'` included; the CSP allows `'wasm-unsafe-eval'` and
  nothing more.
- **Caps and vetting.** 8 MiB a module, 32 MiB for `dist/wasm/`, 16 MiB for
  `dist/view/wasm/`. Vetting refuses a stripped module, any import but a
  null WASI preview 1 or `env.abort`, threads and shared memory; our own
  plugins must also rebuild from source to the same bytes. `bin/validate`
  checks the listing, the name section, the imports and the sizes.
- **In this repository.** `src/wasm/playground/` is `no_std`, has no
  dependencies and passes scalars only (rustc 1.100.0,
  `wasm32-unknown-unknown`); its one `unsafe` read walks the arena the
  host copied in. `main.ts` loads it and calls `crc32_of` through
  `module.call` to checksum the row table. The corpus under `dist/wasm`
  comes from `scripts/make-corpus.mjs`: wat fixtures, byte splices, and
  NetWasm components via `scripts/netwasm/build-component.mjs` (the trusted copies live in
  `testdata/netwasm/`). The wasm section of `bin/validate` is a
  documented fork of the template's: the template refuses every module
  the driver does not load, which is right for a plugin and wrong for a
  refusal corpus — here the driver loads only `playground`, and
  `tests/corpus.test.ts` holds the corpus laws instead.
<!-- /part: wasm -->
