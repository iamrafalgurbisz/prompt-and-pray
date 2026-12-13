# Plan: {{title}}

> Task: `{{slug}}` · Spec: [spec.md](spec.md) · Research: [research.md](research.md)

## Approach
<!-- The chosen design in a few short paragraphs. Reference research findings and ADRs. -->

## Alternatives considered
| Option | Why not |
|---|---|

## Affected areas
| Path / module | Change |
|---|---|

## Footprint
<!-- FLOW-12. What this task changes, compared by .prompt-and-pray/bin/overlap with every other active task.
     Modules: paths from docs/architecture.md → Modules (a folder covers everything below it), comma-separated.
     Contracts changed: existing or new public interfaces, by a stable name, separated by ";". -->
- Modules: `…`
- Contracts changed: none

## Risk flags
| Flag | Value | Notes |
|---|---|---|
| Security-sensitive | no | <!-- yes if any security question below is yes (AGENTS.md SEC-1) --> |
| Public API / contract change | no | |
| Data schema / migration | no | <!-- reversible? --> |
| New dependencies | none | <!-- name@version — purpose, alternatives, licence, maintenance --> |
| Breaking change | no | |

Security questions (SEC-1). Answer each from what the change does, never from file names, with a one-line reason:
- Authentication (sign-in, sessions, tokens): no — <reason>
- Authorization or data scoping (which user, organisation or tenant may read or change which data; what a response exposes): no — <reason>
- Input from outside a trust boundary (requests, uploads, webhooks, imported files, messages): no — <reason>
- Secrets, credentials, crypto or permissions: no — <reason>

## PRD alignment
<!-- PRD goals/capabilities this serves (G-/C- ids from docs/PRD.md); user-flow steps implemented or changed (F-n); non-goal conflicts (each must be an explicit assumption in the spec); proposed PRD changes or "none". -->
- Serves:
- Flow steps implemented/changed: <F-n steps> / none
- Non-goal conflicts: none
- Proposed PRD changes: none

## Decisions
<!-- ADR drafts (status Proposed) created for this task, or "None". -->
None

## Test plan
<!-- The test budget the user approves. One row per test; default ONE test per AC.
     Every test is tagged [{{slug}}:AC-n] exactly once. Level: unit | integration | e2e. Tier: fast | slow. -->
| AC | Test name | Level | Tier | Location |
|---|---|---|---|---|
| AC-1 | | integration | fast | |

Justified exceptions (> 1 test per AC): none

## Implementation phases
<!-- One fresh software engineer per phase. Every phase leaves the codebase green. ≤ 5 steps per phase, one commit per step.
     A behavior step starts by writing its AC test and recording it failing with .prompt-and-pray/bin/red, before any implementation (TEST-4). -->

### Phase 1: <name>
- [ ] 1.1 <what> — ACs: AC-1 — files: `…` — commit: `feat(<scope>): …`
- [ ] 1.2

## Documentation updates
- [ ] docs/architecture.md: <section(s) to update — last step of the last phase> / no structural change (reason)
- [ ] README: n/a
- [ ] Glossary: add <(new) terms from the spec> in step <n.m> / n/a (no new terms)
- [ ] ADR status → Accepted: n/a

## Rollback / safety
<!-- How to undo: "revert the PR" for simple changes; feature flag; migration down-path. -->
Revert the PR.
