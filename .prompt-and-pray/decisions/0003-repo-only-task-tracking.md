# 0003. Repo-only task tracking

- **Status:** Accepted
- **Date:** 2026-12-06
- **Task:** n/a
- **Supersedes:** n/a

## Context
The workflow keeps everything agents need in the repo: the PRD, specs, plans, progress, reports, events and metrics in `docs/tasks/`. Tracking tasks in GitHub issues as well split every piece of work across two places: the request and discussion in the issue, the agreed spec and the record in the repo. Keeping them in sync needed extra machinery (progress comments, label triage, filing follow-ups as issues), a network dependency, and `gh` access for agents to read old context.

## Decision
Tasks live only in the repo (FLOW-8):
- Work not started yet is a **backlog item**: one file per item in `docs/backlog/B-NNN-<slug>.md`, managed with `/backlog` and checked against the PRD when added (KB-11).
- `/task B-n` starts an item and removes its file; `/task <text>` starts work directly.
- Ticked follow-ups from a PR report become backlog items.
- GitHub is used for pull requests and CI only, not for issues.

## Consequences
- Each piece of work is in exactly one place: the backlog, an active task folder, or the archive. All of it is versioned with the code, reviewable in PRs, and readable by agents offline.
- Backlog changes are commits: adding an item from `main` goes through a small `docs/backlog-*` PR (GIT-1). `/task B-n` sees an item only once it is merged.
- No GitHub board, notifications or external bug reports. If other people need to report work, revisit this decision with a superseding ADR (for example: issues as an inbox that `/backlog add` copies from).

## Alternatives considered
| Option | Pros | Cons | Why not chosen |
|---|---|---|---|
| GitHub issues as backlog, repo as record | Board, notifications, outside reporters | Two places, sync machinery, `gh` dependency | One place matters more for a solo, agent-driven project |
| Issues only (specs in issues) | One place, on GitHub | Specs not versioned with code; breaks trace-ac, resume and metrics | Loses the agents' working memory |
| Single `docs/backlog.md` file | Simplest | Merge conflicts between parallel tasks; no per-item history | One file per item avoids both |
