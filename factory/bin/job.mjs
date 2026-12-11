#!/usr/bin/env node
/**
 * The only writer of factory/board.json.
 *
 *   node factory/bin/job.mjs queue                    open backlog lines, numbered, and how many jobs run
 *   node factory/bin/job.mjs new "<title>" [--line n] open a job at `spec` (and tick backlog line n); prints its id
 *   node factory/bin/job.mjs move <job> <stage> [--note "<one line>"]
 *                                                     change stage, or refuse and say why
 *   node factory/bin/job.mjs sync [<job>]             re-read verdicts, reviewers, time and tokens from the files
 *   node factory/bin/job.mjs rework <job> "<note>"    save a person's note as rework-<n>.md and reopen the job
 *   node factory/bin/job.mjs reject <job> "<why>" [--clean]
 *                                                     close a job that will not be done (and remove its worktree)
 *   node factory/bin/job.mjs confirm <job>            a person's go-ahead for a spec that needs one (API shape, protected files)
 *   node factory/bin/job.mjs publish <job>            push the job's branch; open its draft pull request from pr.md, or update it
 *   node factory/bin/job.mjs ready <job>              mark the pull request ready for review; stage becomes pr-open
 *   node factory/bin/job.mjs prs                      ask GitHub which pull requests were merged; those jobs become merged
 *   node factory/bin/job.mjs comment <job> <event>    intake | escalated | ready: write the comment, post it on the pull
 *                                                     request, and say what to post on the Jira issue
 *   node factory/bin/job.mjs jira <job> <ISSUE-KEY>   tie the job to a Jira issue
 *   node factory/bin/job.mjs answer <job> "<text>"    a person's reply to the intake's questions
 *   node factory/bin/job.mjs pr <job> <url>           record a pull request opened by hand; stage becomes pr-open
 *   node factory/bin/job.mjs summary [<job>]          result, time, tokens (money if config has prices)
 *   node factory/bin/job.mjs status                   one line per job: where it is and what it waits for
 *   node factory/bin/job.mjs clean <job>              remove a finished job's worktree (the branch stays)
 *
 * Every job gets its own git worktree under .worktrees/<job-id>; `move <job> build` creates it.
 * Related: bin/gate.mjs (the scripted checks), bin/route.mjs (who reviews, on which model).
 *
 * A stage change is allowed only along MOVES and only when the files that justify it exist. The
 * coordinator cannot skip the gate, start a review round early, or approve without a decision.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { ACTIVE, BOARD, CLASSES, CONFIG, FACTORY, MOVES, ROOT, fail, find, firstLine, git, jobDir, load, now, prepare, read, rootOf, roundDir, route, save, sectionOf, specFacts, specHash, unsaid, verdict, gatedShaOf, intakeFacts } from "./lib.mjs";

/** Tokens per agent, from the subagent transcripts whose first prompt names this job's folder. */
function tokens(job) {
  const projects = path.join(os.homedir(), ".claude/projects", ROOT.replace(/[^A-Za-z0-9]/g, "-"));
  const out = {};
  if (!fs.existsSync(projects)) return out;
  for (const session of fs.readdirSync(projects)) {
    const dir = path.join(projects, session, "subagents");
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".jsonl"))) {
      const lines = fs.readFileSync(path.join(dir, file), "utf8").split("\n").filter(Boolean);
      let first;
      try { first = JSON.parse(lines[0]); } catch { continue; }
      if (!JSON.stringify(first.message?.content ?? "").includes(`factory/jobs/${job.id}`)) continue;
      let agent = "agent";
      try { agent = JSON.parse(fs.readFileSync(path.join(dir, file.replace(".jsonl", ".meta.json")), "utf8")).agentType ?? agent; } catch { /* no meta */ }
      const perMessage = new Map();
      for (const line of lines) {
        let e;
        try { e = JSON.parse(line); } catch { continue; }
        const m = e.message;
        if (e.type === "assistant" && m?.usage) perMessage.set(m.id, m);
      }
      for (const m of perMessage.values()) {
        const u = m.usage;
        const t = (out[agent] ??= { model: m.model, input: 0, output: 0, cached: 0, fresh: 0, write5m: 0, write1h: 0 });
        const w1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
        const w5m = u.cache_creation?.ephemeral_5m_input_tokens ?? Math.max(0, (u.cache_creation_input_tokens ?? 0) - w1h);
        t.fresh += u.input_tokens ?? 0;
        t.write5m += w5m;
        t.write1h += w1h;
        t.input += (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
        t.cached += u.cache_read_input_tokens ?? 0;
        t.output += u.output_tokens ?? 0;
      }
    }
  }
  // What the same requests would cost at API list prices (the session itself may run on a subscription).
  // Only for models the config has prices for; nothing is assumed.
  for (const t of Object.values(out)) {
    const p = CONFIG.pricesUsdPerMtok?.[t.model];
    if (p) t.usd = Math.round(((t.fresh * p.input + t.write5m * (p.cacheWrite5m ?? p.input) + t.write1h * (p.cacheWrite1h ?? p.input) + t.cached * (p.cacheRead ?? 0) + t.output * p.output) / 1e6) * 100) / 100;
  }
  return out;
}

