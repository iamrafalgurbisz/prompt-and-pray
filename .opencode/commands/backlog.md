---
description: "Manage the in-repo backlog (docs/backlog/): add items checked against the PRD, list, reprioritize, drop, or re-check all items after the PRD changed. Arguments: [add <request> | list | priority B-n high|normal|low | drop B-n | check]"
agent: delivery-lead
---

> **Implements AGENTS.md rules:** FLOW-8, KB-11, KB-1, KB-2, KB-3, KB-7, GIT-1, FLOW-10. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

Arguments: `$ARGUMENTS` (no arguments = `list`)

The backlog is work not started yet. Each item is one file, `docs/backlog/B-NNN-<slug>.md`. `/task B-n` starts an item and removes its file, so a piece of work is always in exactly one place (FLOW-8).

## list
Run `.prompt-and-pray/bin/backlog list` and show the table. Mention items marked `needs-info`, `non-goal`, `breaks-flow` or `outside`, and suggest `/task B-n` for the top `fits` item.

## add <request>
1. Run `.prompt-and-pray/bin/preflight`. If the PRD is not complete, tell the user to run `/bootstrap` and stop.
2. Read `docs/domain/glossary.md`. Name the item with its terms (KB-7): title and slug use the glossary's spelling, not the user's synonyms ("Cart", not "basket", if the glossary says so). Keep the Request verbatim.
3. Choose type, a kebab-case slug (2–5 words) and priority (`normal` unless the user said otherwise). Then run `.prompt-and-pray/bin/backlog new <slug> --type <type> --priority <p> --title "<title>"`.
4. Fill in the created file: **Request** = the user's words verbatim; **PRD check** = exactly one verdict with a one-line reason quoting `docs/PRD.md`, also written to `prd:`:

| Verdict | Meaning |
|---|---|
| `fits <G-/C- id or F-n step>` | Serves a named goal, capability or flow step |
| `non-goal` | Asks for something the PRD lists as a non-goal |
| `breaks-flow` | Would break or skip a step of an existing flow |
| `outside` | Not covered by the PRD at all |
| `needs-info` | Too vague to tell; list what is missing |

   Under **Notes**, list domain terms the request uses that are not in the glossary: `New terms: <term> (meaning as the user used it)`. The solution architect adds them when the item becomes a task; do not edit the glossary here.
   Also note a likely duplicate (same goal and flow step as another item). If the user says it must wait for other work ("after B-3", "once login is done"), set `depends_on:` (FLOW-10).
5. Several items given at once: add each one.

## priority B-n <p> · drop B-n · after B-n <B-m | slug>
`after` sets or extends `depends_on:`; refuse it if that would create a cycle (`.prompt-and-pray/bin/deps B-n --stage plan --no-fetch` reports CYCLE).
Change `priority:`, or `git rm` the item file. The user decides; do not reprioritize or drop on your own.

## check
Re-run the PRD check on every item (after the PRD changed). Update `prd:` and the PRD check section where the verdict changed, and list the changes. Then run `.prompt-and-pray/bin/glossary check`; if it says the PRD changed since the last sync, do `/glossary sync` in the same branch (KB-7).

## Commit (every command that changes files)
- On a task branch or any branch other than `main`/`master`: commit there: `docs(backlog): <add B-n | …>`.
- On `main`/`master`: switch to `docs/backlog-YYYY-MM-DD` (create it if needed; reuse today's), commit, push, and open or update its PR. Tell the user that `/task B-n` sees the item once that PR is merged.

## Report
Answer in the user's language: what changed (IDs, verdicts) and, if several items point the same way against the PRD (`outside`/`non-goal`), a **proposed PRD change** in one sentence. The user edits the PRD; you never do (KB-1).
