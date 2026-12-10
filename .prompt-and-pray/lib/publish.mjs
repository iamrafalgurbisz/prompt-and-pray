// Publishing the aggregate metrics payload (C-2) to the starter repository (ADR-0006), manually and
// only after the user confirmed a dry run. The payload is built field by field from an allowlist:
// no slug, title, reason, PR number, branch, path, diff size, model name or project name can reach it.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

const LABEL = "metrics"

// The workflow's fixed vocabulary. These maps are keyed by free text (a review.md category cell, a
// verify.log script, an events.log role), so only a known key may be published; anything else is
// summed into "other" (security review 1: the allowlist must cover the keys, not just the fields).
const CATEGORIES = new Set(["correctness", "tests", "security", "design", "scope", "docs", "style",
  "plan-mismatch", "uncategorized"])
const GATE_SCRIPTS = new Set(["format", "lint", "typecheck", "test", "build", "trace-ac", "glossary"])
const SUBAGENT_ROLES = new Set(["technical-analyst", "solution-architect", "principal-engineer",
  "software-engineer", "tech-lead", "security-engineer"])

const hex12 = (value) => createHash("sha256").update(value).digest("hex").slice(0, 12)

function readText(file) {
  try {
    return readFileSync(file, "utf8")
  } catch {
    return ""
  }
}

