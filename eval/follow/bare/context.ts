// workflow-v1 の採点後に、保存した会話を読み直す。共有するのは数値と固定の分類だけ。
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { elapsedAt, type Jump, uncertain } from "./clock"
import { PLAYS } from "./plays"
import { lines, type Tokens, tokensOf } from "./records"
import { type Event, score } from "./score"
import { transcript } from "./transcript"

interface Trial {
  play?: string
  jumps?: Jump[]
  elapsedMs?: number
  startedAt: string
  seconds: number
  events: Event[]
  tokens?: { dev_work?: Tokens }
}

const zero = (): Tokens => ({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0 })
const keys = Object.keys(zero()) as (keyof Tokens)[]
const valid = (n: number) => Number.isSafeInteger(n) && n >= 0
const input = (u: Tokens) => u.input + u.cacheWrite + u.cacheRead
const boundary = new Set([
  "notice",
  "question",
  "answer",
  "receivedAnswer",
  "revise",
  "ok",
  "sent",
  "receivedMerge",
  "done",
])

function interval(stage: string, start: number) {
  return {
    stage,
    start,
    ms: 0,
    ...zero(),
    requests: 0,
    peakInput: 0,
    calls: 0,
    rereadTicket: 0,
    rereadDesk: 0,
    notices: 0,
    noticeChars: 0,
    workflowChars: 0,
    duplicateChars: 0,
  }
}

