// An action's args: the same rules as the host's params module
// (tehas-factory console/core/src/plugin/params.rs). The cases are that
// module's tests of `rules`, case for case.
//
// TODO(#3297, #3301): tehas plugin check reads args once it ships.

import assert from "node:assert/strict";
import { test } from "node:test";
import { DEPTH_MAX, type Json, paramsRefusals, SCHEMA_MAX } from "../scripts/params.ts";

type Obj = { [k: string]: Json };

/** The spec's tool: one string up to 200 characters, and nothing else. */
const findDoc = (): Obj => ({
  type: "object",
  properties: { q: { type: "string", maxLength: 200 } },
  required: ["q"],
  additionalProperties: false,
});

const everyKeyword = (): Obj => ({
  type: "object",
  title: "Search",
  description: "What to look for",
  properties: {
    q: { type: "string", minLength: 1, maxLength: 20 },
    tags: { type: "array", minItems: 1, maxItems: 3, items: { enum: ["api", "ops"] } },
    limit: { type: "integer", minimum: 1, maximum: 10 },
    score: { type: ["number", "null"] },
    exact: { type: "boolean" },
    v: { const: 1 },
  },
  required: ["q"],
  additionalProperties: false,
});

test("the spec tool and every keyword are taken", () => {
  assert.deepEqual(paramsRefusals(findDoc()), []);
  assert.deepEqual(paramsRefusals(everyKeyword()), []);
});

test("a keyword outside the subset is refused", () => {
  for (const k of ["$ref", "oneOf", "anyOf", "allOf", "not", "format", "$defs", "if", "patternProperties"]) {
    const s = findDoc();
    s[k] = {};
    assert.deepEqual(paramsRefusals(s), [`the top level: ${k} is not allowed`], k);
  }
  const s = findDoc();
  ((s.properties as Obj).q as Obj).format = "email";
  assert.deepEqual(paramsRefusals(s), ["properties.q: format is not allowed"]);
});

test("a top level that is no object is refused", () => {
  for (const s of [{ type: "string", maxLength: 5 }, { type: ["object", "null"] }, { properties: {} }]) {
    assert.ok(paramsRefusals(s).includes("the top level is not type object"), JSON.stringify(s));
  }
  assert.deepEqual(paramsRefusals([]), ["the top level is not type object", "the top level: expected a schema, an object"]);
  assert.deepEqual(paramsRefusals(5), ["the top level is not type object", "the top level: expected a schema, an object"]);
});

test("a schema nested deeper than six is refused", () => {
  const nest = (levels: number): Json => {
    let s: Json = { type: "object" };
    for (let i = 1; i < levels; i++) s = { type: "object", properties: { a: s } };
    return s;
  };
  assert.deepEqual(paramsRefusals(nest(DEPTH_MAX)), []);
  assert.deepEqual(paramsRefusals(nest(DEPTH_MAX + 1)), [
    "properties.a.properties.a.properties.a.properties.a.properties.a.properties.a: nested deeper than 6",
  ]);
  let items: Json = { type: "object" };
  for (let i = 0; i < DEPTH_MAX; i++) items = { type: "array", maxItems: 1, items };
  assert.equal(paramsRefusals({ type: "object", properties: { a: items } }).length, 1);
});

test("a schema over 4 KiB is refused", () => {
  const s = findDoc();
  s.description = "x".repeat(SCHEMA_MAX);
  assert.deepEqual(paramsRefusals(s), ["over 4096 bytes"]);
});

test("a string needs maxLength and an array maxItems", () => {
  const withQ = (q: Json): Json => ({ type: "object", properties: { q } });
  assert.deepEqual(paramsRefusals(withQ({ type: "string" })), ["properties.q: a string needs maxLength"]);
  assert.deepEqual(paramsRefusals(withQ({ type: "array", items: { type: "integer" } })), ["properties.q: an array needs maxItems"]);
  assert.deepEqual(paramsRefusals(withQ({})), ["properties.q: a string needs maxLength", "properties.q: an array needs maxItems"]);
  assert.deepEqual(paramsRefusals(withQ({ enum: ["a", "b"] })), []);
  assert.deepEqual(paramsRefusals(withQ({ type: "array", maxItems: 2, items: { type: "string" } })), ["properties.q.items: a string needs maxLength"]);
});

test("a pattern is refused when the manifest is read", () => {
  const s = { type: "object", properties: { q: { type: "string", maxLength: 9, pattern: "^a" } } };
  assert.deepEqual(paramsRefusals(s), ["properties.q: pattern is not allowed"]);
});

test("a keyword of the wrong shape is refused", () => {
  const types = "properties.a.type: expected one of object, string, integer, number, boolean, array, null, or a list of them";
  const cases: [Json, string][] = [
    [{ type: "date" }, types],
    [{ type: [] }, types],
    [{ type: ["null", "null"] }, types],
    [{ type: "object", additionalProperties: {} }, "properties.a.additionalProperties: expected true or false"],
    [{ type: "array", maxItems: 2, items: [{ type: "null" }] }, "properties.a.items: expected a single schema"],
    [{ type: "array", maxItems: -1 }, "properties.a.maxItems: expected a whole number"],
    [{ type: "integer", minimum: "1" }, "properties.a.minimum: expected a number"],
    [{ type: "object", required: ["x", "x"] }, "properties.a.required: expected names, each once"],
    [{ type: "object", properties: [] }, "properties.a.properties: expected an object"],
    [{ type: "null", title: 1 }, "properties.a.title: expected a string"],
    [{ type: "null", enum: "x" }, "properties.a.enum: expected a list"],
    [true, "properties.a: expected a schema, an object"],
  ];
  for (const [a, why] of cases) assert.deepEqual(paramsRefusals({ type: "object", properties: { a } }), [why], JSON.stringify(a));
});
