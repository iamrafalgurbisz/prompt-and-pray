# AI Workflow Starter

A stack-agnostic starter for **agent-driven development with Claude Code**. Install it into a project with `sync`, run `/bootstrap` once, and every task then follows the same process: autonomous agents, two human checkpoints, controlled tests, and a knowledge base that is maintained over time.

**All rules live in one place:** [`AGENTS.md`](../AGENTS.md), the rulebook. Each rule has an ID (`GIT-1`, `KB-1`, …) and a tag saying what enforces it (⚙ hook, 🔒 permission, 🧪 script, 📋 procedure, 👁 review). Skills, agents, templates and hooks only implement rules and refer to them by ID. `/healthcheck` verifies the setup against the rules. This guide is for humans.

---

## How it works

```
 you: /task <description | B-n>
   │
   ▼
 ORCHESTRATOR (main Claude Code session; delegates, never codes)
   ├─► researcher ─────────► research.md
   ├─► architect ──────────► spec.md (Given/When/Then AC-n) + plan.md (test budget, phases, risks) + ADR drafts
   ├─► plan-reviewer ──────► plan-review.md  (up to 2 revision rounds)
   │
   ⛔ CHECKPOINT 1: you approve the plan (/approve) or give feedback
   │
   ├─► developer × phase ──► test-first commits (red → green per AC)
   ├─► verification ───────► scripts/check + .ai-workflow/bin/trace-ac
   ├─► code-reviewer (+ security-reviewer if triggered) ─► review.md  (up to 2 fix rounds)
   └─► PR with report.md
   │
   ⛔ CHECKPOINT 2: you review the PR → /address-review → you merge
```

**Between the checkpoints the agents never ask you anything.** Small decisions are made autonomously and logged. Anything that changes scope, ACs, tests, the API, dependencies or architecture stops the work and comes back to you as a revised plan (AGENTS.md §3).

### Two tiers (FLOW-3)
`/task` picks a tier at intake. **small** (one module, no new contract, dependency or migration, at most 3 ACs) skips research and plan review. **standard** runs the whole pipeline above. A small task that stops fitting is escalated before the plan is presented; it is never downgraded. `/metrics` shows the runs per task (`subagent_run` events) by tier, so you can compare cost.

### Why the tests stay under control
- Tests come from acceptance criteria, **one test per AC** by default, and you approve the list as part of the plan. It acts as a budget.
- Each test is tagged `[<task-slug>:AC-n]`, and `.ai-workflow/bin/trace-ac` checks mechanically that spec, plan and tests match 1:1.
- Test first is checked, not trusted. The developer runs each AC's test with `.ai-workflow/bin/red` **before** the implementation exists. The tool refuses if other files have already changed or if the test passes, and writes the real failure to `red.log`. `trace-ac` fails when an AC has no red entry, and the hooks stop agents writing that log by hand.
- Fast and slow tests are separate: the dev loop runs only fast tests, slow ones run at verification and in CI.
- Reviewers never delete tests. They report mismatches against objective criteria.

---

## Setup

**Requirements:** Claude Code, `git`, `jq` (used by the safety hooks; without it they block tool use), and `gh` (authenticated, for PRs).

1. Install the starter into a project, new or existing. The project must be a git repository with at least one commit:
   ```bash
   git clone <starter-git-url> /tmp/ai-workflow
   /tmp/ai-workflow/.ai-workflow/bin/sync --url <starter-git-url> --target ~/Projects/my-project
   cd ~/Projects/my-project && git switch -c chore/ai-workflow && git add -A && git commit -m "chore: install ai-workflow"
   ```
   `sync` copies the starter files and records the installed version in `.ai-workflow/lock`. Existing project files are never overwritten (seed files are only created if missing).
2. Start `claude` and run:
   ```
   /bootstrap TypeScript + Next.js + pnpm + vitest      # or whatever the stack is; it will ask about anything missing
   ```
   First it writes the **required** `docs/PRD.md` with you: problem, users, goals and metrics, non-goals, capabilities. Then it implements `scripts/*`, fills AGENTS.md §12, sets up CI and opens a PR. Merge it. `/task` refuses to start until the PRD and the stack exist (`.ai-workflow/bin/preflight`).
3. First task:
   ```
   /task Add a health-check endpoint returning build version
   /task #12
   ```

## Starter vs project files, and updates

