# The architecture of the netwasm playground plugin

Kind: explanation

The repository's architecture description, after arc42 (tehas-standard
std4, repository conventions §2.1). Sections 2, 4, 6, 7, 11 and 12 are
left out; section 11 would list the architecture test's counts above
zero, and there are none.

## 1. Introduction and goals

This repository is the netwasm playground: a test bench for what the
plugin vetting rules say about WebAssembly, built on the template
shape. It ships a corpus of real wasm modules under the rules the
plugin standard sets (spec 2.0.0-r14: size caps, import allowlists,
core modules only, no precompiled code), and one dock view that
inspects them. The driver reads the corpus and answers each rule from
the module's own recorded facts; the view parses each small module's
bytes in browser JavaScript and never evaluates any of them. The
corpus is the teaching matter: accepted pure-compute modules (a Rust
crate, and NetWasm components built with the pinned v0.2.5 toolchain)
beside hand-authored refusal shapes (a non-null WASI import, shared
memory, a missing name section, malformed custom-section names, huge
import lists, too-deep type trees, a `.cwasm` marker). The parts are
an inspect round trip (a press answers the view with the whole rule
table read aloud for the signed-in person, and the view shows one row
per module with its verdict), one skill (`skills/audit`), and a Rust
`crc32` module the driver itself loads and calls.

