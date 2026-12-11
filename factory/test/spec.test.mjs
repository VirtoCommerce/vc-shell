/**
 * A spec that needs a protected file stops the job at `spec`, before any build is paid for.
 * (Job 002 learned it at the gate, after the build.)
 *
 *   node --test factory/test
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { makeWorld } from "./fixtures.mjs";

let w;
afterEach(() => w?.cleanup());

test("a protected file among the files expected to change stops the job at spec", () => {
  w = makeWorld();
  const job = w.newJob("needs the lint config", {
    to: "spec",
    spec: "\n## Files expected to change\n- `framework/ui/a.vue`\n- `eslint.config.mjs` — a new rule\n",
  });
  const r = w.J("move", job.id, "build");
  assert.notEqual(r.code, 0, r.out);
  assert.match(r.out, /eslint\.config\.mjs.*move to needs-human.*\/factory confirm/);
  assert.equal(w.jobOf(job.id).worktree ?? null, null, "no worktree is cut for a build that cannot go through");
});

test("the spec's own Protected files section counts too, and a person can still send the job on", () => {
  w = makeWorld();
  const job = w.newJob("a workflow", { to: "spec", spec: "\n## Protected files\n.github/workflows/ci.yml\n" });
  assert.match(w.J("move", job.id, "build").out, /\.github\/workflows\/ci\.yml/);
  assert.equal(w.J("move", job.id, "needs-human", "--note", "needs a CI change").code, 0);
  assert.match(w.J("move", job.id, "build").out, /\/factory confirm/, "leaving needs-human does not stand in for the go-ahead");
  assert.equal(w.J("confirm", job.id).code, 0);
  assert.equal(w.J("move", job.id, "build").code, 0, "after a person's go-ahead the job is built");
});

test("a spec that names no protected file builds as before", () => {
  w = makeWorld();
  const job = w.newJob("ordinary", {
    to: "spec",
    spec: "\n## Protected files\nnone\n\n## Files expected to change\n- framework/ui/a.vue\n- framework/ui/a.test.ts\n",
  });
  const r = w.J("move", job.id, "build");
  assert.equal(r.code, 0, r.out);
});
