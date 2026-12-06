---
name: glossary
description: Keep the domain glossary (docs/domain/glossary.md) current outside /task - sync it with the PRD after the PRD changed (or once after /bootstrap), check it, or add or fix terms the user names.
argument-hint: "[sync | check | add <term> — <definition>]"
disable-model-invocation: true
---

> **Implements AGENTS.md rules:** KB-7, CODE-6, KB-1, GIT-1. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

Arguments: `$ARGUMENTS` (no arguments = `check`)

The glossary is project-owned and lives in `docs/domain/glossary.md`. Inside `/task` it is updated by the task's plan step; this skill covers everything else.

## check
Run `.ai-workflow/bin/glossary check` and report every WARN/FAIL with its fix:

| Finding | Fix |
|---|---|
| never synced / PRD changed since the last sync | `/glossary sync` |
| malformed or duplicate rows | fix the row; merge duplicates, keeping the other spelling under "Also" |
| term used nowhere, code name not found | correct the code name if the code was renamed; otherwise `/cleanup` (G1) removes it |
| implemented task's terms missing | add them from that task's `spec.md → Domain terms` (`add`) |

Offer the fixes; apply them only when the user agrees.

## sync (after the PRD changed, and once after /bootstrap)
1. Read `docs/PRD.md` and the glossary. If the glossary has a `GLOSSARY:PRD-SYNC` marker, look at what changed: `git log -p --since=<marker date> -- docs/PRD.md`.
2. List the **domain terms** of the PRD: nouns and noun phrases that name things, roles, states or events of the product (for example "Recruiter", "Offer", "published", "Board"). Skip generic software words (user interface, database, API) unless the PRD gives them a product-specific meaning.
3. For each term, objectively:
   - not in the glossary → add a row: the PRD's own definition, or one sentence built only from what the PRD says. Code name(s): the identifiers already in the code (`git grep -n -w -i <term>`), otherwise empty.
   - in the glossary, but the PRD now defines it differently → update the definition to match the PRD.
   - in the glossary but gone from the PRD → leave it. `/cleanup` removes terms used nowhere (G1).
   - a synonym of an existing term → do not add a row; put it under "Also" of the existing one.
   If the meaning is unclear from the PRD, do not invent it: add the term with the definition "TBD (PRD unclear: <what>)" and list it for the user.
4. Run `.ai-workflow/bin/glossary stamp`, then `.ai-workflow/bin/glossary check`.
5. Never edit the PRD (KB-1). If a term is used inconsistently in the PRD, propose the PRD change to the user.

## add <term> — <definition>
Add or correct the row as the user said, then run `.ai-workflow/bin/glossary check`.

## Commit (every command that changes files)
- On a branch other than `main`/`master`: commit there: `docs(glossary): <sync with PRD | add <term> | …>`.
- On `main`/`master`: switch to `docs/glossary-YYYY-MM-DD` (create it if needed; reuse today's), commit, push, and open or update its PR.

## Report
In the user's language: the terms added or changed, the ones marked TBD, and any proposed PRD wording.
