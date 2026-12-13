// prompt-and-pray plugin: enforces the rules that carry a ⚙ tag in AGENTS.md.
//   guards         shell and file tools (SAFE-1, SAFE-4, GIT-1, GIT-4, GIT-5, FLOW-6, TEST-4)
//   gates          /task and /resume are refused as you type them (FLOW-2, FLOW-10); the same
//                  checks run again when a task is created or changes status; implementing
//                  needs a recorded approval of the latest plan (AUTO-1)
//   format         scripts/format after an edit (CMD-1)
//   events         one subagent_run event, with the run's duration when it is known, when a
//                  workflow subagent finishes; a background subagent is timed by its job (FLOW-6)
//   toolchain      PATH for non-interactive shells (CMD-5)
//   session        workflow context for the delivery lead (ROLE-1)
import { execFile, execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { checkFile, checkShell, patchPaths } from "../lib/guard.mjs"

const SUBAGENTS = new Set(["technical-analyst", "solution-architect", "principal-engineer",
  "software-engineer", "tech-lead", "security-engineer"])

function run(file, args, cwd, timeout = 30_000) {
  return new Promise((resolve) => {
    execFile(file, args, { cwd, timeout, encoding: "utf8" }, (error, stdout, stderr) =>
      resolve({ ok: !error, output: `${stdout}${stderr}`.trim() }))
  })
}

function block(reason, target) {
  throw new Error(`BLOCKED by prompt-and-pray: ${reason}${target ? ` (${target})` : ""}. ` +
    "Rule: AGENTS.md. Do not try to bypass this; change the approach or report to the user.")
}

async function checkGates(command, root) {
  const bin = path.join(root, ".prompt-and-pray/bin")

  if (/\.prompt-and-pray\/bin\/new-task\b/.test(command)) await requireReady(root)

  const status = command.match(/\.prompt-and-pray\/bin\/task-status\s+(\S+)\s+["']?(planning|implementing)\b/)
  if (status) {
    const target = status[1].replace(/^["']|["']$/g, "")
    // Fail closed: a gate that cannot tell which task this is must not let it through.
    if (target.includes("$")) block("task-status: write the task folder or slug literally, not as a variable")
    if (status[2] === "implementing") requireApproval(target, root)
    const stage = status[2] === "planning" ? "plan" : "implement"
    const r = await run(path.join(bin, "deps"), [target, "--stage", stage], root, 60_000)
    if (!r.ok) block(`FLOW-10: the task's dependencies are not satisfied; set status waiting instead.\n${r.output}`)
  }
}

// The user's approval (AUTO-1) must be recorded, and be newer than the last plan presented to them.
function requireApproval(target, root) {
  const direct = path.resolve(root, target)
  const dir = existsSync(path.join(direct, "task.md"))
    ? direct
    : tasks(root).find((t) => t.slug === target)?.dir
  if (!dir) block(`AUTO-1: no task found for '${target}'`)
  const log = path.join(dir, "events.log")
  const events = existsSync(log) ? readFileSync(log, "utf8").split("\n") : []
  const last = (name) => events.findLastIndex((line) => line.split(/\s+/).includes(name))
  if (last("approved") === -1 || last("approved") < last("plan_ready"))
    block("AUTO-1: the user has not approved this plan. Present checkpoint 1 and wait; record `approved` only after they approve")
}

// Front-matter value in a task.md (first word, without the trailing comment).
const field = (text, name) => text.match(new RegExp(`^${name}:[ \\t]*([^\\s#]+)`, "m"))?.[1] ?? ""

function tasks(root) {
  const dir = path.join(root, "docs/tasks")
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .map((name) => path.join(dir, name))
    .filter((task) => existsSync(path.join(task, "task.md")))
    .map((task) => {
      const text = readFileSync(path.join(task, "task.md"), "utf8")
      return { dir: task, slug: field(text, "slug"), status: field(text, "status"), branch: field(text, "branch") }
    })
}

const currentBranch = async (root) => (await run("git", ["rev-parse", "--abbrev-ref", "HEAD"], root)).output

// A subagent return is attributed to the task folder its prompt names (A-9), then to the only task of
// the checkout that is not done. Only an existing task qualifies; a miss undercounts, never errors.
const TASK_PATH = /docs\/tasks\/(\d{4}-\d{2}-\d{2}-[A-Za-z0-9._-]+)/g

function taskFromPrompt(prompt, root) {
  for (const [, name] of String(prompt ?? "").matchAll(TASK_PATH)) {
    const dir = path.join(root, "docs/tasks", name)
    if (existsSync(path.join(dir, "task.md"))) return dir
  }
  return null
}

function onlyOpenTask(root) {
  const open = tasks(root).filter((task) => task.status !== "done")
  return open.length === 1 ? open[0].dir : null
}

// A subagent call and its return share only tool, input and status (no call id or duration), so a
// run is paired by agent + prompt, first in first out. Concurrent calls with identical agent and
// prompt may swap their starts, which cannot change any per-role sum; a start never paired (the
// hook did not fire, the plugin restarted, the call was aborted) becomes an untimed run.
const STALE_RUN_MS = 6 * 60 * 60 * 1000

// The key is a SHA-256 of agent + NUL + prompt, not the prompt itself: a Map key outlives the run,
// and prompt text should not stay in memory for it (SEC-1). Pairing is unchanged.
const startKey = (input) =>
  SUBAGENTS.has(input?.agent)
    ? createHash("sha256").update(`${input.agent}\0${input.prompt ?? ""}`).digest("hex")
    : null

function purgeStarts(starts, now) {
  const oldest = now - STALE_RUN_MS
  for (const [key, list] of starts) {
    const fresh = list.filter((startedAt) => startedAt > oldest)
    if (fresh.length) starts.set(key, fresh)
    else starts.delete(key)
  }
}

function takeStart(starts, input) {
  const key = startKey(input)
  const list = key && starts.get(key)
  if (!list?.length) return undefined
  const startedAt = list.shift()
  if (!list.length) starts.delete(key)
  return startedAt
}

async function writeRun(root, dir, agent, status, secs) {
  if (!SUBAGENTS.has(agent)) return
  const script = path.join(root, ".prompt-and-pray/bin/task-event")
  dir ??= onlyOpenTask(root)
  if (!dir || !existsSync(script)) return
  const note = [`role=${agent}`, `status=${status === "completed" ? "completed" : "error"}`]
  if (secs !== undefined) note.push(`secs=${secs}`)
  await run(script, [dir, "subagent_run", ...note], root)
}

const recordSubagentRun = (event, root, secs) =>
  writeRun(root, taskFromPrompt(event.input?.prompt, root), event.input?.agent, event.status, secs)

// opencode runs subagents in the background: the `subagent` tool returns at once with the child's
// session ID, and the run ends later as a subagent job (experimental.job.updated) carrying its own
// start and end. Timing the tool call would record ~0 s for every run (starter issue #29), so a
// background call is recorded from its job instead. Without the event stream the duration is
// unknown, and the run is recorded without secs (untimed), never as 0.
const childSession = (result) => /\bses_[A-Za-z0-9]+/.exec(JSON.stringify(result ?? ""))?.[0]
const JOB_DONE = new Set(["completed", "error", "cancelled"])

function purgeOld(map, now) {
  for (const [key, value] of map) if (value.at <= now - STALE_RUN_MS) map.delete(key)
}

// A finished subagent job → one subagent_run with the job's own duration. A job of a child launched
// from this checkout goes to the task its prompt named; a job whose launch the plugin did not see (it
// restarted) is recorded only when it ran in this checkout, like any run without a task path.
async function recordJob(event, root, children, seenJobs) {
  const job = event?.data?.info
  if (job?.kind !== "subagent" || !JOB_DONE.has(job.status)) return
  if (typeof job.time?.started !== "number" || typeof job.time?.completed !== "number") return
  if (seenJobs.has(job.id)) return
  const child = children.get(job.childSessionID)
  if (!child) {
    const loc = event.location?.directory
    if (!loc || !(loc === root || loc.startsWith(`${root}/`))) return
  }
  const now = Date.now()
  seenJobs.set(job.id, { at: now })
  if (child) child.at = now // a continued subagent reports each later round as another job
  const secs = Math.max(0, Math.round((job.time.completed - job.time.started) / 1000))
  await writeRun(root, child?.dir ?? null, child?.agent ?? job.agent, job.status, secs)
}

// Checks that run when the user types the command, before anything reaches a model.
// A gate throws to refuse the command, or returns a note for the delivery lead.
const GATES = {
  async task(args, root) {
    const bin = path.join(root, ".prompt-and-pray/bin")
    await requireReady(root)
    if (/^B-\d+$/.test(args)) {
      const r = await run(path.join(bin, "deps"), [args, "--stage", "plan", "--no-fetch"], root)
      if (!r.ok) block(`FLOW-10: ${args} depends on work that has no approved plan yet.\n${r.output}`)
    }
    const branch = await currentBranch(root)
    const busy = !["main", "master"].includes(branch) && tasks(root).find((t) => t.branch === branch && t.status !== "done")
    return busy
      ? `NOTE (GIT-2): this folder is busy with task '${busy.slug}' (status: ${busy.status}) on branch ${branch}. Run the new task in its own worktree (/task Stage 0, step 3).`
      : ""
  },

  async resume(args, root) {
    const branch = await currentBranch(root)
    for (const t of tasks(root)) {
      if (t.status !== "waiting" || !(args ? t.slug === args : t.branch === branch)) continue
      const r = await run(path.join(root, ".prompt-and-pray/bin/deps"), [t.dir], root, 60_000)
      if (!r.ok) block(`FLOW-10: task '${t.slug}' is still waiting.\n${r.output}`)
    }
    return ""
  },
}

async function requireReady(root) {
  if (existsSync(path.join(root, ".prompt-and-pray/IS_UPSTREAM")))
    block("FLOW-2: this is the prompt-and-pray starter repository; /task is for projects that use the starter")
  const r = await run(path.join(root, ".prompt-and-pray/bin/preflight"), [], root)
  if (!r.ok) block(`FLOW-2: /task needs a complete PRD and a configured stack. Run /bootstrap first.\n${r.output}`)
}

// /task and /resume are registered here instead of in .opencode/commands/, so their gate can refuse them.
async function registerGatedCommands(ctx, root) {
  const procedures = Object.keys(GATES)
    .map((name) => ({ name, file: path.join(root, `.opencode/procedures/${name}.md`) }))
    .filter(({ file }) => existsSync(file))
    .map(({ name, file }) => {
      const [, meta, template] = readFileSync(file, "utf8").match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/)
      return { name, template, description: meta.match(/^description: "(.*)"$/m)?.[1] }
    })

  await ctx.command.transform((editor) => {
    for (const { name, template, description } of procedures) {
      editor.add({
        name,
        description,
        async execute({ sessionID, prompt, delivery }) {
          const args = (prompt.text ?? "").trim()
          const note = await GATES[name](args, root)
          await ctx.session.switchAgent({ sessionID, agent: "delivery-lead" })
          const lead = await ctx.agent.get({ agentID: "delivery-lead" })
          if (lead.data?.model) await ctx.session.switchModel({ sessionID, model: lead.data.model })
          const text = template.replaceAll("$ARGUMENTS", () => args)
          await ctx.session.prompt({ ...prompt, sessionID, delivery, text: note ? `${text}\n\n${note}` : text })
        },
      })
    }
  })
}

function toolchainPath(root) {
  if (!existsSync(path.join(root, "scripts/lib/toolchain.sh"))) return null
  try {
    return execFileSync("bash", ["-c", '. scripts/lib/toolchain.sh >/dev/null 2>&1; printf %s "$PATH"'],
      { cwd: root, encoding: "utf8", timeout: 15_000 }) || null
  } catch {
    return null
  }
}

export default {
  id: "prompt-and-pray",
  async setup(ctx) {
    const directory = ctx.location.directory
    let root = directory
    try {
      root = execFileSync("git", ["-C", directory, "rev-parse", "--show-toplevel"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()
    } catch {
      // not a git repository yet
    }
    const PATH = toolchainPath(root)
    const contexts = new Map()
    const starts = new Map() // sha256("agent\0prompt") -> [Date.now()…] of subagent calls still running
    const children = new Map() // child session ID -> {agent, dir, at} of background subagents launched here
    const seenJobs = new Map() // job ID -> {at}: a job's final update is recorded once
    const jobs = new AbortController()
    let jobStream = false

    if (typeof ctx.event?.subscribe === "function") {
      jobStream = true
      void (async () => {
        try {
          const stream = ctx.event.subscribe({ types: ["experimental.job.updated"], signal: jobs.signal })
          for await (const event of stream) {
            // A missed or broken job event is an undercount, never an error.
            try { await recordJob(event, root, children, seenJobs) } catch {}
          }
        } catch {}
        jobStream = false
      })()
    }

    await registerGatedCommands(ctx, root)

    await ctx.tool.hook("execute.before", async (event) => {
      const input = event.input ?? {}

      if (event.tool === "subagent") {
        // Timing only: a missed start costs an untimed run in metrics, never the call (AC-2).
        const now = Date.now()
        purgeStarts(starts, now)
        const key = startKey(input)
        if (key) starts.set(key, [...(starts.get(key) ?? []), now])
        return
      }

      if (event.tool === "shell") {
        // Fail closed: a guard that cannot see the command must not let it through.
        if (typeof input.command !== "string") block("cannot read the shell command")
        const cwd = path.resolve(directory, input.workdir ?? ".")
        const reason = checkShell(input.command, { cwd, root })
        if (reason) block(reason)
        await checkGates(input.command, root)
        return
      }

      if (["read", "edit", "write", "grep", "glob"].includes(event.tool)) {
        if (typeof input.path !== "string") {
          if (event.tool === "grep" || event.tool === "glob") return
          block("cannot read the file path")
        }
        const mode = event.tool === "edit" || event.tool === "write" ? "edit" : "read"
        const reason = checkFile(path.resolve(directory, input.path), mode, { root })
        if (reason) block(reason, input.path)
        return
      }

      if (event.tool === "patch") {
        if (typeof input.patchText !== "string") block("cannot read the patch")
        for (const file of patchPaths(input.patchText)) {
          const reason = checkFile(path.resolve(directory, file), "edit", { root })
          if (reason) block(reason, file)
        }
      }
    })

    await ctx.tool.hook("execute.after", async (event) => {
      if (event.tool === "subagent") {
        // Never blocks or fails the tool call: a missed event is an undercount, not an error.
        try {
          const now = Date.now()
          purgeStarts(starts, now)
          purgeOld(children, now)
          purgeOld(seenJobs, now)
          const startedAt = takeStart(starts, event.input)
          const child = event.status === "completed" ? childSession(event.result) : undefined
          if (child && SUBAGENTS.has(event.input?.agent)) {
            // Launched in the background: the run has only started (#29).
            if (!jobStream) return await recordSubagentRun(event, root, undefined)
            children.set(child, {
              agent: event.input.agent,
              dir: taskFromPrompt(event.input?.prompt, root),
              at: now,
            })
            return
          }
          const secs = startedAt === undefined
            ? undefined
            : Math.max(0, Math.round((now - startedAt) / 1000))
          await recordSubagentRun(event, root, secs)
        } catch {}
        return
      }

      if (event.status !== "completed" || !["edit", "write", "patch"].includes(event.tool)) return
      const format = path.join(root, "scripts/format")
      // A no-op until /bootstrap configures it. Never blocks; problems surface in scripts/check.
      if (!existsSync(format) || readFileSync(format, "utf8").includes("NOT_CONFIGURED")) return
      const files = event.tool === "patch" ? patchPaths(event.input?.patchText ?? "") : [event.input?.path]
      for (const file of files) {
        if (!file) continue
        const absolute = path.resolve(directory, file)
        if (absolute.startsWith(`${root}/`) && existsSync(absolute)) await run(format, [absolute], root)
      }
    })

    await ctx.shell.hook("create.before", (event) => {
      if (PATH) event.env.PATH = PATH
    })

    await ctx.session.hook("context", async (event) => {
      if (SUBAGENTS.has(event.agent)) return
      const script = path.join(root, ".prompt-and-pray/bin/session-context")
      if (!existsSync(script)) return
      // Computed once per session, so the system prompt stays stable (prompt cache).
      if (!contexts.has(event.sessionID)) contexts.set(event.sessionID, run(script, [], root))
      const { output } = await contexts.get(event.sessionID)
      if (output) event.system.push({ type: "text", text: output })
    })

    return () => jobs.abort()
  },
}
