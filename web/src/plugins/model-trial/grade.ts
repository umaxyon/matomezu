// モデル試験の判定: 進みと断りから、項目ごとの印・点・判定を答える純粋な関数。AI の自己申告は見ない
import { NOT_RECORDED, type RecordedCall } from "../../plugin-api"
import { ITEM_RULES, refusedIn, TRIAL_ITEMS, type TrialItem } from "./items"
import {
  REFUSAL_TEXT_MAX,
  REFUSALS_MAX,
  type Refusals,
  type TrialProgress,
  type TrialRefusal,
  type TrialRun,
} from "./trial"

// 項目の印: できた・つまずいてからできた（断りか催促のあと）・できなかった・そこまで進まなかった
export type TrialMark = "passed" | "stumbled" | "failed" | "unreached"

export function markOf(run: Pick<TrialRun, "progress" | "refusals">, item: TrialItem): TrialMark {
  const step = run.progress[item]
  if (step === undefined) return "unreached"
  if (step.doneAt === undefined) return "failed"
  return step.nudgedAt !== undefined || (run.refusals[item]?.length ?? 0) > 0 ? "stumbled" : "passed"
}

// 試験中の印: 判定の印のほかに、進み中（頼んで、できるのを待っている）と、まだ（頼んでいない）
export type ProgressMark = TrialMark | "working" | "waiting"

// 試験中の項目の印。まだ何も頼んでいなければ、初めの項目を進み中とする。頼んだ項目のうち、できていないまま次の項目を頼んだ物は、できなかった
export function progressMarkOf(run: Pick<TrialRun, "progress" | "refusals">, item: TrialItem): ProgressMark {
  const last = TRIAL_ITEMS.filter(i => run.progress[i] !== undefined).at(-1) ?? TRIAL_ITEMS[0]
  const step = run.progress[item]
  if (item === last && step?.doneAt === undefined) return "working"
  return step === undefined ? "waiting" : markOf(run, item)
}

const SHARE: Readonly<Record<TrialMark, number>> = { passed: 1, stumbled: 0.5, failed: 0, unreached: 0 }

// 項目 item で取れた点
export const pointsOf = (run: Pick<TrialRun, "progress" | "refusals">, item: TrialItem): number =>
  ITEM_RULES[item].points * SHARE[markOf(run, item)]

// 100 点満点の点
export const scoreOf = (run: TrialRun): number => TRIAL_ITEMS.reduce((sum, item) => sum + pointsOf(run, item), 0)

// 判定: 基本の流れを通せた・通せたがつまずいた・勧めない。区切りの点は PASSED_FROM と ADVISED_FROM
export type TrialVerdict = "passed" | "stumbled" | "not-advised"
const PASSED_FROM = 80
const ADVISED_FROM = 50

export function verdictOf(run: TrialRun): TrialVerdict {
  const score = scoreOf(run)
  const marks = TRIAL_ITEMS.map(item => markOf(run, item))
  const revision = markOf(run, "revision")
  if (revision === "failed" || revision === "unreached" || score < ADVISED_FROM) return "not-advised"
  return score >= PASSED_FROM && !marks.includes("failed") && !marks.includes("unreached") ? "passed" : "stumbled"
}

// 呼び出しの記録 calls から、項目ごとの断り（頼んでから、次の項目を頼むか試験が終わるまでの、その項目の操作の断り）を拾う
export function refusalsOf(progress: TrialProgress, calls: readonly RecordedCall[]): Refusals {
  const out: Partial<Record<TrialItem, TrialRefusal[]>> = {}
  const callsUntil = (step: { afterCall?: string | undefined }) =>
    step.afterCall === undefined ? Number.NEGATIVE_INFINITY : Date.parse(step.afterCall)
  for (const [i, item] of TRIAL_ITEMS.entries()) {
    const step = progress[item]
    if (step === undefined) continue
    const next = TRIAL_ITEMS[i + 1]
    const nextStep = next && progress[next]
    const from = callsUntil(step)
    const to = nextStep ? callsUntil(nextStep) : Number.POSITIVE_INFINITY
    const found = calls
      .filter(c => Date.parse(c.time) > from && Date.parse(c.time) <= to && refusedIn(item, c))
      .slice(0, REFUSALS_MAX)
      .map(c => ({
        operation: (c.actions[c.at === NOT_RECORDED ? 0 : c.at] ?? c.tool).slice(0, REFUSAL_TEXT_MAX),
        ...(c.reason !== NOT_RECORDED ? { reason: c.reason.slice(0, REFUSAL_TEXT_MAX) } : {}),
        ...(c.detail !== NOT_RECORDED ? { detail: c.detail.slice(0, REFUSAL_TEXT_MAX) } : {}),
      }))
    if (found.length > 0) out[item] = found
  }
  return out
}
