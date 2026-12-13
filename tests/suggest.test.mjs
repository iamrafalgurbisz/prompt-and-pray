// Starter issue #25: `bin/suggest` checks the installed base before filing, and says in the issue
// what the gap was observed on. Driven through the tool's CLI over a fixture project; `gh` is faked
// at the system boundary (tests/lib/fake-gh.cjs).
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import { fakeGh, makeRepo } from "./lib/fixture.mjs"

const STARTER = "owner/starter"
const MANAGED = ".prompt-and-pray/bin/managed-tool"
const sha = (text) => createHash("sha256").update(text).digest("hex")

// A project with the starter installed at 3.0.0 and one starter-managed file listed in checksums.
function project({ checksums = true } = {}) {
  const repo = makeRepo()
  repo.addTool(".prompt-and-pray/bin/suggest")
  repo.write(".prompt-and-pray/lock", `url=https://github.com/${STARTER}\nversion=3.0.0\ncommit=8b6a0c8a33bd0000\n`)
  repo.write(".prompt-and-pray/VERSION", "3.0.0\n")
  repo.write(MANAGED, "original\n")
  if (checksums) repo.write(".prompt-and-pray/checksums", `${sha("original\n")}  ${MANAGED}\n`)
  repo.commit()
  return repo
}

function suggest(repo, gh, args, env = {}) {
  return spawnSync(repo.path(".prompt-and-pray/bin/suggest"), args, {
    cwd: repo.root,
    encoding: "utf8",
    input: "The problem, in general terms.\n",
    env: {
      ...process.env,
      PATH: [gh.dir, path.dirname(process.execPath), "/usr/bin", "/bin"].join(":"),
      GH_STATE: gh.state,
      ...env,
    },
  })
}

const seed = (gh, issues) => writeFileSync(path.join(gh.state, "issues.json"), JSON.stringify(issues))
const issue = (number, title, state) => ({ number, title, state, url: `https://github.com/${STARTER}/issues/${number}`, comments: [{ body: "first" }] })

function setup(t, options) {
  const repo = project(options)
  t.after(() => repo.remove())
  const gh = fakeGh(repo)
  mkdirSync(gh.state, { recursive: true })
  return { repo, gh }
}

test("[suggest-base:AC-1] the issue says what the gap was observed on", async (t) => {
  await t.test("installed and upstream versions, the commit, and unmodified starter files", (t) => {
    const { repo, gh } = setup(t)

    const result = suggest(repo, gh, ["A gap", "-"], { GH_UPSTREAM_VERSION: "3.0.0" })

    assert.equal(result.status, 0, result.stderr)
    const [filed] = gh.issues()
    assert.equal(filed.title, "A gap")
    assert.match(filed.comments[0].body, /^The problem, in general terms\.\n\n---\n/)
    assert.match(filed.comments[0].body,
      /prompt-and-pray 3\.0\.0 \(`8b6a0c8a33bd`\) · upstream 3\.0\.0 · starter-managed files unmodified · filed by/)
  })

  await t.test("locally edited starter files are named in the footer and do not stop filing", (t) => {
    const { repo, gh } = setup(t)
    repo.write(MANAGED, "edited in the project\n")

    const result = suggest(repo, gh, ["A gap", "-"], { GH_UPSTREAM_VERSION: "3.0.0" })

    assert.equal(result.status, 0, result.stderr)
    assert.match(gh.issues()[0].comments[0].body,
      /1 starter-managed file\(s\) edited or missing locally: `\.prompt-and-pray\/bin\/managed-tool`/)
  })

  await t.test("without checksums or an upstream answer the footer says so", (t) => {
    const { repo, gh } = setup(t, { checksums: false })

    const result = suggest(repo, gh, ["A gap", "-"])

    assert.equal(result.status, 0, result.stderr)
    assert.match(gh.issues()[0].comments[0].body,
      /upstream not checked · starter-managed files not verifiable \(no \.prompt-and-pray\/checksums\)/)
  })
})

test("[suggest-base:AC-2] a base behind upstream needs the user's confirmation", async (t) => {
  await t.test("behind: exit 4 with the reason, nothing filed", (t) => {
    const { repo, gh } = setup(t)

    const result = suggest(repo, gh, ["A gap", "-"], { GH_UPSTREAM_VERSION: "3.1.0" })

    assert.equal(result.status, 4)
    assert.match(result.stderr, /installed starter 3\.0\.0 is behind upstream 3\.1\.0/)
    assert.match(result.stderr, /\/workflow-update/)
    assert.deepEqual(gh.issues(), [])
  })

  await t.test("--file-anyway files it, with both versions in the footer", (t) => {
    const { repo, gh } = setup(t)

    const result = suggest(repo, gh, ["A gap", "-", "--file-anyway"], { GH_UPSTREAM_VERSION: "3.1.0" })

    assert.equal(result.status, 0, result.stderr)
    assert.match(gh.issues()[0].comments[0].body, /prompt-and-pray 3\.0\.0 .* · upstream 3\.1\.0 ·/)
  })

  await t.test("upstream older than or equal to the base does not stop it", (t) => {
    const { repo, gh } = setup(t)

    assert.equal(suggest(repo, gh, ["A gap", "-"], { GH_UPSTREAM_VERSION: "2.9.9" }).status, 0)
  })
})

test("[suggest-base:AC-3] earlier suggestions with the same title, open or closed", async (t) => {
  await t.test("an open one gets a comment instead of a duplicate", (t) => {
    const { repo, gh } = setup(t)
    seed(gh, [issue(7, "a GAP", "OPEN")])

    const result = suggest(repo, gh, ["A gap", "-"], { GH_UPSTREAM_VERSION: "3.0.0" })

    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /added to the existing suggestion .*\/issues\/7/)
    assert.equal(gh.issues().length, 1)
    assert.equal(gh.issues()[0].comments.length, 2)
  })

  await t.test("a closed one needs the user's confirmation, then a new issue is filed", (t) => {
    const { repo, gh } = setup(t)
    seed(gh, [issue(3, "A gap", "CLOSED")])

    const stopped = suggest(repo, gh, ["A gap", "-"], { GH_UPSTREAM_VERSION: "3.0.0" })
    assert.equal(stopped.status, 4)
    assert.match(stopped.stderr, /closed suggestion has the same title: .*\/issues\/3/)
    assert.equal(gh.issues().length, 1)

    const filed = suggest(repo, gh, ["A gap", "-", "--file-anyway"], { GH_UPSTREAM_VERSION: "3.0.0" })
    assert.equal(filed.status, 0, filed.stderr)
    assert.equal(gh.issues().length, 2)
  })
})
