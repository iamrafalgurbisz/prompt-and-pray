// AC-15: documents and their variants are listed by the board, read only through server-built ids,
// and rendered in the browser with the old renderer moved to an ES module that escapes raw HTML.
// The document API is integration (a running server); the renderer is unit (an exported function).
import assert from "node:assert/strict"
import path from "node:path"
import test from "node:test"
import { page, render } from "../.prompt-and-pray/board/public/markdown.js"
import { git, json, makeBoardRepo, request, startBoard } from "./lib/board.mjs"

const DOCS = {
  "docs/PRD.md": "# PRD\n\ncheckout prd\n",
  "docs/architecture.md": "# Architecture\n\ncheckout architecture\n",
  "docs/domain/glossary.md": "# Glossary\n\nterms\n",
  "docs/tasks/HISTORY.md": "# Task history\n\nnothing yet\n",
  "docs/decisions/0001-record-architecture-decisions.md": "# 0001. Record architecture decisions\n\n- adr\n",
  "docs/notes/other.md": "# Other notes\n\nmore\n",
  "README.md": "# Starter\n\nreadme\n",
  "AGENTS.md": "# Rules\n\nrules\n",
  ".prompt-and-pray/README.md": "# Workflow guide\n\nguide\n",
  ".prompt-and-pray/decisions/README.md": "# Decision index\n\nindex\n",
}

function docsRepo() {
  const repo = makeBoardRepo()
  for (const [rel, content] of Object.entries(DOCS)) repo.write(rel, content)
  repo.commit("documents")
  const main = git(repo.root, ["rev-parse", "--abbrev-ref", "HEAD"]).trim()

  // Changed in another worktree, plus a document that exists only on that branch.
  git(repo.root, ["switch", "-q", "-c", "feat/docs"])
  repo.write("docs/architecture.md", "# Architecture\n\nbranch architecture\n")
  repo.write("docs/notes/new.md", "# New notes\n\nonly on the branch\n")
  repo.commit("docs branch")
  git(repo.root, ["switch", "-q", main])
  const worktree = path.join(repo.root, "..", `${path.basename(repo.root)}-wt`)
  git(repo.root, ["worktree", "add", "-q", worktree, "feat/docs"])

  // Changed on a local branch that is not checked out anywhere.
  git(repo.root, ["switch", "-q", "-c", "feat/prd"])
  repo.write("docs/PRD.md", "# PRD\n\nbranch prd\n")
  repo.commit("prd branch")
  git(repo.root, ["switch", "-q", main])
  return {
    repo,
    main,
    worktree,
    cleanup: () => {
      try {
        git(repo.root, ["worktree", "remove", "--force", worktree])
      } catch {
        /* the fixture is removed next */
      }
      repo.remove()
    },
  }
}

test("[metrics-board:AC-15] documents and variants are listed and read through server-built ids", async (t) => {
  const { repo, cleanup } = docsRepo()
  t.after(cleanup)
  const board = await startBoard(repo)
  t.after(() => board.stop())
  const docs = (await json(board.port, "/api/board")).body.docs
  const byPath = Object.fromEntries(docs.map((doc) => [doc.path, doc]))

  await t.test("the same documents as today, with their groups and titles", () => {
    for (const doc of docs) {
      assert.deepEqual(Object.keys(doc).sort(), ["group", "id", "label", "path", "title", "variants"], doc.path)
      assert.match(doc.id, /^doc:/)
    }
    assert.equal(byPath["docs/PRD.md"].title, "PRD")
    assert.equal(byPath["docs/PRD.md"].group, "Project")
    assert.equal(byPath["docs/architecture.md"].title, "Architecture")
    assert.equal(byPath["docs/domain/glossary.md"].title, "Glossary")
    assert.equal(byPath["docs/tasks/HISTORY.md"].title, "Task history")
    assert.equal(byPath["docs/decisions/0001-record-architecture-decisions.md"].title, "0001. Record architecture decisions")
    assert.equal(byPath["docs/decisions/0001-record-architecture-decisions.md"].group, "Decisions")
    assert.equal(byPath["README.md"].group, "Repository")
    assert.equal(byPath[".prompt-and-pray/README.md"].title, "Workflow guide")
    assert.equal(byPath[".prompt-and-pray/decisions/README.md"].title, "Workflow decision index")
    assert.equal(byPath[".prompt-and-pray/decisions/README.md"].group, "Workflow")
    assert.ok(byPath["docs/notes/other.md"], "other docs under docs/ are listed")
    assert.equal(byPath["docs/tasks/HISTORY.md"].label, "")
  })

  await t.test("a version changed in a worktree or branch is listed as a variant and can be read", async () => {
    assert.deepEqual(byPath["docs/architecture.md"].variants.map((variant) => variant.label), ["feat/docs"])
    assert.deepEqual(byPath["docs/PRD.md"].variants.map((variant) => variant.label), ["feat/prd"])
    const architectureVariant = byPath["docs/architecture.md"].variants[0]
    const prdVariant = byPath["docs/PRD.md"].variants[0]
    assert.notEqual(architectureVariant.id, byPath["docs/architecture.md"].id)
    assert.notEqual(prdVariant.id, byPath["docs/PRD.md"].id)

    const checkout = await json(board.port, `/api/doc?id=${encodeURIComponent(byPath["docs/architecture.md"].id)}`)
    assert.equal(checkout.status, 200)
    assert.deepEqual(Object.keys(checkout.body).sort(), ["id", "markdown", "title"])
    assert.match(checkout.body.markdown, /checkout architecture/)
    const fromWorktree = await json(board.port, `/api/doc?id=${encodeURIComponent(architectureVariant.id)}`)
    assert.match(fromWorktree.body.markdown, /branch architecture/)
    const fromBranch = await json(board.port, `/api/doc?id=${encodeURIComponent(prdVariant.id)}`)
    assert.match(fromBranch.body.markdown, /branch prd/)
  })

  await t.test("a document that exists only on a branch is listed with that branch", async () => {
    const only = byPath["docs/notes/new.md"]
    assert.ok(only, "the branch-only document is listed")
    assert.equal(only.label, "feat/docs")
    assert.deepEqual(only.variants, [])
    const response = await json(board.port, `/api/doc?id=${encodeURIComponent(only.id)}`)
    assert.match(response.body.markdown, /only on the branch/)
  })

  await t.test("only ids built by the server can be read", async () => {
    for (const target of [
      "/api/doc",
      "/api/doc?id=",
      "/api/doc?id=docs/PRD.md",
      "/api/doc?id=doc:docs/PRD.md/../../etc/passwd",
      "/api/doc?path=docs/PRD.md",
      "/api/doc?id=doc:%2e%2e/%2e%2e/etc/passwd",
    ]) {
      assert.equal((await request(board.port, { path: target })).status, 404, target)
    }
  })
})

