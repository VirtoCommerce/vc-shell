#!/usr/bin/env node
/**
 * Is this machine ready to run a job? Read-only: it changes no file, takes no lock and starts no agent.
 *
 *   node factory/bin/doctor.mjs            every check; exit 1 when one of them FAILs
 *   node factory/bin/doctor.mjs --quick    without running the factory's own tests
 *
 * One line per check: ok, WARN (a job can run, but something will cost time) or FAIL (a job would
 * stop at the gate or at publishing), with the command that fixes it. Everything here once stopped a
 * job half-way: job 001 waited 14 minutes on an unbuilt workspace and a refused `git commit`.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { CONFIG, FACTORY, ROOT, factoryVersion, git, read } from "./lib.mjs";

const quick = process.argv.includes("--quick");
const results = [];
const ok = (say) => ({ level: "ok", say });
const warn = (say) => ({ level: "WARN", say });
const bad = (say) => ({ level: "FAIL", say });
function check(name, fn) {
  try {
    results.push({ name, ...fn() });
  } catch (e) {
    results.push({ name, ...bad(String(e.stderr || e.message).trim().split("\n")[0]) });
  }
}
const json = (file) => { const t = read(file); return t ? JSON.parse(t) : null; };
const pkg = json(path.join(ROOT, "package.json"));

check("node", () => {
  const want = pkg?.engines?.node;
  if (!want) return ok(`${process.version} (no engines.node to compare with)`);
  const min = Number(want.match(/>=\s*(\d+)/)?.[1]);
  const have = Number(process.versions.node.split(".")[0]);
  if (min && have < min) return bad(`${process.version}, the repository wants ${want} — switch Node before starting a job`);
  return ok(`${process.version} (wants ${want})`);
});

check("dependencies", () => {
  const missing = ["tsx", "vitest"].filter((b) => !fs.existsSync(path.join(ROOT, "node_modules/.bin", b)));
  if (!fs.existsSync(path.join(ROOT, "node_modules"))) return bad("node_modules is missing — a person runs, once per machine: yarn install");
  if (missing.length) return bad(`node_modules/.bin lacks ${missing.join(", ")} — a person runs: yarn install`);
  return ok("node_modules with tsx and vitest");
});

check("workspace builds", () => {
  // A worktree gets the dist folders copied from here (lib.mjs copyIgnored); one that is missing here is missing there.
  const patterns = Array.isArray(pkg?.workspaces) ? pkg.workspaces : pkg?.workspaces?.packages ?? [];
  const dirs = patterns.flatMap((p) => {
    if (!p.endsWith("/*")) return [p];
    const parent = path.join(ROOT, p.slice(0, -2));
    return fs.existsSync(parent) ? fs.readdirSync(parent).map((d) => `${p.slice(0, -2)}/${d}`) : [];
  });
  const unbuilt = dirs.filter((d) => {
    const p = json(path.join(ROOT, d, "package.json"));
    if (!p) return false;
    const entry = JSON.stringify({ main: p.main, module: p.module, types: p.types, exports: p.exports, bin: p.bin });
    return /dist\//.test(entry) && !fs.existsSync(path.join(ROOT, d, "dist"));
  });
  if (!patterns.length) return ok("no workspaces declared");
  if (unbuilt.length) return bad(`not built: ${unbuilt.join(", ")} — a person runs: yarn build`);
  return ok(`${dirs.length} workspaces, every one that ships dist/ has it`);
});

check("browser", () => {
  const manifest = json(path.join(ROOT, "node_modules/playwright-core/browsers.json"));
  if (!manifest) return warn("node_modules/playwright-core/browsers.json not found — cannot tell which Chromium the story tests need");
  const rev = manifest.browsers.find((b) => b.name === "chromium")?.revision;
  const home = process.env.PLAYWRIGHT_BROWSERS_PATH
    || (process.platform === "darwin" ? path.join(os.homedir(), "Library/Caches/ms-playwright") : path.join(os.homedir(), ".cache/ms-playwright"));
  if (!fs.existsSync(path.join(home, `chromium-${rev}`))) return bad(`Chromium ${rev} is not in ${home} — the gate's story tests cannot start; run once: yarn playwright install chromium`);
  return ok(`Chromium ${rev}`);
});

check("base branch", () => {
  const sha = git(ROOT, "rev-parse", CONFIG.base);
  const fetched = path.resolve(ROOT, git(ROOT, "rev-parse", "--git-path", "FETCH_HEAD"));
  const age = fs.existsSync(fetched) ? Math.round((Date.now() - fs.statSync(fetched).mtimeMs) / 3600000) : null;
  return ok(`${CONFIG.base} at ${sha.slice(0, 8)}${age !== null && age > 24 ? ` (last fetch about ${age} h ago — git fetch origin main)` : ""}`);
});

check("baseline", () => {
  const sha = git(ROOT, "rev-parse", CONFIG.base);
  const base = json(path.join(FACTORY, "baseline.json"));
  if (!base || base.sha !== sha) return warn(`no baseline for ${CONFIG.base} at ${sha.slice(0, 8)}${base ? ` (it is for ${base.sha.slice(0, 8)})` : ""}: every failure on the base will count against the job — run: node factory/bin/gate.mjs --baseline (about 4 min)`);
  const failing = Object.keys(base.failing ?? {});
  return failing.length ? warn(`baseline: already failing on ${CONFIG.base}: ${failing.join(", ")} — put it on the backlog`) : ok(`baseline for ${sha.slice(0, 8)}, every check passes on the base`);
});

check("github", () => {
  const r = spawnSync("gh", ["auth", "status"], { encoding: "utf8", timeout: 20000 });
  if (r.status === 0) return ok("gh is signed in");
  const why = `${r.stderr ?? ""}${r.stdout ?? ""}`.trim().split("\n")[0] || (r.error ? r.error.message : "gh auth status failed");
  return CONFIG.publish ? bad(`${why} — publishing needs it; run: gh auth login`) : warn(`${why} (publish is off in config.json)`);
});

check("permissions", () => {
  // The rules Claude Code reads for this checkout. A missing rule does not break a job, but each
  // command it would cover waits for a person to approve it.
  const allow = [".claude/settings.json", ".claude/settings.local.json"]
    .flatMap((f) => json(path.join(ROOT, f))?.permissions?.allow ?? []);
  const has = (...rules) => rules.some((r) => allow.includes(r));
  const lacks = [];
  if (!has("Bash(node factory/bin/job.mjs *)")) lacks.push("Bash(node factory/bin/job.mjs *)");
  if (!has("Bash(node factory/bin/gate.mjs *)")) lacks.push("Bash(node factory/bin/gate.mjs *)");
  if (!has("Bash(git commit *)", "Bash(git -C * commit *)")) lacks.push("Bash(git -C * commit *) — the builder's commit (refused in job 001)");
  if (!has("Bash(git add *)", "Bash(git -C * add *)")) lacks.push("Bash(git -C * add *)");
  const stale = allow
    .map((r) => [r, r.match(/^Bash\(node (factory\/\S+\.m?js)\b/)?.[1]])
    .filter(([, file]) => file && !fs.existsSync(path.join(ROOT, file)))
    .map(([r]) => r);
  // `J publish` pushes from inside node; a Bash rule for git push only lets an agent push on its own.
  const pushes = allow.filter((r) => /^Bash\((git (-C \S+ )?push)/.test(r));
  if (!lacks.length && !stale.length && !pushes.length) return ok("the factory's commands are allowed");
  return warn([
    lacks.length ? `not allowed, so each one asks a person: ${lacks.join("; ")}` : "",
    stale.length ? `rules for files that do not exist: ${stale.join("; ")}` : "",
    pushes.length ? `rules that let an agent push without J publish (remove them): ${pushes.join("; ")}` : "",
  ].filter(Boolean).join(". "));
});

check("proof runner", () => {
  // The gate's fix-proof runs config.proofCommand with paths from the repository root. Run it once on
  // a test file that exists, so a command that cannot find tests is caught here, not at a job's gate.
  if (quick) return ok("skipped (--quick)");
  if (!CONFIG.proofCommand) return warn("config.json has no proofCommand — no fix can be proven by a test");
  let file = "";
  try { file = git(ROOT, "ls-files", "framework/*.test.ts").split("\n").find(Boolean) ?? ""; } catch { /* not a checkout */ }
  if (!file) return warn("no tracked framework/*.test.ts to try the proof command on");
  const cmd = CONFIG.proofCommand.replaceAll("{files}", `'${file}'`);
  const r = spawnSync("bash", ["-c", cmd], { cwd: ROOT, encoding: "utf8", timeout: 180000, env: { ...process.env, CI: "1", FORCE_COLOR: "0" } });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  if (/No test files found/i.test(out)) return bad(`proofCommand finds no test file at a path from the repository root (${file}) — fix proofCommand in factory/config.json`);
  if (r.status !== 0) return bad(`proofCommand fails on ${file}, which passes on the base (exit ${r.status ?? "timeout"}): ${out.trim().split("\n").slice(-2).join(" / ")}`);
  return ok(`proofCommand runs ${file}`);
});

