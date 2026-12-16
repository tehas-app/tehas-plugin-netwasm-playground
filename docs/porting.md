# Porting a 1.x plugin

Kind: how-to

**Not installable yet.** A port says
`"plugin": 2` and `"spec"`. The tehas of v2.1.0-beta.3 reads manifest
version 2, and `tehas plugin check` accepts a port that follows this
repository, bar the one refusal that its release has no operator to vet
`dist/`. Nothing runs a plugin yet. Until then, develop and test on
`bin/sim` and the Node tests, and don't install the plugin on a factory.
Two things differ from a 1.x plugin's habits: each skill file opens with
frontmatter (`description`, and `chats`), and the grant `viewer:login` is
an admin's to give by hand.

A 1.x plugin is a Docker image with a Node driver. Under plugin spec v2 it
is files: `src/` that people read and `dist/` that tehas vets and runs. Port
it by diffing it against this repository.

1. Add this repository as a remote and diff the layouts:

   ```
   git remote add example https://github.com/tehas-app/tehas-plugin-example.git
   git fetch example --tags
   git diff --stat example/main -- . ':!src' ':!dist'
   ```

   Take what this repository has and yours lacks: `.tehas/`, `bin/`,
   `scripts/`, `sim/`, `schema/`, the tsconfigs, `package.json`'s pins and
   the workflows, and `AGENTS.md`. Write your plugin's own opening in
   `AGENTS.md` between its `<!-- opening -->` markers, as `bin/new` does:
   that is part of the port, not a gate edit, and `bin/validate` refuses
   the example's opening in any other plugin. Remove the
   `<!-- example-only -->` blocks from `README.md` and `AGENTS.md` too. Take `scripts/architecture.py` and its test
   unchanged; `.tehas/tehas.toml` pins their sha256. Take `.tehas/architecture.toml` too, and name your own files in its
   checks (`model-pure` lists the pure cores by name); `bin/validate`
   refuses a glob that matches no file.
   Keep the 1.x files a test compares against in `tests/golden/`, byte for
   byte: Biome skips that folder. Code you port into `src/` is yours and is
   formatted and linted.
   An input (`feed:<name>`, `live:<name>`) reads as one of three in the stub:
   `not granted`, `no input` (granted, with nothing behind it), or the
   input. Test all three. At least one test runs with no `stand.asks`, so
   the manifest's own grants are the ones exercised; `bin/validate` also
   checks every literal input path against the manifest. A `live:` name is
   one of `status`, `running`, `analytics` and `plugins`, and a run reads
   each at most 10 times (the 11th is `spent`). Its value can change between
   two reads of one run, so no golden may come from a live read. An `!important` is an error (`noImportantStyles`):
   where 1.x needs one, put `/* biome-ignore lint/complexity/noImportantStyles:
   <reason> */` on the line directly above that declaration. Above the
   selector it doesn't apply.
2. Move the code. `driver/main.mjs` goes to `src/driver/main.ts`, exporting
   `run(ctx: string): string`: the ctx comes in as JSON text and the answer
   goes out as JSON text, synchronously. Each `node:` import becomes a `tehas` call (spec part 5):
   `fs` reads and writes become `fs.read` and `fs.write`, `git` commands
   become `git.*`, the model socket becomes `model.chat`, `createHash`
   becomes `crypto.subtle.digest`. `process.argv`, `process.env` and the exit
   code go: the run gets `ctx` and returns or throws.
   A WebAssembly part is a crate of its own in `src/wasm/<name>/`, with its
   own `rust-toolchain.toml` (the channel and `targets = ["<target>"]` on
   one line), `Cargo.lock`, and its crates vendored in its `vendor/`:
   `bin/build` builds it offline with exactly that Rust, so no other
   toolchain on the machine can change its bytes.
   Third-party code goes one of two ways (spec part 3). Bytes kept exactly
   as upstream published them go in `dist/vendor/<lib>/`, listed under
   `vendor` with `upstream` as `npm:<name>@<version>` or
   `git:github.com/<owner>/<repo>@<full commit>` and each file's sha256,
   which must match upstream's. Vetting checks those bytes and doesn't
   read them. A file you rewrote or patched, even one line, is your own
   code: it isn't listed under `vendor`, and it meets every rule your own
   code meets (ES modules, no `eval` or `new Function`, no line over 1,000
   characters). Keep `.tehas/architecture.toml`'s checks over it, and record the
   patch beside it.
3. Move the view. `view/` goes to `src/view/`. A page keeps its own code;
   a Solid view is JSX in `.tsx` against the kit's Solid (spec part 6).
4. Rewrite the manifest, `tehas-plugin.json`, at `"plugin": 2` with
   `"spec": "2.0.0-r14"`: `build` goes, and `driver`, `runtime` and
   `views[].entry` point into `dist/`. Keep only the grants a part uses.
   What 1.x (and an early 2.0.0 draft) wrote that the schema refuses:
   - `kind: "batch"` goes. A plain plugin leaves `kind` out (it is
     `"plugin"`); `"batch"` is no value of it;
   - `license` goes (not specified yet);
   - `grants` is `asks`: a missing `asks` and an unknown `grants` are one
     mistake, refused twice;
   - `view: {...}` is `views: [{id, entry, open}]`, each asked as
     `view:<id>`;
   - a skill is a path, `skills/<id>/SKILL.md`; its `about` and `chats`
     go in that file's frontmatter (`description` and `chats`;
     tehas-factory#3371). `chats` lists `obeya`, `wizard`, `assistant` or
     `plugin`. `entry` goes.
5. Delete the `Dockerfile` and the `node:test` tests. Write the tests in
   `tests/` on the stub, and a scenario in `sim/scenarios/` for each hop
   your plugin has.
6. Run `bin/validate` until it says `ready`, and commit `src/`. `dist/` is
   never committed: the release workflow builds and packs it (README,
   Releases).
7. Open the port's pull request. Every port is a full review; a grant of
   `model`, `git` or a new surface also gets an adversarial pass.
