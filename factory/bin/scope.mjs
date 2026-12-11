#!/usr/bin/env node
/**
 * What an agent may write. A PreToolUse hook in each agent's frontmatter runs
 *
 *   node factory/bin/scope.mjs <agent>        reads the tool call (JSON) on stdin
 *
 * and exits 2 with the reason — which Claude Code hands back to the agent — when the call writes
 * outside the agent's own file, or would push, publish or post. Inside this checkout an agent writes
 * only its own output (the builder: its worktree and build.md); outside it, anything.
 *
 * Bash is read the way a person would skim it: redirections, tee, sed -i, cp, mv, rm into the factory's
 * files are refused, and so are push and anything that speaks to GitHub on the factory's behalf. It is a
 * guard against mistakes and shortcuts, not a sandbox: `J publish`, the gate and the board stay the
 * places where the rules are enforced.
 */
import fs from "node:fs";
import path from "node:path";

import { CONFIG, ROOT, glob, load } from "./lib.mjs";

const agent = process.argv[2] ?? "";
const OWN = {
  intake: ["factory/jobs/*/intake.md"],
  "spec-writer": ["factory/jobs/*/spec.md"],
  approver: ["factory/jobs/*/decision.md"],
};
// Jobs whose build is under way: a builder writes only their worktrees and build.md. Not another job's
// worktree, not the base tree the gate compares against, not the API check's cache beside them.
const building = (() => {
  try { return new Set(load().jobs.filter((j) => j.stage === "build").map((j) => j.id)); } catch { return new Set(); }
})();
const own = (rel) => {
  if (agent.startsWith("review-")) {
    const who = agent.slice("review-".length);
    if (glob(`factory/jobs/*/round-*/review-${who}.md`, rel)) return true;
    if (who === "ux" && glob("factory/jobs/*/round-*/ux/*", rel)) return true;
    return false;
  }
  if (agent === "builder") {
    if (rel.startsWith(`${CONFIG.worktrees}/`)) {
      const [id, ...inside] = rel.slice(CONFIG.worktrees.length + 1).split("/");
      // The worktree of a job at build, but not the factory or agent files a worktree also carries.
      return building.has(id) && !/^(factory|\.claude)(\/|$)/.test(inside.join("/"));
    }
    const m = rel.match(/^factory\/jobs\/([^/]+)\/build\.md$/);
    return Boolean(m && building.has(m[1]));
  }
  return (OWN[agent] ?? []).some((p) => glob(p, rel));
};

/** Why writing `target` is not this agent's to do, or null. */
function writeObjection(target, cwd) {
  const abs = path.resolve(cwd, target.replace(/^~(?=\/)/, process.env.HOME ?? "~"));
  let real = abs;
  try { real = fs.realpathSync(path.dirname(abs)) + path.sep + path.basename(abs); } catch { /* a new folder */ }
  const rel = path.relative(ROOT, real).split(path.sep).join("/");
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null; // outside this checkout
  if (rel === "" || own(rel)) return null;
  const hint = agent === "builder" ? " (a builder: the worktree and build.md of a job at build)" : "";
  return `${agent} writes only its own output${hint}; ${rel} is not one of them`;
}

const event = (() => { try { return JSON.parse(fs.readFileSync(0, "utf8")); } catch { return null; } })();
if (!event) process.exit(0);
const input = event.tool_input ?? {};
const cwd = event.cwd ?? process.cwd();
const no = (why) => {
  console.error(`Refused by the factory: ${why}. Write your own file and say in it what else needs to change.`);
  process.exit(2);
};

if (["Write", "Edit", "MultiEdit", "NotebookEdit"].includes(event.tool_name)) {
  const why = writeObjection(String(input.file_path ?? input.notebook_path ?? ""), cwd);
  if (why) no(why);
} else if (event.tool_name === "Bash") {
  const cmd = String(input.command ?? "");
  const GIT = String.raw`\bgit\s+(?:(?:-C|-c)\s+\S+\s+|--\S+\s+)*`;
  if (new RegExp(`${GIT}push\\b`).test(cmd)) no("agents never push; node factory/bin/job.mjs publish does, after the checks");
  if (/\bgh\s+(pr\s+(create|edit|ready|merge|close|comment|review|reopen)|issue|release|api|repo|workflow|run\s+(rerun|cancel))\b/.test(cmd)) no("agents do not act on GitHub; the coordinator's scripts do");
  if (/\b(npm|yarn|pnpm)\s+(npm\s+)?publish\b/.test(cmd)) no("nothing is published from an agent");
  // The board and the gate belong to the coordinator: an agent that moved its own job, confirmed its own
  // spec or published its own branch would be judging itself.
  if (/(?:\bnode\s+(?:-\S+\s+)*|(?:^|[;&|(]\s*))\S*\b(?:job|gate)\.mjs\b/.test(cmd)) no("agents do not move jobs or run the gate; the coordinator does");
  if (agent !== "builder" && new RegExp(`${GIT}(commit|add|reset|rebase|merge|cherry-pick|revert|stash|tag|switch|restore|checkout|apply|am|rm|mv)\\b`).test(cmd)) no(`${agent} reads the branch and does not change it`);
  const targets = [
    ...[...cmd.matchAll(/(?:^|[^<>&0-9])>{1,2}\s*["']?([^\s"';|&<>()]+)/g)].map((m) => m[1]),
    ...[...cmd.matchAll(/\btee\s+(?:-a\s+)?["']?([^\s"';|&]+)/g)].map((m) => m[1]),
    ...[...cmd.matchAll(/\b(?:sed|perl)\s+(?:-[a-zA-Z]*i[a-zA-Z]*\S*\s+)(?:'[^']*'|"[^"]*"|\S+)\s+["']?([^\s"';|&]+)/g)].map((m) => m[1]),
    ...[...cmd.matchAll(/\b(?:cp|mv|install)\s+(?:-\S+\s+)*\S+\s+["']?([^\s"';|&]+)/g)].map((m) => m[1]),
    ...[...cmd.matchAll(/\b(?:rm|truncate|touch)\s+(?:-\S+\s+)*["']?([^\s"';|&]+)/g)].map((m) => m[1]),
  ].filter((t) => t && !/^\/dev\//.test(t) && !/^&?\d$/.test(t));
  // `cd <dir> && …` is how agents work in a worktree: relative paths after it start there.
  const lead = cmd.match(/^\s*cd\s+["']?([^\s"';|&]+)["']?\s*(?:&&|;)/);
  const base = lead ? path.resolve(cwd, lead[1]) : cwd;
  for (const t of targets) {
    const why = writeObjection(t, base);
    if (why) no(why);
  }
}
process.exit(0);
