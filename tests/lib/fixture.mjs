// Fixture repos for the starter's own tests (node --test tests/). tests/ is outside the manifest, so it
// never ships. A fixture is a throwaway directory with the starter layout a tool under test reads, and a
// git repository where the tool needs one. Only system boundaries are faked (a fake `gh`, `opencode`).
import { execFileSync } from "node:child_process"
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

// The starter checkout the tests run from, so fixtures reuse the real tools.
export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

const TODAY = "2026-12-10"

function git(root, args) {
  return execFileSync("git", ["-C", root, "-c", "user.name=test", "-c", "user.email=test@example.com", ...args],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
}

export function makeRepo() {
  const root = mkdtempSync(path.join(os.tmpdir(), "prompt-and-pray-fixture-"))
  mkdirSync(path.join(root, "docs/tasks"), { recursive: true })
  git(root, ["init", "-q"])

  const repo = {
    root,
    path: (...parts) => path.join(root, ...parts),
    write(rel, content) {
      const file = path.join(root, rel)
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(file, content)
      return file
    },
    read(rel) {
      const file = path.join(root, rel)
      return existsSync(file) ? readFileSync(file, "utf8") : ""
    },
    // A synthetic task folder with the front matter the starter tools read.
    addTask({ slug, status = "research", type = "feat", tier = "standard", date = TODAY }) {
      const rel = `docs/tasks/${date}-${slug}`
      repo.write(`${rel}/task.md`, [
        "---",
        `slug: ${slug}`,
        `type: ${type}`,
        `tier: ${tier}`,
        `status: ${status}`,
        `branch: ${type}/${slug}`,
        `created: ${date}T10:00:00+0000`,
        "---",
        "",
        `# Task: ${slug}`,
        "",
      ].join("\n"))
      return rel
    },
    // The task-event script the plugin calls: the real one, one that only records its argv,
    // or one that fails (to prove a broken log never fails the tool call).
    setTaskEvent(kind) {
      const file = repo.write(".prompt-and-pray/bin/task-event", "")
      if (kind === "real") {
        copyFileSync(path.join(REPO, ".prompt-and-pray/bin/task-event"), file)
      } else if (kind === "recording") {
        writeFileSync(file, '#!/usr/bin/env bash\nprintf \'%s\\n\' "$@" > "$(dirname "$0")/../../argv.log"\n')
      } else if (kind === "failing") {
        writeFileSync(file, "#!/usr/bin/env bash\nexit 1\n")
      } else {
        throw new Error(`unknown task-event fixture: ${kind}`)
      }
      chmodSync(file, 0o755)
      return file
    },
    // Copy a real starter tool into the fixture, so the test exercises the shipped file.
    addTool(rel) {
      const file = path.join(root, rel)
      mkdirSync(path.dirname(file), { recursive: true })
      copyFileSync(path.join(REPO, rel), file)
      chmodSync(file, 0o755)
      return file
    },
    events(slug) {
      const dir = repo.path("docs/tasks", `${TODAY}-${slug}`)
      return existsSync(path.join(dir, "events.log")) ? readFileSync(path.join(dir, "events.log"), "utf8") : ""
    },
    commit(message = "fixture") {
      git(root, ["add", "-A"])
      git(root, ["commit", "-qm", message, "--allow-empty"])
    },
    remove() {
      rmSync(root, { recursive: true, force: true })
    },
  }

  repo.setTaskEvent("real")
  return repo
}

// A fake `gh` at the system boundary (tests/lib/fake-gh.cjs): it records every call and keeps the
// `metrics` issue of the fixture in a state directory the test can inspect.
export function fakeGh(repo, { name = "fakegh" } = {}) {
  const dir = repo.path(`${name}/bin`)
  const state = repo.path(`${name}/state`)
  mkdirSync(dir, { recursive: true })
  mkdirSync(state, { recursive: true })
  copyFileSync(path.join(REPO, "tests/lib/fake-gh.cjs"), path.join(dir, "gh"))
  chmodSync(path.join(dir, "gh"), 0o755)
  const readJson = (file, fallback) => {
    const full = path.join(state, file)
    return existsSync(full) ? JSON.parse(readFileSync(full, "utf8")) : fallback
  }
  return {
    dir,
    state,
    calls: () => (existsSync(path.join(state, "calls.log")) ? readFileSync(path.join(state, "calls.log"), "utf8") : ""),
    labels: () => readJson("labels.json", []),
    issues: () => readJson("issues.json", []),
  }
}

// The real plugin source, loaded for a fixture. The starter's plugin is ESM in a .js file (opencode
// loads it itself); plain `node` only treats .mjs as ESM without a package.json, so the test copies the
// untouched file next to its untouched guard module.
export async function loadPlugin(root) {
  const plugin = path.join(root, ".opencode/plugins/prompt-and-pray.mjs")
  mkdirSync(path.dirname(plugin), { recursive: true })
  copyFileSync(path.join(REPO, ".opencode/plugins/prompt-and-pray.js"), plugin)
  const guard = path.join(root, ".opencode/lib/guard.mjs")
  mkdirSync(path.dirname(guard), { recursive: true })
  copyFileSync(path.join(REPO, ".opencode/lib/guard.mjs"), guard)
  return (await import(pathToFileURL(plugin).href)).default
}
