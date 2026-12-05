// アンサー控えの対象の定義（レコードの形）: サブミットすると、同じ書き込みでアンサーシートが消え、同じ id でできる。問うたワークルームへ送った答えを残し、作ったあとは変えない。
// アンサーシートは途中の答えを持つので AI に見せず、サブミットした答えはこちらで見せる（出直した AI が読み直す）
import { z } from "zod"
import { idInText } from "../../../core/id-in-text"
import type { RecordReader } from "../../../core/record-source"
import { kit } from "../kit"
import { WORKROOM } from "../participant"
import type { AnswerSheet } from "./sheet"

// AI に送った答えの 1 つ: クエスチョンのページと、サブミットの時の名前と、答え（タイプの aiAnswer を通した形。答えていないページには無い）
const SentAnswerSchema = z.strictObject({
  page: z.string().min(1),
  title: z.string(),
  answer: z.unknown().optional(),
})
export type SentAnswer = z.output<typeof SentAnswerSchema>

const AnswerReceiptSchema = z.strictObject({
  id: z.string().min(1), // サブミットしたアンサーシートの id
  book: z.string().min(1), // クエスチョンが入っているブック
  binder: z.string().min(1), // クエスチョン
  title: z.string(), // サブミットの時のクエスチョンの名前
  workroom: z.string().min(1), // 問うたワークルームの id
  answers: z.record(z.string(), z.unknown()), // ページの id → 答え（画面が見せる、答えたままの形）
  sent: z.array(SentAnswerSchema), // 問うたワークルームへ送った答え（ページの順）
  openedAt: z.string(), // アンサーシートを開いた時点
  submittedAt: z.string(),
})
export type AnswerReceipt = z.output<typeof AnswerReceiptSchema>

// 参加した AI に添える件数
const RECEIPTS_SHOWN = 3

// 参加した AI に添える、ワークルーム workroom がサブミットを受けたアンサー控えの文（新しい順に RECEIPTS_SHOWN 件と、残りの件数。読み口 read から。無ければ undefined）
function recentReceiptsText(workroom: string, read: RecordReader): string | undefined {
  const receipts = read
    .find(kit.name("answer-receipt"), [{ key: "workroom", eq: workroom }])
    .flatMap(r => AnswerReceiptSchema.safeParse(r).data ?? [])
    .sort((a, b) => (a.submittedAt < b.submittedAt ? 1 : a.submittedAt > b.submittedAt ? -1 : 0))
  if (receipts.length === 0) return undefined
  const lines = receipts
    .slice(0, RECEIPTS_SHOWN)
    .map(
      r =>
        `- ${idInText(r.id)}: "${r.title}" (question binder ${idInText(r.binder)} in book ${idInText(r.book)}), submitted ${r.submittedAt}`,
    )
  const rest = receipts.length - RECEIPTS_SHOWN
  return (
    `Answers the user submitted to your workroom lately, newest first (read one with read_records, kind ${kit.name("answer-receipt")} and its id, to see the answers again):\n${lines.join("\n")}` +
    (rest > 0 ? `\n(${rest} older)` : "")
  )
}

export const ANSWER_RECEIPT = kit.defineSubject({
  id: "answer-receipt",
  title: "Answer receipt",
  aiDescription:
    "The answers the user submitted on an answer sheet, as they were sent to the workroom that asked (sent: one for each question page in order, with the page's title then), kept with the sheet's id. It does not change. Read it to see answers again, such as when you did not keep the message they came in.",
  record: AnswerReceiptSchema,
  // 問うたワークルーム
  refers: r => [{ subject: WORKROOM.id, id: r.workroom }],
  keys: {
    binder: { type: "text", of: r => r.binder },
    book: { type: "text", of: r => r.book },
    workroom: { type: "text", of: r => r.workroom },
    submittedAt: { type: "text", of: r => r.submittedAt },
  },
  aiBrief: r => `"${r.title}" submitted ${r.submittedAt}`,
  aiList: { order: { key: "submittedAt", dir: "desc" }, limit: 20 },
  // ビジターの窓にも渡す（問いのページとチケットスクリーンで、サブミットした答えを読むだけで見せる）
  shownToVisitors: true,
  // クエスチョン（バインダ）が完全に消えたら、その控えも core が同じ書き込みで消す
  boundEntry: "binder",
  aiJoinedWorkroomReads: [kit.name("answer-receipt")],
  aiJoinedWorkroom: recentReceiptsText,
})

// 問うた 1 回の、画面が見せる物: 答えている途中かキャンセル・取り下げのアンサーシートか、サブミットしたアンサー控え
export type SheetOrReceipt = AnswerSheet | AnswerReceipt

// 問うた 1 回の様子（答えている・サブミットした・キャンセルした・取り下げた）
export type AskedState = AnswerSheet["state"] | "submitted"

// x がアンサー控えか
export const isAnswerReceipt = (x: SheetOrReceipt): x is AnswerReceipt => !("state" in x)

// x の様子
export const askedStateOf = (x: SheetOrReceipt): AskedState => (isAnswerReceipt(x) ? "submitted" : x.state)

// 一番あとに開いた物が無いとき（クエスチョンがまだ問われていない）
export const NO_ANSWER_SHEET = "no-answer-sheet"

// クエスチョンのシート sheets と控え receipts のうち、一番あとに開いた物（決着した物も残すので、問い直すたびに増える。画面はこれを見せる）
export function latestSheetOrReceipt(
  sheets: readonly AnswerSheet[],
  receipts: readonly AnswerReceipt[],
): SheetOrReceipt | typeof NO_ANSWER_SHEET {
  let latest: SheetOrReceipt | typeof NO_ANSWER_SHEET = NO_ANSWER_SHEET
  for (const x of [...sheets, ...receipts]) if (latest === NO_ANSWER_SHEET || x.openedAt >= latest.openedAt) latest = x
  return latest
}
