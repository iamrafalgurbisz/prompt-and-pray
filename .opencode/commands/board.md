---
description: "Open the read-only local board of the backlog, all tasks (across worktrees and branches), the project documents and the metrics, in your browser. Arguments: [--port <n>] [--check]"
agent: delivery-lead
---

> **Implements AGENTS.md rules:** FLOW-9, FLOW-8. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

Arguments: `$ARGUMENTS`

1. Start the board as a **background** `shell` command: `.prompt-and-pray/bin/board --open`. Give the user the URL it prints. When a board for this repository is already running, the command reuses it and prints the same URL instead of starting another. Pass `--port <n>` only when `$ARGUMENTS` asks for a specific port.
2. To verify the board without opening a browser — after changing the server, or when something looks wrong — run `.prompt-and-pray/bin/board --check`: it starts on an ephemeral port, requests every route and prints one line per check, exiting 0 or 1.
3. The board is a view only (FLOW-9). If the user wants to change something they see on it, use `/backlog` (priority, drop, add), `/task B-n`, `/approve` or `/resume` — never edit files to "move a card".
4. The Metrics view reads `metrics --json` for the chosen range; `/metrics` remains the place for a text report and for publishing.
