# ai-workflow (starter repository)

The upstream repository of the **ai-workflow** starter: an agent-driven development workflow for [opencode](https://opencode.ai). Projects install it once and pull newer versions with `/workflow-update`.

- **Workflow guide** (for humans): [`.ai-workflow/README.md`](.ai-workflow/README.md)
- **Agent rules**: [`AGENTS.md`](AGENTS.md). §1–§11 sit between the `AI-WORKFLOW` markers and are what projects receive; §12–§13 are a project template.
- **What belongs to the starter, and how updates treat it**: [`.ai-workflow/manifest`](.ai-workflow/manifest)

## Install into a project
```bash
git clone <this-repo-url> /tmp/ai-workflow
/tmp/ai-workflow/.ai-workflow/bin/sync --url <this-repo-url> --target <path-to-project>
```
Then, in the project: commit, start `opencode`, and run `/bootstrap <stack>`. It also creates the required `docs/PRD.md` with you.

## Update a project
In the project: `/workflow-update`. The URL and ref come from `.ai-workflow/lock`; pass a different URL or ref if needed. The starter part (the AI-WORKFLOW block of AGENTS.md and the `managed` files) is **always overwritten** with upstream, with no preview or comparison. Project files are never touched. The result arrives as a PR.

## Developing the starter
This repository contains `.ai-workflow/IS_UPSTREAM`, so the read-only guard is off here and `sync` refuses to run. To release a change:
1. Edit the files, keeping the manifest in sync when you add, rename or remove starter files.
2. Bump `.ai-workflow/VERSION` (semver: MAJOR = breaking change to workflow, contract or layout) and add a `CHANGELOG.md` entry.
3. Commit and push to `main`, or tag the release and let projects use `--ref <tag>`.

This README is not part of the starter and is never copied into projects.
