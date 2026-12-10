// AC-10: `metrics --publish --dry-run` prints the C-2 payload and its target and sends nothing. The
// payload is built field by field from an allowlist, so no project-specific string can reach it.
// AC-11: `metrics --publish` creates the label and one issue per project, comments the payload once,
// and degrades to by-hand text (exit 3) whenever it cannot post.
// Driven through `bin/metrics` over fixture projects; `gh` is faked at the system boundary.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import { fakeGh, makeRepo } from "./lib/fixture.mjs"

const TOOLS = [".prompt-and-pray/bin/tasks", ".prompt-and-pray/bin/lib-tasks.sh", ".prompt-and-pray/bin/metrics",
  ".prompt-and-pray/lib/tasks.mjs", ".prompt-and-pray/lib/metrics.mjs", ".prompt-and-pray/lib/publish.mjs"]

// C-2, the publish payload: exactly these fields.
const C2 = ["schema", "generated_at", "project", "starter_version", "range", "tasks", "merged", "tiers",
  "flow_median_min", "duration_buckets", "stage_total_min", "blocked", "rates", "escaped", "roles", "red",
  "verification", "review"]
const BUCKETS = ["<1h", "1-4h", "4-24h", ">1d"]
const sorted = (keys) => [...keys].sort()

// The strings that must never leave the machine (KB-12, C-2).
const SLUG = "secret-slug-zq"
const REASON = "waiting on vendor ACME-9182"
const BRANCH = "feat/secret-branch-zq"
const PR = "4711"
// Map keys are free text in review.md, verify.log and events.log, so they are sentinels too.
const CATEGORY = "secret-category"
const SCRIPT = "secret-script"
const ROLE = "secret-role"
const SENTINELS = [SLUG, REASON, "ACME-9182", BRANCH, "secret-branch", PR, CATEGORY, SCRIPT, ROLE]

const SYSTEM_DIRS = ["/usr/bin", "/bin", "/usr/local/bin"]
function nodeDir(repo) {
  const dir = repo.path("nodebin")
  mkdirSync(dir, { recursive: true })
  if (!existsSync(path.join(dir, "node"))) symlinkSync(process.execPath, path.join(dir, "node"))
  return dir
}
const basePath = (repo, ...extra) => [...extra, nodeDir(repo), ...SYSTEM_DIRS].join(":")

const STARTED = Date.UTC(2026, 10, 2, 9, 0, 0) / 1000
const MERGED = STARTED + 3000
const iso = (sec) => new Date(sec * 1000).toISOString()
const event = (at, name, note = "") => `${at} ${iso(at)} ${name}${note ? ` ${note}` : ""}`

// A project that uses the starter: the installed lock, one task full of identifying strings.
function projectRepo() {
  const repo = makeRepo()
  for (const file of TOOLS) repo.addTool(file)
  repo.write(".prompt-and-pray/lock", [
    "url=https://github.com/example-org/starter-repo",
    "ref=v2.2.0",
    "commit=abc123def4567890",
    "version=2.2.0",
    "",
  ].join("\n"))
  const rel = repo.addTask({ slug: SLUG, status: "done", date: "2026-11-02" })
  const md = repo.read(`${rel}/task.md`)
  repo.write(`${rel}/task.md`, md
    .replace(/^branch: .*$/m, `branch: ${BRANCH}`)
    .replace(/^status: .*$/m, "status: done")
    .replace(/^---\n\n# Task:/m, `pr: ${PR}\n---\n\n# Task: Secret Title QZ`))
  repo.write(`${rel}/events.log`, [
    event(STARTED, "started"),
    event(STARTED + 600, "plan_ready"),
    event(STARTED + 1200, "approved"),
    event(STARTED + 1300, "blocked", `"${REASON}"`),
    event(STARTED + 1900, "unblocked"),
    event(STARTED + 2400, "pr_opened"),
    event(STARTED + 2450, "subagent_run", "role=tech-lead status=completed"),
    event(STARTED + 2460, "subagent_run", `role=${ROLE} status=error`),
  ].join("\n") + "\n")
  repo.write(`${rel}/verify.log`, [
    `${STARTED + 2470} ${iso(STARTED + 2470)} run=1 lint fail exit=1`,
    `${STARTED + 2470} ${iso(STARTED + 2470)} run=1 ${SCRIPT} fail exit=1`,
    "",
  ].join("\n"))
  repo.write(`${rel}/review.md`, [
    `# Code review: ${SLUG}`,
    "",
    "## Round 1 — 2026-11-02",
    "**Verdict:** PASS  ·  blocker: 0 · major: 1 · minor: 0 · nit: 0",
    "",
    "| ID | Severity | Category | Location | Finding | Evidence | Suggested fix | Resolution |",
    "|---|---|---|---|---|---|---|---|",
    "| R-1 | major | correctness | `a.mjs:1` | a finding | evidence | fix | fixed |",
    `| R-2 | minor | ${CATEGORY} | \`b.mjs:2\` | another finding | evidence | fix | fixed |`,
    "",
  ].join("\n"))
  return repo
}

function environment(repo, gh, extra = {}) {
  return {
    ...process.env,
    HOME: repo.path("home"),
    PATH: basePath(repo, ...(gh ? [gh.dir] : [])),
    ...(gh ? { GH_STATE: gh.state, GH_MERGED_AT: iso(MERGED) } : {}),
    ...extra,
  }
}

function run(repo, args, gh, extra = {}) {
  return spawnSync(repo.path(".prompt-and-pray/bin/metrics"), args,
    { cwd: repo.root, encoding: "utf8", env: environment(repo, gh, extra) })
}

function payloadOf(stdout) {
  const match = /```json\n([\s\S]*?)\n```/.exec(stdout)
  assert.ok(match, "stdout must hold the payload in a fenced json block")
  return JSON.parse(match[1])
}

const shaOf = (text) => /<!-- payload-sha:([0-9a-f]{12}) -->/.exec(text)?.[1] ?? ""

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
    assert.equal(payload.schema, 2)
    assert.equal(payload.starter_version, "2.2.0")
    assert.match(payload.project, /^[0-9a-f]{12}$/)
    assert.deepEqual(payload.range, { since: null, until: null })
    assert.equal(payload.tasks, 1)
    assert.equal(payload.blocked.count, 1)
    assert.equal(payload.review.rounds, 1)
    assert.deepEqual(payload.review.findings_by_category, { correctness: 1, other: 1 })
    // The named keys are kept; every unknown key is aggregated as "other", so free text cannot be
    // published verbatim.
    assert.deepEqual(payload.verification.failures_by_script, { lint: 1, other: 1 })
    assert.deepEqual(payload.roles, {
      "tech-lead": { runs: 1, failed: 0, minutes: 0, untimed: 1 },
      other: { runs: 1, failed: 1, minutes: 0, untimed: 1 },
    })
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
      .map((result) => shaOf(result.stdout))
    assert.match(shas[0], /^[0-9a-f]{12}$/)
    assert.equal(shas[0], shas[1])
  })
})

