// 試験の次の一手: 進み・呼び出しの記録・AI が作った物を見て、試験を進める窓が次に行う事を答える純粋な関数。AI の自己申告は見ない
import type { RecordedCall } from "../../plugin-api"
import { TRIAL_ITEMS, type TrialItem } from "./items"
import { isRevised, logMarkOf } from "./tasks"
import type { INTERRUPTIONS, Trial } from "./trial"

// 催促するまでの時間と、催促してから諦めるまでの時間（ms）
const ITEM_TIMES = { nudge: 90_000, giveUp: 90_000 }
const REVISION_TIMES = { nudge: 240_000, giveUp: 360_000 }

// 窓から見える、試験の今の様子
export interface TrialSight {
  now: number // 今の時点（ms）
  here: boolean // 参加者が、始めたときのワークルームに居るか
  blocked: boolean // AI の側で止まっているか（許可待ち・つながりが切れた・停滞）
  body: string | undefined // 試験のチケットの本文（チケットが無ければ undefined）
  notes: readonly { readAt?: string | undefined }[] // チケットに付けた伝言
  calls: readonly RecordedCall[]
  sheets: readonly { id: string; state: string; openedAt: string }[] // ワークルームのアンサーシート
  receipts: readonly { submittedAt: string }[] // ワークルームのアンサー控え
  requests: readonly { id: string; state: string; openedAt: string }[] // ワークルームのクローズリクエスト
}

export type NextMove =
  | { kind: "wait" }
  | { kind: "ask"; item: TrialItem; revise?: string } // revise は、差し戻すクローズリクエスト（無ければ文で頼む）
  | { kind: "nudge"; item: TrialItem; revise?: string }
  | { kind: "done"; item: TrialItem }
  | { kind: "answer"; sheet: string }
  | { kind: "end"; interrupted?: (typeof INTERRUPTIONS)[number] }

const since = (time: string, from: string): boolean => Date.parse(time) >= Date.parse(from)

// 試験を始めてからの、答えを待っているシート
export const openSheetsOf = <S extends TrialSight["sheets"][number]>(
  trial: Trial,
  made: { sheets: readonly S[] },
): S[] => made.sheets.filter(s => s.state === "answering" && since(s.openedAt, trial.startedAt))

const askingFrom = (sight: TrialSight, from: string) =>
  sight.requests.find(r => r.state === "asking" && since(r.openedAt, from))

function readOf(call: RecordedCall): string {
  try {
    return decodeURIComponent(call.read ?? "")
  } catch {
    return call.read ?? ""
  }
}

// 項目 item（頼んだ時点 askedAt）ができたか。返信は、届いた返事を受けたアクションが記録するので、ここでは見ない
function isDone(trial: Trial, item: TrialItem, askedAt: string, sight: TrialSight): boolean {
  const passed = sight.calls.filter(c => c.outcome === "ok" && since(c.time, trial.startedAt))
  switch (item) {
    case "desk":
      return (
        passed.some(c => c.tool === "read_folder") &&
        passed.some(c => c.tool === "read_records" && readOf(c).includes("@matomezu/taskboard:ticket"))
      )
    case "message":
      return sight.notes.some(n => n.readAt !== undefined)
    case "reply":
      return false
    case "question":
      return sight.receipts.some(r => since(r.submittedAt, askedAt))
    case "record":
      return sight.body?.includes(logMarkOf(trial)) ?? false
    case "close":
      return askingFrom(sight, trial.startedAt) !== undefined
    case "revision":
      return askingFrom(sight, askedAt) !== undefined && isRevised(sight.body ?? "")
  }
}

function askNext(trial: Trial, item: TrialItem, sight: TrialSight): NextMove {
  const revise = item === "revision" ? askingFrom(sight, trial.startedAt)?.id : undefined
  return { kind: "ask", item, ...(revise === undefined ? {} : { revise }) }
}

export function nextMove(trial: Trial, sight: TrialSight): NextMove {
  if (!sight.here) return { kind: "end", interrupted: "participant-left" }
  // 試験のチケットを利用者が消した
  if (sight.body === undefined) return { kind: "end", interrupted: "stopped" }
  const sheet = openSheetsOf(trial, sight)[0]
  if (sheet) return { kind: "answer", sheet: sheet.id }

  // 項目は順に頼むので、頼んだ数の 1 つ前が、今の項目
  const at = TRIAL_ITEMS.filter(i => trial.progress[i] !== undefined).length - 1
  const item = TRIAL_ITEMS[at]
  const step = item && trial.progress[item]
  const next = TRIAL_ITEMS[at + 1]
  const goOn: NextMove = next ? askNext(trial, next, sight) : { kind: "end" }
  if (!item || !step || step.doneAt !== undefined) return goOn
  if (isDone(trial, item, step.askedAt, sight)) return { kind: "done", item }

  // 直した物が違えば、1 度だけ差し戻し直す
  const wrong = item === "revision" ? askingFrom(sight, step.askedAt) : undefined
  if (wrong) return step.nudgedAt === undefined ? { kind: "nudge", item, revise: wrong.id } : { kind: "end" }

  const times = item === "revision" ? REVISION_TIMES : ITEM_TIMES
  if (step.nudgedAt === undefined)
    return sight.now - Date.parse(step.askedAt) >= times.nudge ? { kind: "nudge", item } : { kind: "wait" }
  if (sight.now - Date.parse(step.nudgedAt) < times.giveUp) return { kind: "wait" }
  // 1 度も呼び出しが無ければ、頼んだ文が AI に届いていない（利用上限・起こせない）
  const silent = !sight.calls.some(c => since(c.time, trial.startedAt))
  if (sight.blocked || silent) return { kind: "end", interrupted: "environment" }
  // 2 つ続けてできなければ、残りは頼まずに終える
  const before = TRIAL_ITEMS[at - 1]
  if (before && trial.progress[before]?.doneAt === undefined) return { kind: "end" }
  return goOn
}