function sync(job) {
  job.rounds ??= [];
  job.history ??= [];
  job.round ??= 0;
  const intake = intakeFacts(job);
  job.intake = intake.decision;
  if (specFacts(job).cls) route(job);
  else if (intake.risk) job.risk = intake.risk;
  if (job.round > 0) {
    const dir = roundDir(job);
    job.gate = verdict(path.join(dir, "gate.md"), "gate");
    job.gatedSha = gatedShaOf(path.join(dir, "gate.md"));
    job.api = verdict(path.join(dir, "api-diff.md"), "api");
    job.shots = verdict(path.join(dir, "shots/index.md"), "shots");
    route(job);
    // A round that is over was reviewed by whoever wrote a file in it, whatever the config says today.
    const wrote = job.reviewers.filter((r) => fs.existsSync(path.join(dir, `review-${r}.md`)));
    if (!["build", "gate", "review"].includes(job.stage) && wrote.length) job.reviewers = wrote;
    job.reviews = {};
    if (["review", "decision", "pr-ready", "pr-open", "merged"].includes(job.stage) || job.reviewers.some((r) => fs.existsSync(path.join(dir, `review-${r}.md`)))) {
      for (const r of job.reviewers) job.reviews[r] = verdict(path.join(dir, `review-${r}.md`), "review") ?? "pending";
    }
  }
  job.decision = verdict(path.join(jobDir(job), "decision.md"), "decision");
  job.tokens = tokens(job);
  const started = job.history[0]?.at;
  const ended = ["pr-ready", "needs-human", "needs-info", "pr-open", "merged", "rejected"].includes(job.stage) ? job.history.at(-1)?.at : now();
  job.seconds = started ? Math.round((new Date(ended) - new Date(started)) / 1000) : 0;
}

/** What the job's agents cost at list prices, when the config has prices for their models. */
const spent = (job) => Object.values(job.tokens ?? {}).reduce((n, t) => n + (t.usd ?? 0), 0);
const overBudget = (job) => (CONFIG.budgetUsd && spent(job) > CONFIG.budgetUsd ? `the job's agents used $${spent(job).toFixed(2)} at API prices, over the $${CONFIG.budgetUsd} limit (a fuse against a job stuck in a loop, not a bill)` : null);

/** Why a spec cannot be built as it is, or null. Asked when the job first leaves for build. */
function specObjection(job) {
  const head = firstLine(path.join(jobDir(job), "spec.md"));
  if (!head) return "spec.md is missing";
  if (head.startsWith("BLOCKED")) return "spec.md is BLOCKED — move to needs-human";
  const facts = specFacts(job);
  if (!facts.cls) return `spec.md has no change class (one of ${CLASSES.join(", ")})`;
  if ((CONFIG.proofRequired ?? []).includes(facts.cls)) {
    const form = "test <test file>, shots <story> or none — <reason>";
    if (!facts.proof.kind) return `spec.md has no ## Proof (${form}) — the spec-writer adds it`;
    if (facts.proof.kind === "INVALID") return `## Proof in spec.md says "${facts.proof.raw}", which is not ${form} — the spec-writer writes it again`;
  }
  const confirm = (CONFIG.confirmSpec ?? []).includes(facts.cls);
  if (confirm && !facts.apiShape) return `spec.md has no ## API shape, which a ${facts.cls} change needs — the spec-writer adds it`;
  return goAhead(job);
}

/** A person looks before the build is paid for: the shape of a new API, or a file the factory may not change. */
function goAhead(job) {
  const facts = specFacts(job);
  const confirm = (CONFIG.confirmSpec ?? []).includes(facts.cls);
  const asks = [...(confirm ? [`the API shape of a ${facts.cls} change`] : []), ...(facts.protected.length ? [`protected files (${facts.protected.join(", ")})`] : [])];
  if (asks.length && job.confirmedSpec !== specHash(job)) {
    return `the spec needs a person's go-ahead before the build: ${asks.join("; ")}${job.confirmedSpec ? " (spec.md changed after the last go-ahead)" : ""} — move to needs-human; a person types: /factory confirm ${job.id}`;
  }
  return null;
}

function closeRound(job) {
  if (job.round > 0) job.rounds[job.round - 1] = { gate: job.gate, sha: job.gatedSha ?? null, api: job.api, shots: job.shots, reviews: job.reviews, reviewers: job.reviewers };
}

/** Why the gate's verdict does not cover the branch as it is now, or null. What is checked is what goes on. */
function moved(job) {
  if (!job.gatedSha) return "the gate's report does not say which commit it checked";
  const now = head(job);
  return now === job.gatedSha ? null : `the branch moved after the gate (it checked ${job.gatedSha.slice(0, 8)}, the branch is at ${now?.slice(0, 8) ?? "nothing"})`;
}

