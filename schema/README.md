# schema/

A byte copy of tehas's manifest schema and its fixtures, from
tehas-factory at `737cc888e` (tehas-factory#3435):

- `manifest.schema.json` is `api/plugin-manifest.schema.json`.
- `fixtures/manifest/valid/` and `fixtures/manifest/invalid/` are
  `api/fixtures/manifest/valid/` and `invalid/`, with `cases.json`.

`factory.sha256` records each file's sha256. `tests/manifest.test.ts`
checks it, and checks that every valid fixture passes `bin/validate`'s
manifest checks and every invalid one fails at the field its
`cases.json` reason names. Do not edit these files. To
take a newer copy, copy the files again from tehas-factory, run
`(cd schema && find manifest.schema.json fixtures -type f | LC_ALL=C sort | xargs sha256sum > factory.sha256)`,
and name the commit here.

TODO(#3297, #3301): tehas plugin check reads the manifest once it ships,
and this folder goes.
