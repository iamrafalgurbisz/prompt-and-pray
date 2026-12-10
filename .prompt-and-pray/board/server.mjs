// Read-only local board of the workflow (FLOW-9): tasks across worktrees and branches, backlog items,
// project documents (with versions changed elsewhere) and the metrics document (C-1), served over HTTP.
//
// Loopback only, GET/HEAD only, a fixed route table, no filesystem path from the URL: the browser's
// only handles are the ids the server built. Nothing is written in the repository; the port file and
// the `gh` cache live in ~/.cache/prompt-and-pray/ (ADR-0007).
//
// Usage: node .prompt-and-pray/board/server.mjs [--open] [--port <n>] [--check]
//   --open       open the board in the default browser (prints the URL when there is no opener)
//   --port <n>   listen on port n (default: an ephemeral port, remembered for reuse)
//   --check      start on an ephemeral port, verify the server and its routes, print the checks, exit 0/1
import { execFileSync, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import {
  accessSync, constants, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { listTasks, readTaskFile } from "../lib/tasks.mjs"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PUBLIC = path.join(HERE, "public")
const APP = "prompt-and-pray-board"
const BOARD_CACHE_MS = 3000
const METRICS_CACHE_MS = 20000
const TASK_FILES = ["task", "research", "spec", "plan", "plan-review", "progress", "review",
  "security-review", "report"]
const ROOT_DOCS = ["README.md", "AGENTS.md", "CONTRIBUTING.md", "CHANGELOG.md"]
const ARCHIVE_LIMIT = 8

// The fixed static table: a URL maps to one file name, never to a path built from the URL.
const STATIC = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/charts.js", ["charts.js", "text/javascript; charset=utf-8"]],
  ["/markdown.js", ["markdown.js", "text/javascript; charset=utf-8"]],
  ["/style.css", ["style.css", "text/css; charset=utf-8"]],
])

// --- small readers -----------------------------------------------------------------------------

function gitText(root, args, cwd = root) {
  try {
    return execFileSync("git", ["-C", cwd, ...args],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 })
  } catch {
    return ""
  }
}

function gitOk(root, args) {
  try {
    execFileSync("git", ["-C", root, ...args],
      { encoding: "utf8", stdio: ["ignore", "ignore", "ignore"], maxBuffer: 1024 * 1024 })
    return true
  } catch {
    return false
  }
}

function readText(file) {
  try {
    return readFileSync(file, "utf8")
  } catch {
    return null
  }
}

