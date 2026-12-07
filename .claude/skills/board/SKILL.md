---
name: board
description: Open a read-only local board of the backlog, all tasks (across worktrees and branches) and the project documents (PRD, architecture, ADRs…), optionally live-updating.
argument-hint: "[live]"
disable-model-invocation: true
---

> **Implements AGENTS.md rules:** FLOW-9, FLOW-8. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

Arguments: `$ARGUMENTS`

1. Without `live`: run `.ai-workflow/bin/board --open` and give the user the printed file path (in case no browser opened).
2. With `live`: start `.ai-workflow/bin/board --watch --open` as a **background** command, so the page refreshes every few seconds while agents work. Tell the user it keeps running until they stop it, or until they run it themselves in a separate terminal instead.
3. The board is a view only (FLOW-9). If the user wants to change something they see on it, use `/backlog` (priority, drop, add), `/task B-n`, `/approve` or `/resume` — never edit files to "move a card".
