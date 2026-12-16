---
description: How to make a tehas plugin from the example plugin, from the template to the release
chats: [plugin]
---

# Make a tehas plugin

How to make a tehas plugin from the example plugin, from an empty
repository to the signed list. Plugin spec v2 is the rule; this skill
points to its parts rather than repeating them.

## What a plugin may not do

- No network. A driver reaches only what tehas hands it, the `tehas`
  module: its `fs`, `git`, `model`, `run`, `wasm` and `log` parts, typed by
  `src/tehas.d.ts`, which is tehas's generated file, copied and never edited.
- No `node:` imports and no other packages in a driver. A view imports
  only its own files, the kit's Solid and verified libraries in
  `dist/vendor/` (spec part 3).
- No grant it cannot have. An admin gives `viewer:login`, by hand: turning a
  plugin on never does. The example works without it, and so should your
  plugin: a press has no viewer in its ctx until the admin has granted it.
- Nothing outside its grants. Every host call needs the grant that opens it
  (spec part 5), and a grant nothing uses is refused by `bin/validate`.
- No `eval`, no `new Function`, no minified code in `dist/` (spec part 3).

## The steps

1. **Start from the template.** On GitHub, "Use this template" on
   tehas-app/tehas-plugin-example, then clone the new repository.
2. **Name it.** `bin/new {name}`: a lowercase name of up to 12 letters and
   digits. It renames the package, the manifest, the views and the README,
   resets the changelog and the version, and keeps this skill.
3. **Pick the parts.** The template has a hello view, a timed run with a
   notes view, and two skills. Keep the ones you need. To remove a part,
   delete its files in `src/`, its entry in `tehas-plugin.json` (`views`,
   `skills`) and the grant it asked for in `asks`. To add one, copy the
   nearest part and rename it.
4. **Write a driver tehas can run.** The driver exports
   `run(ctx: string): string`: parse the ctx as JSON, answer JSON, and do
   it synchronously. Read `ctx.trigger` and treat a word you do not know as
   unknown. A press does not say which action it is, so do not read an
   action from the ctx. Tell a failed host call apart by the `tag` of its
   `payload`, never by its message. A skill opens with frontmatter
   (`description`, and `chats` to show it in a chat); tehas refuses one
   without.
5. **Ask for the least.** Each entry in `asks` must be used by a part, and
   each host call must be covered. Writing to `/out` needs no grant.
6. **Tests first.** Write the test in `tests/` before the code. Develop
   against the simulator: `bin/sim --scenario {name}`, with scenarios in
   `sim/scenarios/`. Its data is random test data, marked `test-`.
7. **Validate.** Run `bin/validate` until its last line is `ready`. It
   builds, tests, checks the manifest, the grants and the configuration,
   and names the file and field to fix when it is not ready.
8. **Release.** Commit `src/`, never `dist/`: the release workflow builds
   `dist/` from the tagged commit and attaches it as the release package
   (`bin/pack`, plugin standard §3a). A change that needs a minor or
   major version bump carries a `Release: minor` or `Release: major`
   trailer; anything else is a patch. On main, `bin/tag` (or the release
   workflow) tags the version, after `bin/validate` says `ready`.
9. **The signed list.** A plugin of ours is trusted through tehas's signed
   vetted list (spec part 4). Open a pull request to the list's repository
   that adds the plugin as `building`. Once it is reviewed and merged, the
   list's vetting workflow audits the pinned commit and signs the entry.
   Anyone else's plugin is approved by a person on each factory (spec
   part 3).