test("[metrics-board:AC-15] the moved renderer renders Markdown and escapes raw HTML", () => {
  assert.match(page("# Title"), /<h1 id="title">Title<\/h1>/)
  assert.match(page("# Title\n\nHello **world** and `code`."), /<strong>world<\/strong>/)
  assert.match(page("# Title\n\nHello **world** and `code`."), /<code>code<\/code>/)
  assert.match(render("- one\n- two"), /<ul><li>one<\/li><li>two<\/li><\/ul>/)
  assert.match(render("- [x] done\n- [ ] open"), /<li class="task"><input type="checkbox" disabled checked> done<\/li>/)
  assert.match(render("1. first\n2. second"), /<ol><li>first<\/li><li>second<\/li><\/ol>/)
  assert.match(render("| a | b |\n|---|---|\n| 1 | 2 |"), /<table><thead><tr><th>a<\/th><th>b<\/th><\/tr><\/thead>/)
  assert.match(render("```\n<script>x</script>\n```"), /<pre><code>&lt;script&gt;x&lt;\/script&gt;<\/code><\/pre>/)
  assert.match(render("> quoted"), /<blockquote><p>quoted<\/p><\/blockquote>/)
  assert.match(render("---"), /<hr>/)
})

test("[metrics-board:AC-15] links keep their targets, relative links between documents included", () => {
  assert.match(render("[Plan](../plan.md)"), /<a href="\.\.\/plan\.md">Plan<\/a>/)
  assert.match(render("[Board](/api/board)"), /<a href="\/api\/board">Board<\/a>/)
  assert.match(render("[Site](https://example.com/x)"), /href="https:\/\/example\.com\/x"/)
  assert.match(render("[Bad](javascript:alert(1))"), /href="#"/)
  // A leading control character must not hide a scheme (security review 2).
  for (const href of ["\u0001javascript:alert(1)", "\u001bjavascript:alert(1)", "\u007fjavascript:alert(1)"]) {
    assert.match(render(`[Bad](${href})`), /href="#"/, `hidden scheme: ${JSON.stringify(href)}`)
  }
  // A control character anywhere in the target is neutralised too.
  assert.match(render("[Bad](https://example.com/x\u0001y)"), /href="#"/)
})

test("[metrics-board:AC-15] raw HTML in a document is shown as text, never rendered", () => {
  const html = render("# Hi\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n<b>bold</b>")
  assert.ok(!html.includes("<script"), html)
  assert.ok(!html.includes("<img"), html)
  assert.ok(!html.includes("<b>"), html)
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/)
  assert.match(html, /&lt;b&gt;bold&lt;\/b&gt;/)
})

test("[metrics-board:AC-15] front matter becomes a compact definition list", () => {
  const html = page("---\nslug: alpha\nstatus: done   # comment\nempty:\n---\n\n# Task: alpha\n")
  assert.match(html, /<dl class="fm">/)
  assert.match(html, /<dt>slug<\/dt><dd>alpha<\/dd>/)
  assert.match(html, /<dt>status<\/dt><dd>done<\/dd>/)
  assert.ok(!html.includes("<dt>empty</dt>"))
  assert.match(html, /<h1 id="task-alpha">Task: alpha<\/h1>/)
})
