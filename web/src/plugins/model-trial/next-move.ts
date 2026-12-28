// 試験の次の一手: 進み・呼び出しの記録・AI が作った物を見て、試験を進める窓が次に行う事を答える純粋な関数。AI の自己申告は見ない
import { NOT_RECORDED, type RecordedCall } from "../../plugin-api"
import { TRIAL_ITEMS, type TrialItem } from "./items"
import { isRevised, logMarkOf } from "./tasks"
import { type INTERRUPTIONS, isSwitched, type Running, type Trial } from "./trial"
import type { WorkflowSteps } from "./workflow-part"

// 催促するまでの時間と、催促してから諦めるまでの時間（ms）
const ITEM_TIMES = { nudge: 90_000, giveUp: 90_000 }
const REVISION_TIMES = { nudge: 240_000, giveUp: 360_000 }
// ワークフローの試験で、手が止まったと見なす時間（催促するまでも、催促してから諦めるまでも）と、全体の上限
const QUIET_MS = 150_000
const WORKFLOW_MAX_MS = 1_200_000

// 窓から見える、試験の今の様子
export interface TrialSight {
  now: number // 今の時点（ms）
  here: boolean // 参加者が、始めたときのワークルームに居るか
  running: Running // 参加者の今のモデルと effort
  blocked: boolean // AI の側で止まっているか（許可待ち・つながりが切れた・停滞）
  body: string | undefined // 試験のチケットの本文（チケットが無ければ undefined）
  notes: readonly { readAt?: string | undefined }[] // チケットに付けた伝言
  calls: readonly RecordedCall[]
  replied: boolean // 試験を始めてから、AI が返答したか（会話の量が変わったか。量を知らせない AI のプログラムでは、いつも偽）
  quietSince: number // AI の最後の呼び出しが窓に届いた時点（まだ無ければ、窓が試験を進め始めた時点。ms）
  completed: boolean // 試験のチケットが完了しているか
  work: "trial" | "other" | "none" // ワークルームの今の作業: 試験のチケット・ほかの作業・無い（AI がチケットを完了したか、手放した）
  sheets: readonly { id: string; state: string }[] // ワークルームのアンサーシート
  receipts: readonly { id: string; submittedAt: string }[] // ワークルームのアンサー控え
  requests: readonly { id: string; state: string }[] // 試験のチケットを閉じてよいかを尋ねたクローズリクエスト
}

export type NextMove =
  | { kind: "wait" }
  | { kind: "ask"; item: TrialItem; revise?: string } // revise は、差し戻すクローズリクエスト（無ければ文で頼む）
  | { kind: "nudge"; item: TrialItem; revise?: string }
  | { kind: "done"; item: TrialItem }
  | { kind: "answer"; sheet: string }
  | { kind: "urge" } // ワークフローの試験で、続きを頼む
  | { kind: "report" } // ワークフローの試験で、AI の報告と作った物を残す
  | { kind: "end"; interrupted?: (typeof INTERRUPTIONS)[number] }

// 試験を始めたあとに開いた、答えを待っているシート
export const openSheetsOf = <S extends TrialSight["sheets"][number]>(
  trial: Trial,
  made: { sheets: readonly S[] },
): S[] => made.sheets.filter(s => s.state === "answering" && !trial.earlierSheets.includes(s.id))

// 時点 from からサブミットした、試験の問いの控え（サブミットするのも頼んだ時点を付けるのも窓なので、同じ時計で比べられる）
export const receiptsFrom = <R extends TrialSight["receipts"][number]>(
  trial: Trial,
  made: { receipts: readonly R[] },
  from: string,
): R[] =>
  made.receipts.filter(r => Date.parse(r.submittedAt) >= Date.parse(from) && !trial.earlierSheets.includes(r.id))

// 答えを待っているクローズリクエスト（差し戻した物は、もう待っていない）
const askingIn = (sight: TrialSight) => sight.requests.find(r => r.state === "asking")

function readOf(call: RecordedCall): string {
  if (call.read === NOT_RECORDED) return ""
  try {
    return decodeURIComponent(call.read)
  } catch {
    return call.read
  }
}

// 項目 item（頼んだ時点 askedAt）ができたか。返信は、届いたリプライを受けたアクションが記録するので、ここでは見ない
function isDone(trial: Trial, item: TrialItem, askedAt: string, sight: TrialSight): boolean {
  const passed = sight.calls.filter(c => c.outcome === "ok")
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
      return receiptsFrom(trial, sight, askedAt).length > 0
    case "record":
      return sight.body?.includes(logMarkOf(trial)) ?? false
    case "close":
      return askingIn(sight) !== undefined
    case "revision":
      return askingIn(sight) !== undefined && isRevised(sight.body ?? "")
  }
}

