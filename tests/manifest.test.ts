// The manifest as the factory reads it: schema/ holds tehas-factory's
// api/plugin-manifest.schema.json and its fixtures, copied byte for byte
// at a known commit, and every fixture gets the factory's verdict here.
//
// TODO(#3297, #3301): tehas plugin check reads the manifest once it ships,
// and schema/ goes.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { manifestProblems, parseManifest, say, validateSchema } from "../scripts/validate.ts";
import { root } from "../sim/root.ts";

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

const schemaDir = path.join(root, "schema");
const schema = JSON.parse(fs.readFileSync(path.join(schemaDir, "manifest.schema.json"), "utf8")) as { [k: string]: Json };
const fixtures = path.join(schemaDir, "fixtures/manifest");

/** The manifest problems of a fixture's text, or why it is not JSON. */
function verdict(text: string): string[] {
  let v: Json;
  try {
    v = parseManifest(text);
  } catch (e) {
    return [`tehas-plugin.json: (file): cannot be read as JSON: ${e instanceof Error ? e.message : String(e)}`];
  }
  return manifestProblems(v, schema).map(say);
}

const files = (dir: string): string[] =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join("/"))
    .sort();

test("schema/ is the factory's copy, by the sha256 recorded for each file", () => {
  const recorded = fs
    .readFileSync(path.join(schemaDir, "factory.sha256"), "utf8")
    .trimEnd()
    .split("\n")
    .map((line) => {
      const m = /^([0-9a-f]{64}) {2}(\S+)$/.exec(line);
      assert.ok(m, `factory.sha256: "${line}" is no sha256sum line`);
      return [m[2] ?? "", m[1] ?? ""] as const;
    });
  assert.deepEqual(
    recorded.map(([f]) => f),
    files(schemaDir).filter((f) => f !== "factory.sha256" && f !== "README.md"),
    "factory.sha256 lists every file of schema/ but itself and README.md, sorted",
  );
  for (const [f, sha] of recorded) {
    const got = createHash("sha256")
      .update(fs.readFileSync(path.join(schemaDir, f)))
      .digest("hex");
    assert.equal(got, sha, `schema/${f} is not the factory's copy`);
  }
});

test("every valid fixture of the factory is read with no problem", () => {
  const valid = files(path.join(fixtures, "valid"));
  assert.ok(valid.length > 0);
  for (const f of valid) assert.deepEqual(verdict(fs.readFileSync(path.join(fixtures, "valid", f), "utf8")), [], f);
});

test("every invalid fixture of the factory is refused, and each is a named case", () => {
  const dir = path.join(fixtures, "invalid");
  const cases = JSON.parse(fs.readFileSync(path.join(dir, "cases.json"), "utf8")) as Record<string, string[]>;
  assert.deepEqual(
    Object.keys(cases).sort(),
    files(dir).filter((f) => f !== "cases.json"),
  );
  for (const f of Object.keys(cases)) {
    const p = verdict(fs.readFileSync(path.join(dir, f), "utf8"));
    assert.ok(p.length > 0, `${f} was read; the factory refuses it: ${cases[f]?.join("; ")}`);
    for (const reason of cases[f] ?? [])
      assert.ok(
        // tehas names a list, asks; this validator, the item, asks[0].
        p.some((x) => [": ", "["].some((end) => x.startsWith(`tehas-plugin.json: ${caseField(reason)}${end}`))),
        `${f}: refused, but not for "${reason}":\n${p.join("\n")}`,
      );
  }
});

/** The field a reason of cases.json leads with, as this validator names it. */
function caseField(reason: string): string {
  if (reason.startsWith("the manifest is not JSON")) return "(file)";
  if (reason === "the manifest is not a JSON object") return "(top)";
  // tehas writes a name in brackets, actions[refresh]; this validator, actions.refresh.
  return (/^[^\s:]+/.exec(reason)?.[0] ?? "").replace(/\[([^\]0-9][^\]]*)\]/g, ".$1");
}

test("the example's own manifest is read with no problem", () => {
  assert.deepEqual(verdict(fs.readFileSync(path.join(root, "tehas-plugin.json"), "utf8")), []);
});

/** The schema problems of `v` under `s`. */
function under(s: { [k: string]: Json }, v: Json): string[] {
  const out: string[] = [];
  validateSchema(v, s, "", out);
  return out;
}

