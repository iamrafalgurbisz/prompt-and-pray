#!/usr/bin/env bash
# PreToolUse(Bash) guard. Stack-agnostic safety net (AGENTS.md §10).
# Exit 2 blocks the command; stderr is shown to the agent.
# Best-effort pattern matching: a safety net, not a sandbox.
set -uo pipefail

if ! command -v jq >/dev/null 2>&1; then
  echo "BLOCKED: safety hooks need 'jq' (install it, e.g. apt install jq / brew install jq)." >&2
  exit 2
fi

input=$(cat)
cmd=$(jq -r '.tool_input.command // empty' <<<"$input")
cwd=$(jq -r '.cwd // empty' <<<"$input")
[ -z "$cmd" ] && exit 0
[ -z "$cwd" ] && cwd=${CLAUDE_PROJECT_DIR:-$PWD}

block() {
  {
    echo "BLOCKED by guard-bash: $1"
    echo "Rule: AGENTS.md §10 Safety. Do not try to bypass this; change the approach or report to the user."
  } >&2
  exit 2
}

branch=$(git -C "$cwd" rev-parse --abbrev-ref HEAD 2>/dev/null || true)
on_protected=false
case "$branch" in main|master) on_protected=true ;; esac

flat=$(printf '%s' "$cmd" | tr '\n' ' ')

# --- whole-command checks -------------------------------------------------
if grep -qE '(curl|wget)[^|]*\|[[:space:]]*(sudo[[:space:]]+)?(ba|z|da)?sh([[:space:]]|$)' <<<"$flat"; then
  block "piping a download into a shell"
fi
if grep -qE '((^|[[:space:]0-9&])>>?|tee([[:space:]]+-a)?[[:space:]])[[:space:]]*[^[:space:]|;&<>`]*(events|red)\.log([[:space:];|&)`]|$)' <<<"$flat"; then
  block "writing a tool-written log by hand (events.log / red.log are appended only by .ai-workflow/bin/task-event and .ai-workflow/bin/red)"
fi
if grep -qE -- '--no-verify' <<<"$flat"; then
  block "--no-verify (hooks/checks must not be skipped)"
fi

# --- secret files -----------------------------------------------------------
while IFS= read -r envfile; do
  [ -z "$envfile" ] && continue
  case "$envfile" in
    .env.example|.env.sample|.env.template|.env.dist) ;;
    *) block "access to a secrets file '$envfile' (only .env.example/.sample/.template/.dist are allowed)" ;;
  esac
done < <(grep -oE '(^|[[:space:]/=<>"'"'"'])\.env(\.[A-Za-z0-9_-]+)?' <<<"$flat" \
         | grep -oE '\.env(\.[A-Za-z0-9_-]+)?')
if grep -qE '(id_rsa|id_ed25519|id_ecdsa)([^.a-z]|$)|\.(pem|p12|pfx|key)([[:space:]"'"'"';|&)]|$)' <<<"$flat"; then
  block "access to a private key / certificate file"
fi

# --- per-segment checks -----------------------------------------------------
# Split on ; && || | and newlines (quotes are not parsed: best effort).
segments=$(printf '%s\n' "$cmd" | sed -E 's/(\&\&|\|\||;|\|)/\n/g')

