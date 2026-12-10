// Task reading for the Node tools (metrics, board): the task list comes from `bin/tasks --json`
// (I-4), which keeps discovery single-sourced in lib-tasks.sh; this module only consumes that
// output and reads the files of a task folder, wherever the folder lives.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"

// listTasks <root>: [{name, loc, label, merged}] in aw_tasks order (I-4).
export function listTasks(root) {
  const out = execFileSync(path.join(root, ".prompt-and-pray/bin/tasks"), ["--json"],
    { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  return JSON.parse(out)
}

// readTaskFile <root> <loc> <file>: a task file, "" when it does not exist (aw_read semantics).
// <loc> is an absolute directory, or "git:<ref>:<path>" for a branch that is not checked out.
export function readTaskFile(root, loc, file) {
  if (loc.startsWith("git:")) {
    const rest = loc.slice(4)
    const colon = rest.indexOf(":")
    const ref = rest.slice(0, colon)
    const dir = rest.slice(colon + 1)
    try {
      return execFileSync("git", ["-C", root, "show", `${ref}:${dir}/${file}`],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
    } catch {
      return ""
    }
  }
  try {
    return readFileSync(path.join(loc, file), "utf8")
  } catch {
    return ""
  }
}
