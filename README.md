# prompt-and-pray (starter repository)

The upstream repository of the **prompt-and-pray** starter: an agent-driven development workflow for [opencode](https://opencode.ai). Projects install it once and pull newer versions with `/workflow-update`.

- **Workflow guide** (for humans): [`.prompt-and-pray/README.md`](.prompt-and-pray/README.md)
- **Agent rules**: [`AGENTS.md`](AGENTS.md). §1–§11 sit between the `PROMPT-AND-PRAY` markers and are what projects receive; §12–§13 are a project template.
- **What belongs to the starter, and how updates treat it**: [`.prompt-and-pray/manifest`](.prompt-and-pray/manifest)

## Install into a project
```bash
git clone <this-repo-url> /tmp/prompt-and-pray
/tmp/prompt-and-pray/.prompt-and-pray/bin/sync --url <this-repo-url> --target <path-to-project>
```
Then, in the project: commit, start `opencode`, and run `/bootstrap <stack>`. It also creates the required `docs/PRD.md` with you.

## Update a project
In the project: `/workflow-update`. The URL and ref come from `.prompt-and-pray/lock`; pass a different URL or ref if needed. The starter part (the PROMPT-AND-PRAY block of AGENTS.md and the `managed` files) is **always overwritten** with upstream, with no preview or comparison. Project files are never touched. The result arrives as a PR.

## Upgrade a 2.x project
A project still on the ai-workflow 2.x layout (`.ai-workflow/`, the `ai-workflow` plugin, the `AI-WORKFLOW` block of AGENTS.md) cannot use `/workflow-update`: it would insert a second AGENTS block and leave the old files behind. Run the one-shot migration from a checkout of this (renamed) starter:
```bash
git clone <this-repo-url> /tmp/prompt-and-pray    # once
git -C /tmp/prompt-and-pray pull                   # afterwards
/tmp/prompt-and-pray/.prompt-and-pray/bin/migrate-to-v3 --url <this-repo-url> --target <path-to-project>
```
It refuses a dirty tree, removes the old layout, syncs 3.x, commits once on `chore/prompt-and-pray-migrate-<date>` and opens the migration PR. `--target` defaults to the git root of the current directory. Run `opencode reload` or restart opencode after merging the PR.

## Developing the starter
This repository contains `.prompt-and-pray/IS_UPSTREAM`, so the read-only guard is off here and `sync` refuses to run. To release a change:
1. Edit the files, keeping the manifest in sync when you add, rename or remove starter files.
2. Bump `.prompt-and-pray/VERSION` (semver: MAJOR = breaking change to workflow, contract or layout) and add a `CHANGELOG.md` entry.
3. Commit and push to `main`, or tag the release and let projects use `--ref <tag>`.

This README is not part of the starter and is never copied into projects.

## Licence
MIT — see [LICENSE](LICENSE). The vendored skill in `.opencode/skills/frontend-design` is
Anthropic's, under Apache-2.0, with its own `LICENSE.txt` and `ORIGIN.md` alongside it.
