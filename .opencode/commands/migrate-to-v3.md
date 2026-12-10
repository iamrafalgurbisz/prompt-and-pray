---
description: "Migrate a project on the ai-workflow 2.x layout to prompt-and-pray 3.x, delivered as a PR. Run from the renamed starter checkout, because a 2.x project has none of the new files. One script, no analysis. Arguments: --url <starter-git-url> [--ref <branch|tag|sha>] [--target <dir>]"
agent: delivery-lead
---

> **Implements AGENTS.md rules:** SAFE-4. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

Arguments: `$ARGUMENTS`

Run exactly one command and nothing else:

```
.prompt-and-pray/bin/migrate-to-v3 $ARGUMENTS
```

Then pass its output lines (those starting with `migrate-to-v3:`) to the user as they are.

The script does the whole migration: the checks, the branch, the removal of the old layout, the sync, the commit and the PR. The user reviews the PR. So **do not** read the diff, the changed files or the changelog, summarize or explain the changes, run other checks, or patch anything, before or after the script. If it fails, show its error message and stop. The only exception is exit code 2 (no upstream URL known): then ask the user for the starter's git URL and run the command again with it.

Never merge the PR. The user merges it, then runs `opencode reload` or restarts opencode.
