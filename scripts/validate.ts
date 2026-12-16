// The static half of bin/validate: the manifest against its schema, the
// grants against what the parts use, .tehas/tehas.toml, and the configuration.
// Each problem names the file, the field and what to change.
//
//   node build/js/scripts/validate.js [root]
//
// exit: 0 no problem; 1 problems, one per line on stdout.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { grantRefusal, KNOWN_GRANTS } from "./grant.ts";
import { grantProblems, LIVE_NAMES } from "./grants.ts";
import { paramsRefusals } from "./params.ts";

export interface Problem {
  file: string;
  field: string;
  what: string;
  fix: string;
}

/** Each flag that strict sets, and the two this repository adds. */
export const STRICT_FAMILY = [
  "strict",
  "noImplicitAny",
  "strictNullChecks",
  "strictFunctionTypes",
  "strictBindCallApply",
  "strictPropertyInitialization",
  "noImplicitThis",
  "alwaysStrict",
  "useUnknownInCatchVariables",
  "noUncheckedIndexedAccess",
  "noEmitOnError",
];

export { KNOWN_GRANTS };

/** The most bytes one skill file may have, and all of a plugin's skills together (tehas 2.1.0-beta.3). */
const SKILL_BYTES = 8192;

/** The chats a skill may show in (floating spec 2.3). */
const CHATS: readonly string[] = ["obeya", "wizard", "assistant", "plugin"];

export const say = (p: Problem) => `${p.file}: ${p.field}: ${p.what}; ${p.fix}`;

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Schema = { [k: string]: Json };

const isObj = (x: Json | undefined): x is { [k: string]: Json } => typeof x === "object" && x !== null && !Array.isArray(x);
const same = (a: Json | undefined, b: Json | undefined) => JSON.stringify(a) === JSON.stringify(b);

/** Whether `v` holds under `s`. */
const holds = (v: Json, s: Schema) => {
  const out: string[] = [];
  validateSchema(v, s, "", out);
  return out.length === 0;
};

/**
 * The part of JSON Schema the factory's manifest schema uses, and nothing
 * more. Each keyword applies to its own type only; `type` says the type.
 */
export function validateSchema(v: Json, s: Schema, at: string, out: string[]): void {
  const where = (k: string) => (at === "" ? k : `${at}.${k}`);
  if ("const" in s && !same(v, s.const)) out.push(`${at}: must be ${JSON.stringify(s.const)}`);
  if (Array.isArray(s.enum) && !s.enum.some((e) => same(e, v))) out.push(`${at}: must be one of ${s.enum.map((e) => JSON.stringify(e)).join(", ")}`);
  const type = s.type;
  if (type === "string" && typeof v !== "string") return void out.push(`${at}: must be a string`);
  if (type === "integer" && !(typeof v === "number" && Number.isInteger(v))) return void out.push(`${at}: must be a whole number`);
  if (type === "boolean" && typeof v !== "boolean") return void out.push(`${at}: must be true or false`);
  if (type === "array" && !Array.isArray(v)) return void out.push(`${at}: must be a list`);
  if (type === "object" && !isObj(v)) return void out.push(`${at}: must be an object`);
  if (typeof v === "string") {
    const chars = [...v].length;
    if (typeof s.minLength === "number" && chars < s.minLength) out.push(`${at}: is too short`);
    if (typeof s.maxLength === "number" && chars > s.maxLength) out.push(`${at}: is longer than ${s.maxLength}`);
    if (typeof s.pattern === "string" && !new RegExp(s.pattern, "u").test(v)) out.push(`${at}: ${JSON.stringify(v)} does not match ${s.pattern}`);
  }
  if (typeof v === "number") {
    if (typeof s.minimum === "number" && v < s.minimum) out.push(`${at}: is below ${s.minimum}`);
    if (typeof s.maximum === "number" && v > s.maximum) out.push(`${at}: is above ${s.maximum}`);
  }
  if (Array.isArray(v)) {
    if (typeof s.maxItems === "number" && v.length > s.maxItems) out.push(`${at}: has more than ${s.maxItems} items`);
    if (typeof s.minItems === "number" && v.length < s.minItems) out.push(`${at}: needs at least ${s.minItems} items`);
    if (s.uniqueItems === true && new Set(v.map((x) => JSON.stringify(x))).size !== v.length) out.push(`${at}: has an item twice`);
    const items = s.items;
    if (isObj(items))
      v.forEach((x, i) => {
        validateSchema(x, items, `${at}[${i}]`, out);
      });
    const contains = s.contains;
    if (isObj(contains) && !v.some((x) => holds(x, contains))) out.push(`${at}: holds no item that matches ${JSON.stringify(contains)}`);
  }
  if (isObj(v)) {
    for (const r of Array.isArray(s.required) ? s.required : []) if (typeof r === "string" && !(r in v)) out.push(`${where(r)}: is missing`);
    if (typeof s.maxProperties === "number" && Object.keys(v).length > s.maxProperties) out.push(`${at}: has more than ${s.maxProperties} fields`);
    const props = isObj(s.properties) ? (s.properties as { [k: string]: Schema }) : {};
    const extra = s.additionalProperties;
    if (isObj(s.properties) || extra !== undefined)
      for (const [k, x] of Object.entries(v)) {
        // Own keys only: an inherited one (constructor, toString) is no property.
        const p = Object.hasOwn(props, k) ? props[k] : undefined;
        if (p) validateSchema(x, p, where(k), out);
        else if (extra === false) out.push(`${where(k)}: is not a field of the manifest`);
        else if (isObj(extra)) validateSchema(x, extra, where(k), out);
      }
    if (isObj(s.dependentSchemas))
      for (const [k, d] of Object.entries(s.dependentSchemas)) {
        if (!(k in v) || !isObj(d)) continue;
        const sub: string[] = [];
        validateSchema(v, d, at, sub);
        out.push(...sub.map((m) => `${m} (${k} needs it)`));
      }
  }
  for (const sub of Array.isArray(s.allOf) ? s.allOf : []) if (isObj(sub)) validateSchema(v, sub, at, out);
  if (Array.isArray(s.anyOf) && !s.anyOf.some((sub) => isObj(sub) && holds(v, sub))) out.push(`${at}: matches none of ${JSON.stringify(s.anyOf)}`);
  const not = s.not;
  if (isObj(not) && holds(v, not)) {
    const why = typeof s.description === "string" ? s.description : `must not match ${JSON.stringify(not)}`;
    out.push(typeof v === "string" && typeof not.pattern === "string" ? `${at}: ${JSON.stringify(v)} must not match ${not.pattern}` : `${at}: ${why}`);
  }
  const cond = s.if;
  if (isObj(cond)) {
    const branch = holds(v, cond) ? s.then : s.else;
    if (isObj(branch)) validateSchema(v, branch, at, out);
  }
}

