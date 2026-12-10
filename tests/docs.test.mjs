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
    assert.match(stage6, /\.prompt-and-pray\/bin\/verify/)
  })

  await t.test("FLOW-7 uses tool-written events, never self-assessment", () => {
    const flow7 = read("AGENTS.md").match(/^- \*\*FLOW-7\*\*.*$/m)?.[0] ?? ""
    assert.match(flow7, /secs/)
    assert.match(flow7, /self-assessment/)
    assert.match(flow7, /events\.log/)
    assert.doesNotMatch(flow7, /opencode stats/)
  })

  await t.test("/metrics explains every measured signal", () => {
    const command = read(".opencode/commands/metrics.md")
    for (const signal of ["Stage time", "Blocked", "Red rework", "Verification fails",
      "Review findings", "Agent minutes"]) {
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
    const adr = read(".prompt-and-pray/decisions/0006-measured-metrics-and-publishing.md")
    assert.match(adr, /publish/i)
    assert.match(adr, /allowlist/i)
    assert.match(adr, /never per task|per period/i)
    assert.match(read(".prompt-and-pray/decisions/README.md"), /0006-measured-metrics-and-publishing\.md/)
  })

  await t.test("the README measuring section lists the measured sources", () => {
    const section = read(".prompt-and-pray/README.md").split("## Measuring the workflow")[1].split("\n## ")[0]
    assert.match(section, /secs/)
    assert.match(section, /verify\.log/)
    assert.match(section, /per period/)
  })

  await t.test("ADR-0007 requires node and is indexed", () => {
    const adr = read(".prompt-and-pray/decisions/0007-node-for-board-and-metrics.md")
    assert.match(adr, /Node \(≥ 20\)|Node >= 20/)
    assert.match(adr, /node:http/)
    assert.match(adr, /no npm dependencies/i)
    assert.match(read(".prompt-and-pray/decisions/README.md"), /0007-node-for-board-and-metrics\.md/)
  })

  await t.test("CMD-4 and FLOW-9 describe the tooling this branch ships", () => {
    const cmd4 = read("AGENTS.md").match(/^- \*\*CMD-4\*\*.*$/m)?.[0] ?? ""
    assert.match(cmd4, /`verify`/)
    const flow9 = read("AGENTS.md").match(/^- \*\*FLOW-9\*\*.*$/m)?.[0] ?? ""
    assert.match(flow9, /127\.0\.0\.1/)
    assert.match(flow9, /writes nothing to the repo/)
  })

  await t.test("the README documents requirements, board, metrics, publishing and the layout", () => {
    const readme = read(".prompt-and-pray/README.md")
    assert.match(readme, /Node 20 or newer is required/i)
    const row = (command) => readme.split("\n").find((line) => line.startsWith(`| \`${command}`)) ?? ""
    assert.match(row("/board"), /local app|Metrics view/i)
    assert.match(row("/board"), /--check/)
    assert.match(row("/metrics publish"), /--dry-run/)
    const measuring = readme.split("## Measuring the workflow")[1].split("\n## ")[0]
    assert.match(measuring, /metrics --publish/)
    assert.match(measuring, /aggregat/i)
    assert.match(measuring, /privacy|project name/i)
    const layout = readme.split("## Repository map")[1].split("### A task folder")[0]
    for (const entry of [/^\s+board\//m, /^\s+lib\//m, /^tests\//m]) {
      assert.match(layout, entry, `the layout must list ${entry}`)
    }
  })

  await t.test("the release is 3.0.0 and the 2.3.0 entry lists every user-visible change", () => {
    assert.equal(read(".prompt-and-pray/VERSION").trim(), "3.0.0")
    const entry = read(".prompt-and-pray/CHANGELOG.md").split("## 2.3.0")[1].split("\n## ")[0]
    for (const change of ["agent minutes", "secs", "schema 2", "board", "publish", "healthcheck", "--no-cost"]) {
      assert.match(entry, new RegExp(change, "i"), `the 2.3.0 entry must mention ${change}`)
    }
    const updating = entry.split("### Updating")[1] ?? ""
    assert.match(updating, /--no-cost/)
    assert.match(updating, /schema 2/)
    assert.match(updating, /cost_usd|tokens/)
    assert.match(updating, /events\.log/)
  })

  await t.test("ADR-0006 is Accepted and partly superseded, ADR-0007 is Accepted", () => {
    assert.match(read(".prompt-and-pray/decisions/0006-measured-metrics-and-publishing.md"),
      /^- \*\*Status:\*\* Accepted, partly superseded by \[workflow ADR-0008\]/m)
    assert.match(read(".prompt-and-pray/decisions/0007-node-for-board-and-metrics.md"),
      /^- \*\*Status:\*\* Accepted$/m)
  })
})