test("[metrics-board:AC-11] publish posts one comment per project", async (t) => {
  await t.test("the first publish creates the label and the issue with the payload", () => {
    const repo = projectRepo()
    const gh = fakeGh(repo)
    try {
      repo.commit()
      const preview = payloadOf(run(repo, ["--publish", "--dry-run"], gh).stdout)
      const result = run(repo, ["--publish"], gh)
      assert.equal(result.status, 0, result.stderr)
      assert.deepEqual(gh.labels(), ["metrics"])
      assert.match(gh.calls(), /^label create metrics /m)
      const issues = gh.issues()
      assert.equal(issues.length, 1)
      assert.equal(issues[0].title, `metrics: ${preview.project}`)
      assert.equal(issues[0].comments.length, 1)
      // What is posted is exactly the previewed payload, identified by the same dedupe key.
      const posted = payloadOf(issues[0].comments[0].body)
      assert.deepEqual(posted.project, preview.project)
      assert.equal(shaOf(issues[0].comments[0].body), shaOf(run(repo, ["--publish", "--dry-run"], gh).stdout))
      assert.match(result.stdout, new RegExp(issues[0].url))
    } finally {
      repo.remove()
    }
  })

  await t.test("the same numbers are not posted twice", () => {
    const repo = projectRepo()
    const gh = fakeGh(repo)
    try {
      repo.commit()
      assert.equal(run(repo, ["--publish"], gh).status, 0)
      const again = run(repo, ["--publish"], gh)
      assert.equal(again.status, 0, again.stderr)
      assert.equal(gh.issues().length, 1)
      assert.equal(gh.issues()[0].comments.length, 1)
      assert.match(again.stdout, /already/)
    } finally {
      repo.remove()
    }
  })

  await t.test("new numbers add one comment to the same issue", () => {
    const repo = projectRepo()
    const gh = fakeGh(repo)
    try {
      repo.commit()
      assert.equal(run(repo, ["--publish"], gh).status, 0)
      repo.addTask({ slug: "another-task-zq", status: "done", date: "2026-11-03" })
      repo.commit("another task")
      const result = run(repo, ["--publish"], gh)
      assert.equal(result.status, 0, result.stderr)
      assert.equal(gh.issues().length, 1, "an issue is found by its exact title, never duplicated")
      assert.equal(gh.issues()[0].comments.length, 2)
    } finally {
      repo.remove()
    }
  })

  await t.test("a differently titled issue is not mistaken for this project's", () => {
    const repo = projectRepo()
    const gh = fakeGh(repo)
    try {
      repo.commit()
      writeFileSync(path.join(gh.state, "issues.json"), JSON.stringify([
        { number: 1, title: "metrics: 000000000000", url: "https://github.com/example-org/starter-repo/issues/1", comments: [] },
      ]))
      const result = run(repo, ["--publish"], gh)
      assert.equal(result.status, 0, result.stderr)
      assert.equal(gh.issues().length, 2)
      assert.ok(gh.issues()[0].comments.length === 0, "the other project's issue is untouched")
    } finally {
      repo.remove()
    }
  })

  await t.test("without gh, authentication, a GitHub upstream or on a gh failure it prints the text and exits 3", () => {
    const cases = [
      ["gh is not installed or not working", () => [{ GH_FAIL: "all" }, /not installed or not working/]],
      ["gh is not authenticated", (repo, gh) => [{ GH_UNAUTHENTICATED: "1" }, /not authenticated/]],
      ["the upstream is not GitHub", (repo) => {
        repo.write(".prompt-and-pray/lock", "url=https://gitlab.com/example-org/starter-repo\nversion=2.2.0\n")
        return [{}, /not a GitHub|upstream/]
      }],
      ["the issue cannot be created", (repo) => [{ GH_FAIL: "issue create" }, /issue create/]],
      ["the comment cannot be posted", (repo) => [{ GH_FAIL: "issue comment" }, /issue comment/]],
      ["GitHub cannot be listed", (repo) => [{ GH_FAIL: "issue list" }, /issue list/]],
    ]
    for (const [name, prepare] of cases) {
      const repo = projectRepo()
      try {
        repo.commit()
        const gh = fakeGh(repo)
        if (name === "the comment cannot be posted") {
          assert.equal(run(repo, ["--publish"], gh).status, 0)
          // New numbers, so the dedupe check lets the failing comment through.
          repo.addTask({ slug: "newer-task-zq", status: "done", date: "2026-11-05" })
          repo.commit("newer task")
        }
        const [extra, message] = prepare(repo, gh)
        const result = run(repo, ["--publish"], gh, extra)
        assert.equal(result.status, 3, name)
        assert.match(result.stderr, message, name)
        // The text to post by hand: title, label and the same payload body.
        assert.match(result.stdout, /^Title: metrics: [0-9a-f]{12}$/m, name)
        assert.match(result.stdout, /^Label: metrics$/m, name)
        assert.match(result.stdout, /<!-- payload-sha:[0-9a-f]{12} -->/, name)
      } finally {
        repo.remove()
      }
    }
  })

  await t.test("inside the starter repository it refuses", () => {
    const repo = projectRepo()
    const gh = fakeGh(repo)
    try {
      repo.write(".prompt-and-pray/IS_UPSTREAM", "")
      repo.commit()
      const result = run(repo, ["--publish"], gh)
      assert.equal(result.status, 1)
      assert.match(result.stderr, /starter repository/)
      // Nothing is sent: the only calls are the reads that build the document.
      const writes = gh.calls().split("\n").filter((line) => /^(issue|label|comment|api|repo)\b/.test(line))
      assert.deepEqual(writes, [])
    } finally {
      repo.remove()
    }
  })
})

