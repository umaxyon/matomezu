// アンサーシートの対象の定義（レコードの形）。アクションと認可ステップは index.ts
import { z } from "zod"
import { idInText } from "../../../core/id-in-text"
import type { RecordReader } from "../../../core/record-source"
import { kit } from "../kit"
import { WORKROOM } from "../participant"

// 答えている・キャンセルした・取り下げた（サブミットすると消え、アンサー控えになる）
const STATES = ["answering", "cancelled", "withdrawn"] as const

const AnswerSheetSchema = z.strictObject({
  id: z.string().min(1),
  book: z.string().min(1), // クエスチョンが入っているブック
  binder: z.string().min(1), // クエスチョン
  workroom: z.string().min(1), // 問うたワークルームの id（サブミットするときに、今の名前で送る）
  state: z.enum(STATES),
  answers: z.record(z.string(), z.unknown()), // ページの id → 答え
  openedAt: z.string(),
  settledAt: z.string().optional(),
})
export type AnswerSheet = z.output<typeof AnswerSheetSchema>

// シート sheet が、利用者の答えを待っているか（答えている途中か）
export const sheetAwaits = (sheet: Pick<AnswerSheet, "state">): boolean => sheet.state === "answering"

// 参加した AI に添える、ワークルーム workroom が開いて答えを待つシートの文（読み口 read から。無ければ undefined）
function awaitingSheetsText(workroom: string, read: RecordReader): string | undefined {
  const lines = read.find(kit.name("answer-sheet"), [{ key: "workroom", eq: workroom }]).flatMap(r => {
    const sheet = AnswerSheetSchema.safeParse(r).data
    return sheet && sheetAwaits(sheet)
      ? [`- sheet ${idInText(sheet.id)}: question binder ${idInText(sheet.binder)} in book ${idInText(sheet.book)}`]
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
  // 参加した AI に、そのワークルームが開いて答えを待つシートを添える（出直した AI が、取り消された問いや答えを待つ問いを見分けるのに）
  aiJoinedWorkroomReads: [kit.name("answer-sheet")],
  aiJoinedWorkroom: awaitingSheetsText,
})
