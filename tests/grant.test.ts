// The grant vocabulary: the same names and the same refusals as the host's
// grant module (tehas-factory console/core/src/plugin/grant.rs). The cases
// are that module's tests, case for case, so the two lists stay one.
//
// TODO(#3297): tehas plugin check owns the vocabulary once it ships.

import assert from "node:assert/strict";
import { test } from "node:test";
import { grantRefusal, PLAIN, VALUE_MAX } from "../scripts/grant.ts";

const ok = (word: string) => assert.equal(grantRefusal(word), null, word);
const refused = (word: string): string => {
  const why = grantRefusal(word);
  assert.notEqual(why, null, `${word} was accepted`);
  return why ?? "";
};

test("every name of the list is a grant", () => {
  for (const word of PLAIN) ok(word);
  for (const word of [
    "model:2000",
    "action:refresh",
    "tool:find",
    "view:energy",
    "skill:grill",
    "feed:mesh",
    "feed:host",
    "live:cycles",
    "every:1m",
    "clock:daily@06:00",
    "clock:mon-fri@06:00",
    "hook:after:change.offered",
    "hook:before:change.offered",
    "phase:review",
    "answer:review",
    "device:camera",
  ])
    ok(word);
});

test("the plain list is the host's eighteen names", () => {
  assert.deepEqual(
    [...PLAIN],
    [
      "product",
      "history",
      "files",
      "cycles",
      "issues",
      "pages",
      "keep",
      "model:images",
      "feed:advisories",
      "industry:logs",
      "view",
      "menu",
      "record",
      "issue:draft",
      "issue:advisory",
      "net:",
      "http",
      "viewer:login",
    ],
  );
});

test("a name the host does not know is refused", () => {
  for (const word of ["weather", "wheather", "feed", "viewer", "gate:verify", "needs:specs", "model"])
    assert.ok(refused(word).startsWith("is not a grant"), `${word}: ${refused(word)}`);
});

test("a parameterised name needs its value", () => {
  for (const front of ["feed", "live", "every", "model", "action", "skill", "view", "clock"]) {
    const bare = `${front}:`;
    assert.ok(refused(bare).startsWith(`${front}: wants a value`), `${bare}: ${refused(bare)}`);
  }
  ok("feed:notes");
  ok("model:1000");
  ok("skill:notes");
});

test("a parameterised name wants its value of the right shape", () => {
  for (const word of ["model:many", "action:Refresh", "skill:grill/me", "feed:MEsh", "phase:1"])
    assert.ok(refused(word).startsWith("is not a grant"), `${word}: ${refused(word)}`);
  assert.ok(refused(`every:${"1".repeat(VALUE_MAX)}1`).startsWith("every: its value"));
});

test("a hook names its point and not its policy", () => {
  ok("hook:before:change.offered");
  for (const word of ["hook:before:change.offered=hold", "hook:after", "hook::change.offered", "hook:after:"])
    assert.ok(refused(word).startsWith("is not a grant"), `${word}: ${refused(word)}`);
});

test("the host adds its own names", () => {
  ok("skill:course");
  ok("skill:levels");
  ok("view:host");
  for (const word of ["skills:course", "views:host"]) assert.ok(refused(word).startsWith("is not a grant"), word);
});