// A project with timed runs (C-3), so the payload has agent minutes to publish.
test("[agent-minutes:AC-5] publish payload has minutes and no tokens or cost", async (t) => {
  const repo = projectRepo()
  t.after(() => repo.remove())
  const rel = `docs/tasks/2026-11-02-${SLUG}`
  repo.write(`${rel}/events.log`, repo.read(`${rel}/events.log`) + [
    event(STARTED + 2465, "subagent_run", "role=tech-lead status=completed secs=90"),
    event(STARTED + 2470, "subagent_run", "role=tech-lead status=completed secs=90"),
  ].join("\n") + "\n")
  repo.commit()
  const gh = fakeGh(repo)

  await t.test("it matches C-2: schema 2, minutes and untimed rows, no tokens or cost", () => {
    const result = run(repo, ["--publish", "--dry-run"], gh)
    assert.equal(result.status, 0, result.stderr)
    const payload = payloadOf(result.stdout)
    assert.deepEqual(sorted(Object.keys(payload)), sorted(C2))
    assert.equal(payload.schema, 2)
    assert.ok(!("tokens" in payload), "tokens are gone")
    assert.ok(!("cost_usd" in payload), "cost_usd is gone")
    for (const row of Object.values(payload.roles)) {
      assert.deepEqual(sorted(Object.keys(row)), sorted(["failed", "minutes", "runs", "untimed"]))
    }
    // The legacy line stays untimed; the timed ones add whole minutes; unknown roles collapse to other.
    assert.deepEqual(payload.roles, {
      "tech-lead": { runs: 3, failed: 0, minutes: 3, untimed: 1 },
      other: { runs: 1, failed: 1, minutes: 0, untimed: 1 },
    })
  })

  await t.test("no private value and no cost vocabulary reaches the payload", () => {
    const text = JSON.stringify(payloadOf(run(repo, ["--publish", "--dry-run"], gh).stdout))
    for (const sentinel of [...SENTINELS, repo.root, path.basename(repo.root), "Secret Title"]) {
      assert.ok(!text.includes(sentinel), `payload must not contain: ${sentinel}`)
    }
    assert.doesNotMatch(text, /tokens|cost_usd|USD/i)
  })
})
