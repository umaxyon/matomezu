// クエスチョン郵便の、受信トレイの行の印: 郵便が指すアンサーシート（サブミットしたあとは同じ id のアンサー控え）を読み、未開封・回答中・完了・答えずに閉じた・取り下げ・問いが消えた、のどれかを出す
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { kit } from "../kit"
import type { MailMarkTone } from "../mail/MailMark"
import { MailMarkLabel } from "../mail/MailMark"
import type { MailMarkProps } from "../mail/slots"
import { ANSWER_RECEIPT, ANSWER_SHEET } from "."
import { type QuestionMailState, questionMailOf, questionMailState } from "./question-mail"

const SHOWN = {
  "not-opened": { text: "Question not opened", tone: "warn" },
  answering: { text: "Question answering", tone: "accent" },
  submitted: { text: "Question submitted", tone: "success" },
  cancelled: { text: "Question cancelled" },
  withdrawn: { text: "Question withdrawn" },
  gone: { text: "Question gone" },
} as const satisfies Record<
  QuestionMailState,
  {
    text:
      | "Question not opened"
      | "Question answering"
      | "Question submitted"
      | "Question cancelled"
      | "Question withdrawn"
      | "Question gone"
    tone?: MailMarkTone
  }
>

export function QuestionMailMark({ mail }: MailMarkProps) {
  const t = useMessages(kit)
  const sheetId = questionMailOf(mail.props)?.sheet
  const record = useMatomezuState(s => (sheetId === undefined ? undefined : s.records[ANSWER_SHEET.id]?.[sheetId]))
  const receipt = useMatomezuState(s => (sheetId === undefined ? undefined : s.records[ANSWER_RECEIPT.id]?.[sheetId]))
  if (sheetId === undefined) return null
  const asked = ANSWER_SHEET.record.safeParse(record).data ?? ANSWER_RECEIPT.record.safeParse(receipt).data
  const shown: { text: (typeof SHOWN)[QuestionMailState]["text"]; tone?: MailMarkTone } =
    SHOWN[questionMailState(asked, mail)]
  return <MailMarkLabel text={t(shown.text)} tone={shown.tone} />
}
