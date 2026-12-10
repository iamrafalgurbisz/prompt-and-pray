# 0007. Node for metrics and the board

- **Status:** Accepted
- **Date:** 2026-12-10
- **Task:** metrics-board
- **Supersedes:** n/a (the README listed `node` as optional)

## Context
The board was 344 lines of bash plus a hand-written renderer producing one static page; it could not refresh in place, filter by period or show charts. `metrics` needs nested, machine-readable output for the board and for publishing, which is fragile in bash with `jq`. A browser cannot read task files or git from `file://`, so a local process is needed anyway.

## Decision
- **Node (≥ 20) is a hard requirement** for `metrics`, `metrics --publish` and the board; `healthcheck` fails without it. All other tools stay bash.
- The board is a local server in `.prompt-and-pray/board/` using only `node:http`: loopback only, read-only (GET/HEAD), fixed route table, documents addressed by server-built ids, `Host` check, CSP, ephemeral port with a port file and ping-based reuse. The front end is plain HTML/CSS/JS with hand-written SVG charts. No npm dependencies, no build step.
- Metrics are computed once, in `.prompt-and-pray/lib/metrics.mjs`, exposed as `bin/metrics --json` (contract C-1). The board runs that command instead of importing the module.
- `bin/metrics` and `bin/board` stay as bash launchers so names, CMD-4 and commands do not change. Task discovery stays single-sourced in `lib-tasks.sh`: `bin/tasks --json` exposes it and `lib/tasks.mjs` only consumes that output and reads files.
- Starter-only tests use the built-in `node --test` in `tests/`, which is not shipped.

## Consequences
- Machines without Node lose the board and metrics until they install it.
- Cross-worktree discovery exists once (bash); Node consumes `bin/tasks --json`. Backlog and document variants live only in the board server.
- The board writes nothing in the repository (FLOW-9 holds); its cache and port file live in `~/.cache/prompt-and-pray/`.
- A listening port exists while the board runs; it is loopback-only and read-only.

## Alternatives considered
| Option | Pros | Cons | Why not chosen |
|---|---|---|---|
| Node collector + static HTML | Works from `file://` | No live refresh, no server-side ranges | Server chosen by the user |
| Keep bash, add `jq` JSON | No new runtime | Error-prone, keeps `jq` in the board | Poor fit for nested metrics |
| opencode plugin or API app | Reuses opencode's server | Ties the board to its version; larger scope | Out of scope |
| npm chart or UI library | Faster charts | Dependency, build step, supply chain | CODE-3 |
