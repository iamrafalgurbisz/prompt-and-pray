// AC-7: `metrics --json` is the single, machine-readable data source (C-1), with the time range and
// the query flags; the Markdown report is rendered from that same document. Driven through
// `bin/metrics` over fixture repositories; `gh` is faked at the system boundary.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, readFileSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import { makeRepo } from "./lib/fixture.mjs"

const TOOLS = [".ai-workflow/bin/tasks", ".ai-workflow/bin/lib-tasks.sh", ".ai-workflow/bin/metrics",
  ".ai-workflow/lib/tasks.mjs", ".ai-workflow/lib/metrics.mjs"]
const TOP = ["schema", "generated_at", "range", "gh", "summary", "tasks", "series", "cost", "warnings"]
const SUMMARY = ["tasks", "merged", "tiers", "flow_median_s", "stage_total_s", "blocked", "rates",
  "escaped", "roles", "red", "verification", "review"]
const TASK = ["slug", "type", "tier", "status", "created", "merged", "flow_s", "stage_s", "open_status",
  "blocked", "plan_feedback", "plan_review_rounds", "review_rounds", "your_review_rounds", "roles", "red",
  "verify_runs", "blocker_major", "deviations", "follow_ups", "acs", "tests", "diff"]
const SERIES = ["week", "tasks", "merged", "lead_median_s", "pr_no_changes", "verify_first_pass"]
const FLOW = ["lead", "plan", "approval_wait", "build", "pr_to_merge"]
const RATES = ["plan_first_pass", "no_block", "verify_first_pass", "review_first_pass", "pr_no_changes"]
const sorted = (keys) => [...keys].sort()

function metricsRepo() {
  const repo = makeRepo()
  for (const file of TOOLS) repo.addTool(file)
  return repo
}

function run(repo, args, env = {}) {
  return spawnSync(repo.path(".ai-workflow/bin/metrics"), args,
    { cwd: repo.root, encoding: "utf8", env: { ...process.env, HOME: repo.path("home"), ...env } })
}

function json(repo, args = ["--json"], env) {
  const result = run(repo, args, env)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stderr, "")
  const stdout = result.stdout.trim()
  assert.match(stdout, /^\{[\s\S]*\}$/, "stdout must hold exactly one JSON object")
  return JSON.parse(stdout)
}

const iso = (sec) => new Date(sec * 1000).toISOString()
const event = (at, name, note = "") => `${at} ${iso(at)} ${name}${note ? ` ${note}` : ""}`

function setField(repo, rel, name, value) {
  const file = `${rel}/task.md`
  const md = repo.read(file)
  const line = new RegExp(`^${name}:.*$`, "m")
  repo.write(file, line.test(md) ? md.replace(line, `${name}: ${value}`) : md.replace(/^---\n/, `---\n${name}: ${value}\n`))
}

// A fake `gh` at the system boundary: it records its calls and answers one merged PR.
function fakeGh(repo) {
  const calls = repo.path("gh-calls.log")
  repo.write("fakebin/gh", [
    "#!/usr/bin/env bash",
    `echo "$*" >> "${calls}"`,
    'if [ "$1 $2" = "auth status" ]; then exit 0; fi',
    'if [ "$1 $2" = "pr view" ]; then',
    '  echo \'{"mergedAt":"2026-11-20T12:00:00Z","additions":120,"deletions":30,"changedFiles":7,"state":"MERGED"}\'',
    "  exit 0",
    "fi",
    "exit 1",
    "",
  ].join("\n"))
  chmodSync(repo.path("fakebin/gh"), 0o755)
  return { PATH: `${repo.path("fakebin")}:${process.env.PATH}`, calls: () => (existsSync(calls) ? readFileSync(calls, "utf8") : "") }
}

