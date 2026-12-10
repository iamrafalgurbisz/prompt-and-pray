// AC-3: the plugin records a subagent return as a `subagent_run` event (FLOW-6), so the delivery lead
// no longer has to. Exercised through the plugin's own hook interface, with the real task-event script.
import assert from "node:assert/strict"
import path from "node:path"
import test from "node:test"
import { loadPlugin, makeRepo } from "./lib/fixture.mjs"

// Load the real plugin over a fixture and return the execute.after hook it registered.
async function afterHook(root) {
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
  return hooks["execute.after"]
}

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
