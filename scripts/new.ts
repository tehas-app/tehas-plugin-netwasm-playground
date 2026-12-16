// bin/new's Node half: turns a fresh copy of the example plugin into the
// plugin <name>. It refuses a copy that is already a new plugin.
//
//   node build/js/scripts/new.js <root> <name> [--no-wasm]
//
// exit: 0 done; 1 refused; 64 usage.
import fs from "node:fs";
import path from "node:path";

const EXAMPLE = "tehas-plugin-example";
const NAME = /^[a-z][a-z0-9]{0,11}$/;

/** The opening an AGENTS.md gets, between its opening markers. */
export const opening = (name: string) =>
  `This repository is the tehas plugin \`${name}\`. It started from the example plugin (tehas-app/tehas-plugin-example); its parts are this plugin's own now.`;

/** `text` without the lines and blocks marked as belonging to `part`. */
export function withoutPart(text: string, part: string): string {
  const block = new RegExp(`<!-- part: ${part} -->\\n[\\s\\S]*?<!-- /part: ${part} -->\\n?`, "g");
  return text
    .replace(block, "")
    .split("\n")
    .filter((l) => !l.includes(`<!-- part: ${part} -->`))
    .join("\n");
}

export function make(root: string, name: string, noWasm = false): string[] {
  if (!NAME.test(name) || name === "example")
    throw new Error(`the name must be 1 to 12 lowercase letters and digits, starting with a letter, and not "example": ${name}`);
  const file = (f: string) => path.join(root, f);
  const read = (f: string) => fs.readFileSync(file(f), "utf8");
  const write = (f: string, s: string) => fs.writeFileSync(file(f), s);
  const done: string[] = [];

  const pkg = JSON.parse(read("package.json")) as Record<string, unknown>;
  if (pkg.name !== EXAMPLE) throw new Error(`this copy is already the plugin ${String(pkg.name)}; bin/new runs once, on a fresh copy of the template`);
  const label = name.charAt(0).toUpperCase() + name.slice(1);

  pkg.name = `tehas-plugin-${name}`;
  pkg.version = "0.0.0";
  pkg.description = `The tehas plugin ${name}. The build and test tools only; nothing here is deployed.`;
  write("package.json", `${JSON.stringify(pkg, null, 2)}\n`);
  const lock = JSON.parse(read("package-lock.json")) as { name?: string; version?: string; packages?: Record<string, { name?: string; version?: string }> };
  lock.name = pkg.name as string;
  lock.version = "0.0.0";
  const top = lock.packages?.[""];
  if (top) {
    top.name = pkg.name as string;
    top.version = "0.0.0";
  }
  write("package-lock.json", `${JSON.stringify(lock, null, 2)}\n`);
  done.push("package.json, package-lock.json: name and version 0.0.0");

  const manifest = JSON.parse(read("tehas-plugin.json")) as Record<string, unknown>;
  manifest.name = name;
  manifest.label = label;
  write("tehas-plugin.json", `${JSON.stringify(manifest, null, 2)}\n`);
  done.push("tehas-plugin.json: name and label");

  for (const f of ["src/view/index.html", "src/view/notes.html", "src/view/hello.ts", "src/view/notes.ts"]) {
    write(f, read(f).replaceAll("plugin-example", `plugin-${name}`).replace("<title>NetWasm Playground</title>", `<title>${label}</title>`));
  }
  done.push("src/view/: the elements and the title");

  const readme = read("README.md")
    .replace(/<!-- example-only -->[\s\S]*?<!-- \/example-only -->\n*/g, "")
    .replace(/^# .*$/m, `# tehas-plugin-${name}`);
  write("README.md", readme);
  write(
    "AGENTS.md",
    read("AGENTS.md")
      .replace(/(<!-- opening -->\n)[\s\S]*?(\n<!-- \/opening -->)/, `$1${opening(name)}$2`)
      .replace(/<!-- example-only -->[\s\S]*?<!-- \/example-only -->\n*/g, ""),
  );
  done.push("README.md, AGENTS.md: the heading, the opening, and the example's own text out");

  write("CHANGELOG.md", "# Changelog\n\n## Unreleased\n");
  done.push("CHANGELOG.md: reset");

  // bin/new's own tests make a plugin from the template, which this copy no
  // longer is. bin/new stays, and refuses to run again.
  fs.rmSync(file("tests/new.test.ts"), { force: true });
  done.push("tests/new.test.ts: out, with the template");

  if (noWasm) {
    for (const f of ["src/wasm", "dist/wasm", "src/driver/score.ts", "tests/wasm.test.ts"]) fs.rmSync(file(f), { recursive: true, force: true });
    write(
      "src/driver/main.ts",
      read("src/driver/main.ts")
        .split("\n")
        .filter((l) => !l.includes("// part: wasm"))
        .join("\n")
        .replace(/(import \{[^}]*?), wasm( \} from "tehas")/, "$1$2"),
    );
    const m = JSON.parse(read("tehas-plugin.json")) as Record<string, unknown>;
    delete m.wasm;
    write("tehas-plugin.json", `${JSON.stringify(m, null, 2)}\n`);
    write(
      ".tehas/tehas.toml",
      read(".tehas/tehas.toml")
        .replace(/^# standard allows\..*\n(#.*\n)*/m, "# standard allows. List only the ones the repository uses.\n")
        .replace(/^rust = .*\n/m, ""),
    );
    for (const f of ["README.md", "AGENTS.md"]) write(f, withoutPart(read(f), "wasm"));
    // Its checks go too, so none is left checking files that are gone.
    write(
      ".tehas/architecture.toml",
      read(".tehas/architecture.toml")
        .replace(/\[\[check\]\]\nid = "rs-escape"\n(?:.+\n)*?\n/, "")
        .replace('"src/driver/score.ts", ', ""),
    );
    done.push(
      "the WebAssembly part out: src/wasm/score/, dist/wasm/, src/driver/score.ts, its test, rust in .tehas/tehas.toml, and its text in README.md and AGENTS.md",
    );
  }
  return done;
}

if (process.argv[1] && import.meta.filename === path.resolve(process.argv[1])) {
  const [root, name, ...rest] = process.argv.slice(2);
  const noWasm = rest.includes("--no-wasm");
  if (!root || !name || rest.some((a) => a !== "--no-wasm")) {
    console.error("usage: bin/new <name> [--no-wasm]");
    process.exit(64);
  }
  try {
    for (const line of make(path.resolve(root), name, noWasm)) console.log(`new: ${line}`);
  } catch (e) {
    console.error(`new: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
