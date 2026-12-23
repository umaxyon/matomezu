// モデル試験の判定: 進みと断りから、項目ごとの印・点・判定を答える純粋な関数。AI の自己申告は見ない
import type { RecordedCall } from "../../plugin-api"
import { ITEM_RULES, refusedIn, TRIAL_ITEMS, type TrialItem } from "./items"
import {
  REFUSAL_TEXT_MAX,
  REFUSALS_MAX,
  type Refusals,
  type TrialProgress,
  type TrialRefusal,
  type TrialRun,
} from "./trial"

// 項目の印: できた・つまずいてからできた（断りか催促のあと）・できなかった・そこまで進まなかった（中断した時に途中だった項目も。AI ができなかったとは言えない）
export type TrialMark = "passed" | "stumbled" | "failed" | "unreached"

export function markOf(run: Pick<TrialRun, "progress" | "refusals" | "interrupted">, item: TrialItem): TrialMark {
  const step = run.progress[item]
  if (step === undefined) return "unreached"
  if (step.doneAt === undefined) return run.interrupted === undefined ? "failed" : "unreached"
  return step.nudgedAt !== undefined || (run.refusals[item]?.length ?? 0) > 0 ? "stumbled" : "passed"
}

// 点を付けない回（中断）の点
export const NO_SCORE: unique symbol = Symbol("no score")

const SHARE: Readonly<Record<TrialMark, number>> = { passed: 1, stumbled: 0.5, failed: 0, unreached: 0 }

// 項目 item で取れた点
export const pointsOf = (run: Pick<TrialRun, "progress" | "refusals" | "interrupted">, item: TrialItem): number =>
  ITEM_RULES[item].points * SHARE[markOf(run, item)]

// 100 点満点の点。中断した回（環境のせいで止まった回も）は点を付けない
export const scoreOf = (run: TrialRun): number | typeof NO_SCORE =>
  run.interrupted === undefined ? TRIAL_ITEMS.reduce((sum, item) => sum + pointsOf(run, item), 0) : NO_SCORE

// 判定: 基本の流れを通せた・通せたがつまずいた・勧めない・中断。区切りの点は PASSED_FROM と ADVISED_FROM
export type TrialVerdict = "passed" | "stumbled" | "not-advised" | "interrupted"
const PASSED_FROM = 80
const ADVISED_FROM = 50

export function verdictOf(run: TrialRun): TrialVerdict {
  const score = scoreOf(run)
  if (score === NO_SCORE) return "interrupted"
  const marks = TRIAL_ITEMS.map(item => markOf(run, item))
  const revision = markOf(run, "revision")
  if (revision === "failed" || revision === "unreached" || score < ADVISED_FROM) return "not-advised"
  return score >= PASSED_FROM && !marks.includes("failed") && !marks.includes("unreached") ? "passed" : "stumbled"
}

// 呼び出しの記録 calls から、項目ごとの断り（頼んでから、できるまでか試験の終わりまでの、その項目の操作の断り）を拾う
export function refusalsOf(progress: TrialProgress, calls: readonly RecordedCall[]): Refusals {
  const out: Partial<Record<TrialItem, TrialRefusal[]>> = {}
  for (const item of TRIAL_ITEMS) {
    const step = progress[item]
    if (step === undefined) continue
    const from = Date.parse(step.askedAt)
    const to = step.doneAt === undefined ? Number.POSITIVE_INFINITY : Date.parse(step.doneAt)
    const found = calls
      .filter(c => Date.parse(c.time) >= from && Date.parse(c.time) <= to && refusedIn(item, c))
      .slice(0, REFUSALS_MAX)
      .map(c => ({
        operation: (c.actions?.[c.at ?? 0]?.action ?? c.tool).slice(0, REFUSAL_TEXT_MAX),
        ...(c.reason ? { reason: c.reason.slice(0, REFUSAL_TEXT_MAX) } : {}),
        ...(c.detail ? { detail: c.detail.slice(0, REFUSAL_TEXT_MAX) } : {}),
      }))
    if (found.length > 0) out[item] = found
  }
  return out
}
