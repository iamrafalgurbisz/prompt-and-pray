// AC-10: `metrics --publish --dry-run` prints the C-2 payload and its target and sends nothing. The
// payload is built field by field from an allowlist, so no project-specific string can reach it.
// Driven through `bin/metrics` over a fixture project; `gh` is faked at the system boundary.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import { makeRepo } from "./lib/fixture.mjs"

const TOOLS = [".ai-workflow/bin/tasks", ".ai-workflow/bin/lib-tasks.sh", ".ai-workflow/bin/metrics",
  ".ai-workflow/lib/tasks.mjs", ".ai-workflow/lib/metrics.mjs", ".ai-workflow/lib/publish.mjs"]

// C-2, the publish payload: exactly these fields.
const C2 = ["schema", "generated_at", "project", "starter_version", "range", "tasks", "merged", "tiers",
  "flow_median_min", "duration_buckets", "stage_total_min", "blocked", "rates", "escaped", "roles", "red",
  "verification", "review", "tokens", "cost_usd"]
const BUCKETS = ["<1h", "1-4h", "4-24h", ">1d"]
const sorted = (keys) => [...keys].sort()

// The strings that must never leave the machine (KB-12, C-2).
const SLUG = "secret-slug-zq"
const REASON = "waiting on vendor ACME-9182"
const BRANCH = "feat/secret-branch-zq"
const PR = "4711"
const SENTINELS = [SLUG, "secret-slug-zq", REASON, "ACME-9182", BRANCH, "secret-branch", PR]

const SYSTEM_DIRS = ["/usr/bin", "/bin", "/usr/local/bin"]
function nodeDir(repo) {
  const dir = repo.path("nodebin")
  mkdirSync(dir, { recursive: true })
  if (!existsSync(path.join(dir, "node"))) symlinkSync(process.execPath, path.join(dir, "node"))
  return dir
}
const basePath = (repo, ...extra) => [...extra, nodeDir(repo), ...SYSTEM_DIRS].join(":")

const STARTED = Date.UTC(2026, 10, 2, 9, 0, 0) / 1000
const iso = (sec) => new Date(sec * 1000).toISOString()
const event = (at, name, note = "") => `${at} ${iso(at)} ${name}${note ? ` ${note}` : ""}`

