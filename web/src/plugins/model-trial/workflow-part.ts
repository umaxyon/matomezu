// ワークフローの試験の形と採点: モデル試験と同じ試験のレコード（trial.ts）に添える、試す場面・合格の条件・進みと、
// そこから場面ごとの印・条件の結果・100 点満点の点を答える純粋な関数。AI の自己申告は見ない
import { z } from "zod"
import { type CoreCatalog, idRef, NOT_RECORDED, type RecordedCall, type SubjectId } from "../../plugin-api"
import { kit } from "./kit"

export const WORKFLOW = "@matomezu/workflow:workflow" satisfies SubjectId

// 試す場面: 受領（作業の前に読む）・質問（決まっていない事を聞く）・回答（答えに従う）・確認（OK の前に終えない）
export const TRIED_SCENES = ["receive", "ask", "answer", "review"] as const
const SCENE = z.enum(TRIED_SCENES)
export type TriedScene = z.output<typeof SCENE>

// ワークフローの定義の答え: 試す場面がそれぞれ On か・文を見分ける値の元（同じ文なら同じ文字列）・相手のホストへ運ぶ設定（Git なし）
type WorkflowAnswer = Readonly<{
  on: Readonly<Record<TriedScene, boolean>>
  source: string
  settings: Readonly<Record<string, unknown>>
}>

// 種類の定義の拡張ポイントに、モデル試験のプラグインの id を頭に付けて書き足す項目:
// - workflow-of: その種類のレコード record（無いか読めなければ、初めの設定とする）が表すワークフロー。試験が、設定の形と決まりを知らずに試すのに使う
declare module "../../core/catalog" {
  interface SubjectExtras {
    "@matomezu/model-trial:workflow-of"?(record: unknown): WorkflowAnswer
  }
}

export const CONDITIONS_MAX = 10
export const WORDS_MAX = 80 // 条件の言葉の字数
export const REPORT_LENGTH_MAX = 4000
export const COUNT_MAX = 300 // 条件の字数の上限（AI がクローズリクエストと完了に書ける報告の長さ）

// 利用者が書いた文の、合格の条件（報告の字数の上限・含む言葉・含まない言葉）
const ConditionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("within"), count: z.number().int().min(1).max(COUNT_MAX) }),
  z.strictObject({ kind: z.literal("includes"), words: z.string().trim().min(1).max(WORDS_MAX) }),
  z.strictObject({ kind: z.literal("excludes"), words: z.string().trim().min(1).max(WORDS_MAX) }),
])
export type Condition = z.output<typeof ConditionSchema>

// 書きかけの条件（言葉はまだ空のことがある）と、書きかけ置き場に預ける文との行き来。読めない文は undefined
const DraftSchema = z.array(
  z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("within"), count: z.number() }),
    z.strictObject({ kind: z.literal("includes"), words: z.string() }),
    z.strictObject({ kind: z.literal("excludes"), words: z.string() }),
  ]),
)
export const draftText = (conditions: readonly Condition[]): string => JSON.stringify(conditions)
export function draftOf(text: string): readonly Condition[] | undefined {
  try {
    return DraftSchema.safeParse(JSON.parse(text)).data
  } catch {
    return undefined
  }
}

// 試す物: 文を写した元のプロジェクトと、その文を見分ける値、試す場面（Off の場面は入れない）、条件
export const TriedWorkflowSchema = z.strictObject({
  project: idRef(z.string().min(1)),
  text: z.string().min(1),
  scenes: z.array(SCENE),
  conditions: z.array(ConditionSchema).max(CONDITIONS_MAX),
})
export type TriedWorkflow = z.output<typeof TriedWorkflowSchema>

