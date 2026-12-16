// The round trip, end to end: the driver runs on the stub (a run by hand,
// then a press), the stub host pushes the output and answers the press on
// the view's port, and the inspector in Chromium shows the corpus with the
// press's answer. Run it to check a new factory's or a new spec revision's
// chain: `bin/test --test-name-pattern=connectivity`.
//
// The press's state record names the viewer (the grant viewer:login, which
// an admin gives by hand); here, as on a factory that has not given it, the
// press's ctx has no viewer and the record and the answer say so.
//
// TODO(#3297): the driver half runs under `tehas plugin test` against
// tehas's fakes; on a factory, the same check is the view itself.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { stand } from "../sim/stub/state.ts";
import { type Browser, launch, withView } from "./browser.ts";
import { go } from "./ctx.ts";

let browser: Browser;
before(async () => {
  browser = await launch();
});
after(() => browser.close());

test("connectivity: view, plugin, tehas and back", async () => {
  stand.reset();
  go({ trigger: "once" });
  const result = go({ trigger: "press" }) as { kind: string; for: string };
  const text = stand.files.get("/out/corpus.json");
  assert.ok(text, "the driver wrote no /out/corpus.json");
  const plan = { output: { files: { "corpus.json": new TextDecoder().decode(text) } }, answer: { result } };
  await withView(browser, plan, async (view, errors) => {
    await view.waitForSelector(".corpus-table");
    const rows = await view.$$eval(".corpus-table tbody tr .entry-name", (ts) => ts.map((t) => t.textContent));
    assert.ok(rows.length >= 13, `the whole corpus is listed (${rows.length})`);
    await view.click(".inspect-button");
    await view.waitForSelector(".inspector-answer");
    assert.match((await view.textContent(".inspector-answer")) ?? "", /for not available: needs the grant viewer:login/);
    assert.match((await view.textContent(".inspector-answer")) ?? "", /rows agree with their rule table/);
    assert.deepEqual(errors, []);
  });
});
