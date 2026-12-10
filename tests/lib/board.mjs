// Helpers for the board tests: a fixture with the shipped board files, an isolated cache outside the
// repository, a running server, and raw HTTP requests (so the Host header and the method can vary).
// Only system boundaries are faked: a fake `gh` (tests/lib/fake-gh.cjs) and no `opencode` at all.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { REPO, makeRepo } from "./fixture.mjs"

const SYSTEM_DIRS = ["/usr/bin", "/bin", "/usr/local/bin"]

// Files the board needs in a fixture repository (the server is spawned from the fixture's own copy).
export const BOARD_TOOLS = [
  ".prompt-and-pray/bin/board",
  ".prompt-and-pray/bin/tasks",
  ".prompt-and-pray/bin/lib-tasks.sh",
  ".prompt-and-pray/bin/metrics",
  ".prompt-and-pray/lib/tasks.mjs",
  ".prompt-and-pray/lib/metrics.mjs",
  ".prompt-and-pray/lib/publish.mjs",
  ".prompt-and-pray/board/server.mjs",
  ".prompt-and-pray/board/public/index.html",
  ".prompt-and-pray/board/public/app.js",
  ".prompt-and-pray/board/public/style.css",
  ".prompt-and-pray/board/public/charts.js",
  ".prompt-and-pray/board/public/markdown.js",
]

// A fixture repository with the board tools, a fake `gh` and a cache directory outside the repo
// (the server's port file and the `gh` cache must never appear in `git status`).
export function makeBoardRepo() {
  const repo = makeRepo()
  for (const rel of BOARD_TOOLS) repo.addTool(rel)
  const cache = mkdtempSync(path.join(os.tmpdir(), "prompt-and-pray-board-"))
  const bin = path.join(cache, "bin")
  const state = path.join(cache, "gh")
  mkdirSync(bin, { recursive: true })
  mkdirSync(state, { recursive: true })
  copyFileSync(path.join(REPO, "tests/lib/fake-gh.cjs"), path.join(bin, "gh"))
  chmodSync(path.join(bin, "gh"), 0o755)
  const nodebin = path.join(cache, "nodebin")
  mkdirSync(nodebin, { recursive: true })
  symlinkSync(process.execPath, path.join(nodebin, "node"))
  repo.cache = cache
  const remove = repo.remove
  repo.remove = () => {
    try {
      rmSync(cache, { recursive: true, force: true })
    } finally {
      remove()
    }
  }
  return repo
}

export function boardEnv(repo, extra = {}) {
  return {
    ...process.env,
    HOME: path.join(repo.cache, "home"),
    XDG_CACHE_HOME: repo.cache,
    GH_STATE: path.join(repo.cache, "gh"),
    PATH: [path.join(repo.cache, "bin"), path.join(repo.cache, "nodebin"), ...SYSTEM_DIRS].join(":"),
    ...extra,
  }
}

export function git(root, args) {
  return execFileSync("git", ["-C", root, "-c", "user.name=test", "-c", "user.email=test@example.com", ...args],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
}

// Wait until a board process prints its URL, then hand back a handle (stop() kills what we started).
function waitForUrl(child, timeout) {
  let stdout = ""
  let stderr = ""
  child.stdout.setEncoding("utf8")
  child.stderr.setEncoding("utf8")
  child.stderr.on("data", (chunk) => { stderr += chunk })
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      settled = true
      child.kill("SIGKILL")
      reject(new Error(`board did not start in ${timeout} ms\nstdout: ${stdout}\nstderr: ${stderr}`))
    }, timeout)
    child.stdout.on("data", (chunk) => {
      stdout += chunk
      const match = stdout.match(/board: (http:\/\/127\.0\.0\.1:\d+)/)
      if (match && !settled) {
        settled = true
        clearTimeout(timer)
        resolve({
          url: match[1],
          port: Number(new URL(match[1]).port),
          child,
          stdout: () => stdout,
          stderr: () => stderr,
          stop: () => stopChild(child),
        })
      }
    })
    child.on("exit", (code) => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        reject(new Error(`board exited with ${code}\nstdout: ${stdout}\nstderr: ${stderr}`))
      }
    })
  })
}

// Start the fixture's server and resolve once it prints its URL.
export async function startBoard(repo, { args = [], env = {}, timeout = 15000 } = {}) {
  const child = spawn(process.execPath, [repo.path(".prompt-and-pray/board/server.mjs"), ...args], {
    cwd: repo.root,
    env: boardEnv(repo, env),
    stdio: ["ignore", "pipe", "pipe"],
  })
  return waitForUrl(child, timeout)
}

// Start the fixture's launcher (`bin/board`), as the user does, and resolve once it prints its URL.
export async function startLauncher(repo, { args = [], env = {}, timeout = 15000 } = {}) {
  const child = spawn(repo.path(".prompt-and-pray/bin/board"), args, {
    cwd: repo.root,
    env: boardEnv(repo, env),
    stdio: ["ignore", "pipe", "pipe"],
  })
  return waitForUrl(child, timeout)
}

// Run the server once (for reuse and error-path checks) and wait for it to exit.
export function runBoard(repo, { args = [], env = {} } = {}) {
  return spawnSync(process.execPath, [repo.path(".prompt-and-pray/board/server.mjs"), ...args], {
    cwd: repo.root,
    env: boardEnv(repo, env),
    encoding: "utf8",
    timeout: 20000,
  })
}

// Run the launcher once (AC-18): `bin/board` through bash, as the user runs it.
export function runLauncher(repo, { args = [], env = {} } = {}) {
  return spawnSync(repo.path(".prompt-and-pray/bin/board"), args, {
    cwd: repo.root,
    env: boardEnv(repo, env),
    encoding: "utf8",
    timeout: 20000,
  })
}

export function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(() => child.kill("SIGKILL"), 3000)
    child.once("exit", () => {
      clearTimeout(timer)
      resolve()
    })
    child.kill("SIGTERM")
  })
}

// A raw request: unlike fetch, it can set a foreign Host header and an unnormalized path.
export function request(port, { method = "GET", path: target = "/", headers = {} } = {}) {
  return new Promise((resolve, reject) => {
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

export async function json(port, target) {
  const response = await request(port, { path: target })
  return { ...response, body: response.body ? JSON.parse(response.body) : null }
}

export const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// A non-loopback IPv4 address, if this machine has one: the server must not answer on it.
export function nonLoopbackIPv4() {
  for (const info of Object.values(os.networkInterfaces()).flat()) {
    if (info && info.family === "IPv4" && !info.internal) return info.address
  }
  return null
}

// Poll until <check> returns a truthy value or the deadline passes; returns that value or null.
export async function poll(fn, deadlineMs) {
  const until = Date.now() + deadlineMs
  for (;;) {
    const value = await fn()
    if (value) return value
    if (Date.now() > until) return null
    await delay(200)
  }
}

// True when a file exists in the fixture's checkout.
export function exists(repo, rel) {
  return existsSync(repo.path(rel))
}
