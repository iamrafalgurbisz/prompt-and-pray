# prompt-and-pray starter

A stack-agnostic starter for **agent-driven development with opencode**. Install it into a project with `sync`, run `/bootstrap` once, and every task then follows the same process: autonomous agents, two human checkpoints, controlled tests, and a knowledge base that is maintained over time.

**All rules live in one place:** [`AGENTS.md`](../AGENTS.md), the rulebook. Each rule has an ID (`GIT-1`, `KB-1`, …) and a tag saying what enforces it (⚙ plugin, 🔒 permission, 🧪 script, 📋 procedure, 👁 review). Commands, agents, templates and the plugin only implement rules and refer to them by ID. `/healthcheck` verifies the setup against the rules. This guide is for humans.

---

## How it works

```
 you: /task <description | B-n>
   │
   ▼
 delivery-lead (main opencode session; delegates, never codes)
   ├─► technical-analyst ────► research.md
   ├─► solution-architect ───► spec.md (Given/When/Then AC-n) + plan.md (test budget, phases, risks) + ADR drafts
   ├─► principal-engineer ───► plan-review.md  (up to 2 revision rounds)
   │
   ⛔ CHECKPOINT 1: you approve the plan (/approve) or give feedback
   │
   ├─► software-engineer × phase ──► test-first commits (red → green per AC)
   ├─► verification ───────► scripts/check + .prompt-and-pray/bin/trace-ac
   ├─► tech-lead (+ security-engineer if triggered) ─► review.md  (up to 2 fix rounds)
   └─► PR with report.md
   │
   ⛔ CHECKPOINT 2: you review the PR → /address-review → you merge
```

**Between the checkpoints the agents never ask you anything.** Small decisions are made autonomously and logged. Anything that changes scope, ACs, tests, the API, dependencies or architecture stops the work and comes back to you as a revised plan (AGENTS.md §3).

### Two tiers (FLOW-3)
`/task` picks a tier at intake. **small** (one module, no new contract, dependency or migration, at most 3 ACs) skips research and plan review. **standard** runs the whole pipeline above. A small task that stops fitting is escalated before the plan is presented; it is never downgraded. `/metrics` shows the runs per task (`subagent_run` events) by tier, so you can compare the agent minutes.

### Why the tests stay under control
- Tests come from acceptance criteria, **one test per AC** by default, and you approve the list as part of the plan. It acts as a budget.
- Each test is tagged `[<task-slug>:AC-n]`, and `.prompt-and-pray/bin/trace-ac` checks mechanically that spec, plan and tests match 1:1.
- Test first is checked, not trusted. The software engineer runs each AC's test with `.prompt-and-pray/bin/red` **before** the implementation exists. The tool refuses if other files have already changed or if the test passes, and writes the real failure to `red.log`. `trace-ac` fails when an AC has no red entry, and the plugin stops agents writing that log by hand.
- Fast and slow tests are separate: the dev loop runs only fast tests, slow ones run at verification and in CI.
- Reviewers never delete tests. They report mismatches against objective criteria.

---

## Setup

**Requirements:** opencode 2, `git`, `jq` (used by `/workflow-update`), `gh` (authenticated, for PRs), and **Node 20 or newer is required** for `/metrics`, `/metrics publish` and `/board` ([ADR-0007](decisions/0007-node-for-board-and-metrics.md)); the starter's own tests run with its built-in `node --test`. Everything else stays bash and needs no Node. The default models need two providers connected in opencode: **OpenRouter**, and **Claude Agent** (Claude Code installed and logged in).

1. Install the starter into a project, new or existing. The project must be a git repository with at least one commit:
   ```bash
   git clone <starter-git-url> /tmp/prompt-and-pray
   /tmp/prompt-and-pray/.prompt-and-pray/bin/sync --url <starter-git-url> --target ~/Projects/my-project
   cd ~/Projects/my-project && git switch -c chore/prompt-and-pray && git add -A && git commit -m "chore: install prompt-and-pray"
   ```
   `sync` copies the starter files and records the installed version in `.prompt-and-pray/lock`. Existing project files are never overwritten (seed files are only created if missing).
