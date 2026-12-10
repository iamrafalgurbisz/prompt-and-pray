# 0001. Record architecture decisions

- **Status:** Accepted
- **Date:** 2026-12-05
- **Task:** n/a
- **Supersedes:** n/a

## Context
AI agents start every session without memory. Decisions that only live in someone's head, or in a chat log, get silently reversed by the next agent or contributor.

## Decision
We will record significant decisions as ADRs in `docs/decisions/`, using `.prompt-and-pray/templates/adr.md`. A decision is significant when it is hard to reverse, affects several modules or sets a convention, adds a significant dependency, or deviates from an existing convention or ADR. The architect agent drafts ADRs as part of a task. `/adr` records decisions made outside tasks.

## Consequences
- Agents read the relevant ADRs during research and treat Accepted ADRs as constraints.
- Changing a decision requires a new superseding ADR, which keeps the history auditable.
- There is a small overhead per significant decision, and routine choices must not get ADRs.

## Alternatives considered
| Option | Pros | Cons | Why not chosen |
|---|---|---|---|
| Decisions only in PR descriptions | No extra files | Hard to find, not read by agents | Not discoverable |
| Wiki outside the repo | Rich editing | Drifts from code, agents cannot read it | Not versioned with code |
