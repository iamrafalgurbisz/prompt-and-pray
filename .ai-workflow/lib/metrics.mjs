// Workflow metrics (FLOW-7): one computation of the C-1 document, derived only from task artifacts,
// events.log, git and GitHub (plus opencode's measured usage from step 2.4). The text report is
// rendered from the same object, so the report, the board and publishing cannot disagree.
//
// `metrics --json` prints exactly one JSON object (C-1) on stdout; diagnostics go to stderr.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { listTasks, readTaskFile } from "./tasks.mjs"
import { publish } from "./publish.mjs"

const STATUSES = ["intake", "research", "planning", "plan-review", "awaiting-approval", "implementing",
  "verifying", "reviewing", "done"]
const SEVERITIES = ["blocker", "major", "minor", "nit"]

// --- small parsers ---------------------------------------------------------------------------

// field <markdown> <name>: a front-matter "name: value" line without its trailing comment.
export function field(md, name) {
  const match = md.match(new RegExp(`^${name}:[ \\t]*(.*)$`, "m"))
  return match ? match[1].replace(/[ \\t]+#.*$/, "").trim() : ""
}

// parseIso <"2026-12-01T00:10:00+0000"> → epoch seconds, or null.
export function parseIso(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})$/.exec(value)
  if (!match) return null
  const [, year, month, day, hour, minute, second, zone] = match
  let offset = 0
  if (zone !== "Z") {
    const digits = zone.slice(1).replace(":", "")
    offset = (zone[0] === "-" ? -1 : 1) * (Number(digits.slice(0, 2)) * 3600 + Number(digits.slice(2)) * 60)
  }
  return Date.UTC(+year, +month - 1, +day, +hour, +minute, +second) / 1000 - offset
}

// section <markdown> <heading>: the lines under "## <heading>", or null.
export function section(md, heading) {
  const lines = md.split("\n")
  const start = lines.findIndex((line) => line.trim() === `## ${heading}`)
  if (start < 0) return null
  let end = lines.findIndex((line, index) => index > start && /^## /.test(line))
  if (end < 0) end = lines.length
  return lines.slice(start + 1, end).join("\n")
}

// statusHistory <markdown>: [{at, status}] from the tool-written "## Status history", or null.
export function statusHistory(md) {
  const body = section(md, "Status history")
  if (body === null) return null
  const entries = []
  for (const line of body.split("\n")) {
    const match = /^- (\S+) ([a-z][a-z-]*)/.exec(line)
    const at = match ? parseIso(match[1]) : null
    if (at !== null) entries.push({ at, status: match[2] })
  }
  return entries
}

// stagesOf <entries> <now> → {stage: {status: seconds}, open: status|null}. Each segment ends at the
// next entry; the last non-done status is open and runs to now.
function stagesOf(entries, now) {
  const stage = {}
  let open = null
  const add = (status, secs) => { stage[status] = (stage[status] ?? 0) + secs }
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index]
    const next = entries[index + 1]
    if (next) {
      if (next.at >= entry.at) add(entry.status, next.at - entry.at)
    } else if (entry.status !== "done") {
      add(entry.status, Math.max(0, now - entry.at))
      open = entry.status
    }
  }
  return { stage, open }
}

// parseEvents <events.log> → [{at, event, note}]
export function parseEvents(log) {
  const events = []
  for (const line of log.split("\n")) {
    const match = /^(\d+) \S+ ([a-z][a-z_]*)(?: (.*))?$/.exec(line)
    if (match) events.push({ at: Number(match[1]), event: match[2], note: (match[3] ?? "").trim() })
  }
  return events
}

const unquote = (note) => note.replace(/^"([\s\S]*)"$/, "$1")

// blockedOf <events> → the blocked and waiting intervals, with the note as the reason.
export function blockedOf(events) {
  const out = []
  let open = null
  for (const event of events) {
    if (event.event === "blocked" || event.event === "waiting") {
      open = { kind: event.event, at: event.at, reason: unquote(event.note) }
    } else if (event.event === "unblocked" && open) {
      out.push({ ...open, secs: Math.max(0, event.at - open.at) })
      open = null
    }
  }
  if (open) out.push({ ...open, secs: null })
  return out
}

// rolesOf <events> → {"<agent>": {runs, failed}}. A legacy "role=… stage=…" line counts as completed.
export function rolesOf(events) {
  const roles = {}
  for (const event of events) {
    if (event.event !== "subagent_run") continue
    const role = /(?:^| )role=(\S+)/.exec(event.note)?.[1]
    if (!role) continue
    const status = /(?:^| )status=(\S+)/.exec(event.note)?.[1] ?? "completed"
    const row = (roles[role] ??= { runs: 0, failed: 0 })
    row.runs += 1
    if (status === "error") row.failed += 1
  }
  return roles
}

