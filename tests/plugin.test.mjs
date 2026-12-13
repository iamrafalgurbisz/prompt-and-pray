// AC-3: the plugin records a subagent return as a `subagent_run` event (FLOW-6), so the delivery lead
// no longer has to. Exercised through the plugin's own hook interface, with the real task-event script.
import assert from "node:assert/strict"
import path from "node:path"
import test from "node:test"
import { loadPlugin, makeRepo } from "./lib/fixture.mjs"

// Load the real plugin over a fixture and return the hooks it registered.
async function hooksFor(root, event) {
  const plugin = await loadPlugin(root)
  const hooks = {}
  const register = async (name, handler) => { hooks[name] = handler }
  await plugin.setup({
    location: { directory: root },
    command: { transform: async () => {} },
    tool: { hook: register },
    shell: { hook: register },
    session: { hook: register },
    ...(event ? { event } : {}),
  })
  return hooks
}

// The server's event stream (ctx.event). push() resolves once the plugin has handled the event and
// asks for the next one, so a test can assert right after it.
function fakeEvents() {
  const queue = []
  let wake = null
  let handled = null
  const types = []
  async function* stream() {
    for (;;) {
      while (!queue.length) {
        handled?.()
        handled = null
        await new Promise((resolve) => { wake = resolve })
      }
      yield queue.shift()
    }
  }
  return {
    types,
    subscribe(options) { types.push(...(options?.types ?? [])); return stream() },
    push(event) {
      return new Promise((resolve) => {
        handled = resolve
        queue.push(event)
        wake?.()
      })
    },
  }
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

// opencode runs subagents in the background (starter issue #29): the tool returns at once with the
// child's session ID, and the run ends later as a subagent job with its own start and end.
const backgroundReturn = (agent, prompt, child) => ({
  tool: "subagent",
  input: { agent, prompt },
  status: "completed",
  result: { content: [{ type: "text", text: `The subagent is working in the background (sessionID: ${child}).` }] },
})

const jobUpdate = ({ id = "job_1", child, agent, status = "completed", started = 1_000_000, completed, directory }) => ({
  type: "experimental.job.updated",
  ...(directory ? { location: { directory } } : {}),
  data: {
    info: {
      kind: "subagent", id, sessionID: "ses_parent", status, childSessionID: child, agent,
      description: "stage", time: completed === undefined ? { started } : { started, completed },
    },
  },
})

async function newBackgroundRun(t, { stream = true } = {}) {
  const repo = makeRepo()
  t.after(() => repo.remove())
  const task = repo.addTask({ slug: "demo", status: "implementing" })
  const events = stream ? fakeEvents() : undefined
  const { "execute.after": after } = await hooksFor(repo.root, events)
  return { repo, task, events, after }
}

test("[subagent-jobs:AC-1] a background subagent is recorded when its job ends, with the job's duration", async (t) => {
  await t.test("the launch records nothing; the finished job records the real seconds to the prompt's task", async (t) => {
    const { repo, task, events, after } = await newBackgroundRun(t)
    repo.addTask({ slug: "other", status: "planning", date: "2026-12-09" })

    await after(backgroundReturn("software-engineer", `Task folder: \`${task}\`.`, "ses_child1"))
    assert.equal(runLines(repo.events("demo")).length, 0)
    assert.deepEqual(events.types, ["experimental.job.updated"])

    await events.push(jobUpdate({ child: "ses_child1", agent: "software-engineer", status: "running" }))
    assert.equal(runLines(repo.events("demo")).length, 0)
    await events.push(jobUpdate({ child: "ses_child1", agent: "software-engineer", completed: 1_754_400 }))

    assert.match(repo.events("demo"), /subagent_run role=software-engineer status=completed secs=754$/m)
    assert.equal(runLines(repo.events("other")).length, 0)
  })

  await t.test("a failed or cancelled job is status=error and keeps its duration", async (t) => {
    const { repo, task, events, after } = await newBackgroundRun(t)

    await after(backgroundReturn("tech-lead", `Task folder: \`${task}\`.`, "ses_a"))
    await after(backgroundReturn("tech-lead", `Task folder: \`${task}\`. Round 2.`, "ses_b"))
    await events.push(jobUpdate({ id: "job_a", child: "ses_a", agent: "tech-lead", status: "error", completed: 1_030_000 }))
    await events.push(jobUpdate({ id: "job_b", child: "ses_b", agent: "tech-lead", status: "cancelled", completed: 1_012_000 }))

    assert.deepEqual(runLines(repo.events("demo")).map((line) => line.replace(/^.* subagent_run /, "")),
      ["role=tech-lead status=error secs=30", "role=tech-lead status=error secs=12"])
  })

  await t.test("a job's final update is recorded once; each later round of a continued subagent is its own run", async (t) => {
    const { repo, task, events, after } = await newBackgroundRun(t)

    await after(backgroundReturn("principal-engineer", `Task folder: \`${task}\`.`, "ses_pe"))
    await events.push(jobUpdate({ id: "job_1", child: "ses_pe", agent: "principal-engineer", completed: 1_060_000 }))
    await events.push(jobUpdate({ id: "job_1", child: "ses_pe", agent: "principal-engineer", completed: 1_060_000 }))
    await events.push(jobUpdate({ id: "job_2", child: "ses_pe", agent: "principal-engineer", started: 2_000_000, completed: 2_020_000 }))

    assert.deepEqual(secsOf(repo.events("demo")), ["60", "20"])
  })
})

test("[subagent-jobs:AC-2] a background run whose duration cannot be known is untimed, never secs=0", async (t) => {
  await t.test("without the event stream the launch is recorded without secs", async (t) => {
    const { repo, task, after } = await newBackgroundRun(t, { stream: false })

    await after(backgroundReturn("tech-lead", `Task folder: \`${task}\`.`, "ses_x"))

    assert.match(repo.events("demo"), /subagent_run role=tech-lead status=completed$/m)
    assert.equal(secsOf(repo.events("demo")).length, 0)
  })
})

test("[subagent-jobs:AC-3] a job whose launch was not seen is recorded only when it ran in this checkout", async (t) => {
  await t.test("a job from another directory is ignored; one from this checkout goes to the only open task", async (t) => {
    const { repo, events } = await newBackgroundRun(t)

    await events.push(jobUpdate({ id: "job_far", child: "ses_far", agent: "tech-lead", completed: 1_010_000, directory: "/elsewhere/project" }))
    await events.push(jobUpdate({ id: "job_sib", child: "ses_sib", agent: "tech-lead", completed: 1_010_000, directory: `${repo.root}--sibling` }))
    assert.equal(runLines(repo.events("demo")).length, 0)

    await events.push(jobUpdate({ id: "job_here", child: "ses_here", agent: "tech-lead", completed: 1_015_000, directory: repo.root }))
    assert.match(repo.events("demo"), /subagent_run role=tech-lead status=completed secs=15$/m)
  })

  await t.test("jobs of agents outside the workflow and non-subagent jobs record nothing", async (t) => {
    const { repo, events } = await newBackgroundRun(t)

    await events.push(jobUpdate({ child: "ses_e", agent: "explore", completed: 1_010_000, directory: repo.root }))
    const shell = jobUpdate({ id: "job_sh", child: "ses_s", agent: "tech-lead", completed: 1_010_000, directory: repo.root })
    shell.data.info.kind = "shell"
    await events.push(shell)

    assert.equal(runLines(repo.events("demo")).length, 0)
  })
})
