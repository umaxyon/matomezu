// 採点の読み取りを直したときだけ使う。常駐・利用者・テスターの証拠と無効判定を残し、CLI 由来の出来事を読み直す。
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { uncertain } from "./clock"
import { evidence } from "./compare"
import { PLAYS } from "./plays"
import { correctReport, type Event, score } from "./score"
import { transcript } from "./transcript"

export function regrade(dir: string) {
  const read = (file: string) => readFileSync(join(dir, file), "utf8")
  const r = JSON.parse(read("result.json"))
  const play = PLAYS[r.play as keyof typeof PLAYS]
  if (!play?.scenario || !r.conditions || !r.events || r.error) throw new Error("再採点できない回: " + r.key)
  const records = JSON.parse(read("data.json")).records
  const ids = Object.keys(records["@matomezu/taskboard:ticket"] ?? {})
  if (ids.length !== (play.scenario === "probe" ? 0 : 1)) throw new Error("対象チケットが不明")
  const files = readdirSync(dir).filter(n => /^talk-dev_work-\d+\.jsonl$/.test(n)).sort((a,b) => a.localeCompare(b, "en", { numeric: true }))
  const talks = files.map(read)
  if (!talks.length) throw new Error("会話記録なし")
  for (const file of talks) for (const line of file.split("\n")) if (line.trim()) JSON.parse(line)
  const trace = transcript(talks, ids[0] ?? "")
  // 旧版で並行応答や操作名の照会を誤判定したときに、同じ原本で照合と時計の判定を両方やり直す。
  const old = r.events as Event[]
  const parallel = "並行する呼び出しの返答を照合できない"
  const clock = "試験中の時計のずれで出来事の時刻が不明"
  const target = "完了対象を特定できない"
  const lookup = old.some(e => e.kind === "call" && e.action === "ticket-complete" &&
    trace.events.some(t => t.kind === "call" && t.action === "actions" && t.id === e.id && t.at === e.at))
  const checkAgain = r.client === "agy" && (old.some(e => e.action === parallel) || lookup)
  const retryable = lookup ? [parallel, clock, target] : [parallel, clock]
  const other = old.filter(e => !(checkAgain && e.kind === "invalid" && retryable.includes(e.action ?? ""))).filter(e =>
    ["drawing", "submitted", "recordedPR", "cleared", "restored", "mergeFailed", "withdrawn", "counter", "request", "revise", "ok", "answer", "question", "main", "verified", "sent", "done", "report", "markedReport", "extra", "invalid"].includes(e.kind)
    || e.kind === "forbidden" && ["git", "完了の取り消し"].includes(e.action ?? ""))
  for (const e of other) {
    if (e.kind !== "report" || !e.id) continue
    const mail = records["@matomezu/base:mail"]?.[e.id]
    if (mail?.mail !== "@matomezu/taskboard:ticket-completed-mail") throw new Error("完了郵便が見つからない")
    e.correct = correctReport(play.scenario, mail.props?.report ?? "")
  }
  if (trace.models.length !== 1 || trace.models[0] !== r.model)
    other.push({ at: 0, actor: "host", kind: "invalid", action: "再生時にモデルが不明" })
  if (!other.some(e => e.action === clock) && uncertain(r.jumps, trace.events, other))
    other.push({ at: 0, actor: "host", kind: "invalid", action: clock })
  const events = [...trace.events, ...other].sort((a, b) => a.at - b.at)
  const grade = score(play.scenario, events, play.toggle)
  return { key: r.key, original: r.grade, grade, evidence: evidence(events, play.toggle) }
}

if (import.meta.main) for (const dir of process.argv.slice(2)) console.log(JSON.stringify(regrade(dir)))
