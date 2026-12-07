---
name: update
description: Force-update the ai-workflow starter part of this project (the AI-WORKFLOW block of AGENTS.md and the files listed in .ai-workflow/manifest) to the upstream version, delivered as a PR. One script, no analysis.
argument-hint: "[git-url] [ref]   (default: url/ref from .ai-workflow/lock)"
disable-model-invocation: true
---

> **Implements AGENTS.md rules:** SAFE-4. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

Arguments: `$ARGUMENTS`

Run exactly one command and nothing else:

```
.ai-workflow/bin/update $ARGUMENTS
```

Then pass its output lines (those starting with `update:`) to the user as they are.

The script does the whole update: the checks, the branch, the sync, the commit and the PR. The user reviews the PR. So **do not** read the diff, the changed files or the changelog, summarize or explain the changes, run other checks, or patch anything, before or after the script. If it fails, show its error message and stop. The only exception is exit code 2 (no upstream URL known): then ask the user for the starter's git URL and run the command again with it.
