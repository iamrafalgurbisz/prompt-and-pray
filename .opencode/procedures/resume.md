---
description: "Resume an unfinished task from its recorded status (after a new session, /new, a crash, or a resolved blocker). Arguments: [task-slug]"
---

> **Implements AGENTS.md rules:** FLOW-5, AUTO-5, FLOW-6, FLOW-10. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

Arguments: `$ARGUMENTS`

1. Run `.prompt-and-pray/bin/prune-merged` first; it removes the local branches and worktrees of merged tasks. Mention in one line what it removed.
2. **Find the task**: use the given slug, otherwise the active task whose `branch:` equals the current branch (`.prompt-and-pray/bin/tasks --active`). If that is ambiguous, list the candidates and stop.
3. Make sure you are on the task's branch (`git switch <branch>` if the tree is clean). Read `task.md`, `progress.md`, and `git log --oneline main..HEAD`.
4. Re-enter `.opencode/procedures/task.md` at the stage that matches the status, **re-checking what is already done** so nothing runs twice:

| status | Resume at |
|---|---|
| intake / research | Stage 1 (reuse research.md if it is complete) |
| planning / plan-review | Stage 2 or 3 (reuse existing spec/plan) |
| awaiting-approval | Present Checkpoint 1 again and wait |
| implementing | Stage 5, at the first phase with unticked steps in plan.md |
| verifying | Stage 6 |
| reviewing | Stage 7 (next round number) |
| in-review (legacy, < 1.9.0) | Same as `done` |
| blocked | Read `progress.md → Blockers`, explain the blocker and the options to the user, and wait for their decision. Record `.prompt-and-pray/bin/task-event <dir> unblocked` with the decision as the note. Then continue from the stage it affects (a plan change always goes back through Checkpoint 1). |
| waiting | Run `.prompt-and-pray/bin/deps <dir>`. Still not satisfied: show its output and stop. Satisfied: record `unblocked`, then continue at Stage 2 if the plan is not approved yet (`approved_at:` empty), otherwise at Stage 5. |
| done | PR still open: suggest `/address-review` if it has comments; otherwise nothing to resume |

5. Tell the user in one line where you are resuming and why.