/** A skill's id: the folder that holds its file, as `skill:<id>` asks it. */
const skillId = (p: string): string => p.split("/").at(-2) ?? "";

/** A manifest field that is a list of objects, or none. */
const objects = (v: Json | undefined): { [k: string]: Json }[] => (Array.isArray(v) ? v.filter(isObj) : []);
const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");

/** The descriptions of the schema's kind rule: its `then` for an adapter, its `else` for a plain plugin. */
function kindBranches(schema: Schema): { adapter: string; plugin: string } {
  const rule = (Array.isArray(schema.allOf) ? schema.allOf : []).find((r) => isObj(r) && isObj(r.if));
  const words = (b: Json | undefined) => (isObj(b) && typeof b.description === "string" ? b.description : "");
  return isObj(rule) ? { adapter: words(rule.then), plugin: words(rule.else) } : { adapter: "", plugin: "" };
}

const ADAPTER_ONLY = ["driver", "views", "actions", "skills", "hooks", "solid", "view_wasm"];

/** What the kind rule refuses, field by field, in tehas's words (manifest.rs, part 10.1). */
function kindProblems(m: { [k: string]: Json }, kind: "adapter" | "plugin"): [string, string, string][] {
  if (kind === "adapter")
    return ADAPTER_ONLY.filter((f) => Object.hasOwn(m, f)).map((f) => [f, `an adapter has no ${f}`, "take it out, or make this a plugin"]);
  const out: [string, string, string][] = [];
  if (Object.hasOwn(m, "adapter")) out.push(["adapter", "the block is an adapter's, and this is a plugin", "leave it to an adapter"]);
  if (m.runtime === "component") out.push(["runtime", "component is an adapter's runtime, and this is a plugin", "leave it to an adapter"]);
  if (Array.isArray(m.asks) && m.asks.includes("http")) out.push(["asks", "http: only an adapter reaches the network", "ask for http only in an adapter"]);
  return out;
}

const entries = (v: Json | undefined): [string, Json][] => (isObj(v) ? Object.entries(v) : []);
const PATH_MAX = 255;
const WORD_MAX = 64;
const CONTROL = /[\p{Cc}\u2028\u2029]/u;
const isWord = (s: string) => s.length <= WORD_MAX && /^[a-z][a-z0-9-]*$/.test(s);
const isPart = (p: string) => p !== "." && p !== ".." && /^[A-Za-z0-9._-]+$/.test(p);

/**
 * The reader's rules the schema cannot state (manifest.rs): an action's
 * args under params.rs, one-line text, a name that is a word, and a path
 * with no . part. A field the schema refused is not named again.
 */
function readerProblems(m: { [k: string]: Json }, refused: Set<string>): [string, string, string][] {
  const out: [string, string, string][] = [];
  const say = (field: string, what: string, fix: string) => {
    if (!refused.has(field)) out.push([field, what, fix]);
  };
  const lines: [string, Json | undefined][] = [
    ["label", m.label],
    ["solid", m.solid],
  ];
  const paths: [string, Json | undefined, boolean][] = [["driver", m.driver, false]];
  if (isObj(m.adapter)) {
    lines.push(["adapter.credential", m.adapter.credential]);
    paths.push(["adapter.component", m.adapter.component, false]);
  }
  for (const [id, a] of entries(m.actions)) {
    if (!isObj(a)) continue;
    lines.push([`actions.${id}.label`, a.label]);
    if (Object.hasOwn(a, "args"))
      for (const w of paramsRefusals(a.args ?? null)) say(`actions.${id}.args`, w, "keep it to the closed schema tehas reads (scripts/params.ts)");
  }
  (Array.isArray(m.views) ? m.views : []).forEach((v, i) => {
    if (isObj(v)) paths.push([`views[${i}].entry`, v.entry, false]);
  });
  (Array.isArray(m.hooks) ? m.hooks : []).forEach((h, i) => {
    if (isObj(h)) paths.push([`hooks[${i}].entry`, h.entry, false]);
  });
  (Array.isArray(m.skills) ? m.skills : []).forEach((p, i) => {
    paths.push([`skills[${i}]`, p, false]);
  });
  for (const field of ["wasm", "view_wasm", "vendor", "origins"])
    for (const [name, o] of entries(m[field])) {
      if (!isWord(name)) {
        say(
          `${field}.${name}`,
          "expected a name of a letter, then a-z, 0-9 and -",
          `name it with a lowercase letter, then a-z, 0-9 and -, at most ${WORD_MAX}`,
        );
        continue;
      }
      if (!isObj(o)) continue;
      if (field === "wasm" || field === "view_wasm") paths.push([`${field}.${name}.path`, o.path, false], [`${field}.${name}.source`, o.source, true]);
      if (field === "vendor") {
        lines.push([`vendor.${name}.version`, o.version]);
        for (const [f] of entries(o.files))
          if (!f.split("/").every(isPart))
            say(`vendor.${name}.files.${f}`, "expected a path of letters, digits and ._-, with no . or ..", "name the file by its path in the library");
      }
    }
  for (const [field, v] of lines)
    if (typeof v === "string" && CONTROL.test(v)) say(field, "a control character or a line break", "write it on one line, with no control character");
  for (const [field, v, folder] of paths) {
    if (typeof v !== "string") continue;
    const parts = (folder ? v.replace(/\/$/, "") : v).split("/");
    if (new TextEncoder().encode(v).length > PATH_MAX) say(field, `is over ${PATH_MAX} bytes`, "shorten the path");
    else if (parts.includes(".")) say(field, `${JSON.stringify(v)} has a . part`, "take the ./ out of the path");
  }
  return out;
}

/**
 * The manifest's text as JSON. serde_json reads 60.0 or 6e1 as no whole
 * number, and JSON.parse as 60, so for plugin and timeout, the whole numbers
 * of the top level, such a number is kept as it is written, a string the
 * schema then refuses.
 */
export function parseManifest(text: string): Json {
  const written = new WeakMap<object, Map<string, string>>();
  const v = JSON.parse(text, function (this: object, k: string, x: Json, at?: { source?: string }) {
    const source = at?.source;
    if (typeof x === "number" && source !== undefined && !/^-?(0|[1-9][0-9]*)$/.test(source)) {
      const keys = written.get(this) ?? new Map<string, string>();
      written.set(this, keys.set(k, source));
    }
    return x;
  }) as Json;
  if (isObj(v))
    for (const k of ["plugin", "timeout"]) {
      const source = written.get(v)?.get(k);
      if (source !== undefined) v[k] = source;
    }
  return v;
}

