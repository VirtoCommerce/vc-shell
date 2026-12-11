/**
 * Compares the public API of @vc-shell/framework between a git ref and the working tree.
 *
 *   yarn tsx factory/bin/api-check.mts --base origin/main --out <dir> [--spec <spec.md>]
 *
 * Two surfaces are compared:
 *   1. every name exported from the package entry points (framework/package.json "exports"),
 *      with its type signature, read through the TypeScript compiler;
 *   2. props, events and slots of every component that has stories, from the repository's own
 *      scripts/generate-component-manifest.ts (vue-component-meta).
 *
 * Writes <dir>/api-diff.md whose first line is `API: NONE | ADDED | CHANGED | BREAKING`.
 * With --spec, exits 1 when the result is not allowed by the spec's "Change class".
 * Not covered: CSS custom properties, class names, runtime behaviour, components without stories.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// HOME is the checkout that holds the factory; ROOT is the tree under test (a job's worktree with --root).
const HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ROOT = process.argv.includes("--root") ? path.resolve(process.argv[process.argv.indexOf("--root") + 1]) : HOME;
// Under .worktrees/: git, eslint and vitest already ignore it, so the copied base tree is never collected.
// Not under node_modules: TypeScript would then print the base types with different import paths.
const CACHE = path.join(HOME, ".worktrees/factory-cache");

type Members = Record<string, string>;
interface ExportEntry { kind: string; sig?: string; members?: Members }
interface ComponentEntry { props: Members; events: Members; slots: Members }
interface Snapshot { exports: Record<string, Record<string, ExportEntry>>; components: Record<string, ComponentEntry> }

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const git = (...args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();

/** Source entry points, derived from the "types" of each export of the framework package. */
function entryPoints(root: string): Record<string, string> {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "framework/package.json"), "utf8"));
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries<Record<string, string> | string>(pkg.exports ?? {})) {
    const types = typeof value === "object" ? value.types : undefined;
    if (!types?.startsWith("./dist/") || key.startsWith("./locales/")) continue;
    const source = path.join(root, "framework", types.replace("./dist/", "").replace(/\.d\.ts$/, ".ts"));
    if (fs.existsSync(source)) out[key] = source;
  }
  return out;
}

function exportSnapshot(root: string): Snapshot["exports"] {
  const entries = entryPoints(root);
  const configPath = path.join(root, "framework/tsconfig.json");
  const parsed = ts.getParsedCommandLineOfConfigFile(configPath, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined });
  const program = ts.createProgram(Object.values(entries), { ...(parsed?.options ?? {}), noEmit: true, skipLibCheck: true });
  const checker = program.getTypeChecker();
  const flags = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseFullyQualifiedType;
  // Absolute paths differ between the base tree and the working tree; node_modules is shared through a symlink.
  const clean = (s: string) =>
    s.replaceAll(root, "").replaceAll(ROOT, "").replace(/import\("[^"]*"\)\./g, "").replace(/\s+/g, " ");

  const membersOf = (type: ts.Type, at: ts.Node): Members => {
    const members: Members = {};
    for (const prop of type.getProperties()) {
      const optional = prop.flags & ts.SymbolFlags.Optional ? "?" : "";
      members[prop.name + optional] = clean(checker.typeToString(checker.getTypeOfSymbolAtLocation(prop, at), at, flags));
    }
    return members;
  };

  const describe = (symbol: ts.Symbol): ExportEntry => {
    let target = symbol;
    if (symbol.flags & ts.SymbolFlags.Alias) {
      try { target = checker.getAliasedSymbol(symbol); } catch { return { kind: "unresolved" }; }
    }
    const decl = target.declarations?.[0];
    if (!decl) return { kind: "unresolved" };
    // Components are compared through the component manifest, which understands SFCs.
    if (decl.getSourceFile().fileName.endsWith(".vue")) return { kind: "component" };
    if (target.flags & (ts.SymbolFlags.Interface | ts.SymbolFlags.Class)) {
      return { kind: target.flags & ts.SymbolFlags.Class ? "class" : "interface", members: membersOf(checker.getDeclaredTypeOfSymbol(target), decl) };
    }
    if (target.flags & ts.SymbolFlags.TypeAlias && ts.isTypeAliasDeclaration(decl)) return { kind: "type", sig: clean(decl.type.getText()) };
    if (target.flags & ts.SymbolFlags.Enum) {
      return { kind: "enum", sig: [...(target.exports?.keys() ?? [])].map(String).sort().join(" | ") };
    }
    if (target.flags & (ts.SymbolFlags.Function | ts.SymbolFlags.Variable)) {
      const kind = target.flags & ts.SymbolFlags.Function ? "function" : "const";
      return { kind, sig: clean(checker.typeToString(checker.getTypeOfSymbolAtLocation(target, decl), decl, flags)) };
    }
    return { kind: "other" };
  };

  const out: Snapshot["exports"] = {};
  for (const [key, file] of Object.entries(entries)) {
    const source = program.getSourceFile(file);
    const moduleSymbol = source && checker.getSymbolAtLocation(source);
    out[key] = {};
    if (!moduleSymbol) continue;
    for (const symbol of checker.getExportsOfModule(moduleSymbol)) out[key][symbol.name] = describe(symbol);
  }
  return out;
}

