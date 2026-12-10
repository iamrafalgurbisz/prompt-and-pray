# 0005. opencode as the only agent tool

- **Status:** Accepted
- **Date:** 2026-12-08
- **Task:** n/a
- **Supersedes:** the Claude Code specifics of [ADR-0002](0002-agent-driven-development-workflow.md); its process stays in force

## Context
The starter was written for Claude Code. Its maintainer now works only in opencode.

## Decision
- The starter targets opencode 2 natively: `AGENTS.md`, `opencode.json` and `.opencode/` (agents, commands, one plugin). There are no adapters and no second tool's files.
- Skills became commands, because the user starts every one of them by name.
- Shell hooks became one plugin. What it blocks lives in `.opencode/lib/guard.mjs`, which the healthcheck can run on its own.
- Agents carry industry role names. The main session is a named primary agent, `delivery-lead`.
- Models are pinned per agent: DeepSeek via OpenRouter for the lead, analyst and engineer; Claude Sonnet via the user's Claude Code login for design and all reviews.

## Consequences
- Projects on 1.x switch tools when they update (MAJOR).
- `/task` and `/resume` are registered by the plugin, not as command files, because only a plugin command can refuse to run.
- opencode allows tools by default, so unlisted shell commands no longer prompt. The guards and deny rules are the limit.
- `/status` and `/update` are taken by opencode; they are `/task-status` and `/workflow-update`.

## Alternatives considered
| Option | Why not chosen |
|---|---|
| Keep `.claude/` and add an opencode adapter layer | Two sets of files to keep consistent for a tool no longer used |
| Plugin that calls the old shell hooks with Claude-style JSON | An adapter in disguise |
