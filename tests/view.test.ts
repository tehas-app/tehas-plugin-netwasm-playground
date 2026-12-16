// The views in headless Chromium, in the stub host's sandboxed frame, on the
// host's port: the message, the loading state, the fallback, each hop's
// failure, and the notes.
//
// TODO(#3297): may move to `tehas plugin test` if it grows a browser run.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Plan } from "../sim/gate.ts";
import { type Browser, type Frame, hopLines, launch, withView } from "./browser.ts";

let browser: Browser;
before(async () => {
  browser = await launch();
});
after(() => browser.close());

const headline = (view: Frame) => view.textContent(".hello-message");
const greeting = (login: string) => ({ message: `Hello, ${login}`, at: "2000-03-04T05:06:07.000Z", login: { state: "ok", login } });
const plain = JSON.stringify({ message: "Hello, world", at: "2000-03-04T05:06:07.000Z", login: { state: "unavailable", why: "test-why" } });
const ok: Plan = { output: { files: { "hello.json": plain } }, answer: { result: greeting("test-user-7f3a") } };
const notes = JSON.stringify([
  { id: "nota-0a1b2c", day: "2000-03-04", title: "Sia hereditage instruction", text: "Origine quotidian conferentias ma pan." },
  { id: "nota-3d4e5f", day: "2000-03-03", title: "Le toto regno", text: "Nos e servi secundarimente." },
]);
const settled = (view: Frame) => view.waitForSelector(".hop:nth-child(4):not([data-state='waiting'])");

test("the message, with every hop ok, over the host's port", async () => {
  await withView(browser, ok, async (view, errors) => {
    await settled(view);
    assert.equal(await headline(view), "Hello, test-user-7f3a");
    assert.deepEqual(
      (await hopLines(view)).map(([s]) => s),
      ["ok", "ok", "ok", "ok"],
    );
    assert.deepEqual(errors, []);
  });
});

test("the loading state while the host's output is on its way", async () => {
  await withView(browser, { ...ok, delayMs: 1500 }, async (view) => {
    await view.waitForSelector('.hop[data-state="waiting"]');
    assert.equal(await headline(view), "Loading the greeting.");
    assert.deepEqual(
      (await hopLines(view)).map(([s]) => s),
      ["ok", "waiting", "waiting", "waiting"],
    );
  });
});

test("the fallback when the host cannot reach the plugin", async () => {
  await withView(browser, { output: { error: { code: "down", text: "test-error: the plugin is not running" } } }, async (view) => {
    await view.waitForSelector('.hop[data-state="failed"]');
    assert.equal(await headline(view), "No greeting from the plugin.");
    assert.deepEqual(await hopLines(view), [
      ["ok", "1. The view loads ok"],
      ["failed", "2. The view reaches the plugin failed: down: test-error: the plugin is not running"],
      ["skipped", "3. The plugin reaches tehas for the login not reached"],
      ["skipped", "4. The plugin answers not reached"],
    ]);
  });
});

test("a refused press fails the last hop with the host's reason", async () => {
  await withView(browser, { ...ok, answer: { error: { code: "busy", text: "test-error: a press is in flight" } } }, async (view) => {
    await settled(view);
    assert.equal(await headline(view), "Hello, world");
    assert.deepEqual((await hopLines(view)).slice(2), [
      ["skipped", "3. The plugin reaches tehas for the login not reached"],
      ["failed", "4. The plugin answers failed: busy: test-error: a press is in flight"],
    ]);
  });
});

test("the first hop fails when the view's script does not run", async () => {
  await withView(browser, { ...ok, blockScript: true }, async (view) => {
    await view.waitForLoadState("networkidle");
    assert.equal(await headline(view), "The view did not load.");
    assert.deepEqual((await hopLines(view))[0], ["failed", "1. The view loads failed: its script did not run"]);
  });
});

test("the host page carries the TEST DATA badge", async () => {
  await withView(browser, ok, async (_view, _errors, page) => {
    assert.equal(await page.textContent(".sim-badge"), "TEST DATA");
  });
});

test("the notes view lists the notes, newest first", async () => {
  await withView(
    browser,
    { output: { files: { "notes.json": notes } } },
    async (view, errors) => {
      await view.waitForSelector(".nota");
      assert.equal(await view.textContent(".notes-status"), "2 notes, newest first.");
      assert.deepEqual(await view.$$eval(".nota-title", (h) => h.map((x) => x.textContent)), ["Sia hereditage instruction", "Le toto regno"]);
      assert.deepEqual(errors, []);
    },
    "notes",
  );
});

test("the notes view says so while loading, with no notes yet, and when it fails", async () => {
  await withView(
    browser,
    { output: { files: { "notes.json": notes } }, delayMs: 1500 },
    async (view) => {
      await view.waitForSelector(".notes-status:text('Loading the notes.')");
    },
    "notes",
  );
  await withView(
    browser,
    { output: { files: {} } },
    async (view) => {
      await view.waitForSelector(".notes-status:text('No notes yet: the timed run has not run.')");
    },
    "notes",
  );
  await withView(
    browser,
    { output: { error: { code: "down", text: "test-error" } } },
    async (view) => {
      await view.waitForSelector(".notes-status:text('No notes: down: test-error.')");
    },
    "notes",
  );
});

test("an output with no run yet, after the host's context message, reads as no notes yet", async () => {
  await withView(
    browser,
    { output: { files: {}, run: null } },
    async (view, errors) => {
      await view.waitForSelector(".notes-status:text('No notes yet: the timed run has not run.')");
      assert.deepEqual(errors, []);
    },
    "notes",
  );
});