// redOf <red.log> → {acs, reds, re_reds, no_red} (AC-4).
export function redOf(log) {
  const red = { acs: 0, reds: 0, re_reds: 0, no_red: 0 }
  const seen = new Set()
  for (const line of log.split("\n")) {
    const match = /^\d+ \S+ (AC-\d+) (red|no-red)\b/.exec(line)
    if (!match) continue
    const [, ac, kind] = match
    const first = !seen.has(ac)
    seen.add(ac)
    if (kind === "no-red") {
      red.no_red += 1
    } else {
      red.reds += 1
      if (!first) red.re_reds += 1
    }
  }
  red.acs = seen.size
  return red
}

// verificationOf <verify.log> → {runs: Map<run, failing scripts>, failures: {script: n}} (I-2).
export function verificationOf(log) {
  const runs = new Map()
  const failures = {}
  for (const line of log.split("\n")) {
    const match = /^\d+ \S+ run=(\d+) (\S+) (pass|fail|skip) exit=\d+\b/.exec(line)
    if (!match) continue
    const [, run, script, status] = match
    const failed = runs.get(run) ?? []
    runs.set(run, failed)
    if (status === "fail") {
      failed.push(script)
      failures[script] = (failures[script] ?? 0) + 1
    }
  }
  return { runs, failures }
}

// roundsOf <review markdown> → [{round, verdict, findings:[{severity, category}]}]. Findings are
// tallied by the *header name* ("Severity", "Category"), never by column position (AC-6).
export function roundsOf(md) {
  const rounds = []
  let current = null
  let header = null
  for (const raw of md.split("\n")) {
    const line = raw.trim()
    const heading = /^## Round\s+(\d+)/.exec(line)
    if (heading) {
      current = { round: Number(heading[1]), verdict: null, findings: [] }
      rounds.push(current)
      header = null
      continue
    }
    if (!current) continue
    const verdict = /blocker:\s*(\d+)\s*·\s*major:\s*(\d+)\s*·\s*minor:\s*(\d+)\s*·\s*nit:\s*(\d+)/.exec(line)
    if (verdict) {
      current.verdict = { blocker: +verdict[1], major: +verdict[2], minor: +verdict[3], nit: +verdict[4] }
      continue
    }
    if (!line.startsWith("|")) {
      header = null
      continue
    }
    const cells = line.replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim())
    if (cells.every((cell) => /^:?-+:?$/.test(cell))) continue
    const severityAt = cells.findIndex((cell) => /^severity$/i.test(cell))
    if (severityAt >= 0) {
      header = { severity: severityAt, category: cells.findIndex((cell) => /^category$/i.test(cell)) }
      continue
    }
    if (!header) continue
    const severity = (cells[header.severity] ?? "").toLowerCase()
    if (!SEVERITIES.includes(severity)) continue
    const category = (header.category >= 0 ? cells[header.category] : "").toLowerCase()
    current.findings.push({ severity, category: category || "uncategorized" })
  }
  return rounds
}

const countItems = (md, heading) => {
  const body = section(md, heading)
  if (body === null) return 0
  let count = 0
  let comment = false
  for (const line of body.split("\n")) {
    if (line.includes("<!--")) comment = true
    if (!comment && /^- /.test(line)) count += 1
    if (line.includes("-->")) comment = false
  }
  return count
}

const pastImplementing = (status) => STATUSES.indexOf(status) > STATUSES.indexOf("implementing")

// --- per-task derivation ---------------------------------------------------------------------

