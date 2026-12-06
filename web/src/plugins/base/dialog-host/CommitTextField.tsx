// 変えたらすぐ書くダイアログの、名前の付いた 1 行の文字の入力Form: 打っている間は書かず、Enter（変換中は除く）か焦点が外れたときと、ダイアログを閉じるときに onCommit で書く。
// onCommit が書けない理由（訳した文）を返せば、打った文字を残して下に出す（もう一度書くまで）。value が外で変われば（元に戻すなど）、打っていない間はそれを出す
import { useEffect, useRef, useState } from "react"
import { NO_REFUSAL } from "../../../ui/plugin"
import { TextField } from "../text/TextField"
import { controlClass, Field, Problem } from "./FormParts"

export function CommitTextField({
  label,
  value,
  disabled = false,
  onCommit,
}: {
  label: string
  value: string
  disabled?: boolean
  onCommit: (text: string) => string | typeof NO_REFUSAL
}) {
  const [draft, setDraft] = useState<string | null>(null) // 打っている文字（打っていなければ null）
  const [refused, setRefused] = useState<string | typeof NO_REFUSAL>(NO_REFUSAL)
  const commit = () => {
    if (draft === null) return
    if (draft === value) {
      setDraft(null)
      setRefused(NO_REFUSAL)
      return
    }
    const why = onCommit(draft)
    setRefused(why)
    if (why === NO_REFUSAL) setDraft(null)
  }
  // 閉じるときに打ちかけの文字を書く（Esc で閉じると焦点が外れないため）
  const latest = useRef(commit)
  latest.current = commit
  useEffect(() => () => latest.current(), [])
  return (
    <>
      <Field label={label}>
        {id => (
          <TextField
            id={id}
            className={controlClass}
            value={draft ?? value}
            disabled={disabled}
            onChange={e => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={e => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) commit()
            }}
          />
        )}
      </Field>
      {refused !== NO_REFUSAL && <Problem>{refused}</Problem>}
    </>
  )
}
