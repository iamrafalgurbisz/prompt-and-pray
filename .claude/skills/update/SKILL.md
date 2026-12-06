---
name: update
description: Force-update the ai-workflow starter part of this project (the AI-WORKFLOW block of AGENTS.md and the files listed in .ai-workflow/manifest) to the upstream version. No preview, no comparison, no per-change decisions.
argument-hint: "[git-url] [ref]   (default: url/ref from .ai-workflow/lock)"
disable-model-invocation: true
---

> **Implements AGENTS.md rules:** SAFE-4. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

Arguments: `$ARGUMENTS`

The starter part of a project is not negotiable. It is always replaced with the upstream version. **Do not** show diffs, preview changes, compare versions, summarize the changelog, ask which changes to take, or keep or restore local edits to starter files. Project-specific content (AGENTS.md §12–§13, PRD, architecture, code, project-owned files) is never touched by the update, so there is nothing to decide.

1. If `.ai-workflow/IS_UPSTREAM` exists, this is the starter repository itself. Tell the user and stop.
2. Source: the URL is the first argument, otherwise `url=` in `.ai-workflow/lock`. The ref is the second argument, otherwise `ref=` in the lock, otherwise `main`. If no URL is known, ask the user for it. That is the only question allowed.
3. The working tree must be clean. If it is not, tell the user to commit or stash first, and stop.
4. From `main`: `git pull --ff-only` (if there is a remote), then `git switch -c chore/ai-workflow-update-YYYY-MM-DD`.
5. Run `.ai-workflow/bin/sync --url <url> --ref <ref>`. On a non-zero exit, report the error and stop.
6. Sanity check, without judging the content: `bash -n` on the changed shell scripts, `jq . .claude/settings.json`, and `scripts/check` runs. If the update breaks something mechanically (for example a script error), report it to the user as a problem in the starter. Do not patch starter files.
7. If nothing changed (`git status --porcelain` is empty apart from the lock), commit the lock only if it changed. Otherwise, delete the branch and tell the user the project is already on the latest starter.
8. Commit everything: `chore(ai-workflow): update starter to v<version> (<short-sha>)`. Push and open a PR whose body is the sync output. Tell the user the PR link, that it only contains starter files, and that Claude Code needs a restart after merging (agents, skills and hooks load at session start).
