// AC-16: the Metrics view's charts are hand-written SVG produced by pure functions (no library, no
// DOM), an empty document still yields well-formed SVG, and /api/metrics validates its range.
// Charts are unit-tested; the range selector and the layout are verified manually (plan exception).
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import * as charts from "../.prompt-and-pray/board/public/charts.js"
import {
  blockedChart, flowChart, minutesChart, ratesChart, redChart, reviewChart, rolesChart, stageChart, verifyChart,
} from "../.prompt-and-pray/board/public/charts.js"
import { json, makeBoardRepo, startBoard } from "./lib/board.mjs"
import { REPO } from "./lib/fixture.mjs"

const CHARTS = { blockedChart, flowChart, minutesChart, ratesChart, redChart, reviewChart, rolesChart, stageChart, verifyChart }

// A balanced tag stack: the output must be well-formed XML-ish SVG, with no unresolved numbers.
function assertWellFormed(svg, name) {
  assert.match(svg, /^<svg[\s>]/, `${name} must start with <svg`)
  assert.match(svg, /<\/svg>$/, `${name} must end with </svg>`)
  assert.ok(!/NaN|undefined|Infinity/.test(svg), `${name} must not leak NaN/undefined/Infinity: ${svg}`)
  assert.ok(!/<script/i.test(svg), `${name} must not contain a script tag`)
  const stack = []
  for (const match of svg.matchAll(/<(\/?)([A-Za-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g)) {
    const [, closing, tag, , selfClosing] = match
    if (selfClosing) continue
    if (closing) {
      assert.equal(stack.pop(), tag, `${name}: unbalanced </${tag}>`)
    } else {
      stack.push(tag)
    }
  }
  assert.deepEqual(stack, [], `${name}: unclosed tags ${stack.join(",")}`)
}

function fixtureDoc() {
  return {
    schema: 2,
    generated_at: "2026-12-10T10:00:00.000Z",
    range: { since: null, until: null },
    gh: true,
    summary: {
      tasks: 3,
      merged: 1,
      tiers: { small: 1, standard: 2 },
      flow_median_s: { lead: 4000, plan: 600, approval_wait: 1200, build: 20000, pr_to_merge: null },
      stage_total_s: { planning: 900, implementing: 7000 },
      blocked: { count: 1, total_s: 900, waiting_count: 1, waiting_total_s: 300 },
      rates: {
        plan_first_pass: { n: 2, of: 3 }, no_block: { n: 1, of: 3 }, verify_first_pass: { n: 2, of: 3 },
        review_first_pass: { n: 1, of: 3 }, pr_no_changes: { n: 1, of: 2 },
      },
      escaped: { fix_tasks: 0, reverts: 0, blocker_major: 1 },
      roles: {
        "tech-lead": { runs: 4, failed: 1, secs: 480, untimed: 1 },
        "<script>": { runs: 1, failed: 0, secs: 60, untimed: 0 },
      },
      red: { acs: 12, reds: 10, re_reds: 2, no_red: 1 },
      verification: { runs: 3, failures_by_script: { lint: 2, test: 1 } },
      review: { rounds: 2, findings_by_category: { correctness: 3, style: 1 }, blocker_major_by_category: { correctness: 1 } },
    },
    tasks: [
      { slug: "alpha", created: "2026-11-20", stage_s: { planning: 600, implementing: 5000 }, blocked: [{ kind: "blocked", at: 0, secs: 900, reason: "waiting" }], merged: true },
      { slug: "beta", created: "2026-11-25", stage_s: { planning: 300, implementing: 2000 }, blocked: [], merged: false },
      { slug: "gamma", created: "2026-12-02", stage_s: { planning: 100 }, blocked: [], merged: false },
    ],
    series: [
      { week: "2026-W47", tasks: 1, merged: 1, lead_median_s: 3000, pr_no_changes: { n: 1, of: 1 }, verify_first_pass: { n: 1, of: 1 } },
      { week: "2026-W48", tasks: 2, merged: 0, lead_median_s: 4000, pr_no_changes: { n: 0, of: 1 }, verify_first_pass: { n: 1, of: 2 } },
    ],
    warnings: [],
  }
}

function emptyDoc() {
  return {
    schema: 2, generated_at: "2026-12-10T10:00:00.000Z", range: { since: "2026-01-01", until: "2026-01-31" }, gh: false,
    summary: {
      tasks: 0, merged: 0, tiers: { small: 0, standard: 0 },
      flow_median_s: { lead: null, plan: null, approval_wait: null, build: null, pr_to_merge: null },
      stage_total_s: {}, blocked: { count: 0, total_s: 0, waiting_count: 0, waiting_total_s: 0 },
      rates: {
        plan_first_pass: { n: 0, of: 0 }, no_block: { n: 0, of: 0 }, verify_first_pass: { n: 0, of: 0 },
        review_first_pass: { n: 0, of: 0 }, pr_no_changes: { n: 0, of: 0 },
      },
      escaped: { fix_tasks: 0, reverts: 0, blocker_major: 0 }, roles: {}, red: { acs: 0, reds: 0, re_reds: 0, no_red: 0 },
      verification: { runs: 0, failures_by_script: {} }, review: { rounds: 0, findings_by_category: {}, blocker_major_by_category: {} },
    },
    tasks: [], series: [], warnings: [],
  }
}

test("[metrics-board:AC-16] every chart is a well-formed SVG for a fixture document", () => {
  const doc = fixtureDoc()
  for (const [name, chart] of Object.entries(CHARTS)) {
    const svg = chart(doc)
    assertWellFormed(svg, name)
    assert.match(svg, /<(rect|polyline|circle|text)/, `${name} must draw something`)
  }
  assert.match(stageChart(doc), /2026-W47/, "stage time is bucketed per ISO week")
  assert.match(stageChart(doc), /2026-W48/)
  assert.match(rolesChart(doc), /&lt;script&gt;/, "labels are escaped")
  assert.ok(!rolesChart(doc).includes("<script>"), "no raw HTML from role names")
  assert.match(reviewChart(doc), /correctness/)
  assert.match(verifyChart(doc), /lint/)
  assert.match(redChart(doc), /ACs/)
  assert.match(minutesChart(doc), /tech-lead/)
  assert.match(flowChart(doc), /build/i)
})

test("[metrics-board:AC-16] an empty document still yields well-formed SVG", () => {
  const doc = emptyDoc()
  for (const [name, chart] of Object.entries(CHARTS)) {
    assertWellFormed(chart(doc), name)
  }
})

test("[metrics-board:AC-16] /api/metrics validates the range and returns the C-1 document", async (t) => {
  const repo = makeBoardRepo()
  t.after(() => repo.remove())
  repo.addTask({ slug: "one", status: "done", date: "2026-12-01" })
  repo.commit()
  const board = await startBoard(repo)
  t.after(() => board.stop())

  for (const query of ["?since=2026-2-1", "?since=abc", "?until=10-10-2026", "?since="]) {
    const response = await json(board.port, `/api/metrics${query}`)
    assert.equal(response.status, 400, query)
    assert.ok(response.body.error)
  }
  const valid = await json(board.port, "/api/metrics?since=2026-12-01&until=2026-12-10")
  assert.equal(valid.status, 200)
  assert.equal(valid.body.schema, 2)
  assert.deepEqual(valid.body.range, { since: "2026-12-01", until: "2026-12-10" })
  const all = await json(board.port, "/api/metrics")
  assert.equal(all.status, 200)
  assert.deepEqual(all.body.range, { since: null, until: null })
})

// AC-6: the metrics view measures agent minutes per role; cost is gone from the board.
test("[agent-minutes:AC-6] board renders agent minutes per role", () => {
  const doc = fixtureDoc()
  const svg = minutesChart(doc)
  assertWellFormed(svg, "minutesChart")
  assert.match(svg, /aria-label="agent minutes per role"/)
  // One bar per role: the minutes as the value, runs and untimed runs in the text.
  assert.match(svg, /8 min · 4 runs · 1 untimed/)
  assert.match(svg, /1 min · 1 runs/)
  assert.match(svg, /&lt;script&gt;/, "role names are escaped")
  // The subagent-runs chart stays, and no cost chart or cost block is left in the app.
  assert.match(rolesChart(doc), /4 runs · 1 failed/)
  assert.ok(!("costChart" in charts), "costChart is removed")
  const app = readFileSync(path.join(REPO, ".prompt-and-pray/board/public/app.js"), "utf8")
  assert.match(app, /minutesChart/)
  assert.match(app, /Agent minutes per role/)
  assert.doesNotMatch(app, /costChart|costBlock|doc\.cost/)
  // An empty period and a period with only untimed runs say so instead of drawing zero bars.
  assert.match(minutesChart(emptyDoc()), /no agent minutes in this period/i)
  const untimed = fixtureDoc()
  untimed.summary.roles = { "tech-lead": { runs: 2, failed: 0, secs: 0, untimed: 2 } }
  assert.match(minutesChart(untimed), /no timed runs in this period/i)
})
