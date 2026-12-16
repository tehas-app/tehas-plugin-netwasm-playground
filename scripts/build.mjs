// Makes dist/ from src/, as bin/build's Node half. Runs on the author's
// machine or in CI, never in the plugin.
//
// - src/driver/*.ts: TypeScript 7's tsc checks the types and writes readable
//   ES2023 to dist/driver/.
// - src/view/*.ts and *.tsx: tsc checks the types and writes build/view/,
//   keeping the JSX (tsc has no Solid transform). Solid 2's compiler, through
//   Babel (@solidjs/babel-plugin, DOM mode, ESM), turns each .jsx there into
//   dist/view/*.js.
// - Every other file in src/view/ (*.html, *.css): copied as is, so the
//   checks below see it. src/view/ is flat: a link or a folder in it is a
//   problem, never skipped.
//
// A type error stops the build (noEmitOnError).
//
// Then it checks dist/ the way spec v2 part 3 vets it, as far as a builder
// can: no minified lines, no eval, no source maps, imports only from the
// allowed places and only the kit's Solid names, nothing from sim/ or
// tests/, only known files, and the size caps. TODO(#3301): `tehas plugin
// check` replaces this check.
//
// Nothing is minified or bundled, so dist/ reads like src/. The spec has one
// allowance, for floorplan alone (floating spec part 5, its "floorplan"
// block): its builder aliases upstream's node:* imports to its own shim, with
// upstream's verified bytes otherwise unchanged. No other plugin bundles.
//
// Every part of dist/ is checked, not only driver/ and view/: a module a
// run.module call runs, or a shim, is code the operator runs. Only
// dist/vendor/ (verified bytes, checked against upstream) and dist/wasm/
// are left out of the code checks; a link is refused in every part.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseSync, transformSync } from "@babel/core";

const root = path.resolve(import.meta.dirname, "..");
const src = path.join(root, "src");
const dist = path.join(root, "dist");

const build = path.join(root, "build");
for (const d of [path.join(dist, "driver"), path.join(dist, "view"), build]) fs.rmSync(d, { recursive: true, force: true });

const tsc = path.join(root, "node_modules", ".bin", "tsc");
for (const config of ["tsconfig.driver.json", "tsconfig.view.json"]) {
  try {
    execFileSync(tsc, ["-p", path.join(root, config)], { stdio: "inherit" });
  } catch {
    console.error(`build: tsc -p ${config} failed`);
    process.exit(1);
  }
}

// The checks' findings. Each rule is spec v2 part 3's; the limit is its 1,000.
const problems = [];

const viewOut = path.join(dist, "view");
fs.mkdirSync(viewOut, { recursive: true });
// tsc leaves a .tsx's JSX as it is (jsx: preserve); this compiles JSX for
// the kit's Solid, from tsc's .jsx or from a .jsx written by hand.
const compileJsx = (from) => {
  const out = transformSync(fs.readFileSync(from, "utf8"), {
    filename: from,
    babelrc: false,
    configFile: false,
    compact: false,
    retainLines: false,
    plugins: [["@solidjs/babel-plugin", { generate: "dom" }]],
  });
  if (!out?.code) throw new Error(`${from}: the compiler gave no output`);
  return `${out.code}\n`;
};
const handJsx = [];
for (const name of fs.readdirSync(path.join(src, "view")).sort()) {
  const from = path.join(src, "view", name);
  const st = fs.lstatSync(from);
  if (st.isSymbolicLink()) problems.push(`src/view/${name}: a link; make it a plain file`);
  else if (st.isDirectory()) problems.push(`src/view/${name}: a folder; bin/build reads only the files at the top of src/view/, so put its files there`);
  else if (name.endsWith(".jsx")) handJsx.push(name);
  else if (!/\.tsx?$/.test(name)) fs.copyFileSync(from, path.join(viewOut, name));
}
for (const name of fs.readdirSync(path.join(build, "view")).sort()) {
  const from = path.join(build, "view", name);
  if (name.endsWith(".jsx")) fs.writeFileSync(path.join(viewOut, name.replace(/\.jsx$/, ".js")), compileJsx(from));
  else if (name.endsWith(".js")) fs.copyFileSync(from, path.join(viewOut, name));
}
for (const name of handJsx) {
  const js = name.replace(/\.jsx$/, ".js");
  const ts = ["js", "ts", "tsx"].map((x) => name.replace(/\.jsx$/, `.${x}`)).find((n) => fs.existsSync(path.join(src, "view", n)));
  if (ts) problems.push(`src/view/${name}: compiles to dist/view/${js}, which src/view/${ts} already makes`);
  else fs.writeFileSync(path.join(viewOut, js), compileJsx(path.join(src, "view", name)));
}

