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

// Starter issue #24: a word in a file name decides nothing. A restyle of `login/page.tsx` has no
// security surface, and a query in `invoices.ts` that drops the company filter has one; the plan's
// security questions and the tech-lead judge what a change does.
test("[sec-check-behaviour:AC-1] words in file names never require a review", async (t) => {
  for (const file of [
    "app/login/page.tsx",
    "src/auth/AuthService.ts",
    "src/session-store.js",
    "tests/auth-pages-style.test.tsx",
    "lib/crypto/hash.py",
  ]) {
    await t.test(`${file} alone is not-required`, (t) => {
      const { repo, task } = makeSecRepo()
      t.after(() => repo.remove())

      const { status, stdout } = check(repo, task, file)

      assert.equal(status, 0)
      assert.equal(stdout.trim(), "not-required")
    })
  }
})

test("[sec-check-behaviour:AC-2] the plan's flag and the §12 paths still require a review", async (t) => {
  await t.test("security_review: required in task.md requires a review whatever the paths", (t) => {
    const { repo, task } = makeSecRepo()
    t.after(() => repo.remove())
    repo.write(`${task}/task.md`, repo.read(`${task}/task.md`).replace(/^---\n/, "---\nsecurity_review: required\n"))

    const { status, stdout } = check(repo, task, "src/invoices.ts")

    assert.equal(status, 0)
    assert.match(stdout, /^required$/m)
    assert.match(stdout, /^ {2}task\.md: flagged by the plan$/m)
  })

  await t.test("a path listed in AGENTS.md §12 requires a review naming the glob", (t) => {
    const { repo, task } = makeSecRepo()
    t.after(() => repo.remove())
    repo.write("AGENTS.md", "## 12. Stack & commands\n- Security-sensitive paths: `src/db/**`\n\n## 13. Rules\n")
    repo.commit()

    const { status, stdout } = check(repo, task, "src/db/invoices.ts")

    assert.equal(status, 0)
    assert.match(stdout, /^ {2}src\/db\/invoices\.ts: listed in AGENTS\.md §12 \(src\/db\/\*\*\)$/m)
  })
})
