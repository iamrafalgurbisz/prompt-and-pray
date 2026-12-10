// AC-13: the board server is local, read-only, route-allowlisted and reusable.
// AC-14: the board shows every task once, across worktrees, branches, the archive and the backlog.
// Both are driven through the HTTP API of the server the fixture ships, as the launcher starts it.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import path from "node:path"
import test from "node:test"
import {
  git, json, makeBoardRepo, nonLoopbackIPv4, poll, request, runBoard, startBoard,
} from "./lib/board.mjs"
import { prHref } from "../.prompt-and-pray/board/public/app.js"

const iso = (sec) => new Date(sec * 1000).toISOString()

function setField(repo, rel, name, value) {
  const file = `${rel}/task.md`
  const md = repo.read(file)
  const line = new RegExp(`^${name}:.*$`, "m")
  repo.write(file, line.test(md) ? md.replace(line, `${name}: ${value}`) : md.replace(/^---\n/, `---\n${name}: ${value}\n`))
}

test("[metrics-board:AC-13] the board server is local, read-only and reuses a live instance", async (t) => {
  const repo = makeBoardRepo()
  t.after(() => repo.remove())
  repo.addTask({ slug: "one", status: "research" })
  repo.commit()
  const statusBefore = git(repo.root, ["status", "--porcelain=v1", "--untracked-files=all"])
  const board = await startBoard(repo)
  t.after(() => board.stop())
  const port = board.port

  await t.test("listens on 127.0.0.1 only and prints its URL", async () => {
    assert.match(board.url, /^http:\/\/127\.0\.0\.1:\d+$/)
    const ping = await json(port, "/api/ping")
    assert.equal(ping.status, 200)
    assert.equal(ping.body.app, "prompt-and-pray-board")
    assert.match(ping.body.repo, /^[0-9a-z]+$/)
    const lan = nonLoopbackIPv4()
    if (lan) {
      await assert.rejects(
        fetch(`http://${lan}:${port}/api/ping`, { signal: AbortSignal.timeout(1500) }),
        /fetch failed|ECONNREFUSED|connect|timed out/i,
      )
    }
  })

  await t.test("answers GET and HEAD only", async () => {
    const post = await request(port, { method: "POST", path: "/api/ping" })
    assert.equal(post.status, 405)
    assert.match(post.headers.allow ?? "", /GET/)
    assert.match(post.headers.allow ?? "", /HEAD/)
    const head = await request(port, { method: "HEAD", path: "/" })
    assert.equal(head.status, 200)
    assert.equal(head.body, "")
  })

  await t.test("rejects a foreign Host", async () => {
    const response = await request(port, { path: "/api/ping", headers: { Host: "evil.example" } })
    assert.equal(response.status, 403)
  })

  await t.test("no filesystem path comes from the URL", async () => {
    for (const target of [
      "/../package.json",
      "/%2e%2e/package.json",
      "/docs/PRD.md",
      "/api/nope",
      "/api/doc",
      "/api/doc?id=doc:../../etc/passwd",
      "/api/doc?path=docs/PRD.md",
    ]) {
      const response = await request(port, { path: target })
      assert.equal(response.status, 404, `${target} must be 404`)
    }
  })

  await t.test("sends CSP and nosniff on pages and APIs", async () => {
    for (const target of ["/", "/app.js", "/api/board", "/api/ping", "/nope"]) {
      const response = await request(port, { path: target })
      assert.equal(response.headers["content-security-policy"], "default-src 'self'", target)
      assert.equal(response.headers["x-content-type-options"], "nosniff", target)
    }
  })

  await t.test("serves only the fixed static files", async () => {
    const index = await request(port, { path: "/" })
    assert.equal(index.status, 200)
    assert.match(index.headers["content-type"], /^text\/html/)
    const script = await request(port, { path: "/app.js" })
    assert.equal(script.status, 200)
    assert.match(script.headers["content-type"], /^text\/javascript/)
    const style = await request(port, { path: "/style.css" })
    assert.equal(style.status, 200)
    assert.match(style.headers["content-type"], /^text\/css/)
    for (const target of ["/index.html", "/charts.js", "/markdown.js"]) {
      assert.equal((await request(port, { path: target })).status, 200, target)
    }
  })

  await t.test("a second instance reuses the running one", async () => {
    const second = runBoard(repo)
    assert.equal(second.status, 0, second.stderr)
    assert.equal(second.stdout.match(/board: (http:\/\/127\.0\.0\.1:\d+)/)?.[1], board.url)
    assert.equal((await json(port, "/api/ping")).status, 200, "the first server is untouched")
  })

  await t.test("the repository is never written", async () => {
    assert.equal(git(repo.root, ["status", "--porcelain=v1", "--untracked-files=all"]), statusBefore)
  })
})