/** Why a move is not allowed yet, or null. */
function objection(job, to, board) {
  const dir = jobDir(job);
  const from = job.stage;
  if (!MOVES[from]?.includes(to)) return `${from} → ${to} is not a move. From ${from}: ${MOVES[from]?.join(", ") || "nothing, the job is closed"}`;
  if (to === "needs-human") return null;
  const broke = overBudget(job);
  if (broke && to !== "rejected") return `${broke} — move to needs-human`;
  if (from === "intake") {
    const d = intakeFacts(job).decision;
    if (!d) return "intake.md is missing or has no DECISION line (ACCEPT, NEEDS-INFO or REJECT)";
    if (to === "spec" && d !== "ACCEPT") return `intake.md says ${d}, not ACCEPT — move to ${d === "REJECT" ? "rejected" : "needs-info"}`;
    if (to === "rejected" && d !== "REJECT") return `intake.md says ${d}, not REJECT`;
    if (to === "needs-info" && d !== "NEEDS-INFO") return `intake.md says ${d}, not NEEDS-INFO`;
  }
  if (from === "needs-info" && to === "intake") return "an answer brings the job back to intake — use: job answer";
  if (to === "merged") return "merged is set by: job prs, which asks GitHub";
  if (to === "intake" && intakeFacts(job).decision !== "NEEDS-INFO") return "only a job whose intake asked a question goes back to intake — use: job answer";
  // Every way into a build holds the spec to its go-ahead, not only the first: a job that went
  // spec → needs-human → build must not skip the person it was waiting for. The spec's form is
  // checked once, when the build starts; the go-ahead on every return.
  if (to === "build" && job.branch && from !== "spec") {
    const no = goAhead(job);
    if (no) return no;
  }
  if (to === "build" && (from === "spec" || !job.branch)) {
    const no = specObjection(job);
    if (no) return no;
    const busy = board.jobs.filter((j) => j !== job && ACTIVE.includes(j.stage));
    if (busy.length >= CONFIG.concurrency) return `${busy.length} jobs are already running (${busy.map((j) => j.id).join(", ")}); the limit is ${CONFIG.concurrency}. Start this one when one of them leaves`;
  }
  if (to === "gate" && !read(path.join(dir, "build.md"))) return "build.md is missing";
  // The spec sets the change class the API check holds the branch to, and the reviewers; nobody rewrites it mid-build.
  if (["gate", "review"].includes(to) && job.specSha256 && specHash(job) !== job.specSha256) return `spec.md changed after the build started — a person changes the spec through: /factory rework ${job.id}`;
  // What is checked and reviewed is what the pull request shows.
  if (to === "gate" && from === "build" && CONFIG.publish && job.branch && job.pushed !== head(job)) return `the branch is not pushed at its current commit — run: node factory/bin/job.mjs publish ${job.id}`;
  if (from === "gate" && to === "build") {
    if (job.gate !== "FAIL") return `gate.md says ${job.gate ?? "nothing"}, not FAIL`;
    const cause = (read(path.join(roundDir(job), "gate.md")) ?? "").split("\n")[1]?.match(/^CAUSE: (\w+)/)?.[1];
    if (cause && cause !== "change") return `the gate failed for a reason the builder cannot fix (${cause}) — move to needs-human`;
    if ((job.gateTries ?? 0) >= CONFIG.gateTries) return `the gate failed ${job.gateTries} times in this round — move to needs-human`;
  }
  if (to === "review") {
    if (job.gate !== "PASS") return `gate.md says ${job.gate ?? "nothing"}, not PASS`;
    if (!job.api || job.api === "INVALID") return `api-diff.md ${job.api ? "does not start with API: NONE|ADDED|CHANGED|BREAKING" : "is missing"} — the gate did not run the API check`;
    if (!job.shots || job.shots === "INVALID") return `shots/index.md ${job.shots ? "does not start with SHOTS: OK|ERRORS|NONE|UNAVAILABLE" : "is missing"} — the gate did not run the screenshots`;
    if (job.protected.length) return `the branch changes protected files (${job.protected.join(", ")}) — move to needs-human`;
    const m = moved(job);
    if (m) return `${m} — run: node factory/bin/gate.mjs ${job.id}`;
  }
  if (from === "review") {
    const pending = job.reviewers.filter((r) => job.reviews[r] === "pending");
    if (pending.length) return `the round is not over: waiting for ${pending.map((r) => `review-${r}.md`).join(", ")}`;
    // A commit during the round: what was reviewed is not the branch any more. It needs a gate and a round of its own.
    const m = moved(job);
    if (m && to === "decision") return `${m} — move to build for a new round`;
    if (m && to === "build") return job.round >= CONFIG.maxRounds ? `${m}, and round ${job.round} was the last one — move to needs-human` : null;
    const invalid = job.reviewers.filter((r) => job.reviews[r] === "INVALID");
    if (invalid.length) return `${invalid.map((r) => `review-${r}.md`).join(", ")}: the first line is not "VERDICT: PASS" or "VERDICT: CHANGES" — the reviewer writes it again`;
    const changes = job.reviewers.filter((r) => job.reviews[r] === "CHANGES");
    if (to === "build" && !changes.length) return "every review passed — move to decision";
    if (to === "build" && job.round >= CONFIG.maxRounds) return `round ${job.round} was the last one — move to decision`;
    if (to === "decision" && changes.length && job.round < CONFIG.maxRounds) return `${changes.join(", ")} asked for changes — move to build`;
  }
  if (from === "decision") {
    if (!job.decision) return "decision.md is missing";
    if (to === "pr-ready" && job.decision !== "APPROVE") return `decision.md says ${job.decision} — move to needs-human`;
    const m = to === "pr-ready" && moved(job);
    if (m) return `${m} — move to needs-human`;
  }
  return null;
}

