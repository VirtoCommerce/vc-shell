#!/usr/bin/env node
/**
 * The gate: does a job's branch pass the scripted checks? No model takes part in the answer.
 *
 *   node factory/bin/gate.mjs <job>            run everything, write round-<n>/gate.md; exit 0 on PASS, 1 on FAIL
 *   node factory/bin/gate.mjs <job> --sync     first merge the base branch into the job's branch, then the same
 *   node factory/bin/gate.mjs --baseline       run the checks on the base itself and remember what already fails there
 *   node factory/bin/gate.mjs --hook           the builder's stop hook: quick checks, exit 2 with the reason on failure
 *
 * What it runs, in the job's worktree:
 *   1. the protected-paths rule from factory/config.json;
 *   2. factory/checks.sh of the checkout that holds the factory;
 *   3. bin/api-check.mts — the public API against the base, held to the spec's change class;
 *   4. bin/shots.mjs — screenshots of the changed components' stories;
 *   5. the fix-proof: the test the spec names under `## Proof` must fail with the branch's non-test
 *      files put back as they are on the base, and pass with them as they are on the branch;
 *   6. a tripwire on tests the branch weakens: an added .skip, .only, .todo, xit or xdescribe.
 * Every outside command runs under a time limit (config checkTimeoutMinutes); one that runs over is a
 * machine problem, never a pass.
 *
 * A check that fails on the base too (factory/baseline.json, same base commit) is reported but does
 * not fail the job: the branch did not cause it. For the unit tests this is decided per test file.
 *
 * gate.md starts with `GATE: PASS|FAIL`; on FAIL the second line says whose problem it is —
 * `CAUSE: change` (the builder fixes it), `CAUSE: protected` or `CAUSE: machine` (a person does).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { CONFIG, FACTORY, ROOT, changedFiles, copyIgnored, factoryVersion, find, git, jobDir, load, protectedHits, rootOf, roundDir, specFacts, verdict } from "./lib.mjs";

const CHECKS = path.join(FACTORY, "checks.sh");
const BASELINE = path.join(FACTORY, "baseline.json");
const die = (msg) => {
  console.error(`gate: ${msg}`);
  process.exit(2);
};
const plain = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
const LIMIT_S = Math.max(1, Math.round((CONFIG.checkTimeoutMinutes ?? 40) * 60));
// GNU timeout stops the whole process group (yarn, vitest and the browsers they start), not only the
// direct child; where it is missing, Node's own limit stops the child.
const HAS_TIMEOUT = spawnSync("timeout", ["--version"], { encoding: "utf8" }).status === 0;
/** spawnSync under the time limit. `timedOut` is true when the limit stopped it. */
function limited(cmd, args, opts) {
  const r = HAS_TIMEOUT
    ? spawnSync("timeout", ["-k", "20", String(LIMIT_S), cmd, ...args], { maxBuffer: 1 << 28, encoding: "utf8", ...opts })
    : spawnSync(cmd, args, { maxBuffer: 1 << 28, encoding: "utf8", timeout: LIMIT_S * 1000, killSignal: "SIGKILL", ...opts });
  r.timedOut = HAS_TIMEOUT ? r.status === 124 || r.status === 137 : r.error?.code === "ETIMEDOUT";
  return r;
}
const isTest = (file) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(file) || /(^|\/)__snapshots__\//.test(file);
const quote = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
const tail = (s, n) => plain(s).trimEnd().split("\n").slice(-n).join("\n");

/** The nearest folder at or above a changed file that holds stories, inside framework/ui. */
function storyDir(wt, file) {
  if (!file.startsWith("framework/ui/")) return null;
  let dir = path.dirname(file);
  while (dir.startsWith("framework/ui/")) {
    const abs = path.join(wt, dir);
    if (fs.existsSync(abs) && fs.readdirSync(abs).some((f) => /\.stories\.[jt]sx?$/.test(f))) return dir;
    dir = path.dirname(dir);
  }
  return null;
}

