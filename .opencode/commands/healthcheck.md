---
description: "Check whether this project's configuration matches what the prompt-and-pray workflow needs (tools, starter files, rulebook consistency, PRD/stack readiness, commands contract, guard plugin, permissions, knowledge base, CI) and explain how to fix each problem."
agent: delivery-lead
---

> **Implements AGENTS.md rules:** checks every rule that has a ⚙ / 🔒 / 🧪 tag, and the consistency of all rule IDs. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

1. Run `.prompt-and-pray/bin/healthcheck`. It is read-only and deterministic; do not repeat its checks by hand.
2. Report to the user, in their language:
   - the summary line (passed / warnings / failures)
   - every **FAIL** first, then every **WARN**, each with its rule ID, what it means in one sentence, and the fix:

| Problem | Fix |
|---|---|
| Starter files missing or edited locally, markers broken, agent tooling missing | `/workflow-update`: restores the starter part, overwriting local edits (SAFE-4). Project needs go to AGENTS.md §13 |
| No `.prompt-and-pray/lock` or checksums | `/workflow-update <starter-git-url>` once |
| Preflight fails, scripts not configured, §12 empty, CI setup missing | `/bootstrap` |
| `jq` / `gh` / `node` missing or gh not authenticated | Install the tool, or have the user run `gh auth login` in a terminal |
| Plugin file or permission rule missing | `/workflow-update` (`opencode.json` is merged from the starter) |
| Undefined rule IDs referenced, §13 overriding unknown rules | Fix the reference in the project-owned file or in §13; if it is in a starter file, report it as a starter bug |
| Cleanup due, AGENTS.md or architecture.md too long | `/cleanup` |
| Glossary never synced or PRD changed since the last sync (KB-7) | `/glossary sync` |
| Glossary rows malformed or duplicate, unused terms, stale code names, implemented tasks' terms missing (KB-7) | `/glossary check` lists the fixes; unused terms and stale code names also go away with `/cleanup` |
| Blocked tasks | `/resume <slug>` |
| `.gitignore` incomplete, knowledge-base files missing | Small project-owned fix: offer to do it |

3. **Do not fix anything automatically.** Offer the fixes. Project-owned fixes (for example `.gitignore`, a missing `docs/architecture.md`, a §13 reference) can be applied after the user agrees, on a `chore/healthcheck-fixes` branch with a PR. Starter files are never fixed by hand; they are fixed by `/workflow-update`.
4. If everything passes, say so in one line.