check("agents", () => {
  // Each factory agent carries the scope hook (bin/scope.mjs) that keeps it to its own file.
  const dir = path.join(ROOT, ".claude/agents");
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".md")) : [];
  if (!files.length) return bad(".claude/agents has no agent files");
  const bare = files.filter((f) => !/scope\.mjs/.test(read(path.join(dir, f)) ?? ""));
  if (bare.length) return warn(`without the scope hook, so they may write anywhere: ${bare.join(", ")}`);
  return ok(`${files.length} agents, each limited to its own file; factory version ${factoryVersion()}`);
});

check("factory tests", () => {
  if (quick) return ok("skipped (--quick)");
  if (!fs.existsSync(path.join(FACTORY, "test"))) return warn("factory/test is missing — the factory's scripts are not tested here");
  const r = spawnSync(process.execPath, ["--test", path.join(FACTORY, "test")], { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  const count = (k) => (`${r.stdout}`.match(new RegExp(`^ℹ ${k} (\\d+)`, "m")) ?? [])[1];
  return r.status === 0 ? ok(`${count("pass")} pass`) : bad(`${count("fail") ?? "?"} of ${count("tests") ?? "?"} fail — run: node --test factory/test`);
});

const width = Math.max(...results.map((r) => r.name.length));
for (const r of results) console.log(`${r.level.padEnd(4)}  ${r.name.padEnd(width)}  ${r.say}`);
const fails = results.filter((r) => r.level === "FAIL").length;
const warns = results.filter((r) => r.level === "WARN").length;
console.log(fails ? `\n${fails} problem(s) would stop a job. Fix them before starting one.` : warns ? `\nReady, with ${warns} warning(s).` : "\nReady.");
process.exit(fails ? 1 : 0);