const head = (job) => { try { return git(rootOf(job), "rev-parse", job.branch); } catch { return null; } };
const gh = (job, ...args) => execFileSync("gh", args, { cwd: rootOf(job), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60000 }).trim();
const lastLine = (e) => String(e.stderr || e.message).trim().split("\n").pop();

/** pr.md: the first line is the title, the rest is the body. */
function prText(job) {
  const text = read(path.join(jobDir(job), "pr.md")) ?? fail(`${job.id}: refused. factory/jobs/${job.id}/pr.md is missing: its first line is the pull request title, the rest is the body (the repository's template).`);
  const [title, ...body] = text.trim().split("\n");
  if (!/^(feat|fix|docs|refactor|chore|test|perf|ci|build|style|revert)(\([\w./-]+\))?!?: \S/.test(title)) fail(`${job.id}: refused. The first line of pr.md is not a conventional-commit title: "${title}".`);
  const said = unsaid(text);
  if (said) fail(`${job.id}: refused. pr.md says "${said}". A pull request describes the change, never how it was produced.`);
  // A change that is not proven by a test or a screenshot says so where a reviewer reads first.
  const proof = specFacts(job).proof;
  const opening = body.find((l) => l.trim())?.trim() ?? "";
  if (proof.kind === "none" && !/^\**Proof: none\b/i.test(opening)) fail(`${job.id}: refused. The spec proves this change with nothing (${proof.reason}); the body of pr.md starts with: Proof: none — ${proof.reason}`);
  return { title, body: body.join("\n").trim() };
}

function hint(job) {
  const r = job.reviewers ?? [];
  return {
    intake: "start intake",
    spec: "start spec-writer",
    build: `start or resume builder-${job.id} in ${rootOf(job)}`,
    gate: `run: node factory/bin/gate.mjs ${job.id}`,
    review: `start reviewers: ${r.join(", ")}`,
    decision: "start approver",
    "pr-ready": `person: /factory approve ${job.id}`,
    "needs-info": `person: /factory answer ${job.id} <answer>${job.jira ? ` (or a reply on ${job.jira})` : ""}${job.note ? ` — ${job.note}` : ""}`,
    "needs-human": `person: /factory ${job.intake === "NEEDS-INFO" && !job.round ? "answer" : "rework"} ${job.id} <note>${job.note ? ` — ${job.note}` : ""}`,
    "pr-open": `person: review and merge ${job.pr ?? "the pull request"}`,
    merged: `merged ${job.pr ?? ""}`.trim(),
    rejected: `rejected${job.note ? ` — ${job.note}` : ""}`,
  }[job.stage];
}

/** One writer at a time: several jobs report to the same board. The lock names its holder; a live holder
 *  is waited for, never broken, and a process removes only its own lock. */
