---
name: adr
description: Record an architecture decision outside of a /task (a decision made in discussion, or a retroactive record of an existing choice).
argument-hint: "<decision title> [context]"
disable-model-invocation: true
---

> **Implements AGENTS.md rules:** KB-6. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

Arguments: `$ARGUMENTS`

1. Read `docs/decisions/README.md` and check whether an existing ADR already covers this decision. If one does, tell the user and suggest superseding it instead.
2. Get the facts from the conversation. If context, the decision or the alternatives are unclear, ask the user (this is not an autonomous stage).
3. Number = the highest existing number (including `archive/`) + 1, zero-padded to 4 digits. File: `docs/decisions/NNNN-kebab-title.md` from `.ai-workflow/templates/adr.md`.
   - Status: `Accepted` if the user states the decision is made, otherwise `Proposed`.
   - If it supersedes ADR X: set X's status to `Superseded by [NNNN](…)`, move X to `archive/`, and link both ways.
4. Update the index in `docs/decisions/README.md`.
5. If on `main`, run `git switch -c docs/adr-NNNN-<slug>`. Commit `docs(adr): NNNN <title>`, push, and open a PR. Give the user the link.
