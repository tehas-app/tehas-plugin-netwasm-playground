// bin/validate: the example passes, and each broken case fails with its own
// message naming the file, the field and the fix.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { grantProblems } from "../scripts/grants.ts";
import { check, KNOWN_GRANTS, STRICT_FAMILY, say } from "../scripts/validate.ts";
import { copyTree, edit, gitInit, lastLine, linkTools, nested, remove, sh } from "./tree.ts";

/** The problems after `change` on a fresh copy. */
function after(change: (dir: string) => void): string[] {
  const dir = copyTree();
  try {
    change(dir);
    return check(dir).map(say);
  } finally {
    remove(dir);
  }
}
const json = (dir: string, f: string, change: (v: Record<string, unknown>) => void) =>
  edit(dir, f, (s) => {
    const v = JSON.parse(s) as Record<string, unknown>;
    change(v);
    return JSON.stringify(v, null, 2);
  });
const asks = (v: Record<string, unknown>) => v.asks as string[];

test("the example has no problem", () => {
  assert.deepEqual(
    after(() => undefined),
    [],
  );
});

test("a bad manifest: the wrong spec version", () => {
  assert.deepEqual(
    after((d) =>
      json(d, "tehas-plugin.json", (v) => {
        v.plugin = 1;
      }),
    ),
    ["tehas-plugin.json: plugin: must be 2; change it to what schema/manifest.schema.json allows"],
  );
});

test("a bad manifest: a field the schema does not know", () => {
  assert.deepEqual(
    after((d) =>
      json(d, "tehas-plugin.json", (v) => {
        v.build = "Dockerfile";
      }),
    ),
    ["tehas-plugin.json: build: is not a field of the manifest; change it to what schema/manifest.schema.json allows"],
  );
});

test("a declared part whose file does not exist", () => {
  const p = after((d) =>
    json(d, "tehas-plugin.json", (v) => {
      const view = (v.views as { entry: string }[])[0];
      if (view) view.entry = "dist/view/gone.html";
    }),
  );
  assert.deepEqual(p, ["tehas-plugin.json: views[0].entry: dist/view/gone.html does not exist; run bin/build, or point it at the view's page in dist/view/"]);
});

test("a hook names its point as hook:<when>:<event> and its module in dist/driver/", () => {
  const p = after((d) =>
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("hook:after:change.offered", "hook:after:change.offered=deny", "hook:before:merge", "hook:after:pull-request.opened");
      v.hooks = [
        { at: "hook:after:change.offered", entry: "dist/driver/main.js" },
        { at: "hook:after:change.offered=deny", entry: "dist/driver/main.js" },
        { at: "hook:after:change.offered", entry: "dist/driver/gone.js" },
        { at: "hook:before:merge", entry: "dist/view/index.html" },
        { at: "hook:after:pull-request.opened", entry: "dist/driver/main.js" },
      ];
    }),
  );
  assert.equal(p.length, 4, p.join("\n"));
  assert.match(p[0] ?? "", /^tehas-plugin\.json: hooks\[1\]\.at: "hook:after:change\.offered=deny" does not match /);
  assert.match(p[1] ?? "", /^tehas-plugin\.json: asks\[6\]: unknown grant "hook:after:change\.offered=deny"; /);
  assert.match(p[2] ?? "", /^tehas-plugin\.json: hooks\[3\]\.entry: "dist\/view\/index\.html" does not match /);
  assert.equal(p[3], "tehas-plugin.json: hooks[2].entry: dist/driver/gone.js does not exist; run bin/build, or point it at the hook's module in dist/driver/");
});

test("a vendored library's upstream is npm:<name>@<version> or git:github.com/<owner>/<repo>@<commit>, nothing else", () => {
  const commit = "0123456789abcdef0123456789abcdef01234567";
  const good = [`npm:elkjs@0.9.3`, `npm:@xterm/xterm@5.5.0`, `npm:test-lib@1.0.0-rc.1`, `git:github.com/test-owner/test-repo.js@${commit}`];
  const bad = [
    "https://registry.npmjs.org/elkjs/-/elkjs-0.9.3.tgz",
    "npm:elkjs@^0.9.3",
    "npm:elkjs@01.02.03",
    "npm:elkjs@1.0.0-..",
    "npm:elkjs@1.0.0+build",
    "git:github.com/test-owner/test-repo@main",
    `git:example.com/a/b@${commit}`,
    `git:github.com/../..@${commit}`,
    `git:github.com/test-owner/.@${commit}`,
    `git:github.com/test_owner/test-repo@${commit}`,
  ];
  const p = after((d) =>
    json(d, "tehas-plugin.json", (v) => {
      v.vendor = Object.fromEntries([...good, ...bad].map((u, i) => [`lib${i}`, { version: "1.0.0", upstream: u, files: {} }]));
    }),
  );
  // The factory's schema refuses some, and the template's narrower form the rest.
  assert.deepEqual(p.map((x) => x.split(":")[1]?.trim()).sort(), bad.map((_, i) => `vendor.lib${good.length + i}.upstream`).sort(), p.join("\n"));
});

