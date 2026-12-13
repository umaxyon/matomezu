// 行う前に確かめるダイアログの枠: 題と問いの文を出し、［キャンセル］と［実行］を並べる。実行で onRun を呼ぶ。
// 問いの文の下に、行い方の切り替えなどの中身 children を置き、断られたわけ problem があれば出す（自動で整列の確認など）
import { type ReactNode, useId } from "react"
import { Dialog } from "./Dialog"
import { ActionButton, Form, Problem } from "./FormParts"

export function RunDialog({
  title,
  question,
  run,
  cancel,
  problem,
  onRun,
  onClose,
  children,
}: {
  title: string
  question: string
  run: string // 実行のボタンの名前
  cancel: string // キャンセルのボタンの名前
  problem: string | null // 断られたわけ（無ければ null）
  onRun: () => void
  onClose: () => void
  children?: ReactNode
}) {
  const form = useId()
  return (
    <Dialog
      title={title}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{cancel}</ActionButton>
          <ActionButton form={form} primary>
            {run}
          </ActionButton>
        </>
      }
    >
      <Form id={form} ready onSubmit={onRun}>
        <p>{question}</p>
        {children}
        {problem && <Problem>{problem}</Problem>}
      </Form>
    </Dialog>
  )
}
