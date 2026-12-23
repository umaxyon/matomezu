// モデル試験のレコード: 進行中の試験（trial。在る間だけ、常駐がその参加者の呼び出しの記録を持つ）と、
// プログラム・モデル・effort の組ごとの結果（result）。印・点・判定は残さず、進みと断りから毎回答える（grade.ts）
import { z } from "zod"
import type { SubjectId } from "../../plugin-api"
import { TRIAL_ITEMS, type TrialItem } from "./items"
import { kit } from "./kit"

export const REFUSALS_MAX = 5 // 1 つの項目に残す断りの数
export const REFUSAL_TEXT_MAX = 600 // 断りの文の字数
export const RUNS_MAX = 5 // 1 つの組に残す回の数（新しい順）

// 項目 1 つの進み: 頼んだ時点・催促した時点（催促したときだけ）・できた時点（できたときだけ）と、
// 頼んだときまでの最後の呼び出しの時点（常駐の時計。窓の時計とずれていても、断りを項目に分けられる。まだ呼び出しが無ければ無い）
const StepSchema = z.strictObject({
  askedAt: z.string(),
  nudgedAt: z.string().optional(),
  doneAt: z.string().optional(),
  afterCall: z.string().optional(),
})
const ProgressSchema = z.partialRecord(z.enum(TRIAL_ITEMS), StepSchema)
export type TrialProgress = z.output<typeof ProgressSchema>

// 断り 1 つ: 断られた操作（アクションの id か、MCP 公開ツールの名前）と、理由と説明
const RefusalSchema = z.strictObject({
  operation: z.string().min(1).max(REFUSAL_TEXT_MAX),
  reason: z.string().max(REFUSAL_TEXT_MAX).optional(),
  detail: z.string().max(REFUSAL_TEXT_MAX).optional(),
})
export type TrialRefusal = z.output<typeof RefusalSchema>
export const RefusalsSchema = z.partialRecord(z.enum(TRIAL_ITEMS), z.array(RefusalSchema).min(1).max(REFUSALS_MAX))
export type Refusals = z.output<typeof RefusalsSchema>

// 点を付けずに終えた訳: 利用者が止めた・窓が閉じた・AI が外れた・AI にほかの作業が入った・途中でモデルか effort が替わった・環境のせいで止まった（許可待ち・利用上限・つながりが切れた）
export const INTERRUPTIONS = [
  "stopped",
  "window-closed",
  "participant-left",
  "other-work",
  "model-changed",
  "environment",
] as const

export const MODEL = z.string().min(1).max(80)
export const EFFORT = z.string().min(1).max(40)

export const PROJECT = "@matomezu/taskboard:project" satisfies SubjectId
export const TICKET = "@matomezu/taskboard:ticket" satisfies SubjectId

export const TRIAL = kit.defineSubject({
  id: "trial",
  title: "Model trial",
  aiDescription: "A model trial that is running for a participant.",
  role: "recorded-calls",
  record: z.strictObject({
    id: z.string().min(1),
    participant: z.string().min(1), // 試験を受ける参加者（常駐が、この参加者の呼び出しを記録する）
    workroom: z.string().min(1), // 始めたときのワークルーム
    project: z.string().min(1), // 試験用プロジェクト（試験を終えるときに消す）
    ticket: z.string().min(1), // 試験のチケット（始めたとき、ワークルームの今の作業）
    program: z.string().min(1), // AI のプログラム（版は除く）
    model: MODEL,
    effort: EFFORT.optional(), // 分からないか、effort の無いモデルなら無い
    startedAt: z.string(),
    earlierSheets: z.array(z.string().min(1)), // 始めたとき、もう答えを待っていたワークルームのシート（試験の物でないので、画面は答えない）
    progress: ProgressSchema,
  }),
  refers: t => [
    { subject: PROJECT, id: t.project },
    { subject: TICKET, id: t.ticket },
  ],
  keys: { participant: { type: "text", of: t => t.participant }, ticket: { type: "text", of: t => t.ticket } },
  // 試験のチケットの作業には、催促を送らない（手を止めた AI への催促は、試験を進める窓が行い、進みに残す）
  aiNudgeRules: {
    reads: [kit.name("trial")],
    rulesFor: (_workroom, work, read) => {
      const trying =
        work.subject === TICKET && read.find(kit.name("trial"), [{ key: "ticket", eq: work.id }]).length > 0
      return { merge: !trying, goOn: !trying, worktree: !trying }
    },
  },
})
export type Trial = z.output<typeof TRIAL.record>

const RunSchema = z.strictObject({
  startedAt: z.string(),
  endedAt: z.string(),
  progress: ProgressSchema,
  refusals: RefusalsSchema,
  interrupted: z.enum(INTERRUPTIONS).optional(), // 点を付けない回だけ
})
export type TrialRun = z.output<typeof RunSchema>

export const RESULT = kit.defineSubject({
  id: "result",
  title: "Model trial result",
  aiDescription: "The results of the model trials of one AI program, model and effort.",
  record: z.strictObject({
    id: z.string().min(1),
    program: z.string().min(1),
    model: MODEL,
    effort: EFFORT.optional(),
    runs: z.array(RunSchema).min(1).max(RUNS_MAX), // 新しい順
  }),
  keys: {
    program: { type: "text", of: r => r.program },
    model: { type: "text", of: r => r.model },
  },
})
export type TrialResult = z.output<typeof RESULT.record>

// 結果の表に出す回: 点の付いた最後の回（1 つも無ければ、最後の回）
export const shownRunOf = (result: TrialResult): TrialRun =>
  result.runs.find(run => run.interrupted === undefined) ?? (result.runs[0] as TrialRun)

// 試験を受けている AI のモデルと effort（分からないか、effort の無いモデルなら無い）
export type Running = Pick<Trial, "model" | "effort">

// 試験 trial の結果を残すモデルと effort: 始めたときの名前は、AI のフックがまだ知らせていなければ AI が名乗った物なので、
// 2 つ目の項目を頼むまでは今の now に合わせる。そのあとは、分からなかった effort だけを足す
export const runningOf = (trial: Trial, now: Running): Running =>
  trial.progress[TRIAL_ITEMS[1]] === undefined ? now : { model: trial.model, effort: trial.effort ?? now.effort }

// 途中でモデルか effort が替わったか（どのモデルの点か言えなくなる）
export const isSwitched = (trial: Trial, now: Running): boolean => {
  const kept = runningOf(trial, now)
  return now.model !== kept.model || (now.effort !== undefined && now.effort !== kept.effort)
}

// 項目 item を今頼めるか: まだ頼んでいず、前の項目を全部頼み終えている
export const isNextItem = (progress: TrialProgress, item: TrialItem): boolean =>
  TRIAL_ITEMS.find(i => progress[i] === undefined) === item