2. Start `opencode` and run:
   ```
   /bootstrap TypeScript + Next.js + pnpm + vitest      # or whatever the stack is; it will ask about anything missing
   ```
   First it writes the **required** `docs/PRD.md` with you: problem, users, goals and metrics, non-goals, capabilities. Then it implements `scripts/*`, fills AGENTS.md §12, sets up CI and opens a PR. Merge it. `/task` refuses to start until the PRD and the stack exist (`.prompt-and-pray/bin/preflight`).
3. First task:
   ```
   /task Add a health-check endpoint returning build version
   /task B-1
   ```

## Starter vs project files, and updates

| Part | Owned by | On `/workflow-update` |
|---|---|---|
| AGENTS.md between the `PROMPT-AND-PRAY:BEGIN` / `PROMPT-AND-PRAY:END` markers (§1–§11) | starter | replaced with the upstream block |
| AGENTS.md below the END marker (§12 Stack, §13 Project rules & lessons) | project | never touched |
| `.prompt-and-pray/*`, the workflow agents, commands, plugin and guard in `.opencode/`, the managed `frontend-design` skill, `scripts/check`, `scripts/lib/toolchain.sh`, `docs/tasks/.gitignore` | starter (**read-only** in projects, enforced by the plugin) | **always overwritten**; local edits are discarded |
| `opencode.json` | both | merged: starter keys updated, your added keys and permission rules kept (your rules come last, so they win) |
| `docs/PRD.md` (user), `docs/architecture.md` (agents), `scripts/format`, `lint`, …, other `docs/*`, CI workflow, `.gitignore` | project (seeded once) | created only if missing |
| Everything else (your code, your own agents and commands, README) | project | never touched |

The full list is in `.prompt-and-pray/manifest`. To change the workflow for **one project**, add rules to AGENTS.md §13 (they take precedence over §1–§11) or add your own commands, skills or agents under new names. To change it for **all projects**, change the starter repository and run `/workflow-update` in each project.

**Suggestions from projects** ([ADR-0004](decisions/0004-starter-suggestions-as-issues.md)): when a project runs into a gap in the workflow itself, the PR report proposes it under "Proposed starter changes". Tick it, and `/address-review` files it as a `suggestion` issue on the starter repository via `.prompt-and-pray/bin/suggest`. The issue says what the gap was observed on: the installed and upstream versions and whether the starter-managed files are unmodified. If the installed starter is behind upstream, or a closed suggestion has the same title, nothing is filed until you confirm. You can also just tell the agent to suggest something. Back in the starter repository, ask the agent to read the suggestions (`gh issue list --label suggestion`). Each accepted one becomes a starter PR that closes its issue.

`/workflow-update [url] [ref]` **forces** the starter part to the upstream version. There is no preview, no comparison and no per-change decision; the starter part simply follows upstream. It is one script, `.prompt-and-pray/bin/update`: it syncs on a new branch, checks the changed scripts and JSON files for syntax errors, commits and opens a PR containing only starter files, with the changelog entries in the PR body. The agent only runs it and passes on the result; you review the PR. Run `opencode reload` or restart opencode after merging it.

**Upgrading a project on the ai-workflow 2.x layout is not `/workflow-update`.** The old tools cannot follow the rename: they would insert a second AGENTS block and leave `.ai-workflow/` in place. The one-shot migration runs from a checkout of the renamed starter instead, on its own branch, and opens its own PR: `.prompt-and-pray/bin/migrate-to-v3 --url <new-url> [--ref <ref>] [--target <project>]` (`--target` defaults to the git root of the current directory). It refuses a dirty tree, removes `.ai-workflow/`, the old `ai-workflow` plugin and the old AGENTS.md block, syncs 3.x, checks the result, commits once and opens a PR. Run `opencode reload` or restart opencode after merging it.

## Commands