/** Runs checks.sh in a tree. Returns one entry per check and the test files that failed. */
function runChecks(cwd, quick = false, progress = null) {
  if (progress) {
    const all = fs.readFileSync(CHECKS, "utf8").split("\n").filter((l) => /^\s*run\s/.test(l)).length;
    fs.writeFileSync(progress, `::plan ${all + 3}\n`); // the checks, then the story tests, the API diff and the screenshots
  }
  const res = limited("bash", [CHECKS], { cwd, env: { ...process.env, ...(quick ? { QUICK: "1" } : {}), ...(progress ? { PROGRESS: progress } : {}), CI: "1", FORCE_COLOR: "0" } });
  const log = plain((res.stdout ?? "") + (res.stderr ?? ""));
  const checks = [];
  let current = null;
  for (const line of log.split("\n")) {
    const start = line.match(/^::check (\S+)/);
    const done = line.match(/^::done (\S+) exit=(\d+) seconds=(\d+)/);
    if (start) current = { name: start[1], exit: null, seconds: 0, out: [] };
    else if (done && current) {
      checks.push({ ...current, exit: Number(done[2]), seconds: Number(done[3]), out: current.out.join("\n") });
      current = null;
    } else if (current) current.out.push(line);
  }
  // A check the time limit cut off says nothing about the branch: it is the machine's problem, not a failure.
  if (current) checks.push({ ...current, exit: 255, cut: res.timedOut, out: current.out.join("\n") });
  const tests = new Set();
  for (const m of log.matchAll(/^\s*FAIL\s+(?:\|[^|]*\|\s+)?(\S+\.(?:test|spec)\.[cm]?[jt]sx?)/gm)) tests.add(m[1]);
  return { checks, tests: [...tests].sort(), log, started: res.status !== null && checks.length > 0, timedOut: res.timedOut };
}

function baseline() {
  const sha = git(ROOT, "rev-parse", CONFIG.base);
  try {
    const b = JSON.parse(fs.readFileSync(BASELINE, "utf8"));
    return b.sha === sha ? b : null;
  } catch {
    return null;
  }
}
/** Splits failed checks into the branch's own and those the base has too. */
function judge(result, base) {
  const own = [];
  const known = [];
  for (const c of result.checks.filter((x) => x.exit !== 0 && !x.cut)) {
    const onBase = base?.failing?.[c.name] !== undefined;
    if (!onBase) own.push({ ...c, why: "passes on the base" });
    else if (c.name === "unit-tests") {
      const fresh = result.tests.filter((t) => !base.tests.includes(t));
      if (fresh.length || !result.tests.length) own.push({ ...c, why: fresh.length ? `test files that pass on the base: ${fresh.join(", ")}` : "no failing test file could be read from the output" });
      else known.push({ ...c, why: `the same ${result.tests.length} test file(s) fail on the base` });
    } else known.push({ ...c, why: "fails on the base too" });
  }
  return { own, known };
}

function cmdBaseline() {
  const sha = git(ROOT, "rev-parse", CONFIG.base);
  const dir = path.join(ROOT, CONFIG.worktrees, "_base");
  if (fs.existsSync(dir)) git(dir, "checkout", "--detach", sha);
  else git(ROOT, "worktree", "add", "--detach", dir, sha);
  copyIgnored(dir);
  const r = runChecks(dir);
  if (!r.started) die("checks.sh did not start in the base tree — are dependencies installed?");
  const failing = Object.fromEntries(r.checks.filter((c) => c.exit !== 0).map((c) => [c.name, c.exit]));
  fs.writeFileSync(BASELINE, `${JSON.stringify({ sha, base: CONFIG.base, at: new Date().toISOString(), failing, tests: r.tests }, null, 2)}\n`);
  fs.writeFileSync(path.join(FACTORY, "baseline.log"), r.log);
  console.log(`baseline for ${CONFIG.base} (${sha.slice(0, 8)}): ${Object.keys(failing).length ? `already failing — ${Object.keys(failing).join(", ")}${r.tests.length ? ` (${r.tests.length} test files)` : ""}` : "all checks pass"}`);
}

