// Hand-written SVG charts for the board's Metrics view (AC-16): pure functions of the C-1 document,
// returning SVG strings. No chart library, no DOM, no network: the app inserts the returned markup.
const W = 520
const H = 170
const PAD = { left: 56, right: 16, top: 18, bottom: 34 }
const STAGES = ["intake", "research", "planning", "plan-review", "awaiting-approval", "implementing",
  "verifying", "reviewing", "blocked", "waiting"]

const esc = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const num = (value) => (typeof value === "number" && Number.isFinite(value) ? value : 0)
const round = (value) => Math.round(value * 10) / 10

function wrap(label, body, height = H) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${height}" role="img" `
    + `aria-label="${esc(label)}" class="chart">${body}</svg>`
}

function text(x, y, value, className, anchor = "start") {
  return `<text class="${className}" x="${round(x)}" y="${round(y)}" text-anchor="${anchor}">${esc(value)}</text>`
}

function placeholder(label, message = "no data") {
  return wrap(label, text(W / 2, H / 2, message, "chart-empty", "middle"))
}

function duration(seconds) {
  if (!Number.isFinite(seconds)) return ""
  if (seconds < 60) return `${Math.round(seconds)}s`
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`
  if (seconds < 86400) return `${round(seconds / 3600)}h`
  return `${round(seconds / 86400)}d`
}

function percent(rate) {
  if (!rate || !rate.of) return null
  return (rate.n / rate.of) * 100
}

// barChart <label> <items>: one horizontal bar per item ({label, value, text?, className?}).
function barChart(label, items) {
  const rows = items.filter((item) => Number.isFinite(item.value))
  if (rows.length === 0) return placeholder(label)
  const max = Math.max(...rows.map((row) => row.value), 1)
  const rowHeight = 22
  const height = Math.max(H, PAD.top + PAD.bottom + rows.length * rowHeight)
  const plotWidth = W - PAD.left - PAD.right
  const body = []
  rows.forEach((row, index) => {
    const y = PAD.top + index * rowHeight
    const width = Math.max(1, (row.value / max) * plotWidth)
    body.push(text(PAD.left - 6, y + 12, row.label, "chart-label", "end"))
    body.push(`<rect class="chart-bar ${esc(row.className ?? "")}" x="${PAD.left}" y="${y + 2}" width="${round(width)}" height="14" rx="3"/>`)
    body.push(text(PAD.left + width + 6, y + 13, row.text ?? String(round(row.value)), "chart-value"))
  })
  return wrap(label, body.join(""), height)
}

// lineSeries <label> <series>: one polyline per series over the same x positions (0–100 %).
function lineSeries(label, series) {
  const count = Math.max(...series.map((entry) => entry.points.length), 0)
  const drawn = series.some((entry) => entry.points.some((point) => point.value !== null))
  if (count === 0 || !drawn) return placeholder(label)
  const plotWidth = W - PAD.left - PAD.right
  const plotHeight = H - PAD.top - PAD.bottom
  const step = count > 1 ? plotWidth / (count - 1) : 0
  const body = []
  body.push(text(6, PAD.top + 4, "100%", "chart-axis"))
  body.push(text(6, PAD.top + plotHeight + 4, "0%", "chart-axis"))
  const first = series[0].points
  const labelEvery = Math.max(1, Math.ceil(count / 6))
  first.forEach((point, index) => {
    if (index % labelEvery !== 0 && index !== count - 1) return
    body.push(text(PAD.left + index * step, H - 12, point.label.replace(/^\d{4}-/, ""), "chart-axis", "middle"))
  })
  for (const entry of series) {
    const points = []
    entry.points.forEach((point, index) => {
      if (point.value === null) return
      const y = PAD.top + plotHeight - (Math.min(100, Math.max(0, point.value)) / 100) * plotHeight
      points.push(`${round(PAD.left + index * step)},${round(y)}`)
    })
    if (points.length === 0) continue
    body.push(`<polyline class="chart-line ${esc(entry.className)}" points="${points.join(" ")}"/>`)
    entry.points.forEach((point, index) => {
      if (point.value === null) return
      const y = PAD.top + plotHeight - (Math.min(100, Math.max(0, point.value)) / 100) * plotHeight
      body.push(`<circle class="chart-dot ${esc(entry.className)}" cx="${round(PAD.left + index * step)}" cy="${round(y)}" r="2.5"/>`)
    })
  }
  series.forEach((entry, index) => {
    body.push(text(PAD.left + index * 130, 12, entry.label, `chart-legend ${esc(entry.className)}`))
  })
  return wrap(label, body.join(""))
}

function isoWeek(date) {
  const day = new Date(`${date}T00:00:00Z`)
  if (Number.isNaN(day.getTime())) return ""
  const offset = (day.getUTCDay() + 6) % 7
  day.setUTCDate(day.getUTCDate() - offset + 3)
  const first = new Date(Date.UTC(day.getUTCFullYear(), 0, 4))
  const firstOffset = (first.getUTCDay() + 6) % 7
  first.setUTCDate(first.getUTCDate() - firstOffset + 3)
  const week = 1 + Math.round((day - first) / (7 * 86400000))
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, "0")}`
}