test("an unknown grant names the grants that are known", () => {
  const p = after((d) =>
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("net:app");
    }),
  );
  assert.deepEqual(p, [`tehas-plugin.json: asks[5]: unknown grant "net:app"; known: ${KNOWN_GRANTS}; ask only for a known grant`]);
});

// Every grant the schema knows that no part of the example uses, with its reason.
const UNUSED: [string, string][] = [
  ["product", "the driver calls no git.* and reads no /product path"],
  ["history", "the driver calls no git.* and reads no /product or /history path"],
  ["model:1000", "the driver calls no model.chat"],
  ["model:images", "it needs model.chat and a model:<tokens> grant"],
  ["record", "no host function of this spec revision writes a record"],
  ["view", "name each view instead: view:<id>"],
  ["files", "this validator has no rule for it"],
  ["tool:find", "this validator has no rule for it"],
  ["hook:after:change.offered", "no entry in hooks is at that point"],
  ["view:other", "no entry in views has that id"],
  ["skill:other", "no path in skills is in that folder"],
  ["action:other", "no entry in actions has that id"],
];

for (const [grant, why] of UNUSED) {
  test(`an unused grant: ${grant}`, () => {
    assert.deepEqual(
      after((d) =>
        json(d, "tehas-plugin.json", (v) => {
          asks(v).push(grant);
        }),
      ),
      [`tehas-plugin.json: asks[5]: "${grant}" is declared but no part uses it (${why}); remove it from asks, or add the part that uses it`],
    );
  });
}

test("an unused grant: menu, with no view that opens as a page", () => {
  const p = after((d) =>
    json(d, "tehas-plugin.json", (v) => {
      for (const view of v.views as { open: string }[]) view.open = "dock";
      asks(v).push("menu");
    }),
  );
  assert.deepEqual(p, [
    'tehas-plugin.json: asks[5]: "menu" is declared but no part uses it (a menu entry opens a view with open "page", and there is none); remove it from asks, or add the part that uses it',
  ]);
});

test("an unused grant: a feed the driver never reads", () => {
  const p = after((d) =>
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("feed:host");
    }),
  );
  assert.deepEqual(p, [
    'tehas-plugin.json: asks[5]: "feed:host" is declared but no part uses it (the driver names no "/feed/<name>.json" for it); remove it from asks, or add the part that uses it',
  ]);
});

const reads = (d: string, ...paths: string[]) =>
  edit(d, "dist/driver/main.js", (s) => `${s}\n${paths.map((p, i) => `export const feed${i} = ${p};`).join("\n")}\n`);

test("a /history read needs history, and history is used by one", () => {
  const without = after((d) => reads(d, '"/history/head.json"'));
  assert.equal(without.length, 1, without.join("\n"));
  assert.match(without[0] ?? "", /fs on \/history/);
  assert.match(without[0] ?? "", /history/);
  const withGrant = after((d) => {
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("history");
    });
    reads(d, '"/history/head.json"');
  });
  assert.deepEqual(withGrant, []);
});

test("grant fit reads every part the operator runs, not only dist/driver/", () => {
  const p = after((d) => {
    fs.mkdirSync(path.join(d, "dist/child"), { recursive: true });
    fs.writeFileSync(path.join(d, "dist/child/scan.js"), 'import { fs } from "tehas";\nexport const h = () => fs.read("/history/head.json");\n');
  });
  assert.equal(p.length, 1, p.join("\n"));
  assert.match(p[0] ?? "", /fs on \/history/);
});

test("a feed read with its grant is no problem", () => {
  const p = after((d) => {
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("feed:host");
    });
    reads(d, '"/feed/host.json"');
  });
  assert.deepEqual(p, []);
});

test("a feed read that its own grant does not cover, though another feed's does", () => {
  const p = after((d) => {
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("feed:host");
    });
    reads(d, '"/feed/host.json"', '"/feed/mesh.json"');
  });
  assert.deepEqual(p, ['tehas-plugin.json: asks: the driver reads /feed/mesh.json, which no grant covers; add "feed:mesh" to asks']);
});

test("a path that only starts like the feed is no read of it", () => {
  const p = after((d) => {
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("feed:host");
    });
    reads(d, '"/out/feed/host.json"', '"/feed/host.json/extra"');
  });
  assert.deepEqual(p, [
    'dist/driver: fs on /feed: "/feed/host.json/extra" is no feed path; a feed is read at "/feed/<name>.json", <name> as in its feed:<name> grant',
    'tehas-plugin.json: asks[5]: "feed:host" is declared but no part uses it (the driver names no "/feed/<name>.json" for it); remove it from asks, or add the part that uses it',
  ]);
});

test("a feed path built at run time is refused", () => {
  const p = after((d) => {
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("feed:host");
    });
    reads(d, "`/feed/${String(1)}.json`");
  });
  assert.ok(
    p.some((x) => x.startsWith("dist/driver: fs on /feed: the driver builds a /feed/ path at run time")),
    p.join("\n"),
  );
});

test("a check whose glob matches no file, as when it is copied from another plugin", () => {
  const p = after((d) => edit(d, ".tehas/architecture.toml", (s) => s.replace('"src/driver/corpus.ts", ', '"src/driver/gone.ts", ')));
  assert.deepEqual(p, [
    '.tehas/architecture.toml: check model-pure: the glob "src/driver/gone.ts" matches no file, so the check holds by checking nothing; name the files it should check, or remove the glob',
  ]);
});