/**
 * The manifest's problems as tehas reads it: the factory's schema, the
 * grant vocabulary (scripts/grant.ts), and the reader's rules the schema
 * leaves open (tehas-factory console/core/src/plugin/manifest.rs): an
 * action's args (scripts/params.ts), one-line text, names that are words, no
 * . part in a path, each part asked by name, no view or skill twice, no
 * entry shared. Every fixture of
 * schema/fixtures/ gets the factory's verdict from this alone.
 */
export function manifestProblems(manifest: Json, schema: Schema): Problem[] {
  const out: Problem[] = [];
  const add = (field: string, what: string, fix: string) => out.push({ file: "tehas-plugin.json", field, what, fix });
  const found: string[] = [];
  validateSchema(manifest, schema, "", found);
  const kind = kindBranches(schema);
  for (const f of found) {
    const which = f === `: ${kind.plugin}` ? "plugin" : f === `: ${kind.adapter}` ? "adapter" : null;
    const named = which && isObj(manifest) ? kindProblems(manifest, which) : [];
    if (named.length > 0) for (const k of named) add(...k);
    else {
      const [field, ...rest] = f.split(": ");
      add(field || "(top)", rest.join(": "), "change it to what schema/manifest.schema.json allows");
    }
  }
  if (!isObj(manifest)) return out;
  for (const k of readerProblems(manifest, new Set(out.map((p) => p.field)))) add(...k);
  // A part whose shape is refused is not paired with its ask as well.
  const refused = new Set(out.map((p) => p.field));
  const asks = Array.isArray(manifest.asks) ? manifest.asks.filter((a): a is string => typeof a === "string") : [];
  (Array.isArray(manifest.asks) ? manifest.asks : []).forEach((a, i) => {
    if (typeof a !== "string") return;
    const why = grantRefusal(a);
    if (why)
      add(`asks[${i}]`, `unknown grant "${a}"${why.startsWith("is not a grant") ? "" : ` (${why})`}; known: ${KNOWN_GRANTS}`, "ask only for a known grant");
  });
  // As tehas pairs them: only a part whose own shape holds.
  const holdsShape = (part: string) => ![...refused].some((f) => f === part || f.startsWith(`${part}.`) || f.startsWith(`${part}[`));
  const actions = isObj(manifest.actions) ? Object.keys(manifest.actions) : [];
  for (const a of actions) {
    if (!/^[a-z-]{1,16}$/.test(a)) add(`actions.${a}`, "is no action id", "name it in 1 to 16 of a-z and -");
    else if (holdsShape(`actions.${a}`) && !asks.includes(`action:${a}`))
      add(`actions.${a}`, `the action "${a}" is not asked for`, `add "action:${a}" to asks`);
  }
  const paired: { id: string; entry: string }[] = [];
  (Array.isArray(manifest.views) ? manifest.views : []).forEach((v, i) => {
    if (!isObj(v) || !holdsShape(`views[${i}]`)) return;
    const id = text(v.id);
    const entry = text(v.entry);
    const shared = paired.find((w) => w.entry === entry);
    if (paired.some((w) => w.id === id)) add(`views[${i}]`, `the view "${id}" is there twice`, "give each view its own id");
    if (shared) add(`views[${i}]`, `the entry ${entry} is the view "${shared.id}"'s too`, "give each view its own entry");
    if (!asks.includes(`view:${id}`)) add(`views[${i}]`, `the view "${id}" is not asked for`, `add "view:${id}" to asks`);
    paired.push({ id, entry });
  });
  const skills = Array.isArray(manifest.skills) ? manifest.skills : [];
  skills.forEach((p, i) => {
    if (typeof p !== "string" || refused.has(`skills[${i}]`)) return;
    const file = p.split("/").at(-1) ?? "";
    if (file.length <= 3 || !file.endsWith(".md")) {
      add(`skills[${i}]`, `${JSON.stringify(p)} is no .md file under skills/`, "name the skill's file <name>.md");
      return;
    }
    const id = skillId(p);
    if (skills.indexOf(p) < i) add(`skills[${i}]`, `${p} is there twice`, "list each skill once");
    else if (!asks.includes(`skill:${id}`)) add(`skills[${i}]`, `the skill "${id}" is not asked for`, `add "skill:${id}" to asks`);
  });
  (Array.isArray(manifest.hooks) ? manifest.hooks : []).forEach((h, i) => {
    const point = isObj(h) ? text(h.at) : "";
    if (point && holdsShape(`hooks[${i}]`) && !asks.includes(point)) add(`hooks[${i}]`, `the hook "${point}" is not asked for`, `add "${point}" to asks`);
  });
  return out;
}

// What this template reads more narrowly than tehas: each is a check of its
// own, past the factory's schema. A field the schema already refused is not
// named twice.
const NARROW: { field: RegExp; pattern: string; fix: string }[] = [
  { field: /^driver$/, pattern: "^dist/driver/[A-Za-z0-9_-]+\\.js$", fix: "the driver here is a .js module in dist/driver/" },
  { field: /^views\[\d+\]\.entry$/, pattern: "^dist/view/[A-Za-z0-9_-]+\\.html$", fix: "a view's entry here is an .html page in dist/view/" },
  {
    field: /^hooks\[\d+\]\.at$/,
    pattern: "^hook:(before|after):[a-z][a-z0-9_-]*(\\.[a-z][a-z0-9_-]*)*$",
    fix: "write hook:before:<event> or hook:after:<event>",
  },
  { field: /^hooks\[\d+\]\.entry$/, pattern: "^dist/driver/[A-Za-z0-9_-]+\\.js$", fix: "a hook's module here is a .js module in dist/driver/" },
  { field: /^skills\[\d+\]$/, pattern: "^skills/[a-z-]{1,16}/SKILL\\.md$", fix: "a skill here is skills/<id>/SKILL.md" },
  { field: /^(view_)?wasm\.[^.]+\.recipe$/, pattern: "^[\\s\\S]+$", fix: "write the recipe as text, until tehas fixes its shape" },
  {
    field: /^vendor\.[^.]+\.upstream$/,
    pattern:
      "^(npm:(@[a-z0-9][a-z0-9._-]*/)?[a-z0-9][a-z0-9._-]*@(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(-[0-9A-Za-z-]+(\\.[0-9A-Za-z-]+)*)?|git:github\\.com/[A-Za-z0-9](-?[A-Za-z0-9])*/(?!\\.\\.?@)[A-Za-z0-9_.-]+@[0-9a-f]{40})$",
    fix: "write npm:<name>@<version> or git:github.com/<owner>/<repo>@<commit>",
  },
  { field: /^solid$/, pattern: "^2\\.[0-9]+\\.[0-9]+$", fix: "name the exact Solid 2 version, as 2.0.3" },
];

