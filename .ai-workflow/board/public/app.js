// The board app: task cards across worktrees and branches, the backlog, and the project documents.
// It polls /api/board every 5 s and re-renders only what changed, so the filter, the open document and
// the scroll position survive (no page reload; state lives in this closure and in the DOM).
import { page } from "./markdown.js"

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

const state = { board: null, connected: true, docId: null }

const el = (tag, text, className) => {
  const node = document.createElement(tag)
  if (text !== undefined && text !== null) node.textContent = text
  if (className) node.className = className
  return node
}

const statusText = () => document.getElementById("status-text")
const filterInput = () => document.getElementById("q")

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
  if (task.depends_on && task.status !== "waiting") article.append(el("div", `after: ${task.depends_on}`, "meta"))
  if (task.last_event) article.append(el("div", `${task.last_event} · ${ago(task.last_event_epoch)}`, "ev"))
  const hint = hintFor(task)
  if (hint) article.append(el("div", hint, "hint"))
  const links = el("div", null, "links")
  for (const fileId of task.files) links.append(chip(fileId))
  if (task.pr) {
    const link = el("a", "PR ↗", "chip pr")
    link.href = task.pr
    link.target = "_blank"
    link.rel = "noopener"
    links.append(link)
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
  const sections = document.querySelectorAll(".col")
  sections.forEach((section) => {
    const cards = [...section.querySelectorAll(".card")]
    let shown = 0
    for (const card of cards) {
      const match = !query || card.textContent.toLowerCase().includes(query)
      card.hidden = !match
      if (match) shown++
    }
    section.querySelector(".cnt").textContent = String(shown)
    section.classList.toggle("none", shown === 0)
  })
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
  markCurrentIn(document.getElementById("side"))
}

function markCurrentIn(container) {
  for (const anchor of container.querySelectorAll("a")) {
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

// --- views and routing -------------------------------------------------------------------------

function showView(view) {
  document.getElementById("view-board").hidden = view !== "board"
  document.getElementById("view-doc").hidden = view !== "doc"
  document.getElementById("tab-board").classList.toggle("on", view === "board")
  document.body.dataset.view = view
  if (view !== "doc") {
    state.docId = null
    document.getElementById("toc").replaceChildren()
    markCurrent()
  }
}

function openDoc(id) {
  location.hash = `doc=${encodeURIComponent(id)}`
}

function route() {
  const hash = location.hash.slice(1)
  if (hash.startsWith("doc=")) {
    showDoc(decodeURIComponent(hash.slice(4)))
  } else {
    showView("board")
  }
}

// --- refresh -----------------------------------------------------------------------------------

function setStatus(connected, generatedAt) {
  state.connected = connected
  const status = document.getElementById("status")
  status.classList.toggle("offline", !connected)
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
}

async function init() {
  document.getElementById("q").addEventListener("input", applyFilter)
  document.getElementById("back").addEventListener("click", () => { location.hash = "" })
  document.getElementById("tab-board").addEventListener("click", () => { location.hash = "" })
  window.addEventListener("hashchange", route)
  await refreshBoard()
  route()
  setInterval(refresh, POLL_MS)
}

init()