/** Lines the branch adds to test files that switch a test off or narrow the run to some tests. */
function weakenedTests(wt, files) {
  const tests = files.filter((f) => f.status !== "D" && isTest(f.file) && !f.file.includes("__snapshots__")).map((f) => f.file);
  if (!tests.length) return [];
  let diff = "";
  try { diff = git(wt, "diff", "-U0", "--no-renames", git(wt, "merge-base", CONFIG.base, "HEAD"), "HEAD", "--", ...tests); } catch { return []; }
  const hits = [];
  let file = null;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) file = line.replace(/^\+\+\+ (b\/)?/, "");
    else if (/^\+[^+]/.test(line) && /\b(it|test|describe|suite|bench)\.(skip|only|todo|skipIf)\b|\b[xf](it|test|describe)\s*\(/.test(line)) hits.push(`${file}: ${line.slice(1).trim().slice(0, 120)}`);
  }
  return hits;
}

/**
 * The spec's `Proof: test <files>`: with the branch's non-test files put back as they are on the base,
 * the test must fail; with the branch as it is, it must pass. Returns { ok, cause, say }.
 * The worktree is left exactly at HEAD, or the run says it could not.
 */
function proveFix(wt, files, proof) {
  const run = () => limited("bash", ["-c", CONFIG.proofCommand.replaceAll("{files}", proof.files.map(quote).join(" "))], { cwd: wt, env: { ...process.env, CI: "1", FORCE_COLOR: "0" } });
  const missing = proof.files.filter((f) => !fs.existsSync(path.join(wt, f)));
  if (missing.length) return { cause: "change", say: `the proof test named in the spec is not on the branch: ${missing.join(", ")}` };
  if (!CONFIG.proofCommand) return { cause: "machine", say: "config.json has no proofCommand" };
  if (git(wt, "status", "--porcelain", "--untracked-files=no")) return { cause: "machine", say: "the worktree holds uncommitted changes, so the proof cannot put files back safely" };
  const code = files.filter((f) => !isTest(f.file));
  if (!code.length) return { cause: "change", say: "the branch changes no file but tests, so there is no change for the test to prove" };
  const mb = git(wt, "merge-base", CONFIG.base, "HEAD");
  const ranOut = (r) => r.timedOut || r.status === 126 || r.status === 127 || r.status === null;
  const noTests = (r) => /No test files found/i.test(plain(`${r.stdout ?? ""}${r.stderr ?? ""}`));
  let without;
  try {
    for (const f of code) {
      if (f.status === "A" || f.status === "C") fs.rmSync(path.join(wt, f.file), { force: true });
      else if (f.status === "R") { fs.rmSync(path.join(wt, f.file), { force: true }); git(wt, "checkout", mb, "--", f.from); }
      else git(wt, "checkout", mb, "--", f.file);
    }
    without = run();
  } finally {
    git(wt, "reset", "-q", "--hard", "HEAD");
  }
  if (git(wt, "status", "--porcelain", "--untracked-files=no")) return { cause: "machine", say: "the worktree could not be put back to HEAD after the proof — look before the next gate" };
  const tail3 = (r) => tail(`${r.stdout ?? ""}${r.stderr ?? ""}`, 3).replace(/\n/g, " / ");
  if (ranOut(without)) return { cause: "machine", say: `the proof command did not run to the end without the change (exit ${without.status}${without.timedOut ? ", time limit" : ""}): ${tail3(without)}` };
  if (noTests(without)) return { cause: "change", say: `the proof command found no test file for ${proof.files.join(", ")}` };
  if (without.status === 0) return { cause: "change", say: `${proof.files.join(", ")} passes without the change too, so it does not show what the change fixes` };
  const withIt = run();
  if (ranOut(withIt)) return { cause: "machine", say: `the proof command did not run to the end with the change (exit ${withIt.status}${withIt.timedOut ? ", time limit" : ""})` };
  if (withIt.status !== 0) return { cause: "change", say: `${proof.files.join(", ")} fails with the change: ${tail3(withIt)}` };
  return { ok: true, say: `${proof.files.join(", ")} fails without the change and passes with it` };
}

