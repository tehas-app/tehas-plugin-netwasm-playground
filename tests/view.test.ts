// The inspector view in headless Chromium, in the stub host's sandboxed
// frame, on the host's port: the table, the loading and down states, the
// fallback, the detail pane, the in-frame wasm reader, and the press.
//
// TODO(#3297): may move to `tehas plugin test` if it grows a browser run.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { corpusFacts } from "#dist/driver/corpus.data.js";
import type { Plan } from "../sim/gate.ts";
import { root } from "../sim/root.ts";
import { type Browser, type Frame, launch, withView } from "./browser.ts";

let browser: Browser;
before(async () => {
  browser = await launch();
});
after(() => browser.close());

const factOf = (entry: string) => {
  const fact = corpusFacts.find((f) => f.entry === entry);
  if (!fact) throw new Error(`no fixture `);
  return fact;
};

const rowOf = (entry: string, verdict: "accept" | "refuse" = "accept") => {
  const fact = factOf(entry);
  return {
    entry,
    file: fact.file,
    bytes: fact.bytes,
    sha256: fact.sha256,
    verdict,
    reasons: verdict === "accept" ? [] : ["test: the rule fires"],
    expected: verdict,
    agrees: true,
    what: "test fixture",
    rule: "test rule",
    spec: "test spec",
  };
};

const abort = factOf("abort-only");
const report = {
  spec: "2.0.0-r14",
  totalBytes: 4096,
  totalBudgetBytes: 24 * 1048576,
  rows: [rowOf("playground"), rowOf("abort-only"), rowOf("wasi-not-null", "refuse")],
  embeds: abort.embed === null ? [] : [{ entry: "abort-only", base64: abort.embed }],
};
const plan: Plan = {
  output: { files: { "corpus.json": JSON.stringify(report) } },
  answer: { result: { kind: "inspect", for: "test-user-7f3a", rows: report.rows.map((r) => ({ entry: r.entry, verdict: r.verdict, agrees: true })) } },
};

const table = (view: Frame) => view.waitForSelector(".corpus-table");

test("the table lists every row with its verdict, over the host's port", async () => {
  await withView(browser, plan, async (view, errors) => {
    await table(view);
    assert.deepEqual(await view.$$eval(".corpus-table tbody tr .entry-name", (ts) => ts.map((t) => t.textContent)), [
      "playground",
      "abort-only",
      "wasi-not-null",
    ]);
    assert.deepEqual(await view.$$eval(".corpus-table tbody tr td:nth-child(3)", (ts) => ts.map((t) => t.textContent)), ["accept", "accept", "refuse"]);
    assert.equal(await view.textContent(".inspector-summary"), "3 modules, 4.0 KiB of a 24.00 MiB corpus budget · spec 2.0.0-r14");
    assert.deepEqual(errors, []);
  });
});

test("the loading state while the host's output is on its way", async () => {
  await withView(browser, { ...plan, delayMs: 1500 }, async (view) => {
    await view.waitForSelector(".inspector-empty");
    assert.match((await view.textContent(".inspector-empty")) ?? "", /waiting for the host/);
  });
});

test("the down state names the host's reason", async () => {
  await withView(browser, { output: { error: { code: "down", text: "test-error: the plugin is not running" } } }, async (view) => {
    await view.waitForSelector(".inspector-empty");
    assert.match((await view.textContent(".inspector-empty")) ?? "", /down: test-error: the plugin is not running/);
  });
});

test("a row opens its detail: the rule, the reasons, and the bytes parsed in the frame", async () => {
  await withView(browser, plan, async (view) => {
    await table(view);
    await view.click(".corpus-table tbody tr:nth-child(3)");
    assert.equal(await view.textContent(".detail h2"), "wasi-not-null");
    assert.match((await view.textContent(".detail-rule")) ?? "", /test rule/);
    assert.match((await view.textContent(".detail-spec")) ?? "", /test spec/);
    assert.deepEqual(await view.$$eval(".detail-reasons li", (lis) => lis.map((l) => l.textContent)), ["test: the rule fires"]);
    // The accepted module ships its bytes: the frame parses them itself.
    await view.click(".corpus-table tbody tr:nth-child(2)");
    assert.match((await view.textContent(".facts dd")) ?? "", /core, 7 sections, 1 imports, 3 exports/);
    assert.deepEqual(await view.textContent(".facts-list"), "env.abort:func");
  });
});

test("a row without bytes says so, with the sha prefix", async () => {
  await withView(browser, plan, async (view) => {
    await table(view);
    await view.click(".corpus-table tbody tr:nth-child(1)");
    assert.match((await view.textContent(".facts-none")) ?? "", /bytes stay at the build/);
    assert.match((await view.textContent(".facts-none")) ?? "", new RegExp(`sha256 ${factOf("playground").sha256.slice(0, 12)}`));
  });
});

test("the press reads the corpus aloud: the answer line counts the agreements", async () => {
  await withView(browser, plan, async (view) => {
    await table(view);
    await view.click(".inspect-button");
    await view.waitForSelector(".inspector-answer");
    assert.equal(await view.textContent(".inspector-answer"), "the driver read the corpus aloud for test-user-7f3a: 3/3 rows agree with their rule table");
  });
});

test("the frame parses the shipped bytes, not a faked number: the shared-memory shape is seen as shared", async () => {
  const shared = factOf("shared-memory");
  assert.ok(shared.embed, "the shared fixture is small enough to ship");
  const withShared: Plan = {
    output: {
      files: {
        "corpus.json": JSON.stringify({
          ...report,
          rows: [...report.rows, rowOf("shared-memory", "refuse")],
          embeds: [...report.embeds, { entry: "shared-memory", base64: shared.embed }],
        }),
      },
    },
  };
  if (plan.answer !== undefined) withShared.answer = plan.answer;
  await withView(browser, withShared, async (view) => {
    await table(view);
    await view.click(".corpus-table tbody tr:nth-child(4)");
    assert.equal(await view.textContent(".facts dd:nth-last-of-type(2)"), "yes — refused shape");
  });
});

test("the built view files are the ones served", async () => {
  for (const f of ["index.html", "inspector.js", "inspector.model.js", "inspector.render.js", "source.js", "inspector.css"]) {
    assert.ok(fs.existsSync(path.join(root, "dist", "view", f)), f);
  }
});