| Part | Owned by | On `/update` |
|---|---|---|
| AGENTS.md between the `AI-WORKFLOW:BEGIN` / `AI-WORKFLOW:END` markers (§1–§11) | starter | replaced with the upstream block |
| AGENTS.md below the END marker (§12 Stack, §13 Project rules & lessons) | project | never touched |
| `.ai-workflow/*`, the workflow agents, skills and hooks in `.claude/`, `scripts/check`, `scripts/lib/toolchain.sh`, `docs/tasks/.gitignore` | starter (**read-only** in projects, enforced by hook) | **always overwritten**; local edits are discarded |
| `.claude/settings.json` | both | merged: upstream entries updated, your added permissions and hooks kept |
| `docs/PRD.md` (user), `docs/architecture.md` (agents), `scripts/format`, `lint`, …, other `docs/*`, CI workflow, `.gitignore` | project (seeded once) | created only if missing |
| Everything else (your code, your own skills, README) | project | never touched |

The full list is in `.ai-workflow/manifest`. To change the workflow for **one project**, add rules to AGENTS.md §13 (they take precedence over §1–§11) or add your own skills or agents under new names. To change it for **all projects**, change the starter repository and run `/update` in each project.

**Suggestions from projects** ([ADR-0004](decisions/0004-starter-suggestions-as-issues.md)): when a project runs into a gap in the workflow itself, the PR report proposes it under "Proposed starter changes". Tick it, and `/address-review` files it as a `suggestion` issue on the starter repository via `.ai-workflow/bin/suggest`. You can also just tell the agent to suggest something. Back in the starter repository, ask Claude to read the suggestions (`gh issue list --label suggestion`). Each accepted one becomes a starter PR that closes its issue.

`/update [url] [ref]` **forces** the starter part to the upstream version. There is no preview, no comparison and no per-change decision; the starter part simply follows upstream. It is one script, `.ai-workflow/bin/update`: it syncs on a new branch, checks the changed scripts and JSON files for syntax errors, commits and opens a PR containing only starter files, with the changelog entries in the PR body. The agent only runs it and passes on the result; you review the PR. Restart Claude Code after merging it.

## Commands

| Command | What it does |
|---|---|
| `/task <text \| B-n>` | Start a task: research → spec & plan → plan review → **stops for your approval** |
| `/approve [slug] [notes]` | Approve the plan; implementation, verification, review and PR then run autonomously |
| `/address-review [PR]` | Process your PR comments, fix, re-verify, re-review, apply ticked lessons, update the PR |
| `/resume [slug]` | Continue an unfinished or blocked task (new session, after `/clear`, after a blocker) |
| `/status` | All tasks: status, branch, PR state, next action, and whether cleanup is due |
| `/adr <title>` | Record an architecture decision made outside a task |
| `/cleanup [area]` | Prune and compress the knowledge base with objective criteria, delivered as a PR |
| `/bootstrap [stack]` | One-time setup: the required PRD together with the stack and commands contract |
| `/healthcheck` | Check the project configuration against the workflow's rules (tools, starter files, rulebook consistency, PRD/stack, hooks, permissions, CI) and explain the fixes |
| `/metrics [--since date] [--task slug]` | How well the workflow performs: flow times, first-pass rates, rework, escaped defects |
| `/board [live]` | Read-only local board (Backlog → Planning → Awaiting approval → Implementing → In review → Blocked → Done) across all worktrees and branches; `live` refreshes it while agents work |
| `/glossary [sync \| check \| add <term> — <definition>]` | Keep the domain glossary current outside tasks: `sync` after you change the PRD, `check` to see what is stale |
| `/backlog [add <request> \| list \| priority B-n p \| drop B-n \| check]` | The backlog in the repo: work not started yet, one file per item, each checked against the PRD |
| `/update [url] [ref]` | Force the starter part to the latest upstream version (no preview or comparison), delivered as a PR |

You can also approve in plain words ("approve", "zatwierdzam", "ok, go").

### Parallel tasks
Just run `/task …` again. If the current folder is busy with another task (or has uncommitted changes), `/task` creates a worktree `../<repo>--<slug>` on a new branch and moves the session there; the other task stays untouched. To go back to the first task, open Claude Code in its folder and run `/resume`. `git worktree remove <path>` after merge.

---

## Repository map