| Command | What it does |
|---|---|
| `/task <text \| B-n>` | Start a task: research → spec & plan → plan review → **stops for your approval** |
| `/approve [slug] [notes]` | Approve the plan; implementation, verification, review and PR then run autonomously |
| `/address-review [PR]` | Process your PR comments, fix, re-verify, re-review, apply ticked lessons, update the PR |
| `/resume [slug]` | Continue an unfinished or blocked task (new session, after `/new`, after a blocker) |
| `/task-status` | All tasks: status, branch, PR state, next action, and whether cleanup is due |
| `/adr <title>` | Record an architecture decision made outside a task |
| `/cleanup [area]` | Prune and compress the knowledge base with objective criteria, delivered as a PR |
| `/bootstrap [stack]` | One-time setup: the required PRD together with the stack and commands contract |
| `/healthcheck` | Check the project configuration against the workflow's rules (tools, starter files, rulebook consistency, PRD/stack, guard plugin, permissions, CI) and explain the fixes |
| `/metrics [--since date] [--until date] [--task slug] [--json]` | How well the workflow performs: flow times, first-pass rates, rework, escaped defects, agent minutes per role and period; `--json` prints the machine-readable document (schema 2, C-1) the board reads |
| `/metrics publish [--dry-run]` | Opt-in: show the aggregate-only payload and its target, then post it as a comment on the project's `metrics` issue in the starter repository after your explicit yes (see *Publishing*) |
| `/board [--port n] [--check]` | Local read-only board app: Backlog → Planning → Awaiting approval → Implementing → In review → Blocked → Done across all worktrees and branches, the backlog, the project documents and a **Metrics view** with time ranges and SVG charts; it re-reads the disk every 5 s; `--check` verifies the server and its routes without opening a browser |
| `/glossary [sync \| check \| add <term> — <definition>]` | Keep the domain glossary current outside tasks: `sync` after you change the PRD, `check` to see what is stale |
| `/backlog [add <request> \| list \| priority B-n p \| drop B-n \| check]` | The backlog in the repo: work not started yet, one file per item, each checked against the PRD |
| `/workflow-update [url] [ref]` | Force the starter part to the latest upstream version (no preview or comparison), delivered as a PR |
| `/migrate-to-v3 --url <starter-git-url> [--ref <ref>] [--target <dir>]` | One-time upgrade of a project still on the ai-workflow 2.x layout: removes `.ai-workflow/`, the old plugin and the old AGENTS.md block, installs 3.x and opens a PR. Run from the renamed starter checkout (see above) |

You can also approve in plain words ("approve", "zatwierdzam", "ok, go").

After you merge a PR, `/cleanup`, `/resume` and `/task-status` run `.prompt-and-pray/bin/prune-merged` first: it deletes the task's local branch and removes its worktree, but only when the worktree is clean and the branch is fully merged (never `-f` or `-D`; anything it will not touch, it lists).

### Parallel tasks
Just run `/task …` again. If the current folder is busy with another task (or has uncommitted changes), `/task` creates a worktree `../<repo>--<slug>` on a new branch and moves the session there; the other task stays untouched. To go back to the first task, open opencode in its folder and run `/resume`. Once the PR is merged, `.prompt-and-pray/bin/prune-merged` removes the worktree and the local branch (see above).

---

## Repository map

```
AGENTS.md                         THE rulebook: §1–§11 workflow rules with IDs (starter block, read-only) + §12–§13 project
.prompt-and-pray/
  manifest                        which files belong to the starter and how /workflow-update treats them
  VERSION, CHANGELOG.md           starter version
  lock                            (in projects) installed upstream url/ref/commit/version
  templates/                      task, research, spec, plan, plan-review, progress, review, report, adr
  bin/                            preflight, healthcheck, new-task, sec-check, trace-ac, red, glossary, tasks,
                                  metrics, board, verify, worktree, cleanup-check, prune-merged, suggest, sync, update, …
  lib/                            tasks.mjs (reads bin/tasks --json), metrics.mjs (the C-1 document), publish.mjs (the C-2 payload)
  board/                          the local board: server.mjs (node:http, loopback only) and public/ (HTML, CSS, ES modules, SVG charts)
  README.md                       this guide
opencode.json                     default model and agent, permission rules
.opencode/
  agents/                         delivery-lead (main), technical-analyst, solution-architect, principal-engineer,
                                  software-engineer, tech-lead, security-engineer
  commands/                       /approve /task-status /address-review /bootstrap /cleanup /adr
                                  /workflow-update /migrate-to-v3 /healthcheck /glossary /backlog /board /metrics
  plugins/prompt-and-pray.js          guards, the FLOW-2 and FLOW-10 gates, format after edit, toolchain PATH, session context
  procedures/                     /task and /resume, registered by the plugin so it can refuse them
  lib/guard.mjs                   what the guards block: push/commit to main, force push, --no-verify, reset --hard,
                                  rm -rf of dangerous targets, sudo, curl|sh, gh pr merge, secrets, starter-managed files
  skills/frontend-design/         starter-managed skill: SKILL.md, LICENSE.txt, ORIGIN.md
scripts/                          commands contract: format lint typecheck test-fast test build (project) + check, lib/toolchain.sh (starter)
docs/
  PRD.md                          product requirements (required, written by the user via /bootstrap)
  architecture.md                 current architecture (starts empty, updated by agents in each task)
  tasks/                          one folder per task (+ archive/, HISTORY.md)
  decisions/                      ADRs (+ archive/, README index)
  domain/glossary.md              ubiquitous language
.github/                          CI (runs scripts/check), PR template
tests/                            the starter's own `node --test` suite (starter-only: not in the manifest, never shipped)
```

