#!/usr/bin/env bash
# PreToolUse(Read|Edit|Write|MultiEdit|NotebookEdit) guard (AGENTS.md §10).
# Blocks access to secret files, edits of git internals, and edits of starter-managed files.
# Exit 2 = block.
set -uo pipefail

if ! command -v jq >/dev/null 2>&1; then
  echo "BLOCKED: safety hooks need 'jq' (install it, e.g. apt install jq / brew install jq)." >&2
  exit 2
fi

input=$(cat)
tool=$(jq -r '.tool_name // empty' <<<"$input")
path=$(jq -r '.tool_input.file_path // .tool_input.notebook_path // empty' <<<"$input")
[ -z "$path" ] && exit 0

block() {
  echo "BLOCKED by guard-files: $1 ($path). Rule: AGENTS.md §10 Safety. Do not try to bypass this." >&2
  exit 2
}

name=${path##*/}

case "$name" in
  .env.example|.env.sample|.env.template|.env.dist) ;;
  .env|.env.*) block "secrets file" ;;
  *.pem|*.key|*.p12|*.pfx|id_rsa*|id_ed25519*|id_ecdsa*) block "private key / certificate" ;;
  .npmrc|.pypirc|.netrc|credentials|credentials.json) block "credentials file" ;;
esac

case "$path" in
  */secrets/*|secrets/*) block "secrets directory" ;;
esac

[ "$tool" = "Read" ] && exit 0

case "$path" in
  */.git/*|.git/*) block "editing git internals" ;;
esac

# Tool-written evidence: only .ai-workflow/bin/task-event and .ai-workflow/bin/red append to these (FLOW-6, TEST-4).
case "$path" in
  */docs/tasks/*/events.log|docs/tasks/*/events.log|*/docs/tasks/*/red.log|docs/tasks/*/red.log)
    block "tool-written log; only .ai-workflow/bin/task-event and .ai-workflow/bin/red write it" ;;
esac

# Starter-managed files are read-only in projects (they change only via /update).
# Not enforced in the upstream starter repository itself (.ai-workflow/IS_UPSTREAM).
root=${CLAUDE_PROJECT_DIR:-$(pwd)}
manifest="$root/.ai-workflow/manifest"
if [ -f "$manifest" ] && [ ! -e "$root/.ai-workflow/IS_UPSTREAM" ]; then
  rel=${path#"$root"/}
  while read -r kind pat _; do
    case "$kind" in ''|\#*) continue ;; esac
    # shellcheck disable=SC2053
    if [[ "$rel" == $pat ]]; then
      if [ "$kind" = managed ]; then
        echo "BLOCKED by guard-files: $rel is managed by the ai-workflow starter and read-only in this project." >&2
        echo "Put project-specific rules in AGENTS.md §13, or add a new project-owned file (e.g. .claude/skills/<new-name>/). Starter files change only via /update." >&2
        exit 2
      fi
      break
    fi
  done < "$manifest"
fi

exit 0
