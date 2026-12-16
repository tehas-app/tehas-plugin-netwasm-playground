# The architecture of the example plugin

Kind: explanation

The repository's architecture description, after arc42 (tehas-standard
std4, repository conventions §2.1). Sections 2, 4, 6, 7, 11 and 12 are
left out; section 11 would list the architecture test's counts above
zero, and there are none.

## 1. Introduction and goals

This repository is the example plugin, and the template repository new
tehas plugins start from. Every part of it is a demonstration, and its
data is random Interlingua test data: nothing here is a feature to
extend or ship. The parts are a hello round trip (a press answers the
view with a greeting for the signed-in person, and the view shows one
status line for each hop), a timed run that keeps a "nota del die" in
`/state` and a notes view that draws them, two skills, and an optional
WebAssembly module in Rust that scores each note.

Stakeholders: plugin authors, who copy this repository or start from it
with `tehas plugin new` (tehas-factory#3320); tehas, the host that
vets, runs and frames it; and whoever opens the Hello view to check a
new factory or a new spec revision, where the first status line that is
not `ok` is where the chain breaks.

Quality goals:

1. **Safe to run.** The driver reaches only the `tehas` module; the
   view reaches nothing but its port. It asks the least: `view:hello`,
   `view:notes`, `clock:daily@06:00`, `keep`, `skill:example`,
   `skill:make-a-plugin`, `action:hello`, `viewer:login`.
2. **Clear to copy.** Each part is small and shows one thing. A part is
   added by copying the nearest one and removed by deleting its files,
   its manifest entry, its grant and its tests. `bin/new <name>` turns
   a fresh copy into a plugin.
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
`skills/make-a-plugin/SKILL.md` keep that shape.

It reads surfaces tehas owns:

| Surface | Owner | What the example takes from it |
| --- | --- | --- |
| The plugin host API (`tehas` module: `fs.read`, `fs.write`, `wasm.load`, `log.log`) | tehas | the note read and write, the score module load, the log line |
| The run's triggers (`ctx.trigger`: `once`, `press`, `clock`) | tehas | why each run runs, the run's `ctx.clock`; a press's ctx names no action |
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
  tehas[tehas] -->|run: clock, press, once| driver[the example driver]
  driver -->|fs.write| out[/out and /state/]
  tehas -->|frames each load| view[the example views]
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
| `src/driver/main.ts` | the one shell: every host call (`fs.read`, `fs.write`, `wasm.load`, `log`), the output file names, and the dispatch on `ctx.trigger`; `run(ctx: string): string` is the entry |
| `src/driver/hello.ts` | the greeting as data, pure: `lookUp` asks how the login went, `answer(login, now)` makes the greeting |
| `src/driver/identity.ts` | the run's context (`Ctx`, `Clock`) and `viewerLogin`; types, no effects |
| `src/driver/nota.ts` | the nota del die, pure but for the injected `rand`: `WORDS`, `nota`, `keep`, `parseNotes`, `KEEP` |
| `src/driver/score.ts` | the note's score from the WebAssembly module, pure: scalars only, `seedOf` and `scoreOf` |
| `src/tehas.d.ts`, `src/driver/engine.d.ts` | the host API's generated types, copied from tehas and never edited, and a stand-in for the engine's own web APIs (departure D4) |

The hello view, the kit's island contract: one entry, one pure model,
one drawing file.

| Module | What it knows |
| --- | --- |
| `src/view/index.html` | the server HTML that stands until the element mounts |
| `src/view/hello.ts` | the entry: defines `<plugin-example>` |
| `src/view/hello.model.ts` | the pure model: what the host's output and the press's answer mean, and the four status lines (`view`, `fromOutput`, `fromAnswer`) |
| `src/view/hello.render.tsx` | the one drawing file, in Solid JSX |
| `src/view/hello.css` | the view's own colour tokens, light and dark, until the host sends the theme's |

The notes view is the same shape without a press: `src/view/notes.html`,
`notes.ts`, `notes.model.ts` (the notes and the line above the list),
and `notes.render.tsx`.

Shared, and the rest:

| Module | What it knows |
| --- | --- |
| `src/view/source.ts` | the one module that talks on the view's port: the handshake, the message shapes, the nonces |
| `src/view/element.ts` | the one custom element that mounts a render module (a stand-in for the kit's `island()`, departure D2) |
| `src/wasm/score/` | the score module: a `no_std` Rust `cdylib`, no dependencies, no `unsafe`, scalars only (departure D6 for its proofs) |
| `skills/example/SKILL.md`, `skills/make-a-plugin/SKILL.md` | the two skills, both listed in the manifest |

### 5.2 The knowledge map

Each piece of knowledge, its owner, where else it is known, and the
check that holds it there (counts from `.tehas/architecture.toml`).

| Knowledge | Owner | Also known in | Check, count |
| --- | --- | --- | --- |
| The output files `/out/hello.json` and `/out/notes.json` (named `hello.json` and `notes.json` in the output), and the kept file `/state/notes.json` | `src/driver/main.ts` | `src/view/hello.model.ts` and `src/view/notes.model.ts` (departure D1) | `tests/connectivity.test.ts` runs the driver and the view together, so a disagreement breaks the round trip |
| The press's action name `hello` | `tehas-plugin.json` (`actions`) | `src/driver/main.ts` (a press never names its action, so it takes every press for it), `src/view/hello.model.ts` (`HELLO`, D1) | `bin/validate` checks grant fit; the round trip presses it |
| The greeting's shape | `src/driver/hello.ts` (`Greeting`) | `src/view/hello.model.ts` (`isGreeting`, D1) | `untyped`, 0; the round trip carries one from the driver to the view |
| The note's shape | `src/driver/nota.ts` (`Nota`) | `src/view/notes.model.ts` (`isNota`, D1) | `untyped`, 0 |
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
| Randomness (`nota(day, rand)`, ids) | `Math.random`, passed in by the shell in `main.ts` | `sim/stub/random.ts`: seeded and repeatable; the tests pass a fixed one |
| The note's score | the plugin's own module `dist/wasm/score.wasm`, loaded by `main.ts` through `wasm.load("score")` | `tests/wasm.test.ts` loads the built module through the stub, as the operator does |

## 8. Crosscutting concepts

### 8.1 Departures

Each departure from a std4 rule, with its reason and what ends it.

| | Rule | Departure | Reason | Ends when |
| --- | --- | --- | --- | --- |
| D1 | R1 | `/out/hello.json`, `/out/notes.json`, the action name `hello` and the greeting's and note's shapes are written in the driver and again in the views' models | a view may import only its own `dist/view/` files (plugin standard §7), so the driver and a view share no module | the build compiles one shared module into both outputs, or the host names the output file to the view; until then `tests/connectivity.test.ts` runs both built sides together and fails on a disagreement |
| D2 | R11 | the view defines its own element (`src/view/element.ts`) instead of the kit's `island()`, talks on its own port module (`src/view/source.ts`) instead of the kit's channels, keeps its own tokens (`src/view/hello.css`) instead of `kit.css`, and types against `solid-js` and `@solidjs/web` from `node_modules` | tehas does not offer its kit to plugin views yet, and the simulator has no kit to serve (the gate would serve `island()` at `_kit/island.js`) | tehas ships its kit to plugin views and the simulator can serve it |
| D3 | R13 | the models and pure driver modules have example tests but no property tests: `src/view/hello.model.ts`, `src/view/notes.model.ts`, `src/driver/hello.ts`, `src/driver/nota.ts`, `src/driver/score.ts` and `src/driver/identity.ts` (the files `model-pure` names) | they existed before this repository took std4, which is the clause's case; no property-test library is pinned today. First properties to state: `keep` never exceeds `KEEP` and keeps the newest first, `parseNotes` takes back what `keep` wrote and refuses anything else, and `seedOf` stays within `u32` | the property tests land, pinned like every other tool; a new model brings its property test from its first commit |
| D4 | R12, R13, R14 | stand-ins for what the host has not shipped: `src/driver/engine.d.ts` for the engine's web APIs; the tests run in Node on the stub (`bin/test`), not as `dist/test/` in the engine; the manifest is checked against a copy of tehas's schema pinned by sha256 (`schema/manifest.schema.json`); the `plugin` job's `tehas plugin check` is a placeholder that does not fail | a release publishes the host API's generated types but no engine types, ships no operator, so `tehas plugin check` cannot finish vetting `dist/` and the job stays a placeholder, and runs no `tehas plugin test` and no fakes | those ship |
| D5 | R12 | the shell escape count (`sh-escape`, on `bin/*`) and the TypeScript escape count of the tooling outside `src/` (`tools-ts-escape`) are filed under R4 | in a plugin R12's checks read `src/` only, where there is no shell and no tooling, so under R12 these counts would be lost | the standard says how a plugin counts its tooling |
| D6 | repository conventions §7 | the Rust of `src/wasm/score/` has no Kani proofs | the module is a demonstration and the part is optional (`bin/new --no-wasm` removes it). The first proof is the exported `score(len, seed)`, a pure scalar decision: every call returns a `u32` and never traps, and equal inputs always give equal outputs | the proofs sit beside the code in a `#[cfg(kani)]` module and run in the release gate |
| D7 | R15 | no `prototype/` and no oracle | R15 is conditional: a repository MAY develop its interface without the oracle, and the template stays minimal. The interface is held by `tests/model.test.ts`, `tests/view.test.ts` and the Chromium round trip | the starter (`tehas plugin new`, tehas-factory#3320) asks the template to carry a prototype and one scenario |

### 8.2 Fail closed, and other concepts that run across the parts

A press of an action this driver does not have throws by name
(`src/driver/main.ts`); a file the shell cannot write fails the run
naming the file and the reason. The views refuse an output that is not
JSON or not a greeting, and say so in the status line. The stub host
drops a message that does not fit its shape. `bin/validate` names the
first fix and never defaults.

Outside data is parsed where it enters, not validated later:
`isGreeting`, `isNota` and `isHostMessage` narrow an `unknown` to the
type, and a failure is a value (`Read<T>`, `{ state: "failed", why }`),
never a swallowed catch. Everything the stub makes is random, seeded
and repeatable, marked `test-`, and its page carries a TEST DATA badge.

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