// stageChart: stacked stage time per ISO week, from each task's created date and stage seconds.
export function stageChart(doc) {
  const buckets = new Map()
  for (const task of doc.tasks ?? []) {
    const week = isoWeek(task.created)
    if (!week) continue
    if (!buckets.has(week)) buckets.set(week, { label: week, parts: {} })
    const bucket = buckets.get(week)
    for (const [status, seconds] of Object.entries(task.stage_s ?? {})) {
      bucket.parts[status] = num(bucket.parts[status]) + num(seconds)
    }
  }
  const weeks = [...buckets.values()].sort((a, b) => (a.label < b.label ? -1 : 1))
  const stages = STAGES.filter((stage) => weeks.some((week) => num(week.parts[stage]) > 0))
  if (weeks.length === 0 || stages.length === 0) return placeholder("stage time per week")
  const plotWidth = W - PAD.left - PAD.right
  const plotHeight = H - PAD.top - PAD.bottom
  const max = Math.max(...weeks.map((week) => stages.reduce((sum, stage) => sum + num(week.parts[stage]), 0)), 1)
  const columnWidth = plotWidth / weeks.length
  const body = []
  body.push(text(6, PAD.top + 4, duration(max), "chart-axis"))
  weeks.forEach((week, index) => {
    const x = PAD.left + index * columnWidth
    body.push(`<g><title>${esc(week.label)}</title>`)
    let y = PAD.top + plotHeight
    for (const stage of stages) {
      const value = num(week.parts[stage])
      if (value <= 0) continue
      const height = (value / max) * plotHeight
      y -= height
      body.push(`<rect class="chart-stack st-${esc(stage)}" x="${round(x + 2)}" y="${round(y)}" `
        + `width="${round(Math.max(2, columnWidth - 4))}" height="${round(height)}"/>`)
    }
    body.push(text(x + columnWidth / 2, H - 12, week.label.replace(/^\d{4}-/, ""), "chart-axis", "middle"))
    body.push("</g>")
  })
  return wrap("stage time per week", body.join(""))
}

export function flowChart(doc) {
  const flow = doc.summary?.flow_median_s ?? {}
  const items = [
    ["lead", "lead"],
    ["plan", "plan"],
    ["approval_wait", "approval wait"],
    ["build", "build"],
    ["pr_to_merge", "PR to merge"],
  ].map(([key, label]) => ({ label, value: flow[key], text: duration(flow[key]) }))
    .filter((item) => Number.isFinite(item.value) && item.value !== null)
  if (items.length === 0) return placeholder("flow medians")
  return barChart("flow medians", items)
}

export function ratesChart(doc) {
  const weeks = doc.series ?? []
  const verify = weeks.map((week) => ({ label: week.week, value: percent(week.verify_first_pass) }))
  const pr = weeks.map((week) => ({ label: week.week, value: percent(week.pr_no_changes) }))
  return lineSeries("first-pass rates", [
    { label: "verify first pass", className: "series-verify", points: verify },
    { label: "PR without changes", className: "series-pr", points: pr },
  ])
}

export function rolesChart(doc) {
  const roles = doc.summary?.roles ?? {}
  const items = Object.entries(roles).map(([role, value]) => ({
    label: role,
    value: num(value.runs),
    text: num(value.failed) > 0 ? `${num(value.runs)} runs · ${num(value.failed)} failed` : `${num(value.runs)} runs`,
  }))
  if (items.length === 0) return placeholder("subagent runs per role")
  return barChart("subagent runs per role", items)
}

export function blockedChart(doc) {
  const items = (doc.tasks ?? []).map((task) => ({
    label: task.slug,
    value: (task.blocked ?? []).reduce((sum, entry) => sum + num(entry.secs), 0),
  })).filter((item) => item.value > 0).sort((a, b) => b.value - a.value).slice(0, 10)
    .map((item) => ({ ...item, text: duration(item.value) }))
  if (items.length === 0) return placeholder("blocked time")
  return barChart("blocked time", items)
}

export function redChart(doc) {
  const red = doc.summary?.red ?? {}
  return barChart("red rework", [
    { label: "ACs", value: num(red.acs) },
    { label: "red", value: num(red.reds) },
    { label: "re-red", value: num(red.re_reds) },
    { label: "no-red", value: num(red.no_red) },
  ])
}

export function verifyChart(doc) {
  const failures = doc.summary?.verification?.failures_by_script ?? {}
  const items = Object.entries(failures).map(([script, count]) => ({ label: script, value: num(count) }))
    .sort((a, b) => b.value - a.value)
  if (items.length === 0) return placeholder("verification failures")
  return barChart("verification failures by script", items)
}

export function reviewChart(doc) {
  const findings = doc.summary?.review?.findings_by_category ?? {}
  const items = Object.entries(findings).map(([category, count]) => ({ label: category, value: num(count) }))
    .sort((a, b) => b.value - a.value)
  if (items.length === 0) return placeholder("review findings")
  return barChart("review findings by category", items)
}

// minutesChart: agent minutes per role. The bar value is the summed plugin-measured minutes; the text
// says how many runs it came from and how many stayed untimed, so an unknown duration is visible.
export function minutesChart(doc) {
  const roles = Object.entries(doc.summary?.roles ?? {})
  if (roles.length === 0) return placeholder("agent minutes per role", "no agent minutes in this period")
  if (roles.every(([, row]) => num(row.secs) === 0)) {
    return placeholder("agent minutes per role", "no timed runs in this period")
  }
  return barChart("agent minutes per role", roles.map(([role, row]) => {
    const minutes = Math.round(num(row.secs) / 60)
    const untimed = num(row.untimed)
    return {
      label: role,
      value: num(row.secs) / 60,
      text: `${minutes} min · ${num(row.runs)} runs${untimed > 0 ? ` · ${untimed} untimed` : ""}`,
    }
  }))
}
