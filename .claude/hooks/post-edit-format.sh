#!/usr/bin/env bash
# PostToolUse(Edit|Write|MultiEdit): format the edited file via the commands contract.
# Stack-agnostic: delegates to scripts/format (a no-op until /bootstrap configures it).
# Never blocks; formatting problems surface later in scripts/check.
set -uo pipefail

command -v jq >/dev/null 2>&1 || exit 0
input=$(cat)
file=$(jq -r '.tool_input.file_path // empty' <<<"$input")
[ -z "$file" ] && exit 0
[ -f "$file" ] || exit 0

root=${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}
fmt="$root/scripts/format"
[ -x "$fmt" ] || exit 0
grep -q 'NOT_CONFIGURED' "$fmt" && exit 0

# Only format files inside the project, never task docs mid-write noise.
case "$file" in "$root"/*|[!/]*) ;; *) exit 0 ;; esac

timeout 30 "$fmt" "$file" >/dev/null 2>&1 || true
exit 0
