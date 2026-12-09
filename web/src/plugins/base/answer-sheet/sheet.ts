// アンサーシートの対象の定義（レコードの形）。アクションと認可ステップは index.ts
import { z } from "zod"
import type { CoreCatalog } from "../../../core/core-catalog"
import { fail } from "../../../core/errors"
import { idInText } from "../../../core/id-in-text"
import type { RecordReader } from "../../../core/record-source"
import { kit } from "../kit"
import { WORKROOM } from "../participant"

// 答えている・キャンセルした・取り下げた（サブミットすると消え、アンサー控えになる）
const STATES = ["answering", "cancelled", "withdrawn"] as const

// 利用者の直しの頼みの段: 頼んでいて、問うた AI が頼みの伝言・マークをまだ読んでいない（asked。まだ応えを待つ頼みの id を awaiting に持つ）か、
// 1 つでも読んだ（seen。読んで直している）
const FixRequestSchema = z.discriminatedUnion("stage", [
  z.strictObject({ stage: z.literal("asked"), awaiting: z.array(z.string().min(1)).min(1) }),
  z.strictObject({ stage: z.literal("seen") }),
])
export type FixRequest = z.output<typeof FixRequestSchema>

const AnswerSheetSchema = z.strictObject({
  id: z.string().min(1),
  book: z.string().min(1), // クエスチョンが入っているブック
  binder: z.string().min(1), // クエスチョン
  // クエスチョンのページのタイプ（開いた時のバインダの pageType。開いている間はクエスチョンのタイプが変わらないので、開いた時の事実として持つ。答えの指すアセットを、そのタイプの answer.assetsOf で数える）
  pageType: z.string().min(1),
  workroom: z.string().min(1), // 問うたワークルームの id（サブミットするときに、今の名前で送る）
  state: z.enum(STATES),
  answers: z.record(z.string(), z.unknown()), // ページの id → 答え
  // 利用者が問うた AI に問いの直しを頼んでいる（宛てた伝言かマークを付けた。fix-request.ts）。在る間は、利用者は答えられず、問うた AI だけがクエスチョンの中身を直せる。
  // 問うた AI が直し終わったと告げるか、利用者が頼むのをやめる（answer-sheet-fixed）か、AI が読む前に頼みが全部消えると無くす
  fixRequest: FixRequestSchema.optional(),
  openedAt: z.string(),
  settledAt: z.string().optional(),
})
export type AnswerSheet = z.output<typeof AnswerSheetSchema>

// ページのタイプ pageType の答え answer が指すアセット（タイプが assetsOf を書いていなければ無し。機能台帳に無いタイプは数えられないので投げる）
export function answerAssets(catalog: CoreCatalog, pageType: string, answer: unknown): readonly string[] {
  const def = catalog.pageTypes.get(pageType) ?? fail("E101", { id: pageType })
  return def.answer?.assetsOf ? def.answer.assetsOf(answer) : []
}

// シート sheet が、利用者の答えを待っているか（答えている途中か）
export const sheetAwaits = (sheet: Pick<AnswerSheet, "state">): boolean => sheet.state === "answering"

// シート sheet に、利用者が答えを書け、サブミットできるか（答えている途中で、問うた AI に直しを頼んでいない）
export const sheetTakesAnswers = (sheet: Pick<AnswerSheet, "state" | "fixRequest">): boolean =>
  sheetAwaits(sheet) && sheet.fixRequest === undefined

// 利用者が直しを頼んでいるシートの行に足す文
const FIX_ASKED =
  " (the user asks you to fix it: read the notes and marks to you on its pages (mark them read), fix it and then call answer-sheet-fixed, also when you only answered)"

// 参加した AI に添える、ワークルーム workroom が開いて答えを待つシートの文（読み口 read から。無ければ undefined）
function awaitingSheetsText(workroom: string, read: RecordReader): string | undefined {
  const lines = read.find(kit.name("answer-sheet"), [{ key: "workroom", eq: workroom }]).flatMap(r => {
    const sheet = AnswerSheetSchema.safeParse(r).data
    return sheet && sheetAwaits(sheet)
      ? [
          `- sheet ${idInText(sheet.id)}: question binder ${idInText(sheet.binder)} in book ${idInText(sheet.book)}${sheet.fixRequest ? FIX_ASKED : ""}`,
        ]
      : []
  })
  return lines.length > 0
    ? `Answer sheets your workroom opened that the user has not answered yet (the answers come to you as a message when the user submits them):\n${lines.join("\n")}`
    : undefined
}

export const ANSWER_SHEET = kit.defineSubject({
  id: "answer-sheet",
  title: "Answer sheet",
  aiDescription:
    "The user's answers to a question (a binder of question pages) while the user answers it, one for each time it is asked (open one with answer-sheet-open). You cannot read it: the answers come to you as a message when the user submits them (the sheet and its question then go, and the answers stay in an answer receipt with the same id, which you can read with read_records), and a message tells you when the user cancels it.",
  record: AnswerSheetSchema,
  // 問うたワークルーム（サブミットするときに今の名前を引く）
  refers: s => [{ subject: WORKROOM.id, id: s.workroom }],
  keys: {
    binder: { type: "text", of: s => s.binder },
    book: { type: "text", of: s => s.book },
    state: { type: "text", of: s => s.state },
    workroom: { type: "text", of: s => s.workroom },
  },
  // ビジターの窓にも渡す（問いのページで、サブミットした答えを読むだけで見せる）
  shownToVisitors: true,
  // クエスチョン（バインダ）が完全に消えたら、そのシートも core が同じ書き込みで消す
  boundEntry: "binder",
  // 答えが指すアセット（答えている途中に添えた画像も、起動したときの掃除で消さない）
  assetsOf: (record, catalog) => {
    const sheet = AnswerSheetSchema.parse(record)
    return Object.values(sheet.answers).flatMap(a => answerAssets(catalog, sheet.pageType, a))
  },
  // 参加した AI に、そのワークルームが開いて答えを待つシートを添える（出直した AI が、取り消された問いや答えを待つ問いを見分けるのに）
  aiJoinedWorkroomReads: [kit.name("answer-sheet")],
  aiJoinedWorkroom: awaitingSheetsText,
})
