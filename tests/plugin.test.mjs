// AC-3: the plugin records a subagent return as a `subagent_run` event (FLOW-6), so the delivery lead
// no longer has to. Exercised through the plugin's own hook interface, with the real task-event script.
import assert from "node:assert/strict"
import path from "node:path"
import test from "node:test"
import { loadPlugin, makeRepo } from "./lib/fixture.mjs"

// Load the real plugin over a fixture and return the hooks it registered.
async function hooksFor(root) {
  const plugin = await loadPlugin(root)
  const hooks = {}
  const register = async (name, handler) => { hooks[name] = handler }
  await plugin.setup({
    location: { directory: root },
    command: { transform: async () => {} },
    tool: { hook: register },
    shell: { hook: register },
    session: { hook: register },
  })
  return hooks
}

// The execute.after hook of the real plugin over a fixture.
async function afterHook(root) {
  return (await hooksFor(root))["execute.after"]
}

// The plugin reads the wall clock with Date.now(), so the test drives both hooks from a fake one.
function fakeClock(t, start = 1_000_000) {
  const real = Date.now
  let now = start
  Date.now = () => now
  t.after(() => { Date.now = real })
  return (ms) => { now = ms }
}

const beforeCall = (agent, prompt) => ({ tool: "subagent", input: { agent, prompt } })

const subagentReturn = (agent, prompt, status = "completed") =>
  ({ tool: "subagent", input: { agent, prompt }, status, result: "done" })

const runLines = (log) => log.split("\n").filter((line) => line.includes(" subagent_run "))

test("[metrics-board:AC-3] the plugin records subagent_run when a subagent returns", async (t) => {
  await t.test("a prompt naming a task folder writes the run to that task", async (t) => {
    const repo = makeRepo()
    t.after(() => repo.remove())
    const task = repo.addTask({ slug: "demo", status: "implementing" })
    const after = await afterHook(repo.root)

    await after(subagentReturn("tech-lead", `Task folder: \`${task}\`. Round: 1.`))

    const lines = runLines(repo.events("demo"))
    assert.equal(lines.length, 1)
    assert.match(lines[0], /^\d+ \d{4}-\d{2}-\d{2}T[^ ]+ subagent_run role=tech-lead status=completed$/)
  })

  await t.test("an error return is recorded as status=error", async (t) => {
    const repo = makeRepo()
    t.after(() => repo.remove())
    const task = repo.addTask({ slug: "demo", status: "implementing" })
    const after = await afterHook(repo.root)

    await after(subagentReturn("software-engineer", `Task folder: ${task}`, "error"))

    assert.match(repo.events("demo"), /subagent_run role=software-engineer status=error$/m)
  })

  await t.test("without a task folder in the prompt, the only open task gets the line", async (t) => {
    const repo = makeRepo()
    t.after(() => repo.remove())
    repo.addTask({ slug: "done-one", status: "done", date: "2026-11-02" })
    repo.addTask({ slug: "open-one", status: "implementing" })
    const after = await afterHook(repo.root)

    await after(subagentReturn("principal-engineer", "Review the plan. Round 2."))

    assert.match(repo.events("open-one"), /subagent_run role=principal-engineer status=completed$/m)
    assert.equal(runLines(repo.events("done-one")).length, 0)
  })

  await t.test("with zero or several open tasks and no prompt path, nothing is recorded", async (t) => {
    const repo = makeRepo()
    t.after(() => repo.remove())
    const after = await afterHook(repo.root)

    await after(subagentReturn("tech-lead", "Review everything.")) // no task exists: nothing to write to

    repo.addTask({ slug: "first", status: "planning", date: "2026-11-03" })
    repo.addTask({ slug: "second", status: "implementing" })
    await after(subagentReturn("tech-lead", "Review everything."))

    assert.equal(runLines(repo.events("first")).length, 0)
    assert.equal(runLines(repo.events("second")).length, 0)
  })

  await t.test("an agent that is not a workflow role records nothing", async (t) => {
    const repo = makeRepo()
    t.after(() => repo.remove())
    const task = repo.addTask({ slug: "demo", status: "implementing" })
    const after = await afterHook(repo.root)

    await after(subagentReturn("explore", `Task folder: ${task}`))

    assert.equal(runLines(repo.events("demo")).length, 0)
  })

  await t.test("the task folder reaches task-event as an argument, not through a shell", async (t) => {
    const repo = makeRepo()
    t.after(() => repo.remove())
    const task = repo.addTask({ slug: "demo", status: "implementing" })
    repo.setTaskEvent("recording")
    const after = await afterHook(repo.root)

    await after(subagentReturn("tech-lead", `Task folder: \`${task}\``))

    assert.deepEqual(repo.read("argv.log").trim().split("\n"),
      [repo.path(task), "subagent_run", "role=tech-lead", "status=completed"])
  })

  await t.test("a failure to record never fails the tool call", async (t) => {
    const repo = makeRepo()
    t.after(() => repo.remove())
    const task = repo.addTask({ slug: "demo", status: "implementing" })
    repo.setTaskEvent("failing")
    const after = await afterHook(repo.root)

    await assert.doesNotReject(after(subagentReturn("tech-lead", `Task folder: \`${task}\``)))
  })

  await t.test("the path is resolved inside the repository, not from the working directory", async (t) => {
    const repo = makeRepo()
    t.after(() => repo.remove())
    const task = repo.addTask({ slug: "demo", status: "implementing" })
    const after = await afterHook(repo.root)

    await after(subagentReturn("tech-lead", `Task folder: \`${path.join(repo.root, task)}\``))

    assert.equal(runLines(repo.events("demo")).length, 1)
  })
})

