---
description: "Force-update the prompt-and-pray starter part of this project (the PROMPT-AND-PRAY block of AGENTS.md and the files listed in .prompt-and-pray/manifest) to the upstream version, delivered as a PR. One script, no analysis. Arguments: [git-url] [ref]   (default: url/ref from .prompt-and-pray/lock)"
agent: delivery-lead
---

> **Implements AGENTS.md rules:** SAFE-4. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

Arguments: `$ARGUMENTS`

Run exactly one command and nothing else:

```
.prompt-and-pray/bin/update $ARGUMENTS
```

Then pass its output lines (those starting with `update:`) to the user as they are.

The script does the whole update: the checks, the branch, the sync, the commit and the PR. The user reviews the PR. So **do not** read the diff, the changed files or the changelog, summarize or explain the changes, run other checks, or patch anything, before or after the script. If it fails, show its error message and stop. The only exception is exit code 2 (no upstream URL known): then ask the user for the starter's git URL and run the command again with it.
