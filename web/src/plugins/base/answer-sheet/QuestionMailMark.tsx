// クエスチョン郵便の、受信トレイの行の印: 郵便が指すアンサーシート（サブミットしたあとは同じ id のアンサー控え）を読み、未開封・回答中・完了・答えずに閉じた・取り下げ・問いが消えた、のどれかを出す（郵便に共通の様子は MailStateMark で）
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { kit } from "../kit"
import { type MailAnswerState, MailMarkLabel, MailStateMark } from "../mail/MailMark"
import type { MailMarkProps } from "../mail/slots"
import { ANSWER_RECEIPT, ANSWER_SHEET } from "."
import { type QuestionMailState, questionMailOf, questionMailState } from "./question-mail"

// 共通の様子（MailStateMark）に当たる状態は、その言葉で出す。答えずに閉じた・問いが消えたは、クエスチョン郵便だけの言葉
const COMMON = {
  "not-opened": "not-opened",
  answering: "answering",
  submitted: "done",
  withdrawn: "withdrawn",
} as const satisfies Partial<Record<QuestionMailState, MailAnswerState>>
const OWN = { cancelled: "Question cancelled", gone: "Question gone" } as const

export function QuestionMailMark({ mail }: MailMarkProps) {
  const t = useMessages(kit)
  const sheetId = questionMailOf(mail.props)?.sheet
  const record = useMatomezuState(s => (sheetId === undefined ? undefined : s.records[ANSWER_SHEET.id]?.[sheetId]))
  const receipt = useMatomezuState(s => (sheetId === undefined ? undefined : s.records[ANSWER_RECEIPT.id]?.[sheetId]))
  if (sheetId === undefined) return null
  const asked = ANSWER_SHEET.record.safeParse(record).data ?? ANSWER_RECEIPT.record.safeParse(receipt).data
  const state = questionMailState(asked, mail)
  return state === "cancelled" || state === "gone" ? (
    <MailMarkLabel text={t(OWN[state])} />
  ) : (
    <MailStateMark state={COMMON[state]} />
  )
}
