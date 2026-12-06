---
name: status
description: Show all workflow tasks with their status, branch, PR state, and what each needs next.
disable-model-invocation: true
---

> **Implements AGENTS.md rules:** FLOW-5, KB-10. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

1. Run `.ai-workflow/bin/tasks`.
2. For tasks with a `pr:` URL, get the live state: `gh pr view <url> --json state,reviewDecision,statusCheckRollup --jq '{state,reviewDecision}'` (skip this if `gh` is unavailable).
3. Run `git worktree list` to show which tasks have their own worktree.
4. Run `.ai-workflow/bin/cleanup-check`.
5. Answer in the user's language with a compact table: task, status, branch or worktree, PR (state), next action. Next actions:
   - awaiting-approval → `/approve`
   - blocked → `/resume <slug>`
   - in-review with comments → `/address-review`
   - PR merged → done; it will be archived by `/cleanup`
   Finish with the cleanup-check verdict if it is due.