// field <markdown> <name>: a front-matter "name: value" line without its trailing comment.
function field(markdown, name) {
  const match = markdown.match(new RegExp(`^${name}:[ \\t]*(.*)$`, "m"))
  return match ? match[1].replace(/[ \t]+#.*$/, "").trim() : ""
}

function mainRef(root) {
  for (const ref of ["origin/main", "origin/master", "main", "master"]) {
    if (gitOk(root, ["rev-parse", "--verify", "-q", `${ref}^{commit}`])) return ref
  }
  return ""
}

function repoKey(root) {
  const common = gitText(root, ["rev-parse", "--git-common-dir"]).trim() || root
  return createHash("sha1").update(path.resolve(root, common)).digest("hex").slice(0, 12)
}

function cacheRoot() {
  return process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache")
}

function portFile(root) {
  return path.join(cacheRoot(), "prompt-and-pray", `board-${repoKey(root)}.port`)
}

function readPortFile(root) {
  try {
    return JSON.parse(readFileSync(portFile(root), "utf8"))
  } catch {
    return null
  }
}

function writePortFile(root, value) {
  mkdirSync(path.dirname(portFile(root)), { recursive: true })
  writeFileSync(portFile(root), `${JSON.stringify(value)}\n`)
}

function clearPortFile(root) {
  try {
    const saved = readPortFile(root)
    if (!saved || saved.pid === process.pid) rmSync(portFile(root), { force: true })
  } catch {
    /* a missing port file is fine */
  }
}

// --- documents ---------------------------------------------------------------------------------

// walkMarkdown <root> <dir>: repo-relative paths of every .md under dir, sorted (old `find`).
function walkMarkdown(root, dir) {
  const results = []
  const walk = (rel) => {
    let entries
    try {
      entries = readdirSync(path.join(root, rel), { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const child = `${rel}/${entry.name}`
      if (entry.isDirectory()) walk(child)
      else if (entry.name.endsWith(".md")) results.push(child)
    }
  }
  walk(dir)
  return results
}

// docList <root>: the project documents of this checkout, in groups (today's board's set).
function docList(root) {
  const docs = []
  const push = (group, rel) => {
    if (existsSync(path.join(root, rel))) docs.push({ group, path: rel })
  }
  for (const rel of ["docs/PRD.md", "docs/architecture.md", "docs/domain/glossary.md"]) push("Project", rel)
  push("Project", "docs/tasks/HISTORY.md")
  const fixed = new Set(["docs/PRD.md", "docs/architecture.md", "docs/domain/glossary.md"])
  for (const rel of walkMarkdown(root, "docs")) {
    if (rel.startsWith("docs/tasks/") || rel.startsWith("docs/backlog/") || rel.startsWith("docs/decisions/")) continue
    if (fixed.has(rel)) continue
    push("Project", rel)
  }
  for (const rel of walkMarkdown(root, "docs/decisions")) push("Decisions", rel)
  for (const rel of ROOT_DOCS) push("Repository", rel)
  for (const rel of [".prompt-and-pray/README.md", ".prompt-and-pray/CHANGELOG.md"]) push("Workflow", rel)
  let workflowDecisions = []
  try {
    workflowDecisions = readdirSync(path.join(root, ".prompt-and-pray/decisions"))
      .filter((name) => name.endsWith(".md")).sort().map((name) => `.prompt-and-pray/decisions/${name}`)
  } catch {
    /* no workflow decisions */
  }
  for (const rel of workflowDecisions) push("Workflow", rel)
  return docs
}

function docGroup(rel) {
  if (rel.startsWith("docs/decisions/")) return "Decisions"
  if (rel.startsWith("docs/")) return "Project"
  if (rel.startsWith(".prompt-and-pray/")) return "Workflow"
  return "Repository"
}

const FIXED_TITLES = {
  "docs/PRD.md": "PRD",
  "docs/architecture.md": "Architecture",
  "docs/domain/glossary.md": "Glossary",
  "docs/tasks/HISTORY.md": "Task history",
  ".prompt-and-pray/README.md": "Workflow guide",
  ".prompt-and-pray/CHANGELOG.md": "Workflow changelog",
  "docs/decisions/README.md": "Decision index",
  ".prompt-and-pray/decisions/README.md": "Workflow decision index",
}

function docTitle(rel, markdown) {
  if (FIXED_TITLES[rel]) return FIXED_TITLES[rel]
  if (rel.includes("/decisions/") && markdown) {
    const heading = /^# (.+)$/m.exec(markdown)
    if (heading) return heading[1].trim()
  }
  return path.basename(rel)
}

// isDoc <path>: the same set docList covers, for files found in other worktrees and branches.
function isDoc(rel) {
  if (rel === "docs/tasks/HISTORY.md") return true
  if (rel.startsWith("docs/tasks/") || rel.startsWith("docs/backlog/")) return false
  if (!rel.endsWith(".md")) return false
  if (rel.startsWith("docs/")) return true
  if (rel === ".prompt-and-pray/README.md" || rel === ".prompt-and-pray/CHANGELOG.md") return true
  if (rel.startsWith(".prompt-and-pray/decisions/")) return true
  return ROOT_DOCS.includes(rel)
}

function atRoot(root, rel) {
  return readText(path.join(root, rel))
}

function atRef(root, ref, rel) {
  if (!ref) return null
  try {
    return execFileSync("git", ["-C", root, "show", `${ref}:${rel}`],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 })
  } catch {
    return null
  }
}

// differsHere <content> <root> <main> <rel>: neither what the checkout has nor what main has.
function differsHere(content, root, main, rel) {
  if (content === null) return false
  if (content === atRoot(root, rel)) return false
  if (content === atRef(root, main, rel)) return false
  return true
}

// docVariants <root>: document versions changed in another worktree or on another local branch.
// Each: {path, branch, read()}. The worktree's files are live; a branch is read through git.
function docVariants(root) {
  const main = mainRef(root)
  if (!main) return []
  const variants = []
  const rootResolved = path.resolve(root)
  const worktrees = gitText(root, ["worktree", "list", "--porcelain"]).split("\n")
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length).trim())
    .filter(Boolean)
  const checkedOut = new Set()
  for (const worktree of worktrees) {
    const branch = gitText(worktree, ["rev-parse", "--abbrev-ref", "HEAD"]).trim() || path.basename(worktree)
    checkedOut.add(branch)
    if (path.resolve(worktree) === rootResolved) continue
    const base = gitText(worktree, ["merge-base", main, "HEAD"]).trim()
    if (!base) continue
    const changed = new Set([
      ...gitText(worktree, ["diff", "--name-only", base]).split("\n"),
      ...gitText(worktree, ["ls-files", "--others", "--exclude-standard"]).split("\n"),
    ].filter(Boolean))
    for (const rel of [...changed].sort()) {
      if (!isDoc(rel)) continue
      const file = path.join(worktree, rel)
      if (!existsSync(file)) continue
      const content = readText(file)
      if (!differsHere(content, root, main, rel)) continue
      variants.push({ path: rel, branch, read: () => readText(path.join(worktree, rel)) })
    }
  }
  const branches = gitText(root, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]).split("\n").filter(Boolean)
  for (const branch of branches) {
    if (checkedOut.has(branch)) continue
    const changed = gitText(root, ["diff", "--name-only", `${main}...${branch}`]).split("\n").filter(Boolean)
    for (const rel of changed.sort()) {
      if (!isDoc(rel)) continue
      const content = atRef(root, branch, rel)
      if (content === null) continue
      if (!differsHere(content, root, main, rel)) continue
      variants.push({ path: rel, branch, read: () => atRef(root, branch, rel) })
    }
  }
  return variants
}