test("the schema keywords the factory's schema uses: allOf, not, anyOf and contains", () => {
  const path = { type: "string", allOf: [{ pattern: "^dist/" }, { not: { pattern: "\\.\\." } }] };
  assert.deepEqual(under(path, "dist/a.js"), []);
  assert.equal(under(path, "src/a.js").length, 1);
  assert.equal(under(path, "dist/../a.js").length, 1);
  const noHttp = { not: { anyOf: [{ required: ["adapter"] }, { properties: { asks: { contains: { const: "http" } } }, required: ["asks"] }] } };
  assert.deepEqual(under(noHttp, { asks: ["keep"] }), []);
  assert.equal(under(noHttp, { asks: ["keep", "http"] }).length, 1);
  assert.equal(under(noHttp, { adapter: {} }).length, 1);
  assert.equal(under({ type: "array", contains: { const: 1 } }, [2, 3]).length, 1);
  assert.deepEqual(under({ type: "array", contains: { const: 1 } }, [2, 1]), []);
});

test("the schema keywords the factory's schema uses: if, then and else", () => {
  // Parsed, as a schema file is: a then key in an object literal reads as a promise to lint.
  const s = JSON.parse(
    '{"type": "object", "allOf": [{"if": {"properties": {"kind": {"const": "adapter"}}, "required": ["kind"]}, "then": {"required": ["adapter"]}, "else": {"not": {"required": ["adapter"]}}}]}',
  ) as { [k: string]: Json };
  assert.deepEqual(under(s, { kind: "adapter", adapter: {} }), []);
  assert.deepEqual(under(s, { kind: "adapter" }), ["adapter: is missing"]);
  assert.deepEqual(under(s, {}), []);
  assert.equal(under(s, { adapter: {} }).length, 1);
});

test("the schema keywords the factory's schema uses: dependentSchemas, maxProperties and minItems", () => {
  const s = {
    type: "object",
    properties: { views: { type: "array", minItems: 1 }, actions: { type: "object", maxProperties: 2 } },
    dependentSchemas: { driver: { required: ["timeout"] }, timeout: { required: ["driver"] } },
  };
  assert.deepEqual(under(s, { driver: "d", timeout: 60 }), []);
  assert.deepEqual(under(s, { driver: "d" }), ["timeout: is missing (driver needs it)"]);
  assert.deepEqual(under(s, { timeout: 60 }), ["driver: is missing (timeout needs it)"]);
  assert.deepEqual(under(s, { views: [] }), ["views: needs at least 1 items"]);
  assert.deepEqual(under(s, { actions: { a: 1, b: 2, c: 3 } }), ["actions: has more than 2 fields"]);
});

test("a keyword applies only to its own type, and type says the type", () => {
  assert.deepEqual(under({ pattern: "^a" }, 3), []);
  assert.deepEqual(under({ type: "boolean" }, "yes"), [": must be true or false"]);
  assert.deepEqual(under({ type: "integer", minimum: 1 }, 0), [": is below 1"]);
});

/** The example's manifest, changed by `change`. */
function example(change: (m: { [k: string]: Json }) => void): { [k: string]: Json } {
  const m = JSON.parse(fs.readFileSync(path.join(root, "tehas-plugin.json"), "utf8")) as { [k: string]: Json };
  change(m);
  return m;
}
const problems = (m: Json) => manifestProblems(m, schema).map(say);
const views = (m: { [k: string]: Json }) => m.views as { [k: string]: Json }[];

test("a field named after an Object.prototype key is no field of the manifest, at the top or in a view", () => {
  for (const k of ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"]) {
    const top = example((m) => Object.defineProperty(m, k, { value: 1, enumerable: true }));
    assert.deepEqual(problems(top), [`tehas-plugin.json: ${k}: is not a field of the manifest; change it to what schema/manifest.schema.json allows`]);
    const view = example((m) => Object.defineProperty(views(m)[0], k, { value: "x", enumerable: true }));
    assert.deepEqual(problems(view), [
      `tehas-plugin.json: views[0].${k}: is not a field of the manifest; change it to what schema/manifest.schema.json allows`,
    ]);
  }
});
test("a skill's id is the folder that holds its file, and its file is a .md, as tehas reads them", () => {
  const nested = example((m) => {
    m.skills = ["skills/a/b/SKILL.md"];
    m.asks = (m.asks as string[]).filter((a) => !a.startsWith("skill:")).concat("skill:b");
  });
  assert.deepEqual(problems(nested), []);
  const notMd = example((m) => {
    m.skills = ["skills/a/notes.txt"];
    m.asks = (m.asks as string[]).filter((a) => !a.startsWith("skill:")).concat("skill:a");
  });
  assert.deepEqual(problems(notMd), ['tehas-plugin.json: skills[0]: "skills/a/notes.txt" is no .md file under skills/; name the skill\'s file <name>.md']);
  const bare = example((m) => {
    m.skills = ["skills/a/.md"];
    m.asks = (m.asks as string[]).filter((a) => !a.startsWith("skill:")).concat("skill:a");
  });
  assert.equal(problems(bare).length, 1);
});
test("a view or an action whose own shape is refused is not paired as well", () => {
  const badEntry = example((m) => {
    views(m)[1] = { id: "hello", entry: "dist/view/../x.html", open: "page" };
  });
  const p = problems(badEntry);
  assert.ok(
    p.every((x) => x.includes("views[1].entry")),
    p.join("\n"),
  );
  const badId = example((m) => {
    views(m)[1] = { id: "No", entry: "dist/view/index.html", open: "page" };
  });
  const q = problems(badId);
  assert.ok(
    q.every((x) => x.includes("views[1].id")),
    q.join("\n"),
  );
  const badAction = example((m) => {
    m.actions = { other: { label: "" } };
  });
  const r = problems(badAction);
  assert.ok(r.length > 0 && r.every((x) => x.includes("actions.other.label")), r.join("\n"));
});
test("an http ask in a plain plugin is named as tehas names it", () => {
  const m = example((m) => {
    m.asks = (m.asks as string[]).concat("http");
  });
  assert.deepEqual(problems(m), ["tehas-plugin.json: asks: http: only an adapter reaches the network; ask for http only in an adapter"]);
});