Nothing here is a feature to ship; no fixture may be faked — every
refusal is a module the real validators (wasm-tools, wat2wasm, the
toolchain's own pipeline) refuse or the vetting rules refuse, built
and recorded from its recipe.

Stakeholders: plugin authors, who read what the wasm rules ask of
them; tehas, the host that vets, runs and frames the plugin; and
whoever opens the Inspector view to check a new factory or a new spec
revision, where the first row that disagrees with its rule is where
the chain breaks.

Quality goals:

1. **Safe to run.** The driver reaches only the `tehas` module; the
   view reaches nothing but its port and parses bytes without ever
   compiling them. It asks the least: `view:inspector`, `keep`,
   `viewer:login`, `skill:audit`, `action:inspect`.
2. **The corpus is the teaching.** Each fixture is one rule, built by
   a written recipe (`tehas-plugin.json`'s `wasm` block), and its
   recorded facts are pinned by sha256 in `src/driver/corpus.data.ts`;
   `tests/corpus.test.ts` rehashes and re-validates every file.
3. **The round trip is the check.** `tests/connectivity.test.ts` runs
   the built driver on the stub and the built view in Chromium against
   the stub host, so a change that breaks the chain fails there.
4. **One place for each piece of knowledge**, held there by
   `scripts/architecture.py` and `bin/validate`.

## 3. Context and scope

The example has no external API of its own: no command line a person
runs (the `bin/` utilities are the author's tools, never the plugin's),
no HTTP route, no file format another part reads, no public item
(contracts C1). It has no `docs/contract.md`, no `api/` and no surface
step. Its manifest, its one action and its `/out` files are read only
by its own views. What it offers outside is its files as a template:
authors copy them, and `README.md`, `docs/porting.md` and
`skills/audit/SKILL.md` keep that shape.

It reads surfaces tehas owns:

| Surface | Owner | What the example takes from it |
| --- | --- | --- |
| The plugin host API (`tehas` module: `fs.read`, `fs.write`, `wasm.load`, `log.log`) | tehas | the corpus report write, the playground module load and its `crc32_of`, the log line |
| The run's triggers (`ctx.trigger`: `once`, `press`, `clock`) | tehas | why each run runs; this plugin schedules nothing, so a clock run is refused as no scheduled work; a press's ctx names no action |
| The viewer's login (`ctx.viewer`, the grant `viewer:login`, an admin's by hand) | tehas | the login of the person who pressed, never a token |
| The view's frame and port (spec v2 rev 6 part 6.3) | tehas | one port per load: `context`, `output`, `answer` and `error` in; `ready` and `press` out |
| The kit's Solid (`solid-js`, `@solidjs/web`, mapped by the host) | tehas | the view's drawing |

Nothing runs `"plugin": 2` yet: tehas v2.1.0-beta.3 has `tehas plugin
check`, but its release ships no operator, no fakes or `tehas plugin test`
and no signed list. The simulator (`bin/sim`,
`sim/`) is the host's stand-in, and its scenarios in
`sim/scenarios/*.json` (`ok`, `no-identity`, `tehas-down`,
`backend-down`) drive every round trip.

Context, at the C4 context level:

```mermaid
flowchart LR
  author([a plugin author]) -->|copies, or bin/new| repo[the example repository]
  tehas[tehas] -->|run: press, once| driver[the playground driver]
  driver -->|fs.write| out[/out and /state/]
  tehas -->|frames each load| view[the inspector view]
  view -->|ready, press on one port| tehas
  out -->|pushed on the port| view
```

## 5. Building block view

### 5.1 Modules

The driver. `src/` is the source people read; `dist/` is built by
`bin/build`, never tracked, and ships in the release package (plugin
standard §3a).

| Module | What it knows |
| --- | --- |
| `src/driver/main.ts` | the one shell: every host call (`fs.read`, `fs.write`, `wasm.load`, `log`), the output file names, and the dispatch on `ctx.trigger`; `run(ctx: string): string` is the entry; `crcOf` calls the playground module's `crc32_of` |
| `src/driver/corpus.ts` | the rule table, pure: one row per corpus entry with what it teaches, its role (accepted or refusal), its expected verdict, its rule text and the spec clause |
| `src/driver/audit.ts` | the vetting verdict, pure: `vet(fact)` answers the rule table's reasons from the module's recorded facts; `MODULE_MAX` (8 MiB) and `COMPONENT_MAX` (16 MiB) |
| `src/driver/inspect.ts` | the read-aloud API, pure: `modules()` (the report), `info`, `explain`, `explainAll`, `embeds` |
| `src/driver/corpus.data.ts` | the recorded facts, generated by `scripts/make-corpus.mjs --record`: per entry its bytes, sha256, component layer, imports, exports, name section and small bytes for the view to parse |
| `src/driver/identity.ts` | the run's context (`Ctx`) and `viewerLogin`, and the `who` answer when the login is missing; types, no effects |
| `src/tehas.d.ts`, `src/driver/engine.d.ts` | the host API's generated types, copied from tehas and never edited, and a stand-in for the engine's own web APIs (departure D4) |

The inspector view, the kit's island contract: one entry, one pure
model, one drawing file.

| Module | What it knows |
| --- | --- |
| `src/view/index.html` | the server HTML that stands until the element mounts |
| `src/view/inspector.ts` | the entry: defines `<plugin-netwasm-inspector>` |
| `src/view/inspector.model.ts` | the pure model: what the host's corpus report and the press's answer mean, and `readWasm`, the browser parser that reads a module's sections, imports and exports from its bytes without ever compiling them |
| `src/view/inspector.render.tsx` | the one drawing file, in Solid JSX: the table, the detail pane, and the parsed facts of each embeddable module |
| `src/view/inspector.css` | the view's own colour tokens, light and dark, until the host sends the theme's |

Shared, and the rest:

| Module | What it knows |
| --- | --- |
| `src/view/source.ts` | the one module that talks on the view's port: the handshake, the message shapes, the nonces |
| `src/view/element.ts` | the one custom element that mounts a render module (a stand-in for the kit's `island()`, departure D2) |
| `src/wasm/playground/` | the crc32 module: a `no_std` Rust `cdylib`, no dependencies, no imports, scalars and one documented `unsafe` read of its own exported arena (departure D6 for its proofs) |
| `src/wasm/<shape>/` | the hand-written fixtures: `.wat` sources and the tiny generators in `scripts/make-corpus.mjs`, one refusal rule each |
| `src/wasm/netwasm/<name>/` | the C# sources the NetWasm v0.2.5 toolchain compiles (ported from upstream's examples, named in `NOTICE`) |
| `scripts/netwasm/` | the build-time harness that drives the pinned toolchain (executor and section reader adapted from upstream, named in `NOTICE`); never shipped in `dist/` |
| `scripts/make-corpus.mjs` | the corpus builder: runs each recipe, measures every fact, pins the shas, keeps the total under 24 MiB |
| `skills/audit/SKILL.md` | the one skill, listed in the manifest: what the wasm rules are and how to check a module by hand |

### 5.2 The knowledge map

Each piece of knowledge, its owner, where else it is known, and the
check that holds it there (counts from `.tehas/architecture.toml`).

| Knowledge | Owner | Also known in | Check, count |
| --- | --- | --- | --- |
| The output files `/out/corpus.json` (named `corpus.json` in the output) and the kept file `/state/last-inspect.json` | `src/driver/main.ts` | `src/view/inspector.model.ts` (departure D1) | `tests/connectivity.test.ts` runs the driver and the view together, so a disagreement breaks the round trip |
| The press's action name `inspect` | `tehas-plugin.json` (`actions`) | `src/driver/main.ts` (a press never names its action, so it takes every press for it), `src/view/inspector.render.tsx` (the press button, D1) | `bin/validate` checks grant fit; the round trip presses it |
| The corpus's rows (entry, what, role, expected verdict, rule, spec) | `src/driver/corpus.ts` | `src/driver/corpus.data.ts` (same entry names), `tehas-plugin.json`'s `wasm` block | `tests/corpus.test.ts` demands the three agree one-to-one |
| Each module's recorded facts (bytes, sha256, layer, imports, exports, name section) | `src/driver/corpus.data.ts` | `dist/wasm/*` (the files themselves), `src/view/inspector.model.ts` (parses small ones fresh) | `scripts/make-corpus.mjs` rehashes and revalidates on every `bin/build`; `tests/corpus.test.ts` checks verdicts against the rules |
| The port's messages, nonces and limits | `src/view/source.ts` | the stub host `sim/gate.ts` | `kit-own-fetch`, 0: the views fetch nowhere but through `source.ts` |
| The host API's call shapes | `src/tehas.d.ts` (tehas's generated types) | the stub `sim/stub/tehas.ts`, which answers only those calls | in review; the stub is the one owner shared by `bin/sim` and the tests |
| The run's context shape | `src/driver/identity.ts` (`Ctx`, `Clock`) | the stub's `sim/stub/clock.ts` and `identity.ts` | `untyped`, 0 |
| What the driver may import | `src/driver/main.ts`: `tehas` and its own files, nothing else | nowhere | `driver-imports`, 0; `computed-import`, 0 |
| Host calls | `src/driver/main.ts` only | nowhere | `model-pure`, 0; `global-state`, 0 |
| Model providers | nowhere: no model use | nowhere | `plugin-provider`, 0 |
| The manifest's grants | `tehas-plugin.json` (`asks`) | `scripts/grants.ts` and the stub | `bin/validate` refuses a grant no part uses and a host call no grant covers; `tests/grant.test.ts` |

### 5.3 Ports, adapters and fakes

| Port | Adapter | Fake |
| --- | --- | --- |
| The host API (`tehas` module) | tehas's operator, once it ships; typed by tehas's generated `src/tehas.d.ts` | `sim/stub/tehas.ts`: the one owner, used by `bin/sim` and the tests; `sim/stub/register.ts` and `resolve.ts` put it behind the driver |
| The view's channel to its host element | `src/view/source.ts`, which speaks the host's port protocol | `sim/gate.ts`: the stub host that frames the view in a sandboxed iframe, transfers one port per load and issues each press's nonce |
| The run's clock (`ctx.clock`) | tehas's operator | `sim/stub/clock.ts`: a random time in the year 2000, plainly test data |
| The viewer's login (`ctx.viewer`) | tehas | `sim/stub/identity.ts`: the real `viewerLogin`, unless a scenario makes tehas not answer |
| The playground's crc32 | the plugin's own module `dist/wasm/playground.wasm`, loaded by `main.ts` through `wasm.load("playground")` | the module is dependency-free and pure, so its golden test (`crc32_of` of `123456789`) runs on the stub-loaded module, as the operator does |

## 8. Crosscutting concepts

### 8.1 Departures

Each departure from a std4 rule, with its reason and what ends it.

| | Rule | Departure | Reason | Ends when |
| --- | --- | --- | --- | --- |
| D1 | R1 | `/out/corpus.json`, `/state/last-inspect.json`, the action name `inspect` and the report's and answer's shapes are written in the driver and again in the view's model | a view may import only its own `dist/view/` files (plugin standard §7), so the driver and a view share no module | the build compiles one shared module into both outputs, or the host names the output file to the view; until then `tests/connectivity.test.ts` runs both built sides together and fails on a disagreement |
| D2 | R11 | the view defines its own element (`src/view/element.ts`) instead of the kit's `island()`, talks on its own port module (`src/view/source.ts`) instead of the kit's channels, keeps its own tokens (`src/view/hello.css`) instead of `kit.css`, and types against `solid-js` and `@solidjs/web` from `node_modules` | tehas does not offer its kit to plugin views yet, and the simulator has no kit to serve (the gate would serve `island()` at `_kit/island.js`) | tehas ships its kit to plugin views and the simulator can serve it |
| D3 | R13 | the models and pure driver modules have example tests but no property tests: `src/view/inspector.model.ts`, `src/driver/corpus.ts`, `src/driver/audit.ts`, `src/driver/inspect.ts` and `src/driver/identity.ts` (the files `model-pure` names) | no property-test library is pinned today. First properties to state: `vet` never returns an empty reason list for a refusal and an empty one only for an accepted row, `explain` agrees with `vet` on every corpus row (the table test covers the actual corpus exhaustively; the property is the general form), and `readWasm` never throws on any bytes | the property tests land, pinned like every other tool; a new model brings its property test from its first commit |
| D4 | R12, R13, R14 | stand-ins for what the host has not shipped: `src/driver/engine.d.ts` for the engine's web APIs; the tests run in Node on the stub (`bin/test`), not as `dist/test/` in the engine; the manifest is checked against a copy of tehas's schema pinned by sha256 (`schema/manifest.schema.json`); the `plugin` job's `tehas plugin check` is a placeholder that does not fail | a release publishes the host API's generated types but no engine types, ships no operator, so `tehas plugin check` cannot finish vetting `dist/` and the job stays a placeholder, and runs no `tehas plugin test` and no fakes | those ship |
| D5 | R12 | the shell escape count (`sh-escape`, on `bin/*`) and the TypeScript escape count of the tooling outside `src/` (`tools-ts-escape`) are filed under R4 | in a plugin R12's checks read `src/` only, where there is no shell and no tooling, so under R12 these counts would be lost | the standard says how a plugin counts its tooling |
| D6 | repository conventions §7 | the Rust of `src/wasm/playground/` has no Kani proofs | the module is a test bench and the part is optional (`bin/new --no-wasm` removes it). It carries one documented `unsafe`: reading the exported `HEAP` arena by offset in `crc32_of`. The first proof is that read: for any `offset` and `len` the call returns a `u32` and never traps or reads out of the arena, and equal inputs always give equal outputs; `crc32` itself is a pure scalar loop | the proofs sit beside the code in a `#[cfg(kani)]` module and run in the release gate |
| D7 | R15 | no `prototype/` and no oracle | R15 is conditional: a repository MAY develop its interface without the oracle, and the template stays minimal. The interface is held by `tests/model.test.ts`, `tests/view.test.ts` and the Chromium round trip | the starter (`tehas plugin new`, tehas-factory#3320) asks the template to carry a prototype and one scenario |

### 8.2 Fail closed, and other concepts that run across the parts

A press of an action this driver does not have throws by name
(`src/driver/main.ts`); a clock run says so plainly, because this
plugin schedules nothing; a file the shell cannot write fails the run
naming the file and the reason; a press without `viewer:login`
answers "not available" and says what it needs. The view refuses an
output that is not JSON or not a corpus report, and a module whose
bytes are not wasm is a parsed fact that says so, not an exception.
The stub host drops a message that does not fit its shape.
`bin/validate` names the first fix and never defaults.

Outside data is parsed where it enters, not validated later:
`fromOutput`, `fromAnswer` and `isHostMessage` narrow an `unknown` to
the type, `readWasm` reads a module's header, sections and imports
from bytes with the same rules as the build-side reader
(`scripts/netwasm/wasm-sections.mjs`, held twin by
`tests/model.test.ts`), and a failure is a value (`Read<T>`,
`{ state: "failed", why }`), never a swallowed catch. Nothing that
comes out of a module's bytes is ever compiled or run: the view only
draws them. Everything the stub makes is marked `test-`, and its page
carries a TEST DATA badge.

## 9. Architecture decisions

No decision records are kept yet. A decision that changes the
structure lands in `docs/adr/` as a MADR 4.0 record, named by its
status, and is linked here.

## 10. Quality requirements

The table of grades, appended, never rewritten (repository conventions
§6). Each band names its evidence, and the judged bands are scored by
someone who sees only the code at that commit and the rubric, then
confirmed by a person. No grade stands yet: a grading round is pending.

| Date | Commit | Grade | By | Confirmed |
| --- | --- | --- | --- | --- |
| (no grade stands yet: a grading round is pending) | | | | |
