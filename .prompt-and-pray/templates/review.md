# Code review | Security review: {{slug}}

## Round N — YYYY-MM-DD
**Verdict:** PASS | CHANGES_REQUIRED  ·  blocker: 0 · major: 0 · minor: 0 · nit: 0
**Diff:** `main...<branch>` @ `<sha>`  ·  **Trigger (security only):** <why>

### Findings
| ID | Severity | Category | Location | Finding | Evidence | Suggested fix | Resolution |
|---|---|---|---|---|---|---|---|
| R-1 | major | | `path:42` | | | | open / fixed in abc1234 / disputed: … |

<!-- Category is one value from: correctness · tests · security · design · scope · docs · style ·
plan-mismatch. `/metrics` tallies findings by it, matching the header name (not the position), so
keep the column and its name; a row without it counts as `uncategorized`. Severity is one of
blocker · major · minor · nit. Keep the `**Verdict:**` line in the shape above: `/metrics` reads
the counts from it. -->

### Traceability (.prompt-and-pray/bin/trace-ac)
```
<output>
```

### Scope check
<!-- Changed files vs plan "Affected areas"; unplanned changes; deviations logged? -->

### Checklist
- [ ] Spec conformance (every AC, edge and error case)
- [ ] Each planned test exists and genuinely verifies its AC
- [ ] Scope matches plan; deviations logged
- [ ] Correctness (errors, boundaries, concurrency, resources, compatibility)
- [ ] Quality rules AGENTS.md §6 / project rules in AGENTS.md
- [ ] Test quality (behavior-level, boundary mocks, tier, determinism)
- [ ] Docs (docs/architecture.md matches the diff, README, ADR status; PRD untouched)
- [ ] Glossary (`glossary check <task>` passes; identifiers use glossary code names)

<!-- Later rounds: append "## Round N"; update the Resolution column of earlier findings. -->
