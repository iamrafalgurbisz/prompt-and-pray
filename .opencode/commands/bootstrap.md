---
description: "One-time setup of a project that uses this starter - write the required PRD (docs/PRD.md) with the user, pick or detect the stack, implement the scripts/* commands contract, fill AGENTS.md section 12, CI, permissions and gitignore. Arguments: [stack description, e.g. 'TypeScript + Next.js + pnpm + vitest']"
agent: delivery-lead
---

> **Implements AGENTS.md rules:** KB-1, KB-3, KB-4, KB-7, CMD-3, FLOW-2. Rules are defined only in AGENTS.md; this file describes the procedure. On any conflict, AGENTS.md wins.

Arguments: `$ARGUMENTS`

This is a setup task, **not** a `/task`. Asking the user questions is allowed here.

## 0. PRD (required: docs/PRD.md)
`/task` will not start without a filled-in PRD (`.prompt-and-pray/bin/preflight`). The PRD and the stack are decided together, because the product shapes the stack choice.
1. If `docs/PRD.md` is already filled in (no `PRD:TEMPLATE` line), read it, confirm with the user in one line that it is current, and continue.
2. Otherwise, build it **with the user**. The user owns the PRD; you only ask and write down.
   - Ask about the required sections, in one or two messages: problem, target users, goals with success metrics, non-goals, core capabilities (must/should/could), and **user flows**: 3–10 key journeys such as "F1 Recruiter publishes an offer: logs in → creates offer → previews → publishes → offer visible on the board". For a library, CLI or service, these are the caller's main usage paths. Ask about constraints and open questions too. If the user already described the product (in `$ARGUMENTS` or the conversation), draft from that and ask only about the gaps.
   - Do not invent product facts. Anything the user leaves open goes to "Open questions", not into goals or capabilities.
   - Write `docs/PRD.md` from the template structure, delete the `PRD:TEMPLATE` line, show it to the user, and apply their corrections. Editing the PRD asks the user for permission; that is intended.
3. Make sure `docs/architecture.md` exists. It stays **empty**: agents fill it task by task.
4. **Glossary (KB-7):** seed `docs/domain/glossary.md` from the PRD exactly as `/glossary sync` does (its steps 2–4: domain terms with the PRD's definitions, `glossary stamp`, `glossary check`). Show the terms to the user together with the PRD; they correct names now, before code uses them.

## 1. Determine the stack
1. Detect what is already in the repo: `package.json`, lockfiles, `pyproject.toml`, `requirements*.txt`, `go.mod`, `Cargo.toml`, `pom.xml`, `build.gradle*`, `*.csproj`/`*.sln`, `Gemfile`, `composer.json`, `mix.exs`, `deno.json`, `Dockerfile`, and existing linter/formatter/test configs.
2. Combine what you found with `$ARGUMENTS` and with the PRD (platforms, constraints, scale). If anything is still missing (language/runtime version, package manager, framework, test runner, formatter, linter, type checker, build), ask the user **in one message**. Recommend current, mainstream defaults for that ecosystem so they can just accept.
3. Look up the current official docs for each chosen tool and its recommended setup for the version in use. Do not rely on memory for config formats.

## 2. Propose and confirm
Show one table and wait for a single confirmation:

| Contract | Command | Notes |
|---|---|---|
| `scripts/format [files…]` / `--check` | … | |
| `scripts/lint` | … | |
| `scripts/typecheck` | … or `SKIP: n/a for <stack>` | |
| `scripts/test-fast [paths…]` | … | how slow tests are excluded |
| `scripts/test` | … | |
| `scripts/build` | … or `SKIP: n/a` | |
| Slow-test marker | e.g. pytest `@pytest.mark.slow`, vitest `*.slow.test.ts`, Go `testing.Short()` | |
| AC tag example | e.g. `it("applies discount [my-task:AC-1]", …)` | |

Also list any packages and config files you will add.

## 3. Implement (branch `chore/bootstrap`)
1. If on `main`, run `git switch -c chore/bootstrap` (an empty repo first needs an initial commit by the user: tell them).
2. Install the tools and add their config, keeping config minimal. Pin the toolchain version in the stack's version file (`.nvmrc`, `.python-version`, `rust-toolchain.toml`, …) so scripts, agents and CI all use the same version (CMD-5).
3. Implement each `scripts/*` and keep its contract (AGENTS.md §9):
   - remove the `NOT_CONFIGURED` marker line
   - keep `set -euo pipefail`, `cd "$(dirname "$0")/.."` and the `. scripts/lib/toolchain.sh` line (CMD-5). If the stack's tools come from a version manager it does not cover, add that setup to the scripts themselves, not to `~/.bashrc`.
   - `format` with file args formats only those files (used by the plugin after each edit; must be fast and quiet on success). With `--check` it only verifies.
   - `test-fast` with paths runs only those; without paths, runs all fast tests. It excludes slow tests.
   - A script that genuinely does not apply prints `SKIP: not applicable (<reason>)` and exits 0, without the marker.
   - Every script must exit 0 on a fresh project with no source or tests yet (for example, "no tests found" counts as success).
4. **Verify**: run every script plus `scripts/check`, and show their output. Fix until they pass. Then run it the way agents and CI do, without your interactive shell setup (CMD-5): `env -i HOME="$HOME" PATH=/usr/local/bin:/usr/bin:/bin bash --noprofile --norc -c scripts/check`. It must pass too; a "command not found" here means the toolchain is not reachable from `scripts/lib/toolchain.sh`.
5. Replace the `BOOTSTRAP:SETUP` line in `.github/workflows/check.yml` with toolchain setup, a dependency cache and install steps. Pin actions to major versions.
6. Extend `.gitignore` for the stack (build output, dependency directories, caches, coverage).
7. Replace the body of the **Stack & commands** section of AGENTS.md (keep the heading) with:
   - stack and versions, package manager, how to install, run and debug the app locally
   - the slow-test marker and the AC tag example in this language
   - project layout conventions, if any are decided
   - paths where any change needs a security review, as one line that `sec-check` reads (SEC-1). Ask the user, and suggest the code that enforces access: authentication, the data-access or tenancy layer, API handlers, billing, migrations. File-name words are not a trigger, so this list is where a project makes its known-sensitive code certain: ``- Security-sensitive paths: `src/auth/**`, `src/db/**`, `migrations/**` ``
8. opencode allows tools unless a rule says otherwise. If the stack has commands that should not run unattended (deploy, publish, production migrations), propose `permissions` rules for `opencode.json` with effect `ask` or `deny`. This needs the user's confirmation; it is an `ask` path.
9. If there is a GitHub remote, offer to require branches to be up to date before merging (GIT-7), so two parallel PRs are always tested together. This changes repository settings, so do it only after the user agrees: `gh api -X PUT repos/{owner}/{repo}/branches/main/protection` with `required_status_checks.strict=true` and the `check` workflow as the required check. On a plan where this is unavailable, tell the user and skip it.
10. Run `.prompt-and-pray/bin/preflight`. It must PASS.
11. Commit in logical steps (`docs(prd): …`, `docs(glossary): seed from the PRD`, `chore(bootstrap): …`). If a remote exists, push and open a PR, then hand it to the user. Otherwise tell the user the branch is ready.