// Seconds of each subagent_run line, in the order task-event appended them.
const secsOf = (log) => runLines(log).map((line) => line.match(/ secs=(\d+)$/)?.[1]).filter((s) => s !== undefined)

async function newRun(t) {
  const repo = makeRepo()
  t.after(() => repo.remove())
  const task = repo.addTask({ slug: "demo", status: "implementing" })
  const { "execute.before": before, "execute.after": after } = await hooksFor(repo.root)
  return { repo, task, before, after }
}

test("[agent-minutes:AC-1] a subagent run is recorded with its duration", async (t) => {
  await t.test("a call that returns 90 s later is recorded with secs=90", async (t) => {
    const { repo, task, before, after } = await newRun(t)
    const at = fakeClock(t)

    at(1_000_000)
    await before(beforeCall("software-engineer", `Task folder: \`${task}\`.`))
    at(1_090_000)
    await after(subagentReturn("software-engineer", `Task folder: \`${task}\`.`))

    assert.match(repo.events("demo"), /subagent_run role=software-engineer status=completed secs=90$/m)
  })

  await t.test("parallel calls with different prompts keep their own durations, whatever the return order", async (t) => {
    const { repo, before, after } = await newRun(t)
    const at = fakeClock(t)
    const first = "Task folder: docs/tasks/2026-12-10-demo. Round: 1."
    const second = "Task folder: docs/tasks/2026-12-10-demo. Round: 2."

    at(1_000_000)
    await before(beforeCall("tech-lead", first))
    at(1_010_000)
    await before(beforeCall("tech-lead", second))
    at(1_040_000)
    await after(subagentReturn("tech-lead", second)) // 30 s
    at(1_100_000)
    await after(subagentReturn("tech-lead", first)) // 100 s

    assert.deepEqual(secsOf(repo.events("demo")).sort(), ["100", "30"])
  })

  await t.test("parallel calls with identical agent and prompt sum to the real durations", async (t) => {
    const { repo, task, before, after } = await newRun(t)
    const at = fakeClock(t)
    const prompt = `Task folder: \`${task}\`. Round: 1.`

    at(1_000_000)
    await before(beforeCall("principal-engineer", prompt))
    at(1_010_000)
    await before(beforeCall("principal-engineer", prompt))
    at(1_020_000)
    await after(subagentReturn("principal-engineer", prompt)) // 20 s
    at(1_030_000)
    await after(subagentReturn("principal-engineer", prompt)) // 20 s

    const secs = secsOf(repo.events("demo"))
    assert.equal(secs.length, 2)
    assert.equal(secs.reduce((sum, s) => sum + Number(s), 0), 40)
  })

  await t.test("an error return keeps its duration", async (t) => {
    const { repo, task, before, after } = await newRun(t)
    const at = fakeClock(t)

    at(1_000_000)
    await before(beforeCall("technical-analyst", `Task folder: \`${task}\`.`))
    at(1_045_000)
    await after(subagentReturn("technical-analyst", `Task folder: \`${task}\`.`, "error"))

    assert.match(repo.events("demo"), /subagent_run role=technical-analyst status=error secs=45$/m)
  })

  await t.test("a clock that moves backwards clamps the duration to 0", async (t) => {
    const { repo, task, before, after } = await newRun(t)
    const at = fakeClock(t)

    at(5_000_000)
    await before(beforeCall("security-engineer", `Task folder: \`${task}\`.`))
    at(4_996_000)
    await after(subagentReturn("security-engineer", `Task folder: \`${task}\`.`))

    assert.match(repo.events("demo"), /subagent_run role=security-engineer status=completed secs=0$/m)
  })
})

test("[agent-minutes:AC-2] a missing start records the run without secs and never throws", async (t) => {
  await t.test("an after with no before writes the line without secs", async (t) => {
    const { repo, task, after } = await newRun(t)

    await assert.doesNotReject(after(subagentReturn("tech-lead", `Task folder: \`${task}\`.`)))

    assert.match(repo.events("demo"), /subagent_run role=tech-lead status=completed$/m)
    assert.equal(secsOf(repo.events("demo")).length, 0)
  })

  await t.test("a start older than 6 h is discarded", async (t) => {
    const { repo, task, before, after } = await newRun(t)
    const at = fakeClock(t)

    at(1_000_000)
    await before(beforeCall("tech-lead", `Task folder: \`${task}\`.`))
    at(1_000_000 + 6 * 60 * 60 * 1000 + 1_000)
    await after(subagentReturn("tech-lead", `Task folder: \`${task}\`.`))

    assert.match(repo.events("demo"), /subagent_run role=tech-lead status=completed$/m)
    assert.equal(secsOf(repo.events("demo")).length, 0)
  })
})