test("[metrics-board:AC-7] metrics --json is the single data source, filtered by date and task", async (t) => {
  const repo = metricsRepo()
  t.after(() => repo.remove())
  const t0 = Date.UTC(2026, 10, 1, 0, 0, 0) / 1000
  const alpha = repo.addTask({ slug: "alpha", status: "done", date: "2026-11-01" })
  setField(repo, alpha, "pr", "42")
  repo.write(`${alpha}/events.log`, [
    event(t0, "started"),
    event(t0 + 600, "plan_ready"),
    event(t0 + 1200, "approved"),
    event(t0 + 2400, "pr_opened"),
  ].join("\n") + "\n")
  const beta = repo.addTask({ slug: "beta", status: "done", date: "2026-11-30" })
  repo.write(`${beta}/events.log`, [event(t0, "started"), event(t0 + 60, "plan_ready"), event(t0 + 120, "plan_feedback")].join("\n") + "\n")
  repo.addTask({ slug: "early", status: "planning", date: "2026-10-31" })
  repo.addTask({ slug: "late", status: "planning", date: "2026-12-01" })
  repo.commit()

  await t.test("the document matches C-1 and nothing else", () => {
    const doc = json(repo)
    assert.deepEqual(sorted(Object.keys(doc)), sorted(TOP))
    assert.deepEqual(sorted(Object.keys(doc.summary)), sorted(SUMMARY))
    assert.deepEqual(sorted(Object.keys(doc.tasks[0])), sorted(TASK))
    assert.deepEqual(sorted(Object.keys(doc.summary.rates)), sorted(RATES))
    assert.deepEqual(sorted(Object.keys(doc.tasks[0].flow_s)), sorted(FLOW))
    assert.deepEqual(sorted(Object.keys(doc.tasks[0].red)), sorted(["acs", "reds", "re_reds", "no_red"]))
    assert.deepEqual(sorted(Object.keys(doc.summary.blocked)), sorted(["count", "total_s", "waiting_count", "waiting_total_s"]))
    assert.deepEqual(sorted(Object.keys(doc.summary.verification)), sorted(["runs", "failures_by_script"]))
    assert.deepEqual(sorted(Object.keys(doc.summary.review)), sorted(["rounds", "findings_by_category", "blocker_major_by_category"]))
    assert.deepEqual(sorted(Object.keys(doc.series[0])), sorted(SERIES))
    assert.equal(doc.schema, 1)
    assert.ok(!Number.isNaN(Date.parse(doc.generated_at)))
  })

  await t.test("--since/--until filter inclusively by the folder date, series by ISO week", () => {
    const doc = json(repo, ["--json", "--since", "2026-11-01", "--until", "2026-11-30"])
    assert.deepEqual(doc.tasks.map((task) => task.slug), ["alpha", "beta"])
    assert.deepEqual(doc.range, { since: "2026-11-01", until: "2026-11-30" })
    assert.deepEqual(doc.series.map((week) => week.week), ["2026-W44", "2026-W49"])
    assert.deepEqual(doc.series.map((week) => week.tasks), [1, 1])
  })

  await t.test("--task keeps one task", () => {
    const doc = json(repo, ["--json", "--task", "alpha"])
    assert.deepEqual(doc.tasks.map((task) => task.slug), ["alpha"])
    assert.equal(doc.summary.tasks, 1)
  })

  await t.test("--no-gh leaves merge-based fields null", () => {
    const doc = json(repo, ["--json", "--task", "alpha", "--no-gh"])
    assert.equal(doc.gh, false)
    assert.equal(doc.tasks[0].flow_s.lead, null)
    assert.equal(doc.tasks[0].flow_s.pr_to_merge, null)
    assert.equal(doc.tasks[0].diff, null)
  })

  await t.test("gh gives merge time and diff size, cached once merged", () => {
    const gh = fakeGh(repo)
    const doc = json(repo, ["--json", "--task", "alpha"], gh)
    const task = doc.tasks[0]
    const merged = Date.parse("2026-11-20T12:00:00Z") / 1000
    assert.equal(doc.gh, true)
    assert.equal(task.merged, true)
    assert.equal(task.flow_s.lead, merged - t0)
    assert.equal(task.flow_s.pr_to_merge, merged - (t0 + 2400))
    assert.deepEqual(task.diff, { additions: 120, deletions: 30, files: 7 })
    // A merged PR is cached permanently: a second run must not ask GitHub again.
    json(repo, ["--json", "--task", "alpha"], gh)
    assert.equal(gh.calls().split("\n").filter((line) => line.startsWith("pr view 42")).length, 1)
  })

  await t.test("an invalid date or an unknown task exits 1 with a metrics: message", () => {
    for (const args of [["--json", "--since", "2026-13-01"], ["--json", "--until", "yesterday"],
      ["--json", "--task", "nope"]]) {
      const result = run(repo, args)
      assert.equal(result.status, 1, args.join(" "))
      assert.match(result.stderr, /^metrics: /)
      assert.equal(result.stdout, "")
    }
  })

  await t.test("the Markdown report is rendered from the same document", () => {
    const result = run(repo, ["--since", "2026-11-01", "--until", "2026-11-30", "--no-gh"])
    assert.equal(result.status, 0)
    assert.equal(result.stderr, "")
    for (const heading of ["# Workflow metrics since 2026-11-01 until 2026-11-30", "## Flow (medians)",
      "## Quality & autonomy", "## Cost", "## Escaped defects & size", "## Per task", "## Stage time",
      "## Blocked", "## Red rework", "## Verification", "## Review"]) {
      assert.ok(result.stdout.includes(heading), `missing section: ${heading}`)
    }
    assert.match(result.stdout, /\| alpha \|/)
  })
})
