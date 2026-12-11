/**
 * The factory's state machine and its protected-paths rule, run against a throwaway repository.
 *
 *   node --test factory/test
 *
 * No network, no yarn, no gh (a fake one that always fails), no Claude.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { after, afterEach, beforeEach, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { makeWorld } from "./fixtures.mjs";

const REAL_BOARD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../board.json");
const hashOf = (file) => (fs.existsSync(file) ? createHash("sha256").update(fs.readFileSync(file)).digest("hex") : null);
const boardBefore = hashOf(REAL_BOARD);
after(() => assert.equal(hashOf(REAL_BOARD), boardBefore, "the real factory/board.json must not change"));

let w;
beforeEach(() => { w = makeWorld(); });
afterEach(() => w.cleanup());

describe("moves need their evidence", () => {
  test("build → review skips the gate and is refused", () => {
    const job = w.newJob("skip the gate");
    w.commit(job, { files: { "framework/core/x.ts": "export const a = 2;\n" } });
    const r = w.J("move", job.id, "review");
    assert.notEqual(r.code, 0);
    assert.match(r.out, /build → review is not a move/);
  });

  test("build → gate is refused until the branch is pushed at its current commit", () => {
    const job = w.newJob("publish first");
    w.commit(job, { files: { "framework/core/x.ts": "export const a = 2;\n" } });
    assert.match(w.J("move", job.id, "gate").out, /not pushed at its current commit/);
    const pub = w.J("publish", job.id);
    assert.match(pub.out, /pushed, but the pull request could not be opened/, "push works, the fake gh fails");
    assert.equal(w.J("move", job.id, "gate").code, 0);
  });

  test("a gate that failed three times in a round sends the job to a person, not the builder", () => {
    const job = w.newJob("gate tries");
    w.commit(job, { files: { "framework/core/x.ts": "export const a = 2;\n" } });
    w.J("publish", job.id);
    for (let i = 1; i <= 3; i++) {
      assert.equal(w.J("move", job.id, "gate").code, 0, `gate try ${i}`);
      w.writeGate(job, "FAIL");
      const back = w.J("move", job.id, "build");
      if (i < 3) assert.equal(back.code, 0, `back to build after try ${i}`);
      else assert.match(back.out, /failed 3 times in this round — move to needs-human/);
    }
  });
});

describe("protected paths", () => {
  const refusedToPublish = (job) => {
    const r = w.J("publish", job.id);
    assert.notEqual(r.code, 0);
    assert.match(r.out, /changes protected files/);
    return r.out;
  };

  test("a modified workflow is not published", () => {
    const job = w.newJob("modify ci");
    w.commit(job, { files: { ".github/workflows/ci.yml": "name: changed\n" } });
    assert.match(refusedToPublish(job), /\.github\/workflows\/ci\.yml/);
  });

  test("an added workflow is not published", () => {
    const job = w.newJob("add a workflow");
    w.commit(job, { files: { ".github/workflows/new.yml": "on: push\n" } });
    assert.match(refusedToPublish(job), /\.github\/workflows\/new\.yml/);
  });

  test("a file renamed into a protected path is not published", () => {
    const job = w.newJob("rename into workflows");
    w.commit(job, { moves: [["framework/core/x.ts", ".github/workflows/renamed.yml"]] });
    assert.match(refusedToPublish(job), /\.github\/workflows\/renamed\.yml/);
  });

  test("what the checks run through is protected: anything outside framework/, and the tooling inside it", () => {
    // Otherwise a branch could turn `typecheck` into `true` and pass the gate it is judged by.
    const job = w.newJob("rewrite the check scripts");
    w.commit(job, { files: { "package.json": '{"scripts":{"typecheck":"true"}}\n', "framework/package.json": "{}\n", "framework/tsconfig.json": "{}\n", ".yarnrc.yml": "x: 1\n", "scripts/generate-component-manifest.ts": "\n", ".yarn/releases/yarn-4.9.2.cjs": "\n", "framework/vite.config.mts": "\n", "packages/mf-host/vitest.config.ts": "\n", ".madgerc": "{}\n", ".prettierignore": "framework\n", "configs/vite-config/index.ts": "\n", "framework/vitest-mocks.setup.ts": "\n", ".storybook/vitest.setup.ts": "\n", "framework/build/postcss-token-layer.cjs": "\n", "framework/typings/x.d.ts": "\n", "framework/globals.d.ts": "\n", "framework/test-helpers.ts": "\n", "postcss.config.cjs": "\n", "cli/migrate/index.ts": "\n" } });
    const out = refusedToPublish(job);
    for (const f of ["package.json", "framework/package.json", "framework/tsconfig.json", ".yarnrc.yml", "scripts/generate-component-manifest.ts", ".yarn/releases/yarn-4.9.2.cjs", "framework/vite.config.mts", "packages/mf-host/vitest.config.ts", ".madgerc", ".prettierignore", "configs/vite-config/index.ts", "framework/vitest-mocks.setup.ts", ".storybook/vitest.setup.ts", "framework/build/postcss-token-layer.cjs", "framework/typings/x.d.ts", "framework/globals.d.ts", "framework/test-helpers.ts", "postcss.config.cjs", "cli/migrate/index.ts"]) assert.match(out, new RegExp(f.replace(/[./]/g, "\\$&")));
  });

  test("a protected file renamed away is not published", () => {
    const job = w.newJob("rename out of workflows");
    w.commit(job, { moves: [[".github/workflows/ci.yml", "framework/ci.yml"]] });
    assert.match(refusedToPublish(job), /\.github\/workflows\/ci\.yml/);
  });

  test("an added test file is not protected and is published", () => {
    const job = w.newJob("add a test");
    w.commit(job, { files: { "framework/ui/a.test.ts": "test('a', () => {});\n" } });
    const r = w.J("publish", job.id);
    assert.match(r.out, /pushed, but the pull request could not be opened/);
    assert.doesNotMatch(r.out, /protected/);
  });

  test("route.mjs names the protected files of a job", () => {
    const job = w.newJob("route shows it");
    w.commit(job, { files: { ".husky/pre-push": "exit 0\n" } });
    assert.match(w.run("route.mjs", job.id).out, /protected files changed: \.husky\/pre-push/);
  });
});

test("gate.mjs loads: its imports from lib.mjs resolve", () => {
  const r = w.run("gate.mjs");
  assert.equal(r.code, 2);
  assert.match(r.out, /usage: gate\.mjs/);
});
