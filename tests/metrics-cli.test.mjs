// AC-7: `metrics --json` is the single, machine-readable data source (C-1), with the time range and
// the query flags; the Markdown report is rendered from that same document. Driven through
// `bin/metrics` over fixture repositories; `gh` is faked at the system boundary.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import { REPO, makeRepo } from "./lib/fixture.mjs"

const TOOLS = [".prompt-and-pray/bin/tasks", ".prompt-and-pray/bin/lib-tasks.sh", ".prompt-and-pray/bin/metrics",
  ".prompt-and-pray/lib/tasks.mjs", ".prompt-and-pray/lib/metrics.mjs", ".prompt-and-pray/lib/publish.mjs"]
const TOP = ["schema", "generated_at", "range", "gh", "summary", "tasks", "series", "warnings"]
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

// A PATH with the tools the fixture needs and nothing else: `node` is linked into the fixture (it may
// live next to opencode's shim), and the real `gh` and `opencode` stay out of the tests, so only the
// fakes at those system boundaries are ever called.
const SYSTEM_DIRS = ["/usr/bin", "/bin", "/usr/local/bin"]
function nodeDir(repo) {
  const dir = repo.path("nodebin")
  mkdirSync(dir, { recursive: true })
  if (!existsSync(path.join(dir, "node"))) symlinkSync(process.execPath, path.join(dir, "node"))
  return dir
}
const basePath = (repo, ...extra) => [...extra, nodeDir(repo), ...SYSTEM_DIRS].join(":")

function run(repo, args, env = {}) {
  return spawnSync(repo.path(".prompt-and-pray/bin/metrics"), args,
    { cwd: repo.root, encoding: "utf8", env: { ...process.env, HOME: repo.path("home"), PATH: basePath(repo), ...env } })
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
const task = (doc, slug) => doc.tasks.find((entry) => entry.slug === slug)
const untimedWarnings = (doc) => doc.warnings.filter((warning) => /untimed/.test(warning))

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
  return { PATH: basePath(repo, repo.path("fakebin")), calls: () => (existsSync(calls) ? readFileSync(calls, "utf8") : "") }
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
    assert.equal(doc.schema, 2)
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
      "## Quality & autonomy", "## Agent minutes", "## Escaped defects & size", "## Per task", "## Stage time",
      "## Blocked", "## Red rework", "## Verification", "## Review"]) {
      assert.ok(result.stdout.includes(heading), `missing section: ${heading}`)
    }
    assert.match(result.stdout, /\| alpha \|/)
  })
})

// A fake `opencode` at the system boundary: it only records that it was called (AC-4 proves it never is).
function recordingOpencode(repo) {
  const calls = repo.path("opencode-calls.log")
  repo.write("fakeopencode/opencode", [
    "#!/usr/bin/env bash",
    `echo "$*" >> "${calls}"`,
    "exit 0",
    "",
  ].join("\n"))
  chmodSync(repo.path("fakeopencode/opencode"), 0o755)
  return { PATH: basePath(repo, repo.path("fakeopencode")), calls: () => (existsSync(calls) ? readFileSync(calls, "utf8") : "") }
}

test("[agent-minutes:AC-3] roles carry minutes, untimed legacy runs warn", async (t) => {
  const repo = metricsRepo()
  t.after(() => repo.remove())
  const t0 = Date.UTC(2026, 10, 1, 0, 0, 0) / 1000
  const alpha = repo.addTask({ slug: "alpha", status: "done", date: "2026-11-01" })
  repo.write(`${alpha}/events.log`, [
    event(t0, "started"),
    event(t0 + 90, "subagent_run", "role=software-engineer status=completed secs=90"),
    event(t0 + 180, "subagent_run", "role=software-engineer status=error secs=30"),
    // Legacy line from 2.2.0: no secs, so its duration is unknown.
    event(t0 + 200, "subagent_run", "role=tech-lead status=completed"),
  ].join("\n") + "\n")
  const beta = repo.addTask({ slug: "beta", status: "done", date: "2026-11-30" })
  repo.write(`${beta}/events.log`, [
    event(t0 + 400, "subagent_run", "role=tech-lead status=completed secs=60"),
  ].join("\n") + "\n")
  repo.commit()

  await t.test("every roles map is {runs, failed, secs, untimed}", () => {
    const doc = json(repo)
    assert.deepEqual(doc.summary.roles, {
      "software-engineer": { runs: 2, failed: 1, secs: 120, untimed: 0 },
      "tech-lead": { runs: 2, failed: 0, secs: 60, untimed: 1 },
    })
    assert.deepEqual(task(doc, "alpha").roles, {
      "software-engineer": { runs: 2, failed: 1, secs: 120, untimed: 0 },
      "tech-lead": { runs: 1, failed: 0, secs: 0, untimed: 1 },
    })
    assert.deepEqual(task(doc, "beta").roles["tech-lead"], { runs: 1, failed: 0, secs: 60, untimed: 0 })
  })

  await t.test("a legacy line counts in runs and untimed, adds 0 seconds, and warns with the count", () => {
    const doc = json(repo)
    assert.match(doc.warnings.join("\n"), /alpha: 1 subagent run\(s\) without secs \(untimed\)/)
    assert.doesNotMatch(doc.warnings.join("\n"), /beta: .*untimed/)
  })

  await t.test("--since, --until and --task aggregate over the selected tasks", () => {
    const onlyAlpha = json(repo, ["--json", "--since", "2026-11-01", "--until", "2026-11-01"])
    assert.deepEqual(onlyAlpha.summary.roles["tech-lead"], { runs: 1, failed: 0, secs: 0, untimed: 1 })
    const forBeta = json(repo, ["--json", "--task", "beta"])
    assert.deepEqual(forBeta.summary.roles, { "tech-lead": { runs: 1, failed: 0, secs: 60, untimed: 0 } })
    assert.deepEqual(untimedWarnings(forBeta), [])
  })

  await t.test("the Markdown report has an Agent minutes section, not Cost", () => {
    const result = run(repo, ["--no-gh"])
    assert.equal(result.status, 0)
    const minutes = result.stdout.split("## Agent minutes")[1].split("\n## ")[0]
    assert.match(minutes, /\| software-engineer \| 2 \| 2 \| 0 \|/)
    assert.match(minutes, /\| tech-lead \| 1 \| 2 \| 1 \|/)
    assert.ok(!result.stdout.includes("## Cost"), "the Cost section is gone")
    assert.ok(!result.stdout.includes("## Cost proxies"), "the Cost proxies section is gone")
  })

  await t.test("the task block shows its total agent minutes", () => {
    const result = run(repo, ["--task", "alpha"])
    assert.equal(result.status, 0)
    assert.match(result.stdout, /\| Agent minutes · untimed runs \| 2 min · 1 \|/)
  })
})

