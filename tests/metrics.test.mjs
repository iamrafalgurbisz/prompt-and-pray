// AC-1, AC-2, AC-4, AC-5 (reader half), AC-6: the per-task derivation of `lib/metrics.mjs`, driven
// through the module's CLI over fixture repositories. The document is C-1 (see tests/metrics-cli.test.mjs
// for the full shape, ranges and the text report).
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import test from "node:test"
import { makeRepo } from "./lib/fixture.mjs"

const TOOLS = [".prompt-and-pray/bin/tasks", ".prompt-and-pray/bin/lib-tasks.sh",
  ".prompt-and-pray/lib/tasks.mjs", ".prompt-and-pray/lib/metrics.mjs", ".prompt-and-pray/lib/publish.mjs"]

// A repository the metrics module can run in: the real tools, synthetic task folders.
function metricsRepo() {
  const repo = makeRepo()
  for (const file of TOOLS) repo.addTool(file)
  return repo
}

function metrics(repo, args = ["--json"]) {
  return spawnSync(process.execPath, [repo.path(".prompt-and-pray/lib/metrics.mjs"), ...args],
    { cwd: repo.root, encoding: "utf8" })
}

function json(repo) {
  const result = metrics(repo)
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

function task(doc, slug) {
  const found = doc.tasks.find((entry) => entry.slug === slug)
  assert.ok(found, `task ${slug} missing from the document`)
  return found
}

const warningsFor = (doc, slug) => doc.warnings.filter((warning) => warning.startsWith(`${slug}: `))
const iso = (sec) => new Date(sec * 1000).toISOString()
const event = (at, name, note = "") => `${at} ${iso(at)} ${name}${note ? ` ${note}` : ""}`

function withHistory(repo, rel, lines) {
  repo.write(`${rel}/task.md`, `${repo.read(`${rel}/task.md`)}\n## Status history\n${lines.map((line) => `- ${line}`).join("\n")}\n`)
}

test("[metrics-board:AC-1] stage durations come from the status history", async (t) => {
  const repo = metricsRepo()
  t.after(() => repo.remove())
  const alpha = repo.addTask({ slug: "alpha", status: "done" })
  withHistory(repo, alpha, [
    "2026-12-01T00:00:00+0000 intake",
    "2026-12-01T00:10:00+0000 research",
    "2026-12-01T01:10:00+0000 planning",
    "2026-12-01T01:40:00+0000 implementing",
    "2026-12-01T03:40:00+0000 verifying",
    "2026-12-01T04:10:00+0000 reviewing",
    "2026-12-01T04:40:00+0000 done",
  ])
  const broken = repo.addTask({ slug: "broken", status: "planning" })
  withHistory(repo, broken, ["last tuesday", "2026-13-99 research"])
  const now = Math.floor(Date.now() / 1000)
  const current = repo.addTask({ slug: "current", status: "implementing" })
  withHistory(repo, current, [`${iso(now - 7200)} research`, `${iso(now - 3600)} implementing`])

  const doc = json(repo)

  assert.deepEqual(task(doc, "alpha").stage_s, {
    intake: 600, research: 3600, planning: 1800, implementing: 7200, verifying: 1800, reviewing: 1800,
  })
  assert.equal(task(doc, "alpha").open_status, null)
  // A malformed history: the task still appears, without stages, and says why.
  assert.deepEqual(task(doc, "broken").stage_s, {})
  const brokenWarnings = warningsFor(doc, "broken")
  assert.equal(brokenWarnings.filter((warning) => /status history/.test(warning)).length, 1)
  // The last non-done status is open and runs to now.
  assert.equal(task(doc, "current").open_status, "implementing")
  assert.equal(task(doc, "current").stage_s.research, 3600)
  assert.ok(Math.abs(task(doc, "current").stage_s.implementing - 3600) <= 10, "the open stage runs to now")
  // Summary totals are the sum of the per-task stages.
  assert.equal(doc.summary.stage_total_s.research, 7200)
  const sum = (values) => Object.values(values).reduce((total, value) => total + value, 0)
  assert.equal(sum(doc.summary.stage_total_s), doc.tasks.reduce((total, entry) => total + sum(entry.stage_s), 0))
})

test("[metrics-board:AC-2] blocked and waiting intervals keep their reasons", async (t) => {
  const repo = metricsRepo()
  t.after(() => repo.remove())
  const rel = repo.addTask({ slug: "blocky", status: "implementing" })
  const t0 = Date.UTC(2026, 11, 1, 0, 0, 0) / 1000
  repo.write(`${rel}/events.log`, [
    event(t0, "started"),
    event(t0 + 600, "plan_ready"),
    event(t0 + 1200, "approved"),
    event(t0 + 1800, "blocked", '"waiting for the API key"'),
    event(t0 + 3600, "unblocked"),
    event(t0 + 4000, "waiting", '"on B-3"'),
    event(t0 + 5000, "unblocked", "B-3 merged"),
    event(t0 + 6000, "pr_opened"),
    event(t0 + 7000, "blocked", '"review never answered"'),
  ].join("\n") + "\n")

  const doc = json(repo)

  assert.deepEqual(task(doc, "blocky").blocked, [
    { kind: "blocked", at: t0 + 1800, secs: 1800, reason: "waiting for the API key" },
    { kind: "waiting", at: t0 + 4000, secs: 1000, reason: "on B-3" },
    { kind: "blocked", at: t0 + 7000, secs: null, reason: "review never answered" },
  ])
  assert.deepEqual(doc.summary.blocked, { count: 2, total_s: 1800, waiting_count: 1, waiting_total_s: 1000 })
  // Autonomous build: approved → PR, minus the closed blocked and waiting intervals.
  assert.equal(task(doc, "blocky").flow_s.build, (t0 + 6000) - (t0 + 1200) - 1800 - 1000)
})

test("[metrics-board:AC-4] red rework comes from red.log", async (t) => {
  const repo = metricsRepo()
  t.after(() => repo.remove())
  const t0 = Date.UTC(2026, 11, 2, 0, 0, 0) / 1000
  const line = (ac, kind, extra = "") => `${t0} ${iso(t0)} ${ac} ${kind} head=abc exit=1 tests=tests/metrics.test.mjs:abcd${extra}`
  const redo = repo.addTask({ slug: "redo", status: "done" })
  repo.write(`${redo}/red.log`, [
    line("AC-1", "red"),
    "  | AssertionError: expected 1 to equal 2",
    line("AC-1", "red"),
    line("AC-2", "no-red", ' reason="the behavior already existed"'),
  ].join("\n") + "\n")
  repo.addTask({ slug: "nolog", status: "reviewing" })
  repo.addTask({ slug: "early", status: "planning" })

  const doc = json(repo)

  assert.deepEqual(task(doc, "redo").red, { acs: 2, reds: 2, re_reds: 1, no_red: 1 })
  assert.deepEqual(doc.summary.red, { acs: 2, reds: 2, re_reds: 1, no_red: 1 })
  assert.deepEqual(task(doc, "nolog").red, { acs: 0, reds: 0, re_reds: 0, no_red: 0 })
  assert.equal(task(doc, "early").red.reds, 0)
  // Past implementing without red evidence is a gap, not an error; before it, there is nothing to expect.
  assert.equal(warningsFor(doc, "nolog").filter((warning) => /red\.log/.test(warning)).length, 1)
  assert.equal(warningsFor(doc, "early").filter((warning) => /red\.log/.test(warning)).length, 0)
})

test("[metrics-board:AC-5] verification runs and failing scripts come from verify.log", async (t) => {
  const repo = metricsRepo()
  t.after(() => repo.remove())
  const t0 = Date.UTC(2026, 11, 3, 0, 0, 0) / 1000
  const line = (run, script, status, code) => `${t0} ${iso(t0)} run=${run} ${script} ${status} exit=${code}`
  const scripts = ["format", "lint", "typecheck", "test", "build", "trace-ac", "glossary"]
  const gated = repo.addTask({ slug: "gated", status: "verifying" })
  repo.write(`${gated}/verify.log`, [
    ...scripts.map((script) => line(1, script, script === "lint" ? "fail" : "pass", script === "lint" ? 1 : 0)),
    ...scripts.map((script) => line(2, script, "pass", 0)),
  ].join("\n") + "\n")
  // A legacy task: the runs are counted from progress.md, with no failure causes.
  const legacy = repo.addTask({ slug: "legacy", status: "done" })
  repo.write(`${legacy}/progress.md`, [
    "## Verification",
    "### Run 1 (2026-12-01, commit abc1234)",
    "### Run 2 (2026-12-02, commit def5678)",
  ].join("\n") + "\n")

  const doc = json(repo)

  assert.equal(task(doc, "gated").verify_runs, 2)
  assert.equal(task(doc, "legacy").verify_runs, 2)
  assert.equal(doc.summary.verification.runs, 4)
  assert.deepEqual(doc.summary.verification.failures_by_script, { lint: 1 })
  // First pass = the first run of a task had no failing script.
  assert.deepEqual(doc.summary.rates.verify_first_pass, { n: 0, of: 2 })
  assert.match(warningsFor(doc, "legacy").find((warning) => /verify\.log/.test(warning)) ?? "", /no failure causes/)
  assert.equal(warningsFor(doc, "gated").filter((warning) => /verify\.log/.test(warning)).length, 0)
})

test("[metrics-board:AC-6] review findings are tallied by the Category column header", async (t) => {
  const repo = metricsRepo()
  t.after(() => repo.remove())
  const rel = repo.addTask({ slug: "reviewed", status: "done" })
  // Round 1 has no Category column: every row is uncategorized.
  repo.write(`${rel}/review.md`, [
    "## Round 1 — 2026-12-01",
    "**Verdict:** CHANGES_REQUIRED  ·  blocker: 1 · major: 1 · minor: 1 · nit: 0",
    "### Findings",
    "| ID | Severity | Location | Finding | Evidence | Suggested fix | Resolution |",
    "|---|---|---|---|---|---|---|",
    "| R-1 | blocker | `a:1` | x | y | z | fixed |",
    "| R-2 | major | `a:2` | x | y | z | fixed |",
    "| R-3 | minor | `a:3` | x | y | z | open |",
    "",
    "## Round 2 — 2026-12-02",
    "**Verdict:** PASS  ·  blocker: 0 · major: 0 · minor: 1 · nit: 0",
    "### Findings",
    "| ID | Location | Category | Severity | Finding | Resolution |",
    "|---|---|---|---|---|---|",
    "| R-1 | `b:1` | design | minor | x | fixed |",
    "| R-2 | `b:2` | design | major | x | fixed |",
  ].join("\n") + "\n")
  repo.write(`${rel}/security-review.md`, [
    "## Round 1 — 2026-12-02",
    "**Verdict:** CHANGES_REQUIRED  ·  blocker: 0 · major: 1 · minor: 0 · nit: 0",
    "| ID | Severity | Category | Location | Finding | Resolution |",
    "|---|---|---|---|---|---|",
    "| S-1 | major | security | `c:1` | x | fixed |",
  ].join("\n") + "\n")
  const silent = repo.addTask({ slug: "silent", status: "done" })
  repo.write(`${silent}/review.md`, "# Review\n\nSome prose without rounds.\n")

  const doc = json(repo)

  assert.equal(task(doc, "reviewed").review_rounds, 2)
  assert.equal(doc.summary.review.rounds, 2)
  assert.deepEqual(doc.summary.review.findings_by_category,
    { uncategorized: 3, design: 2, security: 1 })
  assert.deepEqual(doc.summary.review.blocker_major_by_category,
    { uncategorized: 2, design: 1, security: 1 })
  assert.equal(task(doc, "reviewed").blocker_major, 4)
  // A review that cannot be parsed is reported, not silently counted as zero rounds.
  assert.equal(warningsFor(doc, "silent").filter((warning) => /review/.test(warning)).length, 1)
})
