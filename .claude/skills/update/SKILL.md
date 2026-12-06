---
name: update
description: Update the ai-workflow starter files in this project from an upstream git repository - merges only the starter-managed part (the AI-WORKFLOW block of AGENTS.md and files listed in .ai-workflow/manifest), keeps everything project-specific, delivers the result as a PR.
argument-hint: "[git-url] [ref]   (default: url/ref from .ai-workflow/lock)"
disable-model-invocation: true
---

Arguments: `$ARGUMENTS`

This is a maintenance command, **not** a `/task`. You may ask the user questions. The engine is `.ai-workflow/bin/sync`. Do not edit starter-managed files by hand except to resolve conflicts reported by sync.

## 1. Preflight
1. If this repository contains `.ai-workflow/IS_UPSTREAM`, it is the starter itself, so updating does not apply. Tell the user and stop.
2. The working tree must be clean (`git status --porcelain`). If it is not, ask the user what to do and stop.
3. Work out the source:
   - URL: the first argument, otherwise `url=` in `.ai-workflow/lock`. If neither exists, ask the user for the starter repository URL.
   - ref: the second argument, otherwise `ref=` in the lock, otherwise `main`.
4. From `main`, run `git pull --ff-only` (if there is a remote), then `git switch -c chore/ai-workflow-update-YYYY-MM-DD`.

## 2. Preview
1. Run `.ai-workflow/bin/sync --url <url> --ref <ref> --dry-run`.
2. If it reports "already up to date", tell the user, delete the branch, and stop.
3. Show the user the changelog entries between the installed and the new version. Get them with `git clone --quiet --bare <url>` into a temporary directory under the scratchpad or `$TMPDIR`, then `git show <ref>:.ai-workflow/CHANGELOG.md`.
4. If the new **MAJOR** version differs from the installed one, list the breaking notes and ask the user to confirm before continuing. Otherwise continue without asking.

## 3. Apply
1. Run `.ai-workflow/bin/sync --url <url> --ref <ref>`.
2. Handle each reported item:
   - **ADDED / UPDATED / MERGED / SEEDED / DELETED**: nothing to do.
   - **CONFLICT** (a starter file that the project had modified): resolve the `<<<<<<<` markers. Starter files are read-only in projects, so the default resolution is the **upstream** side. If the project side holds a real project need, move that need into AGENTS.md §13 (or a new project-owned file) and take upstream. If a resolution is not obvious, ask the user.
   - **REPLACED** (`<file>.local` saved): compare the two. Move any project-specific intent to §13 or a project file, then delete `<file>.local`.
   - **OVERWROTE** (someone edited the AI-WORKFLOW block of AGENTS.md; `AGENTS.md.local` saved): move those edits below the `AI-WORKFLOW:END` marker (§12/§13), then delete `AGENTS.md.local`.
   - **MANUAL**: for example, AGENTS.md without markers. Put the upstream block (from `AGENTS.md.ai-workflow-new`) at the top of AGENTS.md, move the existing project content below the END marker into §12/§13, and delete the helper file.
   - **KEPT** (removed upstream but modified locally): ask the user whether to delete it or keep it as a project file.
   No `*.local` or `*.ai-workflow-new` files may remain.

## 4. Verify
1. `bash -n` on every changed shell script, and `jq . .claude/settings.json`.
2. Run `.ai-workflow/bin/cleanup-check` and `scripts/check`. Both must run. A failure caused by the update must be fixed or reported.
3. AGENTS.md: §12 and §13 are unchanged compared with `main` (`git diff main -- AGENTS.md` shows changes only inside the AI-WORKFLOW block).
4. Read the new or changed agent and skill files briefly. If upstream changed something that conflicts with a §13 project rule, list it for the user. Do not change either side.

## 5. Deliver
1. Commit: `chore(ai-workflow): update starter to v<new> (<short-sha>)`. Put the sync report and the changelog excerpt in the body.
2. Push and open a PR. The body contains the version change, the changelog entries, the sync report, how each conflict was resolved, and anything that needs the user's decision.
3. Tell the user in their language: what changed, what to look at, and the PR link. The update takes effect when they merge. Agents and skills load at session start, so the user should restart Claude Code after merging.