test("a check's globs that cannot be read name why", () => {
  const p = after((d) => fs.rmSync(path.join(d, "scripts", "architecture.py")));
  assert.ok(
    p.includes(".tehas/architecture.toml: files: its globs could not be checked (scripts/architecture.py is missing); fix what it names"),
    p.join("\n"),
  );
});

test("a live input read with its grant, and one without", () => {
  const ok = after((d) => {
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("live:status");
    });
    reads(d, '"/live/status.json"');
  });
  assert.deepEqual(ok, []);
  const bad = after((d) => reads(d, '"/live/running.json"'));
  assert.deepEqual(bad, ['tehas-plugin.json: asks: the driver reads /live/running.json, which no grant covers; add "live:running" to asks']);
});

test("an unused grant: a live input the driver never reads", () => {
  const p = after((d) =>
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("live:status");
    }),
  );
  assert.deepEqual(p, [
    'tehas-plugin.json: asks[5]: "live:status" is declared but no part uses it (the driver names no "/live/<name>.json" for it); remove it from asks, or add the part that uses it',
  ]);
});

test("a feed grant does not cover a live path of the same name", () => {
  const p = after((d) => {
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("feed:status");
    });
    reads(d, '"/live/status.json"');
  });
  assert.deepEqual(p, [
    'tehas-plugin.json: asks: the driver reads /live/status.json, which no grant covers; add "live:status" to asks',
    'tehas-plugin.json: asks[5]: "feed:status" is declared but no part uses it (the driver names no "/feed/<name>.json" for it); remove it from asks, or add the part that uses it',
  ]);
});

test("a live grant does not cover a feed path of the same name", () => {
  const p = after((d) => {
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("live:status");
    });
    reads(d, '"/feed/status.json"');
  });
  assert.deepEqual(p, [
    'tehas-plugin.json: asks: the driver reads /feed/status.json, which no grant covers; add "feed:status" to asks',
    'tehas-plugin.json: asks[5]: "live:status" is declared but no part uses it (the driver names no "/live/<name>.json" for it); remove it from asks, or add the part that uses it',
  ]);
});

test("a live path that is malformed, or built at run time, is refused with live's words", () => {
  const p = after((d) => {
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("live:status");
    });
    reads(d, '"/live/status.json"', '"/live/status.json/extra"', "`/live/${String(1)}.json`");
  });
  assert.ok(
    p.includes(
      'dist/driver: fs on /live: "/live/status.json/extra" is no live input path; a live input is read at "/live/<name>.json", <name> as in its live:<name> grant',
    ),
    p.join("\n"),
  );
  assert.ok(
    p.some((x) => x.startsWith("dist/driver: fs on /live: the driver builds a /live/ path at run time")),
    p.join("\n"),
  );
});

test("a driver module in a subfolder is read: its feed read counts, and so does its missing grant", () => {
  const used = after((d) => {
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("feed:host");
    });
    fs.mkdirSync(path.join(d, "dist/driver/util"), { recursive: true });
    fs.writeFileSync(path.join(d, "dist/driver/util/read.js"), 'export const feed = "/feed/host.json";\n');
  });
  assert.deepEqual(used, []);
  const uncovered = after((d) => {
    fs.mkdirSync(path.join(d, "dist/driver/util"), { recursive: true });
    fs.writeFileSync(path.join(d, "dist/driver/util/read.js"), 'export const feed = "/feed/mesh.json";\n');
  });
  assert.deepEqual(uncovered, ['tehas-plugin.json: asks: the driver reads /feed/mesh.json, which no grant covers; add "feed:mesh" to asks']);
});

test("a file under dist/driver that is not .js is refused", () => {
  const p = after((d) => fs.writeFileSync(path.join(d, "dist/driver/old.mjs"), "export {};\n"));
  assert.deepEqual(p, ["dist/driver/old.mjs: (file): is not a .js module, so no check reads it and the operator won't load it; build it to .js, or remove it"]);
});

test("a link under dist/driver is refused and never followed", () => {
  const p = after((d) => {
    fs.writeFileSync(path.join(d, "outside.js"), "git.push(1);\n");
    fs.symlinkSync(path.join(d, "outside.js"), path.join(d, "dist/driver/out.js"));
    fs.symlinkSync("..", path.join(d, "dist/driver/loop"));
    fs.symlinkSync(path.join(d, "nowhere.js"), path.join(d, "dist/driver/dangling.js"));
  });
  assert.deepEqual(p, [
    "dist/driver/dangling.js: (file): is a link, which no check follows; make it a plain file",
    "dist/driver/loop: (file): is a link, which no check follows; make it a plain file",
    "dist/driver/out.js: (file): is a link, which no check follows; make it a plain file",
  ]);
});

