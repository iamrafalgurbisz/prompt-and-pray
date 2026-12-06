---
name: metrics
description: Show how well the AI workflow performs (flow times, first-pass rates, rework, escaped defects) from task artifacts, events, git and GitHub, and point out where the workflow loses time or quality.
argument-hint: "[--since YYYY-MM-DD] [--task <slug>]"
disable-model-invocation: true
---

> **Implements AGENTS.md rules:** FLOW-6, FLOW-7. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

Arguments: `$ARGUMENTS`

1. Run `.ai-workflow/bin/metrics $ARGUMENTS`. It is read-only. Do not compute or estimate numbers yourself, and do not "correct" them from memory of how a task went (FLOW-7).
2. Present the result to the user in their language: the summary tables as printed, then at most **3 observations**. Each observation must:
   - point to a number (and the tasks behind it, from the per-task table)
   - say which stage it implicates, using the guide below
   - suggest one concrete change, either to the project (§13 lesson, PRD, `/cleanup`) or, if it is a starter problem, as feedback for the starter
3. Be honest about sample size: with fewer than 5 merged tasks, say the numbers are anecdotal and skip trend claims.
4. Change nothing. Proposed lessons go through KB-9 (the user approves them).

## How to read the numbers

| Signal | Likely cause | Look at |
|---|---|---|
| Plan approved without feedback is low | Research misses context; assumptions not surfaced; PRD unclear | `research.md`, spec assumptions, PRD gaps |
| Waiting for your approval is long | The checkpoint is a bottleneck (you), not the agents | Plan summary length, task size |
| Ran without getting blocked is low | Plans miss dependencies, schemas, APIs | `progress.md → Blockers`, plan-review checklist |
| Verification green on first run is low | Developers skip red→green or the fast tests | `progress.md → Verification` runs |
| Code review first round is low, many blocker/major | Implementation quality; plan too vague | `review.md` findings by category |
| **PR merged without your change requests** is low | The workflow ships things you do not want: the most important signal | `PR feedback round` sections in `progress.md` |
| Fix tasks (`fixes:`) or reverts appear | Defects escape all gates | The fixed task's ACs and test plan |
| Many deviations or follow-ups | Plans are too coarse, or scope creeps | `progress.md` |
| Diff per PR grows | Tasks are too big; split them | Plan phases |

Throughput and speed are only meaningful together with the quality rates: faster with more rework is worse.
