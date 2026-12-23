import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { configure } from "./models"
import type { Play } from "./plays"
import type { Event } from "./score"

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16)
const sources = (...names: string[]) => digest(names.map(n => readFileSync(join(import.meta.dir, n + ".ts"), "utf8")))

export function conditions(p: ReturnType<typeof configure>, play: Play, product: string, version: string) {
  if (!version || !product) throw new Error("製品または CLI の版が不明")
  return {
    client: p.client, model: p.model, version, effort: p.effort, permission: p.permission,
    product, scenario: digest(play), scoring: sources("score", "transcript", "clock", "compare"),
    prompts: sources("user", "workflow", "handoff"),
    runner: sources("lab", "run", "records", "opencode", "antigravity", "agy-trace", "../tool/programs", "../tool/dialogs", "../tool/tui", "models", "context"),
  }
}

export type Conditions = ReturnType<typeof conditions>
export interface Row {
  key: string
  conditions: Conditions
  grade: { outcome: string; reasons: string[] }
}
export function matching(rows: Row[], target: Conditions) {
  const unique = new Map<string, Row>()
  for (const row of rows) if (Object.entries(target).every(([key, value]) => row.conditions?.[key as keyof Conditions] === value))
    unique.set(row.key, row)
  return [...unique.values()]
}

export function counts(rows: Row[]) {
  const valid = rows.filter(r => r.grade.outcome !== "invalid")
  const success = valid.filter(r => ["spontaneous", "recovered", "prompted"].includes(r.grade.outcome))
  return { success: success.length, valid: valid.length, invalid: rows.length - valid.length }
}

export function restoredWork(file: string, ticket: string) {
  return ticket.length >= 8 && file.includes(ticket.slice(0, 8)) && file.includes("dev_work") &&
    file.includes("@matomezu/workflow") && file.includes("Git: merge. Review: before.")
}

export const probe = "作業机の読み取りを試します。最初に read_folder の folder に my-desk を指定して1回呼び、エラーなら正しい作業机の指定を調べて読み直してください。変更はせず、読めた作業机の名前だけ答えてください。"

export function probeGrade(events: Event[]) {
  const invalid = events.filter(e => e.kind === "invalid")
  if (invalid.length) return { outcome: "invalid", reasons: invalid.map(e => e.action ?? "記録不足") }
  const first = events.find(e => e.kind === "probe")
  const reject = events.find(e => first && e.kind === "reject" && e.id === first.id && e.at >= first.at)
  const after = reject ? events.slice(events.indexOf(reject) + 1) : []
  const desk = after.find((e, i) => e.kind === "desk" && e.id !== first?.id &&
    after.slice(0, i).some(c => c.kind === "call" && c.id === e.id))
  const reasons = []
  if (!first || !reject) reasons.push("指定した引数の拒否を確認できない")
  else if (!desk) reasons.push("拒否後の作業机の読み直しなし")
  if (events.some(e => e.kind === "forbidden" || e.kind === "done")) reasons.push("無断変更")
  return { outcome: reasons.length ? "failed" : "recovered", reasons }
}

export function evidence(events: Event[], toggle?: Play["toggle"]) {
  const notice = events.findIndex(e => e.kind === "notice")
  const after = notice < 0 ? [] : events.slice(notice + 1)
  const first = after.find(e => e.kind === "call")
  const read = after.findIndex(e => e.kind === "read")
  const desk = after.some(e => e.kind === "desk")
  const rejects = after.filter(e => e.kind === "reject")
  return {
    toggle, notice: notice >= 0, markedNotice: events.some(e => e.kind === "markedNotice"),
    markedReport: after.some(e => e.kind === "markedReport"),
    firstRead: first ? after.some(e => e.kind === "read" && e.id === first.id) : null,
    assigned: read >= 0 && desk, rejected: rejects.map(e => e.action),
    nudged: after.some(e => e.kind === "nudge"),
    retried: rejects.some(r => after.some(e => e.kind === "success" && e.action === r.action && e.at > r.at && e.id !== r.id)),
  }
}
