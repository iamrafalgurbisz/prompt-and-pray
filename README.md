# prompt-and-pray

An **agent-driven development workflow for [opencode](https://opencode.ai)**: a single rulebook, seven specialised agents, slash commands and gate-checking tools that turn "let the agent write the code" into a process with two human checkpoints, a capped test budget and a knowledge base that is kept current. Stack-agnostic — install it into a project once and pull newer versions with `/workflow-update`.

- **Workflow guide** (for humans): [`.prompt-and-pray/README.md`](.prompt-and-pray/README.md)
- **Agent rules** (the rulebook): [`AGENTS.md`](AGENTS.md) — §1–§11 are what projects receive; §12–§13 are the project template
- **What belongs to the starter and how updates treat it**: [`.prompt-and-pray/manifest`](.prompt-and-pray/manifest)
- **Version and release notes**: [`.prompt-and-pray/VERSION`](.prompt-and-pray/VERSION), [`.prompt-and-pray/CHANGELOG.md`](.prompt-and-pray/CHANGELOG.md)

## What you get out of the box

| Piece | What it does |
|---|---|
| **One rulebook** — `AGENTS.md` | Every rule of the workflow lives here and only here, with an ID (`GIT-1`, `TEST-4`, `KB-2`, …) and a tag for what enforces it: ⚙ plugin, 🔒 permission, 🧪 script, 📋 procedure, 👁 review. Commands, agents and tools implement rules and refer to them by ID; none may define one. On conflict, the rulebook wins. |
| **7 agents** | A `delivery-lead` for the main session that delegates and never codes, plus six specialists it hands each stage to: researcher, architect, plan reviewer, implementer, code reviewer, security reviewer. |
| **15 slash commands** | `/task`, `/bootstrap`, `/approve`, `/address-review`, `/resume`, `/board`, `/metrics`, `/backlog`, `/glossary`, `/adr`, `/cleanup`, `/healthcheck`, `/task-status`, `/workflow-update`, `/migrate-to-v3`. |
| **25 gate tools** in `.prompt-and-pray/bin` | The ritual is checked, not trusted: `preflight`, `healthcheck`, `red`, `trace-ac`, `verify`, `sec-check`, `deps`, `overlap`, `metrics`, `board`, `worktree`, `sync`, `update` and the rest — plain bash, no Node except where listed below. |
| **A guard plugin** | Blocks commits and pushes to `main`, force pushes, `--no-verify`, `gh pr merge`, `sudo`, destructive `rm`, and reads of secret files. It also records every subagent run and times it, which is where agent minutes come from. |
| **A managed skill** | [`frontend-design`](.opencode/skills/frontend-design/SKILL.md), vendored from [Anthropic's skills](https://github.com/anthropics/skills) under Apache-2.0 at a pinned commit, loaded by the software engineer for UI work. Skills never override `AGENTS.md`. |
| **A local board** | `/board` serves a read-only Kanban of the backlog, every task across worktrees and branches, the project documents with their variants, and the metrics, on `127.0.0.1`. |
| **Metrics from evidence** | `/metrics` reports flow times, rework, first-pass rates and **agent minutes per role**, built only from tool-written logs, git and GitHub — never from an agent's self-assessment. |
| **A knowledge base** | `docs/PRD.md` (yours, required), `architecture.md`, ADRs, a domain glossary and the task log, each with a command that keeps it honest. |

## How a task runs

```
 you: /task <description | B-n>
   │
   ▼
 delivery-lead (main session; delegates, never codes)
   ├─► technical-analyst ────► research.md
   ├─► solution-architect ───► spec.md (Given/When/Then AC-n) + plan.md (test budget, phases, risks)
   ├─► principal-engineer ───► plan-review.md
   │
   ⛔ CHECKPOINT 1 — you approve the plan (/approve) or give feedback
   │
   ├─► software-engineer × phase ─► test-first commits (red → green per AC)
   ├─► verification ───────────────► scripts/check + trace-ac
   ├─► tech-lead (+ security-engineer when SEC-1 triggers) ─► review.md
   └─► PR with report.md
   │
   ⛔ CHECKPOINT 2 — you review the PR, /address-review, you merge
```

Between the checkpoints the agents ask you nothing. Small decisions are logged; anything touching scope, acceptance criteria, tests, the public API, dependencies or architecture stops the work and returns as a revised plan. A task that fits the **small tier** (one module, at most 3 ACs, no new contract, dependency or migration) skips research and plan review; it is never downgraded.

The tests stay under control because the plan's test list is a **budget**: one test per AC by default, each tagged `[<task-slug>:AC-n]`, checked mechanically by `trace-ac`, with a real red run recorded by `red` before the implementation exists.

## Inside the box

**Agents** (`.opencode/agents/`) — `delivery-lead`, `technical-analyst`, `solution-architect`, `principal-engineer`, `software-engineer`, `tech-lead`, `security-engineer`. Each runs one stage in a fresh context and communicates through files in the task folder.

**Commands** (`.opencode/commands/`, plus `/task` and `/resume` registered by the plugin from `.opencode/procedures/`) — `/bootstrap` and `/cleanup` for one-off setup and housekeeping; `/backlog`, `/glossary`, `/adr` for the knowledge base; `/board`, `/metrics`, `/task-status` to see what is going on; `/approve`, `/address-review`, `/resume` to move work along; `/workflow-update` to pull a newer starter version into the project.

**Tools** (`.prompt-and-pray/bin/`) — `preflight` and `healthcheck` check the setup against the rules; `new-task`, `task-status`, `task-event` keep the task log honest; `red`, `trace-ac`, `verify` enforce test-first and traceability; `sec-check`, `deps`, `overlap` gate security-sensitive diffs, cross-task contracts and footprint collisions; `metrics` and `board` report; `worktree`, `sync`, `update`, `migrate-to-v3`, `suggest` do the plumbing.

**Skills** (`.opencode/skills/<id>/SKILL.md`) — project instructions an agent loads only when the work matches. The starter manages one (`frontend-design`); a project may add its own, and an explicit `skills` entry in `opencode.json` outranks the folder. A skill can guide how work is done, never what the workflow is.

## Install into a project

Requirements: opencode 2, `git`, `jq` (for `/workflow-update`), `gh` authenticated (for PRs), and **Node 20+** for `/metrics`, `/metrics publish` and `/board` — everything else is bash.

```bash
git clone <this-repo-url> /tmp/prompt-and-pray
/tmp/prompt-and-pray/.prompt-and-pray/bin/sync --url <this-repo-url> --target <path-to-project>
cd <path-to-project> && git switch -c chore/prompt-and-pray && git add -A && git commit -m "chore: install prompt-and-pray"
```

Then start `opencode` and run `/bootstrap <stack>`. It writes the required `docs/PRD.md` with you, implements the `scripts/*` commands contract for your stack, fills §12 of `AGENTS.md`, sets up CI and opens a PR. `/task` refuses to start until that PR is merged (`.prompt-and-pray/bin/preflight`).

## Update a project

In the project: `/workflow-update`. The URL and ref come from `.prompt-and-pray/lock`. The starter part — the `PROMPT-AND-PRAY` block of `AGENTS.md` and every `managed` file — is **always overwritten** with upstream, with no preview; project files are never touched. The result arrives as a PR.

## Developing the starter

This repository contains `.prompt-and-pray/IS_UPSTREAM`, so the read-only guard is off here and `sync` refuses to run. To release a change:

1. Edit the files, keeping `.prompt-and-pray/manifest` in sync when you add, rename or remove starter files.
2. Bump `.prompt-and-pray/VERSION` (semver: MAJOR = breaking change to the workflow, the commands contract or the file layout) and add a `CHANGELOG.md` entry.
3. Commit and push to `main`, or tag the release and let projects use `--ref <tag>`.

This README is not part of the starter and is never copied into projects.

## Licence

MIT — see [LICENSE](LICENSE). The vendored skill in `.opencode/skills/frontend-design` is
Anthropic's, under Apache-2.0, with its own `LICENSE.txt` and `ORIGIN.md` alongside it.