// --- board -------------------------------------------------------------------------------------

function columnFor(status, merged) {
  switch (status) {
    case "intake":
    case "research":
    case "planning":
    case "plan-review":
      return "planning"
    case "awaiting-approval":
      return "approval"
    case "implementing":
    case "verifying":
    case "reviewing":
      return "building"
    case "blocked":
    case "waiting":
      return "blocked"
    case "in-review":
      return "review"
    case "done":
      return merged ? "done" : "review"
    default:
      return "planning"
  }
}

function lastEvent(events) {
  const lines = events.split("\n").filter((line) => line.trim())
  if (lines.length === 0) return { last_event: "", last_event_epoch: null }
  const parts = lines[lines.length - 1].trim().split(/\s+/)
  const epoch = Number(parts[0])
  const name = parts[2] || ""
  const note = parts.slice(3).join(" ")
  return {
    last_event: name + (note ? ` (${note})` : ""),
    last_event_epoch: Number.isFinite(epoch) ? epoch : null,
  }
}

function taskFileNames(root, loc) {
  if (loc.startsWith("git:")) {
    const rest = loc.slice("git:".length)
    const colon = rest.indexOf(":")
    const ref = rest.slice(0, colon)
    const dir = rest.slice(colon + 1)
    return new Set(gitText(root, ["ls-tree", "--name-only", `${ref}:${dir}`]).split("\n").map((line) => line.trim()).filter(Boolean))
  }
  try {
    return new Set(readdirSync(loc))
  } catch {
    return new Set()
  }
}

function backlogNumber(value) {
  const match = /^B-0*(\d+)$/.exec(value.trim())
  return match ? Number(match[1]) : null
}