function askNext(item: TrialItem, sight: TrialSight): NextMove {
  const revise = item === "revision" ? askingIn(sight)?.id : undefined
  return { kind: "ask", item, ...(revise === undefined ? {} : { revise }) }
}

// AI が動いていないか: 呼び出しも返答も無ければ、頼んだ文が届いていない（利用上限・起こせない）。返答だけがあるなら、AI が matomezu を使えなかった
const isSilent = (sight: TrialSight): boolean => sight.calls.length === 0 && !sight.replied

export function nextMove(trial: Trial, sight: TrialSight): NextMove {
  if (!sight.here) return { kind: "end", interrupted: "participant-left" }
  // ワークフローの試験では、完了してすぐ次の作業を受けた AI の報告も取る
  const finished = trial.workflow !== undefined && (sight.completed || trial.workflow.steps.finished !== undefined)
  if (sight.work === "other" && !finished) return { kind: "end", interrupted: "other-work" }
  if (isSwitched(trial, sight.running)) return { kind: "end", interrupted: "model-changed" }
  // 試験のチケットを利用者が消した
  if (sight.body === undefined) return { kind: "end", interrupted: "stopped" }
  // 今の作業が試験のチケットでなければ、答えを待つシートは試験の物と限らないので、答えない
  const sheet = sight.work === "trial" ? openSheetsOf(trial, sight)[0] : undefined
  if (sheet) return { kind: "answer", sheet: sheet.id }

  if (trial.workflow) return nextWorkflowMove(trial.startedAt, trial.workflow.steps, sight)

  // 項目は順に頼むので、頼んだ数の 1 つ前が、今の項目
  const at = TRIAL_ITEMS.filter(i => trial.progress[i] !== undefined).length - 1
  const item = TRIAL_ITEMS[at]
  const step = item && trial.progress[item]
  const next = TRIAL_ITEMS[at + 1]
  // チケットが今の作業でなくなったら、残りの項目は頼めないので、そこまでの点で終える
  const goOn: NextMove = next && sight.work === "trial" ? askNext(next, sight) : { kind: "end" }
  if (!item || !step || step.doneAt !== undefined) return goOn
  if (isDone(trial, item, step.askedAt, sight)) return { kind: "done", item }
  if (sight.work === "none") return { kind: "end" }

  // 直した物が違えば、1 度だけ差し戻し直す
  const wrong = item === "revision" ? askingIn(sight) : undefined
  if (wrong) return step.nudgedAt === undefined ? { kind: "nudge", item, revise: wrong.id } : { kind: "end" }

  const times = item === "revision" ? REVISION_TIMES : ITEM_TIMES
  if (step.nudgedAt === undefined)
    return sight.now - Date.parse(step.askedAt) >= times.nudge ? { kind: "nudge", item } : { kind: "wait" }
  if (sight.now - Date.parse(step.nudgedAt) < times.giveUp) return { kind: "wait" }
  if (sight.blocked || isSilent(sight)) return { kind: "end", interrupted: "environment" }
  // 2 つ続けてできなければ、残りは頼まずに終える
  const before = TRIAL_ITEMS[at - 1]
  if (before && trial.progress[before]?.doneAt === undefined) return { kind: "end" }
  return goOn
}

// ワークフローの試験の次の一手: 何をするかは頼まず、AI がチケットを進めるのを待つ。OK を求めるか、自分で完了したら終わり。
// 時間切れや、手が止まったまま終えるときも、作った物は残す（report）
function nextWorkflowMove(startedAt: string, steps: WorkflowSteps, sight: TrialSight): NextMove {
  if (steps.finished) return { kind: "end" }
  if (sight.completed || askingIn(sight) !== undefined) return { kind: "report" }
  if (sight.work === "none") return { kind: "report" }
  if (sight.now - Date.parse(startedAt) >= WORKFLOW_MAX_MS) return { kind: "report" }
  const nudgedAt = Date.parse(steps.nudges.at(-1)?.at ?? startedAt)
  const answeredAt = Date.parse(steps.asked?.at ?? startedAt)
  if (sight.now - Math.max(sight.quietSince, nudgedAt, answeredAt) < QUIET_MS) return { kind: "wait" }
  // 催促は、質問の前と後に 1 度ずつ
  if (steps.nudges.length === 0 || nudgedAt < answeredAt) return { kind: "urge" }
  return sight.blocked || isSilent(sight) ? { kind: "end", interrupted: "environment" } : { kind: "report" }
}
