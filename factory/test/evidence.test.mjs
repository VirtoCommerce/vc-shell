/**
 * What was checked is what is reviewed and handed over (the gate's report names its commit), and
 * verdict files are read by an exact grammar.
 *
 *   node --test factory/test
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { verdict } from "../bin/lib.mjs";
import { makeWorld } from "./fixtures.mjs";

const REAL_BOARD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../board.json");
const hashOf = (file) => (fs.existsSync(file) ? createHash("sha256").update(fs.readFileSync(file)).digest("hex") : null);
const boardBefore = hashOf(REAL_BOARD);
after(() => assert.equal(hashOf(REAL_BOARD), boardBefore, "the real factory/board.json must not change"));

let w;
afterEach(() => w?.cleanup());

const ok = (r) => assert.equal(r.code, 0, r.out);
const refused = (r, pattern) => {
  assert.notEqual(r.code, 0, `expected a refusal, got: ${r.out}`);
  assert.match(r.out, pattern);
};

/** A job at `review`: built, published and gated on its current head. */
function atReview(world, title = "a change") {
  const job = world.newJob(title);
  world.commit(job, { files: { "framework/core/x.ts": "export const a = 2;\n" } });
  world.J("publish", job.id);
  ok(world.J("move", job.id, "gate"));
  world.writeGate(job, "PASS");
  ok(world.J("move", job.id, "review"));
  return job;
}
const allPass = (world, job) => Object.fromEntries(world.jobOf(job.id).reviewers.map((r) => [r, "VERDICT: PASS"]));

describe("evidence is bound to the commit it was made on", () => {
  test("the whole way to pr-open when nothing moves", () => {
    w = makeWorld({ gh: "ok" });
    const job = atReview(w);
    w.writeReviews(job, allPass(w, job));
    ok(w.J("move", job.id, "decision"));
    w.writeDecision(job, "APPROVE");
    ok(w.J("move", job.id, "pr-ready"));
    ok(w.J("ready", job.id));
    assert.equal(w.jobOf(job.id).stage, "pr-open");
    assert.equal(w.jobOf(job.id).rounds[0].sha, w.head(job), "the finished round records the commit it checked");
  });

  test("a commit after a passing gate is not reviewed until the gate runs again", () => {
    w = makeWorld();
    const job = w.newJob("commit after gate");
    w.commit(job, { files: { "framework/core/x.ts": "export const a = 2;\n" } });
    w.J("publish", job.id);
    ok(w.J("move", job.id, "gate"));
    w.writeGate(job, "PASS");
    w.commit(job, { files: { "framework/core/x.ts": "export const a = 3;\n" } }, "after the gate");
    refused(w.J("move", job.id, "review"), /moved after the gate.*run: node factory\/bin\/gate\.mjs/);
    w.writeGate(job, "PASS");
    ok(w.J("move", job.id, "review"));
  });

  test("a gate report that does not name its commit opens nothing", () => {
    w = makeWorld();
    const job = w.newJob("no sha line");
    w.commit(job, { files: { "framework/core/x.ts": "export const a = 2;\n" } });
    w.J("publish", job.id);
    ok(w.J("move", job.id, "gate"));
    w.writeGate(job, "PASS", { sha: null });
    refused(w.J("move", job.id, "review"), /does not say which commit it checked/);
  });

  test("a commit during review stops the decision and opens a new round", () => {
    w = makeWorld();
    const job = atReview(w);
    w.writeReviews(job, allPass(w, job));
    w.commit(job, { files: { "framework/core/x.ts": "export const a = 3;\n" } }, "during review");
    refused(w.J("move", job.id, "decision"), /moved after the gate.*move to build/);
    ok(w.J("move", job.id, "build"));
    assert.equal(w.jobOf(job.id).newRound, true);
  });

  test("a commit after pr-ready is neither published nor handed over", () => {
    w = makeWorld({ gh: "ok" });
    const job = atReview(w);
    w.writeReviews(job, allPass(w, job));
    ok(w.J("move", job.id, "decision"));
    w.writeDecision(job, "APPROVE");
    ok(w.J("move", job.id, "pr-ready"));
    w.commit(job, { files: { "framework/core/x.ts": "export const a = 3;\n" } }, "after approval");
    refused(w.J("publish", job.id), /moved after the gate/);
    refused(w.J("ready", job.id), /moved after the gate/);
    assert.equal(w.git(w.repo, "ls-remote", w.origin, `refs/heads/factory/${job.id}`).split("\t")[0] !== w.head(job), true, "the new commit never reached the remote");
  });

  test("a pull request is not handed over on a failed gate", () => {
    w = makeWorld({ gh: "ok" });
    const job = atReview(w);
    w.writeReviews(job, allPass(w, job));
    ok(w.J("move", job.id, "decision"));
    w.writeDecision(job, "ESCALATE");
    ok(w.J("move", job.id, "needs-human"));
    w.writeGate(job, "FAIL", { cause: "machine" }); // what /factory approve's `gate.mjs --sync` may produce
    refused(w.J("ready", job.id), /gate\.md says FAIL/);
  });
});

