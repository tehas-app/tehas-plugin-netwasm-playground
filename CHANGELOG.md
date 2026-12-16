# Changelog

## Unreleased

- Ported to the 2.1 plugin API that tehas v2.1.0-beta.3 froze. The manifest
  says `2.0.0-r14`. `src/tehas.d.ts` is tehas's generated file, copied and
  never edited, and the driver's `lib` gains `esnext.disposable`. The
  driver is `run(ctx: string): string`: the ctx comes in as JSON, the
  answer goes out as JSON, and an unknown trigger reads as unknown. It no
  longer reads an action from the ctx, which has none. Host calls follow
  the generated shapes (`log.log`, `Module.call` with a `Float64Array`),
  and a failed call is told apart by the `tag` of its `payload`. The stub
  and its tests follow the same shapes, with the calls the world lacks
  (`issue.advisory`, `markdown.pages`, `git.patch`, model tools) gone.
- Both skills open with frontmatter, which tehas now requires, and
  `bin/validate` refuses a skill without it, a body that could read as
  HTML, a setext heading, a link reference definition, and skills over
  8192 bytes in all. The make-a-plugin skill and the docs say that
  `viewer:login` is admin-only and that a press names no action.
- The view takes the host's `context` message, allows an output with no run
  yet, and reads the output's files by name relative to the run's out
  folder (`hello.json`), as the output schema says.
- The repository follows tehas-standard v3, the line: `.tehas/tehas.toml`
  says `version = "v3"`, and each run of the architecture test resolves
  the line's latest stamp. `tehas.toml` and `architecture.toml` moved to
  `.tehas/`; `scripts/architecture.py` and its test are the stamp's, with
  their sha256 in `.tehas/tehas.toml`, so `scripts/architecture.py.sha256`
  and the CI step that fetched it are gone. The checks v3 requires are in
  `.tehas/architecture.toml`, each under its v3 rule (R11 to R14).
  `bin/validate` accepts v3 or a minor of it only.
- Release packages (tehas-standard v3, plugin standard §3a). `dist/` is
  no longer committed: it is in `.gitignore`, and `bin/validate` and
  check.yml refuse a tracked `dist/`. `bin/pack <version>` packs the
  manifest, `dist/`, the named skill files and the index
  `tehas-package.sha256` into `build/release/<name>-<version>.plugin.tgz`,
  reproducibly (ustar, sorted, times and owners 0, gzip with no name), and
  `bin/pack --check <file>` checks one against the standard's archive
  rules and this tree's manifest. `bin/validate` packs one on every run.
  release.yml, after tagging, builds `dist/` fresh from the tagged
  commit, packs it, attests its provenance (public repositories; GitHub
  attests a private repository's artifacts only on Enterprise Cloud) and
  attaches it to the tag's release with `scripts/release.mjs`, which never
  replaces a package already there.
- `bin/build` vets `dist/` closer to the spec. A view's imports from
  `solid-js` and `@solidjs/web` must each name an export of the kit's Solid
  (its exports plus the 14 compiled-JSX helpers); a namespace or
  `export *` import is refused. A view holds only `.js`, `.html` and `.css`
  (and `wasm/*.wasm`): images, fonts and `.json` wait for the plugins lead's
  ruling. A hand-written `.jsx` in `src/view/` is compiled as a `.tsx` is.
  Any other file in `src/view/` is copied to `dist/view/`, so it is
  refused, not dropped; a link or a folder in `src/view/` is refused, and so
  is a link anywhere in `dist/`. `dist/view/` is capped at 512 KiB (its `wasm/`
  aside), `dist/view/wasm/` at 16 MiB and `dist/vendor/` at 8 MiB.
- The score module targets `wasm32-unknown-unknown`, as spec v2 part 1.1
  asks of our own modules, not `wasm32-wasip1`. `dist/wasm/score.wasm` is
  rebuilt; it imports nothing and keeps its name section.
- Plugin spec v2, revision 11.1: the manifest says `"spec": "2.0.0-r11"`,
  so `bin/tag` names that revision. Revision 11 has the same ordinary-plugin
  interface as revision 10, whose floating surfaces the entries above follow.
- The stub's `live:` inputs follow the floating spec's part 5.5. A name
  outside `status`, `running`, `analytics` and `plugins` is refused, a
  granted name with nothing behind it throws exactly
  `no input: /live/<name>.json`, a run reads each name at most 10 times,
  and `fs.list("/live")` lists only the granted names.
- A clock run's `ctx` carries `ctx.clock` (`word`, `due`, `local`, `zone`,
  `missed`), typed in `src/driver/identity.ts` as the floating spec's part
  1.6 gives it. The simulator's clock runs pass one of random test data, in
  the year 2000 and one of three zones, and follow summer time as core
  does: a time in the skipped hour runs at the first minute after the gap,
  and one in the repeated hour runs the first time. The nota's day is the
  host's local day, from `ctx.clock.local`, so missed dues still add one
  note.
