// 試験の結果を AI に見せる形: 回から計算した点・判定・項目ごとの印と、断られた操作・AI の報告。点と判定はレコードに残さず、見せるたびに計算する。
// 合格の条件の言葉は見せず、満たした数だけを答える（同じ条件でもう一度試すときに、試される AI が先に読めてしまうため）
import { markOf, scoreOf, verdictOf } from "./grade"
import { TRIAL_ITEMS } from "./items"
import type { TrialRun, WorkflowRun } from "./trial"
import { conditionResultOf, sceneMarkOf, TRIED_SCENES, workflowScoreOf } from "./workflow-part"

export const runShown = (run: TrialRun) => ({
  startedAt: run.startedAt,
  endedAt: run.endedAt,
  score: scoreOf(run),
  verdict: verdictOf(run),
  items: Object.fromEntries(TRIAL_ITEMS.map(item => [item, markOf(run, item)])),
  nudged: TRIAL_ITEMS.filter(item => run.progress[item]?.nudgedAt !== undefined),
  refusals: run.refusals,
})

export const workflowRunShown = (run: WorkflowRun) => ({
  startedAt: run.startedAt,
  endedAt: run.endedAt,
  score: workflowScoreOf(run),
  scenes: Object.fromEntries(TRIED_SCENES.map(scene => [scene, sceneMarkOf(run, scene)])),
  conditions: { met: run.conditions.filter(c => conditionResultOf(run, c).met).length, all: run.conditions.length },
  nudges: run.steps.nudges.length,
  ...(run.steps.asked ? { question: run.steps.asked.question } : {}),
  ...(run.steps.finished ? { report: run.steps.finished.report, made: run.steps.finished.notice } : {}),
})

// 見せた値の意味（対象の定義の aiDescription に添える）
export const RUN_SHOWN_MEANS =
  "score (0 to 100), verdict (passed: it got through the basic flow; stumbled: it got through but stumbled; not-advised) and items (each item: passed, stumbled after a refusal or a nudge, failed, or unreached) are worked out from the run when you read it. refusals lists, for each item, the operations that were refused, with the reason."
export const WORKFLOW_RUN_SHOWN_MEANS =
  "score (0 to 100), scenes (each step of the workflow: passed, stumbled after a nudge, failed, or excluded: not tried) and conditions (how many of the user's conditions the report met; the conditions themselves are not told) are worked out from the run when you read it. question, report and made are what the AI on trial asked, reported and wrote."