test("a plugin other than the example that keeps the example's AGENTS.md opening", () => {
  const p = after((d) => {
    json(d, "tehas-plugin.json", (v) => {
      v.name = "demo";
    });
    edit(d, "AGENTS.md", (s) =>
      s.replace(
        /(<!-- opening -->\n)[\s\S]*?(\n<!-- \/opening -->)/,
        "$1This repository is a sample: the example plugin, and the template\nrepository new tehas plugins start from.$2",
      ),
    );
  });
  assert.ok(
    p.includes(
      "AGENTS.md: opening: still says this repository is the example plugin; write this plugin's own opening between the opening markers, as bin/new does",
    ),
    p.join("\n"),
  );
});

/** A skill's text without its frontmatter, so a test can put its own in front. */
const bare = (s: string) => s.replace(/^---\n[\s\S]*?\n---\n+/, "");

test("a skill's frontmatter: the two keys pass, any other and a bad list are refused, and the heading follows it", () => {
  const skill = "skills/audit/SKILL.md";
  const ok = after((d) => edit(d, skill, (s) => `---\ndescription: test-about\nchats: [obeya, wizard, assistant, plugin]\n---\n\n${bare(s)}`));
  assert.deepEqual(ok, []);
  const bad = after((d) => edit(d, skill, (s) => `---\ndescription: test-about\nchat: [obeya]\nchats: obeya\nentry: test-entry\n---\n${bare(s)}`));
  assert.deepEqual(bad, [
    `${skill}: frontmatter.chat: is no key a skill has; use description or chats (tehas-factory#3371)`,
    `${skill}: frontmatter.chats: "obeya" is no list of chat ids; write it as [obeya, wizard]`,
    `${skill}: frontmatter.entry: is no key a skill has; use description or chats (tehas-factory#3371)`,
  ]);
  const unknown = after((d) => edit(d, skill, (s) => `---\ndescription: test-about\nchats: [obeya, test-chat]\n---\n${bare(s)}`));
  assert.deepEqual(unknown, [`${skill}: frontmatter.chats: "test-chat" is no chat id; use obeya, wizard, assistant or plugin (floating spec 2.3)`]);
  const open = after((d) => edit(d, skill, (s) => `---\ndescription: test-about\n${bare(s)}`));
  assert.ok(
    open.includes(`${skill}: (file): opens a frontmatter block that never closes before the title; close it with a --- line, or remove it`),
    open.join("\n"),
  );
});

test("a skill's frontmatter: plain values only, each key once, description required, and the title right after", () => {
  const skill = "skills/audit/SKILL.md";
  const fm = (block: string) => after((d) => edit(d, skill, (s) => `---\n${block}---\n${bare(s)}`));
  assert.deepEqual(fm("description: test-about\n\nchats: [obeya]\n"), []);
  assert.deepEqual(fm("description: a: b\ndescription: c\n"), [
    `${skill}: frontmatter.description: "a: b" would not read as plain text; leave out ": ", " #" and a leading quote or bracket`,
    `${skill}: frontmatter.description: is given twice; give each key once`,
  ]);
  assert.deepEqual(fm('description: "quoted\n'), [
    `${skill}: frontmatter.description: ""quoted" would not read as plain text; leave out ": ", " #" and a leading quote or bracket`,
  ]);
  const empty = after((d) => edit(d, skill, (s) => `---\n---\n${bare(s)}`));
  assert.deepEqual(empty, [`${skill}: frontmatter.description: is missing; say what the skill is for in one line (the host shows it)`]);
  const late = after((d) => edit(d, skill, (s) => `---\ndescription: test-about\n---\ntext first\n${bare(s)}`));
  assert.ok(late.includes(`${skill}: line 4: does not start with a \`# \` heading; start the skill with its title as a \`# \` heading`), late.join("\n"));
  const crlf = after((d) => edit(d, skill, (s) => `---\r\ndescription: x\r\n---\r\n${bare(s)}`));
  assert.deepEqual(crlf, [`${skill}: (file): has CR line endings; save it with LF line endings`]);
});

test("a skill with no frontmatter is refused, as tehas refuses it, and the example's own pass", () => {
  const skill = "skills/audit/SKILL.md";
  assert.deepEqual(
    after(() => undefined),
    [],
  );
  const none = after((d) => edit(d, skill, bare));
  assert.deepEqual(none, [
    `${skill}: (file): has no frontmatter: tehas refuses a skill that does not open with a --- line; start it with --- description: ... --- (and chats: [plugin])`,
  ]);
});

