// AC-18 (board half): `bin/board` is a thin launcher for the local app — it refuses to run without
// node, forwards --port/--open/--check, never stops the process that holds a port, and /board starts
// it in the background and reports the reusable URL. The old bash board and its renderer are gone.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import net from "node:net"
import path from "node:path"
import test from "node:test"
import { REPO } from "./lib/fixture.mjs"
import { boardEnv, json, makeBoardRepo, poll, runLauncher, startLauncher } from "./lib/board.mjs"

// The agent tools healthcheck requires (CMD-4), minus the Node tools and healthcheck itself, which
// the fixture copies from the starter so the checks under test run for real.
const CMD4_STUBS = ["preflight", "new-task", "task-event", "task-status", "backlog", "deps", "overlap",
  "next-id", "trace-ac", "worktree", "cleanup-check", "prune-merged", "glossary", "red", "suggest", "sync",
  "update", "session-context", "sec-check"]

// A fixture with the real board tools and healthcheck, and every other CMD-4 tool as a stub.
// `verify` is deliberately left out: healthcheck must require it.
function makeHealthRepo() {
  const repo = makeBoardRepo()
  for (const tool of CMD4_STUBS) {
    const file = repo.write(`.prompt-and-pray/bin/${tool}`, "#!/usr/bin/env bash\n: fixture stub\n")
    chmodSync(file, 0o755)
  }
  repo.addTool(".prompt-and-pray/bin/healthcheck")
  repo.write(".prompt-and-pray/bin/lib-tasks.sh", "#!/usr/bin/env bash\n")
  repo.commit()
  return repo
}

function runHealthcheck(repo, { env = {} } = {}) {
  return spawnSync(repo.path(".prompt-and-pray/bin/healthcheck"), [], {
    cwd: repo.root,
    env: boardEnv(repo, env),
    encoding: "utf8",
    timeout: 60000,
  })
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

function listenOn(server, port) {
  return new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(port, "127.0.0.1", resolve)
  })
}

test("[metrics-board:AC-18] bin/board requires node, forwards its flags and replaces the old board", async (t) => {
  const repo = makeBoardRepo()
  t.after(() => repo.remove())
  repo.addTask({ slug: "one", status: "done", date: "2026-12-01" })
  repo.commit()

  await t.test("without node it exits 1 with a clear message", () => {
    const result = runLauncher(repo, { env: { PATH: "/usr/bin:/bin" } })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /node/)
    assert.match(result.stderr, /required/i)
  })

  await t.test("--port listens on the given port", async () => {
    const port = await freePort()
    const board = await startLauncher(repo, { args: ["--port", String(port)] })
    t.after(() => board.stop())
    assert.equal(board.port, port)
    assert.equal((await json(port, "/api/ping")).status, 200)
  })

  await t.test("a taken port exits 1 and the other process is never stopped", async () => {
    const occupied = net.createServer()
    await listenOn(occupied, 0)
    t.after(() => new Promise((resolve) => occupied.close(resolve)))
    const result = runLauncher(repo, { args: ["--port", String(occupied.address().port)] })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /already in use/)
    assert.ok(occupied.listening, "SAFE-6: the process holding the port is untouched")
  })

  await t.test("--check verifies every route and exits 0", () => {
    const result = runLauncher(repo, { args: ["--check"] })
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
    for (const check of ["bind 127.0.0.1", "GET /api/ping", "GET /api/board", "GET /api/doc",
      "GET /api/metrics", "GET /", "CSP default-src 'self'", "HEAD", "non-GET/HEAD is 405",
      "foreign Host is 403", "unknown id is 404", "unknown route is 404"]) {
      assert.match(result.stdout, new RegExp(`${check.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}: ok`), check)
    }
  })

  await t.test("--check exits 1 when a route fails", () => {
    const broken = makeBoardRepo()
    t.after(() => broken.remove())
    broken.addTask({ slug: "one", status: "done", date: "2026-12-01" })
    broken.commit()
    // Without metrics the /api/metrics route fails; the check must notice and exit non-zero.
    const metrics = broken.path(".prompt-and-pray/bin/metrics")
    assert.ok(existsSync(metrics))
    writeFileSync(metrics, "#!/usr/bin/env bash\nexit 7\n")
    chmodSync(metrics, 0o755)
    const result = runLauncher(broken, { args: ["--check"] })
    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`)
    assert.match(result.stdout, /GET \/api\/metrics: FAIL/)
  })

  await t.test("--open opens the printed URL in the browser", async () => {
    const opener = path.join(repo.cache, "bin", "xdg-open")
    const log = path.join(repo.cache, "open.log")
    writeFileSync(opener, `#!/usr/bin/env bash\nprintf '%s\\n' "$*" > '${log}'\n`)
    chmodSync(opener, 0o755)
    const board = await startLauncher(repo, { args: ["--open"] })
    t.after(() => board.stop())
    const opened = await poll(() => (existsSync(log) ? readFileSync(log, "utf8").trim() : ""), 3000)
    assert.equal(opened, board.url)
  })

  await t.test("the old static board and its renderer are gone", () => {
    assert.equal(existsSync(path.join(REPO, ".prompt-and-pray/bin/board-md.js")), false)
    const launcher = readFileSync(path.join(REPO, ".prompt-and-pray/bin/board"), "utf8")
    assert.match(launcher, /^#!\/usr\/bin\/env bash/)
    assert.match(launcher, /exec node \.prompt-and-pray\/board\/server\.mjs/)
    const code = launcher.split("\n").filter((line) => !line.trim().startsWith("#")).join("\n")
    assert.ok(launcher.split("\n").length < 40, "the 344-line bash board is replaced by a launcher")
    assert.ok(!/--watch|--out/.test(code), "the removed flags are not offered")
  })

  await t.test("/board starts it in the background and reports the reusable URL", () => {
    const doc = readFileSync(path.join(REPO, ".opencode/commands/board.md"), "utf8")
    assert.match(doc, /bin\/board/)
    assert.match(doc, /background/i)
    assert.match(doc, /reus/i)
    assert.match(doc, /--check/)
    assert.ok(!/--watch|--out /.test(doc), "the command no longer documents removed flags")
  })

  await t.test("healthcheck fails without node", () => {
    const bare = makeBoardRepo()
    t.after(() => bare.remove())
    bare.addTool(".prompt-and-pray/bin/healthcheck")
    const result = runHealthcheck(bare, { env: { PATH: "/usr/bin:/bin" } })
    assert.equal(result.status, 1)
    assert.match(result.stdout, /FAIL\s+\[CMD-4\]\s+node is not installed/)
  })

  await t.test("healthcheck requires verify and checks the board and the metrics schema", () => {
    const healthy = makeHealthRepo()
    t.after(() => healthy.remove())
    const result = runHealthcheck(healthy)
    assert.match(result.stdout, /PASS\s+\[CMD-4\]\s+node v\d+/, "node is a checked tool")
    assert.match(result.stdout, /FAIL\s+\[CMD-4\]\s+\.prompt-and-pray\/bin\/verify missing/)
    assert.match(result.stdout, /PASS\s+\[FLOW-9\]\s+board --check passes/)
    assert.match(result.stdout, /PASS\s+\[FLOW-7\]\s+metrics --json emits schema 2/)
  })
})
