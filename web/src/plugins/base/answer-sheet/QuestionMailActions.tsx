// クエスチョン郵便の、郵便箱の画面の選んだ郵便の下の行: サブミットしたあと（控えが在るとき）だけ、問いを見返すボタンを出す。
// 問うた作業の種類がサブミットした問いの開き方を名乗っていれば「種類「名前」へ →」でその作業へ（チケットならチケットスクリーンの右の枠）。ほかは［控えを見る］で控えのダイアログ
import { useCallback, useState } from "react"
import { useMessages, useT } from "../../../ui/i18n"
import { PluginViewBoundary } from "../../../ui/plugin-view-boundary"
import { useLayout, useMatomezuState } from "../../../ui/store-context"
import { useActions, useCoreCatalog, useUiCatalog } from "../../../ui/view-hooks"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import type { MailActionsProps } from "../mail/slots"
import { type AskedRef, QUESTION_OPENERS, type QuestionOpener, questionMailWay } from "../question-open/ui"
import { openerOf, useBookWork } from "../record-open/ui"
import { EmojiText } from "../text/EmojiText"
import { belowOf, type Choice, ChoiceBubble } from "../utils/ChoiceBubble"
import { RECEIPT_DIALOG } from "./dialogs"
import { questionMailOf } from "./question-mail"
import { ANSWER_RECEIPT } from "./receipt"

export function QuestionMailActions({ mail }: MailActionsProps) {
  const sheet = questionMailOf(mail.props)?.sheet
  const book = useMatomezuState(s =>
    sheet === undefined ? undefined : ANSWER_RECEIPT.record.safeParse(s.records[ANSWER_RECEIPT.id]?.[sheet]).data?.book,
  )
  if (sheet === undefined || book === undefined) return null
  return <QuestionMailButton sheet={sheet} book={book} />
}

// アンサー控え sheet（ワーカーブック book の問い）の郵便のボタン: 問うた作業の開き方が在ればそれで開き、無ければ控えを見る
function QuestionMailButton({ sheet, book }: { sheet: string; book: string }) {
  const t = useMessages(kit)
  const work = useBookWork(book)
  const placed: readonly string[] = useLayout().slots[QUESTION_OPENERS] ?? []
  const opener = openerOf(placed, useUiCatalog().widgets, work.subject, "questionOpener")
  const { openDialog } = useActions()
  const way = questionMailWay(true, work.subject !== "" && opener !== undefined)
  if (way === "receipt" || !opener)
    return (
      <ActionButton onClick={() => openDialog(RECEIPT_DIALOG.id, { receipt: sheet })}>
        {t("See the receipt")}
      </ActionButton>
    )
  // 作業の種類の開き方のフックが投げたら、ボタンを出さない
  return (
    <PluginViewBoundary origin={{ kind: kit.name("question-opener"), id: work.subject }} fallback={null}>
      <WorkButton opener={opener} asked={{ work: { kind: work.subject, id: work.id }, sheet }} name={work.label} />
    </PluginViewBoundary>
  )
}

// 「種類「名前」へ →」: 問うた作業の開き方で開く（開き方を選ばせるなら、押した所の下に吹き出し）
function WorkButton({ opener, asked, name }: { opener: QuestionOpener; asked: AskedRef; name: string }) {
  const t = useMessages(kit)
  const tt = useT()
  const kind = useCoreCatalog().subjects.get(asked.work.kind)
  const open = opener.useOpen()
  const [choosing, setChoosing] = useState<{ choices: readonly Choice[]; at: { x: number; y: number } } | null>(null)
  const close = useCallback(() => setChoosing(null), [])
  return (
    <>
      <ActionButton
        primary
        onClick={e => {
          const opened = open(asked)
          if (opened !== "opened")
            setChoosing({
              choices: opened,
              at: e.detail === 0 ? belowOf(e.currentTarget) : { x: e.clientX, y: e.clientY },
            })
        }}
      >
        <EmojiText text={t("Go to {kind} “{name}”", { kind: kind ? tt(kind.title) : "", name })} />
        <span aria-hidden="true"> →</span>
      </ActionButton>
      {choosing && <ChoiceBubble choices={choosing.choices} at={choosing.at} onClose={close} />}
    </>
  )
}