function cmdGate(ref, sync) {
  const job = find(load(), ref);
  if (job.round < 1) die(`${job.id} has no round yet — run: node factory/bin/job.mjs move ${job.id} gate`);
  const wt = rootOf(job);
  const out = roundDir(job);
  fs.mkdirSync(out, { recursive: true });
  // A run in the same round must not leave the last run's verdict on show while it works:
  // the old report is kept under a try number, its by-products are removed and written again.
  if (fs.existsSync(path.join(out, "gate.md"))) {
    let k = 1;
    while (fs.existsSync(path.join(out, `gate-try${k}.md`))) k += 1;
    fs.renameSync(path.join(out, "gate.md"), path.join(out, `gate-try${k}.md`));
  }
  for (const stale of ["api-diff.md", "checks.log", "progress.log", "shots"]) fs.rmSync(path.join(out, stale), { recursive: true, force: true });
  const notes = [];
  let cause = null;

  if (sync) {
    const behind = Number(git(wt, "rev-list", "--count", `HEAD..${CONFIG.base}`));
    if (behind) {
      const m = spawnSync("git", ["merge", "--no-edit", CONFIG.base], { cwd: wt, encoding: "utf8" });
      if (m.status !== 0) {
        spawnSync("git", ["merge", "--abort"], { cwd: wt });
        notes.push(`Merging ${CONFIG.base} (${behind} commits ahead) conflicts. The builder resolves it.`);
        cause = "change";
      } else notes.push(`Merged ${behind} commit(s) from ${CONFIG.base} before checking.`);
    } else notes.push(`Already up to date with ${CONFIG.base}.`);
  }

  const files = changedFiles(job);
  const protectedChanged = protectedHits(files);
  const weakened = weakenedTests(wt, files);

  const progress = path.join(out, "progress.log");
  const step = (line) => fs.appendFileSync(progress, `${line}\n`);
  const result = runChecks(wt, false, progress);

  // Story tests, the way CI runs them (Chromium, each story's play function and the a11y check),
  // for the component folders this branch touches. The whole suite takes two CI shards; a job pays
  // for its own components only.
  const storyDirs = [...new Set(files.filter((f) => f.status !== "D").map((f) => storyDir(wt, f.file)).filter(Boolean))].sort();
  let storiesMachine = null;
  if (storyDirs.length) {
    step("::check story-tests");
    const t0 = Date.now();
    const st = limited("yarn", ["vitest", "--project=storybook", "run", ...storyDirs], { cwd: wt, env: { ...process.env, CI: "1", FORCE_COLOR: "0" } });
    if (st.timedOut) storiesMachine = `the story tests did not finish within ${CONFIG.checkTimeoutMinutes} min`;
    const text = plain((st.stdout ?? "") + (st.stderr ?? ""));
    const seconds = Math.round((Date.now() - t0) / 1000);
    if (storiesMachine) { /* already a machine problem */ } else if (/Executable doesn't exist|browserType\.launch/.test(text)) storiesMachine = "the story tests could not start a browser — run once: yarn playwright install chromium";
    else result.checks.push({ name: "story-tests", exit: st.status ?? 255, seconds, out: text });
    result.log += `\n::check story-tests (${storyDirs.join(" ")})\n${text}\n::done story-tests exit=${st.status ?? 255} seconds=${seconds}\n`;
    step(`::done story-tests exit=${storiesMachine ? 1 : st.status ?? 255} seconds=${seconds}`);
  }
  const base = baseline();
  const { own, known } = judge(result, base);
  fs.writeFileSync(path.join(out, "checks.log"), result.log);

  step("::check api-diff");
  const spec = path.join(jobDir(job), "spec.md");
  const api = limited(path.join(ROOT, "node_modules/.bin/tsx"), [path.join(FACTORY, "bin/api-check.mts"), "--root", wt, "--base", CONFIG.base, "--out", out, "--spec", spec], { cwd: ROOT });
  const apiWord = verdict(path.join(out, "api-diff.md"), "api");
  step(`::done api-diff exit=${["NONE", "ADDED", "CHANGED", "REMOVED"].includes(apiWord) ? 0 : 1} seconds=0`);
  step("::check screenshots");
  const shots = limited("node", [path.join(FACTORY, "bin/shots.mjs"), "--root", wt, "--port", String(job.port ?? 6011), "--base", CONFIG.base, "--out", path.join(out, "shots")], { cwd: ROOT });
  const shotsWord = verdict(path.join(out, "shots/index.md"), "shots");
  step(`::done screenshots exit=${shotsWord === "UNAVAILABLE" ? 1 : 0} seconds=0`);

  // The fix-proof, only on a branch that is otherwise sound: a failing build proves nothing either way.
  const { cls, proof } = specFacts(job);
  let proofLine = (CONFIG.proofRequired ?? []).includes(cls) ? "Proof: not declared in the spec" : null;
  let proofResult = null;
  if (proof.kind === "test" && !own.length && !protectedChanged.length && !weakened.length && result.started && !result.timedOut) {
    step("::check fix-proof");
    proofResult = proveFix(wt, files, proof);
    step(`::done fix-proof exit=${proofResult.ok ? 0 : 1} seconds=0`);
    proofLine = `Proof: ${proofResult.ok ? "" : "FAILED — "}${proofResult.say}`;
  } else if (proof.kind === "test") proofLine = `Proof: ${proof.files.join(", ")} — not run, the branch fails the checks above`;
  else if (proof.kind === "shots") proofLine = `Proof: screenshots of ${proof.story} — judged by review-ui`;
  else if (proof.kind === "none") proofLine = `Proof: none — ${proof.reason}`;
  step("::end");

  const machine = [];
  if (storiesMachine) machine.push(storiesMachine);
  if (result.timedOut) machine.push(`checks.sh did not finish within ${CONFIG.checkTimeoutMinutes} min`);
  else if (!result.started) machine.push("checks.sh did not start (are dependencies installed in the worktree?)");
  if (api.timedOut) machine.push(`the API check did not finish within ${CONFIG.checkTimeoutMinutes} min`);
  if (shots.timedOut) machine.push(`the screenshots did not finish within ${CONFIG.checkTimeoutMinutes} min`);
  if (proofResult?.cause === "machine") machine.push(`fix-proof: ${proofResult.say}`);
  if (!apiWord || apiWord === "INVALID") machine.push(`the API check did not produce ${apiWord ? "a readable " : ""}api-diff.md: ${tail((api.stderr ?? "") + (api.stdout ?? ""), 3)}`);
  if (!shotsWord || shotsWord === "UNAVAILABLE" || shotsWord === "INVALID") machine.push("the screenshots could not be taken (see shots/index.md)");
  const apiBeyond = apiWord && apiWord !== "INVALID" && api.status === 1;

  const proofFailed = proofResult?.cause === "change";
  if (!cause) cause = protectedChanged.length || weakened.length ? "protected" : own.length || apiBeyond || proofFailed ? "change" : machine.length ? "machine" : null;
  const outcome = cause ? "FAIL" : "PASS";
  const sha = git(wt, "rev-parse", "HEAD");
  const commit = sha.slice(0, 8);
  const total = result.checks.reduce((n, c) => n + c.seconds, 0);

  const summary = [
    `${result.checks.length - own.length - known.length} of ${result.checks.length} checks pass on commit ${commit} (${total} s)` + (own.length ? `; failing because of this branch: ${own.map((c) => c.name).join(", ")}` : ""),
    ...(known.length ? [`Failing on ${CONFIG.base} too, not counted: ${known.map((c) => c.name).join(", ")}`] : []),
    `API: ${apiWord ?? "not checked"}${apiBeyond ? " — more than the spec's change class permits" : ""}. Screenshots: ${shotsWord ?? "not taken"}`,
    ...(protectedChanged.length ? [`Protected files changed: ${protectedChanged.join(", ")}`] : []),
    ...(weakened.length ? [`Tests switched off or narrowed by this branch (a person decides): ${weakened.join("; ")}`] : []),
    ...(proofLine ? [proofLine] : []),
    ...machine.map((m) => `Machine problem: ${m}`),
    ...notes,
    ...(base ? [] : [`No baseline for ${CONFIG.base} at its current commit, so every failure counts. Run: node factory/bin/gate.mjs --baseline`]),
  ];
  const md = [
    `GATE: ${outcome}`,
    ...(cause ? [`CAUSE: ${cause}`] : []),
    // job.mjs lets the job past the gate only while the branch is still at this commit.
    `SHA: ${sha}`,
    // Which scripts, checks, rules and prompts judged it (bin/lib.mjs factoryVersion).
    `FACTORY: ${factoryVersion()}`,
    "",
    "## Summary",
    ...summary.map((s) => `- ${s}`),
    "",
    `API: ${apiWord ?? "UNAVAILABLE"}`,
    `SHOTS: ${shotsWord ?? "UNAVAILABLE"}`,
    "",
    "## Checks",
    "| Check | Result | Seconds | Note |",
    "|---|---|---|---|",
    ...result.checks.map((c) => {
      const o = own.find((x) => x.name === c.name);
      const k = known.find((x) => x.name === c.name);
      return `| ${c.name} | ${c.exit === 0 ? "pass" : c.cut ? "cut off by the time limit" : o ? `**fail** (exit ${c.exit})` : `fails on base (exit ${c.exit})`} | ${c.seconds} | ${(o ?? k)?.why ?? ""} |`;
    }),
    "",
    ...own.flatMap((c) => [`## ${c.name} — last 40 lines`, "```", tail(c.out, 40), "```", ""]),
    ...(result.tests.length ? ["## Failing test files", ...result.tests.map((t) => `- \`${t}\`${base?.tests?.includes(t) ? " (fails on the base too)" : ""}`), ""] : []),
    "The full output is in `checks.log` next to this file.",
    "",
  ].join("\n");
  fs.writeFileSync(path.join(out, "gate.md"), md);
  console.log(`GATE: ${outcome}${cause ? ` (cause: ${cause})` : ""} — ${job.id} round ${job.round}. ${summary[0]}`);
  process.exit(outcome === "PASS" ? 0 : 1);
}

/** Stop hook of the builder: one nudge when the quick checks fail in its worktree. Never blocks twice. */
function cmdHook() {
  let event = {};
  try { event = JSON.parse(fs.readFileSync(0, "utf8")); } catch { process.exit(0); }
  if (event.stop_hook_active) process.exit(0);
  const transcript = event.agent_transcript_path ?? event.transcript_path;
  let first = "";
  try { first = fs.readFileSync(String(transcript).replace(/^~/, process.env.HOME ?? ""), "utf8").split("\n")[0]; } catch { process.exit(0); }
  const id = (first.match(/factory\/jobs\/([0-9]{3}-[a-z0-9-]+)/) ?? [])[1];
  const job = id && load().jobs.find((j) => j.id === id);
  if (!job) process.exit(0);
  const r = runChecks(rootOf(job), true);
  const { own } = judge(r, baseline());
  if (!r.started || !own.length) process.exit(0);
  console.error(`The quick checks fail in your worktree: ${own.map((c) => c.name).join(", ")}. The gate will reject this build. Fix it, or state in build.md why you cannot.\n\n${own.map((c) => `--- ${c.name}\n${tail(c.out, 25)}`).join("\n\n")}`);
  process.exit(2);
}

const args = process.argv.slice(2);
if (args[0] === "--baseline") cmdBaseline();
else if (args[0] === "--hook") cmdHook();
else if (args[0] && !args[0].startsWith("-")) cmdGate(args[0], args.includes("--sync"));
else die("usage: gate.mjs <job> [--sync] | --baseline | --hook");
