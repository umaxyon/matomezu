// クエスチョン郵便の、郵便箱の画面の選んだ郵便の下の行: サブミットしたあと（控えが在るとき）だけ、問いを見返すボタンを出す。
// 問うた作業の種類がサブミットした問いの開き方を名乗っていれば「種類「名前」へ →」でその作業へ（チケットならチケットスクリーンの右の枠）。ほかは［控えを見る］で控えのダイアログ
import { NO_RECORD } from "../../../core/records"
import { useMessages, useT } from "../../../ui/i18n"
import { useRecord } from "../../../ui/record-hooks"
import { useActions, useCoreCatalog } from "../../../ui/view-hooks"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import type { MailActionsProps } from "../mail/slots"
import { AskedOpener } from "../question-open/ui"
import { useBookWork } from "../record-open/ui"
import { EmojiText } from "../text/EmojiText"
import { RECEIPT_DIALOG } from "./dialogs"
import { questionMailOf } from "./question-mail"
import { ANSWER_RECEIPT } from "./receipt"

export function QuestionMailActions({ mail }: MailActionsProps) {
  const sheet = questionMailOf(mail.props)?.sheet
  const receipt = useRecord(ANSWER_RECEIPT.id, sheet ?? "")
  if (sheet === undefined || receipt === NO_RECORD) return null
  return <QuestionMailButton sheet={sheet} book={receipt.book} />
}

// アンサー控え sheet（ワーカーブック book の問い）の郵便のボタン: 問うた作業の開き方が在ればそれで開き、無ければ控えを見る
function QuestionMailButton({ sheet, book }: { sheet: string; book: string }) {
  const t = useMessages(kit)
  const tt = useT()
  const work = useBookWork(book)
  const kind = useCoreCatalog().subjects.get(work.subject)
  const { openDialog } = useActions()
  return (
    <AskedOpener
      asked={{ work: { kind: work.subject, id: work.id }, sheet }}
      fallback={
        <ActionButton onClick={() => openDialog(RECEIPT_DIALOG.id, { receipt: sheet })}>
          {t("See the receipt")}
        </ActionButton>
      }
    >
      {onClick => (
        <ActionButton primary onClick={onClick}>
          <EmojiText text={t("Go to {kind} “{name}”", { kind: kind ? tt(kind.title) : "", name: work.label })} />
          <span aria-hidden="true"> →</span>
        </ActionButton>
      )}
    </AskedOpener>
  )
}
