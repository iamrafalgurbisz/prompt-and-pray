// Safety rules (AGENTS.md §10), used by .opencode/plugins/prompt-and-pray.js and the healthcheck.
// Best-effort pattern matching: a safety net, not a sandbox.
// Every check returns the reason for blocking, or null.
//
// CLI (for the healthcheck; nothing is executed): exit 2 = blocked.
//   node .opencode/lib/guard.mjs shell <command>
//   node .opencode/lib/guard.mjs read|edit <path>
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, realpathSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ENV_EXAMPLES = new Set([".env.example", ".env.sample", ".env.template", ".env.dist"])

function gitBranch(cwd) {
  try {
    return execFileSync("git", ["-C", cwd, "rev-parse", "--abbrev-ref", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
  } catch {
    return ""
  }
}

export function checkShell(command, { cwd, root = cwd }) {
  const flat = command.replace(/\n/g, " ")

  // --- whole-command checks ---
  if (/(curl|wget)[^|]*\|\s*(sudo\s+)?(ba|z|da)?sh(\s|$)/.test(flat)) return "piping a download into a shell"
  if (/((^|[\s0-9&])>>?|tee(\s+-a)?\s)\s*[^\s|;&<>`]*(events|red)\.log([\s;|&)`]|$)/.test(flat))
    return "writing a tool-written log by hand (events.log / red.log are appended only by .prompt-and-pray/bin/task-event and .prompt-and-pray/bin/red)"
  if (flat.includes("--no-verify")) return "--no-verify (hooks/checks must not be skipped)"

  // --- secret files ---
  for (const m of flat.matchAll(/(?:^|[\s/=<>"'])(\.env(?:\.[A-Za-z0-9_-]+)?)/g)) {
    if (!ENV_EXAMPLES.has(m[1]))
      return `access to a secrets file '${m[1]}' (only .env.example/.sample/.template/.dist are allowed)`
  }
  if (/(id_rsa|id_ed25519|id_ecdsa)([^.a-z]|$)|\.(pem|p12|pfx|key)([\s"';|&)]|$)/.test(flat))
    return "access to a private key / certificate file"

  // --- per-segment checks. Split on ; && || | and newlines (quotes are not parsed: best effort) ---
  let branch
  for (const segment of command.split(/&&|\|\||;|\||\n/)) {
    const t = segment.split(/\s+/).filter(Boolean)
    if (!t.length) continue

    // skip leading env assignments / env / command / time / nohup
    let i = 0
    while (i < t.length && (t[i].includes("=") || ["env", "command", "time", "nohup"].includes(t[i]))) i++
    if (i >= t.length) {
      if (t.at(-1) === "env") return "dumping environment variables (may contain secrets)"
      continue
    }
    const prog = t[i].split("/").pop()
    const args = t.slice(i + 1)

    if (prog === "sudo" || prog === "doas") return `privilege escalation (${prog})`
    if (prog === "printenv") return "dumping environment variables (may contain secrets)"

    if (prog === "rm") {
      const reason = checkRm(args, cwd, root)
      if (reason) return reason
    }

    if (prog === "gh") {
      const sub = `${args[0] ?? ""} ${args[1] ?? ""}`
      if (sub.startsWith("pr merge")) return "merging PRs is the user's job"
      if (/^(repo delete|repo archive|release delete)/.test(sub)) return `destructive gh command (${sub})`
    }

    if (prog === "git") {
      branch ??= gitBranch(cwd)
      const reason = checkGit(args, branch)
      if (reason) return reason
    }
  }
  return null
}

function checkRm(args, cwd, root) {
  const recursive = args.some((a) => a === "--recursive" || (!a.startsWith("--") && /^-.*[rR]/.test(a)))
  if (!recursive) return null
  const dangerous = new Set(["/", "/*", "~", "~/", "~/*", "$HOME", "$HOME/", "${HOME}", "${HOME}/",
    ".", "./", "./*", "..", "*", ".git", "./.git", ".git/"])
  for (const raw of args) {
    const a = raw.replace(/["']/g, "")
    if (a.startsWith("-")) continue
    const absolute = /^\/[^/]/.test(a)
    if (!dangerous.has(a) && !a.startsWith("../") && !absolute) continue
    // absolute paths are allowed only inside the project dir or /tmp
    if (a.startsWith("/") && a !== "/" && a !== "/*") {
      if ([cwd, root, "/tmp"].some((dir) => a.startsWith(`${dir}/`) && a.length > dir.length + 1)) continue
    }
    return `recursive rm of a dangerous target: ${a}`
  }
  return null
}

function checkGit(args, branch) {
  const onProtected = branch === "main" || branch === "master"
  let j = 0
  while (j < args.length) {
    if (["-C", "-c", "--git-dir", "--work-tree", "--namespace"].includes(args[j])) j += 2
    else if (args[j].startsWith("-")) j += 1
    else break
  }
  if (j >= args.length) return null
  const sub = args[j]
  const rest = args.slice(j + 1)
  const r = ` ${rest.join(" ")} `

  switch (sub) {
    case "push":
      if (/ (-f|--force|--force-with-lease(=[^ ]*)?|--force-if-includes|--mirror|--delete|-d|--prune) /.test(r))
        return "force/destructive push"
      if (/ \+[^ ]+/.test(r)) return "force push via +refspec"
      if (/ ([^ ]*:)?(refs\/heads\/)?(main|master) /.test(r)) return "push to main/master"
      if (/ :[^ ]+/.test(r)) return "deleting a remote branch"
      if (onProtected && rest.filter((a) => !a.startsWith("-")).length <= 1) return `push while on ${branch}`
      return null
    case "commit":
      if (onProtected) return `commit on ${branch} (work on a task branch: AGENTS.md §5)`
      if (rest.some((a) => /^-[a-zA-Z]*n[a-zA-Z]*$/.test(a))) return "commit -n (no-verify)"
      return null
    case "merge":
    case "rebase":
    case "cherry-pick":
    case "revert":
    case "am":
      return onProtected ? `${sub} on ${branch}` : null
    case "reset":
      return / --(hard|merge|keep) /.test(r) ? "git reset --hard/--merge/--keep (destroys work)" : null
    case "clean":
      return / -[a-zA-Z]*f/.test(r) ? "git clean -f (deletes untracked files)" : null
    case "checkout":
    case "restore": {
      // `git restore --staged .` only unstages: allowed.
      const unstageOnly = sub === "restore" && / (--staged|-S) /.test(r) && !/ (--worktree|-W) /.test(r)
      if (!unstageOnly && rest.some((a) => [".", "./", "*", "'*'", '"*"', ":/"].includes(a)))
        return `discarding all working-tree changes (git ${sub})`
      if (sub === "checkout" && / (-f|--force) /.test(r)) return "git checkout --force"
      return null
    }
    case "branch":
      if (/ (-D|--delete --force|-f|--force) /.test(r)) return "force-deleting/overwriting a branch"
      if (/ (-d|--delete|-m|-M) .*(main|master)( |$)/.test(r)) return "deleting/renaming main/master"
      return null
    case "filter-branch":
    case "filter-repo":
    case "replace":
    case "gc":
    case "prune":
    case "update-ref":
      return `history-rewriting / object-pruning git command (${sub})`
    case "reflog":
      return / (expire|delete) /.test(r) ? "git reflog expire/delete" : null
    case "stash":
      return / (clear|drop) /.test(r) ? "dropping stashes" : null
    case "worktree":
      return / remove .*(-f|--force)/.test(r) ? "forced worktree removal" : null
    default:
      return null
  }
}

// Glob as in .prompt-and-pray/manifest: * matches across "/".
const glob = (pattern) =>
  new RegExp(`^${pattern.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`)

function managedByStarter(file, root) {
  const manifest = path.join(root, ".prompt-and-pray/manifest")
  // Not enforced in the upstream starter repository itself.
  if (!existsSync(manifest) || existsSync(path.join(root, ".prompt-and-pray/IS_UPSTREAM"))) return false
  const rel = path.relative(root, file)
  for (const line of readFileSync(manifest, "utf8").split("\n")) {
    const [kind, pattern] = line.trim().split(/\s+/)
    if (!kind || kind.startsWith("#") || !pattern) continue
    if (glob(pattern).test(rel)) return kind === "managed"
  }
  return false
}

// mode: "read" or "edit". `file` is absolute.
export function checkFile(file, mode, { root }) {
  const name = path.basename(file)
  if (!ENV_EXAMPLES.has(name)) {
    if (name === ".env" || name.startsWith(".env.")) return "secrets file"
    if (/\.(pem|key|p12|pfx)$/.test(name) || /^id_(rsa|ed25519|ecdsa)/.test(name))
      return "private key / certificate"
    if ([".npmrc", ".pypirc", ".netrc", "credentials", "credentials.json"].includes(name))
      return "credentials file"
  }
  if (file.includes("/secrets/")) return "secrets directory"
  if (mode === "read") return null

  if (file.includes("/.git/")) return "editing git internals"
  if (/\/docs\/tasks\/.*\/(events|red)\.log$/.test(file))
    return "tool-written log; only .prompt-and-pray/bin/task-event and .prompt-and-pray/bin/red write it"
  if (managedByStarter(file, root))
    return "managed by the prompt-and-pray starter and read-only in this project (put project rules in AGENTS.md §13 or add a new project-owned file; starter files change only via /workflow-update)"
  return null
}

// Files named in a `patch` tool call.
export function patchPaths(patchText) {
  return [...patchText.matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)].map((m) => m[1].trim())
}

// Inside opencode, argv[1] is a virtual path that does not exist on disk: that must not break the import.
function runAsCli() {
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
  } catch {
    return false
  }
}

if (runAsCli()) {
  const [mode, value = ""] = process.argv.slice(2)
  const root = process.cwd()
  const reason = mode === "shell"
    ? checkShell(value, { cwd: root, root })
    : checkFile(path.resolve(root, value), mode, { root })
  if (reason) {
    console.error(`BLOCKED: ${reason}`)
    process.exit(2)
  }
}
