/**
 * The real gate.mjs, with its outside tools (checks.sh, the API check, screenshots) stood in for:
 * what it writes into gate.md and what job.mjs then allows.
 *
 *   node --test factory/test
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { makeWorld } from "./fixtures.mjs";

let w;
beforeEach(() => { w = makeWorld({ gateTools: true }); });
afterEach(() => w.cleanup());

/** A job at `gate`, published, with one ordinary commit (and `files` besides). */
function atGate({ proof, files = {} } = {}) {
  const job = w.newJob("gate run", proof ? { proof } : {});
  if (proof && !proof.startsWith("none")) fs.writeFileSync(path.join(job.dir, "pr.md"), "fix(framework): x\n\nbody\n");
  w.commit(job, { files: { "framework/core/x.ts": "export const a = 2;\n", ...files } });
  w.J("publish", job.id);
  assert.equal(w.J("move", job.id, "gate").code, 0);
  return job;
}
const gateText = (job) => fs.readFileSync(path.join(job.dir, `round-${w.jobOf(job.id).round}`, "gate.md"), "utf8");
const editConfig = (fn) => {
  const file = path.join(w.repo, "factory/config.json");
  const c = JSON.parse(fs.readFileSync(file, "utf8"));
  fn(c);
  fs.writeFileSync(file, JSON.stringify(c));
};
const gateHeader = (job) => fs.readFileSync(path.join(job.dir, `round-${w.jobOf(job.id).round}`, "gate.md"), "utf8").split(/\n\s*\n/)[0].split("\n");

test("a passing gate names the full commit it checked, and the job goes on", () => {
  const job = atGate();
  const r = w.run("gate.mjs", job.id);
  assert.equal(r.code, 0, r.out);
  const header = gateHeader(job);
  assert.deepEqual(header.slice(0, 2), ["GATE: PASS", `SHA: ${w.head(job)}`]);
  assert.match(header[2], /^FACTORY: [0-9a-f]{12}$/, "the report names the version of the factory that judged it");
  assert.equal(header.length, 3);
  assert.equal(w.J("move", job.id, "review").code, 0);
});

test("after a new commit the old report no longer counts; a fresh gate run does", () => {
  const job = atGate();
  w.run("gate.mjs", job.id);
  w.commit(job, { files: { "framework/core/x.ts": "export const a = 3;\n" } }, "after the gate");
  assert.match(w.J("move", job.id, "review").out, /moved after the gate/);
  assert.equal(w.run("gate.mjs", job.id).code, 0);
  assert.equal(gateHeader(job)[1], `SHA: ${w.head(job)}`);
  assert.equal(w.J("move", job.id, "review").code, 0);
});

test("a workflow added on the branch fails the gate as protected, for a person", () => {
  const job = atGate();
  w.commit(job, { files: { ".github/workflows/new.yml": "on: push\n" } }, "adds a workflow");
  const r = w.run("gate.mjs", job.id);
  assert.equal(r.code, 1, r.out);
  assert.deepEqual(gateHeader(job).slice(0, 2), ["GATE: FAIL", "CAUSE: protected"]);
  assert.match(w.J("move", job.id, "build").out, /cannot fix \(protected\) — move to needs-human/);
});

// The stand-in for the test runner: the "test" passes when framework/core/x.ts holds the fix (a = 2).
const RUNNER = `for f in {files}; do test -f "$f" || { echo "No test files found"; exit 1; }; done; grep -q "a = 2" framework/core/x.ts`;

test("fix-proof: a test that fails without the change and passes with it proves the fix", () => {
  editConfig((c) => { c.proofCommand = RUNNER; });
  const job = atGate({ proof: "test framework/x.test.ts", files: { "framework/x.test.ts": "expect(a).toBe(2)\n" } });
  const r = w.run("gate.mjs", job.id);
  assert.equal(r.code, 0, r.out);
  assert.match(gateText(job), /Proof: framework\/x\.test\.ts fails without the change and passes with it/);
  assert.equal(fs.readFileSync(path.join(job.wt, "framework/core/x.ts"), "utf8"), "export const a = 2;\n", "the worktree is back at HEAD");
  assert.equal(w.git(job.wt, "status", "--porcelain"), "", "nothing is left changed or staged");
});

test("fix-proof: a test that passes without the change too fails the gate for the builder", () => {
  editConfig((c) => { c.proofCommand = "true {files}"; });
  const job = atGate({ proof: "test framework/x.test.ts", files: { "framework/x.test.ts": "expect(true).toBe(true)\n" } });
  const r = w.run("gate.mjs", job.id);
  assert.equal(r.code, 1, r.out);
  assert.deepEqual(gateHeader(job).slice(0, 2), ["GATE: FAIL", "CAUSE: change"]);
  assert.match(gateText(job), /Proof: FAILED — framework\/x\.test\.ts passes without the change too/);
});

test("fix-proof: a proof test that is not on the branch, or that the runner cannot find, is the builder's to fix", () => {
  editConfig((c) => { c.proofCommand = RUNNER; });
  const job = atGate({ proof: "test framework/missing.test.ts" });
  assert.equal(w.run("gate.mjs", job.id).code, 1);
  assert.match(gateText(job), /CAUSE: change[\s\S]*the proof test named in the spec is not on the branch: framework\/missing\.test\.ts/);
});

test("fix-proof: a runner that cannot start is a machine problem, never a pass", () => {
  editConfig((c) => { c.proofCommand = "no-such-runner-xyz {files}"; });
  const job = atGate({ proof: "test framework/x.test.ts", files: { "framework/x.test.ts": "x\n" } });
  assert.equal(w.run("gate.mjs", job.id).code, 1);
  assert.match(gateText(job), /^CAUSE: machine$/m);
  assert.match(gateText(job), /proof command did not run to the end without the change \(exit 127/);
});

test("an added .skip or .only in a test goes to a person; one already on the base does not", () => {
  w.git(w.repo, "checkout", "-q", "main");
  const job = atGate({ files: { "framework/y.test.ts": "it('a', () => {})\nit.skip('b', () => {})\n" } });
  assert.equal(w.run("gate.mjs", job.id).code, 1);
  assert.deepEqual(gateHeader(job).slice(0, 2), ["GATE: FAIL", "CAUSE: protected"]);
  assert.match(gateText(job), /Tests switched off or narrowed by this branch.*framework\/y\.test\.ts: it\.skip\('b'/);
});

test("a check that runs over the time limit is a machine problem", () => {
  editConfig((c) => { c.checkTimeoutMinutes = 0.03; });
  fs.writeFileSync(path.join(w.repo, "factory/checks.sh"), "#!/usr/bin/env bash\necho '::check slow'\nsleep 30\n");
  const job = atGate();
  const t0 = Date.now();
  assert.equal(w.run("gate.mjs", job.id).code, 1);
  assert.ok(Date.now() - t0 < 25000, "the limit stopped it");
  assert.match(gateText(job), /^CAUSE: machine$/m);
  assert.match(gateText(job), /checks\.sh did not finish within 0\.03 min/);
});