```
AGENTS.md                         THE rulebook: §1–§11 workflow rules with IDs (starter block, read-only) + §12–§13 project
.ai-workflow/
  manifest                        which files belong to the starter and how /update treats them
  VERSION, CHANGELOG.md           starter version
  lock                            (in projects) installed upstream url/ref/commit/version
  templates/                      task, research, spec, plan, plan-review, progress, review, report, adr
  bin/                            preflight, healthcheck, new-task, trace-ac, red, glossary, tasks, worktree, cleanup-check, suggest, sync, update, …
  README.md                       this guide
.claude/
  settings.json                   permissions + hooks
  agents/                         researcher, architect, plan-reviewer, developer, code-reviewer, security-reviewer
  skills/                         /task /approve /resume /status /address-review /bootstrap /cleanup /adr /update /healthcheck /glossary /backlog /board /metrics
  hooks/
    guard-bash.sh                 blocks push/commit to main, force push, --no-verify, reset --hard, rm -rf of
                                  dangerous targets, sudo, curl|sh, gh pr merge, reading .env/keys
    guard-files.sh                blocks reading/editing secret files, editing .git internals and starter-managed files
    post-edit-format.sh           runs scripts/format on each edited file (no-op until bootstrapped)
    session-start.sh              injects branch, active tasks, bootstrap, glossary and cleanup reminders
    task-gate.sh                  blocks a /task prompt while preflight fails (FLOW-2)
scripts/                          commands contract: format lint typecheck test-fast test build (project) + check, lib/toolchain.sh (starter)
docs/
  PRD.md                          product requirements (required, written by the user via /bootstrap)
  architecture.md                 current architecture (starts empty, updated by agents in each task)
  tasks/                          one folder per task (+ archive/, HISTORY.md)
  decisions/                      ADRs (+ archive/, README index)
  domain/glossary.md              ubiquitous language
.github/                          CI (runs scripts/check), PR template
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
  red.log          red evidence per AC, written only by .ai-workflow/bin/red (TEST-4)
  events.log       workflow events, written only by .ai-workflow/bin/task-event (FLOW-6)
  review.md        code review rounds   (security-review.md when triggered)
  report.md        the PR body
```

---

## Knowledge lifecycle

