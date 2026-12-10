// The board app: task cards across worktrees and branches, the backlog, the project documents and the
// metrics view. It polls /api/board (and the visible metrics) every 5 s and re-renders only what
// changed, so the filter, the open document, the scroll position and the chosen range survive.
import { page } from "./markdown.js"
import {
  blockedChart, costChart, flowChart, ratesChart, redChart, reviewChart, rolesChart, stageChart, verifyChart,
} from "./charts.js"

const POLL_MS = 5000
const COLUMNS = [
  { id: "backlog", label: "Backlog" },
  { id: "planning", label: "Planning" },
  { id: "approval", label: "Awaiting approval" },
  { id: "building", label: "Implementing" },
  { id: "review", label: "In review" },
  { id: "blocked", label: "Blocked / waiting" },
  { id: "done", label: "Done" },
]
const FLOW_LABELS = [["lead", "lead"], ["plan", "plan"], ["approval_wait", "approval wait"],
  ["build", "build"], ["pr_to_merge", "PR to merge"]]
const RATE_LABELS = [["plan_first_pass", "plan first pass"], ["no_block", "no block"],
  ["verify_first_pass", "verify first pass"], ["review_first_pass", "review first pass"],
  ["pr_no_changes", "PR without changes"]]

const state = { board: null, connected: true, docId: null }

const el = (tag, text, className) => {
  const node = document.createElement(tag)
  if (text !== undefined && text !== null) node.textContent = text
  if (className) node.className = className
  return node
}

const statusText = () => document.getElementById("status-text")
const filterInput = () => document.getElementById("q")
// A PR link is only a link when it is an https URL: `pr` is free text from task.md (security
// review 3). Anything else is rendered as text, never as a target.
export const prHref = (pr) => (/^https:\/\/[^\s]+$/.test(pr ?? "") ? pr : "")
const isoDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`

function duration(seconds) {
  if (!Number.isFinite(seconds)) return ""
  if (seconds < 60) return `${Math.round(seconds)}s`
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`
  if (seconds < 86400) return `${Math.round(seconds / 3600 * 10) / 10}h`
  return `${Math.round(seconds / 86400 * 10) / 10}d`
}

// --- board -------------------------------------------------------------------------------------