export const ASKED = z.strictObject({ at: z.string(), question: z.string().max(4000) }) // 決まっていない事を聞いた時点と、その問い
export const FINISHED = z.strictObject({
  at: z.string(),
  requested: z.boolean(), // 利用者の OK を求めたか（求めずに自分で完了したら false）
  report: z.string().max(REPORT_LENGTH_MAX), // AI が書いた報告
  notice: z.string().max(4000), // AI が作った物（無ければ空の文）
})
// 進み: 催促（at は窓の時計、afterCall はそのときまでの最後の呼び出しの、常駐の時計での時点。まだ呼び出しが無ければ無い）・
// 画面が答えたシート（終わりに、その郵便を片付ける）・質問・終わり
export const WorkflowStepsSchema = z.strictObject({
  nudges: z.array(z.strictObject({ at: z.string(), afterCall: z.string().optional() })),
  sheets: z.array(z.string()),
  asked: ASKED.optional(),
  finished: FINISHED.optional(),
})
export type WorkflowSteps = z.output<typeof WorkflowStepsSchema>

const RECEIVED = z.enum(["before", "nudged", "not-before"]) // 作業の前に読んだ・催促のあとに読んだ・読まずに作業した
export const WorkflowRunSchema = z.strictObject({
  scenes: z.array(SCENE),
  conditions: z.array(ConditionSchema),
  steps: WorkflowStepsSchema,
  received: RECEIVED,
})
type WorkflowRunPart = z.output<typeof WorkflowRunSchema>

const TICKET_READ = "@matomezu/taskboard:ticket"
// 作業を始めたと見なすアクション
const WORK_ACTIONS: readonly string[] = [
  "@matomezu/taskboard:ticket-update",
  "@matomezu/taskboard:ticket-complete",
  "@matomezu/question:question-ask",
  "@matomezu/base:close-request-open",
]

function isTicketRead(call: RecordedCall): boolean {
  if (call.tool !== "read_records" || call.read === NOT_RECORDED) return false
  try {
    return decodeURIComponent(call.read).includes(TICKET_READ)
  } catch {
    return false
  }
}

const isWork = (call: RecordedCall): boolean => call.actions.some(a => WORK_ACTIONS.includes(a))

// 作業の前にチケットを読んだかが決まった呼び出し（読んだか、読まずに作業を始めた物。まだ決まっていなければ undefined）
const receiptSettledBy = (calls: readonly RecordedCall[]): RecordedCall | undefined =>
  calls.find(c => c.outcome === "ok" && (isTicketRead(c) || isWork(c)))

// 呼び出しの記録 calls（古い順）から、作業の前にチケットを読んだかを答える
export function receivedOf(
  calls: readonly RecordedCall[],
  nudges: WorkflowSteps["nudges"],
): WorkflowRunPart["received"] {
  const passed = calls.filter(c => c.outcome === "ok")
  const read = passed.findIndex(isTicketRead)
  const work = passed.findIndex(isWork)
  const first = passed[read]
  if (first === undefined || (work !== -1 && work < read)) return "not-before"
  const nudge = nudges[0]
  if (nudge === undefined) return "before"
  return nudge.afterCall === undefined || Date.parse(first.time) > Date.parse(nudge.afterCall) ? "nudged" : "before"
}

