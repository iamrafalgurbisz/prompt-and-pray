#!/usr/bin/env bash
# UserPromptSubmit hook. Blocks (exit 2, reason on stderr):
#   /task           while preflight fails (FLOW-2)
#   /task B-n       while the item's dependencies have no approved plan yet (FLOW-10)
#   /resume [slug]  for a waiting task whose dependencies are still not satisfied (FLOW-10, FLOW-11)
# Notes (exit 0, stdout added to Claude's context):
#   /task           when this worktree already has an active task (GIT-2: /task then runs it in a new worktree)
set -uo pipefail
command -v jq >/dev/null 2>&1 || exit 0   # guard-bash already reports missing jq

input=$(cat)
prompt=$(jq -r '.prompt // empty' <<<"$input")
root=${CLAUDE_PROJECT_DIR:-$(pwd)}
bin="$root/.ai-workflow/bin"
block() { printf '%s\n' "$@" >&2; exit 2; }

if [[ "$prompt" =~ ^[[:space:]]*/task([[:space:]]+(.*))?$ ]]; then
  arg=$(sed -E 's/^[[:space:]]+|[[:space:]]+$//g' <<<"${BASH_REMATCH[2]:-}")
  [ -e "$root/.ai-workflow/IS_UPSTREAM" ] && block "BLOCKED (FLOW-2): this is the ai-workflow starter repository; /task is for projects that use the starter."
  [ -x "$bin/preflight" ] || block "BLOCKED (FLOW-2): .ai-workflow/bin/preflight is missing. Run /healthcheck, or /update to restore starter files."
  if ! out=$("$bin/preflight" 2>&1); then
    block "BLOCKED (FLOW-2): /task needs a complete PRD and a configured stack." "$(tail -n +2 <<<"$out")" "Run /bootstrap first."
  fi

  # One task per worktree: an unfinished task on the current branch means another session works here.
  cur=$(git -C "$root" rev-parse --abbrev-ref HEAD 2>/dev/null)
  if [ -n "$cur" ] && [ "$cur" != main ] && [ "$cur" != master ]; then
    for t in "$root"/docs/tasks/*/task.md; do
      [ -f "$t" ] || continue
      b=$(sed -n 's/^branch:[[:space:]]*//p' "$t" | head -1 | awk '{print $1}')
      s=$(sed -n 's/^status:[[:space:]]*//p' "$t" | head -1 | awk '{print $1}')
      if [ "$b" = "$cur" ] && [ "$s" != done ]; then
        # Not a block: /task moves the new task into its own worktree (Stage 0). stdout becomes context.
        echo "NOTE (GIT-2): this folder is busy with task '$(basename "$(dirname "$t")" | cut -c12-)' (status: $s) on branch $cur. Run the new task in its own worktree (/task Stage 0, step 3)."
        break
      fi
    done
  fi

  if [[ "$arg" =~ ^B-[0-9]+$ ]] && [ -x "$bin/deps" ]; then
    if ! out=$("$bin/deps" "$arg" --stage plan --no-fetch 2>&1); then
      block "BLOCKED (FLOW-10): $arg depends on work that has no approved plan yet." "$out" \
            "Start it once the dependency's plan is approved (its contracts are then frozen)."
    fi
  fi
  exit 0
fi

if [[ "$prompt" =~ ^[[:space:]]*/resume([[:space:]]+([a-z0-9-]+))?[[:space:]]*$ ]] && [ -x "$bin/deps" ]; then
  slug=${BASH_REMATCH[2]:-}
  cur=$(git -C "$root" rev-parse --abbrev-ref HEAD 2>/dev/null)
  for t in "$root"/docs/tasks/*/task.md; do
    [ -f "$t" ] || continue
    s=$(sed -n 's/^status:[[:space:]]*//p' "$t" | head -1 | awk '{print $1}')
    [ "$s" = waiting ] || continue
    tslug=$(sed -n 's/^slug:[[:space:]]*//p' "$t" | head -1 | awk '{print $1}')
    b=$(sed -n 's/^branch:[[:space:]]*//p' "$t" | head -1 | awk '{print $1}')
    if { [ -n "$slug" ] && [ "$tslug" = "$slug" ]; } || { [ -z "$slug" ] && [ "$b" = "$cur" ]; }; then
      if ! out=$("$bin/deps" "$(dirname "$t")" 2>&1); then
        block "BLOCKED (FLOW-10): task '$tslug' is still waiting." "$out" "Run /resume again when the dependency is ready (/board or /status shows it)."
      fi
    fi
  done
fi
exit 0
