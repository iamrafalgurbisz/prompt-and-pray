#!/usr/bin/env node
// A fake `gh` for the tests (a system boundary: only network and tool behaviour are faked). It records
// every call and keeps one project's `metrics` issue in $GH_STATE, so the test can inspect exactly what
// was sent. Behaviour switches come from the environment: GH_FAIL (calls to fail), GH_UNAUTHENTICATED,
// GH_MERGED_AT (the merge time of `pr view`), GH_UPSTREAM_VERSION (the starter's VERSION file).
const fs = require("node:fs")
const path = require("node:path")

const args = process.argv.slice(2)
const state = process.env.GH_STATE
const file = (name) => path.join(state, name)
const readJson = (name, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file(name), "utf8"))
  } catch {
    return fallback
  }
}
const writeJson = (name, value) => fs.writeFileSync(file(name), JSON.stringify(value, null, 2))
const out = (value) => process.stdout.write(`${value}\n`)
const stdin = () => fs.readFileSync(0, "utf8")

// `--body-file -` is how the tools pass a multi-line body without shell quoting.
function body() {
  const at = args.indexOf("--body-file")
  if (at >= 0 && args[at + 1] === "-") return stdin()
  const inline = args.indexOf("--body")
  return inline >= 0 ? args[inline + 1] : ""
}

fs.appendFileSync(file("calls.log"), `${args.join(" ")}\n`)

const [verb, noun = ""] = args
const failures = (process.env.GH_FAIL ?? "").split(",").map((entry) => entry.trim()).filter(Boolean)
if (failures.includes("all") || failures.includes(verb) || failures.includes(`${verb} ${noun}`.trim())) {
  process.stderr.write(`gh: fake failure for ${verb} ${noun}\n`)
  process.exit(1)
}

if (verb === "--version") {
  out("gh version 2.99.0 (fake)")
  process.exit(0)
}
if (verb === "auth" && noun === "status") process.exit(process.env.GH_UNAUTHENTICATED ? 1 : 0)

if (verb === "label" && noun === "create") {
  const labels = readJson("labels.json", [])
  labels.push(args[2])
  writeJson("labels.json", labels)
  process.exit(0)
}

const repo = args[args.indexOf("-R") + 1]

if (verb === "issue" && noun === "list") {
  const state = args.includes("--state") ? args[args.indexOf("--state") + 1] : "open"
  const issues = readJson("issues.json", []).map(({ number, title, url, state = "OPEN" }) => ({ number, title, url, state }))
  out(JSON.stringify(issues.filter((issue) => state === "all" || issue.state === state.toUpperCase())))
  process.exit(0)
}
// The upstream starter's VERSION file (GH_UPSTREAM_VERSION; unset = the lookup fails).
if (verb === "api" && args.some((arg) => arg.endsWith("/contents/.prompt-and-pray/VERSION"))) {
  if (!process.env.GH_UPSTREAM_VERSION) {
    process.stderr.write("gh: HTTP 404\n")
    process.exit(1)
  }
  out(process.env.GH_UPSTREAM_VERSION)
  process.exit(0)
}
if (verb === "issue" && noun === "create") {
  const issues = readJson("issues.json", [])
  const number = issues.length + 1
  const issue = {
    number,
    title: args[args.indexOf("--title") + 1],
    url: `https://github.com/${repo}/issues/${number}`,
    comments: [{ body: body() }],
  }
  issues.push(issue)
  writeJson("issues.json", issues)
  out(issue.url)
  process.exit(0)
}
if (verb === "issue" && noun === "view") {
  const issue = readJson("issues.json", []).find((row) => String(row.number) === String(args[2]) || row.url === args[2])
  if (!issue) {
    process.stderr.write("gh: no such issue\n")
    process.exit(1)
  }
  out(JSON.stringify({ number: issue.number, url: issue.url, comments: issue.comments }))
  process.exit(0)
}
if (verb === "issue" && noun === "comment") {
  const issues = readJson("issues.json", [])
  const issue = issues.find((row) => String(row.number) === String(args[2]) || row.url === args[2])
  if (!issue) {
    process.stderr.write("gh: no such issue\n")
    process.exit(1)
  }
  issue.comments.push({ body: body() })
  writeJson("issues.json", issues)
  out(issue.url)
  process.exit(0)
}
if (verb === "pr" && noun === "view") {
  out(JSON.stringify({
    mergedAt: process.env.GH_MERGED_AT || null,
    additions: 120, deletions: 30, changedFiles: 7, state: "MERGED",
  }))
  process.exit(0)
}

process.stderr.write(`gh: fake does not implement ${args.join(" ")}\n`)
process.exit(1)
