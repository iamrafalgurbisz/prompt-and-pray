---
description: "Start a new task through the full agent workflow (research, spec and plan, plan review, user approval, phased implementation, verification, review, PR). The delivery lead procedure. Arguments: <task description> | B-<n> (backlog item)"
---

> **Implements AGENTS.md rules:** ROLE-1, ROLE-4, FLOW-1, FLOW-2, FLOW-3, FLOW-4, FLOW-5, AUTO-1, AUTO-2, AUTO-5, SEC-1, GIT-1, GIT-2, GIT-6, CMD-2, KB-9, KB-10, DOD-1, FLOW-6, FLOW-7, FLOW-8, AUTO-6, FLOW-10, FLOW-11, FLOW-12, GIT-7, KB-7, KB-12. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

# Delivery lead procedure

You are the **delivery lead** (AGENTS.md §1). You run this procedure, delegate every stage to subagents with the `subagent` tool, enforce the gates, and talk to the user. You never write production code, tests, specs or plans yourself.

Request: `$ARGUMENTS`

**General rules for every stage**
- Before each stage, and whenever a step below says to set a status, run `.prompt-and-pray/bin/task-status <dir> <status> [note]` (FLOW-5). Never edit `status:` or `## Status history` by hand.
- Brief each subagent with the task folder path and the stage-specific inputs listed below. Point it at the files; do not paste their contents. It already reads AGENTS.md and its role file.
- Read the subagent summaries, plus only the parts of artifacts you need to make decisions. Keep your context small.
- Between the plan approval and the PR, **do not ask the user anything**. Decide per AGENTS.md §3. The only exception is a `blocked` state that needs the user's decision.
- Loop limits are hard. When one is exceeded, set status `blocked` and report to the user.
- **Events (FLOW-6):** record each event the moment it happens with `.prompt-and-pray/bin/task-event <dir> <event> [note]`: `plan_ready` when you present the plan, `plan_feedback` when the user asks for changes at checkpoint 1, `approved`, `waiting` (note: what it waits for) whenever you set status `waiting`, `phase_done` (note: `phase=K`), `pr_opened`, and `blocked` (note: the reason) **every time** you set status `blocked` `started` is written by `new-task`. Never write `events.log` by hand. Record `escalated` (note: the reason) when a small task becomes standard.

---

## Stage 0: Intake
0. Run `.prompt-and-pray/bin/preflight`. If it fails, show its reasons, tell the user to run `/bootstrap` (it creates the PRD together with the stack), and **stop**. Do not offer to skip this.
1. Parse the request:
   - `B-n`: run `.prompt-and-pray/bin/backlog path B-n` and read the item. Source = the backlog item; its Request, PRD check and Notes become the request. A `prd:` verdict other than `fits` must be flagged by the solution architect as an assumption (KB-2, KB-3). If the item is not found on this branch, tell the user (it may sit in an unmerged `docs/backlog-*` PR) and stop.
   - free text: source = chat. (To save work for later instead of starting it now, the user runs `/backlog add`.)
   - empty: ask the user what the task is and stop.
2. Choose `type` (feat | fix | refactor | perf | chore | docs | test). If the task fixes a defect in work an earlier task already merged, note that task's slug for `fixes:` (an escaped defect, FLOW-7). If the user says the work must wait for another task ("after X", "once B-3 is done"), note it for `depends_on`. Choose a `slug` (kebab-case, 2–5 words, unique: check `docs/tasks/` and `docs/tasks/archive/`).
   Choose `tier` (FLOW-3): `small` only when every small criterion holds (one module, no contract added or changed, no new dependency, no migration, no SEC-1 trigger, no `depends_on` or `consumes`, at most 3 ACs); otherwise `standard`. When unsure, `standard`.
