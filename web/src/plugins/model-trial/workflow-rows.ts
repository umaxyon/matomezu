// ワークフローの試験のダイアログが見せる物を決める純粋な関数: 結果の表の並びと、初めに入れておく条件
import { scoreOfWorkflow, shownRunOf, type Trial, type WorkflowResult, type WorkflowRun } from "./trial"
import { type Candidate, isResultOf, isResultOfTrial, NOBODY } from "./venue"
import type { Condition } from "./workflow-part"

// 結果 result が、ワークフローの試験 trial の回を持つ物か
export const isResultOfWorkflowTrial = (result: WorkflowResult, trial: Trial): boolean =>
  trial.workflow !== undefined &&
  result.project === trial.workflow.project &&
  result.text === trial.workflow.text &&
  isResultOfTrial(result, trial)

// このプロジェクトで最後に試したときの条件（まだ試していなければ空）
export function lastConditionsOf(results: readonly WorkflowResult[]): readonly Condition[] {
  const last = results
    .flatMap(r => r.runs.slice(0, 1))
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
  return last[0]?.conditions ?? []
}

// 結果の表の 1 行（run は表に出す回、present は参加している AI の物か）
export interface WorkflowRow {
  readonly result: WorkflowResult
  readonly run: WorkflowRun
  readonly score: number | undefined // 点の無い回（中断）だけなら undefined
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
    .map((result): WorkflowRow => {
      const run = shownRunOf(result)
      return { result, run, score: scoreOfWorkflow(run), present: candidates.some(c => isResultOf(result, c)) }
    })
    .sort((a, b) => rank(a) - rank(b) || Date.parse(b.run.startedAt) - Date.parse(a.run.startedAt))
}
