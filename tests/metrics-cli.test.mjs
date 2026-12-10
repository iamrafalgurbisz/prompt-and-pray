// AC-7: `metrics --json` is the single, machine-readable data source (C-1), with the time range and
// the query flags; the Markdown report is rendered from that same document. Driven through
// `bin/metrics` over fixture repositories; `gh` is faked at the system boundary.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import { REPO, makeRepo } from "./lib/fixture.mjs"

const TOOLS = [".ai-workflow/bin/tasks", ".ai-workflow/bin/lib-tasks.sh", ".ai-workflow/bin/metrics",
  ".ai-workflow/lib/tasks.mjs", ".ai-workflow/lib/metrics.mjs", ".ai-workflow/lib/publish.mjs"]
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
  return spawnSync(repo.path(".ai-workflow/bin/metrics"), args,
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

// A fake `opencode` at the system boundary: it records its arguments and prints a stats document.
function fakeOpencode(repo, { json = null, exit = 0 } = {}) {
  const calls = repo.path("opencode-calls.log")
  repo.write("fakeopencode/opencode", [
    "#!/usr/bin/env bash",
    `echo "$*" >> "${calls}"`,
    json === null ? "cat <<'JSON'" : "cat <<'JSON'",
    json ?? STATS,
    "JSON",
    `exit ${exit}`,
    "",
  ].join("\n"))
  chmodSync(repo.path("fakeopencode/opencode"), 0o755)
  return { PATH: basePath(repo, repo.path("fakeopencode")), calls: () => (existsSync(calls) ? readFileSync(calls, "utf8") : "") }
}

// The shape documented for `opencode stats --json` (research, A-12): model is an object.
const STATS = JSON.stringify({
  range: { from: 1764547200000, to: 1767225600000 },
  sessions: 12, subagents: 5, prompts: 40, steps: 300, activeDays: 4, streak: 1, cost: 0.42,
  tokens: { input: 1000, output: 2000, reasoning: 300, cache: { read: 400, write: 500 } },
  activity: [{ date: "2026-11-01", steps: 5 }],
  models: [
    { model: { id: "openrouter/deepseek", providerID: "openrouter" }, steps: 120, tokens: { input: 700 }, cost: 0.42 },
    { model: { id: "claude-agent/opus", providerID: "claude-agent" }, steps: 180, tokens: { input: 300 }, cost: 0 },
  ],
})

test("[metrics-board:AC-8] cost and tokens come from opencode stats, never from the database", async (t) => {
  const repo = metricsRepo()
  t.after(() => repo.remove())
  repo.addTask({ slug: "alpha", status: "done", date: "2026-11-01" })
  repo.commit()

  await t.test("without --since it asks for all time and maps the document", () => {
    const opencode = fakeOpencode(repo)
    const doc = json(repo, ["--json"], opencode)
    assert.equal(doc.cost.available, true)
    assert.equal(doc.cost.scope, "project")
    assert.deepEqual(doc.cost.range, { from: 1764547200, to: 1767225600 })
    assert.deepEqual(doc.cost.tokens,
      { input: 1000, output: 2000, reasoning: 300, cache_read: 400, cache_write: 500 })
    assert.equal(doc.cost.cost_usd, 0.42)
    assert.equal(doc.cost.sessions, 12)
    assert.equal(doc.cost.subagents, 5)
    assert.equal(doc.cost.steps, 300)
    assert.deepEqual(doc.cost.models, [
      { model: "openrouter/deepseek", steps: 120, cost_usd: 0.42 },
      { model: "claude-agent/opus", steps: 180, cost_usd: 0 },
    ])
    assert.equal(opencode.calls().trim().split("\n").at(-1), "stats --json --project . --all")
    // What the cost is (and is not) must be stated where the number is read.
    assert.match(doc.cost.note, /per period/)
    assert.match(doc.cost.note, /partial/)
    assert.match(doc.cost.note, /another project/)
  })

  await t.test("--since asks for whole days", () => {
    const opencode = fakeOpencode(repo)
    const now = new Date()
    const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - 30 * 86400000)
      .toISOString().slice(0, 10)
    const doc = json(repo, ["--json", "--since", since], opencode)
    assert.equal(doc.cost.available, true)
    assert.equal(opencode.calls().trim().split("\n").at(-1), "stats --json --project . --days 30")
  })

  await t.test("--until, --no-cost, a missing or broken opencode make cost unavailable, exit code 0", () => {
    const opencode = fakeOpencode(repo)
    for (const [args, env, reason] of [
      [["--json", "--until", "2026-11-30"], opencode, /end date/],
      [["--json", "--no-cost"], opencode, /--no-cost/],
      [["--json"], {}, /not installed/],
    ]) {
      const result = run(repo, args, env)
      assert.equal(result.status, 0, args.join(" "))
      const cost = JSON.parse(result.stdout).cost
      assert.equal(cost.available, false, args.join(" "))
      assert.match(cost.reason, reason)
    }
    const broken = fakeOpencode(repo, { json: "not json at all" })
    assert.match(JSON.parse(run(repo, ["--json"], broken).stdout).cost.reason, /invalid JSON/)
    const failing = fakeOpencode(repo, { json: "{}", exit: 1 })
    // An empty JSON document is valid JSON; the failing exit is what makes it unavailable.
    assert.match(JSON.parse(run(repo, ["--json"], failing).stdout).cost.reason, /failed|unexpected/)
    const empty = fakeOpencode(repo, { json: "{}" })
    assert.match(JSON.parse(run(repo, ["--json"], empty).stdout).cost.reason, /unexpected/)
  })

  await t.test("no reference to the opencode database exists in the tool", () => {
    const source = readFileSync(path.join(REPO, ".ai-workflow/lib/metrics.mjs"), "utf8")
    assert.doesNotMatch(source, /opencode\.db/)
  })
})
