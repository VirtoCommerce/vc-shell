/**
 * A throwaway world for the factory's scripts: a git repository with a local bare "origin", a copy of
 * factory/bin and config.json, an empty board, and a `gh` that always fails. Nothing here touches the
 * real board, GitHub or Jira.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FACTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPTS = ["job.mjs", "lib.mjs", "route.mjs", "gate.mjs", "doctor.mjs", "scope.mjs"];

// The tests must not depend on the user's git config (hooks, signing, default branch).
const GIT_ENV = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

const write = (root, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};

/**
 * `gh: "ok"` answers pr create/edit/ready as GitHub would; the default fails every call.
 * `gateTools: true` lets the real gate.mjs run: checks.sh, tsx (the API check) and shots.mjs are
 * replaced by stand-ins that pass, so what is exercised is the gate's own logic, not yarn or a browser.
 */
export function makeWorld({ gh = "fail", gateTools = false, env: extraEnv = {} } = {}) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "factory-test-"));
  const origin = path.join(top, "origin.git");
  const repo = path.join(top, "repo");
  const fakeBin = path.join(top, "fake-bin");
  // HOME too: the scripts read agent transcripts under ~/.claude, and the tests must not see the real ones.
  const env = { ...process.env, ...GIT_ENV, HOME: path.join(top, "home"), ...extraEnv, PATH: `${fakeBin}:${process.env.PATH}` };
  const git = (cwd, ...args) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

  git(top, "init", "-q", "--bare", origin);
  git(top, "init", "-q", "-b", "main", repo);
  write(repo, "framework/core/x.ts", "export const a = 1;\n");
  write(repo, ".github/workflows/ci.yml", "name: ci\n");
  write(repo, ".gitignore", ".worktrees\nfactory\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "init");
  git(repo, "remote", "add", "origin", origin);
  git(repo, "push", "-q", "origin", "main");
  git(repo, "fetch", "-q", "origin");

  for (const f of SCRIPTS) write(repo, `factory/bin/${f}`, fs.readFileSync(path.join(FACTORY, "bin", f), "utf8"));
  write(repo, "factory/config.json", fs.readFileSync(path.join(FACTORY, "config.json"), "utf8"));
  write(repo, "factory/board.json", '{"jobs":[]}\n');
  write(repo, "factory/backlog.md", "");
  fs.mkdirSync(path.join(repo, "factory/jobs"));
  const failing = 'echo "fake gh: $*" >&2\nexit 1';
  const working = 'case "$1 $2" in\n  "pr create") echo "https://example.invalid/pull/1" ;;\n  "pr edit"|"pr ready"|"auth status") ;;\n  *) ' + failing.replace("\n", "; ") + " ;;\nesac";
  write(fakeBin, "gh", `#!/bin/sh\n${gh === "ok" ? working : failing}\n`);
  if (gateTools) {
    write(repo, "factory/checks.sh", "#!/usr/bin/env bash\nfor c in typecheck lint unit-tests; do echo \"::check $c\"; echo \"::done $c exit=0 seconds=0\"; done\n");
    write(repo, "node_modules/.bin/tsx", '#!/bin/sh\nwhile [ $# -gt 0 ]; do [ "$1" = "--out" ] && out="$2"; shift; done\nmkdir -p "$out" && printf "API: NONE\\n" > "$out/api-diff.md"\n');
    fs.chmodSync(path.join(repo, "node_modules/.bin/tsx"), 0o755);
    write(repo, "factory/bin/shots.mjs", 'import fs from "node:fs";\nimport path from "node:path";\nconst out = path.resolve(process.argv[process.argv.indexOf("--out") + 1]);\nfs.mkdirSync(out, { recursive: true });\nfs.writeFileSync(path.join(out, "index.md"), "SHOTS: NONE\\n");\n');
  }
  fs.chmodSync(path.join(fakeBin, "gh"), 0o755);

  const run = (script, ...args) => {
    const r = spawnSync("node", [path.join(repo, "factory/bin", script), ...args], { cwd: repo, env, encoding: "utf8" });
    return { code: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
  };
  const J = (...args) => run("job.mjs", ...args);
  const board = () => JSON.parse(fs.readFileSync(path.join(repo, "factory/board.json"), "utf8"));
  const jobOf = (id) => board().jobs.find((j) => j.id === id);

  /** A job brought to `build`, with its worktree. Returns { id, dir, wt }. */
  /** A job taken through intake and spec up to `to`; `spec` is appended to the spec's text. */
  function newJob(title, { cls = "fix-no-api-change", jira, spec = "", proof = "none — the test world has no test runner", to: last = "build", confirm = true } = {}) {
    const made = J("new", title, ...(jira ? ["--jira", jira] : []));
    if (made.code !== 0) throw new Error(made.out);
    const id = made.out.trim().split("\n").pop();
    const dir = path.join(repo, "factory/jobs", id);
    write(dir, "intake.md", "DECISION: ACCEPT\nRISK: low\nSURFACES: none\n\nok\n");
    const shape = ["new-api", "breaking"].includes(cls) ? "\n## API shape\n- prop `readonly: boolean`\n" : "";
    write(dir, "spec.md", `# Spec\n\n## Change class\n${cls}\n${proof === null ? "" : `\n## Proof\n${proof}\n`}${shape}${spec}`);
    const r = J("move", id, "spec");
    if (r.code !== 0) throw new Error(r.out);
    if (last === "spec") return { id, dir, wt: null };
    if (shape && confirm) J("confirm", id);
    const b = J("move", id, "build");
    if (b.code !== 0) throw new Error(b.out);
    write(dir, "build.md", "built\n");
    write(dir, "pr.md", `fix(framework): test change\n\n${proof?.startsWith("none") ? `Proof: ${proof}\n\n` : ""}body\n`);
    return { id, dir, wt: jobOf(id).worktree };
  }

  /** Commits in the job's worktree: `files` to write, `moves` as [from, to] pairs. */
  function commit(job, { files = {}, moves = [] }, message = "change") {
    for (const [rel, text] of Object.entries(files)) write(job.wt, rel, text);
    for (const [from, to] of moves) {
      fs.mkdirSync(path.dirname(path.join(job.wt, to)), { recursive: true });
      git(job.wt, "mv", from, to);
    }
    git(job.wt, "add", "-A");
    git(job.wt, "commit", "-qm", message);
    return git(job.wt, "rev-parse", "HEAD");
  }

  /** A subagent transcript for the job, as Claude Code writes it, with one answer of `output` tokens. */
  function fakeTranscript(job, { model, output }) {
    const dir = path.join(env.HOME, ".claude/projects", repo.replace(/[^A-Za-z0-9]/g, "-"), "session-1/subagents");
    write(dir, "agent-1.jsonl", `${JSON.stringify({ message: { content: `work on factory/jobs/${job.id}` } })}\n${JSON.stringify({ type: "assistant", message: { id: "m1", model, usage: { input_tokens: 0, output_tokens: output } } })}\n`);
  }

  const head = (job) => git(job.wt, "rev-parse", "HEAD");
  const roundOf = (job) => path.join(job.dir, `round-${jobOf(job.id).round}`);

  /** Writes the current round's gate.md (and, on PASS, api-diff.md and shots/index.md) the way gate.mjs would.
   *  `sha`: the commit the report names — the branch head by default, `null` for a report without the line. */
  function writeGate(job, verdict, { cause = verdict === "FAIL" ? "change" : null, sha = head(job) } = {}) {
    const lines = [`GATE: ${verdict}`, ...(cause ? [`CAUSE: ${cause}`] : []), ...(sha ? [`SHA: ${sha}`] : []), "", "## Summary", "- test"];
    write(roundOf(job), "gate.md", `${lines.join("\n")}\n`);
    if (verdict === "PASS") {
      write(roundOf(job), "api-diff.md", "API: NONE\n");
      write(roundOf(job), "shots/index.md", "SHOTS: NONE\n");
    }
  }

  /** First line of each review file of the current round: { api: "VERDICT: PASS", … }. */
  function writeReviews(job, firstLines) {
    for (const [r, line] of Object.entries(firstLines)) write(roundOf(job), `review-${r}.md`, `${line}\n\n## Summary\n- test\n`);
  }
  const writeDecision = (job, line) => write(job.dir, "decision.md", `${line}\n\n## Summary\n- test\n`);

  const cleanup = () => fs.rmSync(top, { recursive: true, force: true });
  return { top, repo, origin, git, run, J, fakeTranscript, write: (rel, text) => write(repo, rel, text), board, jobOf, head, newJob, commit, writeGate, writeReviews, writeDecision, cleanup };
}