- `bin/validate` reads `every:`, `clock:` and `live:` by the floating spec's
  grammar (parts 1.6 and 5.5), from one module, `scripts/grants.ts`.
  `every:` runs from 1m to 720h in its largest whole unit (`every:60m` names
  `every:1h`, bare `every:6` names `every:6h`), with a 1h floor for a plugin
  with a model grant. `clock:` takes `daily` or `mon` to `sun` and forward
  ranges, 24-hour times, at most 4 words and 24 times a day. A plugin holds
  one schedule kind and one `every:`. `live:` is one of `status`, `running`,
  `analytics` and `plugins`, and a driver read of another name is refused.
- `bin/validate` reads the manifest with tehas's own schema,
  `api/plugin-manifest.schema.json` from tehas-factory at `737cc888e`
  (tehas-factory#3435). `schema/` holds a byte copy of it and of its fixtures, and
  `schema/factory.sha256` records each file's sha256, which the tests check.
  Every valid fixture passes and every invalid one fails. The schema
  checker takes the keywords that schema uses: `allOf`, `anyOf`, `not`,
  `if`/`then`/`else`, `dependentSchemas`, `maxProperties` and `contains`.
- The grant words move out of the schema into `scripts/grant.ts`, which
  holds the same names and refusals as tehas's `grant.rs`. Bare `model` is
  now an unknown grant. `files`, `cycles`, `tool:<id>`, `hook:<when>:<event>`
  and the host's other words are known; one no part uses is still refused.
  A hook needs its `hook:` ask, as tehas requires.
- tehas's rules that its schema leaves open are checked too: each part asked
  by name, no view or skill twice, and no entry shared by two views. As in
  tehas, a part is paired with its ask only when its own shape holds, and a
  skill's id is the folder that holds its `.md` file. An action's `args` is
  held to tehas's `params.rs` rules (`scripts/params.ts`): type object at the
  top, closed keywords only, `maxLength` on a string and `maxItems` on a list.
  A label, an action's label, a library's version and `solid` are one line
  with no control character. The names of `wasm`, `view_wasm`, `vendor` and
  `origins` entries are a lowercase letter, then a-z, 0-9 and -. A path has
  no `.` part and is at most 255 bytes, and a vendored file's path has no
  `.` or `..` part. `plugin` and `timeout` written as `2.0` or `6e1` are not
  whole numbers.
- A field named after an `Object.prototype` key, such as `constructor`, is
  refused as an unknown field, as tehas refuses it.
- The kind rule names the field in tehas's words, as
  `asks: http: only an adapter reaches the network`, not the schema's whole
  description.
- Where the template reads a field more narrowly than tehas, it is a check of
  its own after the schema: a view's `.html` entry, `skills/<id>/SKILL.md`,
  the driver's and hooks' `dist/driver/*.js`, `solid` as `2.x.y`, the vendor
  upstream forms, a text `recipe`, and the `model:` and `feed:` forms.
  `every:`, `clock:` and `live:` are read by the floating spec's grammar
  above, once tehas's own vocabulary knows the word, so a `clock:` word
  with a list of times is refused while tehas's `grant.rs` refuses the
  comma. The schema's looser bounds are taken as they are: `timeout` from
  1 second, and an action's `args` is optional.
- The README and AGENTS.md follow plugin spec v2, revision 11.1
  (tehas-factory `v2.1` at 0bc317913). The README says the factory's
  reader accepts this manifest (tehas-factory#3435), what is still missing
  before a plugin runs, and that `viewer:login` is the admin's to give. A view's module runs in a classic `blob:` worker.
- A skill's frontmatter holds `description` and `chats` only, as the
  floating spec's 2.3 gives it. `bin/validate` refuses `entry` and a chat
  id other than `obeya`, `wizard`, `assistant` or `plugin`.
- The stub's `render.wikiPages` is `markdown.pages`, the name core exports
  (tehas-factory#3413, decision 88). It takes the host's caps and reasons
  from `wiki-render`'s `pages.rs`: an empty layout is refused, page sizes
  are by index, and the 8 MiB total counts the layout and every field, with
  a verified page counting its word.
- `check.yml` and `release.yml` run on the org's own runners
  (`[self-hosted, tehas]`). Hosted minutes on a private repository are billed,
  and with the payment failed no job started (tehas-app/tehas-docs#63). The
  runner image carries Chromium's libraries, so Playwright installs only the
  shell. shellcheck comes from its v0.11.0 release, checked by sha256.
  `release.yml` installs the Rust of each `src/wasm/*/` and shellcheck too,
  because `bin/tag` runs `bin/validate`.
- `bin/build` checks every part of `dist/` except the verified `dist/vendor/`
  and `dist/wasm/`, so a shim or a `run.module` entry meets the driver's
  rules: imports of `tehas` or its own `dist/` files outside `view/`, no
  `eval`, `Function(`, `require(` or computed import, no line over 1,000
  characters. It reads imports from the syntax tree, takes only plain-path
  relative specifiers, and lets a run part import its verified
  `dist/vendor/` libraries. A part holds only known files (`.js` for a run
  part; `.js`, `.html`, `.css`, `.json`, images and `wasm/*.wasm` for the
  view), and a file or a link at the top of `dist/` is refused.
  `bin/validate`'s grant fit reads every run part, not only `dist/driver/`. AGENTS.md
  and `scripts/build.mjs` name the spec's one bundling allowance (floorplan's
  builder aliasing `node:*`, floating spec part 5).
- The stub serves the `history` grant's raw sources read-only at
  `/history/<name>` from `stand.historyFiles` (from the wiki port).
  `bin/validate` refuses a `/history` read without `history`.
  `stand.newRun()` says that `modelCalls` counts across runs.
- The manifest takes `hooks` (`[{at, entry}]`, `at` as
  `hook:<before|after>:<event>`, `entry` a module in `dist/driver/`), and
  `bin/validate` checks that each hook's module exists. A vendored library's
  `upstream` is `npm:<name>@<version>` or
  `git:github.com/<owner>/<repo>@<full commit>`, as spec part 3 gives it.
  The schema used to want a URL, which vetting refuses.
- The stub answers `fs.remove` (one written file: `/out` always, `/state`
  with `keep`; inputs are read-only) and `git.isAncestor`, and
  `src/tehas.d.ts` declares them. The porting guide says which third-party
  files are verified vendor bytes and which are the plugin's own code.
- The stub answers `render.wikiPages(layout, pages)`, core's wiki renderer
  as proposed in tehas-factory#3413: a batch under its caps, a plain escaped
  page, or a test's stand-in through `stand.renderPage`.
- The stub answers `run.module` (a `dist/` entry's `main(argv, env)` gives
  `{stdout, code}`), `git.status` and `git.files`, and `model.chat` takes
  `tools` and `toolChoice` and passes back `toolCalls`: stand-ins until
  tehas-factory#3297, for floorplan. run.module refuses a link out of
  `dist/`, and a refusal inside the module surfaces rather than becoming
  code 1. Node 22.12 and up.
- AGENTS.md's WebAssembly appendix says what holds for any module, with the
  example's `score` in an example-only block. bin/new strips those from
  AGENTS.md too, and `bin/validate` refuses an example-only block in any
  other plugin.
- The `issue:draft` grant: a run leaves a draft at `/out/_tehas/draft.json`,
  which the host files as the pressing person after a confirm (floating
  6.3). The stub refuses a draft without the grant, or from a `clock` or
  `once` run, and the simulator tells the stub each run's trigger.
- `bin/build`, `bin/validate` and `check.yml` handle every crate in
  `src/wasm/<name>/`, each with the Rust and target its
  `rust-toolchain.toml` pins, built offline (`--offline --locked`, vendored
  crates) into `dist/wasm/<name>.wasm`, not only the example's `score`. The
  `rs-escape` check reads a crate's own `src/`, so a crate's `vendor/`
  stays out of it. The stub's `wasm.load` hands back the module's `memory`
  for the byte route.
- The view's channel has `close()`, which lets go of the window listener,
  the timer and the port, and fails a press in flight. Both views call it on
  unmount. The simulator's frame policy names its own address, never the
  request's Host header.
- The stub answers `git.head`, `git.defaultBranch`, `git.tree`, `git.blob`,
  `git.show`, `git.diff` and `git.patch` from `stand.repo`, with `product`
  or `history`, in shapes that stand in until tehas-factory#3297. `fs.*` on
  `/product` and `git.*` see one narrow view: the spec's left-out paths
  (`.env`, keys, credentials, `.git/`) and `stand.repo.leftOut` are gone
  from every answer, at every commit.
- The stub answers `model.chat` (replies in order, tokens against
  `model:<n>`, a spent budget fails the call) and `issue.advisory` (public
  facts, once per package and advisory, a daily cap), in shapes that stand
  in until tehas-factory#3297. `issue:advisory` is a grant word with its
  rule. It is a security grant: the owner's yes goes in the plugin's PR.
  `model:<n>` needs n of 1 or more. AGENTS.md points at the template's
  make-a-plugin skill, which a port doesn't copy.
- A skill may lead with frontmatter (`description`, `chats`, `entry`;
  tehas-factory#3371). `bin/validate` checks each key, refuses any other,
  and wants the `# ` title right after the block.
- The stub reads `/product` read-only with `product` or `history`, answers
  `fs.list`, `fs.stat` and `git.log` (shapes that stand in until
  tehas-factory#3297), and `src/tehas.d.ts` declares them.
- `bin/validate` refuses the example's AGENTS.md opening in any other
  plugin, and the porting guide says a port writes its own.
- README and the porting guide say a template-built plugin is not
  installable on a 2.1 host until the manifest reader reads version 2.
- `scripts/validate.ts` and `bin/build`'s checks read every file under
  `dist/driver/` (and `dist/view/`), subfolders included. A link is refused
  and never followed, and a file that isn't `.js` under `dist/driver/` is
  refused, so no driver module escapes the grant, eval or import checks.
- The stub says which of three an input read is: `not granted` (the
  manifest, or `stand.asks`, lacks its grant), `no input` (granted, nothing
  behind it) or the input, so a test can't pass against nothing.
- The `live:<name>` input grant, read-only at `/live/<name>.json`, checked per
  name like `feed:<name>` (the inputs of tehas-factory#3309).
- `tests/golden/` holds fixtures kept byte for byte, such as a 1.x port's
  view files. Biome neither formats, lints nor rewrites them. A plugin's own
  `src/` stays checked, and an `!important` there is an error unless a
  `biome-ignore` with a reason sits above it.
- `bin/validate` refuses an `architecture.toml` glob that matches no file,
  read with `architecture.py`'s own matcher, so a check copied from another
  plugin can't hold by checking nothing.
- The `feed:<name>` input grant: the schema knows it, `bin/validate` refuses
  one the driver never reads and a `/feed/` read with no grant, and the stub
  serves `/feed/<name>.json` read-only (the path proposed in
  tehas-factory#3372).
- Plugin spec v2, revision 8: the manifest says `"spec": "2.0.0-r8"`, and
  the simulator serves every view response under the frame's policy
  (`default-src 'none'`, `connect-src 'none'`, `worker-src blob:`), with
  tests that a fetch, a worker and an image are each refused. `scripts/architecture.py` is tehas-standard's canonical copy, and
  `bin/validate` and `check.yml` check its sha256.
- The example plugin under plugin spec v2: a hello view that
  checks each hop of the round trip, a timed "nota del die" with its notes
  view, two skills, the simulator with its stub, the tests, and the
  utilities in `bin/`.