// buildBoard <root>: the I-3 board document and the id registry behind /api/doc.
function buildBoard(root) {
  const registry = new Map()
  const tasks = []
  const started = new Set()
  let archived = 0
  for (const entry of listTasks(root)) {
    if (entry.label === "archived") {
      if (archived >= ARCHIVE_LIMIT) continue
      archived++
    }
    const slug = entry.name.slice(11)
    const markdown = readTaskFile(root, entry.loc, "task.md")
    const backlogRef = backlogNumber(field(markdown, "backlog"))
    if (backlogRef !== null) started.add(backlogRef)
    const names = taskFileNames(root, entry.loc)
    const files = []
    for (const file of TASK_FILES) {
      if (!names.has(`${file}.md`)) continue
      const id = `task:${entry.name}:${file}`
      registry.set(id, {
        title: file,
        path: `docs/tasks/${entry.name}/${file}.md`,
        read: () => readTaskFile(root, entry.loc, `${file}.md`),
      })
      files.push(id)
    }
    const title = /^# Task: (.+)$/m.exec(markdown)?.[1].trim() ?? slug
    tasks.push({
      slug,
      title,
      status: field(markdown, "status"),
      type: field(markdown, "type"),
      tier: field(markdown, "tier"),
      branch: field(markdown, "branch"),
      pr: field(markdown, "pr"),
      source: entry.label,
      depends_on: field(markdown, "depends_on"),
      backlog: field(markdown, "backlog"),
      ...lastEvent(readTaskFile(root, entry.loc, "events.log")),
      column: columnFor(field(markdown, "status"), entry.merged),
      files,
    })
  }

  const backlog = []
  let backlogFiles = []
  try {
    backlogFiles = readdirSync(path.join(root, "docs/backlog")).filter((name) => /^B-[0-9]/.test(name) && name.endsWith(".md")).sort()
  } catch {
    /* no backlog */
  }
  for (const name of backlogFiles) {
    const match = /^B-0*(\d+)/.exec(name)
    const number = match ? Number(match[1]) : null
    if (number !== null && started.has(number)) continue
    const markdown = readText(path.join(root, "docs/backlog", name)) ?? ""
    const id = field(markdown, "id") || `B-${String(number ?? 0).padStart(3, "0")}`
    backlog.push({ id, title: /^# (.+)$/m.exec(markdown)?.[1].trim() ?? id, prd: field(markdown, "prd") })
  }

  const docs = []
  const byPath = new Map()
  for (const { group, path: rel } of docList(root)) {
    const markdown = atRoot(root, rel)
    const id = `doc:${rel}`
    const entry = { id, title: docTitle(rel, markdown), group, path: rel, label: "", variants: [] }
    registry.set(id, { title: entry.title, path: rel, read: () => atRoot(root, rel) })
    byPath.set(rel, entry)
    docs.push(entry)
  }
  for (const variant of docVariants(root)) {
    const markdown = variant.read()
    const id = `doc:${variant.branch}:${variant.path}`
    const title = docTitle(variant.path, markdown)
    registry.set(id, { title, path: variant.path, read: variant.read })
    const entry = byPath.get(variant.path)
    if (entry) {
      entry.variants.push({ id, label: variant.branch })
    } else {
      const created = { id, title, group: docGroup(variant.path), path: variant.path, label: variant.branch, variants: [] }
      byPath.set(variant.path, created)
      docs.push(created)
    }
  }

  return {
    data: { generated_at: new Date().toISOString(), tasks, backlog, docs },
    registry,
  }
}

// --- metrics -----------------------------------------------------------------------------------

function metricsDocument(root, since, until) {
  const args = ["--json"]
  if (since) args.push("--since", since)
  if (until) args.push("--until", until)
  const out = execFileSync(path.join(root, ".prompt-and-pray/bin/metrics"), args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 60000,
    maxBuffer: 64 * 1024 * 1024,
  })
  return JSON.parse(out)
}

// --- HTTP --------------------------------------------------------------------------------------

function send(res, code, body, options = {}) {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(String(body))
  res.writeHead(code, {
    "Content-Security-Policy": "default-src 'self'",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    "Content-Type": options.type || "application/json; charset=utf-8",
    "Content-Length": payload.length,
    ...options.headers,
  })
  res.end(res.req.method === "HEAD" ? undefined : payload)
}

function sendJson(res, code, value, headers = {}) {
  send(res, code, JSON.stringify(value), { headers })
}

function createHandler(root) {
  const cache = { board: null, metrics: new Map() }

  const boardState = () => {
    if (!cache.board || Date.now() - cache.board.at > BOARD_CACHE_MS) {
      cache.board = { at: Date.now(), ...buildBoard(root) }
    }
    return cache.board
  }

  return (req, res) => {
    const host = (req.headers.host ?? "").replace(/:\d+$/, "").toLowerCase()
    if (host && host !== "127.0.0.1" && host !== "localhost") {
      return sendJson(res, 403, { error: "forbidden host" })
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      return sendJson(res, 405, { error: "method not allowed" }, { Allow: "GET, HEAD" })
    }
    let url
    try {
      url = new URL(req.url, "http://127.0.0.1")
    } catch {
      return sendJson(res, 404, { error: "not found" })
    }
    const target = url.pathname

    if (target === "/api/ping") {
      return sendJson(res, 200, { app: APP, repo: repoKey(root) })
    }
    if (target === "/api/board") {
      return sendJson(res, 200, boardState().data)
    }
    if (target === "/api/doc") {
      const id = url.searchParams.get("id") ?? ""
      const entry = boardState().registry.get(id)
      if (!entry) return sendJson(res, 404, { error: "unknown document" })
      let markdown
      try {
        markdown = entry.read()
      } catch (error) {
        return sendJson(res, 500, { error: `cannot read document: ${error.message}` })
      }
      if (markdown === null) return sendJson(res, 404, { error: "unknown document" })
      return sendJson(res, 200, { id, title: entry.title, markdown })
    }
    if (target === "/api/metrics") {
      const since = url.searchParams.get("since")
      const until = url.searchParams.get("until")
      const date = /^\d{4}-\d{2}-\d{2}$/
      if ((since !== null && !date.test(since)) || (until !== null && !date.test(until))) {
        return sendJson(res, 400, { error: "dates must be YYYY-MM-DD" })
      }
      const key = `${since ?? ""}|${until ?? ""}`
      const saved = cache.metrics.get(key)
      if (saved && Date.now() - saved.at < METRICS_CACHE_MS) return sendJson(res, 200, saved.body)
      let body
      try {
        body = metricsDocument(root, since, until)
      } catch (error) {
        return sendJson(res, 500, { error: `metrics failed: ${error.stderr || error.message}` })
      }
      cache.metrics.set(key, { at: Date.now(), body })
      return sendJson(res, 200, body)
    }
    const staticFile = STATIC.get(target)
    if (staticFile) {
      const [name, type] = staticFile
      const file = path.join(PUBLIC, name)
      if (!existsSync(file)) return sendJson(res, 404, { error: "not found" })
      return send(res, 200, readFileSync(file), { type })
    }
    sendJson(res, 404, { error: "not found" })
  }
}

// --- lifecycle ---------------------------------------------------------------------------------

function findOpener() {
  for (const name of ["xdg-open", "open"]) {
    for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
      if (!dir) continue
      const candidate = path.join(dir, name)
      try {
        accessSync(candidate, constants.X_OK)
        return candidate
      } catch {
        /* keep looking */
      }
    }
  }
  return ""
}