// Agent minutes (task agent-minutes): the rules, the command and the guide name what the plugin
// measures, the removed cost vocabulary is gone, and VERSION is the current release (2.3.0's entry
// keeps its Updating list).
test("[agent-minutes:AC-7] rules, docs and healthcheck describe agent minutes", async (t) => {
  const rule = (id) => read("AGENTS.md").match(new RegExp(`^- \\*\\*${id}\\*\\*.*$`, "m"))?.[0] ?? ""

  await t.test("FLOW-6 names secs on the subagent_run note", () => {
    assert.match(rule("FLOW-6"), /role=<agent> status=<completed\|error> secs=<n>/)
  })

  await t.test("FLOW-7 is measured from events, not opencode stats", () => {
    const flow7 = rule("FLOW-7")
    assert.match(flow7, /events\.log/)
    assert.match(flow7, /secs/)
    assert.match(flow7, /opencode's database/)
    assert.doesNotMatch(flow7, /opencode stats|\btokens?\b|\bcost\b/i)
  })

  await t.test("/metrics explains agent minutes and drops the cost vocabulary", () => {
    const command = read(".opencode/commands/metrics.md")
    assert.match(command, /agent minutes/i)
    assert.match(command, /secs/)
    assert.doesNotMatch(command, /opencode stats|--no-cost|\btokens?\b|\bUSD\b/i)
  })

  await t.test("the README describes agent minutes and drops the cost vocabulary", () => {
    const readme = read(".prompt-and-pray/README.md")
    const measuring = readme.split("## Measuring the workflow")[1].split("\n## ")[0]
    assert.match(measuring, /agent minutes/i)
    assert.match(measuring, /events\.log/)
    assert.doesNotMatch(readme, /opencode stats|--no-cost|\btokens?\b|\bUSD\b/i)
  })

  await t.test("healthcheck requires schema 2 and no cost key", () => {
    const healthcheck = read(".prompt-and-pray/bin/healthcheck")
    assert.match(healthcheck, /\.schema == 2/)
    assert.match(healthcheck, /has\("cost"\)/)
    assert.doesNotMatch(healthcheck, /--no-cost/)
    assert.ok(!/schema 1 document/.test(healthcheck), "healthcheck must name the schema 2 document")
  })

  await t.test("workflow ADR-0008 is Proposed, indexed, and amends workflow ADR-0006", () => {
    const adr = read(".prompt-and-pray/decisions/0008-agent-minutes-as-the-only-cost-measure.md")
    assert.match(adr, /^- \*\*Status:\*\* Proposed$/m)
    assert.match(adr, /agent minutes/i)
    assert.match(adr, /0006-measured-metrics-and-publishing\.md/)
    assert.match(read(".prompt-and-pray/decisions/README.md"), /0008-agent-minutes-as-the-only-cost-measure\.md/)
    assert.match(read(".prompt-and-pray/decisions/0006-measured-metrics-and-publishing.md"),
      /partly superseded by \[workflow ADR-0008\]/)
  })

  await t.test("VERSION is 3.0.0 and the 2.3.0 changelog says what updating removes", () => {
    assert.equal(read(".prompt-and-pray/VERSION").trim(), "3.0.0")
    const entry = read(".prompt-and-pray/CHANGELOG.md").split("## 2.3.0")[1].split("\n## ")[0]
    assert.match(entry, /### Updating/)
    for (const change of [/--no-cost/, /`cost`/, /`tokens`|`cost_usd`/, /schema 2/, /agent minutes/i]) {
      assert.match(entry, change)
    }
  })
})

// Skills (task agent-minutes, Phase 4): the starter vendors the Anthropic frontend-design skill, the
// implementer loads matching skills, and the docs say what is managed (AC-8, AC-9, AC-11).
test("[agent-minutes:AC-8] the frontend-design skill is vendored and managed", async (t) => {
  await t.test("SKILL.md keeps the upstream frontmatter", () => {
    const skill = read(".opencode/skills/frontend-design/SKILL.md")
    assert.match(skill, /^---\nname: frontend-design\ndescription: \S/m)
  })

  await t.test("LICENSE.txt is the Apache License 2.0", () => {
    const license = read(".opencode/skills/frontend-design/LICENSE.txt")
    assert.match(license, /Apache License/)
    assert.match(license, /Version 2\.0/)
  })

  await t.test("ORIGIN.md records the source commit and that the files are unmodified", () => {
    const origin = read(".opencode/skills/frontend-design/ORIGIN.md")
    assert.match(origin, /github\.com\/anthropics\/skills/)
    assert.match(origin, /skills\/frontend-design/)
    assert.match(origin, /\b[0-9a-f]{40}\b/)
    assert.match(origin, /Apache-2\.0/)
    assert.match(origin, /unmodified|not modified/i)
  })

  await t.test("the manifest manages the folder before any broader rule", () => {
    const lines = read(".prompt-and-pray/manifest").split("\n")
    const managed = lines.findIndex((line) => /^managed\s+\.opencode\/skills\/frontend-design\/\*$/.test(line))
    assert.ok(managed >= 0, "the manifest must manage .opencode/skills/frontend-design/*")
    const broad = lines.findIndex((line) => /^(block|json|seed)\s/.test(line))
    assert.ok(managed < broad, "the managed line must come before block/json/seed")
  })
})

test("[agent-minutes:AC-9] implementers load matching skills and AGENTS.md wins", async (t) => {
  await t.test("the AGENTS.md header lists skills and keeps the file on top", () => {
    const header = read("AGENTS.md").split("\n").find((line) => line.startsWith("**The rulebook")) ?? ""
    assert.match(header, /Commands, agents, templates, plugins, scripts and skills implement rules/)
    assert.match(header, /If any of them disagrees with this file, this file wins/)
  })

  await t.test("the software engineer checks its skills before starting", () => {
    const role = read(".opencode/agents/software-engineer.md")
    const section = role.split("## Before you start")[1].split("\n## ")[0]
    assert.match(section, /skills?/i)
    assert.match(section, /description/)
    assert.match(section, /frontend-design/)
    assert.match(section, /AGENTS\.md/)
    assert.match(section, /plan/)
    assert.match(section, /CODE-3/)
    assert.match(section, /AUTO-5/)
  })
})

test("[agent-minutes:AC-11] README and CHANGELOG describe project skills", async (t) => {
  await t.test("the README has a Skills part, including how a project overrides the managed copy", () => {
    const readme = read(".prompt-and-pray/README.md")
    const skills = (readme.split("## Skills")[1] ?? "").split("\n## ")[0]
    assert.match(skills, /\.opencode\/skills\/<id>\/SKILL\.md/)
    assert.match(skills, /managed/)
    assert.match(skills, /manifest/)
    assert.match(skills, /frontend-design/)
    assert.match(skills, /github\.com\/anthropics\/skills/)
    assert.match(skills, /Apache-2\.0/)
    assert.match(skills, /AGENTS\.md/)
    // Plan review m-4: state the override route instead of leaving it unsaid.
    assert.match(skills, /`skills`/)
    assert.match(skills, /opencode\.json/)
  })

  await t.test("the 2.3.0 entry lists the skill, the implementer rule and the new sec-check paths", () => {
    const entry = read(".prompt-and-pray/CHANGELOG.md").split("## 2.3.0")[1].split("\n## ")[0]
    assert.match(entry, /frontend-design/)
    assert.match(entry, /software-engineer|software engineer/)
    assert.match(entry, /\.agents\//)
    assert.match(entry, /skills-lock\.json/)
    const updating = entry.split("### Updating")[1] ?? ""
    assert.match(updating, /read-only/)
    assert.match(updating, /managed/)
  })
})
