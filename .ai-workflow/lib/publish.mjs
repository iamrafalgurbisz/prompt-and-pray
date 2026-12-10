// Publishing the aggregate metrics payload (C-2) to the starter repository (ADR-0006), manually and
// only after the user confirmed a dry run. The payload is built field by field from an allowlist:
// no slug, title, reason, PR number, branch, path, diff size, model name or project name can reach it.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

const LABEL = "metrics"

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

// starterVersion <root>: the version recorded by the install in .ai-workflow/lock, else the starter's own.
export function starterVersion(root) {
  const installed = /^version=(.+)$/m.exec(readText(path.join(root, ".ai-workflow/lock")))?.[1].trim()
  return installed || readText(path.join(root, ".ai-workflow/VERSION")).trim() || "unknown"
}

// upstreamRepo <root>: "owner/repo" from the GitHub upstream in .ai-workflow/lock, or null.
export function upstreamRepo(root) {
  const url = /^url=(.+)$/m.exec(readText(path.join(root, ".ai-workflow/lock")))?.[1].trim() ?? ""
  return /^(?:https:\/\/|ssh:\/\/git@|git@)github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?$/.exec(url)?.[1] ?? null
}

export const isStarter = (root) => existsSync(path.join(root, ".ai-workflow/IS_UPSTREAM"))

// Durations in C-2 are minutes; C-1 is in seconds.
const min = (sec) => (sec === null || sec === undefined ? null : Math.round(sec / 60))

const minutesOf = (map) => Object.fromEntries(Object.entries(map).map(([key, sec]) => [key, min(sec)]))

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
  const cost = doc.cost.available === true ? doc.cost : null
  return {
    schema: 1,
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
    roles: summary.roles,
    red: summary.red,
    verification: {
      runs: summary.verification.runs,
      failures_by_script: summary.verification.failures_by_script,
    },
    review: {
      rounds: summary.review.rounds,
      findings_by_category: summary.review.findings_by_category,
    },
    tokens: cost ? cost.tokens : null,
    cost_usd: cost ? cost.cost_usd : null,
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
        `target: ${repo ?? "(no GitHub upstream in .ai-workflow/lock)"} · issue "${issueTitle(payload)}" · label ${LABEL}`,
        "",
        commentBody(payload, sha),
        "",
      ].join("\n"),
    }
  }
  return manual(repo, payload, sha, "posting to GitHub is not available yet")
}

function manual(repo, payload, sha, reason) {
  return {
    code: 3,
    stderr: `metrics: could not publish (${reason}). ${repo ? `Post this comment at https://github.com/${repo}/issues` : "File it with the starter maintainer"}:\n`,
    stdout: [`Title: ${issueTitle(payload)}`, `Label: ${LABEL}`, "", commentBody(payload, sha), ""].join("\n"),
  }
}
