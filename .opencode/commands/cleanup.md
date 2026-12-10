---
description: "Prune and compress the project knowledge base (ADRs, lessons learned / AGENTS.md, task log, glossary) using objective criteria, delivered as a PR for user review. Arguments: [optional focus: adr | lessons | tasks | glossary]"
agent: delivery-lead
---

> **Implements AGENTS.md rules:** KB-1, KB-4, KB-6, KB-7, KB-9, KB-10, SAFE-4, AUTO-6. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

Arguments: `$ARGUMENTS` (empty means all areas)

Goal: keep the context that agents read **small, current and non-contradictory**, without losing history (git keeps it). Every change must cite the **criterion** that justifies it. If no criterion applies, leave the item alone. Do not apply subjective "this feels unimportant" judgments.

## 0. Setup
- Run `.prompt-and-pray/bin/prune-merged` and report in one line what it removed (the local branches and worktrees of merged tasks).
- Clean tree. From `main`: `git pull --ff-only`, then `git switch -c chore/cleanup-YYYY-MM-DD`.
- Run `.prompt-and-pray/bin/cleanup-check` and record the numbers (before).
- Keep a change log for the PR body: `| Area | Item | Criterion | Action |`.

## 1. Task log (`docs/tasks/`)
| Criterion | Action |
|---|---|
| T1: its PR is merged (`gh pr view <pr> --json state`), or `status: done` with no `pr:` | Set `status: done` if it is not already (tasks from before 1.9.0). If its `report.md` has ticked follow-ups without `→ B-n`, add them to the backlog first (as in `/address-review` §4b). If `.prompt-and-pray/bin/cleanup-check --archivable` lists it (finished long enough ago; run this after setting statuses), `git mv` it to `docs/tasks/archive/<YYYY>/` and append one line to `docs/tasks/HISTORY.md`: `- YYYY-MM-DD <slug> — <one-sentence outcome> (PR #n) [archive/<YYYY>/<dir>]` |
| T2: PR closed without merge, or the task was abandoned (status unchanged for 30+ days and no open PR) | Same as T1, outcome "abandoned: <reason>" |
| T3: in progress (any other status) | Do not touch |

## 2. ADRs (`docs/decisions/`)
ADRs are **never deleted or rewritten**. Only their status changes, and they may move to the archive.
| Criterion | Action |
|---|---|
| A1: a newer ADR states it supersedes this one | Status `Superseded by [NNNN](…)`; move to `docs/decisions/archive/` |
| A2: the decision concerns code, a dependency or a module that no longer exists (verify with grep or manifests) | Status `Deprecated (<reason>, YYYY-MM-DD)`; move to archive |
| A3: `Proposed` ADR whose task is done or abandoned | Accepted if the merged code follows it; otherwise `Rejected` and moved to archive |
Update the index in `docs/decisions/README.md` (an Active table and an Archived table).

## 3. AGENTS.md: project rules, overrides & lessons
| Criterion | Action |
|---|---|
| L1: duplicate or overlapping lessons | Merge into one (keep the lowest L-id, note "merged L-x") |
| L2: a lesson refers to files, tools, commands or modules that no longer exist (verify) | Remove |
| L3: a lesson is now enforced mechanically (plugin, linter rule, script, CI) | Remove, and note what enforces it |
| L4: a lesson contradicts a newer lesson or an Accepted ADR | Keep the newer one and remove the other |
| L5: a lesson repeats a rule already in §1–§11 | Remove |
| L6: the lessons section has more than 40 entries, or AGENTS.md has more than 300 lines | Compress wording (same meaning, fewer words). Group related lessons under short subheadings. Do not drop rules to hit the budget; if it is still over, list it in the PR for the user to decide |
| L7: a lesson is project-agnostic (it would help any project using this workflow) | Keep it, and also list it in the PR under "Upstream candidates" so the user can propose it to the prompt-and-pray base repository |

The PROMPT-AND-PRAY block of AGENTS.md (§1–§11) and all other files managed by the starter (see `.prompt-and-pray/manifest`) are **never** edited here. They change only through `/workflow-update`.

## 4. Architecture (`docs/architecture.md`) and PRD
| Criterion | Action |
|---|---|
| R1: architecture.md references a path, module or integration that no longer exists (verify with grep or ls) | Remove or correct the reference |
| R2: architecture.md has more than 250 lines | Compress wording, keeping the meaning. Move rationale to ADR links |
| R3: PRD (`docs/PRD.md`) | **Never edit.** If a capability, non-goal or user-flow step is verifiably contradicted by merged code, list it under "PRD suggestions" in the PR for the user |

## 5. Glossary (`docs/domain/glossary.md`)
Run `.prompt-and-pray/bin/glossary check` first; its WARN/FAIL lines are the candidates.

| Criterion | Action |
|---|---|
| G1: a term no longer appears in code or docs (reported "used nowhere"; confirm with a case-insensitive grep including common inflections) | Remove |
| G1b: a code name no longer exists (reported "not found") | If the identifier was renamed (find it in `git log -S<name>`), correct it; otherwise clear the cell |
| G2: duplicate terms or synonyms | Merge, listing the alias as "also: …" |
| G3: an implemented task's spec term is missing (reported) | Add it from that spec's *Domain terms* |
| G4: the PRD changed since the last sync (reported) | Do `/glossary sync` (steps 2–4) in this PR |

## 6. Finish
1. Run `.prompt-and-pray/bin/cleanup-check` again (after). Write `last_cleanup=YYYY-MM-DD` to `docs/.cleanup-state`.
2. Commit per area: `chore(cleanup): archive N finished tasks`, `docs(adr): …`, `docs(agents): compress lessons`, ….
3. Push. `gh pr create --title "chore(cleanup): knowledge base maintenance YYYY-MM-DD"` with a body that contains: the before/after numbers, the full change log table, and items that need the user's decision.
4. Tell the user in their language: a summary of the changes and the PR link. Nothing is final until they merge.
