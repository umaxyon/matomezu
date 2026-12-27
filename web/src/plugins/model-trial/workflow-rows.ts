// ワークフローの試験のダイアログと試験会場が見せる物を決める純粋な関数: 結果の表の並びと、初めに入れておく条件と、終わった試験の結果の在り処
import type { ArrivedTrial } from "./request"
import type { WorkflowResult } from "./results"
import type { Trial, WorkflowRun } from "./trial"
import { type Candidate, isResultOf, isResultOfTrial, NOBODY, resultWithRunOf } from "./venue"
import { type Condition, workflowScoreOf } from "./workflow-part"

// 結果 result が、ワークフローの試験 trial の回を持つ物か
export const isResultOfWorkflowTrial = (result: WorkflowResult, trial: Trial): boolean =>
  trial.workflow !== undefined &&
  result.project === trial.workflow.project &&
  result.text === trial.workflow.text &&
  isResultOfTrial(result, trial)

// 終わった試験: 頼んだホストへ結果を返した物か、結果 result の、startedAt に始めた回
export type EndedWorkflow =
  | { readonly kind: "returned" }
  | { readonly kind: "kept"; readonly result: string; readonly startedAt: string }

// 終わったワークフローの試験 trial の、点の付いた結果の在り処（点が付かずに終わったら undefined）。arrived は届いた試験の全部
export function endedWorkflowOf(
  trial: Trial,
  results: readonly WorkflowResult[],
  arrived: readonly ArrivedTrial[],
): EndedWorkflow | undefined {
  const { origin } = trial
  if (origin?.kind === "arrived") {
    const state = arrived.find(a => a.id === origin.id)?.state
    return state?.kind === "returning" && state.returned.kind === "workflow" ? { kind: "returned" } : undefined
  }
  const result = resultWithRunOf(results, trial, isResultOfWorkflowTrial)
  return result && { kind: "kept", result: result.id, startedAt: trial.startedAt }
}

// このプロジェクトで最後に試したときの条件（まだ試していなければ空）
export function lastConditionsOf(results: readonly WorkflowResult[]): readonly Condition[] {
  const last = results
    .flatMap(r => r.runs.slice(0, 1))
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
  return last[0]?.conditions ?? []
}

// 結果の表の 1 行（run は最後の回、present は参加している AI の物か）
export interface WorkflowRow {
  readonly result: WorkflowResult
  readonly run: WorkflowRun
  readonly score: number
  readonly present: boolean
}

// 結果の表の並び: 選んでいる AI、ほかの参加している AI、ほかの順。同じ組の中は新しい順（文を変える前と後を続けて見られる）
export function workflowRowsOf(
  results: readonly WorkflowResult[],
  candidates: readonly Candidate[],
  chosen: Candidate | typeof NOBODY,
): WorkflowRow[] {
  const rank = (row: WorkflowRow) => (chosen !== NOBODY && isResultOf(row.result, chosen) ? 0 : row.present ? 1 : 2)
  return results
    .flatMap((result): WorkflowRow[] => {
      const run = result.runs[0]
      return run
        ? [{ result, run, score: workflowScoreOf(run), present: candidates.some(c => isResultOf(result, c)) }]
        : []
    })
    .sort((a, b) => rank(a) - rank(b) || Date.parse(b.run.startedAt) - Date.parse(a.run.startedAt))
}
