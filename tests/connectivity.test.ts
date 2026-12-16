// The round trip, end to end: the driver runs on the stub (a run by hand,
// then a press of "hello"), the stub host pushes the output and answers the
// press on the view's port, and the view in Chromium shows each hop. Run it
// to check a new factory's or a new spec revision's chain:
// `bin/test --test-name-pattern=connectivity`.
//
// Hop 3 needs the grant viewer:login, which an admin
// gives by hand. Here, as on a factory that has not given it, the press's
// ctx has no viewer and the hop says "not available".
//
// TODO(#3297): the driver half runs under `tehas plugin test` against
// tehas's fakes; on a factory, the same check is the view itself.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { stand } from "../sim/stub/state.ts";
import { type Browser, hopLines, launch, withView } from "./browser.ts";
import { go } from "./ctx.ts";

let browser: Browser;
before(async () => {
  browser = await launch();
});
after(() => browser.close());

test("connectivity: view, plugin, tehas and back", async () => {
  stand.reset();
  go({ trigger: "once" });
  const result = go({ trigger: "press" });
  const text = stand.files.get("/out/hello.json");
  assert.ok(text, "the driver wrote no /out/hello.json");
  const plan = { output: { files: { "hello.json": new TextDecoder().decode(text) } }, answer: { result } };
  await withView(browser, plan, async (view, errors) => {
    await view.waitForSelector('.hop:nth-child(4)[data-state="ok"]');
    assert.equal(await view.textContent(".hello-message"), "Hello, world");
    assert.deepEqual(await hopLines(view), [
      ["ok", "1. The view loads ok"],
      ["ok", "2. The view reaches the plugin ok"],
      ["unavailable", "3. The plugin reaches tehas for the login not available: needs the grant viewer:login, which an admin gives by hand"],
      ["ok", "4. The plugin answers ok"],
    ]);
    assert.deepEqual(errors, []);
  });
});