while IFS= read -r seg; do
  seg=$(sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//' <<<"$seg")
  [ -z "$seg" ] && continue
  read -ra t <<<"$seg"
  n=${#t[@]}

  # strip leading env assignments / env / command / time
  i=0
  while [ $i -lt $n ]; do
    case "${t[$i]}" in
      *=*|env|command|time|nohup) i=$((i+1)) ;;
      *) break ;;
    esac
  done
  [ $i -ge $n ] && continue
  prog=${t[$i]##*/}

  case "$prog" in
    sudo|doas) block "privilege escalation ($prog)" ;;
    printenv) block "dumping environment variables (may contain secrets)" ;;
    env) [ $((i+1)) -ge $n ] && block "dumping environment variables (may contain secrets)" ;;
  esac

  # rm -r on dangerous targets
  if [ "$prog" = rm ]; then
    recursive=false
    for ((j=i+1; j<n; j++)); do
      case "${t[$j]}" in
        --recursive|-r|-R) recursive=true ;;
        --*) ;;
        -*[rR]*) recursive=true ;;
      esac
    done
    if $recursive; then
      for ((j=i+1; j<n; j++)); do
        a=${t[$j]//\"/}; a=${a//\'/}
        case "$a" in
          -*) continue ;;
          /|/\*|'~'|'~/'|'~/*'|'$HOME'|'$HOME/'|'${HOME}'|'${HOME}/'|.|./|./\*|..|../*|\*|.git|./.git|.git/|/[!/]*)
            # absolute paths are allowed only inside the project dir or /tmp
            if [[ "$a" == /* && "$a" != "/" && "$a" != "/*" ]]; then
              case "$a" in
                "$cwd"/?*|"${CLAUDE_PROJECT_DIR:-/nonexistent}"/?*|/tmp/?*) continue ;;
              esac
            fi
            block "recursive rm of a dangerous target: $a"
            ;;
        esac
      done
    fi
  fi

  # gh
  if [ "$prog" = gh ]; then
    sub="${t[$((i+1))]:-} ${t[$((i+2))]:-}"
    case "$sub" in
      "pr merge"*) block "merging PRs is the user's job" ;;
      "repo delete"*|"repo archive"*|"release delete"*) block "destructive gh command ($sub)" ;;
    esac
  fi

  # git
  if [ "$prog" = git ]; then
    j=$((i+1))
    while [ $j -lt $n ]; do
      case "${t[$j]}" in
        -C|-c|--git-dir|--work-tree|--namespace) j=$((j+2)) ;;
        -*) j=$((j+1)) ;;
        *) break ;;
      esac
    done
    [ $j -ge $n ] && continue
    sub=${t[$j]}
    rest=("${t[@]:$((j+1))}")
    reststr=" ${rest[*]:-} "

    case "$sub" in
      push)
        grep -qE ' (-f|--force|--force-with-lease(=[^ ]*)?|--force-if-includes|--mirror|--delete|-d|--prune) ' <<<"$reststr" \
          && block "force/destructive push"
        grep -qE ' \+[^ ]+' <<<"$reststr" && block "force push via +refspec"
        grep -qE ' ([^ ]*:)?(refs/heads/)?(main|master) ' <<<"$reststr" && block "push to main/master"
        grep -qE ' :[^ ]+' <<<"$reststr" && block "deleting a remote branch"
        nonopt=0
        for a in "${rest[@]}"; do [[ "$a" != -* ]] && nonopt=$((nonopt+1)); done
        if $on_protected && [ $nonopt -le 1 ]; then block "push while on $branch"; fi
        ;;
      commit)
        $on_protected && block "commit on $branch (work on a task branch: AGENTS.md §5)"
        for a in "${rest[@]}"; do
          [[ "$a" =~ ^-[a-zA-Z]*n[a-zA-Z]*$ ]] && block "commit -n (no-verify)"
        done
        ;;
      merge|rebase|cherry-pick|revert|am)
        $on_protected && block "$sub on $branch"
        ;;
      reset)
        grep -qE ' --(hard|merge|keep) ' <<<"$reststr" && block "git reset --hard/--merge/--keep (destroys work)"
        ;;
      clean)
        grep -qE ' -[a-zA-Z]*f' <<<"$reststr" && block "git clean -f (deletes untracked files)"
        ;;
      checkout|restore)
        # `git restore --staged .` only unstages: allowed.
        if ! { [ "$sub" = restore ] && grep -qE ' (--staged|-S) ' <<<"$reststr" && ! grep -qE ' (--worktree|-W) ' <<<"$reststr"; }; then
          for a in "${rest[@]}"; do
            case "$a" in .|./|'*'|:/) block "discarding all working-tree changes (git $sub $a)" ;; esac
          done
        fi
        if [ "$sub" = checkout ] && grep -qE ' (-f|--force) ' <<<"$reststr"; then block "git checkout --force"; fi
        ;;
      branch)
        grep -qE ' (-D|--delete --force|-f|--force) ' <<<"$reststr" && block "force-deleting/overwriting a branch"
        grep -qE ' (-d|--delete|-m|-M) .*(main|master)( |$)' <<<"$reststr" && block "deleting/renaming main/master"
        ;;
      filter-branch|filter-repo|replace|gc|prune|update-ref)
        block "history-rewriting / object-pruning git command ($sub)"
        ;;
      reflog)
        grep -qE ' (expire|delete) ' <<<"$reststr" && block "git reflog $sub-operation"
        ;;
      stash)
        grep -qE ' (clear|drop) ' <<<"$reststr" && block "dropping stashes"
        ;;
      worktree)
        grep -qE ' remove .*(-f|--force)' <<<"$reststr" && block "forced worktree removal"
        ;;
    esac
  fi
done <<<"$segments"

exit 0
