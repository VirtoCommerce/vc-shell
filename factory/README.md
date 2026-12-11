# vc-shell factory

Takes one change to vc-shell, from a request or a Jira issue, to a pull request that is ready for a
person to merge. Every change goes through the same stages: intake, spec, build, scripted checks,
independent reviews, a decision. The factory never merges.

It runs inside Claude Code, in a checkout of this repository. Agents write and review;
scripts judge; a person merges.

## Stages

| # | Stage | Done by | Produces |
|---|---|---|---|
| 0 | intake | agent `intake` | `intake.md`: ACCEPT, NEEDS-INFO or REJECT, and the risk |
| 1 | spec | agent `spec-writer` | `spec.md`: acceptance criteria, change class, proof |
| 2 | build | agent `builder`, in its own worktree | commits on `factory/<job-id>`, `build.md` |
| 3 | gate | `bin/gate.mjs`, no model | `gate.md`: checks, story tests, API diff, screenshots, proof of the fix |
| 4 | review | 1–6 reviewers chosen by `bin/route.mjs` | `review-*.md`, each PASS or CHANGES |
| 5 | decision | agent `approver` | `decision.md`: APPROVE or ESCALATE |
| 6 | hand-off | a person | `/factory approve` marks the draft pull request ready |

A failed gate or requested changes send the job back to the same builder. A protected file, a new
public API, blade navigation or anything a script cannot judge goes to a person.

## What holds it together

- `factory/bin/job.mjs` is the only writer of `factory/board.json` and refuses any move the job's
  files do not justify.
- Checks and reviews name the commit they saw; a new commit means new checks.
- A fix must come with a test that fails on the old code and passes on the branch.
- A branch that adds `.skip` or `.only`, or edits a protected path, goes to a person.
- A hook (`bin/scope.mjs`) lets each agent write only its own file. Agents never push.
- Time limits on checks, a budget per job, a warning for a job that stopped moving.

The rules are covered by 55 tests: `node --test factory/test/`.

## Install

The factory lives in this repository: `factory/`, `.claude/agents/` and `.claude/skills/factory/`.
Job data (`factory/jobs/`, `factory/board.json`, the baseline) stays local and is ignored by git.

Once per machine, in the repository root:

```bash
yarn install && yarn build
npx playwright install chromium        # story tests and screenshots
gh auth login                           # draft pull requests and comments
node factory/bin/doctor.mjs             # says what is missing, with the command to fix it
node factory/bin/gate.mjs --baseline    # records what already fails on origin/main (~4 min)
```

Allow the factory's scripts in `.claude/settings.local.json` so a job does not stop on a prompt:

```json
{ "permissions": { "allow": [
  "Bash(node factory/bin/job.mjs *)", "Bash(node factory/bin/gate.mjs *)",
  "Bash(node factory/bin/route.mjs *)", "Bash(node factory/bin/doctor.mjs *)",
  "Bash(git -C * add *)", "Bash(git -C * commit *)"
] } }
```

Jira jobs need the Atlassian connector in Claude Code. Without it, start jobs from a plain request.

## Use

In Claude Code, in the vc-shell checkout:

```
/factory jira VM-1234          start a job from a Jira issue
/factory <request>             start a job from a description
/factory status                where every job is and what it waits for
/factory confirm <job>         let a spec that needs a go-ahead go on to the build
/factory rework <job> <note>   send a job back to its builder with a note
/factory approve <job>         mark the draft pull request ready for review
/factory reject <job> <why>    close a job that will not be done
```

The full flow, every command and every rule is in `.claude/skills/factory/SKILL.md`.

The board:

```bash
cd factory && python3 -m http.server 8765    # http://localhost:8765/dashboard.html
```

## Layout

```
factory/
  bin/            job.mjs (state), gate.mjs (checks), route.mjs (reviewers), doctor.mjs,
                  scope.mjs (write hook), api-check.mts, shots.mjs, probe.mjs, lib.mjs
  test/           the factory's own tests
  checks.sh       the checks the gate runs, one per line
  config.json     protected paths, reviewers per change class, models per risk, limits
  rules.md        lessons from earlier jobs; the builder and every reviewer read it
  backlog.md      requests waiting for /factory next
  dashboard.html  the board
  jobs/           one folder per job (created at run time, not tracked)
.claude/
  agents/         intake, spec-writer, builder, six reviewers, approver
  skills/factory/ the coordinator's instructions
```

Requires Node 22 or newer.