test("an adapter's block or runtime in a plain plugin, and a part in an adapter, are named as tehas names them", () => {
  const plugin = example((m) => {
    m.runtime = "component";
    m.adapter = {};
  });
  const p = problems(plugin);
  assert.ok(p.includes("tehas-plugin.json: adapter: the block is an adapter's, and this is a plugin; leave it to an adapter"), p.join("\n"));
  assert.ok(p.includes("tehas-plugin.json: runtime: component is an adapter's runtime, and this is a plugin; leave it to an adapter"), p.join("\n"));
  assert.ok(!p.some((x) => x.includes("(top)")), p.join("\n"));
  const adapter = example((m) => {
    m.kind = "adapter";
  });
  const q = problems(adapter);
  assert.ok(q.includes("tehas-plugin.json: views: an adapter has no views; take it out, or make this a plugin"), q.join("\n"));
  assert.ok(!q.some((x) => x.includes("(top)")), q.join("\n"));
});

type Obj = { [k: string]: Json };
const fix = "change it to what schema/manifest.schema.json allows";

test("an action's args is held to tehas's params rules", () => {
  const five = example((m) => {
    (m.actions as Obj).hello = { label: "Say hello", args: 5 };
  });
  const argsFix = "keep it to the closed schema tehas reads (scripts/params.ts)";
  assert.deepEqual(problems(five), [
    `tehas-plugin.json: actions.hello.args: the top level is not type object; ${argsFix}`,
    `tehas-plugin.json: actions.hello.args: the top level: expected a schema, an object; ${argsFix}`,
  ]);
  const open = example((m) => {
    (m.actions as Obj).hello = { label: "Say hello", args: { type: "object", properties: { q: { type: "string", pattern: "^a" } } } };
  });
  assert.deepEqual(problems(open), [
    `tehas-plugin.json: actions.hello.args: properties.q: pattern is not allowed; ${argsFix}`,
    `tehas-plugin.json: actions.hello.args: properties.q: a string needs maxLength; ${argsFix}`,
  ]);
  const bare = manifestProblems({ actions: { go: { label: "Go", args: 5 } }, asks: ["action:go"] }, schema);
  assert.ok(
    bare.some((p) => p.field === "actions.go.args"),
    bare.map(say).join("\n"),
  );
  const unasked = example((m) => {
    (m.actions as Obj).hello = { label: "Say hello", args: 5 };
    m.asks = (m.asks as string[]).filter((a) => a !== "action:hello");
  });
  assert.ok(
    problems(unasked).every((x) => x.includes("actions.hello.args")),
    problems(unasked).join("\n"),
  );
});

test("a label, an action's label, a library's version and solid are one line with no control character", () => {
  const line = (field: string) => `tehas-plugin.json: ${field}: a control character or a line break; write it on one line, with no control character`;
  assert.deepEqual(
    problems(
      example((m) => {
        m.label = "Say\nhi";
      }),
    ),
    [line("label")],
  );
  assert.deepEqual(
    problems(
      example((m) => {
        ((m.actions as Obj).inspect as Obj).label = "Say\thello";
      }),
    ),
    [line("actions.inspect.label")],
  );
  assert.deepEqual(
    problems(
      example((m) => {
        m.solid = "2.0.3\u0007";
      }),
    ),
    [line("solid")],
  );
  assert.deepEqual(
    problems(
      example((m) => {
        m.vendor = { lib: { version: "1.0.0 ", upstream: "npm:lib@1.0.0", files: {} } };
      }),
    ),
    [line("vendor.lib.version")],
  );
});