test("[subagent-jobs:AC-4] a completed run with secs=0 warns that its duration was probably not measured", (t) => {
  const repo = metricsRepo()
  t.after(() => repo.remove())
  const t0 = Date.UTC(2026, 10, 1, 0, 0, 0) / 1000
  const alpha = repo.addTask({ slug: "alpha", status: "done", date: "2026-11-01" })
  repo.write(`${alpha}/events.log`, [
    event(t0, "subagent_run", "role=tech-lead status=completed secs=0"),
    event(t0 + 1, "subagent_run", "role=software-engineer status=completed secs=0"),
    // A run that failed at once can really take 0 s.
    event(t0 + 2, "subagent_run", "role=software-engineer status=error secs=0"),
    event(t0 + 3, "subagent_run", "role=tech-lead status=completed secs=10"),
  ].join("\n") + "\n")
  const beta = repo.addTask({ slug: "beta", status: "done", date: "2026-11-30" })
  repo.write(`${beta}/events.log`, event(t0, "subagent_run", "role=tech-lead status=completed secs=60") + "\n")
  repo.commit()

  const doc = json(repo)
  assert.match(doc.warnings.join("\n"), /alpha: 2 completed subagent run\(s\) with secs=0 \(duration probably not measured\)/)
  assert.doesNotMatch(doc.warnings.join("\n"), /beta: .*secs=0/)
  assert.deepEqual(task(doc, "alpha").roles["tech-lead"], { runs: 2, failed: 0, secs: 10, untimed: 0 })
})

test("[agent-minutes:AC-4] no cost key, opencode never called, --no-cost rejected", async (t) => {
  const repo = metricsRepo()
  t.after(() => repo.remove())
  repo.addTask({ slug: "alpha", status: "done", date: "2026-11-01" })
  repo.commit()
  const opencode = recordingOpencode(repo)

  await t.test("the document is schema 2 and has no cost key", () => {
    const doc = json(repo, ["--json"], opencode)
    assert.equal(doc.schema, 2)
    assert.ok(!("cost" in doc), "the top-level cost key is gone")
    assert.doesNotMatch(JSON.stringify(doc), /tokens|cost_usd|opencode stats/i)
  })

  await t.test("the text report mentions no cost, tokens or opencode stats", () => {
    const result = run(repo, ["--no-gh"], opencode)
    assert.equal(result.status, 0, result.stderr)
    assert.doesNotMatch(result.stdout, /Cost|tokens|USD|opencode stats/)
  })

  await t.test("the fake opencode was never called, and no database is read", () => {
    assert.equal(opencode.calls(), "")
    const source = readFileSync(path.join(REPO, ".prompt-and-pray/lib/metrics.mjs"), "utf8")
    assert.doesNotMatch(source, /opencode\.db/)
  })

  await t.test("--no-cost is rejected as an unknown option, with the usage text", () => {
    const result = run(repo, ["--json", "--no-cost"], opencode)
    assert.equal(result.status, 1)
    assert.equal(result.stdout, "")
    assert.match(result.stderr, /metrics: unknown argument --no-cost/)
    assert.match(result.stderr, /Usage: \.prompt-and-pray\/bin\/metrics/)
  })
})
