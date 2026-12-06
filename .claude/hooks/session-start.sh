#!/usr/bin/env bash
# SessionStart: inject a short workflow context (stdout is added to the session context).
set -uo pipefail
root=${CLAUDE_PROJECT_DIR:-$(pwd)}
cd "$root" 2>/dev/null || exit 0

# CMD-5: give every later Bash call (orchestrator and subagents) the toolchain PATH that
# non-interactive shells miss (nvm & co. are only loaded by ~/.bashrc).
if [ -n "${CLAUDE_ENV_FILE:-}" ] && [ -f scripts/lib/toolchain.sh ]; then
  tc_path=$( . scripts/lib/toolchain.sh >/dev/null 2>&1; printf '%s' "$PATH" )
  [ -n "$tc_path" ] && printf 'export PATH=%q\n' "$tc_path" >> "$CLAUDE_ENV_FILE"
fi

branch=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "not a git repo")

echo "## Workflow context (from .claude/hooks/session-start.sh)"
echo "- You are the ORCHESTRATOR (AGENTS.md §1): delegate stages to subagents; code changes go through /task."
echo "- Current branch: $branch"
if [ -e .ai-workflow/IS_UPSTREAM ]; then
  echo "- This is the ai-workflow STARTER repository itself: starter files are editable here; bump .ai-workflow/VERSION and CHANGELOG.md for releases."
elif [ -f .ai-workflow/lock ]; then
  echo "- ai-workflow $(sed -n 's/^version=//p' .ai-workflow/lock) installed ($(sed -n 's/^updated=//p' .ai-workflow/lock)). Starter-managed files and the AI-WORKFLOW block of AGENTS.md are read-only; /update changes them."
else
  echo "- ai-workflow: no .ai-workflow/lock yet (installed by copying). Starter-managed files are read-only; run /update <starter-git-url> once to link this project to the upstream."
fi

if ! command -v jq >/dev/null 2>&1; then
  echo "- WARNING: 'jq' is not installed; safety hooks will block Bash/file tools until it is. Tell the user."
fi

if [ ! -e .ai-workflow/IS_UPSTREAM ] && [ -x .ai-workflow/bin/preflight ] && ! .ai-workflow/bin/preflight --quiet >/dev/null 2>&1; then
  echo "- NOT READY for /task (PRD and/or stack missing):"
  .ai-workflow/bin/preflight 2>/dev/null | tail -n +2 | sed 's/^/  /'
  echo "  → Suggest /bootstrap (it creates docs/PRD.md with the user and configures the stack)."
fi

if [ -x .ai-workflow/bin/tasks ]; then
  active=$(.ai-workflow/bin/tasks --active 2>/dev/null)
  if [ -n "$active" ]; then
    echo "- Active tasks (resume with /resume <slug>):"
    printf '%s\n' "$active" | sed 's/^/  /'
  fi
fi

if [ ! -e .ai-workflow/IS_UPSTREAM ] && [ -x .ai-workflow/bin/glossary ]; then
  g=$(.ai-workflow/bin/glossary check --quiet 2>/dev/null)
  if [ -n "$g" ]; then
    echo "- Glossary needs attention (KB-7); tell the user and suggest /glossary sync or /glossary check:"
    printf '%s\n' "$g" | sed 's/^/  /'
  fi
fi

if [ -x .ai-workflow/bin/cleanup-check ]; then
  .ai-workflow/bin/cleanup-check --quiet 2>/dev/null | sed 's/^/- /'
fi
exit 0
