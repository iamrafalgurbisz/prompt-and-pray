# Spec: {{title}}

> Task: `{{slug}}` · Status: Draft | Approved · Source: chat | backlog B-n

## Problem
<!-- What is wrong or missing, for whom, why it matters. 2–5 sentences. -->

## PRD link
<!-- PRD goals/capabilities served and user-flow steps implemented, e.g. "G1, C2 · F1 steps 2–3". -->

## Goals
- G-1:

## Non-goals
<!-- Explicitly excluded, incl. tempting extras. -->
-

## Assumptions
<!-- Everything the request leaves open, with the chosen default. The user confirms these by approving the plan. -->
- A-1:

## Domain terms
<!-- KB-7. Every domain term this spec uses, one per line, spelled as in docs/domain/glossary.md:
       - Term                          (already in the glossary)
       - Term (new) — one-sentence definition
     `.prompt-and-pray/bin/glossary check <task>` reads this list. "None" if there are none. -->

## Dependencies & consumed contracts
<!-- FLOW-10/11. Tasks this one waits for (also in task.md → depends_on), and the exact contracts it relies on
     (task.md → consumes), quoted from `.prompt-and-pray/bin/deps --contracts <task>`. "None" otherwise. -->
None

## Contracts provided
<!-- FLOW-11. Interfaces other tasks may build on: public APIs, events, schemas, CLI/config formats.
     One "### C-n: name" block each, with the EXACT definition (signature, payload, status codes, types), not prose.
     Frozen when the plan is approved; changing one later is a major deviation (AUTO-5). Each one is covered by an AC.
     "None" if this task offers nothing others may depend on. -->
None

## Acceptance criteria
<!-- One scenario per observable behavior. Stable IDs: never renumber; removed → "~~AC-n~~ (removed: reason)".
     Data variants → an examples table inside the AC, not more ACs. -->

### AC-1: <short name>
- **Given**
- **When**
- **Then**

<!-- Optional examples table:
| input | expected |
|---|---|
-->

## Edge cases & errors
<!-- Each one is covered by an AC (reference it) or explicitly out of scope. -->
| Case | Handling |
|---|---|
| | AC-n / out of scope |

## Non-functional requirements
<!-- Only if relevant and measurable: performance, security, accessibility, compatibility. Otherwise "None". -->

## Behavior change
<!-- "Yes", or "No behavior change" for pure refactors/chores (then ACs may be omitted; existing tests are the safety net). -->
Yes
