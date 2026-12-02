// アンサーシートの対象の定義（レコードの形）。アクションと認可ステップは index.ts
import { z } from "zod"
import { kit } from "../kit"
import { WORKROOM } from "../participant"

// 答えている・サブミットした・キャンセルした・取り下げた
const STATES = ["answering", "submitted", "cancelled", "withdrawn"] as const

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

export const ANSWER_SHEET = kit.defineSubject({
  id: "answer-sheet",
  title: "Answer sheet",
  aiDescription:
    "The user's answers to a question (a binder of question pages), one for each time it is asked (open one with answer-sheet-open). You cannot read it: the answers come to you as a message when the user submits them.",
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
})
