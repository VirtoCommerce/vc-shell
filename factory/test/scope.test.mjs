/**
 * scope.mjs, the agents' PreToolUse hook: each agent writes only its own output, none pushes, and none
 * moves a job or runs the gate. It is fed tool calls the way Claude Code sends them, in a throwaway world
 * with a real board: job A is at build, job B waits at spec.
 *
 *   node --test factory/test
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { after, before, describe, test } from "node:test";

import { makeWorld } from "./fixtures.mjs";

let w, A, B, ROOT, J, WT;
before(() => {
  w = makeWorld();
  ROOT = w.repo;
  A = w.newJob("job at build");
  B = w.newJob("job waiting at spec", { to: "spec" });
  J = (rel) => path.join(A.dir, rel);
  WT = A.wt;
});
after(() => w.cleanup());

const call = (agent, tool_name, tool_input, cwd = ROOT) => {
  const r = spawnSync("node", [path.join(ROOT, "factory/bin/scope.mjs"), agent], { input: JSON.stringify({ tool_name, tool_input, cwd }), encoding: "utf8" });
  return { code: r.status, out: r.stderr };
};
const allowed = (r) => assert.equal(r.code, 0, r.out);
const blocked = (r, pattern) => {
  assert.equal(r.code, 2, "expected the hook to refuse");
  assert.match(r.out, pattern);
};

describe("files", () => {
  test("each agent writes its own output", () => {
    allowed(call("intake", "Write", { file_path: J("intake.md") }));
    allowed(call("spec-writer", "Write", { file_path: J("spec.md") }));
    allowed(call("review-code", "Write", { file_path: J("round-2/review-code.md") }));
    allowed(call("review-ux", "Write", { file_path: J("round-1/ux/plan-1.json") }));
    allowed(call("approver", "Write", { file_path: J("decision.md") }));
    allowed(call("builder", "Write", { file_path: J("build.md") }));
    allowed(call("builder", "Edit", { file_path: path.join(WT, "framework/ui/a.vue") }));
  });

  test("and nothing else in the checkout", () => {
    blocked(call("review-code", "Write", { file_path: J("round-2/review-api.md") }), new RegExp(`review-code writes only its own output; factory/jobs/${A.id}/round-2/review-api\\.md`));
    blocked(call("builder", "Edit", { file_path: J("spec.md") }), /spec\.md is not one of them/);
    blocked(call("builder", "Write", { file_path: path.join(ROOT, "factory/board.json") }), /board\.json/);
    blocked(call("builder", "Edit", { file_path: path.join(ROOT, "factory/checks.sh") }), /checks\.sh/);
    blocked(call("builder", "Edit", { file_path: path.join(ROOT, "framework/ui/a.vue") }), /framework\/ui\/a\.vue/, "the main checkout is not the job's worktree");
    blocked(call("builder", "Edit", { file_path: path.join(WT, ".claude/agents/builder.md") }), /\.claude\/agents/);
    blocked(call("approver", "Write", { file_path: J("round-1/gate.md") }), /gate\.md/);
  });

  test("a builder writes only into a job at build: not another job, not the gate's base tree or its API cache", () => {
    blocked(call("builder", "Write", { file_path: path.join(ROOT, `.worktrees/${B.id}/framework/core/x.ts`) }), new RegExp(`\\.worktrees/${B.id}/framework/core/x\\.ts is not one of them`));
    blocked(call("builder", "Write", { file_path: path.join(B.dir, "build.md") }), /build\.md is not one of them/);
    blocked(call("builder", "Write", { file_path: path.join(ROOT, ".worktrees/factory-cache/api-v2-0123456789ab.json") }), /factory-cache/);
    blocked(call("builder", "Write", { file_path: path.join(ROOT, ".worktrees/_base/framework/core/x.ts") }), /_base/);
    blocked(call("builder", "Bash", { command: `cp /tmp/api.json ${path.join(ROOT, ".worktrees/factory-cache/api-v2-0123456789ab.json")}` }), /factory-cache/);
  });

  test("outside the checkout an agent writes what it likes", () => {
    allowed(call("review-ux", "Write", { file_path: "/tmp/probe-plan.json" }));
  });
});

describe("shell", () => {
  test("nobody pushes or acts on GitHub", () => {
    blocked(call("builder", "Bash", { command: `git -C ${WT} push origin factory/${A.id}` }), /agents never push/);
    blocked(call("review-code", "Bash", { command: "gh pr comment 1 --body hi" }), /do not act on GitHub/);
    blocked(call("builder", "Bash", { command: "yarn npm publish" }), /nothing is published/);
    allowed(call("review-code", "Bash", { command: "gh pr view 1 --json state" }));
  });

  test("no agent moves a job, confirms a spec, publishes or runs the gate", () => {
    blocked(call("builder", "Bash", { command: `node factory/bin/job.mjs move ${A.id} gate` }), /do not move jobs or run the gate/);
    blocked(call("builder", "Bash", { command: `node ${path.join(ROOT, "factory/bin/job.mjs")} publish ${A.id}` }), /do not move jobs/);
    blocked(call("spec-writer", "Bash", { command: `cd factory/bin && node job.mjs confirm ${B.id}` }), /do not move jobs/);
    blocked(call("review-code", "Bash", { command: `node factory/bin/gate.mjs ${A.id}` }), /do not move jobs or run the gate/);
    allowed(call("review-code", "Bash", { command: "grep -n objection factory/bin/job.mjs" }));
  });

  test("reviewers read the branch; only the builder commits", () => {
    blocked(call("review-clean", "Bash", { command: `git -C ${WT} commit -am fix` }), /reads the branch and does not change it/);
    allowed(call("review-clean", "Bash", { command: `git -C ${WT} log --oneline --grep=revert` }));
    allowed(call("builder", "Bash", { command: `git -C ${WT} commit -m "fix(framework): x"` }));
  });

  test("shell writes into someone else's file are refused, into the agent's own are not", () => {
    blocked(call("review-api", "Bash", { command: `echo "VERDICT: PASS" > ${J("round-1/review-code.md")}` }), /review-code\.md/);
    blocked(call("builder", "Bash", { command: `sed -i 's/new-api/breaking/' ${J("spec.md")}` }), /spec\.md/);
    blocked(call("builder", "Bash", { command: `cp /tmp/x ${path.join(ROOT, "factory/config.json")}` }), /config\.json/);
    allowed(call("review-api", "Bash", { command: `cat > ${J("round-1/review-api.md")} <<'EOF'\nVERDICT: PASS\nEOF` }));
    allowed(call("builder", "Bash", { command: `cd ${WT} && yarn typecheck > /tmp/tc.log 2>&1` }));
    allowed(call("builder", "Bash", { command: `cd ${WT} && echo x > framework/ui/new.txt` }));
  });
});
