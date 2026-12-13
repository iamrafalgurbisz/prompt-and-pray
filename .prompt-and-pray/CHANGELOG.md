# prompt-and-pray changelog

Versions of the starter itself. `/workflow-update` puts the entries between the installed and the new version in its PR body.
Semver: MAJOR = breaking change to the workflow, the commands contract or file layout (read before updating);
MINOR = new capability; PATCH = fixes and wording.

## 3.1.0 — 2026-12-13
- **Agent minutes are real again** (FLOW-6, workflow [ADR-0008](decisions/0008-agent-minutes-as-the-only-cost-measure.md), starter issue #29). opencode runs subagents in the background: the `subagent` tool returns at once, so 2.3.0–3.0.0 timed only the launch and wrote `secs=0` for every run. The plugin now records each background run when its subagent job ends (`experimental.job.updated`), with the job's own start and end, and attributes it to the task folder the prompt named. A job whose launch the plugin did not see is recorded only if it ran in this checkout. Without the event stream a background run is recorded **untimed**, never as 0.
- **`metrics` warns about completed runs with `secs=0`** ("duration probably not measured"), so the old zero lines are visible instead of silently counting as zero minutes.
- **Security review is decided by what a change does, not by words in file names** (SEC-1, starter issue #24). `sec-check` no longer matches `auth`, `login`, `session`, `token`, … in paths: those words required reviews for restyles and test files, and missed real issues such as a query that returns another company's data. It still requires a review for the plan's flag, dependency manifests and lockfiles, CI/CD, container and infrastructure files, agent configuration and the §12 paths.
  - SEC-1 now names **authorization and data scoping** (which user, organisation or tenant may read or change which data; what a response exposes).
  - The plan template asks four **security questions** (authentication, authorization or data scoping, input from outside a trust boundary, secrets/crypto/permissions), each answered with a reason; the principal engineer checks them.
  - The tech-lead has a new check: a diff that does any of this without the flag is a **major** finding, `Unflagged security-sensitive change`, and the delivery lead then runs the security review in the same round.
  - `/bootstrap` asks which paths always need a review (authentication, the data-access or tenancy layer, API handlers, …) for §12.
- **`suggest` checks the installed base before filing** (KB-12, starter issue #25). The issue footer now gives the installed and upstream versions and whether the starter-managed files are unmodified (named if edited). When the installed starter is behind upstream, or a closed suggestion has the same title, it files nothing and exits 4 with the reasons; `/address-review` shows them to you, and `--file-anyway` files after you confirm.

### Updating
- **Projects with security-sensitive code should list it in §12** (`- Security-sensitive paths: …`). File names no longer trigger a review, so code that enforces access (authentication, data access, tenancy, API handlers) is certain to be reviewed only when listed there; otherwise the plan's security questions and the tech-lead decide.
- **Plans written before 3.1.0 have no security questions.** A task already past plan approval keeps its `security_review` value; the tech-lead's new check still applies at review.
- **`subagent_run` lines with `secs=0` from 2.3.0–3.0.0 stay as they are** (`events.log` is append-only). `metrics` counts them as measured zero and warns per task.
- **Anything that calls `suggest` must handle exit 4** (needs the user's decision). `/address-review` already does.

## 3.0.0 — 2026-12-11
- **The starter is renamed to prompt-and-pray.** Every occurrence of the old name is replaced, including paths: `.ai-workflow/` -> `.prompt-and-pray/`, the plugin `.opencode/plugins/prompt-and-pray.js`, the AGENTS.md markers `PROMPT-AND-PRAY:BEGIN` / `PROMPT-AND-PRAY:END`, the board app id `prompt-and-pray-board`, and all tool, command and test paths.
- **Existing installs must migrate; `/workflow-update` cannot do it.** The old `.ai-workflow/bin/update` cannot follow the path and marker rename (it would insert a second AGENTS block and leave `.ai-workflow/` in place). Use `/migrate-to-v3` (below) instead of re-running `sync` by hand.
- **New `/migrate-to-v3` moves a 2.x project to 3.x in one step** (`.prompt-and-pray/bin/migrate-to-v3`). It is one-shot and runs from a checkout of the renamed starter, because a 2.x project has none of the new files. It refuses a dirty tree, removes `.ai-workflow/`, the `ai-workflow` plugin and the old AGENTS.md block, syncs 3.x, checks the result, commits once and opens the migration PR. The result arrives as a PR; run `opencode reload` or restart opencode after merging it.
- **The GitHub repository name and remote URL are renamed separately** (`gh repo rename` or repository settings); file edits do not change either. Update every project's `.prompt-and-pray/lock` URL after the repository rename.

## 2.3.0 — 2026-12-10
- **Agent minutes replace cost and tokens** (FLOW-6, FLOW-7, workflow [ADR-0008](decisions/0008-agent-minutes-as-the-only-cost-measure.md)). The plugin times every subagent run and writes `secs=` on its `subagent_run` event, so `/metrics` reports **agent minutes per role** — per task and per period — instead of opencode's sessions, steps, tokens and cost. A run whose start the plugin did not see is counted as a run and reported as **untimed**, never as a zero-minute run, with a warning naming the task and the count.
- **`metrics --json` is schema 2** (contract C-1). Every roles map is `{runs, failed, secs, untimed}`; the top-level `cost` block and `costOf` are gone; the text report's "Cost" and "Cost proxies" sections are replaced by "Agent minutes", and each task block shows its total agent minutes and untimed runs.
- **`--no-cost` is no longer an option.** Passing it fails as an unknown option (exit 1 with the usage), like any other unknown flag.
- **The publish payload is schema 2** (contract C-2). Role rows are `{runs, failed, minutes, untimed}`; `tokens` and `cost_usd` are gone, and the allowlist is otherwise unchanged.
- **The board charts agent minutes** (FLOW-9). "Agent minutes per role" replaces the cost chart and the cost block: one bar per role, with runs and untimed runs in its text and a placeholder for an empty or all-untimed period. The subagent-runs chart is unchanged.
- **`healthcheck` requires schema 2** and no `cost` key in `metrics --json`.
- **The starter vendors the `frontend-design` skill** (Apache-2.0, pinned commit in `.opencode/skills/frontend-design/ORIGIN.md`). It is starter-managed, so `/workflow-update` keeps the same skill in every project, and the `software-engineer` loads it (and any other matching skill) before a step. Skills never override AGENTS.md.
- **`sec-check` requires a security review for third-party agent instructions** (SEC-1): `.agents/`, `.claude/` and `skills-lock.json` join `opencode.json` and `.opencode/`.

### Updating
- **The new `.opencode/skills/frontend-design/` folder is starter-managed and read-only.** `/workflow-update` overwrites it; rename a project skill that uses the same ID before updating.
- **Remove `--no-cost` from anything that calls `metrics`.** It is now an unknown option and exits 1. `--no-gh` stays for running without GitHub.
- **Readers of `metrics --json` must read schema 2:** role maps gained `secs` and `untimed`, the top-level `cost` block is gone. The board and publishing shipped in 2.2.0 already do.
- **Consumers of the publish payload lose `tokens` and `cost_usd`,** and role rows carry `minutes` and `untimed` instead.
- **No cost or token figure is read anywhere any more:** tokens, USD and `opencode stats` are out of the workflow ([workflow ADR-0008](decisions/0008-agent-minutes-as-the-only-cost-measure.md) amends [workflow ADR-0006](decisions/0006-measured-metrics-and-publishing.md)), and opencode's database and session content are still never read.
- **Old `events.log` lines stay readable.** A `subagent_run` without `secs` (recorded before this version) still counts as a run, is shown as untimed, and adds no minutes.
- **Plugin-measured minutes need `execute.before` for subagent calls.** If a hook does not fire, the line is simply untimed; `/metrics` shows that instead of a wrong number.

## 2.2.0 — 2026-12-10
- **Metrics measured by tools, not prose** (FLOW-7, [ADR-0006](decisions/0006-measured-metrics-and-publishing.md)). `/metrics` gained per-stage seconds from `## Status history`, blocked and waiting intervals with their reasons, red rework per AC from `red.log`, verification runs and failing scripts from the new `verify.log`, review findings by category, and tokens and cost per period (and per model) from `opencode stats --json`. A document that cannot be parsed becomes a `warnings` entry instead of a silent `0`. Old task folders are read with fallbacks.
- **New `verify` tool** (`.prompt-and-pray/bin/verify <task-dir>`): runs `format --check`, `lint`, `typecheck`, `test`, `build`, `trace-ac` and `glossary check` in order, continues after a failure, writes one line per script to `verify.log` and prints the pass/fail/SKIP table for `progress.md`. Stage 6 uses it; `healthcheck` requires it.
- **The plugin records `subagent_run`** (FLOW-6). The delivery lead no longer records it, and no procedure or command asks for it. The task folder named in a subagent's prompt gets the event; without one, the only non-`done` task of the checkout; with zero or several, nothing (an undercount, never an error). Legacy lines still count.
- **Review findings get a `Category` column** (`correctness | tests | security | design | scope | docs | style | plan-mismatch`) in both review templates and the tech-lead and security-engineer role files. Findings are tallied by the column header, not its position; reviews without it count as `uncategorized`.
- **`metrics --json` is one document** (contract C-1) with `--since`/`--until`, `--task`, `--no-gh` and `--no-cost`; the text report is rendered from it, so the report, the board and publishing cannot disagree. The Markdown report keeps its sections and gains the new ones.
- **Publishing is opt-in** (`metrics --publish [--dry-run]`). The dry run prints the payload and the target; posting happens only after your explicit yes — no other command or event can publish. One issue per project collects one comment per publish, and a repeated payload is not posted twice. The payload is built from an allowlist (contract C-2): aggregated numbers, medians in whole minutes and duration buckets only — no slugs, titles, blocked reasons, PR numbers, branch names, paths, diff sizes, model names or project name. Without `gh`, authentication or a GitHub upstream it prints the comment to post by hand.
- **The board is a local app** ([ADR-0007](decisions/0007-node-for-board-and-metrics.md), FLOW-9). `.prompt-and-pray/bin/board` starts a zero-dependency `node:http` server on `127.0.0.1` (ephemeral port, a running board for the same repository is reused) and serves a browser app: the Kanban board across worktrees and branches, the backlog, the project documents with their variants, and a **Metrics view** with a time range (last 4 or 12 weeks, all time, custom) and hand-written SVG charts. It re-reads the disk every 5 s without a reload, keeping the filter, the open document, the scroll position and the range, and shows when it is disconnected. `--check` verifies every route and property; `--port N` picks a port and never touches the process that holds it. A task card shows the backlog item it came from ("from B-n") again. The 344-line bash board, its static page and `bin/board-md.js` are gone.
- **`node` is required (20 or newer)** for `/metrics`, `/metrics publish` and `/board`. `healthcheck` fails without it or below 20, and it now also runs `board --check` and a `metrics --json` schema check, so a broken install is caught before a task runs into it. Nothing else needs Node: all other tools stay bash.

### Updating
- **Install Node 20 or newer.** Without it `/metrics` and `/board` do not run and `/healthcheck` fails.
- **`board` no longer accepts `--out` or `--watch`,** and it no longer writes a static HTML page. `/board` starts the local app instead; a second start reuses the running one. The generated pages live in `~/.cache/prompt-and-pray/`, never in the repository.
- **Stop recording `subagent_run` yourself.** The plugin does it when a subagent returns; the events recorded before this version stay readable.
- **Review templates changed:** new reviews need the `Category` column and the verdict line; older reviews are counted as `uncategorized` and add a warning rather than an error.
- **`healthcheck` and the command docs now describe the new tools;** `/workflow-update` replaces them, and `.prompt-and-pray/lib/` and `.prompt-and-pray/board/` are new starter files in it.

## 2.1.0 — 2026-12-10
- **Merged tasks are cleaned up locally: new `.prompt-and-pray/bin/prune-merged`.** After you merge a PR, `/task-status`, `/resume` and `/cleanup` run it first: it removes the task's worktree (only when that worktree is clean, never `-f`) and deletes its local branch (always `-d`, never `-D`; a refusal is reported and skipped). The current branch, `main`/`master`, remote branches and stashes are never touched. `--dry-run` prints what it would do; `--quiet` silences it.
- **Three dead events removed (FLOW-6).** `task-event` no longer accepts `research_done`, `merged` and `abandoned`; nothing emitted them. `/metrics` takes merge times from `gh pr view mergedAt`, so its `events.log` case for `merged` is gone too.

## 2.0.0 — 2026-12-08
- **The workflow runs on opencode 2 only** ([ADR-0005](decisions/0005-opencode-only.md)). `.claude/` is replaced by `opencode.json` and `.opencode/`.
- **New agent names:** researcher → `technical-analyst`, architect → `solution-architect`, plan-reviewer → `principal-engineer`, developer → `software-engineer`, code-reviewer → `tech-lead`, security-reviewer → `security-engineer`. The main session is `delivery-lead`.
- **Models:** `openrouter/deepseek/deepseek-v4.1-flash-1017` for delivery-lead, technical-analyst and software-engineer; `claude-agent/sonnet` for the other four.
- **Renamed commands:** `/status` → `/task-status`, `/update` → `/workflow-update` (opencode uses both names).
- **Hooks → plugin.** Same blocks as before, plus a bare `env` command. `/task` and `/resume` are still refused as you type them (the plugin registers them, from `.opencode/procedures/`). `new-task` is refused while preflight fails, and so is a status change to planning or implementing while dependencies are unmet.
- **Implementation needs your approval, checked in code** (AUTO-1): `task-status <task> implementing` is refused without an `approved` event newer than the last `plan_ready`.
- **New `.prompt-and-pray/bin/sec-check`** decides the path-based security-review triggers (SEC-1). List project paths in §12 as ``- Security-sensitive paths: `a/**` ``.
- **ROLE-1 matches the commands:** it names the bookkeeping the delivery lead writes. Its edits outside the knowledge base ask you first (`/bootstrap` will ask for each file it writes).
- **Permissions:** opencode allows what no rule denies or asks about, so unlisted shell commands no longer prompt.
- **Metrics** count runs on Claude instead of opus runs. Earlier tasks recorded the old role names and show 0.
- **Updating a 1.x project:** run `.prompt-and-pray/bin/update` in a terminal. It deletes the old `.claude/` agents, skills and hooks. Delete `.claude/settings.json` (and `settings.local.json`) yourself.

## 1.14.0 — 2026-12-07
- **Read project documents on `/board`.** A Documents bar opens the PRD, architecture, glossary, task history, ADRs and READMEs as formatted pages, including versions changed in other worktrees and branches. Every page has a sidebar with all documents and a table of contents, and relative links between files open formatted pages too.
- **Task cards link every task file,** adding research, plan review, progress, review and security review.

## 1.13.0 — 2026-12-07
- **Tasks record timestamps, not only dates.** `created:`, `approved_at:` and the status history hold date, time and UTC offset. Folder names keep the date only. Existing tasks are not rewritten.
  - **New `.prompt-and-pray/bin/task-status <task> <status>`** changes the status and writes the history line (FLOW-5), so no timestamp is typed by the model.
- **The cleanup reminder can be cleared (#16).** `cleanup-check` counts only tasks finished more than 14 days ago, and `/cleanup` takes that list from `cleanup-check --archivable`.
- **Workflow ADRs moved to `.prompt-and-pray/decisions/` (#18).** Seeded into `docs/decisions/`, they were missing from the project's index and could reuse a project's ADR number. Your existing copies of 0002–0004 stay and can be left as they are.
- **New rule SAFE-6 (#17):** never stop a process you did not start; use another port or database, or report the check as not run.
- **`trace-ac` fails on a missing `red.log`** for tasks created from now on, instead of skipping the check.
- **`docs/tasks/.gitignore`** now keeps every `*.log` there, including logs added later.

## 1.12.1 — 2026-12-07
- **Task logs are committed (FLOW-6, TEST-4, #14).** The seed `.gitignore` has `*.log`, which also ignored every task's `events.log` and `red.log`. They stayed on one machine and were lost with their worktree.
  - **New `docs/tasks/.gitignore`** (starter-managed) re-includes both logs, so existing projects get the fix from `/update`.
  - **`healthcheck` fails** when git still ignores a task log, for example when the project ignores all of `docs/`.
  - **`/task`, `/address-review` and the developer** now commit the whole task folder, so the last events are not left behind.
  - **Old logs:** those in the folder where you run `/update` go into its PR. Other worktrees keep ignoring theirs until main is merged into them; then commit them before removing the worktree. Logs of already removed worktrees are lost.

## 1.12.0 — 2026-12-07
- **Two tiers for tasks (FLOW-3).** `/task` chooses `tier: small` or `tier: standard` at intake, and records it in `task.md` and in the `started` event.
  - **small** (for one module, no new or changed contract, no new dependency, no migration, no SEC-1 trigger, no `depends_on`/`consumes`, at most 3 ACs): research and plan review are skipped; the architect writes one short spec and plan. Checkpoint 1, verification, code review, security review when triggered, and the PR are unchanged.
  - **standard:** the full pipeline, as before.
  - **Escalation:** a small task that stops fitting becomes standard before checkpoint 1 (`escalated` event). A task is never downgraded.
  - Models are unchanged. `new-task --tier` defaults to `standard`.
- **Cost proxies in metrics.** `subagent_run` events (FLOW-6, one per subagent that returns, note `role=<agent>`) count the runs per task. `/metrics` shows the median runs per task, the opus runs (read from each agent's `model:`), the runs per tier, and the number of escalations. There are no token counts: a session's token use is not recorded by the workflow. Tasks made before this version show `–`.

## 1.11.0 — 2026-12-07
- **`/update` is one script, no analysis.** The skill now runs a single command, `.prompt-and-pray/bin/update`, and passes on its result. Before, the agent drove eight steps by hand and tended to read, check and explain the changes. The script checks for a clean tree, pulls main, creates the branch, syncs, checks the changed shell scripts and JSON for syntax errors, commits, pushes and opens the PR. The PR body lists the changelog entries since the installed version and the sync report.
  - When nothing changed, it removes the branch again and says the project is already on the latest starter.
  - `scripts/check` is no longer run during the update; CI runs it on the PR.
  - **The first update to 1.11.0 still runs the old skill,** because skills load at session start. Updates after that use the new one.
- **Test first is checked, not trusted (TEST-4).** Before, the red evidence was whatever the developer wrote in `progress.md`. In one task a developer wrote the page before its test, and once logged a failure it had never seen. Nothing caught it until code review.
  - **New `.prompt-and-pray/bin/red <task-dir> AC-n <test files>`** runs the test before the implementation and appends the real output to the task's `red.log`. It refuses when files other than the tests have changed, and when the test passes or is not run (SKIP).
  - **Exceptions:** a stub the test needs to load goes in with `--stub` and its size is recorded. A test that cannot fail first is recorded with `--no-red "<reason>"`, and trace-ac lists it for the report.
  - **`trace-ac` checks it:** it shows a red column and fails when an AC has no red entry. Tasks created before 1.11.0 have no `red.log` and are not checked.
  - **Hooks:** `guard-files` and `guard-bash` stop agents writing `red.log` and `events.log` by hand.
  - **The code-reviewer now reads `red.log`:** a failure for the expected reason, stubs that are only stubs, `no-red` reasons that hold.
- **Suggestions from projects to the starter (KB-12, ADR-0004).**
  - **In the PR report:** a new section, "Proposed starter changes", lists gaps in the workflow itself.
  - **Filing:** `/address-review` files the ticked ones with the new `.prompt-and-pray/bin/suggest` as `suggestion` issues on the starter repository. The issue footer gives the project name and version, and a duplicate title becomes a comment on the existing issue. You can also ask for a suggestion directly.
  - **Reading them:** in the starter repository, ask Claude to read them (`gh issue list --label suggestion`).
  - **Privacy:** suggestions are written in general terms, with no project code, data or secrets.

## 1.10.0 — 2026-12-06
- **Budget model setup:** the researcher now runs on haiku (was sonnet), and the plan-reviewer and code-reviewer on sonnet (were opus). The architect and security-reviewer stay on opus, and the developer on sonnet. The main session now defaults to sonnet (`"model"` in `.claude/settings.json`).
  - Switch to `/model opus` for design or open-ended sessions. To keep a different default for yourself, set `"model"` in `.claude/settings.local.json`; `/update` overwrites the one in `settings.json`.
  - Watch `/metrics` after the change; the README (Models) lists which metric points to which role.
- **Better `/board`:**
  - **New layout:** status-coloured columns and cards, a sticky header with a filter box (kept across live refreshes), and empty columns that shrink so all seven fit on a laptop screen.
  - **Responsive:** columns scroll sideways on tablets and stack on phones.
  - **Formatted documents:** the links to task, spec, plan, report and backlog items open as formatted pages instead of raw Markdown, with front matter shown as a key/value block. Tasks that exist only on a branch get these links too.
  - **How:** a small dependency-free renderer (`.prompt-and-pray/bin/board-md.js`) writes the pages next to the board, outside the repo. Raw HTML in Markdown is escaped, never rendered.
  - **Fix:** a relative `--out` path produced broken links.

## 1.9.0 — 2026-12-06
- **A task is `done` when its PR opens**, not after the merge. `/task` sets `status: done` together with `pr:` in the PR itself, so merging is the last step and no `/cleanup` run is needed to close a task. The `in-review` status is gone from the flow (old tasks that still have it keep working).
- "Done but not merged" is derived from git, not from a status. A done task whose `task.md` is not on main yet is shown under **In review** on `/board`, listed by `tasks --active`, still checked by `overlap`, and offered `/address-review` by `/status` and `/resume`. The shared check is `aw_merged` in `lib-tasks.sh`, which `deps` now uses too.
- `/cleanup` archives a task once its PR is merged (T1). Seeing `status: done` alone is no longer enough.

## 1.8.0 — 2026-12-06
- **Tools are found in agents' shells** (new rule CMD-5): agents and CI run non-interactive shells that never read `~/.bashrc`, so tools installed through nvm (and similar) were missing: `pnpm: command not found` in research and in the first `scripts/check`. New starter-managed `scripts/lib/toolchain.sh` loads nvm (honouring `.nvmrc`), fnm, volta, pnpm home, mise, asdf, pyenv, cargo and `~/.local/bin` when the shell did not.
  - Every `scripts/*` sources it; the session-start hook writes the same PATH to `CLAUDE_ENV_FILE`, so agents' own commands (e.g. in research) find the tools too.
  - `/bootstrap` keeps the line in the scripts it writes and verifies `scripts/check` in a clean environment (`env -i … bash --noprofile --norc`).
  - `/healthcheck` warns about scripts that do not source it.
- Projects updating from 1.7.0: `scripts/check` is updated automatically, but your own `scripts/*` are not (they are project-owned). Add `. scripts/lib/toolchain.sh` after the `cd "$(dirname "$0")/.."` line in each; healthcheck lists the ones missing it.

## 1.7.0 — 2026-12-06
- **Worktrees are automatic** (GIT-2): you no longer run `.prompt-and-pray/bin/worktree` yourself or open a new session. When `/task` starts in a busy folder (another task's unfinished branch, or uncommitted changes), it creates the worktree `../<repo>--<slug>` on branch `<type>/<slug>` and moves the session into it (Claude Code's `EnterWorktree`). The other task and your uncommitted changes stay untouched.
- The task-gate hook no longer blocks `/task` in a busy folder; it adds a GIT-2 note to Claude's context instead. `/task` also stops asking what to do with uncommitted changes.
- If the Claude Code version has no `EnterWorktree`, `/task` creates the worktree and tells you to open Claude Code there (the old behaviour, minus typing the script).

## 1.6.0 — 2026-12-06
- **Glossary kept current everywhere, not only in `/task`** (KB-7, CODE-6):
  - New `.prompt-and-pray/bin/glossary`: `check` (row format, duplicates, PRD changed since the last sync, terms used nowhere, code names that no longer exist, implemented tasks whose spec terms never reached the glossary), `check <task>` (every term in the spec's *Domain terms* is in the glossary), `terms`, `stamp` (records the PRD fingerprint).
  - New **`/glossary`** skill: `sync` after a PRD change, `check`, `add`.
  - `/bootstrap` seeds the glossary from the PRD; `/backlog add` names items with glossary terms and notes new ones; `/backlog check` runs the glossary sync when the PRD changed; `/cleanup` uses the check's findings (G1–G4).
  - In `/task`: the researcher, architect, developer and both reviewers read the glossary; specs list domain terms in a checkable format (`- Term` / `- Term (new) — definition`); new terms get a plan step; verification runs `glossary check <task>`, which is part of the Definition of Done (DOD-1).
  - `/healthcheck` reports every glossary finding under KB-7; the session start reminds you when the glossary needs attention.
- Projects updating from 1.5.0: the glossary has no PRD sync marker yet, so healthcheck warns once. Run `/glossary sync`.

## 1.5.0 — 2026-12-06
- **Task dependencies** (FLOW-10): `depends_on` in backlog items and tasks; planning waits for the dependency's approved plan, implementation for its merge. New status `waiting`; enforced by `.prompt-and-pray/bin/deps` and the task-gate hook (`/task B-n`, `/resume`).
- **Contracts** (FLOW-11): specs declare "Contracts provided" (`C-n`, exact definitions, frozen at approval); consumers list `consumes` with pinned fingerprints; a changed contract blocks the consumer.
- **Footprint & overlap** (FLOW-12): plans declare modules and contracts they change; `.prompt-and-pray/bin/overlap` reports overlaps with other active tasks at plan approval.
- **Parallel safety:** one task per worktree (GIT-2, enforced by the hook); task branches merge main before verification and the PR, with a developer sync mode for conflicts (GIT-7); `/bootstrap` offers "require branches up to date"; backlog and ADR numbers are allocated across all worktrees and branches (`.prompt-and-pray/bin/next-id`).
- Shared task discovery (`.prompt-and-pray/bin/lib-tasks.sh`) used by the board, deps, overlap and next-id.

## 1.4.0 — 2026-12-06
- **Repo-only task tracking** (FLOW-8, [ADR-0003](../docs/decisions/0003-repo-only-task-tracking.md)): GitHub issues are no longer used. Work not started yet is a backlog item in `docs/backlog/B-NNN-<slug>.md` (one file per item), managed with `/backlog` and `.prompt-and-pray/bin/backlog`. `/task B-n` starts an item and removes its file.
- Backlog items are checked against the PRD when added (KB-11); `/backlog check` re-checks them after PRD changes.
- Follow-ups are checkboxes in the report; ticked ones become backlog items (AUTO-6) via `/address-review`, or `/cleanup` after merge.
- `/status` shows the top of the backlog.
- **`/board`** (FLOW-9): read-only local HTML board of the backlog and all tasks across worktrees and branches, with a live mode (`--watch`). No dependencies beyond bash and git; the page is written outside the repo.
- Fixed: titles containing `&`, `|` or `\` were corrupted by `new-task` and `backlog new`.
- Removed: `/task #N`, the issue template, `Closes #N` / `Refs #N`.

## 1.3.0 — 2026-12-06
- **Workflow metrics** (FLOW-7): `/metrics` and `.prompt-and-pray/bin/metrics` derive flow times, first-pass rates, rework, escaped defects and size from artifacts, `events.log`, git and GitHub. No self-reported numbers. Every PR report includes the task's metrics.
- **Events** (FLOW-6): `.prompt-and-pray/bin/task-event` appends timestamped events to `<task>/events.log`. The orchestrator records them at each checkpoint, phase, block and PR. `new-task` records `started`.
- `task.md` gets `fixes:` (the earlier task whose defect this one fixes) to count escaped defects.

## 1.2.0 — 2026-12-06
- **One rulebook:** every workflow rule lives in AGENTS.md with a stable ID (ROLE, FLOW, AUTO, TEST, SEC, GIT, CODE, KB, DOD, CMD, SAFE, COMM) and an enforcement tag. Agents and skills declare which rules they implement and define no rules of their own. §13 overrides name the rule they override.
- **`/task` hard gate:** a `UserPromptSubmit` hook (`task-gate.sh`) blocks `/task` while `.prompt-and-pray/bin/preflight` fails.
- **`/healthcheck`** plus `.prompt-and-pray/bin/healthcheck`: a read-only check of tools, starter installation (checksums of managed files), rulebook consistency (unique IDs, no dangling references), PRD and stack readiness, the commands contract, hooks (with smoke tests), permissions, the knowledge base, tasks and CI.
- `sync` writes `.prompt-and-pray/checksums` so healthcheck can detect local edits to starter files.

## 1.1.0 — 2026-12-06
- **PRD required:** `docs/PRD.md` is written with the user in `/bootstrap`, together with the stack. `/task` refuses to start without it (`.prompt-and-pray/bin/preflight`). Agents read the PRD on every task, the plan has a "PRD alignment" section, unflagged non-goals are blockers, and agents only *propose* PRD changes.
- **PRD user flows (required):** a "User flows" section (`F-n`, steps joined by →) is checked by preflight. Specs name the flow steps they implement; plan review blocks changes that silently break a flow.
- **docs/architecture.md:** starts empty. The architect adds an "Update docs/architecture.md" step as the last implementation step on structural changes; the developer writes it before verification and review; the code-reviewer checks it against the diff; `/cleanup` removes stale references.
- **`/update` is forced:** starter files and the PROMPT-AND-PRAY block are always overwritten with upstream. Removed: preview/dry-run, changelog comparison, 3-way merge, `.local` backups and conflict handling.

## 1.0.1 — 2026-12-06
- Fix: remove `Write(...)` ask rules from `.claude/settings.json`; they never match (the `Edit(...)` rules cover all file edits).

## 1.0.0 — 2026-12-06
- Initial release: orchestrator + 6 subagents, BDD with test budget and `trace-ac`, two checkpoints,
  guard hooks, commands contract with `/bootstrap`, ADR/glossary/lessons/`/cleanup`, `/update` with managed block in AGENTS.md.