function openBrowser(url) {
  const opener = findOpener()
  if (!opener) {
    process.stdout.write(`board: open ${url} in your browser\n`)
    return
  }
  try {
    spawn(opener, [url], { detached: true, stdio: "ignore" }).unref()
  } catch {
    process.stdout.write(`board: open ${url} in your browser\n`)
  }
}

function pingServer(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: "127.0.0.1", port, path: "/api/ping", timeout: 1000 },
      (res) => {
        let body = ""
        res.setEncoding("utf8")
        res.on("data", (chunk) => { body += chunk })
        res.on("end", () => {
          try {
            resolve(JSON.parse(body))
          } catch {
            resolve(null)
          }
        })
      })
    req.on("error", () => resolve(null))
    req.on("timeout", () => {
      req.destroy()
      resolve(null)
    })
  })
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen({ host: "127.0.0.1", port }, resolve)
  })
}

function installCleanup(server, root) {
  const stop = () => {
    clearPortFile(root)
    server.close(() => process.exit(0))
  }
  process.on("SIGINT", stop)
  process.on("SIGTERM", stop)
  process.on("exit", () => clearPortFile(root))
}

async function start(root, options) {
  const key = repoKey(root)
  if (!options.check) {
    const saved = readPortFile(root)
    if (saved && saved.repo === key && (!options.port || saved.port === options.port)) {
      const answer = await pingServer(saved.port)
      if (answer && answer.app === APP && answer.repo === key) {
        const url = `http://127.0.0.1:${saved.port}`
        process.stdout.write(`board: ${url}\n`)
        if (options.open) openBrowser(url)
        return null
      }
    }
    if (saved) rmSync(portFile(root), { force: true })
  }
  const server = http.createServer(createHandler(root))
  try {
    await listen(server, options.port ?? 0)
  } catch (error) {
    if (error.code === "EADDRINUSE") {
      process.stderr.write(`board: port ${options.port} is already in use (never stopping that process, SAFE-6)\n`)
    } else {
      process.stderr.write(`board: cannot start: ${error.message}\n`)
    }
    process.exit(1)
  }
  const port = server.address().port
  const url = `http://127.0.0.1:${port}`
  if (!options.check) {
    writePortFile(root, { port, repo: key, pid: process.pid, url })
    process.stdout.write(`board: ${url}\n`)
    if (options.open) openBrowser(url)
  }
  installCleanup(server, root)
  return { server, port, url }
}

// --- self check (--check) ----------------------------------------------------------------------

function probe(port, { method = "GET", path: target = "/", host } = {}) {
  return new Promise((resolve, reject) => {
    const headers = host ? { Host: host } : {}
    const req = http.request({ host: "127.0.0.1", port, method, path: target, headers }, (res) => {
      const chunks = []
      res.on("data", (chunk) => chunks.push(chunk))
      res.on("end", () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      }))
    })
    req.on("error", reject)
    req.end()
  })
}

