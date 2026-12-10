# 0002. Agent-driven development workflow

- **Status:** Accepted
- **Date:** 2026-12-05
- **Task:** n/a
- **Supersedes:** n/a

## Context
Development is done mainly by AI coding agents (Claude Code). We want high autonomy with as few human interruptions as possible, but predictable results, a controlled test suite size and an auditable history.

## Decision
We will use the workflow defined in `AGENTS.md`:
- The main session is an orchestrator that delegates the stages to specialized subagents (researcher, architect, plan-reviewer, developer per phase, code-reviewer, conditional security-reviewer). The agents communicate through files in `docs/tasks/<task>/`.
- There are exactly two human checkpoints: plan approval and PR review. In between, a deviation policy defines what agents decide on their own and what stops the work.
- Testing is BDD-style: Given/When/Then acceptance criteria with IDs, an approved test plan that acts as a budget, red → green per AC, and a mechanical traceability check (`.prompt-and-pray/bin/trace-ac`).
- Tooling goes through a stack-agnostic commands contract (`scripts/*`) that `/bootstrap` implements per project. Safety is enforced by hooks.
- Knowledge persists through ADRs, a domain glossary, the task log and user-approved lessons learned, and is pruned by `/cleanup`.

## Consequences
- Every change, however small, carries spec, plan and report overhead. Artifacts scale down with task size, but they are never skipped.
- The user's attention is concentrated in two places, so the plan must be complete and the report honest.
- The test suite grows only through approved test plans.
- `AGENTS.md` is the single source of truth. Tool-specific configuration in `.claude/` only implements it.

## Alternatives considered
| Option | Pros | Cons | Why not chosen |
|---|---|---|---|
| Single agent, no stages | Fast, simple | Context bloat, no independent review, scope creep | Quality not predictable |
| Classic TDD per function | Strong feedback | Agents generate excessive, slow, implementation-coupled tests | Test-suite bloat |
| Approval at every stage | Maximum control | Constant interruptions | Defeats autonomy |
