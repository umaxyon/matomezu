// 試験会場が見せる物を決める純粋な関数: 試験を受けられる AI・始められない訳・結果の表の並び
import { aiProgramOf, NO_EFFORT, NO_MODEL, NO_OCCUPANT, type WorkroomRow } from "../base"
import { NO_SCORE, scoreOf } from "./grade"
import { shownRunOf, type Trial, type TrialResult, type TrialRun } from "./trial"

// 参加している AI 1 つ（ワークルームの行のうち、参加者とモデルが分かる物）
export interface Candidate {
  readonly participant: string
  readonly room: WorkroomRow["room"]
  readonly program: string
  readonly model: string
  readonly effort: string | typeof NO_EFFORT
}

export const candidatesOf = (rows: readonly WorkroomRow[]): Candidate[] =>
  rows.flatMap(({ participant, room, model, effort }) =>
    participant === NO_OCCUPANT || model === NO_MODEL || model === ""
      ? []
      : [{ participant: participant.id, room, program: aiProgramOf(participant.ai), model, effort }],
  )

// 参加している AI が居ないときの値
export const NOBODY: unique symbol = Symbol("nobody")

// 試験会場が選んでいる AI: 選んだ参加者 picked、試験中の AI、並びの先頭の順
export const chosenOf = (
  candidates: readonly Candidate[],
  trials: readonly Trial[],
  picked: string | undefined,
): Candidate | typeof NOBODY =>
  candidates.find(c => c.participant === picked) ??
  candidates.find(c => trials.some(t => t.participant === c.participant)) ??
  candidates[0] ??
  NOBODY

// AI を今試せるか: 作業の途中か、引き継ぐ作業が残っていれば試せない
export type Readiness = "ready" | "working" | "handing-over"
export const readinessOf = ({ room }: Candidate): Readiness =>
  room.work !== undefined ? "working" : room.handoffTarget !== undefined ? "handing-over" : "ready"

type ResultOwner = Pick<TrialResult, "program" | "model" | "effort">

// 結果 result が、AI c のプログラム・モデル・effort の物か
export const isResultOf = (result: ResultOwner, c: Candidate): boolean =>
  result.program === c.program &&
  result.model === c.model &&
  result.effort === (c.effort === NO_EFFORT ? undefined : c.effort)

// 結果 result が、試験 trial の回を持つ物か
export const isResultOfTrial = (result: ResultOwner, trial: Trial): boolean =>
  result.program === trial.program && result.model === trial.model && result.effort === trial.effort

// 結果の表の 1 行（run は表に出す回、present は参加している AI の物か）
export interface ResultRow {
  readonly result: TrialResult
  readonly run: TrialRun
  readonly score: number | typeof NO_SCORE
  readonly present: boolean
}

// 結果の表の並び: 選んでいる AI、ほかの参加している AI、ほかの順。同じ組の中は点の高い順（点の無い物は後ろ）、同じ点なら新しい順
export function resultRowsOf(
  results: readonly TrialResult[],
  candidates: readonly Candidate[],
  chosen: Candidate | typeof NOBODY,
): ResultRow[] {
  const rank = (row: ResultRow) => (chosen !== NOBODY && isResultOf(row.result, chosen) ? 0 : row.present ? 1 : 2)
  const points = (row: ResultRow) => (row.score === NO_SCORE ? -1 : row.score)
  return results
    .map((result): ResultRow => {
      const run = shownRunOf(result)
      return { result, run, score: scoreOf(run), present: candidates.some(c => isResultOf(result, c)) }
    })
    .sort(
      (a, b) => rank(a) - rank(b) || points(b) - points(a) || Date.parse(b.run.startedAt) - Date.parse(a.run.startedAt),
    )
}
