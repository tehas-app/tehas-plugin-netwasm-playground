# netwasm-playground

```
bin/build   # builds dist/, the corpus included
bin/validate
```

<!-- example-only -->
The NetWasm Playground: a complex-wasm testbench for the plugin wasm
audit, for [tehas](https://github.com/tehas-app/tehas-factory) plugins.
Its corpus under `dist/wasm` holds accepted pure-compute modules and
refusal shapes (bad imports, shared memory, no name section, malformed
sections, an oversized import list, an over-deep type tree, a `.cwasm`
for H5), plus real WASI components compiled from C# by the pinned
NetWasm.Playground v0.2.5 toolchain. The driver answers `modules`,
`info <name>` and `explain <name>`; the inspector dock lists the corpus
and parses the small fixtures' bytes in browser JS — parse only, never
evaluated. Nothing is faked: every pin and fact is measured by
`scripts/make-corpus.mjs`, and a fixture whose behaviour disagrees with
its rule row in `src/driver/corpus.ts` fails `tests/corpus.test.ts`.

It follows plugin spec v2, revision 14 (the operator), so the manifest
says `2.0.0-r14`; its host API is the generated `src/tehas.d.ts` of
tehas v2.1.0-beta.3. It started from the tehas example plugin template;
the ported parts and the upstream commit are named in `NOTICE`.
<!-- /example-only -->

**Not installable yet.** A plugin made from this template says
`"plugin": 2` and `"spec"`. The tehas of v2.1.0-beta.3 reads manifest
version 2, and `tehas plugin check` accepts this plugin built, with one
refusal left: its release ships no operator, so the vetting of `dist/` does
not run. Nothing runs a plugin yet, and a release has no `tehas plugin test`
or signed list. Until then, develop and test on `bin/sim` and the Node
tests, and don't install the plugin on a factory. Nothing here has run on a
real operator: the stub's shapes follow the generated types, and how the
operator words its errors, passes a press's ctx and names its output files
is unverified.

## Parts

A plugin may hold many parts. Each is small, and they share one stub and
one test set. This one has:

| Part | Files | Grant |
| --- | --- | --- |
| The inspector dock, with the press `inspect` | `src/view/index.html`, `inspector.ts`, `inspector.model.ts`, `inspector.render.tsx`, `source.ts`; `src/driver/inspect.ts`, `audit.ts`, `corpus.ts`, `identity.ts` | `view:inspector`, `action:inspect`, `keep`, `viewer:login` |
| A skill on auditing the corpus | `skills/audit/SKILL.md` | `skill:audit` |
| The corpus: accepted modules, refusal shapes, NetWasm components | `src/wasm/` (Rust crate, WAT sources, C# programs), `scripts/make-corpus.mjs`, `scripts/netwasm/`, `dist/wasm/` | none; listed under `wasm` | <!-- part: wasm -->

| A WebAssembly module that scores each note (optional) | `src/wasm/score/` (Rust), `src/driver/score.ts`, `dist/wasm/score.wasm` | none; listed under `wasm` | <!-- part: wasm -->

To remove a part, delete its files, its entry in `tehas-plugin.json` (`views`,
`actions`, `skills` or `wasm`), its grant in `asks`, and its tests.
To add a part, copy the nearest one. `bin/validate` refuses a grant no part uses and a host call no
grant covers.

## Layout

```
tehas-plugin.json  the manifest; its paths point into dist/ (schema/manifest.schema.json)
schema/            tehas's manifest schema and its fixtures, copied by sha256
.tehas/            the standard this repository follows (tehas.toml) and its checks (architecture.toml)
src/               source: driver/ and view/ in TypeScript 7 (Solid JSX), and each module's source
dist/              built by bin/build: readable ES modules and built modules; never committed, shipped in the release package
skills/            skill files
tests/             the tests, on the stub
sim/               the simulator and the stub of tehas, never in dist/
bin/               the author's utilities
scripts/           the build's and the checks' code, and the architecture test
```

## The utilities

They run on the author's machine or in CI, never in the plugin or the
operator.

| Command | What it does |
| --- | --- |
| `bin/new <name> [--no-wasm]` | Turns a fresh copy into the plugin `<name>`. Once |
| `bin/build` | Makes `dist/` from `src/`. Change it to use other tools |
| `bin/test` | The type check and every test |
| `bin/sim [--scenario <name>] [--seed <n>]` | The plugin on localhost against the stub, rebuilt on each change |
| `bin/pack <version>` | Packs `dist/`, the manifest and the skills into the release package; `--check <file>` checks one |
| `bin/validate` | Everything above and the checks; ends `ready` or names the first fix |
| `bin/reset [--dry-run]` | Removes what the build and the tests made |
| `bin/next-version` | The next version from the commits' `Release:` trailers |
| `bin/tag [--dry-run]` | Tags that version on main, after `bin/validate` |

The simulator's scenarios are `sim/scenarios/*.json`: `ok`, `no-identity`,
`tehas-down` and `backend-down`. Its data is random on every call,
repeatable with `--seed`, marked `test-`, and the page carries a TEST DATA
badge.

## Releases

On each push to main that passes `check`, `.github/workflows/release.yml`
runs `bin/tag` and pushes the tag. A commit with a `Release: minor` or
`Release: major` trailer bumps that part; any other is a patch. Before 1.0.0
a major counts as a minor. To tag by hand instead, delete `release.yml`.

The same job then builds `dist/` once from the tagged commit, packs the
release package `<name>-<version>.plugin.tgz` with `bin/pack`, attests its
provenance, and attaches it to the tag's release (tehas-standard v3,
plugin standard §3a). The package holds `tehas-plugin.json`, `dist/`, the
skill files and `tehas-package.sha256`, the sha256 of each of them; the
package digest is that index's sha256, and it is what a host approves and
runs. `dist/` is never committed: `bin/validate` and `check` refuse a
tracked `dist/`.

Our own plugins are made public, open source, when they ship (plugin
standard §3a). Until then the repository is private, its packages carry no
provenance (GitHub attests a private repository's artifacts only on
Enterprise Cloud), the job warns, and the plugin is tested by sideloading
(§3b), marked not verified.

<!-- example-only -->
The NetWasm Playground: a complex-wasm testbench for the plugin wasm
audit, for [tehas](https://github.com/tehas-app/tehas-factory) plugins.
Its corpus under `dist/wasm` holds accepted pure-compute modules and
refusal shapes (bad imports, shared memory, no name section, malformed
sections, an oversized import list, an over-deep type tree, a `.cwasm`
for H5), plus real WASI components compiled from C# by the pinned
NetWasm.Playground v0.2.5 toolchain. The driver answers `modules`,
`info <name>` and `explain <name>`; the inspector dock lists the corpus
and parses the small fixtures' bytes in browser JS — parse only, never
evaluated. Nothing is faked: every pin and fact is measured by
`scripts/make-corpus.mjs`, and a fixture whose behaviour disagrees with
its rule row in `src/driver/corpus.ts` fails `tests/corpus.test.ts`.

It follows plugin spec v2, revision 14 (the operator), so the manifest
says `2.0.0-r14`; its host API is the generated `src/tehas.d.ts` of
tehas v2.1.0-beta.3. It started from the tehas example plugin template;
the ported parts and the upstream commit are named in `NOTICE`.
<!-- /example-only -->

## Licence

Apache-2.0, in `LICENSE` and `NOTICE`.
