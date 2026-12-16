# tehas-plugin-example

```
Use this template on GitHub, and clone the new repository.
bin/new <name>
bin/validate
```

<!-- example-only -->
The example plugin: a hello world for both ends of a
[tehas](https://github.com/tehas-app/tehas-factory) plugin, and the
template new plugins start from. Its driver greets the signed-in user and
its view shows the greeting, with one status line for each hop of the round
trip. That makes it the connectivity check for a new factory or a new spec
revision: open the Hello view, and the first line that is not `ok` is where
the chain breaks.

**Draft.** It follows plugin spec v2, revision 14 (the operator; the
floating file `2026-11-25-plugins-operator-floating.md` for ordinary
plugins), so the manifest says `2.0.0-r14`; its host API is the generated
`src/tehas.d.ts` of tehas v2.1.0-beta.3, which froze the 2.1 plugin API; and
tehas-standard v3 (tehas-app/tehas-standard, `v3/plugins.md` and
`v3/coding.md`), which nothing in tehas runs yet. It is the template
repository the standard names: each spec revision it follows gets a tag,
and `tehas plugin new` (tehas-factory#3320) copies it at that tag. A 1.x
plugin ports by diffing against it: see `docs/porting.md`.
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
| The hello view and its round trip, with the press `hello` | `src/view/index.html`, `hello.ts`, `hello.model.ts`, `hello.render.tsx`, `source.ts`; `src/driver/hello.ts`, `identity.ts` | `view:hello` |
| A timed run, the "nota del die" | `src/driver/nota.ts`, at `clock:daily@06:00`, kept in `/state` | `clock:daily@06:00`, `keep` |
| The notes view | `src/view/notes.html`, `notes.ts`, `notes.model.ts`, `notes.render.tsx` | `view:notes` |
| A skill on using the parts | `skills/example/SKILL.md` | `skill:example` |
| A skill on making a plugin | `skills/make-a-plugin/SKILL.md` | `skill:make-a-plugin` |
| A WebAssembly module that scores each note (optional) | `src/wasm/score/` (Rust), `src/driver/score.ts`, `dist/wasm/score.wasm` | none; listed under `wasm` | <!-- part: wasm -->

To remove a part, delete its files, its entry in `tehas-plugin.json` (`views`,
`actions`, `skills` or `wasm`), its grant in `asks`, and its tests.
`bin/new <name> --no-wasm` removes the WebAssembly part for you. <!-- part: wasm -->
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
## Open points against spec v2

The channel's messages (`port`, `ready`, `output`, `press`, `answer`,
`error`), `ctx.trigger` (`clock`, `press`, `once`), the manifest's fields
and `spec`, the kit's paths and tokens, host-issued nonces and the limits
are rev 5's (tehas-factory#3334); the `port` handshake and `viewer:login`
are rev 6's (tehas-factory#3350). Revisions 7 to 14 change nothing in them
for an ordinary plugin; the simulator holds every view's frame to
`connect-src 'none'`, as rev 7 made it. Rev 10 adds floating surfaces
(`every:`, `clock:`, `live:`, `frame`), and tehas now requires the skill
frontmatter it added. Each host message may gain fields: the host now sends
a `context` message before `output`, and an output's `run` is null until the
plugin has run once.

`viewer:login` is admin-only at 2.1.0-beta.3: turning the plugin on never
gives it, and only an admin grants it, by hand. The example works without
it: a press's ctx has no viewer, so the identity hop shows "not available"
until an admin grants it.

What is still open:

- **A press's action.** The ctx has no `action` or `args` member, so the
  driver cannot tell which action was pressed. This plugin has one action,
  so every press is that one; a plugin with two cannot be written yet.
- **`output.files`' keys** are the file's name relative to the run's out
  folder (`hello.json`), as the output schema says; the driver writes
  `/out/hello.json`.
- **`island()`.** The gate serves it at `_kit/island.js`, but the simulator
  has no kit to serve, so the views still define their own elements
  (`src/view/element.ts`).
<!-- /example-only -->

## Licence

Apache-2.0, in `LICENSE` and `NOTICE`.