test("a module's, a library's and an origin's name is a word, as tehas reads it", () => {
  const word = (field: string) =>
    `tehas-plugin.json: ${field}: expected a name of a letter, then a-z, 0-9 and -; name it with a lowercase letter, then a-z, 0-9 and -, at most 64`;
  assert.deepEqual(
    problems(
      example((m) => {
        m.wasm = { My_Mod: { path: "dist/wasm/score.wasm" } };
      }),
    ),
    [word("wasm.My_Mod")],
  );
  assert.deepEqual(
    problems(
      example((m) => {
        m.vendor = { "left.pad": { version: "1.3.0", upstream: "npm:left-pad@1.3.0", files: {} } };
      }),
    ),
    [word("vendor.left.pad")],
  );
  assert.deepEqual(
    problems(
      example((m) => {
        m.view_wasm = { [`a${"b".repeat(64)}`]: { path: "dist/view/wasm/b.wasm" } };
      }),
    ),
    [word(`view_wasm.a${"b".repeat(64)}`)],
  );
});

test("a path has no . part and is at most 255 bytes, as tehas reads it", () => {
  const dot = (field: string, v: string) => `tehas-plugin.json: ${field}: ${JSON.stringify(v)} has a . part; take the ./ out of the path`;
  const withScore = (score: Obj) =>
    example((m) => {
      m.wasm = { score };
    });
  assert.deepEqual(problems(withScore({ path: "dist/wasm/./score.wasm" })), [dot("wasm.score.path", "dist/wasm/./score.wasm")]);
  assert.deepEqual(problems(withScore({ path: "dist/wasm/score.wasm", source: "src/./wasm/" })), [dot("wasm.score.source", "src/./wasm/")]);
  assert.deepEqual(
    problems(
      example((m) => {
        m.driver = "dist/./driver/main.js";
      }),
    ),
    [dot("driver", "dist/./driver/main.js")],
  );
  const long = `dist/wasm/${"a".repeat(250)}.wasm`;
  assert.deepEqual(problems(withScore({ path: long })), [`tehas-plugin.json: wasm.score.path: is over 255 bytes; shorten the path`]);
  const files = (f: string) =>
    example((m) => {
      m.vendor = { lib: { version: "1.0.0", upstream: "npm:lib@1.0.0", files: { [f]: "0".repeat(64) } } };
    });
  assert.deepEqual(problems(files("lib.js")), []);
  for (const f of ["./lib.js", "a/../lib.js", "a//lib.js", "lib js"])
    assert.deepEqual(
      problems(files(f)),
      [`tehas-plugin.json: vendor.lib.files.${f}: expected a path of letters, digits and ._-, with no . or ..; name the file by its path in the library`],
      f,
    );
});

test("asks and skills are named by their index in the list, a non-string kept in its place", () => {
  const asks = problems(
    example((m) => {
      m.asks = [1, "weather", ...(m.asks as string[])];
    }),
  );
  assert.ok(asks.includes(`tehas-plugin.json: asks[0]: must be a string; ${fix}`), asks.join("\n"));
  assert.ok(
    asks.some((x) => x.startsWith('tehas-plugin.json: asks[1]: unknown grant "weather"')),
    asks.join("\n"),
  );
  const skills = problems(
    example((m) => {
      m.skills = [1, "skills/a/SKILL.md"];
    }),
  );
  assert.ok(skills.includes(`tehas-plugin.json: skills[0]: must be a string; ${fix}`), skills.join("\n"));
  assert.ok(skills.includes('tehas-plugin.json: skills[1]: the skill "a" is not asked for; add "skill:a" to asks'), skills.join("\n"));
});

test("plugin and timeout written with a fraction or an exponent are no whole numbers, as serde_json reads them", () => {
  const text = fs.readFileSync(path.join(root, "tehas-plugin.json"), "utf8");
  assert.deepEqual(problems(parseManifest(text)), []);
  assert.deepEqual(problems(parseManifest(text.replace('"timeout": 60', '"timeout": 60.0'))), [`tehas-plugin.json: timeout: must be a whole number; ${fix}`]);
  assert.deepEqual(problems(parseManifest(text.replace('"timeout": 60', '"timeout": 6e1'))), [`tehas-plugin.json: timeout: must be a whole number; ${fix}`]);
  assert.deepEqual(problems(parseManifest(text.replace('"plugin": 2', '"plugin": 2.0'))), [`tehas-plugin.json: plugin: must be 2; ${fix}`]);
  // Only the top level's two: a bound in an action's args may be any number.
  const args = text.replace('"properties": {}', '"properties": {"n": {"type": "number", "maximum": 1.0}}');
  assert.notEqual(args, text);
  assert.deepEqual(problems(parseManifest(args)), []);
});