// projectId <root>: 12 hex of SHA-256 of the root commit — a stable identity that names nothing.
export function projectId(root) {
  const rootCommit = execFileSync("git", ["-C", root, "rev-list", "--max-parents=0", "HEAD"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n").at(-1)
  if (!rootCommit) throw new Error("cannot identify the project: this is not a git repository with a commit")
  return hex12(rootCommit)
}

// starterVersion <root>: the version recorded by the install in .prompt-and-pray/lock, else the starter's own.
export function starterVersion(root) {
  const installed = /^version=(.+)$/m.exec(readText(path.join(root, ".prompt-and-pray/lock")))?.[1].trim()
  return installed || readText(path.join(root, ".prompt-and-pray/VERSION")).trim() || "unknown"
}

// upstreamRepo <root>: "owner/repo" from the GitHub upstream in .prompt-and-pray/lock, or null.
export function upstreamRepo(root) {
  const url = /^url=(.+)$/m.exec(readText(path.join(root, ".prompt-and-pray/lock")))?.[1].trim() ?? ""
  return /^(?:https:\/\/|ssh:\/\/git@|git@)github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?$/.exec(url)?.[1] ?? null
}

export const isStarter = (root) => existsSync(path.join(root, ".prompt-and-pray/IS_UPSTREAM"))

// Durations in C-2 are minutes; C-1 is in seconds.
const min = (sec) => (sec === null || sec === undefined ? null : Math.round(sec / 60))

const minutesOf = (map) => Object.fromEntries(Object.entries(map).map(([key, sec]) => [key, min(sec)]))

// countsBy <map> <allowed>: keep the known keys and sum every other key under "other".
const OTHER = "other"
function countsBy(map, allowed) {
  const out = {}
  for (const [key, count] of Object.entries(map ?? {})) {
    const name = allowed.has(key) ? key : OTHER
    out[name] = (out[name] ?? 0) + count
  }
  return out
}

// rolesBy <roles>: the same for role rows, which carry runs, failed, seconds and untimed runs.
// Publishing rounds the summed seconds to whole minutes (C-2); untimed runs stay visible.
function rolesBy(roles) {
  const out = {}
  for (const [role, row] of Object.entries(roles ?? {})) {
    const name = SUBAGENT_ROLES.has(role) ? role : OTHER
    const total = (out[name] ??= { runs: 0, failed: 0, secs: 0, untimed: 0 })
    total.runs += row.runs ?? 0
    total.failed += row.failed ?? 0
    total.secs += row.secs ?? 0
    total.untimed += row.untimed ?? 0
  }
  return Object.fromEntries(Object.entries(out).map(([role, row]) => [role, {
    runs: row.runs,
    failed: row.failed,
    minutes: min(row.secs),
    untimed: row.untimed,
  }]))
}

// durationBuckets <tasks>: how long tasks took from start to merged, in coarse bands — a distribution
// survives small samples, where a median hides the split.
export function durationBuckets(tasks) {
  const buckets = { "<1h": 0, "1-4h": 0, "4-24h": 0, ">1d": 0 }
  for (const task of tasks) {
    const lead = task.flow_s?.lead
    if (lead === null || lead === undefined) continue
    if (lead < 3600) buckets["<1h"] += 1
    else if (lead < 14400) buckets["1-4h"] += 1
    else if (lead <= 86400) buckets["4-24h"] += 1
    else buckets[">1d"] += 1
  }
  return buckets
}

// buildPayload <C-1 document> → C-2 payload. Every field below is named explicitly, so a field added
// to C-1 later never leaks by accident.
export function buildPayload(doc, { root }) {
  const summary = doc.summary
  return {
    schema: 2,
    generated_at: doc.generated_at,
    project: projectId(root),
    starter_version: starterVersion(root),
    range: { since: doc.range.since, until: doc.range.until },
    tasks: summary.tasks,
    merged: summary.merged,
    tiers: summary.tiers,
    flow_median_min: minutesOf(summary.flow_median_s),
    duration_buckets: { lead: durationBuckets(doc.tasks) },
    stage_total_min: minutesOf(summary.stage_total_s),
    blocked: { count: summary.blocked.count, total_min: min(summary.blocked.total_s) },
    rates: summary.rates,
    escaped: summary.escaped,
    roles: rolesBy(summary.roles),
    red: summary.red,
    verification: {
      runs: summary.verification.runs,
      failures_by_script: countsBy(summary.verification.failures_by_script, GATE_SCRIPTS),
    },
    review: {
      rounds: summary.review.rounds,
      findings_by_category: countsBy(summary.review.findings_by_category, CATEGORIES),
    },
  }
}

// payloadSha <payload>: the dedupe key of a publish. generated_at is excluded, so republishing the
// same numbers does not post twice.
export function payloadSha(payload) {
  const { generated_at: _generatedAt, ...stable } = payload
  return hex12(JSON.stringify(stable))
}

export const issueTitle = (payload) => `${LABEL}: ${payload.project}`

// commentBody: what is posted — the payload as a fenced JSON block and its dedupe key.
export function commentBody(payload, sha = payloadSha(payload)) {
  return ["```json", JSON.stringify(payload, null, 2), "```", `<!-- payload-sha:${sha} -->`].join("\n")
}

// publish <root> <document>: print the target and payload (dry run) or post it. Returns the exit code
// and what to write where, so `metrics` only has to forward it.
export function publish({ root, doc, dryRun = false }) {
  if (isStarter(root)) {
    return { code: 1, stderr: "metrics: this is the starter repository itself; publishing metrics is for projects using the starter\n" }
  }
  const payload = buildPayload(doc, { root })
  const sha = payloadSha(payload)
  const repo = upstreamRepo(root)
  if (dryRun) {
    return {
      code: 0,
      stdout: [
        "metrics: dry run, nothing was sent",
        `target: ${repo ?? "(no GitHub upstream in .prompt-and-pray/lock)"} · issue "${issueTitle(payload)}" · label ${LABEL}`,
        "",
        commentBody(payload, sha),
        "",
      ].join("\n"),
    }
  }
  if (!hasGh(root)) return manual(repo, payload, sha, "gh is not installed or not working")
  if (!authenticated(root)) return manual(repo, payload, sha, "gh is not authenticated")
  if (!repo) return manual(repo, payload, sha, "the upstream in .prompt-and-pray/lock is not a GitHub repository")
  return post(root, repo, payload, sha, commentBody(payload, sha))
}

// Every gh call is one argv, never a shell; a non-zero exit throws and becomes the by-hand fallback.
const gh = (root, args, input) => execFileSync("gh", args,
  { cwd: root, encoding: "utf8", stdio: ["pipe", "pipe", "ignore"], input })

function hasGh(root) {
  try {
    gh(root, ["--version"])
    return true
  } catch {
    return false
  }
}

function authenticated(root) {
  try {
    gh(root, ["auth", "status"])
    return true
  } catch {
    return false
  }
}

const shaIn = (text) => /<!-- payload-sha:([0-9a-f]{12}) -->/.exec(text ?? "")?.[1] ?? ""

// post: label (created on demand), the issue found by its exact title, one comment per distinct payload.
function post(root, repo, payload, sha, body) {
  const title = issueTitle(payload)
  try {
    gh(root, ["label", "create", LABEL, "-R", repo, "--color", "0E8A16",
      "--description", "Workflow metrics published by a project using the starter"])
  } catch {
    // The label usually exists already; a token that may not create one is not fatal either.
  }
  let issues = null
  try {
    issues = JSON.parse(gh(root, ["issue", "list", "-R", repo, "--state", "all", "--limit", "200",
      "--json", "number,title,url"]))
  } catch {
    return manual(repo, payload, sha, "gh issue list failed")
  }
  const issue = issues.find((row) => row.title === title) ?? null
  if (issue) {
    let last = ""
    try {
      const view = JSON.parse(gh(root, ["issue", "view", String(issue.number), "-R", repo, "--json", "comments"]))
      last = (view.comments ?? []).at(-1)?.body ?? ""
    } catch {
      return manual(repo, payload, sha, "gh issue view failed")
    }
    if (shaIn(last) === sha) {
      return {
        code: 0,
        stdout: `metrics: nothing to publish — ${issue.url} already carries this payload (payload-sha:${sha})\n`,
      }
    }
    try {
      gh(root, ["issue", "comment", String(issue.number), "-R", repo, "--body-file", "-"], body)
    } catch {
      return manual(repo, payload, sha, "gh issue comment failed")
    }
    return { code: 0, stdout: `metrics: published to ${issue.url} (payload-sha:${sha})\n` }
  }
  let url = ""
  try {
    url = gh(root, ["issue", "create", "-R", repo, "--title", title, "--label", LABEL, "--body-file", "-"], body)
      .trim().split("\n").at(-1)
  } catch {
    return manual(repo, payload, sha, "gh issue create failed")
  }
  return { code: 0, stdout: `metrics: published to ${url} (payload-sha:${sha})\n` }
}

function manual(repo, payload, sha, reason) {
  return {
    code: 3,
    stderr: `metrics: could not publish (${reason}). ${repo ? `Post this comment at https://github.com/${repo}/issues` : "File it with the starter maintainer"}:\n`,
    stdout: [`Title: ${issueTitle(payload)}`, `Label: ${LABEL}`, "", commentBody(payload, sha), ""].join("\n"),
  }
}