function deriveTask(root, entry, now) {
  const slug = entry.name.slice(11)
  const md = readTaskFile(root, entry.loc, "task.md")
  const task = {
    slug,
    type: field(md, "type"),
    tier: field(md, "tier"),
    status: field(md, "status"),
    created: entry.name.slice(0, 10),
    merged: entry.merged,
    flow_s: { lead: null, plan: null, approval_wait: null, build: null, pr_to_merge: null },
    stage_s: {},
    open_status: null,
    blocked: [],
    plan_feedback: 0,
    plan_review_rounds: 0,
    review_rounds: 0,
    your_review_rounds: 0,
    roles: {},
    red: { acs: 0, reds: 0, re_reds: 0, no_red: 0 },
    verify_runs: 0,
    blocker_major: 0,
    deviations: 0,
    follow_ups: 0,
    acs: 0,
    tests: 0,
    diff: null,
  }
  const warnings = []
  const warn = (message) => warnings.push(`${slug}: ${message}`)

  // Status history → stage durations (AC-1).
  const history = statusHistory(md)
  if (history === null || history.length === 0) {
    warn("no parseable status history (stage times unavailable)")
  } else {
    const { stage, open } = stagesOf(history, now)
    task.stage_s = stage
    task.open_status = open
  }

  // events.log → flow segments, blocked intervals, roles (AC-2).
  const eventsLog = readTaskFile(root, entry.loc, "events.log")
  if (!eventsLog) warn("no events.log (timings, roles and blocked time unavailable)")
  const events = parseEvents(eventsLog)
  let started = null
  let ready = null
  let approved = null
  let prOpened = null
  let waitingSince = null
  let approvalWait = 0
  for (const event of events) {
    switch (event.event) {
      case "started": started ??= event.at; break
      case "plan_ready": ready ??= event.at; waitingSince = event.at; break
      case "plan_feedback":
        task.plan_feedback += 1
        if (waitingSince !== null) { approvalWait += Math.max(0, event.at - waitingSince); waitingSince = null }
        break
      case "approved":
        if (waitingSince !== null) { approvalWait += Math.max(0, event.at - waitingSince); waitingSince = null }
        approved ??= event.at
        break
      case "pr_opened": prOpened ??= event.at; break
      case "review_feedback": task.your_review_rounds += 1; break
    }
  }
  task.blocked = blockedOf(events)
  task.roles = rolesOf(events)
  const closedBlocked = task.blocked.reduce((total, interval) => total + (interval.secs ?? 0), 0)
  if (started !== null && ready !== null) task.flow_s.plan = Math.max(0, ready - started)
  if (approved !== null) task.flow_s.approval_wait = approvalWait
  if (approved !== null && prOpened !== null) task.flow_s.build = Math.max(0, prOpened - approved - closedBlocked)

  // red.log → rework (AC-4).
  const redLog = readTaskFile(root, entry.loc, "red.log")
  task.red = redOf(redLog)
  if (!redLog && pastImplementing(task.status)) warn("no red.log, but the task is past implementing")

  // verify.log → verification runs and failure causes, with the progress.md fallback (AC-5).
  const verification = verificationOf(readTaskFile(root, entry.loc, "verify.log"))
  let firstVerifyPass = null
  if (verification.runs.size > 0) {
    task.verify_runs = verification.runs.size
    const firstRun = Math.min(...[...verification.runs.keys()].map(Number)).toString()
    firstVerifyPass = (verification.runs.get(firstRun) ?? []).length === 0
  } else {
    const legacyRuns = (readTaskFile(root, entry.loc, "progress.md").match(/^### Run \d+/gm) ?? []).length
    if (legacyRuns > 0) {
      task.verify_runs = legacyRuns
      firstVerifyPass = legacyRuns <= 1
      warn(`no verify.log; ${legacyRuns} run(s) counted from progress.md (no failure causes)`)
    }
  }

  // review.md / security-review.md → rounds and findings by category (AC-6).
  const reviewMd = readTaskFile(root, entry.loc, "review.md")
  const securityMd = readTaskFile(root, entry.loc, "security-review.md")
  const reviewRounds = roundsOf(reviewMd)
  const securityRounds = roundsOf(securityMd)
  task.review_rounds = reviewRounds.length
  for (const [file, md, rounds] of [["review.md", reviewMd, reviewRounds], ["security-review.md", securityMd, securityRounds]]) {
    if (md.trim() && rounds.length === 0) warn(`${file} has no parseable round`)
  }
  const findings = [...reviewRounds, ...securityRounds].flatMap((round) => round.findings)
  task.blocker_major = findings.filter(({ severity }) => severity === "blocker" || severity === "major").length
  task.plan_review_rounds = (readTaskFile(root, entry.loc, "plan-review.md").match(/^## Round \d+/gm) ?? []).length
  task.deviations = countItems(readTaskFile(root, entry.loc, "progress.md"), "Deviations")
  task.follow_ups = countItems(readTaskFile(root, entry.loc, "progress.md"), "Follow-ups")
  task.acs = (readTaskFile(root, entry.loc, "spec.md").match(/^#+\s+AC-\d+.*$/gm) ?? [])
    .filter((heading) => !heading.includes("~~")).length
  task.tests = (readTaskFile(root, entry.loc, "plan.md").match(/^\|\s*AC-\d+\s*\|/gm) ?? []).length

  const rounds = [
    ...reviewRounds.map((round) => ({ ...round, file: "review.md" })),
    ...securityRounds.map((round) => ({ ...round, file: "security-review.md" })),
  ]
  return {
    task,
    warnings,
    findings,
    rounds,
    verification,
    firstVerifyPass,
    facts: { started, prOpened, approved: approved !== null, pr: field(md, "pr"), fixes: field(md, "fixes") !== "" },
  }
}

// --- aggregates and series -------------------------------------------------------------------

function median(values) {
  const sorted = values.filter((value) => value !== null && value !== undefined).sort((a, b) => a - b)
  if (sorted.length === 0) return null
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : Math.floor((sorted[mid - 1] + sorted[mid]) / 2)
}

// isoWeek <"YYYY-MM-DD"> → "YYYY-Www" (ISO 8601 week).
export function isoWeek(date) {
  const [year, month, day] = date.split("-").map(Number)
  const target = new Date(Date.UTC(year, month - 1, day))
  target.setUTCDate(target.getUTCDate() - ((target.getUTCDay() + 6) % 7) + 3)
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4))
  firstThursday.setUTCDate(4 - ((firstThursday.getUTCDay() + 6) % 7) + 3)
  const week = 1 + Math.round((target - firstThursday) / (7 * 86400000))
  return `${target.getUTCFullYear()}-W${String(week).padStart(2, "0")}`
}

function seriesOf(derived) {
  const groups = new Map()
  for (const row of derived) {
    const week = isoWeek(row.task.created)
    if (!groups.has(week)) groups.set(week, [])
    groups.get(week).push(row)
  }
  return [...groups.keys()].sort().map((week) => {
    const rows = groups.get(week)
    const merged = rows.filter(({ task }) => task.merged)
    const verified = rows.filter(({ task }) => task.verify_runs > 0)
    return {
      week,
      tasks: rows.length,
      merged: merged.length,
      lead_median_s: median(rows.map(({ task }) => task.flow_s.lead)),
      pr_no_changes: { n: merged.filter(({ task }) => task.your_review_rounds === 0).length, of: merged.length },
      verify_first_pass: { n: verified.filter((row) => row.firstVerifyPass).length, of: verified.length },
    }
  })
}

function countReverts(root, since) {
  const ref = ["origin/main", "origin/master", "main", "master"].find((candidate) => {
    try {
      execFileSync("git", ["-C", root, "rev-parse", "--verify", "-q", `${candidate}^{commit}`], { stdio: "ignore" })
      return true
    } catch {
      return false
    }
  })
  if (!ref) return 0
  try {
    const args = ["-C", root, "log", ref, "--oneline"]
    if (since) args.push(`--since=${since}`)
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
      .split("\n").filter((line) => /^[0-9a-f]+ Revert /.test(line)).length
  } catch {
    return 0
  }
}

function summarize(derived, root, since) {
  const summary = {
    tasks: derived.length,
    merged: derived.filter(({ task }) => task.merged).length,
    tiers: { small: 0, standard: 0 },
    flow_median_s: {
      lead: median(derived.map(({ task }) => task.flow_s.lead)),
      plan: median(derived.map(({ task }) => task.flow_s.plan)),
      approval_wait: median(derived.map(({ task }) => task.flow_s.approval_wait)),
      build: median(derived.map(({ task }) => task.flow_s.build)),
      pr_to_merge: median(derived.map(({ task }) => task.flow_s.pr_to_merge)),
    },
    stage_total_s: {},
    blocked: { count: 0, total_s: 0, waiting_count: 0, waiting_total_s: 0 },
    rates: { plan_first_pass: { n: 0, of: 0 }, no_block: { n: 0, of: 0 },
      verify_first_pass: { n: 0, of: 0 }, review_first_pass: { n: 0, of: 0 }, pr_no_changes: { n: 0, of: 0 } },
    escaped: { fix_tasks: 0, reverts: 0, blocker_major: 0 },
    roles: {},
    red: { acs: 0, reds: 0, re_reds: 0, no_red: 0 },
    verification: { runs: 0, failures_by_script: {} },
    review: { rounds: 0, findings_by_category: {}, blocker_major_by_category: {} },
  }
  const add = (map, key, count = 1) => { map[key] = (map[key] ?? 0) + count }
  const approved = []
  const merged = []
  const reviewed = []
  const verified = []

  for (const { task, findings, verification, firstVerifyPass } of derived) {
    if (task.tier === "small" || task.tier === "standard") add(summary.tiers, task.tier)
    for (const [status, secs] of Object.entries(task.stage_s)) add(summary.stage_total_s, status, secs)
    for (const interval of task.blocked) {
      const waiting = interval.kind === "waiting"
      add(summary.blocked, waiting ? "waiting_count" : "count")
      add(summary.blocked, waiting ? "waiting_total_s" : "total_s", interval.secs ?? 0)
    }
    for (const [role, row] of Object.entries(task.roles)) {
      const total = (summary.roles[role] ??= { runs: 0, failed: 0 })
      total.runs += row.runs
      total.failed += row.failed
    }
    for (const key of ["acs", "reds", "re_reds", "no_red"]) summary.red[key] += task.red[key]
    summary.verification.runs += task.verify_runs
    for (const [script, count] of Object.entries(verification.failures)) add(summary.verification.failures_by_script, script, count)
    summary.review.rounds += task.review_rounds
    for (const finding of findings) {
      add(summary.review.findings_by_category, finding.category)
      if (finding.severity === "blocker" || finding.severity === "major") {
        add(summary.review.blocker_major_by_category, finding.category)
      }
    }
    summary.escaped.blocker_major += task.blocker_major
    if (task.verify_runs > 0) {
      verified.push(firstVerifyPass)
      if (firstVerifyPass) summary.rates.verify_first_pass.n += 1
    }
    if (task.merged) merged.push(task)
    if (task.review_rounds > 0) reviewed.push(task)
  }
  summary.rates.verify_first_pass.of = verified.length
  summary.rates.review_first_pass = { n: reviewed.filter((task) => task.review_rounds === 1).length, of: reviewed.length }
  summary.rates.pr_no_changes = { n: merged.filter((task) => task.your_review_rounds === 0).length, of: merged.length }
  for (const row of derived) if (row.facts.approved) approved.push(row)
  summary.rates.plan_first_pass = { n: approved.filter(({ task }) => task.plan_feedback === 0).length, of: approved.length }
  summary.rates.no_block = { n: approved.filter(({ task }) => task.blocked.length === 0).length, of: approved.length }
  summary.escaped.fix_tasks = derived.filter(({ facts }) => facts.fixes).length
  summary.escaped.reverts = countReverts(root, since)
  return summary
}

// --- GitHub (merge time, diff size), cached outside the repository ---------------------------

const ghCacheDir = () => path.join(os.homedir(), ".cache/ai-workflow")
const ghCacheFile = (root, pr) => path.join(ghCacheDir(),
  `gh-${createHash("sha256").update(`${root}\0${pr}`).digest("hex").slice(0, 12)}.json`)

function ghAvailable() {
  try {
    execFileSync("gh", ["auth", "status"], { stdio: "ignore" })
    return true
  } catch {
    return false
  }
}

// ghPr <root> <pr>: {merged_at, additions, deletions, files} or null. Cached permanently once
// merged, for 5 minutes otherwise, so a board refresh does not call GitHub every time.
function ghPr(root, pr) {
  const file = ghCacheFile(root, pr)
  try {
    const cached = JSON.parse(readFileSync(file, "utf8"))
    if (cached.merged_at !== null || Date.now() / 1000 - cached.fetched_at < 300) return cached.data
  } catch {
    // no usable cache entry
  }
  let data = null
  try {
    const view = JSON.parse(execFileSync("gh",
      ["pr", "view", String(pr), "--json", "mergedAt,additions,deletions,changedFiles,state"],
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }))
    data = {
      merged_at: view.mergedAt ? parseIso(view.mergedAt) : null,
      additions: view.additions ?? 0,
      deletions: view.deletions ?? 0,
      files: view.changedFiles ?? 0,
    }
  } catch {
    return null
  }
  try {
    mkdirSync(ghCacheDir(), { recursive: true })
    writeFileSync(file, JSON.stringify({ fetched_at: Math.floor(Date.now() / 1000), merged_at: data.merged_at, data }))
  } catch {
    // a cache that cannot be written only costs another query
  }
  return data
}

// --- document --------------------------------------------------------------------------------

function build({ root = process.cwd(), now = Math.floor(Date.now() / 1000), since = null, until = null,
  taskSlug = null, gh = true, cost = true } = {}) {
  const entries = listTasks(root)
  if (taskSlug !== null && !entries.some((entry) => entry.name.slice(11) === taskSlug)) {
    throw new Error(`task '${taskSlug}' not found`)
  }
  const selected = entries
    .filter((entry) => since === null || entry.name.slice(0, 10) >= since)
    .filter((entry) => until === null || entry.name.slice(0, 10) <= until)
    .filter((entry) => taskSlug === null || entry.name.slice(11) === taskSlug)
  const derived = selected.map((entry) => deriveTask(root, entry, now))
  const ghUsed = gh && ghAvailable()
  for (const row of derived) {
    if (!ghUsed || !row.facts.pr) continue
    const data = ghPr(root, row.facts.pr)
    if (!data) continue
    row.task.diff = { additions: data.additions, deletions: data.deletions, files: data.files }
    if (data.merged_at !== null) {
      if (row.facts.started !== null) row.task.flow_s.lead = Math.max(0, data.merged_at - row.facts.started)
      if (row.facts.prOpened !== null) row.task.flow_s.pr_to_merge = Math.max(0, data.merged_at - row.facts.prOpened)
    }
  }
  const doc = {
    schema: 1,
    generated_at: new Date(now * 1000).toISOString(),
    range: { since, until },
    gh: ghUsed,
    summary: summarize(derived, root, since),
    tasks: derived.map(({ task }) => task),
    series: seriesOf(derived),
    cost: costOf(cost, { root, since, until }),
    warnings: derived.flatMap(({ warnings }) => warnings),
  }
  return { doc, derived }
}

// Cost and tokens are measured usage from the documented CLI (AC-8), per period for the opencode
// project — never per task, and never read from opencode's database, which holds credentials.
const COST_NOTE = "Cost is per period for the opencode project, not per task. It is partial: providers without per-token billing report 0. Sessions of checkouts that opencode tracks as another project are not included."

const modelName = (model) => {
  if (typeof model === "string") return model
  return model?.id ?? model?.name ?? "unknown"
}

function costOf(enabled, { root, since, until }) {
  if (!enabled) return { available: false, reason: "disabled by --no-cost" }
  if (until !== null) {
    return { available: false, reason: "a range with an end date cannot be priced: opencode stats has steps per day, not cost per day" }
  }
  const args = ["stats", "--json", "--project", "."]
  if (since === null) {
    args.push("--all")
  } else {
    const now = new Date()
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    const days = Math.max(0, Math.floor((today - Date.parse(`${since}T00:00:00Z`)) / 86400000))
    args.push("--days", String(days))
  }
  let raw
  try {
    raw = execFileSync("opencode", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
  } catch (error) {
    return { available: false, reason: error.code === "ENOENT" ? "opencode is not installed" : "opencode stats failed" }
  }
  let stats
  try {
    stats = JSON.parse(raw)
  } catch {
    return { available: false, reason: "opencode stats returned invalid JSON" }
  }
  if (typeof stats?.range?.from !== "number" || typeof stats?.range?.to !== "number") {
    return { available: false, reason: "opencode stats returned an unexpected shape" }
  }
  const tokens = stats.tokens ?? {}
  return {
    available: true,
    scope: "project",
    range: { from: Math.floor(stats.range.from / 1000), to: Math.floor(stats.range.to / 1000) },
    sessions: stats.sessions ?? 0,
    subagents: stats.subagents ?? 0,
    steps: stats.steps ?? 0,
    tokens: {
      input: tokens.input ?? 0,
      output: tokens.output ?? 0,
      reasoning: tokens.reasoning ?? 0,
      cache_read: tokens.cache?.read ?? 0,
      cache_write: tokens.cache?.write ?? 0,
    },
    cost_usd: stats.cost ?? 0,
    models: (stats.models ?? []).map((row) => ({
      model: modelName(row.model),
      steps: row.steps ?? 0,
      cost_usd: row.cost ?? 0,
    })),
    note: COST_NOTE,
  }
}

export function buildMetrics(options) {
  return build(options).doc
}

// --- Markdown report (rendered from the document, never computed again) ----------------------

function dur(sec) {
  if (sec === null || sec === undefined) return "–"
  const total = Math.max(0, Math.round(sec))
  const days = Math.floor(total / 86400)
  const hours = Math.floor((total % 86400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${minutes}m`
  return `${minutes}m`
}

const pct = ({ n, of }) => (of > 0 ? `${Math.floor((100 * n) / of)}% (${n}/${of})` : "– (0)")
const num = (value) => (value === null || value === undefined ? "–" : String(value))

function table(headers, rows) {
  return [`| ${headers.join(" | ")} |`, `|${headers.map(() => "---").join("|")}|`, ...rows.map((row) => `| ${row.join(" | ")} |`)].join("\n")
}

function renderTaskBlock(task) {
  return table(["Metric", "Value"], [
    ["Time to plan (start → plan ready)", dur(task.flow_s.plan)],
    ["Waiting for plan approval (you)", dur(task.flow_s.approval_wait)],
    ["Autonomous build (approval → PR, excl. blocked/waiting)", dur(task.flow_s.build)],
    ["Plan feedback rounds (checkpoint 1)", num(task.plan_feedback)],
    ["Your PR review rounds with changes requested", num(task.your_review_rounds)],
    ["Plan-review rounds", num(task.plan_review_rounds)],
    ["Blocked and waiting intervals", num(task.blocked.length)],
    ["Verification runs", num(task.verify_runs)],
    ["Code-review rounds · blocker/major findings", `${num(task.review_rounds)} · ${num(task.blocker_major)}`],
    ["Minor deviations · follow-ups", `${num(task.deviations)} · ${num(task.follow_ups)}`],
    ["Tier · subagent runs", `${task.tier || "–"} · ${num(Object.values(task.roles).reduce((total, row) => total + row.runs, 0))}`],
    ["ACs / planned tests", `${num(task.acs)} / ${num(task.tests)}`],
  ])
}

function render(doc, derived, { taskSlug = null } = {}) {
  const since = doc.range.since
  const until = doc.range.until
  const title = `# Workflow metrics${since ? ` since ${since}` : ""}${until ? ` until ${until}` : ""}`
  const { summary } = doc
  const lines = [title, ""]

  if (taskSlug !== null) {
    const row = derived.find(({ task }) => task.slug === taskSlug)
    if (row) lines.push(`## Task: ${taskSlug}`, "", renderTaskBlock(row.task), "")
    return `${lines.join("\n")}\n`
  }

  lines.push(`Tasks: **${summary.tasks}** · merged: **${summary.merged}**${doc.gh ? "" : " · (GitHub not queried: merge times and diff sizes need gh)"}`, "")

  lines.push("## Flow (medians)", "",
    table(["Lead time (start → merged)", "Time to plan", "Waiting for your approval", "Autonomous build", "PR open → merged"],
      [[dur(summary.flow_median_s.lead), dur(summary.flow_median_s.plan), dur(summary.flow_median_s.approval_wait),
        dur(summary.flow_median_s.build), dur(summary.flow_median_s.pr_to_merge)]]), "")

  const stages = STATUSES.filter((status) => summary.stage_total_s[status] !== undefined)
    .concat(Object.keys(summary.stage_total_s).filter((status) => !STATUSES.includes(status)))
  lines.push("## Stage time (from the status history)", "",
    stages.length > 0
      ? table(["Status", "Total"], stages.map((status) => [status, dur(summary.stage_total_s[status])]))
      : "_No status history yet._", "")

  lines.push("## Blocked", "",
    table(["Blocked intervals", "Blocked time", "Waiting intervals", "Waiting time"],
      [[num(summary.blocked.count), dur(summary.blocked.total_s), num(summary.blocked.waiting_count), dur(summary.blocked.waiting_total_s)]]), "")

  lines.push("## Quality & autonomy (first-pass rates: higher is better)", "",
    table(["Metric", "Value", "What it says"], [
      ["Plan approved without feedback", pct(summary.rates.plan_first_pass), "How well research and spec capture intent (AUTO-3)"],
      ["Ran without getting blocked", pct(summary.rates.no_block), "How complete plans are; how often agents had to stop (AUTO-5)"],
      ["Verification green on first run", pct(summary.rates.verify_first_pass), "Developer quality before checks (TEST-4)"],
      ["Code review passed on first round", pct(summary.rates.review_first_pass), "Self-review catching less means better implementation"],
      ["**PR merged without your change requests**", pct(summary.rates.pr_no_changes), "**The key one: rework you had to ask for**"],
    ]), "")

  lines.push("## Red rework", "",
    table(["ACs with a red entry", "Red entries", "Re-entries", "No-red entries"],
      [[num(summary.red.acs), num(summary.red.reds), num(summary.red.re_reds), num(summary.red.no_red)]]), "")

  const failures = Object.entries(summary.verification.failures_by_script)
  lines.push("## Verification", "",
    table(["Verification runs", "Failing script", "Failures"],
      failures.length > 0
        ? failures.map(([script, count]) => [num(summary.verification.runs), script, num(count)])
        : [[num(summary.verification.runs), "–", "0"]]), "")

  const categories = Object.entries(summary.review.findings_by_category)
  lines.push("## Review", "",
    table(["Category", "Findings", "Blocker/major"],
      categories.length > 0
        ? categories.map(([category, count]) => [category, num(count), num(summary.review.blocker_major_by_category[category] ?? 0)])
        : [["–", "0", "0"]]))

  const verdictRows = derived.flatMap(({ task, rounds }) => rounds
    .filter((round) => round.verdict !== null)
    .map((round) => [task.slug, round.file, num(round.round), num(round.verdict.blocker),
      num(round.verdict.major), num(round.verdict.minor), num(round.verdict.nit)]))
  if (verdictRows.length > 0) {
    lines.push("", "### Rounds (verdict line)", "",
      table(["Task", "File", "Round", "blocker", "major", "minor", "nit"], verdictRows))
  }
  lines.push("")

  lines.push("## Cost (per period, from opencode stats)", "")
  if (doc.cost.available) {
    lines.push(table(["Sessions", "Subagents", "Steps", "Tokens in / out / reasoning", "Cache read / write", "Cost (USD)"], [[
      num(doc.cost.sessions), num(doc.cost.subagents), num(doc.cost.steps),
      `${num(doc.cost.tokens.input)} / ${num(doc.cost.tokens.output)} / ${num(doc.cost.tokens.reasoning)}`,
      `${num(doc.cost.tokens.cache_read)} / ${num(doc.cost.tokens.cache_write)}`, `$${doc.cost.cost_usd}`,
    ]]))
    if (doc.cost.models.length > 0) {
      lines.push("", "### Cost by model", "",
        table(["Model", "Steps", "Cost (USD)"], doc.cost.models.map((row) => [row.model, num(row.steps), `$${row.cost_usd}`])))
    }
    lines.push("", `_${doc.cost.note}_`)
  } else {
    lines.push(`_Not available: ${doc.cost.reason}._`)
  }
  lines.push("")

  const roles = Object.entries(summary.roles)
  const runs = derived.map(({ task }) => Object.values(task.roles).reduce((total, row) => total + row.runs, 0))
  lines.push("## Cost proxies (subagent runs from events.log)", "",
    table(["Subagent runs per task (median)", "Runs per role"], [[num(median(runs)),
      roles.length > 0 ? roles.map(([role, row]) => `${role} ${row.runs}${row.failed > 0 ? ` (${row.failed} failed)` : ""}`).join(" · ") : "–"]]), "")

  const diffs = derived.filter(({ task }) => task.diff !== null).map(({ task }) => task.diff)
  const avg = (key) => (diffs.length > 0 ? Math.round(diffs.reduce((total, diff) => total + diff[key], 0) / diffs.length) : null)
  lines.push("## Escaped defects & size", "",
    table(["Fix tasks for earlier tasks' work", "Reverts on main", "Blocker/major review findings (total)", "Minor deviations (total)", "Avg diff per PR"], [[
      num(summary.escaped.fix_tasks), num(summary.escaped.reverts), num(summary.escaped.blocker_major),
      num(derived.reduce((total, { task }) => total + task.deviations, 0)),
      diffs.length > 0 ? `+${avg("additions")}/−${avg("deletions")}` : "–",
    ]]), "")

  lines.push("## Per task", "",
    table(["Task", "Type", "Status", "Lead", "Plan", "Approval wait", "Build", "PR→merge", "Plan feedback",
      "Plan-review rounds", "Blocked", "Verify runs", "Review rounds", "Blocker/major", "Your review rounds",
      "Deviations", "Follow-ups", "ACs/tests", "Diff", "Tier", "Runs"],
    derived.map(({ task }) => {
      const total = Object.values(task.roles).reduce((sum, row) => sum + row.runs, 0)
      const failed = Object.values(task.roles).reduce((sum, row) => sum + row.failed, 0)
      return [task.slug, task.type || "–", task.status || "–", dur(task.flow_s.lead), dur(task.flow_s.plan),
        dur(task.flow_s.approval_wait), dur(task.flow_s.build), dur(task.flow_s.pr_to_merge),
        num(task.plan_feedback), num(task.plan_review_rounds), num(task.blocked.length), num(task.verify_runs),
        num(task.review_rounds), num(task.blocker_major), num(task.your_review_rounds), num(task.deviations),
        num(task.follow_ups), `${task.acs}/${task.tests}`,
        task.diff ? `+${task.diff.additions}/−${task.diff.deletions} (${task.diff.files} f)` : "–",
        task.tier || "–", `${total}${failed > 0 ? ` (${failed} failed)` : ""}`]
    })), "")
  return `${lines.join("\n")}\n`
}

// --- CLI -------------------------------------------------------------------------------------

const USAGE = `Usage: .ai-workflow/bin/metrics [--json] [--since YYYY-MM-DD] [--until YYYY-MM-DD]
                           [--task <slug>] [--no-gh] [--no-cost]
       .ai-workflow/bin/metrics --publish [--dry-run]`

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function parseArgs(argv) {
  const options = { json: false, since: null, until: null, taskSlug: null, gh: true, cost: true,
    publish: false, dryRun: false }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    const value = () => {
      const next = argv[++index]
      if (next === undefined) throw new Error(`${arg} needs a value`)
      return next
    }
    switch (arg) {
      case "--json": options.json = true; break
      case "--since": options.since = value(); break
      case "--until": options.until = value(); break
      case "--task": options.taskSlug = value(); break
      case "--no-gh": options.gh = false; break
      case "--no-cost": options.cost = false; break
      case "--publish": options.publish = true; break
      case "--dry-run": options.dryRun = true; break
      case "-h": case "--help": options.help = true; break
      default: throw new Error(`unknown argument ${arg}`)
    }
  }
  if (options.dryRun && !options.publish) throw new Error("--dry-run only applies to --publish")
  if (options.since !== null && !validDate(options.since)) throw new Error(`invalid date for --since: ${options.since}`)
  if (options.until !== null && !validDate(options.until)) throw new Error(`invalid date for --until: ${options.until}`)
  return options
}

function main(argv) {
  const options = parseArgs(argv)
  if (options.help) {
    process.stdout.write(`${USAGE}\n`)
    return
  }
  if (options.publish) {
    const { doc } = build({ root: process.cwd(), since: options.since, until: options.until,
      gh: options.gh, cost: options.cost })
    const result = publish({ root: process.cwd(), doc, dryRun: options.dryRun })
    if (result.stdout) process.stdout.write(result.stdout)
    if (result.stderr) process.stderr.write(result.stderr)
    process.exitCode = result.code
    return
  }
  const { doc, derived } = build({
    root: process.cwd(),
    since: options.since,
    until: options.until,
    taskSlug: options.taskSlug,
    gh: options.gh,
    cost: options.cost,
  })
  process.stdout.write(options.json
    ? `${JSON.stringify(doc)}\n`
    : render(doc, derived, { taskSlug: options.taskSlug }))
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.error(`metrics: ${error.message}`)
    process.exit(1)
  }
}
