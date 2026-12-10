// AC-9: the rules and procedures describe the behavior the tools implement. Each sub-assertion is
// named, so a failure says which document drifted (plan review P-9).
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import { REPO } from "./lib/fixture.mjs"

const read = (rel) => readFileSync(path.join(REPO, rel), "utf8")

test("[metrics-board:AC-9] rules and procedures match the measured workflow", async (t) => {
  await t.test("FLOW-6 says the plugin records subagent_run", () => {
    const flow6 = read("AGENTS.md").match(/^- \*\*FLOW-6\*\*.*$/m)?.[0] ?? ""
    assert.match(flow6, /plugin/)
    assert.match(flow6, /subagent_run/)
    assert.match(flow6, /role=<agent> status=<completed\|error>/)
  })

  await t.test("no procedure, command or agent asks a model to record subagent_run", () => {
    const files = readdirSync(path.join(REPO, ".opencode"), { recursive: true })
      .filter((file) => file.endsWith(".md"))
    // A duty is a task-event instruction for that event; prose about who writes it is not.
    const offenders = files.filter((file) => /task-event\b[^\n]*subagent_run/.test(read(path.join(".opencode", file))))
    assert.deepEqual(offenders, [])
  })

  await t.test("Stage 6 verifies through bin/verify", () => {
    const stage6 = read(".opencode/procedures/task.md").split("## Stage 6")[1].split("## Stage 7")[0]
    assert.match(stage6, /\.ai-workflow\/bin\/verify/)
  })

  await t.test("FLOW-7 allows usage measured by opencode, never self-assessment", () => {
    const flow7 = read("AGENTS.md").match(/^- \*\*FLOW-7\*\*.*$/m)?.[0] ?? ""
    assert.match(flow7, /opencode stats --json/)
    assert.match(flow7, /self-assessment/)
    assert.match(flow7, /events\.log/)
  })

  await t.test("/metrics explains every measured signal", () => {
    const command = read(".opencode/commands/metrics.md")
    for (const signal of ["Stage time", "Blocked", "Red rework", "Verification fails",
      "Review findings", "Cost per period"]) {
      assert.match(command, new RegExp(signal, "i"), `metrics.md must explain: ${signal}`)
    }
    assert.match(command, /category/i)
    assert.match(command, /--json/)
  })

  await t.test("/metrics defines publish as manual, and nothing else can publish", () => {
    const command = read(".opencode/commands/metrics.md")
    assert.match(command, /--publish --dry-run/)
    assert.match(command, /payload/i)
    assert.match(command, /target/i)
    assert.match(command, /explicit(ly)? (yes|confirm)|explicit yes/i)
    // Egress is opt-in: no other command, procedure or agent file may trigger a publish.
    const others = readdirSync(path.join(REPO, ".opencode"), { recursive: true })
      .filter((file) => file.endsWith(".md") && !file.endsWith("commands/metrics.md"))
      .filter((file) => /--publish/.test(read(path.join(".opencode", file))))
    assert.deepEqual(others, [])
  })

  await t.test("ADR-0006 records the publishing decision and is indexed", () => {
    const adr = read(".ai-workflow/decisions/0006-measured-metrics-and-publishing.md")
    assert.match(adr, /publish/i)
    assert.match(adr, /allowlist/i)
    assert.match(adr, /never per task|per period/i)
    assert.match(read(".ai-workflow/decisions/README.md"), /0006-measured-metrics-and-publishing\.md/)
  })

  await t.test("the README measuring section lists the measured sources", () => {
    const section = read(".ai-workflow/README.md").split("## Measuring the workflow")[1].split("\n## ")[0]
    assert.match(section, /opencode stats --json/)
    assert.match(section, /verify\.log/)
    assert.match(section, /per period/)
  })
})
