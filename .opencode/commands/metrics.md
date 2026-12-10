---
description: "Show how well the AI workflow performs (flow times, stage and blocked time, rework, verification failures, review categories, cost per period, escaped defects) from task artifacts, tool-written logs, git, GitHub and opencode's measured usage, and point out where the workflow loses time or quality. Arguments: [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--task <slug>] [--json] [--no-gh] [--no-cost]"
agent: delivery-lead
---

> **Implements AGENTS.md rules:** FLOW-6, FLOW-7. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

Arguments: `$ARGUMENTS`

1. Run `.ai-workflow/bin/metrics $ARGUMENTS`. It is read-only. Do not compute or estimate numbers yourself, and do not "correct" them from memory of how a task went (FLOW-7).
   - `--json` prints the same numbers as one document (schema 1): the source for the board and for publishing, and the fastest way to answer a precise question.
   - `--since` / `--until` compare periods (inclusive, by task folder date); `--task` shows one task's block; `--no-gh` and `--no-cost` work offline (and say so in the output).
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
| Stage time sits in one status | That stage is the bottleneck (planning, implementing, reviewing) | The status history table; the stage's command or procedure |
| Blocked or waiting time is high | Plans miss dependencies, or a decision stalled | The blocked/waiting reasons in the per-task data; `progress.md → Blockers` |
| Red rework is high (re-entries per AC) | Tests were written before the design settled, or the AC does not match the code | `red.log`; the AC's wording in `spec.md` |
| Verification fails in the same script | A gate the implementation habitually breaks (lint, typecheck, tests) | `verify.log`; `progress.md → Verification` |
| Review findings cluster in one category | One review lens is weak (correctness, tests, security, design, scope, docs, style) | `review.md` findings by `Category` |
| Cost per period is high | Long research, large tasks, many subagent runs | Sessions, steps and tokens in the cost block; task size and tier |

Throughput and speed are only meaningful together with the quality rates: faster with more rework is worse.

Cost is measured by opencode itself (`opencode stats --json`) and reported **per period, not per task**: opencode records usage per session, and a session is not attributable to a task. USD totals are partial (providers without per-token billing report 0), and sessions of checkouts opencode tracks as another project are not included. Never read opencode's database or session content for this.