test("[metrics-board:AC-14] the board shows every task once across worktrees, branches and the archive", async (t) => {
  const repo = makeBoardRepo()
  t.after(() => repo.remove())
  const t0 = Date.UTC(2026, 11, 10, 10, 0, 0) / 1000

  // The checkout: a merged done task, an active one with a backlog link and events, one awaiting approval.
  repo.addTask({ slug: "delta", status: "done", type: "chore" })
  const alpha = repo.addTask({ slug: "alpha", status: "implementing" })
  setField(repo, alpha, "backlog", "B-002")
  setField(repo, alpha, "pr", "42")
  repo.write(`${alpha}/events.log`, `${t0} ${iso(t0)} started\n`)
  repo.addTask({ slug: "epsilon", status: "awaiting-approval" })
  repo.commit("checkout tasks")
  const main = git(repo.root, ["rev-parse", "--abbrev-ref", "HEAD"]).trim()

  // A branch that is not checked out, with its own task and a stale copy of the checkout's alpha.
  git(repo.root, ["switch", "-q", "-c", "feat/beta"])
  repo.addTask({ slug: "beta", status: "done" })
  repo.addTask({ slug: "alpha", status: "blocked" })
  repo.commit("beta")
  git(repo.root, ["switch", "-q", main])
  git(repo.root, ["switch", "-q", "-c", "feat/gamma"])
  repo.addTask({ slug: "gamma", status: "blocked" })
  setField(repo, "docs/tasks/2026-12-10-gamma", "depends_on", "delta")
  repo.commit("gamma")
  git(repo.root, ["switch", "-q", main])
  git(repo.root, ["switch", "-q", "-c", "feat/eta"])
  repo.addTask({ slug: "eta", status: "waiting" })
  repo.commit("eta")
  git(repo.root, ["switch", "-q", main])
  git(repo.root, ["switch", "-q", "-c", "feat/theta"])
  repo.addTask({ slug: "theta", status: "verifying" })
  repo.commit("theta")
  git(repo.root, ["switch", "-q", main])

  // Another worktree on its own branch.
  git(repo.root, ["switch", "-q", "-c", "feat/zeta"])
  repo.addTask({ slug: "zeta", status: "research" })
  repo.commit("zeta")
  git(repo.root, ["switch", "-q", main])
  const worktree = path.join(repo.root, "..", `${path.basename(repo.root)}-wt`)
  git(repo.root, ["worktree", "add", "-q", worktree, "feat/zeta"])
  t.after(() => {
    try {
      git(repo.root, ["worktree", "remove", "--force", worktree])
    } catch {
      /* the fixture is removed next */
    }
  })

  // Ten archived tasks: only the eight newest may appear.
  for (let index = 1; index <= 10; index++) {
    const day = String(index).padStart(2, "0")
    repo.write(`docs/tasks/archive/2026/2026-01-${day}-a${index}/task.md`,
      `---\nslug: a${index}\nstatus: done\n---\n\n# Task: a${index}\n`)
  }

  // Backlog: a free item, one started by alpha (must be omitted), one checked against the PRD.
  repo.write("docs/backlog/B-001-free.md",
    "---\nid: B-001\ntype: feat\npriority: normal\nprd: fits G-1\nadded: 2026-12-01\n---\n\n# Free item\n")
  repo.write("docs/backlog/B-002-started.md",
    "---\nid: B-002\ntype: feat\npriority: high\nprd: fits G-2\nadded: 2026-12-02\n---\n\n# Started item\n")
  repo.write("docs/backlog/B-003-checked.md",
    "---\nid: B-003\ntype: fix\npriority: low\nprd: fits G-3\nadded: 2026-12-03\n---\n\n# Checked item\n")
  repo.commit("archive and backlog")

  const board = await startBoard(repo)
  t.after(() => board.stop())
  const first = (await json(board.port, "/api/board")).body

  await t.test("tasks come from tasks --json, once each, in the same order", () => {
    const listed = JSON.parse(execFileSync(repo.path(".prompt-and-pray/bin/tasks"), ["--json"],
      { cwd: repo.root, encoding: "utf8" }))
    const expected = [
      ...listed.filter((task) => task.label !== "archived"),
      ...listed.filter((task) => task.label === "archived").slice(0, 8),
    ].map((task) => task.name.slice(11))
    assert.deepEqual(first.tasks.map((task) => task.slug), expected)
    assert.equal(first.tasks.filter((task) => task.slug === "alpha").length, 1, "the checkout wins")
    assert.equal(first.tasks.filter((task) => task.slug === "a1").length, 0, "the oldest archive entries are hidden")
    assert.equal(first.tasks.filter((task) => task.source === "archived").length, 8)
  })

  await t.test("every card has the I-3 fields and the values of its task", () => {
    const keys = ["backlog", "branch", "column", "depends_on", "files", "last_event", "last_event_epoch", "pr",
      "slug", "source", "status", "tier", "title", "type"]
    for (const task of first.tasks) assert.deepEqual(Object.keys(task).sort(), keys, task.slug)
    const bySlug = Object.fromEntries(first.tasks.map((task) => [task.slug, task]))
    assert.equal(bySlug.alpha.status, "implementing")
    assert.equal(bySlug.alpha.title, "alpha")
    assert.equal(bySlug.alpha.type, "feat")
    assert.equal(bySlug.alpha.tier, "standard")
    assert.equal(bySlug.alpha.pr, "42")
    assert.equal(bySlug.alpha.backlog, "B-002")
    assert.equal(bySlug.alpha.depends_on, "")
    assert.equal(bySlug.alpha.source, main)
    assert.equal(bySlug.alpha.last_event, "started")
    assert.equal(bySlug.alpha.last_event_epoch, t0)
    assert.deepEqual(bySlug.alpha.files, [`task:2026-12-10-alpha:task`])
    assert.equal(bySlug.beta.source, "feat/beta (branch)")
    assert.equal(bySlug.zeta.source, "feat/zeta (worktree)")
    assert.equal(bySlug.a3.source, "archived")
    assert.equal(bySlug.gamma.depends_on, "delta")
  })

  await t.test("a PR link is only created for an https URL, anything else is shown as text", () => {
    assert.equal(prHref("https://github.com/example/repo/pull/7"), "https://github.com/example/repo/pull/7")
    for (const unsafe of ["42", "http://example.com/pull/7", "javascript:alert(1)",
      "HTTPS://example.com/pull/7", "\u0001https://example.com/pull/7", " https://example.com/pull/7"]) {
      assert.equal(prHref(unsafe), "", `not a link: ${JSON.stringify(unsafe)}`)
    }
  })

  await t.test("the column comes from the status, with done split by merged", () => {
    const column = Object.fromEntries(first.tasks.map((task) => [task.slug, task.column]))
    assert.equal(column.delta, "done")
    assert.equal(column.alpha, "building")
    assert.equal(column.epsilon, "approval")
    assert.equal(column.beta, "review")
    assert.equal(column.gamma, "blocked")
    assert.equal(column.eta, "blocked")
    assert.equal(column.theta, "building")
    assert.equal(column.zeta, "planning")
    assert.equal(column.a10, "done")
  })

  await t.test("backlog items are listed once and started ones are omitted", () => {
    assert.deepEqual(first.backlog, [
      { id: "B-001", title: "Free item", prd: "fits G-1" },
      { id: "B-003", title: "Checked item", prd: "fits G-3" },
    ])
  })

  await t.test("a new status is visible on the next request (cache at most 3 s)", async () => {
    git(repo.root, ["switch", "-q", "feat/gamma"])
    setField(repo, "docs/tasks/2026-12-10-gamma", "status", "implementing")
    repo.commit("gamma moves")
    git(repo.root, ["switch", "-q", main])
    const seen = await poll(async () => {
      const doc = (await json(board.port, "/api/board")).body
      const gamma = doc.tasks.find((task) => task.slug === "gamma")
      return gamma?.status === "implementing" && gamma?.column === "building" ? gamma : null
    }, 4500)
    assert.ok(seen, "the new status did not appear within the cache window")
  })
})