function ago(epoch) {
  if (!epoch) return ""
  const seconds = Math.max(0, Math.floor(Date.now() / 1000) - epoch)
  if (seconds < 60) return "just now"
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`
  return `${Math.floor(seconds / 86400)}d ago`
}

function pillLabel(task) {
  if (task.column === "review" && task.status === "done") return "done · PR open"
  return task.status || "?"
}

function hintFor(task) {
  switch (task.column) {
    case "approval":
      return "→ /approve"
    case "review":
      return "→ review the PR, then /address-review"
    case "blocked":
      return task.status === "waiting"
        ? `⏳ waits for: ${task.depends_on || "?"} → /resume ${task.slug} when ready`
        : `→ /resume ${task.slug}`
    default:
      return ""
  }
}

function chip(fileId) {
  const button = el("button", fileId.split(":").pop(), "chip")
  button.type = "button"
  button.addEventListener("click", () => openDoc(fileId))
  return button
}

function taskCard(task) {
  const article = el("article", null, `card s-${task.column}`)
  const top = el("div", null, "top")
  top.append(el("span", task.type || "task", "tag"), el("span", pillLabel(task), "pill"))
  article.append(top)
  article.append(el("div", task.title || task.slug, "title"))
  const meta = el("div", null, "meta")
  meta.append(el("code", task.slug), document.createTextNode(` · ${task.source}`))
  article.append(meta)
  if (task.backlog) article.append(el("div", `from ${task.backlog}`, "meta"))
  if (task.depends_on && task.status !== "waiting") article.append(el("div", `after: ${task.depends_on}`, "meta"))
  if (task.last_event) article.append(el("div", `${task.last_event} · ${ago(task.last_event_epoch)}`, "ev"))
  const hint = hintFor(task)
  if (hint) article.append(el("div", hint, "hint"))
  const links = el("div", null, "links")
  for (const fileId of task.files) links.append(chip(fileId))
  if (task.pr) {
    const href = prHref(task.pr)
    if (href) {
      const link = el("a", "PR ↗", "chip pr")
      link.href = href
      link.target = "_blank"
      link.rel = "noopener"
      links.append(link)
    } else {
      links.append(el("code", `PR ${task.pr}`, "chip pr"))
    }
  }
  article.append(links)
  return article
}

function backlogCard(item) {
  const article = el("article", null, "card s-backlog")
  const top = el("div", null, "top")
  top.append(el("span", item.id, "tag"), el("span", "item", "pill"))
  article.append(top, el("div", item.title, "title"))
  article.append(el("div", item.prd ? `PRD: ${item.prd}` : "PRD: not checked", "v"))
  article.append(el("div", `→ /task ${item.id}`, "hint"))
  return article
}

function applyFilter() {
  const query = filterInput().value.toLowerCase().trim()
  for (const section of document.querySelectorAll(".col")) {
    const cards = [...section.querySelectorAll(".card")]
    let shown = 0
    for (const card of cards) {
      const match = !query || card.textContent.toLowerCase().includes(query)
      card.hidden = !match
      if (match) shown++
    }
    section.querySelector(".cnt").textContent = String(shown)
    section.classList.toggle("none", shown === 0)
  }
}

function renderBoard() {
  if (!state.board) return
  const columns = document.getElementById("columns")
  const fragment = document.createDocumentFragment()
  for (const column of COLUMNS) {
    const section = el("section", null, `col c-${column.id}`)
    const heading = el("h2", null, "col-head")
    heading.append(el("span", null, "dot"), el("span", column.label), el("span", "0", "cnt"))
    section.append(heading)
    if (column.id === "backlog") {
      for (const item of state.board.backlog) section.append(backlogCard(item))
    } else {
      const tasks = state.board.tasks.filter((task) => task.column === column.id)
        .sort((a, b) => (b.last_event_epoch || 0) - (a.last_event_epoch || 0))
      for (const task of tasks) section.append(taskCard(task))
    }
    section.append(el("div", "nothing here", "empty"))
    fragment.append(section)
  }
  columns.replaceChildren(fragment)
  applyFilter()
}

// --- documents ---------------------------------------------------------------------------------

function allDocs() {
  if (!state.board) return []
  return state.board.docs.flatMap((doc) => [doc, ...doc.variants])
}

function docsByPath() {
  const map = new Map()
  for (const doc of state.board?.docs ?? []) {
    if (!map.has(doc.path) || doc.label === "") map.set(doc.path, doc.id)
  }
  return map
}

function docPath(id) {
  if (id.startsWith("task:")) {
    const [, name, file] = id.split(":")
    return `docs/tasks/${name}/${file}.md`
  }
  return allDocs().find((doc) => doc.id === id)?.path ?? ""
}

function normalizePath(target) {
  const parts = []
  for (const part of target.split("/")) {
    if (part === "" || part === ".") continue
    if (part === "..") parts.pop()
    else parts.push(part)
  }
  return parts.join("/")
}

// Relative links between documents become board links; anything else loses its target (the board
// serves no repository files).
function resolveLinks(container, id) {
  const base = docPath(id)
  if (!base) return
  const byPath = docsByPath()
  const dir = base.split("/").slice(0, -1).join("/")
  for (const anchor of container.querySelectorAll("a[href]")) {
    const href = anchor.getAttribute("href")
    if (/^([a-z][\w+.-]*:|#|\/)/i.test(href)) continue
    const [file, hash] = href.split("#")
    const target = normalizePath(`${dir}/${file}`)
    const to = byPath.get(target) || byPath.get(normalizePath(`${target}/README.md`))
    if (to) {
      anchor.setAttribute("href", `#doc=${encodeURIComponent(to)}${hash ? `#${hash}` : ""}`)
    } else {
      anchor.removeAttribute("href")
      anchor.classList.add("dead")
      anchor.title = "not a board document"
    }
  }
}

function renderToc(content) {
  const toc = document.getElementById("toc")
  toc.replaceChildren()
  const heads = content.querySelectorAll("h2, h3")
  if (heads.length < 2) return
  toc.append(el("h4", "On this page"))
  for (const head of heads) {
    const link = el("a", head.textContent, head.tagName === "H3" ? "l3" : "")
    link.href = `#${head.id}`
    toc.append(link)
  }
}

function renderSidebar() {
  const side = document.getElementById("side")
  const scroll = side.scrollTop
  side.replaceChildren()
  const groups = new Map()
  for (const doc of state.board?.docs ?? []) {
    if (!groups.has(doc.group)) groups.set(doc.group, [])
    groups.get(doc.group).push(doc)
  }
  for (const [group, docs] of groups) {
    side.append(el("h4", group))
    for (const doc of docs) {
      side.append(docLink(doc.id, doc.title + (doc.label ? ` · ${doc.label}` : ""), doc.label ? "branch" : ""))
      for (const variant of doc.variants) {
        side.append(docLink(variant.id, `↳ ${doc.title} · ${variant.label}`, "branch nested"))
      }
    }
  }
  side.scrollTop = scroll
  markCurrent()
}

function docLink(id, text, className) {
  const link = el("a", text, className)
  link.href = `#doc=${encodeURIComponent(id)}`
  return link
}