function componentSnapshot(root: string): Snapshot["components"] {
  const outFile = path.join(CACHE, `manifest-${process.pid}.json`);
  // The binary, not `yarn tsx`: the base tree is not a yarn workspace.
  const run = spawnSync(path.join(ROOT, "node_modules/.bin/tsx"), [path.join(root, "scripts/generate-component-manifest.ts"), outFile], {
    cwd: root,
    encoding: "utf8",
  });
  if (run.status !== 0 || !fs.existsSync(outFile)) {
    throw new Error(`component manifest failed in ${root}: ${(run.stderr || run.stdout || "").slice(-600)}`);
  }
  const manifest = JSON.parse(fs.readFileSync(outFile, "utf8"));
  fs.rmSync(outFile);
  const out: Snapshot["components"] = {};
  for (const c of manifest.components ?? manifest) {
    const props: Members = {};
    for (const p of c.props ?? []) props[p.name + (p.required ? "" : "?")] = `${p.type}${p.default !== undefined ? ` = ${p.default}` : ""}`;
    const events: Members = {};
    for (const e of c.events ?? []) events[e.name] = e.signature;
    const slots: Members = {};
    for (const s of c.slots ?? []) slots[s.name] = s.type;
    out[c.name] = { props, events, slots };
  }
  return out;
}