const LOCK = `${BOARD}.lock`;
const OWNER = path.join(LOCK, "owner");
const LOCK_MAX_MS = Number(process.env.FACTORY_LOCK_MAX_MS ?? 600000);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
for (let i = 0, told = false; ; i++) {
  try {
    fs.mkdirSync(LOCK);
    fs.writeFileSync(OWNER, String(process.pid));
    break;
  } catch {
    const holder = Number(read(OWNER)) || null;
    const age = Date.now() - (fs.statSync(LOCK, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
    // No owner file yet: the holder is between mkdir and write; give it a second before calling the lock abandoned.
    const abandoned = holder ? !alive(holder) : age > 1000;
    if (abandoned || age > LOCK_MAX_MS) {
      if (holder && !abandoned) console.error(`job: the board lock is held by pid ${holder} for ${Math.round(age / 1000)} s; taking it over`);
      fs.rmSync(LOCK, { recursive: true, force: true });
      continue;
    }
    if (!told && i === 20) { console.error(`job: waiting for pid ${holder ?? "?"}, which holds the board lock`); told = true; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
}
process.on("exit", () => { if (read(OWNER) === String(process.pid)) fs.rmSync(LOCK, { recursive: true, force: true }); });

const BACKLOG = path.join(FACTORY, "backlog.md");
/** Open lines of the backlog, in order. */
function queue() {
  return (read(BACKLOG) ?? "").split("\n").map((l, at) => ({ at, l })).filter((x) => /^- \[ \] /.test(x.l)).map((x) => ({ at: x.at, text: x.l.slice(6) }));
}

/** Asks GitHub about every open pull request of the board; a merged one closes its job, at whatever stage it was. */
function prs() {
  const out = [];
  for (const job of board.jobs.filter((j) => j.pr && !["merged", "rejected"].includes(j.stage))) {
    let state;
    try { state = gh(job, "pr", "view", job.pr, "--json", "state", "-q", ".state"); } catch { continue; }
    if (state === "MERGED") {
      out.push(`${job.id}: merged by a person (was at ${job.stage})${ACTIVE.includes(job.stage) ? " — stop its agents" : ""}`);
      closeRound(job);
      job.stage = "merged";
      job.note = null;
      job.history.push({ stage: "merged", at: now() });
      sync(job);
    } else if (state === "CLOSED" && job.note !== "pull request closed without merging") {
      job.note = "pull request closed without merging";
      out.push(`${job.id}: its pull request was closed without merging`);
    }
  }
  return out;
}

const [cmd, ...rest] = process.argv.slice(2);
const flag = (name) => {
  const i = rest.indexOf(`--${name}`);
  return i > -1 ? rest.splice(i, 2)[1] : undefined;
};
const board = load();

if (cmd === "new") {
  const line = flag("line");
  const jira = flag("jira");
  if (jira && !/^[A-Z][A-Z0-9]+-\d+$/.test(jira)) fail(`--jira takes an issue key like VCST-1234, not "${jira}"`);
  const title = rest.join(" ").trim() || fail('usage: job new "<title>" [--line <n from queue>]');
  if (jira) {
    const open = board.jobs.find((j) => j.jira === jira && !["merged", "rejected"].includes(j.stage));
    if (open) fail(`refused. ${open.id} already works on ${jira} (at ${open.stage}). Continue it, or close it first: node factory/bin/job.mjs reject ${open.id} "<why>"`);
    let landed = "";
    try { landed = git(ROOT, "log", CONFIG.base, "--oneline", "-i", `--grep=${jira}`, "-n", "3"); } catch { /* no base yet */ }
    if (landed) console.error(`job: note — ${CONFIG.base} already has commits naming ${jira}:\n${landed}\nA merged issue may stay open in Jira; check that this is new work.`);
  }
  const n = Math.max(0, ...board.jobs.map((j) => parseInt(j.id, 10) || 0)) + 1;
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").split("-").slice(0, 4).join("-") || "job";
  const job = { id: `${String(n).padStart(3, "0")}-${slug}`, title, branch: null, jira: jira ?? null, stage: "intake", round: 0, rounds: [], history: [{ stage: "intake", at: now() }], newRound: true };
  fs.mkdirSync(jobDir(job), { recursive: true });
  board.jobs.push(job);
  sync(job);
  save(board);
  if (line) {
    // Tick the backlog line this job came from, so nobody starts it twice.
    const q = queue();
    const item = q[Number(line) - 1] ?? fail(`the queue has no line ${line}`);
    const all = fs.readFileSync(BACKLOG, "utf8").split("\n");
    all[item.at] = all[item.at].replace("- [ ] ", `- [x] (${job.id}) `);
    fs.writeFileSync(BACKLOG, all.join("\n"));
    fs.writeFileSync(path.join(jobDir(job), "request.md"), `# Request\n\nFrom factory/backlog.md:\n\n> ${item.text}\n`);
  }
  console.log(job.id);
} else if (cmd === "move") {
  const note = flag("note");
  const [ref, to] = rest;
  if (!ref || !to) fail("usage: job move <job> <stage> [--note <line>]");
  // The branch is always factory/<job-id>, made by prepare(); nobody names another one to push.
  if (process.argv.includes("--branch")) fail("job move takes no --branch: a job's branch is always factory/<job-id>");
  const job = find(board, ref);
  sync(job);
  const no = objection(job, to, board);
  if (no) fail(`${job.id}: refused. ${no}.`);
  const from = job.stage;
  if (to === "build" && !job.branch) {
    try { prepare(job); } catch (e) { fail(`${job.id}: could not make the worktree. ${String(e.stderr || e.message).trim().split("\n").pop()}`); }
    job.specSha256 = specHash(job);
  }
  if (to === "gate") {
    if (job.newRound || job.round === 0) {
      closeRound(job);
      job.round += 1;
      job.gateTries = 0;
      job.newRound = false;
      fs.mkdirSync(roundDir(job), { recursive: true });
    }
    job.gateTries = (job.gateTries ?? 0) + 1;
  }
  if (to === "build" && ["review", "needs-human", "pr-ready", "pr-open"].includes(from)) job.newRound = true;
  if (to === "build" && from === "needs-human") job.rounds.length >= CONFIG.maxRounds && (job.reworked = true);
  job.stage = to;
  job.note = note ?? (to === "needs-human" ? job.note ?? null : null);
  job.history.push({ stage: to, at: now() });
  sync(job);
  if (["decision", "pr-ready", "needs-human"].includes(to)) closeRound(job);
  save(board);
  console.log(`${job.id}: ${from} → ${to}. Next: ${hint(job)}`);
} else if (cmd === "sync") {
  const jobs = rest[0] ? [find(board, rest[0])] : board.jobs;
  jobs.forEach(sync);
  save(board);
  for (const job of jobs) {
    const reviews = Object.entries(job.reviews ?? {}).map(([k, v]) => `${k}=${v}`).join(" ");
    console.log(`${job.id}: ${job.stage} r${job.round} gate=${job.gate ?? "-"} api=${job.api ?? "-"} shots=${job.shots ?? "-"} ${reviews}`.trim());
    const broke = ACTIVE.includes(job.stage) || ["intake", "spec"].includes(job.stage) ? overBudget(job) : null;
    if (broke) console.log(`${job.id}: ${broke} — stop its agents and move it to needs-human`);
  }
} else if (cmd === "jira") {
  const [ref, key] = rest;
  if (!ref || !/^[A-Z][A-Z0-9]+-\d+$/.test(key ?? "")) fail("usage: job jira <job> <ISSUE-KEY>");
  const job = find(board, ref);
  job.jira = key;
  sync(job);
  save(board);
  console.log(`${job.id}: linked to ${key}`);
} else if (cmd === "publish") {
  const job = find(board, rest[0] ?? fail("usage: job publish <job>"));
  sync(job);
  if (!job.branch) fail(`${job.id}: refused. The job has no branch yet.`);
  if (job.branch !== `factory/${job.id}`) fail(`${job.id}: refused. The job's branch is ${job.branch}, not factory/${job.id}; only a job's own branch is pushed.`);
  if (job.protected?.length) fail(`${job.id}: refused. The branch changes protected files (${job.protected.join(", ")}); it is not pushed until a person has looked.`);
  // Before the gate a build is published so that CI runs on it; after the gate only the checked commit is.
  const drift = ["review", "decision", "pr-ready"].includes(job.stage) && moved(job);
  if (drift) fail(`${job.id}: refused. ${drift}; it is published again from build — /factory rework ${job.id}.`);
  const { title, body } = prText(job);
  const cwd = rootOf(job);
  if (git(cwd, "status", "--porcelain", "--untracked-files=no") && git(cwd, "branch", "--show-current") === job.branch) fail(`${job.id}: refused. The worktree holds changes that are not committed.`);
  try { git(cwd, "push", "-u", "--", "origin", `refs/heads/${job.branch}:refs/heads/${job.branch}`); } catch (e) { fail(`${job.id}: push failed. ${lastLine(e)}`); }
  job.pushed = head(job);
  const file = path.join(jobDir(job), ".pr-body.md");
  fs.writeFileSync(file, `${body}\n`);
  try {
    if (job.pr) gh(job, "pr", "edit", job.pr, "--title", title, "--body-file", file);
    else job.pr = gh(job, "pr", "create", "--draft", "--base", CONFIG.base.replace(/^origin\//, ""), "--head", job.branch, "--title", title, "--body-file", file).split("\n").filter((l) => /^https?:\/\//.test(l)).pop() ?? null;
  } catch (e) {
    save(board);
    fail(`${job.id}: pushed, but the pull request could not be ${job.pr ? "updated" : "opened"}. ${lastLine(e)}`);
  }
  save(board);
  console.log(`${job.id}: pushed ${job.pushed.slice(0, 8)} → ${job.pr}`);
} else if (cmd === "ready") {
  const job = find(board, rest[0] ?? fail("usage: job ready <job>"));
  sync(job);
  if (!["pr-ready", "needs-human"].includes(job.stage)) fail(`${job.id}: refused. A pull request is handed over from pr-ready or needs-human, not ${job.stage}.`);
  if (!job.pr) fail(`${job.id}: refused. No pull request yet — run: node factory/bin/job.mjs publish ${job.id}`);
  if (job.gate !== "PASS") fail(`${job.id}: refused. gate.md says ${job.gate ?? "nothing"}, not PASS — run: node factory/bin/gate.mjs ${job.id} --sync`);
  const drift = moved(job);
  if (drift) fail(`${job.id}: refused. ${drift} — run: node factory/bin/gate.mjs ${job.id} --sync`);
  if (job.pushed !== head(job)) fail(`${job.id}: refused. The branch moved since it was pushed — run: node factory/bin/job.mjs publish ${job.id}`);
  try { gh(job, "pr", "ready", job.pr); } catch (e) { fail(`${job.id}: could not mark the pull request ready. ${lastLine(e)}`); }
  closeRound(job);
  job.stage = "pr-open";
  job.note = null;
  job.history.push({ stage: "pr-open", at: now() });
  sync(job);
  save(board);
  console.log(`${job.id}: pr-open ${job.pr}. A person reviews and merges it.`);
} else if (cmd === "prs") {
  console.log(prs().join("\n") || "no pull request changed");
  save(board);
} else if (cmd === "comment") {
  const [ref, event] = rest;
  const job = find(board, ref ?? fail("usage: job comment <job> intake|escalated|ready"));
  sync(job);
  const dir = jobDir(job);
  const bullets = (file, name) => sectionOf(read(path.join(dir, file)), name);
  const verdicts = () => {
    const r = job.rounds.at(-1) ?? { gate: job.gate, api: job.api, reviews: job.reviews };
    return [`checks ${r.gate ?? "-"}`, `public API ${r.api ?? "-"}`, ...Object.entries(r.reviews ?? {}).map(([k, v]) => `${k} ${v}`)].join(", ");
  };
  let text;
  if (event === "intake") {
    const d = job.intake ?? fail(`${job.id}: intake.md has no decision yet.`);
    text = { ACCEPT: `**Accepted for work.**\n\n${bullets("intake.md", "Scope")}`, "NEEDS-INFO": `**Before this can be started, a few questions:**\n\n${bullets("intake.md", "Questions")}`, REJECT: `**Not taken into work.**\n\n${bullets("intake.md", "Why")}` }[d];
  } else if (event === "escalated") {
    text = `**Needs a person's decision.**${job.note ? ` ${job.note}` : ""}\n\n${bullets("decision.md", "Why")}\n\n${bullets("decision.md", "For the person")}\n\nLast round: ${verdicts()}.`;
  } else if (event === "ready") {
    text = `**Ready for review.**${job.pr ? ` ${job.pr}` : ""}\n\n${bullets("decision.md", "Why")}\n\n${bullets("decision.md", "For the person")}\n\nLast round: ${verdicts()}.`;
  } else fail("usage: job comment <job> intake|escalated|ready");
  text = text.replace(/\n{3,}/g, "\n\n").trim();
  fs.mkdirSync(path.join(dir, "comments"), { recursive: true });
  let n = 1;
  while (fs.existsSync(path.join(dir, "comments", `${n}-${event}.md`))) n += 1;
  const file = path.join(dir, "comments", `${n}-${event}.md`);
  fs.writeFileSync(file, `${text}\n`);
  const out = [];
  if (job.pr && event !== "intake") {
    const said = unsaid(text);
    if (said) out.push(`pull request: not posted — the text says "${said}"; edit ${path.relative(ROOT, file)} and post it by hand`);
    else try { gh(job, "pr", "comment", job.pr, "--body-file", file); out.push(`pull request: posted on ${job.pr}`); } catch (e) { out.push(`pull request: not posted. ${lastLine(e)}`); }
  }
  out.push(job.jira ? `jira: post ${path.relative(ROOT, file)} as a comment on ${job.jira}` : "jira: the job has no issue");
  console.log(`${job.id}: ${out.join("\n" + " ".repeat(job.id.length + 2))}`);
} else if (cmd === "pr") {
  const [ref, url] = rest;
  if (!ref || !/^https?:\/\//.test(url ?? "")) fail("usage: job pr <job> <url>");
  const job = find(board, ref);
  if (!["pr-ready", "needs-human"].includes(job.stage)) fail(`${job.id}: refused. A pull request is recorded only from pr-ready or needs-human, not ${job.stage}.`);
  job.pr = url;
  job.stage = "pr-open";
  job.history.push({ stage: "pr-open", at: now() });
  sync(job);
  save(board);
  console.log(`${job.id}: pr-open ${url}`);
} else if (cmd === "clean") {
  const job = find(board, rest[0] ?? fail("usage: job clean <job>"));
  if (ACTIVE.includes(job.stage) || ["intake", "spec"].includes(job.stage)) fail(`${job.id}: refused. The job is still at ${job.stage}.`);
  if (!job.worktree) fail(`${job.id}: no worktree recorded.`);
  if (fs.existsSync(job.worktree)) {
    // Not forced: git refuses while the worktree holds changes that are not committed.
    try { git(ROOT, "worktree", "remove", job.worktree); } catch (e) { fail(`${job.id}: refused by git. ${String(e.stderr || e.message).trim().split("\n").pop()}`); }
  }
  const was = job.worktree;
  delete job.worktree;
  save(board);
  console.log(`${job.id}: removed ${was}. Branch ${job.branch} is kept.`);
} else if (cmd === "queue") {
  const q = queue();
  if (!q.length) console.log("the backlog has no open lines");
  q.forEach((item, i) => console.log(`${i + 1}. ${item.text.length > 150 ? `${item.text.slice(0, 147)}…` : item.text}`));
  const busy = board.jobs.filter((j) => ACTIVE.includes(j.stage)).length;
  console.log(`running: ${busy} of ${CONFIG.concurrency}`);
} else if (cmd === "rework") {
  const [ref, ...words] = rest;
  const note = words.join(" ").trim();
  if (!ref || !note) fail('usage: job rework <job> "<note from the person>"');
  const job = find(board, ref);
  sync(job);
  if (!["pr-ready", "needs-human", "pr-open"].includes(job.stage)) fail(`${job.id}: refused. A rework note is taken at pr-ready, needs-human or pr-open, not ${job.stage}.`);
  let n = 1;
  while (fs.existsSync(path.join(jobDir(job), `rework-${n}.md`))) n += 1;
  const file = path.join(jobDir(job), `rework-${n}.md`);
  fs.writeFileSync(file, `# Rework ${n} — ${job.id}\n\nFrom a person, ${now().slice(0, 10)}:\n\n> ${note.replaceAll("\n", "\n> ")}\n`);
  closeRound(job);
  // The pull request is being changed again: it is not ready for review until the next approval.
  if (job.pr && job.stage === "pr-open") try { gh(job, "pr", "ready", job.pr, "--undo"); } catch { /* stays as it is; the next publish says so */ }
  job.stage = "build";
  job.newRound = true;
  job.note = null;
  // A person's rework may change the spec too; what is there now is what the next rounds are judged by.
  job.specSha256 = specHash(job);
  job.history.push({ stage: "build", at: now() });
  sync(job);
  save(board);
  console.log(`${job.id}: rework-${n}.md saved, stage build. Next: resume builder-${job.id} with ${path.relative(ROOT, file)}; then ask whether a reviewer or script could have caught this and, if so, add one line to factory/rules.md`);
} else if (cmd === "answer") {
  const [ref, ...words] = rest;
  const text = words.join(" ").trim();
  if (!ref || !text) fail('usage: job answer <job> "<the answer to the questions in intake.md>"');
  const job = find(board, ref);
  sync(job);
  if (!["needs-info", "needs-human"].includes(job.stage) || job.intake !== "NEEDS-INFO" || job.round) fail(`${job.id}: refused. An answer is taken when the intake asked a question and the job waits for a person.`);
  let n = 1;
  while (fs.existsSync(path.join(jobDir(job), `answer-${n}.md`))) n += 1;
  fs.renameSync(path.join(jobDir(job), "intake.md"), path.join(jobDir(job), `intake-${n}.md`));
  fs.writeFileSync(path.join(jobDir(job), `answer-${n}.md`), `# Answer ${n} — ${job.id}\n\nFrom a person, ${now().slice(0, 10)}, to the questions in intake-${n}.md:\n\n> ${text.replaceAll("\n", "\n> ")}\n`);
  job.stage = "intake";
  job.note = null;
  job.history.push({ stage: "intake", at: now() });
  sync(job);
  save(board);
  console.log(`${job.id}: answer-${n}.md saved, stage intake. Next: start intake again`);
} else if (cmd === "reject") {
  const clean = rest.includes("--clean");
  const [ref, ...words] = rest.filter((a) => a !== "--clean");
  const job = find(board, ref ?? fail('usage: job reject <job> "<why>" [--clean]'));
  const was = job.stage;
  job.stage = "rejected";
  job.note = words.join(" ").trim() || "rejected by a person";
  job.history.push({ stage: "rejected", at: now() });
  sync(job);
  const out = [`${job.id}: rejected (was at ${was}).`];
  // The script cannot stop an agent; it says which ones may still be running.
  const agents = { intake: ["intake"], spec: ["spec-writer"], build: [`builder-${job.id}`], gate: ["the gate (gate.mjs)"], review: (job.reviewers ?? []).map((r) => `review-${r}`), decision: ["approver"] }[was];
  if (agents) out.push(`Stop what may still run for it: ${agents.join(", ")}.`);
  if (clean && job.worktree && fs.existsSync(job.worktree)) {
    try { git(ROOT, "worktree", "remove", job.worktree); out.push(`Removed ${job.worktree}; branch ${job.branch} is kept.`); delete job.worktree; }
    catch (e) { out.push(`The worktree stays: git refused (${lastLine(e)}).`); }
  } else if (job.worktree) out.push(`Its worktree stays until: node factory/bin/job.mjs clean ${job.id}`);
  if (job.pr) out.push(`Its pull request ${job.pr} is not closed by the factory.`);
  save(board);
  console.log(out.join("\n"));
} else if (cmd === "confirm") {
  const job = find(board, rest[0] ?? fail("usage: job confirm <job>"));
  sync(job);
  // At needs-human too once a build exists: a spec a person changed mid-way needs their go-ahead again.
  if (!["spec", "needs-human"].includes(job.stage)) fail(`${job.id}: refused. A spec is confirmed at spec or needs-human, not at ${job.stage}.`);
  const head = firstLine(path.join(jobDir(job), "spec.md"));
  if (!head || head.startsWith("BLOCKED")) fail(`${job.id}: refused. spec.md is ${head ? "BLOCKED" : "missing"}.`);
  job.confirmedSpec = specHash(job);
  job.history.push({ stage: job.stage, at: now(), note: "spec confirmed by a person" });
  save(board);
  console.log(`${job.id}: spec confirmed as it is now (a later change to spec.md needs a new go-ahead). Next: node factory/bin/job.mjs move ${job.id} build`);
} else if (cmd === "summary") {
  const jobs = rest[0] ? [find(board, rest[0])] : board.jobs;
  jobs.forEach(sync);
  save(board);
  const dur = (s) => (s < 90 ? `${s} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);
  for (const job of jobs) {
    const tok = Object.values(job.tokens ?? {}).reduce((n, t) => n + t.input + t.output, 0);
    const usd = Object.values(job.tokens ?? {}).reduce((n, t) => n + (t.usd ?? 0), 0);
    const reviews = Object.entries(job.reviews ?? {}).map(([k, v]) => `${k} ${v}`).join(", ");
    console.log(`${job.id} — ${job.title}`);
    console.log(`  ${job.stage}, round ${job.round}, ${dur(job.seconds ?? 0)}, ${Math.round(tok / 1000)}k tokens${usd ? `, $${usd.toFixed(2)}` : ""}`);
    console.log(`  checks ${job.gate ?? "-"}, api ${job.api ?? "-"}, shots ${job.shots ?? "-"}${reviews ? `; reviews: ${reviews}` : ""}${job.decision ? `; decision ${job.decision}` : ""}`);
    console.log(`  next: ${hint(job)}`);
  }
} else if (cmd === "status") {
  board.jobs.forEach(sync);
  for (const line of prs()) console.log(line);
  save(board);
  if (!board.jobs.length) console.log("no jobs");
  for (const job of board.jobs) {
    // A stage where an agent or the gate should be working, unchanged for too long: nobody may be working on it.
    const since = Date.parse(job.history.at(-1)?.at ?? "") || null;
    const minutes = since ? Math.round((Date.now() - since) / 60000) : 0;
    const stale = ["intake", "spec", ...ACTIVE].includes(job.stage) && CONFIG.staleMinutes && minutes > CONFIG.staleMinutes;
    const broke = ["intake", "spec", ...ACTIVE].includes(job.stage) ? overBudget(job) : null;
    console.log(`${job.id}  ${job.stage.padEnd(11)} r${job.round}  ${stale ? `STALE (${minutes} min at ${job.stage}, nothing recorded since) — ` : ""}${broke ? `OVER BUDGET (${broke}) — ` : ""}${hint(job)}`);
  }
} else {
  fail("commands: new, queue, move, sync, publish, ready, prs, comment, jira, rework, answer, reject, confirm, pr, summary, status, clean");
}
