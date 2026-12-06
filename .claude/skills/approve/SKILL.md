---
name: approve
description: Approve the plan of a task waiting at checkpoint 1 and start autonomous implementation.
argument-hint: "[task-slug] [optional notes]"
disable-model-invocation: true
---

> **Implements AGENTS.md rules:** AUTO-1, FLOW-5. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

Arguments: `$ARGUMENTS`

1. **Find the task.** If a slug is given, use it. Otherwise run `.ai-workflow/bin/tasks --active` and pick the single task in `awaiting-approval` whose `branch:` matches the current branch. If that is ambiguous or there is none, list the candidates and stop.
2. If its status is not `awaiting-approval`, tell the user the current status and stop.
3. **Notes** (extra text after the slug):
   - Clarifications or small adjustments that do not change ACs, the test plan, scope or risk flags count as **approval with notes**. Delegate them to **architect** (mode revise, reason = the notes), then continue. Mention them in the final report.
   - Anything that changes ACs, the test plan, scope or the architecture counts as **feedback, not approval**. Follow Stage 4 "Feedback" in `.claude/skills/task/SKILL.md` and stop at the checkpoint again.
4. Follow `.claude/skills/task/SKILL.md` from **Stage 4 → Approval** onward (record approval, commit artifacts, then Stages 5–9), autonomously.
