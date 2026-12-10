// Workflow metrics (FLOW-7): one computation of the C-1 document, derived only from task artifacts,
// events.log, git and GitHub (plus opencode's measured usage from step 2.4). The text report is
// rendered from the same object, so the report, the board and publishing cannot disagree.
//
// `metrics --json` prints exactly one JSON object (C-1) on stdout; diagnostics go to stderr.
import path from "node:path"
import { fileURLToPath } from "node:url"
import { listTasks, readTaskFile } from "./tasks.mjs"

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
  task.blocker_major = findings.filter((finding) => finding.severity === "blocker" || finding.severity === "major").length
  task.plan_review_rounds = (readTaskFile(root, entry.loc, "plan-review.md").match(/^## Round \d+/gm) ?? []).length
  task.deviations = countItems(readTaskFile(root, entry.loc, "progress.md"), "Deviations")
  task.follow_ups = countItems(readTaskFile(root, entry.loc, "progress.md"), "Follow-ups")
  task.acs = (readTaskFile(root, entry.loc, "spec.md").match(/^#+\s+AC-\d+.*$/gm) ?? [])
    .filter((heading) => !heading.includes("~~")).length
  task.tests = (readTaskFile(root, entry.loc, "plan.md").match(/^\|\s*AC-\d+\s*\|/gm) ?? []).length

  return { task, warnings, findings, verification, firstVerifyPass }
}

// --- document --------------------------------------------------------------------------------

export function buildMetrics({ root = process.cwd(), now = Math.floor(Date.now() / 1000) } = {}) {
  const derived = listTasks(root).map((entry) => deriveTask(root, entry, now))
  const summary = {
    tasks: derived.length,
    merged: derived.filter(({ task }) => task.merged).length,
    tiers: { small: 0, standard: 0 },
    flow_median_s: { lead: null, plan: null, approval_wait: null, build: null, pr_to_merge: null },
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
  const warnings = []
  const add = (map, key, count = 1) => { map[key] = (map[key] ?? 0) + count }

  let verified = 0
  let firstVerifyPass = 0
  for (const { task, warnings: taskWarnings, findings, verification, firstVerifyPass: passed } of derived) {
    warnings.push(...taskWarnings)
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
      verified += 1
      if (passed) firstVerifyPass += 1
    }
  }
  summary.rates.verify_first_pass = { n: firstVerifyPass, of: verified }

  return {
    schema: 1,
    generated_at: new Date(now * 1000).toISOString(),
    range: { since: null, until: null },
    gh: false,
    summary,
    tasks: derived.map(({ task }) => task),
    series: [],
    cost: { available: false, reason: "not measured yet" },
    warnings,
  }
}

// --- CLI -------------------------------------------------------------------------------------

function main(argv) {
  const unknown = argv.filter((arg) => arg !== "--json")
  if (argv.length === 0 || unknown.length > 0) {
    console.error(`metrics: only --json is available yet${unknown.length ? ` (got ${unknown.join(" ")})` : ""}`)
    process.exit(1)
  }
  process.stdout.write(`${JSON.stringify(buildMetrics({ root: process.cwd() }))}\n`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.error(`metrics: ${error.message}`)
    process.exit(1)
  }
}