function markCurrent() {
  for (const anchor of document.getElementById("side").querySelectorAll("a")) {
    anchor.classList.toggle("on", anchor.getAttribute("href") === `#doc=${encodeURIComponent(state.docId ?? "")}`)
  }
}

async function showDoc(id) {
  state.docId = id
  showView("doc")
  const content = document.getElementById("md")
  try {
    const response = await fetch(`/api/doc?id=${encodeURIComponent(id)}`)
    if (!response.ok) throw new Error(`status ${response.status}`)
    const doc = await response.json()
    state.docId = doc.id
    document.getElementById("doc-title").textContent = doc.title
    content.innerHTML = page(doc.markdown)
    resolveLinks(content, doc.id)
    renderToc(content)
    markCurrent()
  } catch {
    document.getElementById("doc-title").textContent = ""
    content.replaceChildren(el("p", "This document cannot be read (it may have moved).", "empty"))
    document.getElementById("toc").replaceChildren()
  }
}

// --- metrics -----------------------------------------------------------------------------------

function rangeQuery() {
  const kind = document.getElementById("range").value
  if (kind === "all") return ""
  if (kind === "custom") {
    const params = new URLSearchParams()
    const since = document.getElementById("since").value
    const until = document.getElementById("until").value
    if (since) params.set("since", since)
    if (until) params.set("until", until)
    return params.toString()
  }
  const weeks = kind === "12w" ? 12 : 4
  const since = new Date()
  since.setDate(since.getDate() - weeks * 7)
  return `since=${isoDate(since)}`
}

function tile(label, value, hint) {
  const box = el("div", null, "tile")
  box.append(el("div", value, "tile-value"), el("div", label, "tile-label"))
  if (hint) box.append(el("div", hint, "tile-hint"))
  return box
}

function chartCard(title, svg) {
  const figure = el("figure", null, "chart-card")
  figure.append(el("figcaption", title))
  const box = el("div", null, "chart-box")
  box.innerHTML = svg
  figure.append(box)
  return figure
}

function costBlock(cost) {
  const box = el("section", null, "cost")
  box.append(el("h3", "Cost"))
  if (!cost || !cost.available) {
    box.append(el("p", `Cost unavailable — ${cost?.reason ?? "not measured"}`, "empty"))
    return box
  }
  const tokens = cost.tokens ?? {}
  const usd = Math.round((cost.cost_usd ?? 0) * 100) / 100
  box.append(el("p", `${cost.sessions ?? 0} sessions · ${cost.subagents ?? 0} subagents · `
    + `${cost.steps ?? 0} steps · $${usd}`))
  box.append(el("p", `tokens: ${tokens.input ?? 0} in · ${tokens.output ?? 0} out · `
    + `${tokens.reasoning ?? 0} reasoning · ${tokens.cache_read ?? 0} cache read`, "sub"))
  if (cost.note) box.append(el("p", cost.note, "sub"))
  return box
}

function renderMetrics(doc) {
  document.getElementById("metrics-status").textContent = `metrics updated ${new Date(doc.generated_at).toLocaleTimeString()}`
  const host = document.getElementById("metrics")
  host.replaceChildren()
  const summary = doc.summary ?? {}
  const roles = summary.roles ?? {}
  const runs = Object.values(roles).reduce((sum, role) => sum + (role.runs ?? 0), 0)
  const failed = Object.values(roles).reduce((sum, role) => sum + (role.failed ?? 0), 0)
  const failures = Object.values(summary.verification?.failures_by_script ?? {}).reduce((sum, count) => sum + count, 0)

  const tiles = el("div", null, "tiles")
  tiles.append(
    tile("tasks", String(summary.tasks ?? 0), `${summary.merged ?? 0} merged`),
    tile("blocked", String(summary.blocked?.count ?? 0), duration(summary.blocked?.total_s)),
    tile("waiting", String(summary.blocked?.waiting_count ?? 0), duration(summary.blocked?.waiting_total_s)),
    tile("red rework", `${summary.red?.reds ?? 0} / ${summary.red?.acs ?? 0}`, `${summary.red?.re_reds ?? 0} re-red, ${summary.red?.no_red ?? 0} no-red`),
    tile("verify runs", String(summary.verification?.runs ?? 0), `${failures} failures`),
    tile("review rounds", String(summary.review?.rounds ?? 0), `${summary.escaped?.blocker_major ?? 0} blocker/major`),
    tile("subagent runs", String(runs), `${failed} failed`),
  )
  host.append(tiles)

  const rateTiles = el("div", null, "tiles")
  for (const [key, label] of RATE_LABELS) {
    const rate = summary.rates?.[key]
    rateTiles.append(tile(label, rate?.of ? `${Math.round((rate.n / rate.of) * 100)}%` : "—",
      rate?.of ? `${rate.n}/${rate.of}` : ""))
  }
  host.append(el("h3", "First-pass rates"), rateTiles)

  if (summary.tasks === 0) host.append(el("p", "No tasks in this range.", "empty"))

  const flow = summary.flow_median_s ?? {}
  const flowText = FLOW_LABELS.map(([key, label]) => `${label}: ${duration(flow[key]) || "—"}`).join(" · ")
  host.append(el("p", flowText, "sub"))

  const charts = el("div", null, "charts")
  charts.append(
    chartCard("Stage time per week", stageChart(doc)),
    chartCard("First-pass rates over time", ratesChart(doc)),
    chartCard("Flow medians", flowChart(doc)),
    chartCard("Subagent runs per role", rolesChart(doc)),
    chartCard("Blocked time", blockedChart(doc)),
    chartCard("Red rework", redChart(doc)),
    chartCard("Verification failures by script", verifyChart(doc)),
    chartCard("Review findings by category", reviewChart(doc)),
    chartCard("Cost per period", costChart(doc)),
  )
  host.append(charts)
  host.append(costBlock(doc.cost))
  if ((doc.warnings ?? []).length > 0) {
    const box = el("section", null, "warnings")
    box.append(el("h3", "Warnings"))
    const list = el("ul")
    for (const warning of doc.warnings) list.append(el("li", warning))
    box.append(list)
    host.append(box)
  }
}

