// `/migrate-to-v3` moves a project on the ai-workflow 2.x layout to prompt-and-pray 3.x: it refuses a
// dirty tree, removes the old starter files and AGENTS.md block, syncs 3.x and commits once on a
// migration branch. The real script runs from this checkout (`REPO`) against a fixture project, with
// the real `sync` and a local `file://` upstream: no network.
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { REPO, makeRepo } from "./lib/fixture.mjs"

const SCRIPT = path.join(REPO, ".prompt-and-pray/bin/migrate-to-v3")

// Identity for the commits the script makes itself; the fixture's own commits pass it per call.
const GIT_ENV = {
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.com",
}

function git(root, args) {
  return execFileSync("git", ["-C", root, "-c", "user.name=test", "-c", "user.email=test@example.com", ...args],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
}

// A 2.x project: the old starter block in AGENTS.md, the old .ai-workflow/ layout with its lock and
// manifest, the old plugin, and project-owned sentinels that must survive (§12, §13, the PRD).
function makeProject2x() {
  const repo = makeRepo()
  // makeRepo prepares a 3.x fixture (it copies task-event); a 2.x project has no .prompt-and-pray/.
  rmSync(repo.path(".prompt-and-pray"), { recursive: true, force: true })
  repo.write("AGENTS.md", [
    "# AGENTS.md",
    "",
    "<!-- ======================================================================================",
    "     AI-WORKFLOW:BEGIN · managed by the ai-workflow starter",
    "     DO NOT EDIT between the AI-WORKFLOW markers.",
    "     ====================================================================================== -->",
    "",
    "# The old rulebook",
    "",
    "Rules of the 2.x workflow.",
    "",
    "<!-- ======================================================================================",
    "     AI-WORKFLOW:END · everything below is project-specific",
    "     ====================================================================================== -->",
    "",
    "## 12. Stack & commands",
    "",
    "SENTINEL-STACK: the project stack.",
    "",
    "## 13. Project rules & lessons learned",
    "",
    "- L-001: SENTINEL-LESSON.",
    "",
  ].join("\n"))
  repo.write(".ai-workflow/lock", [
    "url=file:///old-ai-workflow",
    "ref=main",
    "commit=1111111111111111111111111111111111111111",
    "version=2.3.0",
  ].join("\n") + "\n")
  repo.write(".ai-workflow/manifest", "managed  .ai-workflow/*\n")
  repo.write(".opencode/plugins/ai-workflow.js", "// the 2.x plugin\nexport default () => {}\n")
  repo.write("docs/PRD.md", "SENTINEL-PRD: the product requirements.\n")
  repo.commit()
  return repo
}

// The upstream the project migrates to: a copy of this starter checkout as a git repository, with
// no .git of its own, no test suite (excluded from the manifest) and no node modules.
function makeUpstream(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), "prompt-and-pray-upstream-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  cpSync(REPO, root, {
    recursive: true,
    filter: (src) => !/(^|[\\/])(\.git|tests|node_modules)([\\/]|$)/.test(path.relative(REPO, src)),
  })
  git(root, ["init", "-q", "-b", "main"])
  git(root, ["add", "-A"])
  git(root, ["commit", "-qm", "upstream"])
  return root
}

function run(repo, args) {
  const result = spawnSync(SCRIPT, args, {
    cwd: repo.root,
    env: { ...process.env, ...GIT_ENV },
    encoding: "utf8",
    timeout: 60000,
  })
  return { status: result.status, stdout: `${result.stdout}${result.stderr}` }
}

test("[migrate-to-v3:AC-1] a 2.x project migrates to prompt-and-pray 3.x in one commit", async (t) => {
  const upstream = makeUpstream(t)
  const repo = makeProject2x()
  t.after(() => repo.remove())

  const before = git(repo.root, ["rev-parse", "HEAD"])
  const { status, stdout } = run(repo, ["--url", `file://${upstream}`, "--target", repo.root])

  assert.equal(status, 0, stdout)
  assert.equal(existsSync(repo.path(".ai-workflow")), false)
  assert.equal(existsSync(repo.path(".opencode/plugins/ai-workflow.js")), false)
  // The lock records the starter version the migration installed: the current 3.x release.
  const version = readFileSync(path.join(REPO, ".prompt-and-pray/VERSION"), "utf8").trim()
  assert.match(version, /^3\./)
  assert.ok(repo.read(".prompt-and-pray/lock").split("\n").includes(`version=${version}`))

  const agents = repo.read("AGENTS.md")
  assert.equal(agents.match(/PROMPT-AND-PRAY:BEGIN/g)?.length, 1)
  assert.doesNotMatch(agents, /AI-WORKFLOW/)
  assert.match(agents, /SENTINEL-STACK/)
  assert.match(agents, /SENTINEL-LESSON/)
  assert.equal(repo.read("docs/PRD.md"), "SENTINEL-PRD: the product requirements.\n")

  assert.match(git(repo.root, ["branch", "--show-current"]), /^chore\/prompt-and-pray-migrate-/)
  assert.equal(git(repo.root, ["rev-list", "--count", `${before}..HEAD`]), "1")
  assert.ok(git(repo.root, ["log", "-1", "--format=%s"]).startsWith(`chore(prompt-and-pray): migrate to v${version} `))
})

test("[migrate-to-v3:AC-2] a dirty tree is refused and left untouched", async (t) => {
  const repo = makeProject2x()
  t.after(() => repo.remove())
  repo.write("notes.txt", "uncommitted\n")

  const branch = git(repo.root, ["branch", "--show-current"])
  const head = git(repo.root, ["rev-parse", "HEAD"])
  const { status, stdout } = run(repo, ["--url", "file:///nonexistent", "--target", repo.root])

  assert.equal(status, 1)
  assert.match(stdout, /uncommitted changes/)
  assert.ok(existsSync(repo.path(".ai-workflow")), "the old layout is still there")
  assert.equal(git(repo.root, ["branch", "--show-current"]), branch)
  assert.equal(git(repo.root, ["rev-parse", "HEAD"]), head)
})

test("[migrate-to-v3:AC-3] an already migrated project is left alone", async (t) => {
  const repo = makeProject2x()
  t.after(() => repo.remove())
  repo.write(".prompt-and-pray/lock", "url=file:///somewhere\nref=main\ncommit=2222\nversion=3.0.0\n")
  repo.commit()

  const head = git(repo.root, ["rev-parse", "HEAD"])
  const { status, stdout } = run(repo, ["--target", repo.root])

  assert.equal(status, 0, stdout)
  assert.match(stdout, /already on prompt-and-pray/)
  assert.equal(git(repo.root, ["rev-parse", "HEAD"]), head)
})
