// AC-14 (data half): `bin/tasks --json` exposes the same task set, in the same order, as
// `lib-tasks.sh`'s `aw_tasks` (I-4), and `lib/tasks.mjs` reads the files of either kind of loc
// (a directory or `git:<ref>:<path>`). Integration: both are driven through their public surface.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import path from "node:path"
import test from "node:test"
import { listTasks, readTaskFile } from "../.prompt-and-pray/lib/tasks.mjs"
import { makeRepo } from "./lib/fixture.mjs"

function git(root, args) {
  return execFileSync("git", ["-C", root, "-c", "user.name=test", "-c", "user.email=test@example.com", ...args],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
}

function awTasks(root) {
  const out = execFileSync("bash", ["-c", ". .prompt-and-pray/bin/lib-tasks.sh; aw_tasks"], { cwd: root, encoding: "utf8" })
  return out.split("\n").filter(Boolean).map((line) => {
    const [name, loc, label] = line.split("\t")
    return { name, loc, label }
  })
}

test("[metrics-board:AC-14] tasks --json lists every task like aw_tasks and Node reads their files", async (t) => {
  const repo = makeRepo()
  repo.addTool(".prompt-and-pray/bin/tasks")
  repo.addTool(".prompt-and-pray/bin/lib-tasks.sh")
  // The checkout's own task, merged with main.
  repo.addTask({ slug: "one", date: "2026-12-09" })
  repo.commit()
  const branch = git(repo.root, ["rev-parse", "--abbrev-ref", "HEAD"]).trim()

  // A local branch that is not checked out, with its own task.
  git(repo.root, ["switch", "-q", "-c", "feat/two"])
  repo.addTask({ slug: "two", date: "2026-12-08" })
  repo.commit()
  git(repo.root, ["switch", "-q", branch])

  // Another worktree on its own branch.
  git(repo.root, ["switch", "-q", "-c", "feat/three"])
  repo.addTask({ slug: "three", date: "2026-12-07" })
  repo.commit()
  git(repo.root, ["switch", "-q", branch])
  const worktree = path.join(repo.root, "..", `${path.basename(repo.root)}-wt`)
  git(repo.root, ["worktree", "add", "-q", worktree, "feat/three"])
  t.after(() => {
    try { git(repo.root, ["worktree", "remove", "--force", worktree]) } catch { /* fixture is removed next */ }
    repo.remove()
  })

  // An archived task, older than every other.
  repo.write("docs/tasks/archive/2026/2026-01-02-old/task.md", "---\nslug: old\nstatus: done\n---\n\n# Task: old\n")

  await t.test("bin/tasks --json equals aw_tasks", () => {
    const expected = awTasks(repo.root)
    const actual = JSON.parse(execFileSync(repo.path(".prompt-and-pray/bin/tasks"), ["--json"], { cwd: repo.root, encoding: "utf8" }))
    assert.deepEqual(actual.map(({ name, loc, label }) => ({ name, loc, label })), expected)
    assert.deepEqual(actual.map((task) => task.merged), [true, false, false, false])
  })

  await t.test("lib/tasks.mjs reads a task's files from a directory and from a branch", () => {
    const tasks = listTasks(repo.root)
    const byName = Object.fromEntries(tasks.map((task) => [task.name.slice(11), task]))
    assert.equal(readTaskFile(repo.root, byName.one.loc, "task.md").includes("# Task: one"), true)
    assert.equal(readTaskFile(repo.root, byName.two.loc, "task.md").includes("# Task: two"), true)
    assert.equal(readTaskFile(repo.root, byName.old.loc, "task.md").includes("# Task: old"), true)
    assert.equal(readTaskFile(repo.root, byName.two.loc, "missing.md"), "")
  })
})