async function refreshMetrics() {
  const query = rangeQuery()
  try {
    const response = await fetch(`/api/metrics${query ? `?${query}` : ""}`)
    if (!response.ok) throw new Error(`status ${response.status}`)
    state.metrics = await response.json()
    renderMetrics(state.metrics)
  } catch {
    document.getElementById("metrics-status").textContent = "metrics unavailable — the server did not answer"
  }
}

// --- views and routing -------------------------------------------------------------------------

function showView(view) {
  for (const name of ["board", "doc", "metrics"]) document.getElementById(`view-${name}`).hidden = name !== view
  document.getElementById("tab-board").classList.toggle("on", view === "board")
  document.getElementById("tab-metrics").classList.toggle("on", view === "metrics")
  document.body.dataset.view = view
  if (view !== "doc") {
    state.docId = null
    document.getElementById("toc").replaceChildren()
    markCurrent()
  }
  if (view === "metrics") refreshMetrics()
}

function openDoc(id) {
  location.hash = `doc=${encodeURIComponent(id)}`
}

function route() {
  const hash = location.hash.slice(1)
  if (hash.startsWith("doc=")) showDoc(decodeURIComponent(hash.slice(4)))
  else if (hash === "metrics") showView("metrics")
  else showView("board")
}

// --- refresh -----------------------------------------------------------------------------------

function setStatus(connected, generatedAt) {
  state.connected = connected
  document.getElementById("status").classList.toggle("offline", !connected)
  if (!connected) {
    statusText().textContent = "disconnected — retrying…"
    return
  }
  const stamp = generatedAt ? new Date(generatedAt).toLocaleTimeString() : "now"
  statusText().textContent = `last updated ${stamp}`
}

async function refreshBoard() {
  try {
    const response = await fetch("/api/board")
    if (!response.ok) throw new Error(`status ${response.status}`)
    state.board = await response.json()
    renderBoard()
    renderSidebar()
    setStatus(true, state.board.generated_at)
  } catch {
    setStatus(false)
  }
}

async function refresh() {
  await refreshBoard()
  if (document.body.dataset.view === "metrics") await refreshMetrics()
}

async function init() {
  filterInput().addEventListener("input", applyFilter)
  document.getElementById("back").addEventListener("click", () => { location.hash = "" })
  document.getElementById("tab-board").addEventListener("click", () => { location.hash = "" })
  document.getElementById("tab-metrics").addEventListener("click", () => { location.hash = "metrics" })
  document.getElementById("range").addEventListener("change", () => {
    const custom = document.getElementById("range").value === "custom"
    document.getElementById("custom").hidden = !custom
    if (custom && !document.getElementById("since").value) {
      const since = new Date()
      since.setDate(since.getDate() - 28)
      document.getElementById("since").value = isoDate(since)
      document.getElementById("until").value = isoDate(new Date())
    }
    if (document.body.dataset.view === "metrics") refreshMetrics()
  })
  for (const id of ["since", "until"]) {
    document.getElementById(id).addEventListener("change", () => {
      if (document.body.dataset.view === "metrics") refreshMetrics()
    })
  }
  window.addEventListener("hashchange", route)
  await refreshBoard()
  route()
  setInterval(refresh, POLL_MS)
}

// Imported by tests too, where there is no DOM: only a browser runs the app.
if (typeof document !== "undefined") init()