test("a skill's body may not read as HTML, hold a setext heading or a link reference definition, and the skills fit 8192 bytes in all", () => {
  const skill = "skills/audit/SKILL.md";
  const body = (text: string) => after((d) => edit(d, skill, (s) => `${s}\n${text}\n`));
  const html = body("Open <b>bold</b> text, a <!-- note, a </p> and <?x?>.");
  assert.equal(html.length, 1, html.join("\n"));
  assert.match(
    html[0] ?? "",
    /^skills\/audit\/SKILL\.md: line \d+: has a < before a letter, \/ ! or \?, which tehas reads as HTML; write &lt; or name the thing in braces, such as \{name\}$/,
  );
  assert.deepEqual(body("A 2 < 3 and a 4 <= 5 stay fine, as does {name}."), []);
  assert.match(body("A title\n=======")[0] ?? "", /is a setext heading underline; use a # heading, or leave a blank line before the rule$/);
  assert.deepEqual(body("Some text\n\n---\n\nMore text"), [], "a rule after a blank line is no heading");
  assert.match(body("[ref]: https://example.invalid/x")[0] ?? "", /is a link reference definition, which tehas refuses; write the link inline$/);
  const big = after((d) => edit(d, skill, (s) => `${s}\n${"Plain words for the filler. ".repeat(260)}\n`));
  assert.ok(
    big.some((x) =>
      /^tehas-plugin\.json: skills: the skill files are \d+ bytes together, over 8192; shorten them: tehas takes at most 8192 bytes of skills in all$/.test(x),
    ),
    big.join("\n"),
  );
});

test("a /product read, or a root listing, with no product grant is refused, and a root listing counts as a use", () => {
  const uncovered = after((d) => edit(d, "dist/driver/main.js", (s) => `${s}\nexport const p = "/product/x.json";\n`));
  assert.ok(uncovered.includes('tehas-plugin.json: asks: the driver calls fs on /product, which no grant covers; add "product" to asks'), uncovered.join("\n"));
  const root = after((d) => {
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("product");
    });
    edit(d, "dist/driver/main.js", (s) => `${s}\nexport const p = "/product";\n`);
  });
  assert.deepEqual(root, []);
});

test("issue:advisory is never used: the 2.0.0 world has no call for it, and only an admin gives the word", () => {
  const unused = after((d) =>
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("issue:advisory");
    }),
  );
  assert.deepEqual(unused, [
    'tehas-plugin.json: asks[5]: "issue:advisory" is declared but no part uses it (no host function of the 2.0.0 world files an advisory, and only an admin gives it); remove it from asks, or add the part that uses it',
  ]);
  // A call of it is no host function any more, so no grant is asked for it.
  const call = after((d) => edit(d, "dist/driver/main.js", (s) => `${s}\nexport const f = (i) => i.issue.advisory({});\n`));
  assert.deepEqual(call, []);
  for (const word of ["model", "issue:bug"]) {
    const p = after((d) =>
      json(d, "tehas-plugin.json", (v) => {
        asks(v).push(word);
      }),
    );
    assert.ok(
      p.some((x) => x.includes(`unknown grant "${word}"`)),
      `${word}\n${p.join("\n")}`,
    );
  }
});

test("issue:draft: unused unless the driver names the draft, and the draft needs the grant", () => {
  const unused = after((d) =>
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("issue:draft");
    }),
  );
  assert.deepEqual(unused, [
    'tehas-plugin.json: asks[5]: "issue:draft" is declared but no part uses it (the driver writes no "/out/_tehas/draft.json"); remove it from asks, or add the part that uses it',
  ]);
  const uncovered = after((d) => edit(d, "dist/driver/main.js", (s) => `${s}\nexport const draft = "/out/_tehas/draft.json";\n`));
  assert.ok(
    uncovered.includes('tehas-plugin.json: asks: the driver calls the draft (/out/_tehas/draft.json), which no grant covers; add "issue:draft" to asks'),
    uncovered.join("\n"),
  );
  const clean = after((d) => {
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("issue:draft");
    });
    edit(d, "dist/driver/main.js", (s) => `${s}\nexport const draft = "/out/_tehas/draft.json";\n`);
  });
  assert.deepEqual(clean, []);
});

test("a plugin other than the example that keeps an example-only block", () => {
  const p = after((d) => {
    json(d, "tehas-plugin.json", (v) => {
      v.name = "demo";
    });
    edit(d, "README.md", (s) => `${s}\n<!-- example-only -->\nx\n<!-- /example-only -->\n`);
  });
  assert.ok(p.includes("README.md: example-only: still holds the example's own text; remove each <!-- example-only --> block, as bin/new does"), p.join("\n"));
});

test("an action that is not asked for", () => {
  const p = after((d) =>
    json(d, "tehas-plugin.json", (v) => {
      v.asks = asks(v).filter((a) => a !== "action:inspect");
    }),
  );
  assert.deepEqual(p, ['tehas-plugin.json: actions.inspect: the action "inspect" is not asked for; add "action:inspect" to asks']);
});

test("a host call no grant covers", () => {
  assert.deepEqual(
    after((d) =>
      json(d, "tehas-plugin.json", (v) => {
        v.asks = asks(v).filter((a) => a !== "keep");
      }),
    ),
    ['tehas-plugin.json: asks: the driver calls fs on /state, which no grant covers; add "keep" to asks'],
  );
});