// Code that can reach what the import rules forbid, refused wherever it is,
// comments included: nothing is let through for being hard to read.
const REFUSED = [
  { pattern: /\brequire\s*\(/, what: "require(", where: ["run", "view"] },
  { pattern: /\beval\b/, what: "eval", where: ["run", "view"] },
  { pattern: /\bFunction\s*\(/, what: "Function( or new Function(", where: ["run", "view"] },
  { pattern: /\bglobalThis\b/, what: "globalThis: a driver looks nothing up by name", where: ["run"] },
];
// Where an import may land. A module the operator runs (driver/, and any
// other part such as a run.module entry or a shim) imports tehas, its own
// dist/ files outside view/ and wasm/, or its verified dist/vendor/
// libraries. A view imports the kit's Solid, its own dist/view/ files or its
// verified dist/vendor/ libraries. A relative specifier is plain path
// characters only (no %, \, : or spaces), resolved and then checked.
const SAFE_SPEC = /^\.{1,2}\/[A-Za-z0-9_./-]*$/;
const landsIn = (file, spec, roots) => {
  if (!SAFE_SPEC.test(spec)) return false;
  const to = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
  return roots.some((r) => to.startsWith(r));
};
const allowed = {
  run: (file, spec) => spec === "tehas" || (landsIn(file, spec, ["dist/", "dist/vendor/"]) && !landsIn(file, spec, ["dist/view/", "dist/wasm/"])),
  view: (file, spec) => KIT_SOLID.has(spec) || landsIn(file, spec, ["dist/view/", "dist/vendor/"]),
};
// The kit maps both to its one Solid. Vetting checks each name a view takes
// from them against the kit's export list (floating spec part 6): the
// exports of tehas's host/fun/kit/vendor/solid.js, plus the 14 helpers
// compiled JSX needs.
const KIT_SOLID = new Set(["solid-js", "@solidjs/web"]);
const KIT_NAMES = new Set([
  ...["Errored", "For", "Loading", "Match", "Show", "Switch", "action", "createEffect", "createMemo", "createOptimistic"],
  ...["createOptimisticStore", "createRenderEffect", "createRoot", "createSignal", "createStore", "flush", "getOwner", "html"],
  ...["isPending", "latest", "onCleanup", "onSettled", "refresh", "render", "runWithOwner", "snapshot", "untrack"],
  ...["template", "insert", "createComponent", "delegateEvents", "spread", "effect", "memo", "mergeProps", "ref"],
  ...["setAttribute", "className", "setStyleProperty", "heldRead", "readShallow"],
  // JSX event props compile to this @solidjs/web helper (checked against
  // tehas's host/fun/kit/vendor/solid.js and the gate's served package).
  ...["addEvent"],
]);
// The files a part may hold (spec part 3, H5: only known files). Anything
// else is refused, so no check is blind to a file the host would load.
// Images and fonts wait for the plugins lead's ruling before V3.
const KNOWN = {
  run: /\.js$/,
  view: /\.(js|html|css)$|^wasm\/[A-Za-z0-9_-]+\.wasm$/,
};
// Spec part 1.4's caps, each on the files of one part under a prefix.
// dist/view/'s counts its code, HTML and CSS, not its wasm/.
// dist/view/wasm/'s cannot trigger yet: the build makes no view module and
// clears dist/view/. It is here for when the build makes them.
const KIB = 1024;
const CAPS = [
  { part: "view", only: (f) => !f.startsWith("wasm/"), dir: "view", bytes: 512 * KIB, says: "512 KiB" },
  { part: "view", only: (f) => f.startsWith("wasm/"), dir: "view/wasm", bytes: 16 * KIB * KIB, says: "16 MiB" },
  { part: "vendor", only: () => true, dir: "vendor", bytes: 8 * KIB * KIB, says: "8 MiB" },
];
const UNCHECKED = new Set(["vendor", "wasm"]);

/**
 * Every import of a module, read from its syntax tree: its specifier and the
 * names it takes, "*" for all of them. A dynamic import that is not a plain
 * string is a problem.
 */
function importsOf(file, text) {
  let ast;
  try {
    ast = parseSync(text, { filename: file, sourceType: "module", babelrc: false, configFile: false });
  } catch (e) {
    problems.push(`${file}: does not parse as an ES module: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
    return [];
  }
  const specs = [];
  const nameOf = (n) => (n.type === "StringLiteral" ? n.value : n.name);
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const n of node) visit(n);
      return;
    }
    if (node.type === "ImportDeclaration") {
      const names = node.specifiers.map((x) => (x.type === "ImportSpecifier" ? nameOf(x.imported) : x.type === "ImportDefaultSpecifier" ? "default" : "*"));
      specs.push({ spec: node.source.value, names });
    } else if (node.type === "ExportNamedDeclaration" && node.source) {
      specs.push({ spec: node.source.value, names: node.specifiers.map((x) => (x.type === "ExportSpecifier" ? nameOf(x.local) : "*")) });
    } else if (node.type === "ExportAllDeclaration") specs.push({ spec: node.source.value, names: ["*"] });
    const dynamic =
      node.type === "ImportExpression" ? node.source : node.type === "CallExpression" && node.callee?.type === "Import" ? node.arguments?.[0] : undefined;
    if (dynamic !== undefined) {
      if (dynamic?.type === "StringLiteral") specs.push({ spec: dynamic.value, names: ["*"] });
      else if (dynamic?.type === "TemplateLiteral" && dynamic.expressions.length === 0)
        specs.push({ spec: dynamic.quasis[0]?.value.cooked ?? "", names: ["*"] });
      else problems.push(`${file}:${node.loc?.start.line ?? 0}: a dynamic import of anything but a string literal`);
    }
    for (const [k, v] of Object.entries(node)) if (k !== "loc" && k !== "start" && k !== "end") visit(v);
  };
  visit(ast.program);
  return specs;
}

/**
 * Every file under `dir` at any depth, as paths relative to it. A link is
 * never followed: it is a problem. The same discipline as the platform's
 * console/attach/src/plugin_files.rs and scripts/validate.ts's walk.
 */
function walk(dir, rel = "") {
  const out = [];
  for (const name of fs.readdirSync(path.join(dir, rel)).sort()) {
    const r = rel ? `${rel}/${name}` : name;
    const st = fs.lstatSync(path.join(dir, r));
    if (st.isSymbolicLink()) problems.push(`${path.relative(root, path.join(dir, r))}: a link; make it a plain file`);
    else if (st.isDirectory()) out.push(...walk(dir, r));
    else out.push(r);
  }
  return out;
}
// dist/ holds parts, each a folder. A file or a link at its top is refused.
// Every part is walked once, dist/vendor/ and dist/wasm/ too: a link in any
// of them is refused, as the platform's walk refuses it.
const filesOf = new Map();
for (const name of fs.existsSync(dist) ? fs.readdirSync(dist).sort() : []) {
  const st = fs.lstatSync(path.join(dist, name));
  if (st.isSymbolicLink()) problems.push(`dist/${name}: a link; make it a plain folder`);
  else if (!st.isDirectory()) problems.push(`dist/${name}: a file at the top of dist/; put it in a part's folder`);
  else filesOf.set(name, walk(path.join(dist, name)));
}
for (const [top, files] of filesOf) {
  if (UNCHECKED.has(top)) continue;
  const part = top === "view" ? "view" : "run";
  for (const name of files) {
    const file = `dist/${top}/${name}`;
    if (!KNOWN[part].test(name)) {
      problems.push(
        `${file}: not a file this part may hold (${part === "view" ? "a view holds .js, .html and .css; images and fonts wait for the plugins lead's ruling" : "a run part holds .js ES modules"}); build it to one, or put verified bytes in dist/vendor/`,
      );
      continue;
    }
    if (!name.endsWith(".js")) continue;
    const text = fs.readFileSync(path.join(dist, top, name), "utf8");
    text.split("\n").forEach((l, i) => {
      if (l.length > 1000) problems.push(`${file}:${i + 1}: a line over 1,000 characters`);
      for (const r of REFUSED) if (r.where.includes(part) && r.pattern.test(l)) problems.push(`${file}:${i + 1}: ${r.what}`);
    });
    if (/sourceMappingURL/.test(text)) problems.push(`${file}: a source map`);
    if (/["'][^"']*\b(sim|tests)\//.test(text)) problems.push(`${file}: names sim/ or tests/, which are development only`);
    for (const { spec, names } of importsOf(file, text)) {
      if (!allowed[part](file, spec)) problems.push(`${file}: imports ${spec}`);
      else if (part === "view" && KIT_SOLID.has(spec)) {
        for (const n of new Set(names)) {
          if (n === "*") problems.push(`${file}: imports all of ${spec}; name each import, so vetting can check it`);
          else if (!KIT_NAMES.has(n)) problems.push(`${file}: imports ${n} from ${spec}, which the kit's Solid does not export`);
        }
      }
    }
  }
}
for (const cap of CAPS) {
  const bytes = (filesOf.get(cap.part) ?? []).filter(cap.only).reduce((sum, f) => sum + fs.statSync(path.join(dist, cap.part, f)).size, 0);
  if (bytes > cap.bytes) problems.push(`dist/${cap.dir}/: over its ${cap.says} cap (${bytes} bytes); make it smaller`);
}
if (problems.length) {
  for (const p of problems) console.error(`build: ${p}`);
  process.exit(1);
}
console.log("build: dist/ made from src/ and checked");