describe("verdicts are read by an exact grammar", () => {
  test("a review line that mentions PASS but asks for changes is INVALID and stops the round", () => {
    w = makeWorld();
    const job = atReview(w);
    w.writeReviews(job, { ...allPass(w, job), api: "VERDICT: not a PASS — CHANGES needed" });
    assert.match(w.J("sync", job.id).out, /api=INVALID/);
    refused(w.J("move", job.id, "decision"), /review-api\.md.*VERDICT: PASS/);
    refused(w.J("move", job.id, "build"), /review-api\.md.*VERDICT: PASS/);
  });

  test("a decision line that is not exactly APPROVE does not reach pr-ready", () => {
    w = makeWorld();
    const job = atReview(w);
    w.writeReviews(job, allPass(w, job));
    ok(w.J("move", job.id, "decision"));
    w.writeDecision(job, "APPROVE? No — ESCALATE");
    refused(w.J("move", job.id, "pr-ready"), /decision\.md says INVALID/);
  });

  test("verdict(): the first lines the factory has really written, and the ones it must reject", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "factory-verdict-"));
    const check = (kind, firstLine, expected) => {
      const file = path.join(dir, "f.md");
      fs.writeFileSync(file, `${firstLine}\n\nrest\n`);
      assert.equal(verdict(file, kind), expected, `${kind}: "${firstLine}"`);
    };
    try {
      // From factory/jobs/001-textarea-readonly and 002-…: these must read as before.
      check("gate", "GATE: PASS", "PASS");
      check("gate", "GATE: FAIL", "FAIL");
      check("api", "API: ADDED", "ADDED");
      check("api", "API: BREAKING", "BREAKING");
      check("shots", "SHOTS: OK", "OK");
      check("shots", "SHOTS: UNAVAILABLE", "UNAVAILABLE");
      check("review", "VERDICT: PASS", "PASS");
      check("review", "VERDICT: CHANGES", "CHANGES");
      check("decision", "ESCALATE", "ESCALATE");
      check("decision", "APPROVE", "APPROVE");
      // Trailing whitespace is not a different verdict.
      check("review", "VERDICT: PASS  ", "PASS");
      // What the old reader got wrong, or anything else that is not the grammar.
      check("review", "VERDICT: not a PASS — CHANGES needed", "INVALID");
      check("review", "# Review", "INVALID");
      check("review", "VERDICT: PASS, with notes", "INVALID");
      check("gate", "VERDICT: PASS", "INVALID");
      check("decision", "APPROVE? No — ESCALATE", "INVALID");
      check("api", "API: REMOVED", "INVALID");
      assert.equal(verdict(path.join(dir, "missing.md"), "review"), null, "a missing file is not a verdict");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
