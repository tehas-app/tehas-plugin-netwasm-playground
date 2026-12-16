// The simulator: bin/sim serves the real view for each scenario, and each
// scenario's status list is what it is meant to show; the stub's data is
// random, marked as test data, and repeatable from a seed.
//
// TODO(#3297): when tehas's fakes replace sim/stub/, these test the
// simulator on them.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import path from "node:path";
import { after, before, test } from "node:test";
import type { Plan } from "../sim/gate.ts";
import { root } from "../sim/root.ts";
import { load, play, SCENARIOS } from "../sim/scenario.ts";
import { type Browser, launch } from "./browser.ts";

let browser: Browser;
before(async () => {
  browser = await launch();
});
after(() => browser.close());

type InspectAnswer = { kind: string; for: string; rows: unknown[] };
type Report = { spec: string; rows: unknown[]; checksumOf: { at: string } };
/** The press's answer and the corpus report a plan holds. */
function parts(plan: Plan): { answer: InspectAnswer | null; report: Report | null } {
  const answer = plan.answer && "result" in plan.answer ? (plan.answer.result as InspectAnswer) : null;
  const text = "files" in plan.output ? plan.output.files["corpus.json"] : undefined;
  return { answer, report: text === undefined ? null : (JSON.parse(text) as Report) };
}

/** Starts bin/sim on a free port and gives its address and a stop. */
async function sim(scenario: string, seed: number) {
  const child = spawn(path.join(root, "bin", "sim"), ["--scenario", scenario, "--seed", String(seed), "--port", "0", "--no-watch", "--no-build"], {
    cwd: root,
  });
  let out = "";
  child.stdout.on("data", (d: Buffer) => (out += d.toString()));
  for (let i = 0; i < 100 && !/sim: (http\S+)/.test(out); i++) await new Promise((ok) => setTimeout(ok, 100));
  const url = /sim: (http\S+)/.exec(out)?.[1];
  if (!url) throw new Error(`bin/sim did not start: ${out}`);
  return {
    url,
    stop: async () => {
      child.kill("SIGTERM");
      await once(child, "exit");
    },
  };
}

test("the four scenarios ship", () => {
  assert.deepEqual(SCENARIOS, ["backend-down", "no-identity", "ok", "tehas-down"]);
});

for (const name of SCENARIOS) {
  test(`bin/sim serves scenario ${name} with its status list and the TEST DATA badge`, async () => {
    const s = await sim(name, 7);
    const page = await browser.newPage();
    try {
      await page.goto(s.url);
      assert.equal(await page.textContent(".sim-badge"), "TEST DATA");
      const view = await (await page.waitForSelector("#view")).contentFrame();
      assert.ok(view);
      const want = load(name).expect[0];
      if (want === "table") {
        await view.waitForSelector(".corpus-table tbody tr:nth-child(2)");
        const line = await view.textContent(".inspector-summary");
        assert.ok(line && /modules/.test(line), `${name}: summary reads ${line}`);
      } else {
        await view.waitForSelector(".inspector-empty");
        const line = await view.textContent(".inspector-empty");
        assert.ok(line && line.length > 8, `${name}: empty line reads ${line}`);
      }
    } finally {
      await page.close();
      await s.stop();
    }
  });
}

test("two plays give different values", async () => {
  const a = parts(await play(load("ok")));
  const b = parts(await play(load("ok")));
  assert.notEqual(a.answer?.for, b.answer?.for, "the login the answer is for comes from the stub's randomness");
  assert.notEqual(a.report?.checksumOf.at, b.report?.checksumOf.at, "and the stamp's time follows the stub's clock");
});

test("the same seed gives the same values", async () => {
  assert.deepEqual(parts(await play(load("ok"), 42)), parts(await play(load("ok"), 42)));
});

test("every stub value carries the test marker", async () => {
  for (const name of SCENARIOS) {
    const plan = await play(load(name), 3);
    if (!("files" in plan.output)) {
      assert.match(plan.output.error.text, /^test-error/);
      continue;
    }
    const p = parts(plan);
    assert.ok(p.report, name);
    assert.ok(p.report.checksumOf.at.startsWith("2000-"), `${name}: the stub's clock is in the year 2000`);
  }
  const g = parts(await play(load("ok"), 3)).answer;
  assert.ok(g);
  assert.match(g.for, /^test-user-[0-9a-f]{4}$/);
  const n = parts(await play(load("no-identity"), 3)).answer;
  assert.ok(n && n.for.startsWith("not available"), "without the grant the answer says what it needs");
});

for (const [route, page] of [["", "index.html"]] as const) {
  test(`the ${page} frame reaches nothing but its port: no fetch, no worker but blob:, no image`, async () => {
    const s = await sim("ok", 7);
    const tab = await browser.newPage();
    try {
      await tab.goto(`${s.url}${route}`);
      const view = await (await tab.waitForSelector("#view")).contentFrame();
      assert.ok(view);
      await view.waitForLoadState("load");
      // Each attempt would work in a frame with no policy: a CORS fetch of its
      // own server, a data: worker and a data: image. The policy turns each
      // into a violation the browser reports.
      const got = await view.evaluate(async (base) => {
        const seen = new Set<string>();
        document.addEventListener("securitypolicyviolation", (e) => seen.add(e.effectiveDirective));
        const fetched = await fetch(`${base}view/index.html`).then(
          () => "fetched",
          () => "refused",
        );
        let thrown: string | undefined;
        try {
          new Worker("data:text/javascript,postMessage(1)");
        } catch (e) {
          thrown = e instanceof Error ? e.name : String(e);
        }
        // A blob: worker is the one kind the policy allows. It is a classic
        // worker here: in this Chromium a blob: module worker fails in a
        // sandboxed frame even with no policy (reported to the H8 spike).
        const blob = await new Promise<unknown>((done) => {
          const w = new Worker(URL.createObjectURL(new Blob(["postMessage(42)"], { type: "text/javascript" })));
          w.onmessage = (e) => done(e.data);
          w.onerror = () => done("failed");
          setTimeout(() => done("timeout"), 2000);
        });
        const image = await new Promise<string>((done) => {
          const img = new Image();
          img.onload = () => done("loaded");
          img.onerror = () => done("refused");
          img.src = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
        });
        await new Promise((done) => setTimeout(done, 200));
        return { fetched, image, thrown, blob, violations: [...seen].sort() };
      }, s.url);
      assert.deepEqual(got, {
        fetched: "refused",
        image: "refused",
        thrown: undefined,
        blob: 42,
        violations: ["connect-src", "img-src", "worker-src"],
      });
    } finally {
      await tab.close();
      await s.stop();
    }
  });
}

test("the frame's policy names the stub's own address, never the request's Host header", async () => {
  const s = await sim("ok", 7);
  try {
    const url = new URL(`${s.url}view/index.html`);
    const res = await new Promise<http.IncomingMessage>((done, fail) => {
      const req = http.get({ host: url.hostname, port: url.port, path: url.pathname, headers: { host: "evil.example" } }, done);
      req.on("error", fail);
    });
    res.resume();
    const csp = String(res.headers["content-security-policy"] ?? "");
    assert.ok(csp.includes(`script-src http://127.0.0.1:${url.port} `), csp);
    assert.ok(!csp.includes("evil.example"), csp);
  } finally {
    await s.stop();
  }
});