// The grant forms this template reads more narrowly than tehas's
// vocabulary. every:, clock: and live: follow the floating spec's grammar in
// grants.ts.
const NARROW_GRANTS: { grant: RegExp; form: RegExp; fix: string }[] = [
  { grant: /^model:[0-9]/, form: /^model:[1-9][0-9]{0,8}$/, fix: "a token budget is a whole number from 1, with no leading 0" },
  { grant: /^feed:/, form: /^feed:[a-z-]{1,16}$/, fix: "a feed is named in 1 to 16 of a-z and -" },
];

/** Each string field of the manifest that a NARROW rule names, with its value. */
function narrowFields(m: { [k: string]: Json }): [string, Json][] {
  const fields: [string, Json][] = [];
  const walk = (v: Json, at: string) => {
    if (NARROW.some((n) => n.field.test(at))) fields.push([at, v]);
    if (Array.isArray(v)) for (const [i, x] of v.entries()) walk(x, `${at}[${i}]`);
    else if (isObj(v)) for (const [k, x] of Object.entries(v)) walk(x, at === "" ? k : `${at}.${k}`);
  };
  walk(m, "");
  return fields;
}

/** The template's own narrowing of a manifest tehas reads. */
function narrowProblems(m: { [k: string]: Json }, refused: Set<string>): Problem[] {
  const out: Problem[] = [];
  for (const [field, v] of narrowFields(m)) {
    const rule = NARROW.find((n) => n.field.test(field));
    if (!rule || refused.has(field) || (typeof v === "string" && new RegExp(rule.pattern, "u").test(v))) continue;
    out.push({ file: "tehas-plugin.json", field, what: `${JSON.stringify(v)} does not match ${rule.pattern}`, fix: rule.fix });
  }
  (Array.isArray(m.asks) ? m.asks : []).forEach((a, i) => {
    if (typeof a !== "string" || grantRefusal(a)) return;
    const rule = NARROW_GRANTS.find((n) => n.grant.test(a));
    if (rule && !rule.form.test(a))
      out.push({ file: "tehas-plugin.json", field: `asks[${i}]`, what: `"${a}" is a grant tehas knows, in a form this template does not read`, fix: rule.fix });
  });
  return out;
}

