/**
 * doctor.mjs: says what would stop a job before any agent starts, and changes nothing.
 *
 *   node --test factory/test
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";

import { makeWorld } from "./fixtures.mjs";

let w;
let browsers;
afterEach(() => {
  w?.cleanup();
  if (browsers) fs.rmSync(browsers, { recursive: true, force: true });
});
const hashOf = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const line = (out, name) => out.split("\n").find((l) => new RegExp(`^\\S+\\s+${name}\\s`).test(l)) ?? "";

/** A machine where everything doctor looks at is in place. */
function readyWorld() {
  browsers = fs.mkdtempSync(path.join(os.tmpdir(), "factory-pw-"));
  fs.mkdirSync(path.join(browsers, "chromium-999"));
  w = makeWorld({ gh: "ok", env: { PLAYWRIGHT_BROWSERS_PATH: browsers } });
  w.write("package.json", JSON.stringify({ engines: { node: ">=22" }, workspaces: ["packages/*"] }));
  w.write("packages/a/package.json", JSON.stringify({ name: "a", main: "./dist/index.js" }));
  w.write("packages/a/dist/index.js", "");
  w.write("packages/b/package.json", JSON.stringify({ name: "b", main: "./index.ts" }));
  w.write("node_modules/.bin/tsx", "");
  w.write("node_modules/.bin/vitest", "");
  w.write("node_modules/playwright-core/browsers.json", JSON.stringify({ browsers: [{ name: "chromium", revision: "999" }] }));
  w.write(".claude/agents/builder.md", "---\nname: builder\nhooks: scope.mjs builder\n---\n");
  w.write("factory/baseline.json", JSON.stringify({ sha: w.git(w.repo, "rev-parse", "origin/main"), failing: {} }));
  w.write(".claude/settings.local.json", JSON.stringify({ permissions: { allow: [
    "Bash(node factory/bin/job.mjs *)", "Bash(node factory/bin/gate.mjs *)", "Bash(git -C * add *)", "Bash(git -C * commit *)",
  ] } }));
  return w;
}

test("a machine with everything in place is ready", () => {
  readyWorld();
  const r = w.run("doctor.mjs", "--quick");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\nReady\.\n$/);
});

test("a bare machine: missing dependencies fail, a missing baseline warns, and nothing is written", () => {
  w = makeWorld();
  const board = path.join(w.repo, "factory/board.json");
  const before = hashOf(board);
  const files = () => fs.readdirSync(path.join(w.repo, "factory")).sort().join(",");
  const listed = files();
  const r = w.run("doctor.mjs", "--quick");
  assert.equal(r.code, 1);
  assert.match(line(r.out, "dependencies"), /^FAIL .*yarn install/);
  assert.match(line(r.out, "baseline"), /^WARN .*gate\.mjs --baseline/);
  assert.match(line(r.out, "github"), /^FAIL .*gh auth login/);
  assert.equal(hashOf(board), before, "doctor does not touch the board");
  assert.equal(files(), listed, "doctor leaves no file behind (no lock, no board.json.tmp)");
});

test("an unbuilt workspace fails with the command that builds it", () => {
  readyWorld();
  fs.rmSync(path.join(w.repo, "packages/a/dist"), { recursive: true });
  const r = w.run("doctor.mjs", "--quick");
  assert.equal(r.code, 1);
  assert.match(line(r.out, "workspace builds"), /^FAIL .*packages\/a.*yarn build/);
});

test("a missing Chromium fails; a stale permission rule only warns", () => {
  readyWorld();
  fs.rmSync(path.join(browsers, "chromium-999"), { recursive: true });
  w.write(".claude/settings.local.json", JSON.stringify({ permissions: { allow: ["Bash(node factory/tools/job.mjs *)"] } }));
  const r = w.run("doctor.mjs", "--quick");
  assert.equal(r.code, 1);
  assert.match(line(r.out, "browser"), /^FAIL .*playwright install chromium/);
  assert.match(line(r.out, "permissions"), /^WARN .*factory\/bin\/job\.mjs.*do not exist: Bash\(node factory\/tools\/job\.mjs \*\)/);
});
