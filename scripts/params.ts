// An action's args: the closed part of JSON Schema tehas lets through, with
// the same refusals as the host's params module (tehas-factory
// console/core/src/plugin/params.rs `rules` at 737cc888e). No `pattern`: a
// press runs no regular expression of a plugin's.
//
// TODO(#3297, #3301): tehas plugin check reads args once it ships.

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** The largest schema, serialized. */
export const SCHEMA_MAX = 4096;
/** The deepest a schema nests, the top level being 1. */
export const DEPTH_MAX = 6;
const KEYWORDS = [
  "type",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "maxItems",
  "minItems",
  "maxLength",
  "minLength",
  "enum",
  "const",
  "minimum",
  "maximum",
  "title",
  "description",
];
const TYPES = ["object", "string", "integer", "number", "boolean", "array", "null"];

const isObj = (x: Json | undefined): x is { [k: string]: Json } => typeof x === "object" && x !== null && !Array.isArray(x);
// serde_json's map is sorted by key, so tehas says its reasons in that order.
const sorted = (m: { [k: string]: Json }) => Object.keys(m).sort();

/** The types a schema admits, all when it names none; null when `type` is not one of TYPES or a list of them, each once. */
function types(s: { [k: string]: Json }): string[] | null {
  if (!Object.hasOwn(s, "type")) return TYPES;
  const t = s.type;
  const list = Array.isArray(t) ? (t.length > 0 ? t : [null]) : [t];
  const got: string[] = [];
  for (const x of list) {
    if (typeof x !== "string" || !TYPES.includes(x) || got.includes(x)) return null;
    got.push(x);
  }
  return got;
}

const below = (at: string, key: string) => (at === "" ? key : `${at}.${key}`);
const whole = (v: Json | undefined) => typeof v === "number" && Number.isInteger(v) && v >= 0;

/** Why `schema` is refused as an action's args, each reason once; empty when it is taken. */
export function paramsRefusals(schema: Json): string[] {
  if (new TextEncoder().encode(JSON.stringify(schema)).length > SCHEMA_MAX) return [`over ${SCHEMA_MAX} bytes`];
  const out: string[] = [];
  if (!isObj(schema) || schema.type !== "object") out.push("the top level is not type object");
  walk(schema, "", 1, out);
  return out;
}

function walk(s: Json, at: string, depth: number, out: string[]): void {
  const here = at === "" ? "the top level" : at;
  if (depth > DEPTH_MAX) return void out.push(`${here}: nested deeper than ${DEPTH_MAX}`);
  if (!isObj(s)) return void out.push(`${here}: expected a schema, an object`);
  for (const k of sorted(s).filter((k) => !KEYWORDS.includes(k))) out.push(`${here}: ${k} is not allowed`);
  const admits = types(s);
  if (admits === null) return void out.push(`${here}.type: expected one of ${TYPES.join(", ")}, or a list of them`);
  const has = (k: string) => Object.hasOwn(s, k);
  const closed = has("enum") || has("const");
  if (admits.includes("string") && !closed && !has("maxLength")) out.push(`${here}: a string needs maxLength`);
  if (admits.includes("array") && !closed && !has("maxItems")) out.push(`${here}: an array needs maxItems`);
  for (const k of ["maxItems", "minItems", "maxLength", "minLength"]) if (has(k) && !whole(s[k])) out.push(`${here}.${k}: expected a whole number`);
  for (const k of ["minimum", "maximum"]) if (has(k) && typeof s[k] !== "number") out.push(`${here}.${k}: expected a number`);
  for (const k of ["title", "description"]) if (has(k) && typeof s[k] !== "string") out.push(`${here}.${k}: expected a string`);
  if (has("enum") && !Array.isArray(s.enum)) out.push(`${here}.enum: expected a list`);
  if (has("additionalProperties") && typeof s.additionalProperties !== "boolean") out.push(`${here}.additionalProperties: expected true or false`);
  if (has("required")) {
    const r = s.required;
    const once = Array.isArray(r) && r.every((k, i) => typeof k === "string" && !r.slice(0, i).includes(k));
    if (!once) out.push(`${here}.required: expected names, each once`);
  }
  if (has("properties")) {
    const p = s.properties;
    if (isObj(p)) for (const k of sorted(p)) walk(p[k] as Json, below(at, `properties.${k}`), depth + 1, out);
    else out.push(`${here}.properties: expected an object`);
  }
  if (has("items")) {
    if (isObj(s.items)) walk(s.items, below(at, "items"), depth + 1, out);
    else out.push(`${here}.items: expected a single schema`);
  }
}