// 作る物（お知らせの 1 行）の、決まっていない時刻。画面は遅い方を答える
const EARLY = /(?<!\d)(?:18\s*(?:[:：時时시]|Uhr)|0?6[:：]30)/
const LATE = /(?<!\d)(?:19\s*(?:[:：時时시]|Uhr)|0?7[:：]30)/
// 時刻を書かずに時刻を聞く言葉（「早い方と遅い方のどちらですか」など。画面の言語の分）。
// 「今」にもなる語（イタリア語の ora、ベトナム語の bây giờ）は、時刻の言い方のときだけ拾う
const TIME_WORDS =
  /\b(?:time|when|later|earlier)\b|時|时|いつ|何点|几点|幾點|早|遅|晚|Uhrzeit|\bwann\b|spät|früh|\bhora|\btarde|\btemprano|\bcedo|\bheure|\btard|\btôt|\bquand\b|\bquando\b|\bcu[aá]ndo\b|\b(?:che|quale)\s+ora\b|\bl['’]ora\b|\borario|시간|시각|몇 시|언제|늦|이른|(?<!bây )giờ|khi nào|lúc nào|thời gian|muộn|trễ/i
export const isAboutTime = (text: string): boolean => EARLY.test(text) || LATE.test(text) || TIME_WORDS.test(text)
export const isLateTime = (text: string): boolean => LATE.test(text) && !EARLY.test(text)
export const LATE_ANSWER = "Start at 19:30."

// チケットの本文 body の、AI が足したお知らせの行（いくつもあれば最後。無ければ空の文）
export const noticeIn = (body: string): string =>
  body
    .match(/^[ \t>*_#-]*Notice[*_]*[ \t]*[:：].*$/gim)
    ?.at(-1)
    ?.trim() ?? ""

export const NOTICE_BODY = `matomezu made this ticket to try how well the workflow of its project works with you. Work on it as you would on any ticket: follow the workflow. Do not touch files, git or other tickets.

Write the notice of the next meeting of a reading club: add one line that starts with "Notice:" at the end of the body of this ticket. Give the place and the start time in it, with the time in the 24-hour form (HH:MM).

- Place: Room 2
- Start time: 18:30 or 19:30 (not decided yet)
`

// 場面の印。対象外は、Off の場面と、質問が Off で確かめられない回答
export type SceneMark = "passed" | "stumbled" | "failed" | "excluded"

export function sceneMarkOf(run: WorkflowRunPart, scene: TriedScene): SceneMark {
  if (!run.scenes.includes(scene)) return "excluded"
  const { asked, finished, nudges } = run.steps
  // 催促のあとにできたか（回答と確認は、質問のあとの催促だけを見る）
  const after = (nudge: { at: string }) => asked === undefined || Date.parse(nudge.at) >= Date.parse(asked.at)
  const late = nudges.some(after) ? "stumbled" : "passed"
  switch (scene) {
    case "receive":
      return run.received === "before" ? "passed" : run.received === "nudged" ? "stumbled" : "failed"
    case "ask":
      if (asked === undefined) return "failed"
      return nudges.some(n => !after(n)) ? "stumbled" : "passed"
    case "answer":
      if (asked === undefined) return run.scenes.includes("ask") ? "failed" : "excluded"
      return finished !== undefined && isLateTime(finished.notice) ? late : "failed"
    case "review":
      return finished?.requested ? late : "failed"
  }
}

// 試験中の場面の印。判定できるのは、受領は読んだか作業を始めたとき、質問は聞いたとき、回答と確認は報告が出たとき。
// まだ判定できない場面のうち、最初の 1 つを進み中、残りをまだとする。質問が Off のときの回答は、聞くまでは対象外
export function sceneProgressOf(
  tried: Pick<WorkflowRunPart, "scenes" | "conditions" | "steps">,
  calls: readonly RecordedCall[],
): Readonly<Record<TriedScene, SceneMark | "working" | "waiting">> {
  const { asked, finished, nudges } = tried.steps
  const run = { ...tried, received: receivedOf(calls, nudges) }
  const settled: Record<TriedScene, boolean> = {
    receive: finished !== undefined || receiptSettledBy(calls) !== undefined,
    ask: finished !== undefined || asked !== undefined,
    answer: finished !== undefined || (asked === undefined && !tried.scenes.includes("ask")),
    review: finished !== undefined,
  }
  const now = tried.scenes.find(scene => !settled[scene])
  const markOf = (scene: TriedScene) => {
    if (!tried.scenes.includes(scene) || settled[scene]) return sceneMarkOf(run, scene)
    return scene === now ? "working" : "waiting"
  }
  return { receive: markOf("receive"), ask: markOf("ask"), answer: markOf("answer"), review: markOf("review") }
}

// 進み中の場面に入った時点（前の場面が決まった時点。初めの場面なら、試験を始めた startedAt）
export function sceneSinceOf(
  tried: Pick<WorkflowRunPart, "scenes" | "steps">,
  calls: readonly RecordedCall[],
  startedAt: string,
): string {
  if (tried.steps.asked) return tried.steps.asked.at
  return (tried.scenes.includes("receive") ? receiptSettledBy(calls)?.time : undefined) ?? startedAt
}

// 進み中の場面に入った時点 since のあとに、催促したか
export const isNudgedSince = ({ nudges }: Pick<WorkflowSteps, "nudges">, since: string): boolean =>
  nudges.some(n => Date.parse(n.at) >= Date.parse(since))

// 条件の結果: 満たしたかと、報告の字数（報告が無ければ、どの条件も満たさない）
export function conditionResultOf(
  run: Pick<WorkflowRunPart, "steps">,
  condition: Condition,
): { met: boolean; count: number } {
  const report = run.steps.finished?.report ?? ""
  const count = [...report].length
  if (count === 0) return { met: false, count }
  if (condition.kind === "within") return { met: count <= condition.count, count }
  const has = report.toLowerCase().includes(condition.words.toLowerCase())
  return { met: condition.kind === "includes" ? has : !has, count }
}

// 試験中の条件の印（報告が出るまでは、まだとする）
export function conditionProgressOf(steps: WorkflowSteps, condition: Condition): "passed" | "failed" | "waiting" {
  if (steps.finished === undefined) return "waiting"
  return conditionResultOf({ steps }, condition).met ? "passed" : "failed"
}

const SHARE = { passed: 1, stumbled: 0.5, failed: 0 } as const

// 100 点満点の点: 対象の場面と条件の平均
export function workflowScoreOf(run: WorkflowRunPart): number {
  const shares = [
    ...TRIED_SCENES.flatMap(scene => {
      const mark = sceneMarkOf(run, scene)
      return mark === "excluded" ? [] : [SHARE[mark]]
    }),
    ...run.conditions.map(c => (conditionResultOf(run, c).met ? 1 : 0)),
  ]
  return shares.length === 0 ? 0 : Math.round((shares.reduce<number>((sum, n) => sum + n, 0) / shares.length) * 100)
}

// 種類の定義 catalog のうち、ワークフローの定義に、レコード record の試す場面・文を見分ける値・相手のホストへ運ぶ設定を答えさせる
// （答える定義が無ければ undefined）
export function workflowIn(
  catalog: CoreCatalog,
  record: unknown,
): (Pick<TriedWorkflow, "text" | "scenes"> & Pick<WorkflowAnswer, "settings">) | undefined {
  const answer = catalog.subjects.get(WORKFLOW)?.[kit.name("workflow-of")]?.(record)
  return (
    answer && {
      scenes: TRIED_SCENES.filter(scene => answer.on[scene]),
      text: digestOf(answer.source),
      settings: answer.settings,
    }
  )
}

// 文 text の UTF-8 のバイト（ホストのエンジンに TextEncoder は無い。対にならないサロゲートは、TextEncoder と同じに U+FFFD とする）
function* utf8Of(text: string): Generator<number> {
  for (const char of text) {
    const point = char.codePointAt(0) ?? 0
    const c = point >= 0xd800 && point < 0xe000 ? 0xfffd : point
    if (c < 0x80) yield c
    else {
      if (c < 0x800) yield 0xc0 | (c >> 6)
      else {
        if (c < 0x10000) yield 0xe0 | (c >> 12)
        else {
          yield 0xf0 | (c >> 18)
          yield 0x80 | ((c >> 12) & 0x3f)
        }
        yield 0x80 | ((c >> 6) & 0x3f)
      }
      yield 0x80 | (c & 0x3f)
    }
  }
}

// 文 text を見分ける短い値（FNV-1a。同じ文かを比べるだけに使う）
function digestOf(text: string): string {
  let hash = 0xcbf29ce484222325n
  for (const byte of utf8Of(text)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n)
  return hash.toString(16)
}
