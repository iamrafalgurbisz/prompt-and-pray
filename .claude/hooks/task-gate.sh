#!/usr/bin/env bash
# UserPromptSubmit hook: enforces FLOW-2 (AGENTS.md). A prompt starting with /task is blocked
# unless .ai-workflow/bin/preflight passes (PRD complete, stack configured).
# Exit 2 = block the prompt; stderr is shown to the user.
set -uo pipefail
command -v jq >/dev/null 2>&1 || exit 0   # guard-bash already reports missing jq

input=$(cat)
prompt=$(jq -r '.prompt // empty' <<<"$input")
[[ "$prompt" =~ ^[[:space:]]*/task([[:space:]]|$) ]] || exit 0

root=${CLAUDE_PROJECT_DIR:-$(pwd)}
if [ -e "$root/.ai-workflow/IS_UPSTREAM" ]; then
  echo "BLOCKED (FLOW-2): this is the ai-workflow starter repository; /task is for projects that use the starter." >&2
  exit 2
fi
pf="$root/.ai-workflow/bin/preflight"
if [ ! -x "$pf" ]; then
  echo "BLOCKED (FLOW-2): .ai-workflow/bin/preflight is missing. Run /healthcheck, or /update to restore starter files." >&2
  exit 2
fi
if ! out=$("$pf" 2>&1); then
  {
    echo "BLOCKED (FLOW-2): /task needs a complete PRD and a configured stack."
    printf '%s\n' "$out" | tail -n +2
    echo "Run /bootstrap first."
  } >&2
  exit 2
fi
exit 0
