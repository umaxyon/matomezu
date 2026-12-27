// 自動で整列の確認のダイアログの枠: 整列してよいかを聞き、実行で onRun を呼ぶ。行い方の切り替え option があれば、最初はオフで出し、onRun に渡す。
// onRun が断られたわけを返したら、閉じずに出す。文言と行うアクションは、使うページのタイプが渡す
import { useState } from "react"
import { NO_REFUSAL } from "../../../ui/plugin"
import { rowClass, Switch } from "./FormParts"
import { RunDialog } from "./RunDialog"

export function AlignDialogFrame({
  title,
  question,
  run,
  cancel,
  option,
  onRun,
  onClose,
}: {
  title: string
  question: string
  run: string // 実行のボタンの名前
  cancel: string // キャンセルのボタンの名前
  option?: string // 切り替えの名前（無ければ切り替えを出さない）
  onRun: (on: boolean) => string | typeof NO_REFUSAL // 断られたわけ（行えたら NO_REFUSAL）
  onClose: () => void
}) {
  const [on, setOn] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  const start = () => {
    const problem = onRun(on && option !== undefined)
    if (problem === NO_REFUSAL) onClose()
    else setRefused(problem)
  }
  return (
    <RunDialog
      title={title}
      question={question}
      run={run}
      cancel={cancel}
      problem={refused}
      onRun={start}
      onClose={onClose}
    >
      {option !== undefined && (
        <div className={rowClass}>
          <span>{option}</span>
          <Switch label={option} checked={on} onChange={setOn} />
        </div>
      )}
    </RunDialog>
  )
}
