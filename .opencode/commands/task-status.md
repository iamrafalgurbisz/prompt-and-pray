---
description: "Show all workflow tasks with their status, branch, PR state, and what each needs next."
agent: delivery-lead
---

> **Implements AGENTS.md rules:** FLOW-5, FLOW-8, KB-10, FLOW-10. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

1. Run `.prompt-and-pray/bin/prune-merged`; it removes the local branches and worktrees of merged tasks. Mention in one line what it removed.
2. Run `.prompt-and-pray/bin/tasks`.
3. For tasks with a `pr:` URL, get the live state: `gh pr view <url> --json state,reviewDecision,statusCheckRollup --jq '{state,reviewDecision}'` (skip this if `gh` is unavailable).
4. Run `git worktree list` to show which tasks have their own worktree.
5. Run `.prompt-and-pray/bin/cleanup-check` and `.prompt-and-pray/bin/backlog list`.
6. Answer in the user's language with a compact table: task, status, branch or worktree, PR (state), next action. Next actions:
   - awaiting-approval → `/approve`
   - blocked → `/resume <slug>`
   - waiting → what it waits for (`.prompt-and-pray/bin/deps <slug> --no-fetch`); `/resume <slug>` once it is ready
   - done, PR open with comments → `/address-review`; done, PR open → waiting for your review
   - done, PR merged → nothing to do (`/cleanup` archives it later)
   Then the top 5 backlog items (ID, priority, title, PRD verdict) with `/task B-n` as the next action for the first `fits` item, and the cleanup-check verdict if it is due.