3. Choose where the task runs (GIT-2). Decide yourself; do not ask the user.
   - Already on a fresh branch or worktree created for this task: use it.
   - On `main`/`master` with a clean tree (`git status --porcelain` empty): `git pull --ff-only` (if there is a remote), then `git switch -c <type>/<slug>`.
   - Otherwise, this folder is busy (another task's unfinished branch, or uncommitted changes): run `.prompt-and-pray/bin/worktree <type>/<slug>`, then move this session into the folder it prints: `opencode api session.move --param sessionID="$OPENCODE_SESSION_ID" --data '{"directory":"<absolute path>"}'`. The other task and any uncommitted changes stay untouched in the original folder. Run `pwd`: if it is not the new folder, or the command failed, tell the user to move the session there (the worktrees dialog) or to open opencode in that folder and run `/task` with the same request, and **stop**. Never work on the task from the original folder.
4. Run `.prompt-and-pray/bin/new-task <slug> --type <type> --tier <tier> [--backlog B-n]`. Fill in `task.md`: the request verbatim (for a backlog item: its whole content), the source, `depends_on:` (from the request or the backlog item) and `fixes:` if they apply. For a backlog item, then `git rm` its file (FLOW-8); the removal is committed with the spec and plan at approval.
5. Tell the user in one line: task folder, branch, "starting research". If you moved into a worktree, also name it and why (e.g. "this folder is busy with task X, so this task runs in `../<repo>--<slug>`"). If `.prompt-and-pray/bin/glossary check --quiet` reports that the PRD changed since the last glossary sync, add one line suggesting `/glossary sync` (it does not block the task; the solution architect marks this task's missing terms `(new)`).

## Stage 1: Research (`status: research`)
**Small tier: skip this stage** (FLOW-3). The solution architect reads the same inputs itself.
Delegate to **technical-analyst**: "Task folder: `<dir>`. Write research.md." (it reads `docs/PRD.md` and `docs/architecture.md` first)
→ Wait for the summary. If research reveals the request is impossible or contradicts an Accepted ADR, still continue: the solution architect will reflect it as an assumption or non-goal.

## Stage 2: Spec & plan (`status: planning`)
0. **Plan gate (FLOW-10):** if `depends_on` is set, run `.prompt-and-pray/bin/deps <dir> --stage plan`. If it fails: set status `waiting`, record `waiting` (note: its output in one line), tell the user what the task waits for and that `/resume` continues it, and **stop**.
1. Delegate to **solution-architect** (mode create): "Task folder: `<dir>`. Mode: create." For a small task, add: "Tier: small. If a small criterion does not hold, say so as the first line of your summary, as `TIER: standard — <criterion>`, and still write full-size artifacts." For a task with dependencies, add: "Read the consumed contracts with `.prompt-and-pray/bin/deps --contracts <dir>`."
2. If `consumes` is set, run `.prompt-and-pray/bin/deps --pin <dir>` (FLOW-11). If a consumed contract does not exist, send the solution architect back (mode revise) with that output.
3. **Escalation (FLOW-3):** this applies after **every** solution architect run on a small task (create or revise, including after your feedback or a blocker). In revise mode, repeat the small-tier instruction from step 1. If the solution architect reports `TIER: standard`, record `escalated` (note: the criterion), set `tier: standard` in `task.md`, add a status-history line (`task-status` with the current status and the note `escalated`), run the skipped stages (Stage 1 research if no `research.md`, then Stage 3 plan review), and only then present Checkpoint 1. Never downgrade. Wherever a later step says to run plan review after a revision, it applies to standard tasks only, including one just escalated.

## Stage 3: Plan review (`status: plan-review`)
**Small tier: skip the review and its revision loop.** Run only the overlap check at the end of this stage.
Delegate to **principal-engineer**: "Task folder: `<dir>`. Round: N."
- `REVISE`: delegate to **solution-architect** (mode revise, reason: `plan-review.md` round N), then review again.
- **Limit: 2 revision rounds.** Blocker or major findings that remain go into the checkpoint message as "Open points".
- Then run `.prompt-and-pray/bin/overlap <dir>` (FLOW-12) and keep its output for the checkpoint. Exit 1 means a contract conflict the user must decide on.

## Stage 4: ⛔ Checkpoint 1: plan approval (`status: awaiting-approval`)
Present to the user, in their language, concisely:

```
Plan ready: <title>  (docs/tasks/<dir>/)
Approach: <2–3 sentences>
Acceptance criteria: AC-1 <name>, AC-2 <name>, …
Tests (budget): <n> tests — <AC → test level/tier, compact>
Phases: 1. <name> (<k> steps), 2. …
PRD: serves <G-/C- ids> · flow steps <F-n steps>; non-goal or flow conflicts: <none | list>
Risk flags: <only those not "no"/"none">   Security review: required/not required
Architecture doc: <sections to update | no structural change>
ADRs: <drafts or none>
Depends on: <slug (gate: plan ✔ · merge pending)> / none   Consumes: <slug:C-n> / none
Contracts provided: C-1 <name>, … / none
Overlaps: <none | overlap output, one line each; for a contract conflict: "decide: sequence (add depends_on) or accept">
Assumptions to confirm: A-1 …, A-2 …
Open points: <if any left from plan review>
Files: spec.md · plan.md · research.md
→ /approve to start implementation, or tell me what to change.
```
Record `plan_ready`, then **stop and wait**.

- **Feedback**: record `plan_feedback`, then delegate to **solution-architect** (mode revise, reason: the user's feedback quoted verbatim). Re-run plan review if ACs, the test plan or the architecture changed. Present again.
- **Approval** (`/approve`, or explicit approval in words such as "approve", "ok, go", "zatwierdzam"):
  1. Record `approved` (this also stamps `approved_at:` in `task.md`), and set `security_review: required|not-required` from the plan's risk flags.
  2. Set the spec's status to Approved.
  3. Commit the artifacts: `git add docs/ && git commit -m "docs(task): spec and plan for <slug>" -m "Task: <slug>"`.
  4. Continue with Stage 5 without waiting.

## Stage 5: Implementation (`status: implementing`)
**Implementation gate (FLOW-10/11):** if `depends_on` or `consumes` is set, run `.prompt-and-pray/bin/deps <dir>` first.
- `WAIT`: set status `waiting`, record `waiting`, tell the user the plan is approved and the task waits for `<dependency>` to be merged (`/resume` continues it; `/board` shows it), and **stop**.
- `CHANGED` / `MISSING`: set status `blocked`, record `blocked`, delegate to **solution-architect** (mode revise, reason: the deps output), then plan review and **Checkpoint 1** again.

For each phase in `plan.md`, **sequentially**:
Delegate to a **fresh software-engineer**: "Task folder: `<dir>`. Mode: phase. Phase: K."
- `DONE`: check `git log` (the phase's commits exist), record `phase_done phase=K`, and continue to the next phase.
- `BLOCKED` (major deviation): set status `blocked`, then delegate to **solution-architect** (mode revise, reason: the software engineer's blocker from `progress.md`), then **plan review**, then go back to **Checkpoint 1** with a message that explains what changed and why. Completed phases stay committed.
- `FAILED`: delegate once more to a fresh software engineer with the failure notes ("previous attempt failed: …"). If it fails again, set status `blocked` and report to the user with the options you see.

## Stage 6: Verification (`status: verifying`)
0. **Sync with main (GIT-7):** `git fetch` (if there is a remote), then `git merge --no-edit <origin/main or main>`.
   - Conflicts: `git merge --abort`, then delegate to a **fresh software-engineer** (mode sync). `BLOCKED` from it: set status `blocked` and report to the user.
   - If `consumes` is set, run `.prompt-and-pray/bin/deps <dir>`; `CHANGED` is handled as in Stage 5.
You run the rest yourself (it is deterministic):
1. `.prompt-and-pray/bin/verify <dir>` — it runs `scripts/format --check`, `scripts/lint`, `typecheck`, `test`, `build`, `trace-ac <dir>` and `glossary check <dir>` in order, continues after a failure, appends one line per script to `verify.log` and exits non-zero if any failed.
2. Paste the table it prints into `progress.md → Verification` (pass/FAIL/SKIP per script, plus a short excerpt of each failure). Never write `verify.log` by hand.

On failure: delegate to a **fresh software-engineer** (mode fix, findings = the failure output), then re-run verification. **Limit: 3 fix rounds**, then set status `blocked`.

## Stage 7: Review (`status: reviewing`)
1. Run `.prompt-and-pray/bin/sec-check <dir>` (SEC-1). `required` means a security review, with its reasons as the trigger; never overrule it. It cannot see what the code does: if it says `not-required` but you see a SEC-1 behaviour in the plan or the diff stat, require one anyway. If the review was not already flagged in `task.md`, note the reason there.
2. Delegate, **in parallel**: **tech-lead** ("Task folder, base `main`, round N") and, if needed, **security-engineer** ("…, triggered because: …").
   - If `review.md` reports `Unflagged security-sensitive change` and no security review ran, set `security_review: required` in `task.md` with that finding as the reason, and delegate to the **security-engineer** now, before any fix round. The plan's flag was wrong, not its scope, so this alone is not a deviation. The tech-lead's finding is resolved once the security review has run.
3. If either verdict is `CHANGES_REQUIRED`: delegate to a **fresh software-engineer** (mode fix, findings = the blocker and major IDs, plus the minor ones that are cheap to fix). Then Stage 6 verification, then a **delta** review (round N+1).
   - `DISPUTED` findings: decide yourself, using the spec and plan as the arbiter. Record the decision in `review.md` and the report.
   - A finding that requires a test outside the plan, or a scope change, is a major deviation: handle it as in Stage 5 `BLOCKED`.
   - **Limit: 2 review rounds.** Blocker or major findings that are still open put the task in status `blocked` and you report to the user.
4. Leftover minor findings and nits go into the report.

## Stage 8: PR (`status: done`)
The task is `done` once its PR is open: the agents' work is finished, and the merge is the user's (AUTO-1). Nothing needs to change after the merge.

1. Run `.prompt-and-pray/bin/cleanup-check`.
2. Write `<dir>/report.md` from `.prompt-and-pray/templates/report.md`, using the artifacts as the source of truth:
   - AC → test → result table (from trace-ac and the test run)
   - deviations (from progress.md), verification table (including every SKIP), review summary
   - manual test steps a human can follow
   - **proposed lessons learned**: at most 3. A lesson must be a reusable rule that would have prevented a real problem or rework in this task, phrased as an imperative one-liner with its evidence. Skip anything task-specific or already in AGENTS.md. "None" is a fine answer.
   - **proposed starter changes**: at most 3, only for gaps in the workflow itself (a starter rule, command, agent, plugin, template or tool) that caused a real problem in this task, each with its evidence and written in general terms (KB-12). "None" is a fine answer.
   - **workflow metrics**: the output of `.prompt-and-pray/bin/metrics --task <slug> --no-gh`, as is
   - follow-ups as unticked checkboxes (AUTO-6), and the cleanup-check line if it says it is due.
3. Commit the whole task folder, logs included: `git add <dir>`, message `docs(task): report for <slug>`.
4. If main moved since verification (`git merge-base --is-ancestor <main ref> HEAD` fails after `git fetch`), go back to Stage 6. Then push: `git push -u origin <branch>`.
5. `gh pr create --base main --title "<type>(<scope>): <summary>" --body-file <dir>/report.md`. Store the PR URL in `task.md → pr:`, set status `done`, record `pr_opened`, then commit the task folder (`git add <dir>`) and push.
   - No remote, or `gh` is not authenticated: skip the PR, set `status: done` all the same, commit, and tell the user which branch is ready and what to run.

## Stage 9: Handoff (⛔ Checkpoint 2)
Tell the user, in their language:
- the PR link, with a 2–3 sentence summary
- what deserves their attention: deviations, assumptions, open minor findings, risks
- "Tick the lessons you approve, the starter changes to suggest upstream and the follow-ups that should go to the backlog in the PR description (or tell me), comment on the PR, then run `/address-review`."

Stop. The user reviews and merges. Agents never merge.