async function selfCheck(root) {
  const started = await start(root, { check: true })
  const { server, port } = started
  const results = []
  const record = (name, ok, detail = "") => results.push({ name, ok, detail })
  try {
    record("bind 127.0.0.1", server.address().address === "127.0.0.1", server.address().address)

    const ping = await probe(port, { path: "/api/ping" })
    let pingBody = null
    try {
      pingBody = JSON.parse(ping.body)
    } catch {
      /* reported below */
    }
    record("GET /api/ping", ping.status === 200 && pingBody?.app === APP,
      `status ${ping.status}`)

    const board = await probe(port, { path: "/api/board" })
    let boardBody = null
    try {
      boardBody = JSON.parse(board.body)
    } catch {
      /* reported below */
    }
    record("GET /api/board", board.status === 200 && Array.isArray(boardBody?.tasks) && Array.isArray(boardBody?.docs),
      `status ${board.status}`)

    const docId = boardBody?.docs?.[0]?.id ?? boardBody?.tasks?.[0]?.files?.[0]
    if (docId) {
      const doc = await probe(port, { path: `/api/doc?id=${encodeURIComponent(docId)}` })
      let docBody = null
      try {
        docBody = JSON.parse(doc.body)
      } catch {
        /* reported below */
      }
      record("GET /api/doc", doc.status === 200 && docBody?.id === docId && typeof docBody?.markdown === "string",
        `status ${doc.status}`)
    }

    const metrics = await probe(port, { path: "/api/metrics" })
    let metricsBody = null
    try {
      metricsBody = JSON.parse(metrics.body)
    } catch {
      /* reported below */
    }
    record("GET /api/metrics", metrics.status === 200 && metricsBody?.schema === 2, `status ${metrics.status}`)

    const index = await probe(port, { path: "/" })
    record("GET /", index.status === 200, `status ${index.status}`)
    record("CSP default-src 'self'", index.headers["content-security-policy"] === "default-src 'self'")
    record("X-Content-Type-Options nosniff", index.headers["x-content-type-options"] === "nosniff")

    const head = await probe(port, { method: "HEAD", path: "/" })
    record("HEAD", head.status === 200 && head.body === "", `status ${head.status}`)
    const post = await probe(port, { method: "POST", path: "/api/ping" })
    record("non-GET/HEAD is 405", post.status === 405, `status ${post.status}`)
    const foreign = await probe(port, { path: "/api/ping", host: "evil.example" })
    record("foreign Host is 403", foreign.status === 403, `status ${foreign.status}`)
    const traversal = await probe(port, { path: "/api/doc?id=doc:../../etc/passwd" })
    record("unknown id is 404", traversal.status === 404, `status ${traversal.status}`)
    const unknown = await probe(port, { path: "/no-such-route" })
    record("unknown route is 404", unknown.status === 404, `status ${unknown.status}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
  for (const { name, ok, detail } of results) {
    process.stdout.write(`board: check ${name}: ${ok ? "ok" : `FAIL ${detail || ""}`.trimEnd()}\n`)
  }
  const failed = results.filter((result) => !result.ok)
  process.exitCode = failed.length === 0 ? 0 : 1
}

// --- CLI ---------------------------------------------------------------------------------------

const USAGE = `Usage: node .prompt-and-pray/board/server.mjs [--open] [--port <n>] [--check]`

function fail(message) {
  process.stderr.write(`board: ${message}\n`)
  process.exit(1)
}

function parseArgs(argv) {
  const options = { open: false, check: false, port: null, help: false }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    const value = () => {
      const next = argv[++index]
      if (next === undefined) fail(`${arg} needs a value`)
      return next
    }
    switch (arg) {
      case "--open": options.open = true; break
      case "--check": options.check = true; break
      case "--port": {
        const raw = value()
        if (!/^\d+$/.test(raw)) fail(`invalid port: ${raw}`)
        options.port = Number(raw)
        break
      }
      case "-h":
      case "--help": options.help = true; break
      default: fail(`unknown argument ${arg}`)
    }
  }
  return options
}

async function main(argv) {
  const options = parseArgs(argv)
  if (options.help) {
    process.stdout.write(`${USAGE}\n`)
    return
  }
  const root = process.cwd()
  if (!gitOk(root, ["rev-parse", "--git-dir"])) fail("not a git repository (run it from a project root)")
  if (options.check) return selfCheck(root)
  await start(root, options)
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).catch((error) => fail(error.message))
}