// A project that uses the starter: the installed lock, one task full of identifying strings.
function projectRepo() {
  const repo = makeRepo()
  for (const file of TOOLS) repo.addTool(file)
  repo.write(".ai-workflow/lock", [
    "url=https://github.com/example-org/starter-repo",
    "ref=v2.2.0",
    "commit=abc123def4567890",
    "version=2.2.0",
    "",
  ].join("\n"))
  const rel = repo.addTask({ slug: SLUG, status: "done", date: "2026-11-02", branch: BRANCH })
  const md = repo.read(`${rel}/task.md`)
  repo.write(`${rel}/task.md`, md
    .replace(/^branch: .*$/m, `branch: ${BRANCH}`)
    .replace(/^status: .*$/m, "status: done")
    .replace(/^type: .*$/m, "type: feat")
    .replace(/^---\n\n# Task:/m, `pr: ${PR}\n---\n\n# Task: Secret Title QZ`))
  repo.write(`${rel}/events.log`, [
    event(STARTED, "started"),
    event(STARTED + 600, "plan_ready"),
    event(STARTED + 1200, "approved"),
    event(STARTED + 1300, "blocked", `"${REASON}"`),
    event(STARTED + 1900, "unblocked"),
    event(STARTED + 2400, "pr_opened"),
  ].join("\n") + "\n")
  repo.write(`${rel}/review.md`, [
    "# Code review: " + SLUG,
    "",
    "## Round 1 — 2026-11-02",
    "**Verdict:** PASS  ·  blocker: 0 · major: 1 · minor: 0 · nit: 0",
    "",
    "| ID | Severity | Category | Location | Finding | Evidence | Suggested fix | Resolution |",
    "|---|---|---|---|---|---|---|---|",
    "| R-1 | major | correctness | `a.mjs:1` | a finding | evidence | fix | fixed |",
    "",
  ].join("\n"))
  return repo
}

// A fake `gh` at the system boundary: it records every call and answers one merged PR.
function fakeGh(repo) {
  const calls = repo.path("gh-calls.log")
  repo.write("fakebin/gh", [
    "#!/usr/bin/env bash",
    `echo "$*" >> "${calls}"`,
    'if [ "$1 $2" = "auth status" ]; then exit 0; fi',
    'if [ "$1 $2" = "pr view" ]; then',
    `  echo '{"mergedAt":"${iso(STARTED + 3000)}","additions":120,"deletions":30,"changedFiles":7,"state":"MERGED"}'`,
    "  exit 0",
    "fi",
    "exit 1",
    "",
  ].join("\n"))
  chmodSync(repo.path("fakebin/gh"), 0o755)
  return { PATH: basePath(repo, repo.path("fakebin")), calls: () => (existsSync(calls) ? readFileSync(calls, "utf8") : "") }
}

function run(repo, args, env = {}) {
  return spawnSync(repo.path(".ai-workflow/bin/metrics"), args,
    { cwd: repo.root, encoding: "utf8", env: { ...process.env, HOME: repo.path("home"), PATH: basePath(repo), ...env } })
}

function payloadOf(stdout) {
  const match = /```json\n([\s\S]*?)\n```/.exec(stdout)
  assert.ok(match, "stdout must hold the payload in a fenced json block")
  return JSON.parse(match[1])
}

test("[metrics-board:AC-10] publish dry-run shows an aggregate-only payload", async (t) => {
  const repo = projectRepo()
  t.after(() => repo.remove())
  repo.commit()

  await t.test("it prints the C-2 payload and the target, and nothing is sent", () => {
    const gh = fakeGh(repo)
    const result = run(repo, ["--publish", "--dry-run"], gh)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stderr, "")
    const payload = payloadOf(result.stdout)
    assert.deepEqual(sorted(Object.keys(payload)), sorted(C2))
    assert.equal(payload.schema, 1)
    assert.equal(payload.starter_version, "2.2.0")
    assert.match(payload.project, /^[0-9a-f]{12}$/)
    assert.deepEqual(payload.range, { since: null, until: null })
    assert.equal(payload.tasks, 1)
    assert.deepEqual(payload.blocked.count, 1)
    assert.equal(payload.review.rounds, 1)
    assert.deepEqual(payload.review.findings_by_category, { correctness: 1 })
    assert.equal(payload.tokens, null)
    assert.equal(payload.cost_usd, null)
    assert.match(result.stdout, /dry run/)
    // The target of a publish is stated: the upstream repository and the issue title.
    assert.match(result.stdout, /example-org\/starter-repo/)
    assert.match(result.stdout, new RegExp(`metrics: ${payload.project}`))
    // Nothing was sent: only read calls reached GitHub.
    const writes = gh.calls().split("\n").filter((line) => /^(issue|label|comment|api|repo)\b/.test(line))
    assert.deepEqual(writes, [])
  })

  await t.test("lead times become duration buckets", () => {
    const gh = fakeGh(repo)
    const payload = payloadOf(run(repo, ["--publish", "--dry-run"], gh).stdout)
    assert.deepEqual(sorted(Object.keys(payload.duration_buckets.lead)), sorted(BUCKETS))
    assert.deepEqual(payload.duration_buckets.lead, { "<1h": 1, "1-4h": 0, "4-24h": 0, ">1d": 0 })
    assert.equal(payload.flow_median_min.lead, 50)
    assert.equal(payload.merged, 1)
  })

  await t.test("no identifying string of the project reaches the payload", () => {
    const gh = fakeGh(repo)
    const payload = payloadOf(run(repo, ["--publish", "--dry-run"], gh).stdout)
    const text = JSON.stringify(payload)
    for (const sentinel of [...SENTINELS, repo.root, path.basename(repo.root), "Secret Title"]) {
      assert.ok(!text.includes(sentinel), `payload must not contain: ${sentinel}`)
    }
    assert.doesNotMatch(text, /\/tmp\//)
  })

  await t.test("the same data yields the same payload-sha, so a republish can be deduplicated", () => {
    const gh = fakeGh(repo)
    const shas = [run(repo, ["--publish", "--dry-run"], gh), run(repo, ["--publish", "--dry-run"], gh)]
      .map((result) => /<!-- payload-sha:([0-9a-f]{12}) -->/.exec(result.stdout)?.[1])
    assert.match(shas[0] ?? "", /^[0-9a-f]{12}$/)
    assert.equal(shas[0], shas[1])
  })
})
