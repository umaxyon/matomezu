// クエスチョン郵便: アンサーシートを開くと、同じ書き込みで利用者に届く郵便の種類（answer-sheet-open が送る）。行き先はクエスチョンの最初のページ
// （サブミットすると、クエスチョンと一緒に行き先を外す。開くのは、控えから決める種類ごとのボタン）。
// 答えている途中の間は、利用者の答えを待つ（awaitsUser。郵便が消えても、そのシートは awaitsUserWithoutMail で待つ）。状態（まだ見ていない・答えている・サブミットした など）は郵便に持たず、郵便箱の行の印がシートか、サブミットしたあとのアンサー控えを読んで決める（questionMailState）
import { z } from "zod"
import { kit } from "../kit"
import { INBOX_SECTION } from "../mail/inbox-section"
import type { Mail } from "../mail/mail"
import { askedStateOf, type SheetOrReceipt } from "./receipt"
import { ANSWER_SHEET, sheetAwaits } from "./sheet"

const QuestionMailSchema = z.strictObject({
  sheet: z.string().min(1), // 開いたアンサーシートの id
  title: z.string().trim().min(1), // 送った時点のクエスチョンの名前
  workTitle: z.string().trim().min(1).optional(), // 送った時点の、問うたワークルームの今の作業の題名（例「M-0549 名前」。作業が無い・名前が引けなければ無い）
})
export type QuestionMailProps = z.output<typeof QuestionMailSchema>

// 受信トレイの区分「質問」: 利用者に答えを求める郵便（クエスチョン郵便と、ほかのプラグインが名乗る種類。用語提案郵便など）が入る。まだ答えていない郵便（未開封・回答中）を上に並べる
export const INBOX_QUESTION = kit.defineEnumValue({
  id: "inbox-question",
  enum: INBOX_SECTION.id,
  title: "Questions",
  aiDescription:
    "Mail that asks the user to answer: the questions an AI asked the user with an answer sheet, and other kinds that name this section (such as term proposals).",
  data: { awaitsUserFirst: true },
})

const QUESTION_MAIL_ID = kit.name("question-mail")

export const QUESTION_MAIL = kit.defineMail({
  id: "question-mail",
  title: "Mail question",
  aiDescription:
    "A question mail: it comes to the user by itself when an answer sheet is opened (answer-sheet-open), pointing at the first page of the question (when the user submits the answers, the question goes and the mail points nowhere). You do not send it.",
  props: QuestionMailSchema,
  inboxSection: INBOX_QUESTION.id,
  aiBrief: (p: QuestionMailProps) => p.title,
  // 郵便箱の題は、クエスチョンの名前。本文は、問うたワークルームの今の作業の題名
  shown: { title: (p: QuestionMailProps) => p.title, body: (p: QuestionMailProps) => p.workTitle ?? "" },
  // シートが答えている途中の間は、利用者の答えを待つ。郵便が消えても、開くのはクエスチョン
  awaitsUserReads: [ANSWER_SHEET.id],
  awaitsUserWithoutMail: (mailbox, read) => {
    const mailed = new Set(mailbox.flatMap(m => (m.mail === QUESTION_MAIL_ID ? [questionMailOf(m.props)?.sheet] : [])))
    return read.find(ANSWER_SHEET.id, [{ key: "state", eq: "answering" }]).flatMap(r => {
      const sheet = ANSWER_SHEET.record.safeParse(r).data
      return sheet && !mailed.has(sheet.id)
        ? [{ id: sheet.id, workroom: sheet.workroom, book: sheet.book, binder: sheet.binder }]
        : []
    })
  },
  awaitsUser: (mail, read) => {
    const p = questionMailOf(mail.props)
    if (!p) return false
    const sheet = ANSWER_SHEET.record.safeParse(read.record(ANSWER_SHEET.id, p.sheet))
    return sheet.success && sheetAwaits(sheet.data)
  },
})

// 郵便 props のクエスチョン郵便の中身（形が合わなければ undefined）
export const questionMailOf = (props: unknown): QuestionMailProps | undefined =>
  QuestionMailSchema.safeParse(props).data

// クエスチョン郵便の行の印の状態: まだ見ていない（シートが答えている途中で、利用者が郵便の行き先を見ていない）・答えている・サブミットした・キャンセルした・取り下げた・シートが無い（クエスチョンが消えた）
export type QuestionMailState = "not-opened" | "answering" | "submitted" | "cancelled" | "withdrawn" | "gone"

// 郵便 mail のシートかアンサー控え asked（どちらも無ければ undefined）から決めた、行の印の状態
export function questionMailState(asked: SheetOrReceipt | undefined, mail: Pick<Mail, "visitedAt">): QuestionMailState {
  if (!asked) return "gone"
  const state = askedStateOf(asked)
  return state === "answering" && !mail.visitedAt ? "not-opened" : state
}
