// AC-10: `bin/sec-check` requires a security review when a diff touches third-party agent
// instructions (skills). Exercised through the tool's CLI over a fixture repository, because the
// decision is made from the changed paths and the plan's `security_review` flag.
//
// `.opencode/skills/...` is already matched by the existing `^\.opencode/` pattern, so that example
// is a regression guard, not red evidence for the paths this task adds (plan review m-5).
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import test from "node:test"
import { makeRepo } from "./lib/fixture.mjs"

// A fixture at its base commit, with the real tool and a task folder. The changed file is written
// afterwards and stays untracked, so `sec-check` sees it as a change against HEAD.
function makeSecRepo() {
  const repo = makeRepo()
  repo.addTool(".prompt-and-pray/bin/sec-check")
  const task = repo.addTask({ slug: "skills" })
  repo.commit()
  return { repo, task }
}

function check(repo, task, file) {
  repo.write(file, "fixture\n")
  const result = spawnSync(repo.path(".prompt-and-pray/bin/sec-check"), [repo.path(task), "--base", "HEAD"], {
    cwd: repo.root,
    encoding: "utf8",
  })
  return { status: result.status, stdout: `${result.stdout}${result.stderr}` }
}

test("[agent-minutes:AC-10] sec-check requires review for third-party agent instructions", async (t) => {
  for (const file of [
    ".agents/x/SKILL.md",
    ".claude/skills/x.md",
    "skills-lock.json",
    ".opencode/skills/frontend-design/SKILL.md",
  ]) {
    await t.test(`${file} requires a review naming the file`, (t) => {
      const { repo, task } = makeSecRepo()
      t.after(() => repo.remove())

      const { status, stdout } = check(repo, task, file)

      assert.equal(status, 0)
      assert.match(stdout, /^required$/m)
      assert.match(stdout, new RegExp(`^  ${file.replace(/[.]/g, "\\.")}: `, "m"))
    })
  }

  await t.test("ordinary UI code does not require a review", (t) => {
    const { repo, task } = makeSecRepo()
    t.after(() => repo.remove())

    const { status, stdout } = check(repo, task, "src/ui/skills-list.js")

    assert.equal(status, 0)
    assert.equal(stdout.trim(), "not-required")
  })
})
