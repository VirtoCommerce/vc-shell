/**
 * Shared by the factory's scripts: where things are, the config, and the pure rules —
 * which files a job changed, what its spec declares, which reviewers and models it gets.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const FACTORY = path.join(ROOT, "factory");
export const BOARD = path.join(FACTORY, "board.json");
export const CONFIG = JSON.parse(fs.readFileSync(path.join(FACTORY, "config.json"), "utf8"));

export const MOVES = {
  intake: ["spec", "needs-info", "needs-human", "rejected"],
  "needs-info": ["intake", "rejected"],
  spec: ["build", "needs-human"],
  build: ["gate", "needs-human"],
  gate: ["review", "build", "needs-human"],
  review: ["decision", "build", "needs-human"],
  decision: ["pr-ready", "needs-human"],
  "pr-ready": ["build"],
  "needs-human": ["intake", "build", "gate"],
  "pr-open": ["build", "merged"],
  merged: [],
  rejected: [],
};
export const REVIEWERS = ["api", "clean", "ui", "ux", "security", "code"];
/** Words that say how a change was produced. They never go into a pull request. */
export const unsaid = (text) => text.match(/\b(claude|anthropic|co-authored-by|generated with|ai[- ]generated|ai[- ]assisted|llm|language model|subagent)\b/i)?.[0] ?? text.match(/\bAI\b/)?.[0] ?? null;
export const sectionOf = (text, name) => ((text ?? "").split(new RegExp(`^## ${name}\\s*$`, "m"))[1]?.split(/^## /m)[0] ?? "").trim();
export const CLASSES = Object.keys(CONFIG.reviewers);
export const ACTIVE = ["build", "gate", "review", "decision"];
export const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
export const rootOf = (job) => job.worktree ?? ROOT;

/** Ignored things a fresh worktree lacks: node_modules, yarn's install state, built dist of workspace packages.
 *  framework/dist is left out on purpose: it is built from whatever the main checkout had. */
export function copyIgnored(dir) {
  const ignored = git(ROOT, "ls-files", "--others", "--ignored", "--exclude-standard", "--directory").split("\n")
    .filter((p) => /(^|\/)node_modules\/$/.test(p) || /(^|\/)dist\/$/.test(p) || p === ".yarn/install-state.gz")
    .filter((p) => p !== "framework/dist/" && !p.startsWith(`${CONFIG.worktrees}/`) && !p.startsWith("factory/"));
  for (const rel of ignored) {
    const to = path.join(dir, rel.replace(/\/$/, ""));
    if (fs.existsSync(to)) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    execFileSync("cp", ["-a", "--reflink=auto", path.join(ROOT, rel.replace(/\/$/, "")), to]);
  }
}

/** A worktree for the job, cut from the base, with dependencies and build output copied in (reflinks where the disk has them). */
export function prepare(job) {
  const dir = path.join(ROOT, CONFIG.worktrees, job.id);
  const branch = `factory/${job.id}`;
  if (!fs.existsSync(dir)) git(ROOT, "worktree", "add", "-b", branch, dir, CONFIG.base);
  copyIgnored(dir);
  job.branch = branch;
  job.worktree = dir;
  job.port = CONFIG.storybookPort + (parseInt(job.id, 10) % 400);
}

export const fail = (msg) => {
  console.error(`job: ${msg}`);
  process.exit(1);
};
export const now = () => new Date().toISOString();
export const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null);
export const firstLine = (file) => (read(file) ?? "").split("\n")[0].trim();
/** The exact first line of each verdict file. Anything else is INVALID, which never opens a move. */
export const GRAMMAR = {
  gate: /^GATE: (PASS|FAIL)$/,
  review: /^VERDICT: (PASS|CHANGES)$/,
  decision: /^(APPROVE|ESCALATE)$/,
  api: /^API: (NONE|ADDED|CHANGED|BREAKING)$/,
  shots: /^SHOTS: (OK|ERRORS|NONE|UNAVAILABLE)$/,
};
/** The verdict a file states: its word, INVALID when the first line is not the grammar, null when there is no file. */
export function verdict(file, kind) {
  const text = read(file);
  if (text === null) return null;
  return text.split("\n")[0].trim().match(GRAMMAR[kind])?.[1] ?? "INVALID";
}
/** The commit a gate report says it checked: its `SHA:` line among the header lines, or null. */
export const gatedShaOf = (file) => ((read(file) ?? "").split(/\n\s*\n/)[0].match(/^SHA: ([0-9a-f]{40})$/m) ?? [])[1] ?? null;
export const jobDir = (job) => path.join(FACTORY, "jobs", job.id);
export const roundDir = (job, n = job.round) => path.join(jobDir(job), `round-${n}`);
export const glob = (pattern, file) => new RegExp(`^${pattern.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`).test(file) || (pattern.startsWith("*.") && file.endsWith(pattern.slice(1)));

export function load() {
  const board = read(BOARD) ? JSON.parse(read(BOARD)) : { updated: null, jobs: [] };
  board.jobs ??= [];
  return board;
}
export function save(board) {
  board.updated = now();
  board.jiraUrl = CONFIG.jiraUrl ?? null;
  // Open backlog lines, so the dashboard can show what waits to be started.
  board.queue = (read(path.join(FACTORY, "backlog.md")) ?? "").split("\n").filter((l) => /^- \[ \] /.test(l)).map((l) => l.slice(6));
  fs.writeFileSync(`${BOARD}.tmp`, `${JSON.stringify(board, null, 2)}\n`);
  fs.renameSync(`${BOARD}.tmp`, BOARD);
}
export function find(board, ref) {
  const job = board.jobs.find((j) => j.id === ref || j.id.startsWith(`${ref}-`));
  return job ?? fail(`no job "${ref}". Known: ${board.jobs.map((j) => j.id).join(", ") || "none"}`);
}

/** Files the job's branch changes against the base: `file` is the path now; for a rename or copy, `from` is the old one. */
export function changedFiles(job) {
  if (!job.branch) return [];
  const cwd = rootOf(job);
  try {
    // Where the job's branch is checked out, count uncommitted work too.
    const here = git(cwd, "branch", "--show-current") === job.branch;
    const range = here ? [git(cwd, "merge-base", CONFIG.base, "HEAD")] : [`${CONFIG.base}...${job.branch}`];
    return git(cwd, "diff", "--name-status", ...range)
      .split("\n").filter(Boolean).map((l) => {
        const [status, ...p] = l.split("\t");
        return p.length > 1 ? { status: status[0], file: p[1], from: p[0] } : { status: status[0], file: p[0] };
      });
  } catch {
    return [];
  }
}

/** How the spec says the change will be proven: `test <files>`, `shots <story>`, `none — <reason>`. */
export function proofOf(line) {
  const text = (line ?? "").replace(/^Proof:\s*/i, "").replace(/`/g, "").trim();
  if (!text) return { kind: null };
  const m = text.match(/^(test|shots|none)\b\s*(?:[—:–-]+\s*)?(.*)$/i);
  if (!m) return { kind: "INVALID", raw: text };
  const kind = m[1].toLowerCase();
  const rest = m[2].trim();
  if (kind === "test") {
    const files = rest.split(/[\s,]+/).filter((f) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f));
    return files.length ? { kind, files } : { kind: "INVALID", raw: text };
  }
  if (kind === "shots") return rest ? { kind, story: rest } : { kind: "INVALID", raw: text };
  return rest.length >= 10 ? { kind, reason: rest } : { kind: "INVALID", raw: text };
}

/** sha256 of the spec as it is now, or null. What the gate judges by is fixed once the build starts. */
export const specHash = (job) => { const t = read(path.join(jobDir(job), "spec.md")); return t === null ? null : createHash("sha256").update(t).digest("hex"); };

/** A short fingerprint of what judges a job: the scripts, the checks, the config, the rules and the agents' prompts. */
export function factoryVersion() {
  const files = [
    ...["bin", "test"].flatMap((d) => { const dir = path.join(FACTORY, d); return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.m?[jt]s$|\.mts$/.test(f)).sort().map((f) => path.join(dir, f)) : []; }),
    ...["checks.sh", "config.json", "rules.md"].map((f) => path.join(FACTORY, f)),
    ...(fs.existsSync(path.join(ROOT, ".claude/agents")) ? fs.readdirSync(path.join(ROOT, ".claude/agents")).sort().map((f) => path.join(ROOT, ".claude/agents", f)) : []),
    path.join(ROOT, ".claude/skills/factory/SKILL.md"),
  ].filter((f) => fs.existsSync(f) && fs.statSync(f).isFile());
  const h = createHash("sha256");
  for (const f of files) h.update(`${path.relative(ROOT, f)}\0`).update(fs.readFileSync(f)).update("\0");
  return h.digest("hex").slice(0, 12);
}

/** Change class and surfaces declared by the spec. */
export function specFacts(job) {
  const text = read(path.join(jobDir(job), "spec.md")) ?? "";
  const section = (name) => (text.split(new RegExp(`^## ${name}\\s*$`, "m"))[1]?.split(/^## /m)[0] ?? "").trim().split("\n")[0] ?? "";
  const cls = CLASSES.find((c) => new RegExp(`(^|[^a-z-])${c}([^a-z-]|$)`).test(section("Change class"))) ?? null;
  const surfaces = Object.keys(CONFIG.surfaceReviewers).filter((s) => new RegExp(`\\b${s}\\b`).test(section("Surfaces")));
  // Every path the spec names under these two headings, checked against protectedPaths here rather
  // than trusted to the spec-writer's reading of the list.
  const whole = (name) => (text.split(new RegExp(`^## ${name}\\s*$`, "m"))[1]?.split(/^## /m)[0] ?? "");
  const named = `${whole("Files expected to change")}\n${whole("Protected files")}`
    .split(/[\s`'",;()]+/).map((t) => t.replace(/[.:]+$/, "")).filter((t) => /[/.]/.test(t));
  const proof = proofOf(section("Proof"));
  const apiShape = whole("API shape").trim();
  // The allowlist judges only words that name something at the top of the repository: "VcTextarea.vue"
  // or "and/or" in a sentence is not a file outside framework/.
  const real = named.filter((t) => CONFIG.protectedPaths.some((p) => glob(p, t)) || (t.split("/")[0] !== "" && fs.existsSync(path.join(ROOT, t.split("/")[0]))));
  return { cls, surfaces, protected: protectedHits(real.map((file) => ({ file }))), proof, apiShape };
}

/** What the intake decided: the header lines of intake.md. */
export function intakeFacts(job) {
  const head = (read(path.join(jobDir(job), "intake.md")) ?? "").split(/\n\s*\n/)[0];
  const line = (name) => head.match(new RegExp(`^${name}:\\s*(.+)$`, "m"))?.[1].trim() ?? "";
  const decision = ["ACCEPT", "NEEDS-INFO", "REJECT"].find((d) => line("DECISION").startsWith(d)) ?? null;
  const risk = ["low", "medium", "high"].find((r) => line("RISK") === r) ?? null;
  const surfaces = Object.keys(CONFIG.surfaceReviewers).filter((s) => new RegExp(`\\b${s}\\b`).test(line("SURFACES")));
  return { decision, risk, surfaces };
}

/** Reviewers for this job: by change class, plus by surface — declared in the spec or seen in the diff. */
export function route(job) {
  const { cls, surfaces } = specFacts(job);
  const files = changedFiles(job);
  const set = new Set(CONFIG.reviewers[cls] ?? CONFIG.reviewers["new-api"]);
  const intake = intakeFacts(job);
  const seen = new Set([...surfaces, ...intake.surfaces]);
  if (files.some((f) => CONFIG.uiFiles.some((p) => glob(p, f.file)))) seen.add("ui");
  for (const s of seen) for (const r of CONFIG.surfaceReviewers[s] ?? []) set.add(r);
  job.changeClass = cls;
  // The higher of two opinions: the class of the change and what the intake saw in the request.
  const order = ["low", "medium", "high"];
  const byClass = CONFIG.risk[cls] ?? "high";
  job.risk = order[Math.max(order.indexOf(byClass), order.indexOf(intake.risk ?? "low"))];
  job.models = CONFIG.models[job.risk] ?? {};
  // Security looks at every high-risk change and at any change to the paths where a mistake reaches
  // credentials, remote code or the dependency list.
  job.securityFiles = files.filter((f) => (CONFIG.securityFiles ?? []).some((p) => glob(p, f.file))).map((f) => f.file);
  if (CONFIG.securityPatterns && job.branch) {
    try {
      const added = git(rootOf(job), "diff", "-U0", `${CONFIG.base}...${job.branch}`, "--", "framework", "packages", "cli").split("\n").filter((l) => /^\+[^+]/.test(l)).join("\n");
      const hit = added.match(new RegExp(CONFIG.securityPatterns));
      if (hit) job.securityFiles.push(`a line that adds "${hit[0]}"`);
    } catch { /* no diff yet */ }
  }
  if (job.risk === "high" || job.securityFiles.length) set.add("security");
  job.reviewers = REVIEWERS.filter((r) => set.has(r));
  job.protected = protectedHits(files);
}

/** Protected paths a change touches: added, modified, deleted, or renamed into or out of. */
/** A path a branch may not change without a person: outside changeablePaths (what the factory builds), or
 *  under protectedPaths (the tooling inside it). An allowlist first, because a list of what to forbid is
 *  never complete: every config, setup file and script the checks run through would have to be on it. */
export const isProtected = (file) => Boolean(file) && (
  (CONFIG.changeablePaths ?? null) !== null && !CONFIG.changeablePaths.some((p) => glob(p, file)) ||
  CONFIG.protectedPaths.some((p) => glob(p, file)));
export function protectedHits(files) {
  const hit = isProtected;
  return [...new Set(files.flatMap((f) => [f.from, f.file].filter(hit)))];
}