/** Materialises a git ref next to the working tree's node_modules so both snapshots use one toolchain. */
function checkoutRef(ref: string): { dir: string; sha: string } {
  const sha = git("rev-parse", ref);
  const final = path.join(CACHE, `tree-${sha.slice(0, 12)}`);
  if (!fs.existsSync(final)) {
    // Built aside and renamed into place: two jobs may ask for the same base at the same moment.
    const dir = `${final}.tmp-${process.pid}`;
    fs.mkdirSync(dir, { recursive: true });
    const archive = execFileSync("git", ["archive", sha, "framework", "scripts", "configs", ".storybook", "package.json"], {
      cwd: ROOT,
      maxBuffer: 1 << 30,
    });
    execFileSync("tar", ["-x", "-C", dir], { input: archive });
    for (const rel of ["node_modules", "framework/node_modules"]) {
      const from = path.join(HOME, rel);
      if (fs.existsSync(from)) fs.symlinkSync(from, path.join(dir, rel), "dir");
    }
    try { fs.renameSync(dir, final); } catch { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  return { dir: final, sha };
}

function snapshot(root: string): Snapshot {
  return { exports: exportSnapshot(root), components: componentSnapshot(root) };
}

// ---------------------------------------------------------------- diff

type Level = "NONE" | "ADDED" | "CHANGED" | "BREAKING";
const ORDER: Level[] = ["NONE", "ADDED", "CHANGED", "BREAKING"];
interface Row { level: Level; where: string; item: string; before: string; after: string }

function diffMembers(where: string, owner: string, before: Members, after: Members, rows: Row[], what: string) {
  const bare = (k: string) => k.replace(/\?$/, "");
  const b = new Map(Object.entries(before).map(([k, v]) => [bare(k), { k, v }]));
  const a = new Map(Object.entries(after).map(([k, v]) => [bare(k), { k, v }]));
  for (const [name, was] of b) {
    const now = a.get(name);
    const item = `${owner} · ${what} \`${name}\``;
    if (!now) rows.push({ level: "BREAKING", where, item, before: was.v, after: "(removed)" });
    else if (was.k.endsWith("?") && !now.k.endsWith("?")) rows.push({ level: "BREAKING", where, item, before: "optional", after: "required" });
    else if (was.v !== now.v || was.k !== now.k) rows.push({ level: "CHANGED", where, item, before: was.v, after: now.v });
  }
  for (const [name, now] of a) {
    if (b.has(name)) continue;
    const required = !now.k.endsWith("?") && what === "prop";
    rows.push({ level: required ? "BREAKING" : "ADDED", where, item: `${owner} · ${what} \`${name}\``, before: "(none)", after: `${now.v}${required ? " (required)" : ""}` });
  }
}

function diff(base: Snapshot, head: Snapshot): Row[] {
  const rows: Row[] = [];
  for (const key of new Set([...Object.keys(base.exports), ...Object.keys(head.exports)])) {
    const b = base.exports[key] ?? {};
    const h = head.exports[key] ?? {};
    const where = `export ${key}`;
    for (const [name, was] of Object.entries(b)) {
      const now = h[name];
      if (!now) rows.push({ level: "BREAKING", where, item: `\`${name}\``, before: was.kind, after: "(removed)" });
      else if (was.members && now.members) diffMembers(where, `\`${name}\``, was.members, now.members, rows, "member");
      else if (was.kind !== now.kind || was.sig !== now.sig) rows.push({ level: "CHANGED", where, item: `\`${name}\``, before: was.sig ?? was.kind, after: now.sig ?? now.kind });
    }
    for (const [name, now] of Object.entries(h)) {
      if (!(name in b)) rows.push({ level: "ADDED", where, item: `\`${name}\``, before: "(none)", after: now.sig ?? now.kind });
    }
  }
  for (const name of new Set([...Object.keys(base.components), ...Object.keys(head.components)])) {
    const b = base.components[name];
    const h = head.components[name];
    if (!h) rows.push({ level: "BREAKING", where: "component", item: `\`${name}\``, before: "present", after: "(removed)" });
    else if (!b) rows.push({ level: "ADDED", where: "component", item: `\`${name}\``, before: "(none)", after: "new component" });
    else {
      diffMembers("component", `\`${name}\``, b.props, h.props, rows, "prop");
      diffMembers("component", `\`${name}\``, b.events, h.events, rows, "event");
      diffMembers("component", `\`${name}\``, b.slots, h.slots, rows, "slot");
    }
  }
  return rows.sort((x, y) => ORDER.indexOf(y.level) - ORDER.indexOf(x.level) || x.item.localeCompare(y.item));
}

/** What each change class of spec.md may contain. */
const ALLOWED: Record<string, Level> = {
  "fix-no-api-change": "NONE",
  "docs-or-tests-only": "NONE",
  "new-api": "CHANGED",
  breaking: "BREAKING",
};

function changeClass(specPath: string): string | undefined {
  const text = fs.readFileSync(specPath, "utf8");
  const section = text.split(/^## Change class\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  return Object.keys(ALLOWED).find((c) => new RegExp(`(^|[^a-z-])${c}([^a-z-]|$)`).test(section.trim().split("\n")[0] ?? ""));
}

function main() {
  const baseRef = arg("base") ?? "origin/main";
  const outDir = path.resolve(arg("out") ?? ".");
  const spec = arg("spec");
  fs.mkdirSync(CACHE, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  const { dir, sha } = checkoutRef(baseRef);
  const baseCache = path.join(CACHE, `api-v2-${sha.slice(0, 12)}.json`);
  let base: Snapshot;
  if (fs.existsSync(baseCache)) base = JSON.parse(fs.readFileSync(baseCache, "utf8"));
  else {
    base = snapshot(dir);
    fs.writeFileSync(baseCache, JSON.stringify(base));
  }
  const head = snapshot(ROOT);
  const rows = diff(base, head);
  const level = rows.reduce<Level>((max, r) => (ORDER.indexOf(r.level) > ORDER.indexOf(max) ? r.level : max), "NONE");

  const cell = (s: string) => (s.length > 160 ? `${s.slice(0, 157)}…` : s).replaceAll("|", "\\|");
  const counts = Object.values(head.exports).reduce((n, e) => n + Object.keys(e).length, 0);
  const lines = [
    `API: ${level}`,
    "",
    `Base \`${baseRef}\` (${sha.slice(0, 8)}) against the working tree on \`${git("branch", "--show-current")}\`.`,
    `Compared: ${counts} exported names in ${Object.keys(head.exports).length} entry points, ${Object.keys(head.components).length} components with stories.`,
    "Not compared: CSS custom properties, class names, runtime behaviour, components without stories.",
    "",
  ];
  if (rows.length) {
    lines.push("| Level | Where | Item | Before | After |", "|---|---|---|---|---|");
    for (const r of rows) lines.push(`| ${r.level} | ${r.where} | ${r.item} | ${cell(r.before)} | ${cell(r.after)} |`);
  } else lines.push("No difference in the public surface.");

  let failed = false;
  if (spec) {
    const cls = changeClass(spec);
    const allowed = cls ? ALLOWED[cls] : undefined;
    lines.push("", `Change class in the spec: \`${cls ?? "not found"}\`; allows up to \`${allowed ?? "?"}\`.`);
    failed = !allowed || ORDER.indexOf(level) > ORDER.indexOf(allowed);
    lines.push(failed ? "RESULT: FAIL — the diff goes beyond what the change class allows." : "RESULT: PASS");
  }
  fs.writeFileSync(path.join(outDir, "api-diff.md"), `${lines.join("\n")}\n`);
  console.log(lines.slice(0, 4).join("\n"));
  console.log(`${rows.length} difference(s) → ${path.relative(ROOT, path.join(outDir, "api-diff.md"))}`);
  process.exit(failed ? 1 : 0);
}

main();
