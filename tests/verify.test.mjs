// AC-5: `bin/verify` runs the gate scripts, appends one line per script to <task>/verify.log (I-2) and
// prints the table for progress.md. Exercised through the tool's CLI over a fixture repository.
import assert from "node:assert/strict"
import { chmodSync } from "node:fs"
import { spawnSync } from "node:child_process"
import test from "node:test"
import { makeRepo } from "./lib/fixture.mjs"

// A gate script that prints the given output and exits with the given code.
function gate(repo, file, { code = 0, output = "" } = {}) {
  repo.write(file, `#!/usr/bin/env bash\n${output ? `echo "${output}"\n` : ""}exit ${code}\n`)
  chmodSync(repo.path(file), 0o755)
}

function addGates(repo, { fail = [], skip = [] } = {}) {
  for (const name of ["format", "lint", "typecheck", "test", "build"]) {
    gate(repo, `scripts/${name}`, {
      code: fail.includes(name) ? 1 : 0,
      output: skip.includes(name) ? "SKIP: not configured" : fail.includes(name) ? `${name}: problems found` : "",
    })
  }
  gate(repo, ".prompt-and-pray/bin/trace-ac", { code: fail.includes("trace-ac") ? 1 : 0 })
  gate(repo, ".prompt-and-pray/bin/glossary", { code: fail.includes("glossary") ? 1 : 0 })
}

function verify(repo, task) {
  const tool = repo.path(".prompt-and-pray/bin/verify")
  const result = spawnSync(tool, [task], { cwd: repo.root, encoding: "utf8" })
  return { status: result.status, stdout: `${result.stdout}${result.stderr}${result.error?.message ?? ""}` }
}

const logLines = (repo, task) => repo.read(`${task}/verify.log`).trim().split("\n").filter(Boolean)

test("[metrics-board:AC-5] verify logs every gate script and prints the table", async (t) => {
  await t.test("a failing gate is logged, the run continues and the table marks it FAIL", async (t) => {
    const repo = makeRepo()
    t.after(() => repo.remove())
    repo.addTool(".prompt-and-pray/bin/verify")
    const task = repo.addTask({ slug: "demo", status: "verifying" })
    repo.commit()
    addGates(repo, { fail: ["lint"], skip: ["typecheck"] })

    const { status, stdout } = verify(repo, task)

    assert.equal(status, 1)
    const lines = logLines(repo, task)
    assert.deepEqual(lines.map((line) => line.replace(/^\d+ \S+ /, "")), [
      "run=1 format pass exit=0",
      "run=1 lint fail exit=1",
      "run=1 typecheck skip exit=0",
      "run=1 test pass exit=0",
      "run=1 build pass exit=0",
      "run=1 trace-ac pass exit=0",
      "run=1 glossary pass exit=0",
    ])
    assert.match(stdout, /^### Run 1 \(\d{4}-\d{2}-\d{2}, commit [0-9a-f]+\)$/m)
    assert.match(stdout, /^\| lint \| FAIL \|$/m)
    assert.match(stdout, /^\| typecheck \| SKIP \|$/m)
    assert.match(stdout, /^\| format --check \| pass \|$/m)
    assert.match(stdout, /^\| glossary check \| pass \|$/m)
    assert.match(stdout, /^VERIFY: FAIL$/m)
  })

  await t.test("a clean run exits 0 and the next run increments run=", async (t) => {
    const repo = makeRepo()
    t.after(() => repo.remove())
    repo.addTool(".prompt-and-pray/bin/verify")
    const task = repo.addTask({ slug: "demo", status: "verifying" })
    repo.commit()
    addGates(repo)

    assert.equal(verify(repo, task).status, 0)
    const second = verify(repo, task)

    assert.equal(second.status, 0)
    assert.match(second.stdout, /^VERIFY: PASS$/m)
    const lines = logLines(repo, task)
    assert.equal(lines.length, 14)
    assert.equal(lines.filter((line) => line.includes(" run=2 ")).length, 7)
  })

  await t.test("a failed script is run again on the next invocation, not remembered", async (t) => {
    const repo = makeRepo()
    t.after(() => repo.remove())
    repo.addTool(".prompt-and-pray/bin/verify")
    const task = repo.addTask({ slug: "demo", status: "verifying" })
    repo.commit()
    addGates(repo, { fail: ["format"] })

    assert.equal(verify(repo, task).status, 1)
    gate(repo, "scripts/format")
    assert.equal(verify(repo, task).status, 0)

    assert.match(logLines(repo, task).at(-7), / run=2 format pass exit=0$/)
  })
})
