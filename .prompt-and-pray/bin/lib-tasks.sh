# shellcheck shell=bash
# Shared helpers for agent tooling: find tasks and backlog items across ALL worktrees and local
# branches (not just the current checkout), so parallel work is visible everywhere (GIT-2, FLOW-10).
# Source it from a script whose working directory is the repo root.

# aw_field <name>: value of a "name: value" line from stdin, without a trailing "# comment"
aw_field() { sed -n "s/^$1:[[:space:]]*//p" | head -1 | sed -E 's/(^|[[:space:]]+)#.*$//; s/[[:space:]]+$//'; }

# aw_main_ref: the ref that represents "merged": origin/main, origin/master, main or master
aw_main_ref() {
  local r
  for r in origin/main origin/master main master; do
    git rev-parse --verify -q "$r^{commit}" >/dev/null && { echo "$r"; return 0; }
  done
  return 1
}

# aw_merged <task dir name>: is the task merged, i.e. is its task.md on the main ref?
#   A task is `done` from the moment its PR opens; merged tells the two apart.
aw_merged() {
  local ref; ref=$(aw_main_ref) || return 1
  git ls-tree -r --name-only "$ref" docs/tasks 2>/dev/null | grep -qE "(^|/)$1/task\.md$"
}

# aw_tasks: one line per task folder, "<name>\t<loc>\t<label>", deduplicated by folder name.
#   Order: current worktree, other worktrees, local branches not checked out, archive.
#   <loc> is an absolute directory, or "git:<ref>:<path>" for a branch that is not checked out.
#   In another worktree, only that worktree's own task is listed (folders it inherited from main
#   are listed from the current checkout instead).
aw_tasks() {
  local root seen=" " wt wtb d name br p in_wt=" " tt
  root=$(pwd)
  while read -r wt; do
    [ -d "$wt" ] || continue
    wtb=$(git -C "$wt" rev-parse --abbrev-ref HEAD 2>/dev/null)
    in_wt="$in_wt$wtb "
    for d in "$wt"/docs/tasks/*/; do
      d=${d%/}; name=${d##*/}
      [[ "$name" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}- ]] && [ -f "$d/task.md" ] || continue
      [[ "$seen" == *" $name "* ]] && continue
      if [ "$wt" != "$root" ]; then
        tt=$(aw_field branch < "$d/task.md")
        [ "$tt" = "$wtb" ] || continue
      fi
      seen="$seen$name "
      printf '%s\t%s\t%s\n' "$name" "$d" "$wtb$([ "$wt" != "$root" ] && echo " (worktree)")"
    done
  done < <({ echo "$root"; git worktree list --porcelain 2>/dev/null | sed -n 's/^worktree //p' | grep -vxF "$root"; })

  while read -r br; do
    [[ "$in_wt" == *" $br "* ]] && continue
    while read -r p; do
      name=${p##*/}
      [[ "$name" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}- ]] || continue
      [[ "$seen" == *" $name "* ]] && continue
      git cat-file -e "$br:$p/task.md" 2>/dev/null || continue
      seen="$seen$name "
      printf '%s\t%s\t%s\n' "$name" "git:$br:$p" "$br (branch)"
    done < <(git ls-tree -d --name-only "$br" docs/tasks/ 2>/dev/null)
  done < <(git for-each-ref --format='%(refname:short)' refs/heads 2>/dev/null)

  for d in $(ls -d docs/tasks/archive/*/*/ 2>/dev/null | sort -r); do
    d=${d%/}; name=${d##*/}
    [ -f "$d/task.md" ] || continue
    [[ "$seen" == *" $name "* ]] && continue
    seen="$seen$name "
    printf '%s\t%s\t%s\n' "$name" "$root/$d" "archived"
  done
}

# aw_read <loc> <file>: print a file of a task folder from either kind of <loc>
aw_read() {
  case "$1" in
    git:*) local rest=${1#git:}; git show "${rest%%:*}:${rest#*:}/$2" 2>/dev/null ;;
    *) cat "$1/$2" 2>/dev/null ;;
  esac
}

# aw_find_task <slug | B-n>: "<name>\t<loc>\t<label>" of the task with that slug, or started from that backlog item
aw_find_task() {
  local q=$1 name loc label n
  if [[ "$q" =~ ^B-0*([0-9]+)$ ]]; then
    n=${BASH_REMATCH[1]}
    while IFS=$'\t' read -r name loc label; do
      [[ "$(aw_read "$loc" task.md | aw_field backlog)" =~ ^B-0*$n$ ]] && { printf '%s\t%s\t%s\n' "$name" "$loc" "$label"; return 0; }
    done < <(aw_tasks)
  else
    while IFS=$'\t' read -r name loc label; do
      [ "${name:11}" = "$q" ] && { printf '%s\t%s\t%s\n' "$name" "$loc" "$label"; return 0; }
    done < <(aw_tasks)
  fi
  return 1
}

# aw_backlog_numbers: every backlog number in use anywhere: item files and `backlog:` fields
#   in all worktrees (including uncommitted files), local branches and the main ref.
aw_backlog_numbers() {
  local wt ref
  {
    while read -r wt; do
      ls "$wt"/docs/backlog 2>/dev/null
      grep -rhE '^backlog:[[:space:]]*B-[0-9]+' "$wt"/docs/tasks 2>/dev/null
    done < <({ pwd; git worktree list --porcelain 2>/dev/null | sed -n 's/^worktree //p'; })
    for ref in $(git for-each-ref --format='%(refname:short)' refs/heads 2>/dev/null) $(aw_main_ref); do
      git ls-tree --name-only "$ref" docs/backlog/ 2>/dev/null | sed 's|.*/||'
      git grep -hE '^backlog:[[:space:]]*B-[0-9]+' "$ref" -- docs/tasks 2>/dev/null | sed 's/^[^:]*://'
    done
  } | grep -oE 'B-[0-9]+' | sed -E 's/^B-0*//' | grep -E '^[0-9]+$' | sort -un
}

# aw_adr_numbers: every ADR number in use anywhere (worktrees, local branches, main ref)
aw_adr_numbers() {
  local wt ref
  {
    while read -r wt; do
      ls "$wt"/docs/decisions "$wt"/docs/decisions/archive 2>/dev/null
    done < <({ pwd; git worktree list --porcelain 2>/dev/null | sed -n 's/^worktree //p'; })
    for ref in $(git for-each-ref --format='%(refname:short)' refs/heads 2>/dev/null) $(aw_main_ref); do
      git ls-tree -r --name-only "$ref" docs/decisions/ 2>/dev/null | sed 's|.*/||'
    done
  } | grep -oE '^[0-9]{4}' | sed -E 's/^0+//' | grep -E '^[0-9]+$' | sort -un
}