### A task folder
```
docs/tasks/2026-12-05-discount-codes/
  task.md          status (the resume point), branch, backlog item, PR
  research.md      facts, patterns, sources
  spec.md          goals, assumptions A-n, acceptance criteria AC-n
  plan.md          approach, risk flags, test plan (budget), phases and steps
  plan-review.md   plan validation rounds
  progress.md      dev log, deviations, blockers, follow-ups, verification
  red.log          red evidence per AC, written only by .prompt-and-pray/bin/red (TEST-4)
  events.log       workflow events, written only by .prompt-and-pray/bin/task-event (FLOW-6)
  review.md        code review rounds   (security-review.md when triggered)
  report.md        the PR body
```

---

## Knowledge lifecycle

| Kind | Created by | Used by | Pruned by |
|---|---|---|---|
| PRD | the user (`/bootstrap`; agents only propose changes in the PR report) | technical analyst, solution architect, principal-engineer (goals and non-goals as scope criteria) | `/cleanup` only lists contradictions; it never edits |
| Architecture overview | software engineer: the last plan step before verification and review | everyone (the technical analyst reads it first) | `/cleanup`: stale path references, over 250 lines |
| ADRs | solution architect (in a task), `/adr` | technical analyst, solution architect, reviewers | `/cleanup`: superseded or deprecated → archive (never deleted) |
| Glossary | `/bootstrap` and `/glossary sync` (from the PRD, stamped with its fingerprint); in a task, the solution architect lists terms in the spec and the software engineer adds the new ones in a plan step | everyone, for naming: backlog items, specs, code, tests | `/cleanup`: unused terms, stale code names. `glossary check` (in `/healthcheck`, the session start and every task's verification) flags a PRD changed since the last sync, malformed rows and missing task terms |
| Task log | every task | technical analyst (HISTORY.md first) | `/cleanup`: finished more than 14 days ago → archive plus a HISTORY.md line |
| Lessons (AGENTS.md "Project rules & lessons learned") | proposed in the PR report, **applied only when you tick them** | all agents | `/cleanup`: duplicates, stale, mechanically enforced, over budget |

The PR report reminds you about `/cleanup` when `.prompt-and-pray/bin/cleanup-check` reports it is due: 10+ tasks since the last cleanup, AGENTS.md over 300 lines, more than 40 lessons, or 5+ finished tasks not yet archived.

---

## Customizing

- **Models:** the `model:` field in each `.opencode/agents/*.md`, and `"model"` in `opencode.json` for the main session.
  | Agent | Model |
  |---|---|
  | delivery-lead, technical-analyst, software-engineer | `openrouter/deepseek/deepseek-v4.1-flash-1017` |
  | solution-architect, principal-engineer, tech-lead, security-engineer | `claude-agent/sonnet` (your Claude Code login, not the OpenRouter API) |

  `claude-agent/sonnet` is Claude Code's alias for its current Sonnet. Switch the model of one session with `/models`. Agent files are starter-managed: change models in the starter repository. `/metrics` counts the runs on Claude per task.
- **Loop limits** (plan revisions, fix rounds, review rounds): `.opencode/procedures/task.md`.
- **Deviation policy, test policy, quality rules:** AGENTS.md §3, §4, §6 (in the starter repository; per project, override them in §13).
- **Cleanup thresholds:** the top of `.prompt-and-pray/bin/cleanup-check`.
- **Safety rules:** `.opencode/lib/guard.mjs` and the `permissions` in `opencode.json`. The guards are best-effort pattern matching, a safety net and not a sandbox. opencode allows any tool call that no rule denies or asks about; add `ask` or `deny` rules for anything that must not run unattended.

## Skills

Skills are reusable instructions an agent loads only when the work matches. They live in
`.opencode/skills/<id>/SKILL.md` — a Markdown file with `name` and `description` frontmatter, plus any
supporting files beside it — and the folder name is the skill ID, so `.opencode/skills/frontend-design/`
is `frontend-design`. A project owning its skills means a skill is project-owned unless it is listed
`managed` in `.prompt-and-pray/manifest`; starter-managed skills are read-only and overwritten by
`/workflow-update`.

The starter ships one managed skill, `frontend-design`, from
[github.com/anthropics/skills](https://github.com/anthropics/skills) under Apache-2.0. Its
`ORIGIN.md` records the source path and the pinned commit, and the software engineer loads it for UI
work. Skills never override AGENTS.md: a skill that suggests a dependency or extra scope is still
CODE-3 / AUTO-5.

An explicit `skills` entry in `opencode.json` ranks higher than `.opencode/skills`, so a project that
needs a different version registers its own source there instead of editing the managed folder. The
same ID from a later source wins; rename your own skill if you only want to add one.

## Measuring the workflow

`/metrics` (or `.prompt-and-pray/bin/metrics`) answers "is the workflow getting better or worse?". Three principles (FLOW-7):

1. **Outcomes and rework, not activity.** Lines of code, commits or test counts are not measured; the test budget caps tests on purpose.
2. **Evidence, not self-reports.** Numbers come from tool-written sources: `## Status history` (written by `task-status`), `events.log` (`task-event` and the plugin, including the `secs=` of each `subagent_run`), `red.log` (`red`), `verify.log` (`verify`), git and GitHub. Agents never rate themselves, and opencode's database and session content are never read.
3. **Trends, not single tasks.** Compare periods (`--since`), for example before and after a starter update or a new §13 lesson.

| Group | Metrics |
|---|---|
| Flow (medians) | lead time (start → merged), time to plan, **waiting for your approval**, autonomous build time (excluding blocked time), PR open → merged |
| Stage time | per-status durations from the status history; blocked and waiting time with the recorded reason |
| First-pass rates | plan approved without feedback, ran without getting blocked, verification green on first run, code review passed on first round, **PR merged without your change requests** (the key one) |
| Rework | red entries per AC (and re-entries), verification runs and the scripts that failed, review findings by category |
| Escaped defects | tasks with `fixes: <earlier-slug>`, reverts on main, blocker/major review findings |
| Size | diff per PR, ACs vs planned tests, deviations, follow-ups |
| Agent minutes | wall-clock minutes per role from the plugin's `secs=`, per task and per period, with untimed runs counted separately |

**Agent minutes** are the only measure of effort: the plugin times each subagent run itself ([workflow ADR-0008](decisions/0008-agent-minutes-as-the-only-cost-measure.md), which amends the cost parts of [workflow ADR-0006](decisions/0006-measured-metrics-and-publishing.md)), and they are reported **per task and per period** — a run is attributable to the task it ran in, unlike usage measured per session. They include model waiting and queueing, never the delivery lead's or your own time. opencode runs subagents in the background, so a run is timed from the start to the end of its subagent job, not from the tool call that launched it. A run whose duration the plugin could not know (recorded before 2.3.0, or an event it did not see) is reported as **untimed**: it counts as a run, never as a zero-minute run. A completed run with `secs=0`, as 2.3.0–3.0.0 recorded for every background run, is reported with a warning. `metrics --json` prints the same numbers as one document (schema 2), which the board reads.

Each PR report also contains that task's metrics block.

### Publishing (opt-in)
`/metrics publish` sends the aggregated numbers to the starter repository, so the maintainer can compare how the workflow performs across projects. Nothing is sent automatically: the command first runs `metrics --publish --dry-run`, shows the payload and the target (repository and issue title), and posts only after your explicit yes; no other command or event can publish. One issue per project (`metrics: <project id>`, the root commit hashed) collects one comment per publish. The payload is built from an allowlist (contract C-2) and contains tasks, tiers, medians in whole minutes, duration buckets, first-pass rates, escaped defects, subagent runs and agent minutes per role, red rework, failing scripts and review categories — no slugs, titles, blocked reasons, PR numbers, branch names, paths, diff sizes, model names or project name. That privacy rule (KB-12) holds by construction: the payload is never a filtered copy of the full document. Without `gh`, without authentication, or on any `gh` failure it prints the comment to post by hand.

## Where work lives: backlog, tasks, PRD

Everything is in the repo; GitHub issues are not used ([ADR-0003](decisions/0003-repo-only-task-tracking.md), FLOW-8). Each piece of work is in exactly one place:

```
docs/backlog/B-007-archive-offers.md   not started   (/backlog add)
        │ /task B-7  (item file is removed, its content goes into task.md)
        ▼
docs/tasks/2026-12-06-archive-offers/  in progress   (spec, plan, progress, report)
        │ PR merged, /cleanup
        ▼
docs/tasks/archive/2026/…              done          (+ one line in HISTORY.md)
```

| | `docs/PRD.md` | Backlog item | `spec.md` |
|---|---|---|---|
| Level | Product: why, for whom, which flows | One request, not started | Contract for one task: ACs, assumptions, tests |
| Owner | You (agents never edit it) | You add it with `/backlog add` | Solution architect; you approve it |

- Each backlog item is checked against the PRD when added (KB-11): `fits <goal/flow step>`, `non-goal`, `breaks-flow`, `outside` or `needs-info`. `/backlog check` re-checks everything after you change the PRD.
- Follow-ups you tick in a PR report become backlog items (AUTO-6).
- `/task-status` shows active tasks and the top of the backlog; `/board` shows everything as a read-only local app in your browser (FLOW-9). It reads task branches and worktrees too, so tasks in progress are visible from `main`. It works on any screen size, has a filter box, and re-reads the disk every 5 s without a full reload: the filter, the open document, the scroll position and the chosen range survive. Task files and backlog items open as formatted pages (including files that exist only on a branch). A **Documents** bar opens the PRD, architecture, glossary, ADRs and READMEs of the current checkout the same way, plus any version changed in another worktree or branch, labelled with that branch; each page has a sidebar with all documents and a table of contents, and links between files work. The **Metrics view** draws `metrics --json` for the last 4 or 12 weeks, all time, or a custom range. The server listens on `127.0.0.1` only and writes nothing in the repo; starting `/board` again reuses a running one for the same repository. To change anything you see there, use the commands, not the files.

## Parallel tasks, dependencies and contracts

Parallel tasks run in separate worktrees, one unfinished task each (GIT-2). You don't create them: `/task` in a busy folder creates one (`.prompt-and-pray/bin/worktree <type>/<slug>`) and moves the session into it.

**When task 2 must wait for task 1** (FLOW-10): put `depends_on: <slug | B-n>` in the backlog item, or say "after X" in the request. Two gates enforce it:

| Task 2 wants to… | Needs task 1 to be… |
|---|---|
| plan (research, spec, plan) | plan approved: its contracts are frozen |
| implement | merged into main |

Until then task 2 is `waiting`; `/resume` re-checks, and `/board` shows what it waits for. Checked by `.prompt-and-pray/bin/deps`, and by the plugin: when you type `/task B-n` or `/resume`, and when a task's status moves to planning or implementing.

**Contracts** (FLOW-11): task 1's spec lists what others may build on (`### C-n:` with the exact API, event or schema). Task 2 lists what it relies on in `consumes: task-1:C-2`; its fingerprint is pinned before approval. If task 1 changes that contract later, task 2 is blocked and re-planned instead of building on something that no longer exists.

**Footprint** (FLOW-12): each plan names the modules and contracts it changes; `.prompt-and-pray/bin/overlap` compares that with every other active task and shows overlaps at plan approval, where you decide to sequence them or accept.

**Syncing** (GIT-7): task branches merge main before verification and again before the PR. Backlog IDs and ADR numbers are allocated across all worktrees and branches (`next-id`), so parallel tasks never collide.
