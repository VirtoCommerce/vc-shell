/**
 * The person's controls and the board's own safety: the spec's go-ahead, a spec that is not rewritten
 * mid-build, one job per Jira issue, the board lock, staleness, the budget and closing a job.
 *
 *   node --test factory/test
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, test } from "node:test";

import { makeWorld } from "./fixtures.mjs";

let w;
afterEach(() => w?.cleanup());
const ok = (r) => assert.equal(r.code, 0, r.out);
const refused = (r, pattern) => {
  assert.notEqual(r.code, 0, `expected a refusal, got: ${r.out}`);
  assert.match(r.out, pattern);
};
const editBoard = (fn) => {
  const file = path.join(w.repo, "factory/board.json");
  const b = JSON.parse(fs.readFileSync(file, "utf8"));
  fn(b);
  fs.writeFileSync(file, JSON.stringify(b));
};
const editConfig = (fn) => {
  const file = path.join(w.repo, "factory/config.json");
  const c = JSON.parse(fs.readFileSync(file, "utf8"));
  fn(c);
  fs.writeFileSync(file, JSON.stringify(c));
};

describe("the spec before the build", () => {
  test("a new API is not built before a person confirms its shape", () => {
    w = makeWorld();
    const job = w.newJob("new prop", { cls: "new-api", to: "spec" });
    refused(w.J("move", job.id, "build"), /API shape of a new-api change.*\/factory confirm/);
    ok(w.J("confirm", job.id));
    ok(w.J("move", job.id, "build"));
  });

  test("a spec changed after the go-ahead needs a new one", () => {
    w = makeWorld();
    const job = w.newJob("new prop", { cls: "new-api", to: "spec" });
    ok(w.J("confirm", job.id));
    fs.appendFileSync(path.join(job.dir, "spec.md"), "\n- one more prop\n");
    refused(w.J("move", job.id, "build"), /changed after the last go-ahead/);
  });

  test("a new-api spec without an API shape goes back to the spec-writer", () => {
    w = makeWorld();
    const job = w.newJob("new prop", { cls: "new-api", to: "spec" });
    fs.writeFileSync(path.join(job.dir, "spec.md"), "# Spec\n\n## Change class\nnew-api\n\n## Proof\ntest framework/x.test.ts\n");
    refused(w.J("move", job.id, "build"), /no ## API shape/);
  });

  test("a spec has to say how the change is proven, and `none` needs a reason", () => {
    w = makeWorld();
    const missing = w.newJob("no proof", { to: "spec", proof: null });
    refused(w.J("move", missing.id, "build"), /no ## Proof/);
    const bare = w.newJob("bare none", { to: "spec", proof: "none" });
    refused(w.J("move", bare.id, "build"), /## Proof in spec\.md says "none"/);
    const vague = w.newJob("vague", { to: "spec", proof: "we will see" });
    refused(w.J("move", vague.id, "build"), /is not test <test file>/);
    const test_ = w.newJob("with a test", { to: "spec", proof: "test `framework/ui/a.test.ts`" });
    ok(w.J("move", test_.id, "build"));
  });

  test("docs-or-tests-only does not need a proof", () => {
    w = makeWorld();
    const job = w.newJob("docs", { cls: "docs-or-tests-only", to: "spec", proof: null });
    ok(w.J("move", job.id, "build"));
  });

  test("a pull request of an unproven change says so first", () => {
    w = makeWorld({ gh: "ok" });
    const job = w.newJob("unproven");
    w.commit(job, { files: { "framework/core/x.ts": "export const a = 2;\n" } });
    fs.writeFileSync(path.join(job.dir, "pr.md"), "fix(framework): unproven\n\nbody\n");
    refused(w.J("publish", job.id), /starts with: Proof: none — the test world/);
    fs.writeFileSync(path.join(job.dir, "pr.md"), "fix(framework): unproven\n\nProof: none — the test world has no test runner\n\nbody\n");
    ok(w.J("publish", job.id));
  });

  test("the builder cannot rewrite the spec it is judged by", () => {
    w = makeWorld();
    const job = w.newJob("class swap");
    w.commit(job, { files: { "framework/core/x.ts": "export const a = 2;\n" } });
    w.J("publish", job.id);
    fs.writeFileSync(path.join(job.dir, "spec.md"), fs.readFileSync(path.join(job.dir, "spec.md"), "utf8").replace("fix-no-api-change", "breaking"));
    refused(w.J("move", job.id, "gate"), /spec\.md changed after the build started.*\/factory rework/);
  });
});

describe("one job per Jira issue", () => {
  test("a second open job on the same issue is refused; after the first is closed it is not", () => {
    w = makeWorld();
    ok(w.J("new", "first", "--jira", "VM-1"));
    refused(w.J("new", "second", "--jira", "VM-1"), /001-first already works on VM-1/);
    ok(w.J("reject", "001", "duplicate"));
    ok(w.J("new", "second", "--jira", "VM-1"));
  });

  test("an issue the base branch already names is a note, not a refusal", () => {
    w = makeWorld();
    w.git(w.repo, "commit", "-q", "--allow-empty", "-m", "fix: something (VM-7)");
    w.git(w.repo, "push", "-q", "origin", "main");
    w.git(w.repo, "fetch", "-q", "origin");
    const r = w.J("new", "again", "--jira", "VM-7");
    ok(r);
    assert.match(r.out, /already has commits naming VM-7/);
  });
});

describe("the board lock", () => {
  const lock = () => path.join(w.repo, "factory/board.json.lock");

  test("a lock whose holder is dead is taken at once", () => {
    w = makeWorld();
    fs.mkdirSync(lock());
    fs.writeFileSync(path.join(lock(), "owner"), "999999"); // no such process
    const t0 = Date.now();
    ok(w.J("status"));
    assert.ok(Date.now() - t0 < 5000, "no wait for a dead holder");
    assert.equal(fs.existsSync(lock()), false, "the process removes the lock it took");
  });

  test("a live holder is waited for, not broken, and its lock is not removed by the waiter", async () => {
    w = makeWorld();
    fs.mkdirSync(lock());
    fs.writeFileSync(path.join(lock(), "owner"), String(process.pid)); // this test process: alive
    const child = spawn("node", [path.join(w.repo, "factory/bin/job.mjs"), "status"], { cwd: w.repo, env: { ...process.env, FACTORY_LOCK_MAX_MS: "600000" } });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { out += d; });
    const exited = new Promise((resolve) => child.on("exit", resolve));
    await new Promise((r) => setTimeout(r, 2500));
    assert.equal(child.exitCode, null, `the waiter is still waiting: ${out}`);
    assert.equal(fs.readFileSync(path.join(lock(), "owner"), "utf8"), String(process.pid), "the holder's lock is untouched");
    assert.match(out, new RegExp(`waiting for pid ${process.pid}`));
    fs.rmSync(lock(), { recursive: true });
    assert.equal(await exited, 0, out);
  });
});

describe("the job's branch", () => {
  test("move takes no --branch: a job's branch is always factory/<job-id>", () => {
    w = makeWorld();
    const job = w.newJob("branch", { to: "spec" });
    refused(w.J("move", job.id, "build", "--branch", "main"), /takes no --branch/);
    assert.equal(w.jobOf(job.id).branch ?? null, null);
  });

  test("publish pushes only factory/<job-id>, even if the board names another branch", () => {
    w = makeWorld({ gh: "ok" });
    const job = w.newJob("other branch");
    w.commit(job, { files: { "framework/core/x.ts": "export const a = 2;\n" } });
    editBoard((b) => { b.jobs.find((j) => j.id === job.id).branch = "main"; });
    refused(w.J("publish", job.id), /branch is main, not factory\//);
    assert.equal(w.git(w.repo, "ls-remote", "--heads", "origin", "main").split("\n").length, 1);
    assert.equal(w.git(w.repo, "ls-remote", "origin", "refs/heads/main").split(/\s/)[0], w.git(w.repo, "rev-parse", "origin/main"));
  });

  test("a job back from needs-human is held to the spec's go-ahead too", () => {
    w = makeWorld();
    const job = w.newJob("go-ahead");
    ok(w.J("move", job.id, "needs-human", "--note", "paused"));
    // The spec now names a protected file that nobody has agreed to.
    w.write(`factory/jobs/${job.id}/spec.md`, `${fs.readFileSync(path.join(job.dir, "spec.md"), "utf8")}\n## Protected files\n- eslint.config.mjs\n`);
    refused(w.J("move", job.id, "build"), /needs a person's go-ahead.*protected files \(eslint\.config\.mjs\)/);
    ok(w.J("confirm", job.id));
    ok(w.J("move", job.id, "build"));
  });
});

describe("status, budget and closing", () => {
  test("a job unchanged for longer than staleMinutes is marked STALE", () => {
    w = makeWorld();
    const job = w.newJob("idle");
    editBoard((b) => { b.jobs[0].history.at(-1).at = new Date(Date.now() - 3 * 3600e3).toISOString(); });
    assert.match(w.J("status").out, new RegExp(`${job.id}\\s+build.*STALE \\(180 min at build`));
  });

  test("a job over its budget is stopped: no move but needs-human", () => {
    w = makeWorld();
    const job = w.newJob("costly");
    w.commit(job, { files: { "framework/core/x.ts": "export const a = 2;\n" } });
    w.J("publish", job.id);
    editConfig((c) => { c.budgetUsd = 1; });
    w.fakeTranscript(job, { model: "claude-opus-5-5", output: 100000 }); // $2 at the config's prices
    refused(w.J("move", job.id, "gate"), /used \$2\.00 at API prices, over the \$1 limit .* — move to needs-human/);
    assert.match(w.J("sync", job.id).out, /stop its agents and move it to needs-human/);
    ok(w.J("move", job.id, "needs-human"));
  });

  test("reject names what may still run, and --clean removes the worktree", () => {
    w = makeWorld();
    const job = w.newJob("abandon");
    const r = w.J("reject", job.id, "not needed", "--clean");
    ok(r);
    assert.match(r.out, new RegExp(`Stop what may still run for it: builder-${job.id}`));
    assert.match(r.out, /Removed .*branch factory\/.* is kept/);
    assert.equal(fs.existsSync(job.wt), false);
    assert.equal(w.jobOf(job.id).note, "not needed");
  });
});
