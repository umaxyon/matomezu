// モデル試験の結果（result。プログラム・モデル・effort の組ごと）と、ワークフローの試験の結果（workflow-result。プロジェクトと文の組ごとにも分ける）のレコードと、終わった回をそこに足す書き込み。
// 印・点・判定は残さず、進みと断りから毎回答える（grade.ts）
import { z } from "zod"
import { type ActionContext, REMOVED } from "../../plugin-api"
import { modelText, NO_EFFORT } from "../base"
import type { ArgsOfTrialEnd } from "./actions"
import { kit } from "./kit"
import type { Outcome } from "./request"
import { RUN_SHOWN_MEANS, runShown, WORKFLOW_RUN_SHOWN_MEANS, workflowRunShown } from "./shown"
import { EFFORT, MODEL, PROJECT, RunSchema, type Trial, WorkflowRunOf } from "./trial"

export const RUNS_MAX = 5 // 1 つの組に残す回の数（新しい順）

// 版 1 の結果は、点を付けなかった回（interrupted のある回）も持っていた。その回を除く（1 つも残らなければ、回の無い結果になり、表に出さない）
const isScored = (run: unknown): boolean => typeof run !== "object" || run === null || !("interrupted" in run)
export const scoredOnly = (result: unknown): unknown =>
  typeof result === "object" && result !== null && "runs" in result && Array.isArray(result.runs)
    ? { ...result, runs: result.runs.filter(isScored) }
    : result

// 結果の、最後に試した時点（回が 1 つも無ければ無い）
const triedAtOf = (r: { runs: readonly { startedAt: string }[] }): string | undefined => r.runs[0]?.startedAt
const triedAtRow = (r: Parameters<typeof triedAtOf>[0]) => {
  const triedAt = triedAtOf(r)
  return triedAt === undefined ? {} : { triedAt }
}

export const RESULT = kit.defineSubject({
  id: "result",
  title: "Model trial result",
  aiDescription: `The scored results of the model trials of one AI program, model and effort (runs: newest first). In a record in full, ${RUN_SHOWN_MEANS}`,
  version: 2,
  migrate: { 1: scoredOnly },
  record: z.strictObject({
    id: z.string().min(1),
    program: z.string().min(1),
    model: MODEL,
    effort: EFFORT.optional(),
    runs: z.array(RunSchema).max(RUNS_MAX), // 新しい順
  }),
  aiBrief: r => modelText(r.model, r.effort ?? NO_EFFORT),
  aiFull: r => ({ ...r, runs: r.runs.map(runShown) }),
  aiList: { order: { key: "triedAt", dir: "desc" }, limit: 20 },
  aiRow: r => ({ program: r.program, ...triedAtRow(r) }),
  keys: {
    triedAt: { type: "text", of: triedAtOf },
    program: { type: "text", of: r => r.program },
    model: { type: "text", of: r => r.model },
  },
})
export type TrialResult = z.output<typeof RESULT.record>

// ワークフローの試験の結果: プロジェクト・AI のプログラム・モデル・effort・文の組ごと
export const WORKFLOW_RESULT = kit.defineSubject({
  id: "workflow-result",
  title: "Workflow trial result",
  aiDescription: `The scored results of the trials of a project's workflow with one AI program, model and effort (runs: newest first; text tells one wording of the workflow from another). In a record in full, ${WORKFLOW_RUN_SHOWN_MEANS}`,
  version: 2,
  migrate: { 1: scoredOnly },
  record: z.strictObject({
    id: z.string().min(1),
    project: z.string().min(1),
    program: z.string().min(1),
    model: MODEL,
    effort: EFFORT.optional(),
    text: z.string().min(1), // 試した文を見分ける値
    runs: z.array(WorkflowRunOf).max(RUNS_MAX), // 新しい順
  }),
  aiBrief: r => modelText(r.model, r.effort ?? NO_EFFORT),
  aiFull: r => ({ ...r, runs: r.runs.map(workflowRunShown) }),
  aiList: { order: { key: "triedAt", dir: "desc" }, limit: 20 },
  aiRow: r => ({ project: r.project, program: r.program, ...triedAtRow(r) }),
  keys: { project: { type: "text", of: r => r.project }, triedAt: { type: "text", of: triedAtOf } },
  refers: r => [{ subject: PROJECT, id: r.project }],
  boundRecords: [
    { subject: PROJECT, reads: gone => ({ where: [{ key: "project", eq: gone }] }), without: () => REMOVED },
  ],
})
export type WorkflowResult = z.output<typeof WORKFLOW_RESULT.record>

type EndContext = Pick<ActionContext, "records" | "keys" | "newId">
type Who = Pick<Trial, "program" | "model" | "effort">

// 種類 subject の、読んだレコードのうち形の合う物
export const recordsOf = <T>(ctx: Pick<ActionContext, "records">, subject: { id: string; record: z.ZodType<T> }): T[] =>
  Object.values((ctx.records as Record<string, Record<string, unknown>> | undefined)?.[subject.id] ?? {}).flatMap(r => {
    const read = subject.record.safeParse(r)
    return read.success ? [read.data] : []
  })

const sameWho = (a: Who, b: Who) => a.program === b.program && a.model === b.model && a.effort === b.effort

const whoOf = ({ program, model, effort }: Who) => ({ program, model, ...(effort === undefined ? {} : { effort }) })

// 試験 trial が時点 endedAt に終わった、その終わり
export function outcomeOf(trial: Trial, args: ArgsOfTrialEnd, endedAt: string): Outcome {
  if (args.interrupted !== undefined) return { kind: "interrupted", why: args.interrupted }
  const times = { startedAt: trial.startedAt, endedAt }
  if (!trial.workflow)
    return { kind: "model", ...whoOf(trial), run: { ...times, progress: trial.progress, refusals: args.refusals } }
  const { scenes, conditions, steps } = trial.workflow
  const run = { ...times, scenes, conditions, steps, received: args.received ?? ("not-before" as const) }
  return { kind: "workflow", ...whoOf(trial), run }
}

// モデル試験の回を足した書き込み
export function withModelRun(ctx: EndContext, ended: Extract<Outcome, { kind: "model" }>) {
  const before = recordsOf(ctx, RESULT).find(r => sameWho(r, ended))
  const record: TrialResult = {
    id: before?.id ?? ctx.newId(),
    ...whoOf(ended),
    runs: [ended.run, ...(before?.runs ?? [])].slice(0, RUNS_MAX),
  }
  return { others: [{ subject: RESULT.id, id: record.id, record }], result: { result: record.id } }
}

// ワークフローの試験の回を、このホストのプロジェクト project の文 text の結果に足した書き込み（プロジェクトが消えていれば undefined）
export function withWorkflowRun(
  ctx: EndContext,
  { project, text, ...ended }: Extract<Outcome, { kind: "workflow" }> & { project: string; text: string },
) {
  if (!(project in (ctx.keys?.[PROJECT] ?? {}))) return undefined
  const before = recordsOf(ctx, WORKFLOW_RESULT).find(
    r => r.project === project && r.text === text && sameWho(r, ended),
  )
  const record: WorkflowResult = {
    id: before?.id ?? ctx.newId(),
    project,
    ...whoOf(ended),
    text,
    runs: [ended.run, ...(before?.runs ?? [])].slice(0, RUNS_MAX),
  }
  return { others: [{ subject: WORKFLOW_RESULT.id, id: record.id, record }], result: { result: record.id } }
}