// What each host call needs (spec v2 part 5). A call outside this table is
// not a host function of this spec revision.
const CALLS: { call: RegExp; name: string; needs: (asks: string[]) => boolean; grant: string }[] = [
  { call: /["'`]\/state(\/|["'`])/, name: "fs on /state", needs: (a) => a.includes("keep"), grant: "keep" },
  {
    call: /["'`]\/product(\/|["'`])/,
    name: "fs on /product",
    needs: (a) => a.includes("product") || a.includes("history"),
    grant: "product",
  },
  { call: /["'`]\/history(\/|["'`])/, name: "fs on /history", needs: (a) => a.includes("history"), grant: "history" },
  { call: /\bgit\.\w+\(/, name: "git", needs: (a) => a.includes("product") || a.includes("history"), grant: "product" },
  { call: /["'`]\/out\/_tehas\/draft\.json["'`]/, name: "the draft (/out/_tehas/draft.json)", needs: (a) => a.includes("issue:draft"), grant: "issue:draft" },
  { call: /\bmodel\.chat\(/, name: "model.chat", needs: (a) => a.some((x) => x.startsWith("model:") || x === "model"), grant: "model:<tokens>" },
];

/** Lists [check id, glob] for each .tehas/architecture.toml glob that matches no file under argv[1]. */
const EMPTY_GLOBS = `
import importlib.util, json, os, subprocess, sys, tomllib
sys.dont_write_bytecode = True
root = sys.argv[1]
def fail(why):
    print(why, file=sys.stderr)
    sys.exit(1)
if not os.path.isfile(os.path.join(root, "scripts", "architecture.py")):
    fail("scripts/architecture.py is missing")
spec = importlib.util.spec_from_file_location("architecture", os.path.join(root, "scripts", "architecture.py"))
arch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(arch)
# The files architecture.py reads: git's tracked files. Outside a git
# repository (a copy in the tests) every file but the top-level .git,
# node_modules and build.
try:
    paths = arch.tracked(root)
except Exception:
    paths = []
    for d, dirs, files in os.walk(root):
        if d == root:
            dirs[:] = [x for x in dirs if x not in {".git", "node_modules", "build"}]
        paths += [os.path.relpath(os.path.join(d, f), root).replace(os.sep, "/") for f in files]
try:
    config = tomllib.load(open(os.path.join(root, ".tehas", "architecture.toml"), "rb"))
except (OSError, tomllib.TOMLDecodeError) as e:
    fail(f".tehas/architecture.toml: {e}")
out = []
for kind in ("check", "report"):
    for c in config.get(kind, []):
        for g in c.get("files", []):
            if not any(arch.glob_re(g).match(p) for p in paths):
                out.append([c.get("id", "?"), g])
print(json.dumps(out))
`;

/** The problems with the plugin at `root`, in the order a person fixes them. */
export function check(root: string): Problem[] {
  const out: Problem[] = [];
  const read = (f: string) => fs.readFileSync(path.join(root, f), "utf8");
  const exists = (f: string) => fs.existsSync(path.join(root, f));
  const add = (file: string, field: string, what: string, fix: string) => out.push({ file, field, what, fix });

  // tehas-plugin.json
  let manifest: { [k: string]: Json } = {};
  try {
    manifest = parseManifest(read("tehas-plugin.json")) as { [k: string]: Json };
  } catch (e) {
    add("tehas-plugin.json", "(file)", `cannot be read as JSON: ${e instanceof Error ? e.message : String(e)}`, "write valid JSON");
  }
  const schema = JSON.parse(read("schema/manifest.schema.json")) as Schema;
  const own = manifestProblems(manifest, schema);
  out.push(...own, ...narrowProblems(manifest, new Set(own.map((p) => p.field))));
  const asks = Array.isArray(manifest.asks) ? manifest.asks.filter((a): a is string => typeof a === "string") : [];
  const readable = (a: string) => grantRefusal(a) === null && !NARROW_GRANTS.some((n) => n.grant.test(a) && !n.form.test(a));
  // The words whose value the floating spec fixes: every:, clock: and live:.
  // Only words tehas knows are read here; a word refused here is not also
  // reported as unused.
  const malformed = new Set<number>();
  for (const g of grantProblems(asks.map((a) => (grantRefusal(a) === null ? a : "")))) {
    if (g.at === null) add("tehas-plugin.json", "asks", g.what, g.fix);
    else {
      malformed.add(g.at);
      add("tehas-plugin.json", `asks[${g.at}]`, g.what, g.fix);
    }
  }
  const views = Array.isArray(manifest.views) ? (manifest.views as { [k: string]: Json }[]) : [];
  const skills = (Array.isArray(manifest.skills) ? manifest.skills : [])
    .filter((p): p is string => typeof p === "string")
    .map((p) => ({ path: p, id: skillId(p) }));

  // Every declared part points at a file that exists.
  if (typeof manifest.driver === "string" && !exists(manifest.driver))
    add("tehas-plugin.json", "driver", `${manifest.driver} does not exist`, "run bin/build, or point it at the driver's entry in dist/driver/");
  views.forEach((v, i) => {
    if (typeof v.entry === "string" && !exists(v.entry))
      add("tehas-plugin.json", `views[${i}].entry`, `${v.entry} does not exist`, "run bin/build, or point it at the view's page in dist/view/");
  });
  const hooks = objects(manifest.hooks);
  hooks.forEach((h, i) => {
    if (typeof h.entry === "string" && !exists(h.entry))
      add("tehas-plugin.json", `hooks[${i}].entry`, `${h.entry} does not exist`, "run bin/build, or point it at the hook's module in dist/driver/");
  });
  let skillBytes = 0;
  for (const [i, s] of skills.entries()) {
    const field = `skills[${i}]`;
    if (!exists(s.path)) {
      add("tehas-plugin.json", field, `${s.path} does not exist`, "write the skill file, or remove the entry");
      continue;
    }
    const stat = fs.lstatSync(path.join(root, s.path));
    if (!stat.isFile()) {
      add(s.path, "(file)", "is not a regular file", "make it a plain Markdown file, not a link");
      continue;
    }
    const text = read(s.path);
    if (stat.size > SKILL_BYTES) add(s.path, "(file)", `is over ${SKILL_BYTES} bytes`, "shorten it");
    skillBytes += stat.size;
    // A skill opens with a frontmatter block, which tehas requires (since
    // 2.1.0-beta.3) and reads for its `description` and `chats`; the `# `
    // title must be the first line after it. Each key is checked, and no
    // other key is allowed, so a typo can't quietly widen where it shows.
    let body = text;
    let bodyLine = 1;
    if (text.includes("\r")) {
      add(s.path, "(file)", "has CR line endings", "save it with LF line endings");
      continue;
    }
    if (!text.startsWith("---\n")) {
      add(
        s.path,
        "(file)",
        "has no frontmatter: tehas refuses a skill that does not open with a --- line",
        "start it with --- description: ... --- (and chats: [plugin])",
      );
      continue;
    }
    const end = text.indexOf("\n---\n", 3);
    const block = end < 0 ? "" : end < 4 ? "" : text.slice(4, end);
    if (end < 0 || /^# /m.test(block)) {
      add(s.path, "(file)", "opens a frontmatter block that never closes before the title", "close it with a --- line, or remove it");
      continue;
    }
    // Each value is plain text a YAML reader takes as the same string:
    // no ": ", no " #", no quotes, and each key once.
    const seen = new Set<string>();
    for (const line of block.split("\n")) {
      if (line === "") continue;
      const m = /^([a-z]+): (.+)$/.exec(line);
      if (!m) {
        add(s.path, "frontmatter", `"${line}" is no "key: value" line`, "write each key as key: value");
        continue;
      }
      const [, key, value] = m as unknown as [string, string, string];
      if (seen.has(key)) add(s.path, `frontmatter.${key}`, "is given twice", "give each key once");
      seen.add(key);
      if (key === "chats") {
        if (!/^\[[a-z-]+(, [a-z-]+)*\]$/.test(value)) add(s.path, "frontmatter.chats", `"${value}" is no list of chat ids`, "write it as [obeya, wizard]");
        else
          for (const id of value.slice(1, -1).split(", "))
            if (!CHATS.includes(id)) add(s.path, "frontmatter.chats", `"${id}" is no chat id`, "use obeya, wizard, assistant or plugin (floating spec 2.3)");
      } else if (key !== "description") {
        add(s.path, `frontmatter.${key}`, "is no key a skill has", "use description or chats (tehas-factory#3371)");
      } else if (/: | #|^["'[{>|&*!%@`]/.test(value)) {
        add(s.path, `frontmatter.${key}`, `"${value}" would not read as plain text`, 'leave out ": ", " #" and a leading quote or bracket');
      }
    }
    if (!seen.has("description")) add(s.path, "frontmatter.description", "is missing", "say what the skill is for in one line (the host shows it)");
    const rest = text.slice(end + 5);
    const lead = rest.length - rest.replace(/^\n+/, "").length;
    body = rest.slice(lead);
    bodyLine = text.slice(0, end + 5).split("\n").length + lead;
    if (!/^# \S/.test(body)) add(s.path, `line ${bodyLine}`, "does not start with a `# ` heading", "start the skill with its title as a `# ` heading");
    if (body.trim().split("\n").length < 3) add(s.path, "(file)", "has no body under its heading", "say what the skill teaches");
    // The body is shown to a chat as Markdown, and tehas refuses what could
    // read as HTML or change its headings: a < before a letter, / ! or ?
    // anywhere (code too), a setext heading, a link reference definition.
    const bodyLines = body.split("\n");
    bodyLines.forEach((line, at) => {
      const n = bodyLine + at;
      if (/<[A-Za-z/!?]/.test(line))
        add(s.path, `line ${n}`, "has a < before a letter, / ! or ?, which tehas reads as HTML", "write &lt; or name the thing in braces, such as {name}");
      if (/^ {0,3}(=+|-+)\s*$/.test(line) && at > 0 && (bodyLines[at - 1] ?? "").trim() !== "")
        add(s.path, `line ${n}`, "is a setext heading underline", "use a # heading, or leave a blank line before the rule");
      if (/^ {0,3}\[[^\]]+\]:\s*\S/.test(line)) add(s.path, `line ${n}`, "is a link reference definition, which tehas refuses", "write the link inline");
    });
  }

  if (skillBytes > SKILL_BYTES)
    add(
      "tehas-plugin.json",
      "skills",
      `the skill files are ${skillBytes} bytes together, over ${SKILL_BYTES}`,
      "shorten them: tehas takes at most 8192 bytes of skills in all",
    );

  // WebAssembly modules (spec v2 part 1.1): listed, named, pure, in size.
  //
  // Documented fork of the template's wasm section, for this repository
  // only (see AGENTS.md's part: wasm): the manifest's `wasm` block here is
  // a refusal corpus, not the plugin's loadable surface. The template's
  // rules — every listed module must instantiate, carry a name section,
  // keep pure imports, stay under 8 MiB, and be loaded by the driver —
  // are exactly the rules the corpus teaches refusals FOR, so applying
  // them to the fixtures would fail the corpus for doing its job. The
  // module the driver really loads (`playground`) keeps every template
  // rule; `tests/corpus.test.ts` holds the corpus laws (pins, verdicts,
  // sizes, offline). The template owner should weigh this fork at review.
  const modules =
    manifest.wasm && typeof manifest.wasm === "object" && !Array.isArray(manifest.wasm) ? (manifest.wasm as { [k: string]: { path?: Json } }) : {};
  const DRIVER_LOADED = ["playground"];
  let wasmBytes = 0;
  for (const [name, m] of Object.entries(modules)) {
    if (typeof m.path !== "string" || !exists(m.path)) {
      add("tehas-plugin.json", `wasm.${name}.path`, `${String(m.path)} does not exist`, "run bin/build, or remove the module from wasm");
      continue;
    }
    const bytes = fs.readFileSync(path.join(root, m.path));
    wasmBytes += bytes.length;
    if (!DRIVER_LOADED.includes(name)) continue; // a teaching fixture: measured by tests/corpus.test.ts, not here
    if (bytes.length > 8 * 1024 * 1024) add(m.path, "(file)", "is over 8 MiB", "make the module smaller");
    let mod: WebAssembly.Module;
    try {
      mod = new WebAssembly.Module(bytes);
    } catch (e) {
      add(m.path, "(file)", `is not a valid module: ${e instanceof Error ? e.message : String(e)}`, "rebuild it with bin/build");
      continue;
    }
    if (WebAssembly.Module.customSections(mod, "name").length === 0)
      add(m.path, "name section", "is missing; a stripped module is refused", "build with strip = false");
    for (const i of WebAssembly.Module.imports(mod)) {
      if (!(i.module === "wasi_snapshot_preview1" || (i.module === "env" && i.name === "abort")))
        add(m.path, `import ${i.module}.${i.name}`, "is not pure compute", "import nothing, or only a null WASI preview 1 or env.abort");
    }
  }
  if (wasmBytes > 32 * 1024 * 1024) add("dist/wasm/", "(files)", "are over 32 MiB together", "make the modules smaller");

  // Grants: each declared grant used, each used call granted.
  // Every file under dist/driver/, at any depth, is read, and anything that
  // is not a .js file there is refused: a check must not be blind to a file
  // the operator would load.
  // Links are never followed: git keeps the link, not what it points at.
  // This imitates the platform's own walk (tehas-factory
  // console/attach/src/plugin_files.rs: symlink_metadata, no link followed),
  // and bin/build's walk does the same; keep the three alike.
  const driverFiles: string[] = [];
  const walk = (rel: string) => {
    for (const name of fs.readdirSync(path.join(root, "dist/driver", rel)).sort()) {
      const r = rel ? `${rel}/${name}` : name;
      const st = fs.lstatSync(path.join(root, "dist/driver", r));
      if (st.isSymbolicLink()) add(`dist/driver/${r}`, "(file)", "is a link, which no check follows", "make it a plain file");
      else if (st.isDirectory()) walk(r);
      else if (!st.isFile() || !r.endsWith(".js"))
        add(`dist/driver/${r}`, "(file)", "is not a .js module, so no check reads it and the operator won't load it", "build it to .js, or remove it");
      else driverFiles.push(r);
    }
  };
  if (fs.existsSync(path.join(root, "dist/driver"))) walk("");
  // Every other part the operator runs (a run.module entry, a shim) is read
  // for grant fit too: every tehas call in dist/ must be covered (spec part
  // 3). bin/build checks those parts' files; here only their .js is read.
  const runFiles: string[] = [];
  const walkRun = (rel: string) => {
    for (const name of fs.readdirSync(path.join(root, "dist", rel)).sort()) {
      const r = `${rel}/${name}`;
      const st = fs.lstatSync(path.join(root, "dist", r));
      if (st.isDirectory() && !st.isSymbolicLink()) walkRun(r);
      else if (st.isFile() && r.endsWith(".js")) runFiles.push(r);
    }
  };
  if (fs.existsSync(path.join(root, "dist")))
    for (const top of fs.readdirSync(path.join(root, "dist")).sort()) {
      if (["driver", "view", "vendor", "wasm"].includes(top)) continue;
      if (fs.lstatSync(path.join(root, "dist", top)).isDirectory()) walkRun(top);
    }
  const driverText = [...driverFiles.map((f) => read(`dist/driver/${f}`)), ...runFiles.map((f) => read(`dist/${f}`))].join("\n");
  // Each grant the schema knows, and what uses it. A grant with no rule here
  // is refused, so a new grant needs its rule before any plugin can ask it.
  const actions = manifest.actions && typeof manifest.actions === "object" && !Array.isArray(manifest.actions) ? Object.keys(manifest.actions) : [];
  const usesGit = /\bgit\.\w+\(/.test(driverText);
  const usesModel = /\bmodel\.chat\(/.test(driverText);
  // The scope is what the operator runs, never a view: a view can't reach
  // an input. bin/build lets a view import only Solid, its own files and
  // its verified dist/vendor/ libraries, never
  // `tehas`, and sim/stub/register.ts wires the stub's fs behind the driver
  // only, so a view's data comes over its port and nothing else.
  // Each input the driver reads, by its literal path: a feed:<name> or
  // live:<name> grant covers exactly "/feed/<name>.json" or
  // "/live/<name>.json". A path built at run time can't be checked against a
  // grant, so it is refused here.
  const inputReads = { feed: new Set<string>(), live: new Set<string>() };
  for (const kind of ["feed", "live"] as const) {
    const word = kind === "feed" ? "feed" : "live input";
    for (const m of driverText.matchAll(new RegExp(`["'\`](\\/${kind}\\/[^"'\`]*)["'\`]`, "g"))) {
      const p = m[1] ?? "";
      const name = new RegExp(`^/${kind}/([a-z-]{1,16})\\.json$`).exec(p)?.[1];
      if (p.includes("${"))
        add(
          "dist/driver",
          `fs on /${kind}`,
          `the driver builds a /${kind}/ path at run time (${p})`,
          `name each ${word} as the literal "/${kind}/<name>.json"`,
        );
      else if (!name)
        add("dist/driver", `fs on /${kind}`, `"${p}" is no ${word} path`, `a ${word} is read at "/${kind}/<name>.json", <name> as in its ${kind}:<name> grant`);
      else if (kind === "live" && !LIVE_NAMES.includes(name))
        add("dist/driver", "fs on /live", `"${p}" names no live input`, `read one of ${LIVE_NAMES.map((n) => `/live/${n}.json`).join(", ")}`);
      else {
        inputReads[kind].add(name);
        if (!asks.includes(`${kind}:${name}`))
          add("tehas-plugin.json", "asks", `the driver reads /${kind}/${name}.json, which no grant covers`, `add "${kind}:${name}" to asks`);
      }
    }
  }
  const RULES: { grant: RegExp; uses: (a: string) => boolean; unused: string }[] = [
    { grant: /^view:/, uses: (a) => views.some((v) => v.id === a.slice(5)), unused: "no entry in views has that id" },
    { grant: /^skill:/, uses: (a) => skills.some((s) => s.id === a.slice(6)), unused: "no path in skills is in that folder" },
    { grant: /^action:/, uses: (a) => actions.includes(a.slice(7)), unused: "no entry in actions has that id" },
    { grant: /^hook:/, uses: (a) => hooks.some((h) => h.at === a), unused: "no entry in hooks is at that point" },
    { grant: /^(clock|every):/, uses: () => /["']clock["']/.test(driverText), unused: 'the driver handles no ctx.trigger "clock"' },
    { grant: /^feed:/, uses: (a) => inputReads.feed.has(a.slice(5)), unused: 'the driver names no "/feed/<name>.json" for it' },
    { grant: /^live:/, uses: (a) => inputReads.live.has(a.slice(5)), unused: 'the driver names no "/live/<name>.json" for it' },
    { grant: /^keep$/, uses: () => /["'`]\/state(\/|["'`])/.test(driverText), unused: "the driver names no /state path" },
    {
      grant: /^product$/,
      uses: () => usesGit || /["'`]\/(product|work)(\/|["'`])/.test(driverText),
      unused: "the driver calls no git.* and reads no /product path",
    },
    {
      grant: /^history$/,
      uses: () => usesGit || /["'`]\/(product|work|history)(\/|["'`])/.test(driverText),
      unused: "the driver calls no git.* and reads no /product or /history path",
    },
    { grant: /^issue:draft$/, uses: () => /["'`]\/out\/_tehas\/draft\.json["'`]/.test(driverText), unused: 'the driver writes no "/out/_tehas/draft.json"' },
    { grant: /^issue:advisory$/, uses: () => false, unused: "no host function of the 2.0.0 world files an advisory, and only an admin gives it" },
    { grant: /^model:[0-9]+$/, uses: () => usesModel, unused: "the driver calls no model.chat" },
    { grant: /^model:images$/, uses: () => usesModel && asks.some((x) => /^model:[0-9]+$/.test(x)), unused: "it needs model.chat and a model:<tokens> grant" },
    {
      grant: /^viewer:login$/,
      uses: () => /\bviewer\b/.test(driverText) && actions.length > 0,
      unused: "only a press's run gets ctx.viewer, and the driver reads none",
    },
    { grant: /^menu$/, uses: () => views.some((v) => v.open === "page"), unused: 'a menu entry opens a view with open "page", and there is none' },
    { grant: /^view$/, uses: () => false, unused: "name each view instead: view:<id>" },
    { grant: /^record$/, uses: () => false, unused: "no host function of this spec revision writes a record" },
  ];
  const unusedWhy = (a: string): string | null => {
    const rule = RULES.find((r) => r.grant.test(a));
    if (!rule) return "this validator has no rule for it";
    return rule.uses(a) ? null : rule.unused;
  };
  asks.forEach((a, i) => {
    if (!readable(a) || malformed.has(i)) return;
    const why = unusedWhy(a);
    if (why) add("tehas-plugin.json", `asks[${i}]`, `"${a}" is declared but no part uses it (${why})`, "remove it from asks, or add the part that uses it");
  });
  // A press's ctx does not say which action it is (api/plugin-ctx.schema.json
  // has no action member), so the driver cannot name an action and nothing
  // here can check that it handles one. A plugin with one action takes every
  // press for it.
  for (const m of driverText.matchAll(/\bwasm\.load\(\s*["'`]([^"'`]+)["'`]/g)) {
    if (m[1] && !(m[1] in modules))
      add("tehas-plugin.json", "wasm", `the driver loads the module "${m[1]}", which the manifest does not list`, `list it under wasm.${m[1]}`);
  }
  for (const name of DRIVER_LOADED) {
    // The fork above: only the module the driver really loads must be
    // loaded; the corpus fixtures teach refusals and are never loaded.
    if (!new RegExp(`\\bwasm\\.load\\(\\s*["'\`]${name}["'\`]`).test(driverText))
      add("tehas-plugin.json", `wasm.${name}`, "is listed but the driver never loads it", "remove it from wasm, or load it");
  }
  for (const c of CALLS) {
    if (c.call.test(driverText) && !c.needs(asks))
      add("tehas-plugin.json", "asks", `the driver calls ${c.name}, which no grant covers`, `add "${c.grant}" to asks`);
  }

  // .tehas/architecture.toml: every glob a check names matches a file, read with
  // architecture.py's own matcher, so a check copied from another plugin
  // cannot hold by checking nothing.
  try {
    const empty = JSON.parse(execFileSync("python3", ["-I", "-c", EMPTY_GLOBS, root], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })) as [
      string,
      string,
    ][];
    for (const [id, glob] of empty)
      add(
        ".tehas/architecture.toml",
        `check ${id}`,
        `the glob "${glob}" matches no file, so the check holds by checking nothing`,
        "name the files it should check, or remove the glob",
      );
  } catch (e) {
    const why = (e as { stderr?: string }).stderr?.trim().split("\n").pop() || String(e);
    add(".tehas/architecture.toml", "files", `its globs could not be checked (${why})`, "fix what it names");
  }

  // AGENTS.md's opening says what the repository is. A plugin other than the
  // example that still has the example's opening tells every agent that reads
  // it that its code is a sample, not to be extended.
  if (
    manifest.name !== "example" &&
    exists("AGENTS.md") &&
    /<!-- opening -->[\s\S]*?the example plugin, and the template[\s\S]*?<!-- \/opening -->/.test(read("AGENTS.md"))
  )
    add(
      "AGENTS.md",
      "opening",
      "still says this repository is the example plugin",
      "write this plugin's own opening between the opening markers, as bin/new does",
    );
  for (const f of ["README.md", "AGENTS.md"])
    if (manifest.name !== "example" && exists(f) && read(f).includes("<!-- example-only -->"))
      add(f, "example-only", "still holds the example's own text", "remove each <!-- example-only --> block, as bin/new does");

  // .tehas/tehas.toml, read with Python's TOML reader (architecture.py checks it too).
  try {
    const toml = JSON.parse(
      execFileSync(
        "python3",
        ["-I", "-c", "import json,sys,tomllib;print(json.dumps(tomllib.load(open(sys.argv[1],'rb'))))", path.join(root, ".tehas", "tehas.toml")],
        {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        },
      ),
    ) as { [k: string]: { [k: string]: Json } };
    const st = toml.standard ?? {};
    if (st.url !== "https://github.com/tehas-app/tehas-standard")
      add(".tehas/tehas.toml", "standard.url", `is ${JSON.stringify(st.url)}`, 'write url = "https://github.com/tehas-app/tehas-standard"');
    if (typeof st.version !== "string" || !/^(v3(\.[1-9][0-9]*)?|std4(\.(0|[1-9][0-9]*))?)$/.test(st.version))
      add(
        ".tehas/tehas.toml",
        "standard.version",
        `is ${JSON.stringify(st.version)}`,
        'write version = "std4" (a plugin of ours follows std4 or a stamp of it, or v3 or a minor of it)',
      );
    const allowed: Record<string, string> = { typescript: "7.x", rust: "1.x" };
    for (const [k, v] of Object.entries(toml.platform ?? {})) {
      if (!(k in allowed)) add(".tehas/tehas.toml", `platform.${k}`, "is not a known toolchain", `remove it; known are ${Object.keys(allowed).join(", ")}`);
      else if (v !== allowed[k]) add(".tehas/tehas.toml", `platform.${k}`, `is ${JSON.stringify(v)}`, `write ${k} = "${allowed[k]}"`);
    }
    if (exists("src/wasm") && !toml.platform?.rust)
      add(".tehas/tehas.toml", "platform.rust", "is not declared, but src/wasm/ holds Rust", 'write rust = "1.x" under [platform]');
    if (!exists("src/wasm") && toml.platform?.rust) add(".tehas/tehas.toml", "platform.rust", "is declared, but nothing here is Rust", "remove the rust line");
    if (toml.platform?.typescript !== "7.x") add(".tehas/tehas.toml", "platform.typescript", "is not declared", 'write typescript = "7.x" under [platform]');
  } catch (e) {
    add(
      ".tehas/tehas.toml",
      "(file)",
      `cannot be read as TOML: ${(e as { stderr?: string }).stderr?.trim().split("\n").pop() ?? String(e)}`,
      "write valid TOML",
    );
  }

  // tsconfig: strict in the base, and no config turns it off.
  for (const f of fs
    .readdirSync(root)
    .filter((n) => /^tsconfig(\..+)?\.json$/.test(n))
    .sort()) {
    let c: { extends?: string; compilerOptions?: Record<string, Json> };
    try {
      c = JSON.parse(read(f)) as typeof c;
    } catch {
      add(f, "(file)", "cannot be read as JSON", "write valid JSON");
      continue;
    }
    const o = c.compilerOptions ?? {};
    const base = f === "tsconfig.base.json";
    if (!base && c.extends !== "./tsconfig.base.json") add(f, "extends", "does not extend the strict base", 'write "extends": "./tsconfig.base.json"');
    for (const k of ["strict", "noUncheckedIndexedAccess", "noEmitOnError"]) {
      if (base && o[k] !== true) add(f, `compilerOptions.${k}`, "is not true", `set "${k}": true`);
    }
    // The strict family: none may be turned off, in the base or any config.
    for (const k of STRICT_FAMILY) {
      if (o[k] === false) add(f, `compilerOptions.${k}`, "turns a strict check off", `remove "${k}"`);
    }
  }

  // package.json: exact pins, a lockfile that agrees, TypeScript 7.x.
  const pkg = JSON.parse(read("package.json")) as { devDependencies?: Record<string, string>; dependencies?: Record<string, string> };
  if (pkg.dependencies && Object.keys(pkg.dependencies).length)
    add(
      "package.json",
      "dependencies",
      "a plugin ships no npm dependencies",
      "move build and test tools to devDependencies; bundle a library into dist/vendor/",
    );
  const lock = exists("package-lock.json") ? (JSON.parse(read("package-lock.json")) as { packages?: Record<string, { version?: string }> }) : null;
  if (!lock) add("package-lock.json", "(file)", "is missing", "run npm install and commit the lockfile");
  for (const [name, v] of Object.entries(pkg.devDependencies ?? {})) {
    if (!/^\d+\.\d+\.\d+$/.test(v))
      add("package.json", `devDependencies.${name}`, `"${v}" is not an exact version`, "pin one version, as 1.2.3, and run npm install");
    else if (lock && lock.packages?.[`node_modules/${name}`]?.version !== v)
      add("package-lock.json", `packages.node_modules/${name}`, `does not hold ${v}`, "run npm install");
  }
  const ts = pkg.devDependencies?.typescript;
  if (!ts?.startsWith("7."))
    add("package.json", "devDependencies.typescript", `is ${ts ?? "missing"}, not 7.x`, 'pin "typescript": "7.0.2", the version tehas pins');

  // Workflows pin every action by its full commit sha.
  const wf = ".github/workflows";
  if (exists(wf)) {
    for (const f of fs
      .readdirSync(path.join(root, wf))
      .filter((n) => n.endsWith(".yml"))
      .sort()) {
      read(`${wf}/${f}`)
        .split("\n")
        .forEach((line, i) => {
          const m = /^\s*-?\s*uses:\s*([^\s#]+)/.exec(line);
          if (m?.[1] && !/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(m[1]))
            add(`${wf}/${f}`, `line ${i + 1}`, `${m[1]} is not pinned by sha`, "pin the action by its full commit sha, with the tag in a comment");
        });
    }
  }

  return out;
}

if (process.argv[1] && import.meta.filename === path.resolve(process.argv[1])) {
  const problems = check(path.resolve(process.argv[2] ?? "."));
  for (const p of problems) console.log(say(p));
  process.exitCode = problems.length ? 1 : 0;
}