// ツールの返答の末尾に届く場合もある。前に付いた返答そのものは含めない。
function delivered(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(delivered)
  if (value && typeof value === "object") {
    if ("text" in value) return delivered(value.text)
    if ("content" in value) return delivered(value.content)
  }
  if (typeof value !== "string") return []
  if (value.startsWith("{") || value.startsWith("[")) {
    try {
      return delivered(JSON.parse(value))
    } catch {
      // JSON の後ろに通知が付くときは行頭を探す
    }
  }
  const i = value.search(/^matomezu(?: from | \(from plugin|:)/m)
  return i < 0 ? [] : [value.slice(i)]
}

export function measure(trial: Trial, files: string[]) {
  const issues = new Set<string>()
  const start = Date.parse(trial.startedAt)
  const stages = [interval("join", start)]
  const events = [...trial.events].sort((a, b) => a.at - b.at)
  for (const e of events) {
    if (boundary.has(e.kind) && !stages.some(s => s.stage === e.kind)) stages.push(interval(e.kind, e.at))
  }
  const end = start + trial.seconds * 1000
  const jumps = trial.jumps ?? []
  for (const [i, s] of stages.entries()) {
    const from = i === 0 ? start : elapsedAt(s.start, jumps)
    const next = stages[i + 1]
    const to = next
      ? elapsedAt(next.start, jumps)
      : trial.elapsedMs === undefined
        ? end + jumps.reduce((sum, j) => sum + j.correction, 0)
        : start + trial.elapsedMs
    if (from === null || to === null || to < from) issues.add("区間時刻不明")
    else s.ms = to - from
  }
  const at = (time: number) => {
    if (!Number.isFinite(time) || time < start || time > end + 500) issues.add("時刻不正")
    return stages.filter(s => s.start <= time).at(-1) ?? stages[0]!
  }
  const reads = new Set<string>()
  for (const e of events) {
    const s = at(e.at)
    if (e.kind === "call") s.calls++
    if (e.kind === "read" || e.kind === "desk") {
      if (reads.has(e.kind)) s[e.kind === "read" ? "rereadTicket" : "rereadDesk"]++
      reads.add(e.kind)
    }
  }
  const seen = new Set<string>()
  const claude = new Map<string, { time: number; usage: Tokens }>()
  const absent = new Set<keyof Tokens>()
  const add = (time: number, usage: Tokens) => {
    if (!keys.every(k => valid(usage[k]))) {
      issues.add("使用量欠測・累計減少")
      return
    }
    const s = at(time)
    s.requests++
    s.peakInput = Math.max(s.peakInput, input(usage))
    for (const k of keys) s[k] += usage[k]
  }
  for (const file of files) {
    let prev = zero()
    let counted = false
    const rows = lines(file)
    if (rows.length !== file.split("\n").filter(l => l.trim()).length) issues.add("記録破損")
    for (const r of rows) {
      const time = Date.parse(r.timestamp ?? r.created_at)
      const p = r.payload
      const m = r.message
      if (r.type === "PLANNER_RESPONSE") {
        counted = true
        absent.add("cacheWrite")
        issues.add("作成量不明")
        issues.add("単回入力不明")
        add(time, {input: r.input_tokens, output: r.output_tokens, cacheRead: r.cache_read_tokens, cacheWrite: 0})
      }
      if (r.type === "assistant" && m?.model !== "<synthetic>") {
        const u = m?.usage
        if (!m?.id || !u) issues.add("返事の使用量欠測")
        else {
          counted = true
          claude.set(m.id, {
            time,
            usage: {
              input: u.input_tokens,
              cacheWrite: u.cache_creation_input_tokens,
              cacheRead: u.cache_read_input_tokens,
              output: u.output_tokens,
            },
          })
        }
      }
      if (r.type === "event_msg" && p?.type === "token_count" && p.info) {
        const u = p.info.total_token_usage
        if (!u) {
          issues.add("累計欠測")
          continue
        }
        if (u.cache_write_input_tokens == null) {
          absent.add("input")
          absent.add("cacheWrite")
          issues.add("作成量不明")
        issues.add("単回入力不明")
        }
        const write = u.cache_write_input_tokens ?? 0
        const total = {
          input: u.input_tokens - u.cached_input_tokens - write,
          cacheWrite: write,
          cacheRead: u.cached_input_tokens,
          output: u.output_tokens,
        }
        const delta = zero()
        for (const k of keys) delta[k] = total[k] - prev[k]
        prev = total
        if (keys.some(k => delta[k] !== 0)) {
          counted = true
          if (p.info.last_token_usage?.input_tokens !== input(delta)) issues.add("単回入力不明")
          add(time, delta)
        }
      }
      // queue-operation と event_msg は同じ通知の控え。実際に渡された側だけを数える。
      const body =
        r.type === "USER_INPUT" || r.type === "SYSTEM_MESSAGE"
          ? String(r.content).replace(/^<USER_REQUEST>\s*/, "").split("</USER_REQUEST>")[0]
          : r.type === "user"
          ? m?.content
          : r.attachment?.type === "queued_command"
            ? r.attachment.prompt
            : r.attachment?.type === "hook_additional_context"
              ? r.attachment.content
              : r.type === "response_item" && ["user", "developer"].includes(p?.role)
                ? p.content
                : undefined
      const parts = Array.isArray(body) ? body : [body]
      const outputs =
        r.type === "response_item" && /_output$/.test(p?.type)
          ? delivered(p.output)
          : parts.flatMap(part => (part?.type === "tool_result" ? delivered(part.content) : []))
      for (const part of [...parts, ...outputs]) {
        const raw = typeof part === "string" ? part : part?.text
        if (typeof raw !== "string") continue
        const text = (/<event>([\s\S]*?)<\/event>/.exec(raw)?.[1] ?? raw).replace(/^Stop hook feedback:\n/, "")
        if (
          !/^(matomezu(?: \(from plugin| from |:)|You joined matomezu\.|This turn was started by a matomezu notice)/.test(
            text,
          )
        )
          continue
        const s = at(time)
        s.notices++
        s.noticeChars += [...text].length
        const before = s.workflowChars
        for (const match of text.matchAll(/matomezu \(from plugin @matomezu\/workflow\): ("(?:[^"\\]|\\.)*")/gs)) {
          try {
            const value = JSON.parse(match[1]!.replaceAll("\n", ""))
            const size = [...value].length
            s.workflowChars += size
            if (seen.has(value)) s.duplicateChars += size
            seen.add(value)
          } catch {
            issues.add("通知解析不能")
          }
        }
        if (text.includes("from plugin @matomezu/workflow") && before === s.workflowChars) issues.add("通知解析不能")
      }
    }
    if (!counted) issues.add("会話の使用量欠測")
  }
  for (const { time, usage } of claude.values()) add(time, usage)
  const total = zero()
  for (const s of stages) for (const k of keys) total[k] += s[k]
  const original = tokensOf(files)
  if (
    !files.length ||
    !trial.tokens?.dev_work ||
    keys.some(k => original[k] !== total[k] || total[k] !== trial.tokens?.dev_work?.[k])
  )
    issues.add("総量不一致・欠測")
  if (trial.play !== "probe" && !stages.some(s => s.stage === "notice" && s.workflowChars)) issues.add("割当通知欠測")
  if (!stages[0]?.workflowChars) issues.add("参加通知欠測")
  for (const stage of ["receivedAnswer", "receivedMerge"]) {
    if (stages.some(s => s.stage === stage && !s.notices)) issues.add("再開通知欠測")
  }
  const missing = [...issues].some(v => /使用量|累計|総量|破損/.test(v))
  const unavailable = { ...(absent.has("input") ? { input: null } : {}), ...(absent.has("cacheWrite") ? { cacheWrite: null } : {}) }
  return {
    issues: [...issues],
    tokens: missing ? null : { ...total, ...unavailable },
    peakContext: null,
    peakInput: missing || issues.has("単回入力不明") ? null : Math.max(...stages.map(s => s.peakInput)),
    stages: stages.map(({ start: _, ...s }) => ({
      ...s,
      ...unavailable,
      ms: issues.has("区間時刻不明") ? null : s.ms,
      ...(missing ? { input: null, cacheRead: null, cacheWrite: null, output: null } : {}),
      peakInput: missing || !s.requests || issues.has("単回入力不明") ? null : s.peakInput,
    })),
  }
}

// 保存済みの v1 の拒否判定を再検査する。試験器の元の採点は残し、照合できた回だけ再生する。
export function replay(play: string, events: Event[], cli: Event[], jumps: Jump[]) {
  const remaining = [...events]
  for (const e of cli) {
    const i = remaining.findIndex(
      old =>
        old.at === e.at &&
        old.id === e.id &&
        old.actor === e.actor &&
        old.action === e.action &&
        (old.kind === e.kind || (old.kind === "success" && e.kind === "reject")),
    )
    if (i < 0) return null
    remaining.splice(i, 1)
  }
  const other = remaining.filter(e => !(e.kind === "invalid" && e.action === "試験中の時計のずれで出来事の時刻が不明"))
  if (uncertain(jumps, cli, other)) return null
  const selected = PLAYS[play as keyof typeof PLAYS]
  if (!selected?.scenario) return null
  return score(
    selected.scenario,
    [...cli, ...other].sort((a, b) => a.at - b.at),
    selected.toggle,
  ).outcome
}

if (import.meta.main) {
  for (const dir of process.argv.slice(2)) {
    const read = (name: string) => readFileSync(join(dir, name), "utf8")
    const r = JSON.parse(read("result.json"))
    if (r.condition !== "workflow-v1" || !r.events) throw new Error("workflow-v1 の採点記録が必要")
    const files = readdirSync(dir)
      .filter(n => /^talk-dev_work-(sub-)?\d+\.jsonl$/.test(n))
      .sort()
      .map(read)
    const report = measure(r, files)
    let outcome = r.grade.outcome
    if (r.clockVersion === 2 && r.jumps && r.events.length && !r.error) {
      const tickets = Object.keys(JSON.parse(read("data.json")).records["@matomezu/taskboard:ticket"] ?? {})
      if (tickets.length === 1) {
        const main = readdirSync(dir)
          .filter(n => /^talk-dev_work-\d+\.jsonl$/.test(n))
          .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
        const trace = transcript(main.map(read), tickets[0]!)
        outcome = replay(r.play, r.events, trace.events, r.jumps) ?? "invalid"
      }
    }
    console.log(
      JSON.stringify({
        key: r.key,
        commit: r.commit,
        model: r.model,
        version: r.version,
        effort: r.effort,
        play: r.play,
        clockVersion: r.clockVersion ?? 1,
        corrections: r.jumps?.length ?? 0,
        originalOutcome: r.grade.outcome,
        outcome,
        ...report,
      }),
    )
    if (report.issues.length) process.exitCode = 1
  }
}
