# ai-workflow changelog

Versions of the starter itself. `/update` shows the entries between the installed and the new version.
Semver: MAJOR = breaking change to the workflow, the commands contract or file layout (read before updating);
MINOR = new capability; PATCH = fixes and wording.

## 1.0.1 — 2026-12-06
- Fix: remove `Write(...)` ask rules from `.claude/settings.json`; they never match (the `Edit(...)` rules cover all file edits).

## 1.0.0 — 2026-12-06
- Initial release: orchestrator + 6 subagents, BDD with test budget and `trace-ac`, two checkpoints,
  guard hooks, commands contract with `/bootstrap`, ADR/glossary/lessons/`/cleanup`, `/update` with managed block in AGENTS.md.