| Kind | Created by | Used by | Pruned by |
|---|---|---|---|
| PRD | the user (`/bootstrap`; agents only propose changes in the PR report) | researcher, architect, plan-reviewer (goals and non-goals as scope criteria) | `/cleanup` only lists contradictions; it never edits |
| Architecture overview | developer: the last plan step before verification and review | everyone (the researcher reads it first) | `/cleanup`: stale path references, over 250 lines |
| ADRs | architect (in a task), `/adr` | researcher, architect, reviewers | `/cleanup`: superseded or deprecated → archive (never deleted) |
| Glossary | `/bootstrap` and `/glossary sync` (from the PRD, stamped with its fingerprint); in a task, the architect lists terms in the spec and the developer adds the new ones in a plan step | everyone, for naming: backlog items, specs, code, tests | `/cleanup`: unused terms, stale code names. `glossary check` (in `/healthcheck`, the session start and every task's verification) flags a PRD changed since the last sync, malformed rows and missing task terms |
| Task log | every task | researcher (HISTORY.md first) | `/cleanup`: finished more than 14 days ago → archive plus a HISTORY.md line |
| Lessons (AGENTS.md "Project rules & lessons learned") | proposed in the PR report, **applied only when you tick them** | all agents | `/cleanup`: duplicates, stale, mechanically enforced, over budget |

The PR report reminds you about `/cleanup` when `.ai-workflow/bin/cleanup-check` reports it is due: 10+ tasks since the last cleanup, AGENTS.md over 300 lines, more than 40 lessons, or 5+ finished tasks not yet archived.

---

## Customizing

- **Models (budget setup):** each agent's `model:` field in `.claude/agents/*.md`, and `"model"` in `.claude/settings.json` for the main session (orchestrator).
  | Role | Model | Why |
  |---|---|---|
  | main session | sonnet | follows the `/task` procedure; its context grows over the whole task |
  | researcher | haiku | reads the most; the architect catches gaps in research |
  | architect | opus | every later stage builds on the plan |
  | plan-reviewer, code-reviewer, developer | sonnet | checked by later stages, tests and you |
  | security-reviewer | opus | runs rarely; a miss is costly |

  For design or open-ended sessions, switch with `/model opus`. To change the main-session default for yourself, set `"model"` in `.claude/settings.local.json` (personal, kept by `/update`). Watch `/metrics`: if "PR merged without your change requests" drops, move the main session back to opus; if the first-pass rates for verification or code review drop, move the developer or code-reviewer up.
- **Loop limits** (plan revisions, fix rounds, review rounds): `.claude/skills/task/SKILL.md`.
- **Deviation policy, test policy, quality rules:** AGENTS.md §3, §4, §6 (in the starter repository; per project, override them in §13).
- **Cleanup thresholds:** the top of `.ai-workflow/bin/cleanup-check`.
- **Safety rules:** `.claude/hooks/guard-*.sh`. These are best-effort pattern matching, a safety net and not a sandbox. Keep the Claude Code permission mode appropriate for your environment.

## Measuring the workflow

`/metrics` (or `.ai-workflow/bin/metrics`) answers "is the workflow getting better or worse?". Three principles (FLOW-7):

1. **Outcomes and rework, not activity.** Lines of code, commits or test counts are not measured; the test budget caps tests on purpose.
2. **Evidence, not self-reports.** Numbers come from the task artifacts (review rounds, verification runs, deviations), `events.log` (timestamps written by `task-event`, FLOW-6), git and GitHub. Agents never rate themselves.
3. **Trends, not single tasks.** Compare periods (`--since`), for example before and after a starter update or a new §13 lesson.

| Group | Metrics |
|---|---|
| Flow (medians) | lead time (start → merged), time to plan, **waiting for your approval**, autonomous build time (excluding blocked time), PR open → merged |
| First-pass rates | plan approved without feedback, ran without getting blocked, verification green on first run, code review passed on first round, **PR merged without your change requests** (the key one) |
| Escaped defects | tasks with `fixes: <earlier-slug>`, reverts on main, blocker/major review findings |
| Size | diff per PR, ACs vs planned tests, deviations, follow-ups |

Each PR report also contains that task's metrics block.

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
| Owner | You (agents never edit it) | You add it with `/backlog add` | Architect; you approve it |

- Each backlog item is checked against the PRD when added (KB-11): `fits <goal/flow step>`, `non-goal`, `breaks-flow`, `outside` or `needs-info`. `/backlog check` re-checks everything after you change the PRD.
- Follow-ups you tick in a PR report become backlog items (AUTO-6).
- `/status` shows active tasks and the top of the backlog; `/board` shows everything as a read-only Kanban page in your browser (FLOW-9). It reads task branches and worktrees too, so tasks in progress are visible from `main`. It works on any screen size and has a filter box. Task files and backlog items open as formatted pages (including files that exist only on a branch). A **Documents** bar opens the PRD, architecture, glossary, ADRs and READMEs of the current checkout the same way, plus any version changed in another worktree or branch, labelled with that branch; each page has a sidebar with all documents and a table of contents, and links between files work. The pages are generated next to the board, outside the repo. To change anything you see there, use the commands, not the files.

## Parallel tasks, dependencies and contracts

Parallel tasks run in separate worktrees, one unfinished task each (GIT-2). You don't create them: `/task` in a busy folder creates one (`.ai-workflow/bin/worktree <type>/<slug>`) and moves the session into it.

**When task 2 must wait for task 1** (FLOW-10): put `depends_on: <slug | B-n>` in the backlog item, or say "after X" in the request. Two gates enforce it:

| Task 2 wants to… | Needs task 1 to be… |
|---|---|
| plan (research, spec, plan) | plan approved: its contracts are frozen |
| implement | merged into main |

Until then task 2 is `waiting`; `/resume` re-checks, and `/board` shows what it waits for. Checked by `.ai-workflow/bin/deps`, and at the prompt by the task-gate hook.

**Contracts** (FLOW-11): task 1's spec lists what others may build on (`### C-n:` with the exact API, event or schema). Task 2 lists what it relies on in `consumes: task-1:C-2`; its fingerprint is pinned before approval. If task 1 changes that contract later, task 2 is blocked and re-planned instead of building on something that no longer exists.

**Footprint** (FLOW-12): each plan names the modules and contracts it changes; `.ai-workflow/bin/overlap` compares that with every other active task and shows overlaps at plan approval, where you decide to sequence them or accept.

**Syncing** (GIT-7): task branches merge main before verification and again before the PR. Backlog IDs and ADR numbers are allocated across all worktrees and branches (`next-id`), so parallel tasks never collide.
