// The stylesheet parses in Chromium, and every colour token has a light and
// a dark value.

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { root } from "../sim/root.ts";
import { launch } from "./browser.ts";

test("inspector.css parses and defines each token for light and dark", async () => {
  const css = await fs.readFile(path.join(root, "dist", "view", "inspector.css"), "utf8");
  const browser = await launch();
  try {
    const page = await browser.newPage();
    const parsed = await page.evaluate((text: string) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(text);
      const tokens = (rule: CSSStyleRule) => [...rule.style].filter((p) => p.startsWith("--")).sort();
      const rules = [...sheet.cssRules];
      const light = rules.find((r) => r instanceof CSSStyleRule && r.selectorText === ":root");
      const dark = rules.find((r) => r instanceof CSSMediaRule && r.conditionText.includes("prefers-color-scheme: dark"));
      const darkRoot = dark instanceof CSSMediaRule && [...dark.cssRules].find((r) => r instanceof CSSStyleRule && r.selectorText === ":root");
      return {
        count: rules.length,
        light: light instanceof CSSStyleRule ? tokens(light) : null,
        dark: darkRoot instanceof CSSStyleRule ? tokens(darkRoot) : null,
      };
    }, css);
    // A rule the parser drops would make the counts differ.
    const blocks = css.replace(/\/\*[\s\S]*?\*\//g, "").match(/^[^\s}][^{]*\{/gm) ?? [];
    assert.equal(parsed.count, blocks.length, "a top-level rule did not parse");
    assert.ok(parsed.light?.length, "no tokens on :root");
    assert.deepEqual(parsed.dark, parsed.light, "the dark :root defines a different set of tokens");
    const used = new Set([...css.matchAll(/var\((--[a-z-]+)\)/g)].map((m) => m[1] ?? ""));
    for (const t of used) assert.ok(parsed.light?.includes(t), `${t} is used but not defined`);
  } finally {
    await browser.close();
  }
});