test("a skill that is missing, and one that is not well formed", () => {
  assert.deepEqual(
    after((d) => fs.rmSync(path.join(d, "skills/audit/SKILL.md"))),
    ["tehas-plugin.json: skills[0]: skills/audit/SKILL.md does not exist; write the skill file, or remove the entry"],
  );
  assert.deepEqual(
    after((d) => edit(d, "skills/audit/SKILL.md", (s) => s.replace(/^# /m, ""))),
    ["skills/audit/SKILL.md: line 6: does not start with a `# ` heading; start the skill with its title as a `# ` heading"],
  );
});

test("a bad .tehas/tehas.toml", () => {
  assert.deepEqual(
    after((d) => edit(d, ".tehas/tehas.toml", (s) => s.replace('version = "std4"', 'version = "v9"').replace('typescript = "7.x"', 'typescript = "5.x"'))),
    [
      '.tehas/tehas.toml: standard.version: is "v9"; write version = "std4" (a plugin of ours follows std4 or a stamp of it, or v3 or a minor of it)',
      '.tehas/tehas.toml: platform.typescript: is "5.x"; write typescript = "7.x"',
      '.tehas/tehas.toml: platform.typescript: is not declared; write typescript = "7.x" under [platform]',
    ],
  );
});

test("a .tehas/tehas.toml that goes back to v2, and one at a minor of v3", () => {
  assert.deepEqual(
    after((d) => edit(d, ".tehas/tehas.toml", (s) => s.replace('version = "std4"', 'version = "v2"'))),
    ['.tehas/tehas.toml: standard.version: is "v2"; write version = "std4" (a plugin of ours follows std4 or a stamp of it, or v3 or a minor of it)'],
  );
  assert.deepEqual(
    after((d) => edit(d, ".tehas/tehas.toml", (s) => s.replace('version = "std4"', 'version = "v3.1"'))),
    [],
  );
});

for (const flag of STRICT_FAMILY) {
  for (const config of ["tsconfig.base.json", "tsconfig.driver.json", "tsconfig.view.json", "tsconfig.tests.json"]) {
    test(`a loose tsconfig: ${flag} false in ${config}`, () => {
      const p = after((d) =>
        json(d, config, (v) => {
          v.compilerOptions = { ...(v.compilerOptions as object), [flag]: false };
        }),
      );
      assert.ok(p.includes(`${config}: compilerOptions.${flag}: turns a strict check off; remove "${flag}"`), p.join("\n"));
    });
  }
}

test("an unpinned dependency, and TypeScript that is not 7.x", () => {
  assert.deepEqual(
    after((d) =>
      json(d, "package.json", (v) => {
        (v.devDependencies as Record<string, string>).typescript = "^5.9.3";
      }),
    ),
    [
      'package.json: devDependencies.typescript: "^5.9.3" is not an exact version; pin one version, as 1.2.3, and run npm install',
      'package.json: devDependencies.typescript: is ^5.9.3, not 7.x; pin "typescript": "7.0.2", the version tehas pins',
    ],
  );
});

test("an action not pinned by sha", () => {
  const p = after((d) => edit(d, ".github/workflows/check.yml", (s) => s.replace(/actions\/checkout@[0-9a-f]{40}/, "actions/checkout@v7")));
  assert.equal(p.length, 1);
  assert.match(p[0] ?? "", /^\.github\/workflows\/check\.yml: line \d+: actions\/checkout@v7 is not pinned by sha; /);
});

test("bin/validate says ready on the example", { skip: nested && "inside bin/validate" }, () => {
  const dir = copyTree();
  try {
    linkTools(dir);
    gitInit(dir);
    const r = sh(dir, "bin/validate");
    assert.equal(lastLine(r.out), "ready", r.out + r.err);
    assert.equal(r.status, 0);
  } finally {
    remove(dir);
  }
});

test("bin/validate names a broken test as the first thing to fix", { skip: nested && "inside bin/validate" }, () => {
  const dir = copyTree();
  try {
    linkTools(dir);
    fs.writeFileSync(
      path.join(dir, "tests/broken.test.ts"),
      'import assert from "node:assert/strict";\nimport { test } from "node:test";\n\ntest("a broken test", () => assert.equal(1, 2));\n',
    );
    gitInit(dir);
    const r = sh(dir, "bin/validate");
    assert.equal(r.status, 1, r.out + r.err);
    assert.equal(lastLine(r.out), "not ready: tests: a broken test");
  } finally {
    remove(dir);
  }
});

test("bin/validate refuses a tracked dist/: it ships in the release package, never in git", { skip: nested }, () => {
  const dir = copyTree();
  try {
    linkTools(dir);
    execFileSync("bash", [path.join(dir, "bin", "build")], { cwd: dir, stdio: "ignore" });
    gitInit(dir);
    execFileSync("git", ["add", "-f", "dist"], { cwd: dir });
    execFileSync("git", ["commit", "-q", "-m", "dist/ by mistake"], { cwd: dir });
    const r = sh(dir, "bin/validate");
    assert.equal(r.status, 1, r.out + r.err);
    assert.equal(lastLine(r.out), "not ready: dist: dist/ is tracked; it ships in the release package, never in git, so run git rm -r --cached dist");
  } finally {
    remove(dir);
  }
});

test("a grant tehas knows in a form this template does not read yet", () => {
  for (const [word, fix] of [
    ["model:0", "a token budget is a whole number from 1, with no leading 0"],
    ["model:007", "a token budget is a whole number from 1, with no leading 0"],
    ["feed:a.b", "a feed is named in 1 to 16 of a-z and -"],
  ]) {
    const p = after((d) =>
      json(d, "tehas-plugin.json", (v) => {
        asks(v).push(word ?? "");
      }),
    );
    assert.deepEqual(p, [`tehas-plugin.json: asks[5]: "${word}" is a grant tehas knows, in a form this template does not read; ${fix}`]);
  }
});

test("the template reads some fields more narrowly than tehas does", () => {
  const p = after((d) =>
    json(d, "tehas-plugin.json", (v) => {
      const hello = (v.views as { entry: string }[])[0];
      if (hello) hello.entry = "dist/view/hello.js";
      v.solid = "1.8.1";
      v.skills = ["skills/audit/README.md", "skills/audit/SKILL.md"];
    }),
  );
  // The validator reports each field's problems in its own order, so the
  // comparison sorts both sides.
  const sorted = (xs: string[]) => [...xs].sort();
  assert.deepEqual(
    sorted(p),
    sorted([
      'tehas-plugin.json: views[0].entry: "dist/view/hello.js" does not match ^dist/view/[A-Za-z0-9_-]+\\.html$; a view\'s entry here is an .html page in dist/view/',
      "tehas-plugin.json: views[0].entry: dist/view/hello.js does not exist; run bin/build, or point it at the view's page in dist/view/",
      'tehas-plugin.json: skills[0]: "skills/audit/README.md" does not match ^skills/[a-z-]{1,16}/SKILL\\.md$; a skill here is skills/<id>/SKILL.md',
      'tehas-plugin.json: solid: "1.8.1" does not match ^2\\.[0-9]+\\.[0-9]+$; name the exact Solid 2 version, as 2.0.3',
      "tehas-plugin.json: skills[0]: skills/audit/README.md does not exist; write the skill file, or remove the entry",
    ]),
  );
});

test("a view twice, an entry shared, a skill twice and a hook not asked for, as tehas refuses them", () => {
  const p = after((d) =>
    json(d, "tehas-plugin.json", (v) => {
      const views = v.views as { id: string; entry: string }[];
      views.push({ ...(views[0] ?? { id: "", entry: "" }) });
      v.skills = [...(v.skills as string[]), "skills/audit/SKILL.md"];
      v.hooks = [{ at: "hook:after:change.offered", entry: "dist/driver/main.js" }];
    }),
  );
  const sorted = (xs: string[]) => [...xs].sort();
  assert.deepEqual(
    sorted(p),
    sorted([
      'tehas-plugin.json: views[1]: the view "inspector" is there twice; give each view its own id',
      'tehas-plugin.json: views[1]: the entry dist/view/index.html is the view "inspector"\'s too; give each view its own entry',
      "tehas-plugin.json: skills[1]: skills/audit/SKILL.md is there twice; list each skill once",
      'tehas-plugin.json: hooks[0]: the hook "hook:after:change.offered" is not asked for; add "hook:after:change.offered" to asks',
    ]),
  );
});

// The floating spec's grant grammar (part 1.6, schedules; part 5.5, live:).
// The example's clock:daily@06:00 is swapped for the words under test;
// the five it keeps are not schedules, so a word lands at asks[5].
const schedule = (...words: string[]) =>
  after((d) =>
    json(d, "tehas-plugin.json", (v) => {
      v.asks = [...asks(v).filter((a) => !/^(clock|every):/.test(a)), ...words];
    }),
  );
const at5 = (what: string, fix: string) => `tehas-plugin.json: asks[5]: ${what}; ${fix}`;

test("every: runs from 1m to 720h, written in its largest whole unit", () => {
  for (const w of ["every:1m", "every:5m", "every:59m", "every:90m", "every:1h", "every:6h", "every:720h"]) assert.deepEqual(schedule(w), [], w);
});

test("every: law 5: every:30s, every:60m, every:6, every:721h and every:0m are refused", () => {
  const range = "ask a period from every:1m to every:720h (floating spec 1.6)";
  const cases: [string, string, string][] = [
    ["every:30s", '"every:30s" is no every:<n>m or every:<n>h', "write the period in whole minutes or hours, from every:1m to every:720h (floating spec 1.6)"],
    ["every:60m", '"every:60m" is not the period\'s one spelling', 'write "every:1h", in its largest whole unit with no leading zero'],
    ["every:120m", '"every:120m" is not the period\'s one spelling', 'write "every:2h", in its largest whole unit with no leading zero'],
    ["every:05m", '"every:05m" is not the period\'s one spelling', 'write "every:5m", in its largest whole unit with no leading zero'],
    ["every:6", '"every:6" has no unit', 'write "every:6h", or "every:6m" for minutes'],
    ["every:721h", '"every:721h" is outside 1m to 720h', range],
    ["every:43260m", '"every:43260m" is outside 1m to 720h', range],
    ["every:0m", '"every:0m" is outside 1m to 720h', range],
  ];
  for (const [w, what, fix] of cases) assert.deepEqual(schedule(w), [at5(what, fix)], w);
});

test("every: law 5: a plugin with a model grant has a floor of 1h", () => {
  const p = schedule("every:30m", "model:1000");
  assert.ok(p.includes(at5('"every:30m" is under the 1h floor of a plugin with a model grant', "ask every:1h or longer")), p.join("\n"));
  assert.ok(!schedule("every:1h", "model:1000").some((x) => x.includes("floor")));
});

test("clock: days are daily, or mon to sun and forward ranges; times are 24-hour HH:MM", () => {
  for (const w of ["clock:daily@06:00", "clock:mon-fri@06:00", "clock:sat@09:00", "clock:mon@23:59"]) assert.deepEqual(schedule(w), [], w);
  for (const w of ["clock:mon-fri@06:00,18:30", "clock:sat,sun@09:00", "clock:mon,wed-fri@00:00,23:59"]) assert.deepEqual(grantProblems([w]), [], w);
});

test("a clock: word with a comma is refused while tehas's vocabulary refuses it", () => {
  assert.deepEqual(schedule("clock:mon-fri@06:00,18:30"), [
    `tehas-plugin.json: asks[5]: unknown grant "clock:mon-fri@06:00,18:30"; known: ${KNOWN_GRANTS}; ask only for a known grant`,
  ]);
});

test("clock: law 9: clock:daily@24:00 and clock:tue-mon@06:00 are refused, as is any other malformed word", () => {
  const days = "write daily alone, or days from mon to sun and forward ranges of them, as mon-fri (floating spec 1.6)";
  const times = "write each time as HH:MM, from 00:00 to 23:59 (floating spec 1.6)";
  const cases: [string, string, string][] = [
    ["clock:daily@24:00", '"clock:daily@24:00": "24:00" is no 24-hour time', times],
    ["clock:sat@6:00", '"clock:sat@6:00": "6:00" is no 24-hour time', times],
    ["clock:daily@06:00:00", '"clock:daily@06:00:00": "06:00:00" is no 24-hour time', times],
    ["clock:tue-mon@06:00", '"clock:tue-mon@06:00": "tue-mon" is no forward range', days],
    ["clock:mon-mon@06:00", '"clock:mon-mon@06:00": "mon-mon" is no forward range', days],
    ["clock:weekdays@06:00", '"clock:weekdays@06:00": "weekdays" is no day', days],
    ["clock:daily", '"clock:daily" is no clock:<days>@<times>', "write it as clock:mon-fri@06:00 (floating spec 1.6)"],
  ];
  for (const [w, what, fix] of cases) assert.deepEqual(schedule(w), [at5(what, fix)], w);
  assert.deepEqual(grantProblems(["clock:daily,sat@06:00"]), [{ at: 0, what: '"clock:daily,sat@06:00": "daily" is no day', fix: days }]);
});

test("clock: law 9: five clock: words, or 25 times a day, are refused", () => {
  const five = schedule("clock:mon@01:00", "clock:tue@01:00", "clock:wed@01:00", "clock:thu@01:00", "clock:fri@01:00");
  assert.deepEqual(five, ["tehas-plugin.json: asks: holds 5 clock: words; a plugin holds at most 4, so put the times in fewer words"]);
  assert.deepEqual(schedule("clock:mon@01:00", "clock:tue@01:00", "clock:wed@01:00", "clock:thu@01:00"), []);
  // Lists of times are past tehas's vocabulary, so the grammar is checked
  // on its own.
  const hours = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`).join(",");
  assert.deepEqual(grantProblems([`clock:daily@${hours}`]), []);
  // A time two words share runs once, so it counts once.
  assert.deepEqual(grantProblems([`clock:daily@${hours}`, "clock:mon@05:00"]), []);
  assert.deepEqual(grantProblems([`clock:daily@${hours}`, "clock:wed,sat@05:30"]), [
    { at: null, what: "has 25 times on wed", fix: "a plugin holds at most 24 times a day, so ask fewer" },
  ]);
});

test("clock: a day or time written twice in one word is accepted and counts once", () => {
  assert.deepEqual(grantProblems(["clock:mon,mon@06:00,06:00"]), []);
  const hours = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`).join(",");
  assert.deepEqual(grantProblems([`clock:daily@${hours},00:00`]), []);
});

test("law 13: a plugin with both every: and clock: is refused, and one every: is the only period", () => {
  assert.deepEqual(schedule("every:1h", "clock:daily@06:00"), [
    "tehas-plugin.json: asks: holds both every: and clock:; keep one of them, since a plugin has one schedule kind",
  ]);
  assert.deepEqual(schedule("every:1h", "every:2h"), ["tehas-plugin.json: asks: holds 2 every: words; keep one, the shortest period the plugin wants"]);
});

test("live: names one of status, running, analytics and plugins", () => {
  const all = after((d) => {
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("live:status", "live:running", "live:analytics", "live:plugins");
    });
    reads(d, '"/live/status.json"', '"/live/running.json"', '"/live/analytics.json"', '"/live/plugins.json"');
  });
  assert.deepEqual(all, []);
  const unknown = after((d) => {
    json(d, "tehas-plugin.json", (v) => {
      asks(v).push("live:queue");
    });
    reads(d, '"/live/queue.json"');
  });
  assert.deepEqual(unknown, [
    'tehas-plugin.json: asks[5]: "live:queue" is no live name; ask one of live:status, live:running, live:analytics, live:plugins (floating spec 5.5)',
    'dist/driver: fs on /live: "/live/queue.json" names no live input; read one of /live/status.json, /live/running.json, /live/analytics.json, /live/plugins.json',
  ]);
});
