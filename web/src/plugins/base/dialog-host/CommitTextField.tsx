// 変えたらすぐ書くダイアログの、名前の付いた 1 行の文字の入力Form: 打っている間は書かず、Enter（変換中は除く）か焦点が外れたときと、ダイアログを閉じるときに onCommit で書く。
// onCommit は書いた答えを返す。断られたら（required で空のときも）、打った文字を残して理由を下に出す（もう一度書くまで）。閉じるときに断られたら、理由をトーストで知らせる。
// value が外で変われば（元に戻すなど）、打っていない間はそれを出す。line なら名前の列のある行にし、入力の右に after を置く（基本設定のダイアログ）
import { type ReactNode, useState } from "react"
import { useMessages } from "../../../ui/i18n"
import { NO_REFUSAL } from "../../../ui/plugin"
import { useActions } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { TextField } from "../text/TextField"
import { controlClass, Field, Line, Problem } from "./FormParts"
import { type Done, useRefusalText, useToastRefused } from "./refusal-hooks"
import { useOnUnmount } from "./useOnUnmount"

export function CommitTextField({
  label,
  value,
  disabled = false,
  required = false,
  line = false,
  after,
  onCommit,
}: {
  label: string
  value: string
  disabled?: boolean
  required?: boolean // 空なら書かない（名前など）
  line?: boolean
  after?: ReactNode
  onCommit: (text: string) => Done
}) {
  const t = useMessages(kit)
  const refusalText = useRefusalText()
  const toastRefused = useToastRefused()
  const { showToast } = useActions()
  const [draft, setDraft] = useState<string | null>(null) // 打っている文字（打っていなければ null）
  const [refused, setRefused] = useState<string | typeof NO_REFUSAL>(NO_REFUSAL)
  const commit = (closing: boolean) => {
    if (draft === null) return
    if (draft === value) {
      setDraft(null)
      setRefused(NO_REFUSAL)
      return
    }
    if (required && draft.trim() === "") {
      if (closing) showToast({ kind: "warn", message: kit.message("Enter a name") })
      else setRefused(t("Enter a name"))
      return
    }
    const done = onCommit(draft)
    if (closing) {
      toastRefused(done)
      return
    }
    const why = refusalText(done)
    setRefused(why)
    if (why === NO_REFUSAL) setDraft(null)
  }
  useOnUnmount(() => commit(true), {
    value: draft,
    restore: was => {
      setDraft(was)
      setRefused(NO_REFUSAL)
    },
  })
  const field = (id?: string) => (
    <TextField
      id={id}
      aria-label={id === undefined ? label : undefined}
      className={controlClass}
      value={draft ?? value}
      disabled={disabled}
      onChange={e => setDraft(e.target.value)}
      onBlur={() => commit(false)}
      onKeyDown={e => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) commit(false)
      }}
    />
  )
  if (line)
    return (
      <Line label={label}>
        {field()}
        {after}
        {refused !== NO_REFUSAL && <Problem>{refused}</Problem>}
      </Line>
    )
  return (
    <>
      <Field label={label}>{field}</Field>
      {refused !== NO_REFUSAL && <Problem>{refused}</Problem>}
    </>
  )
}
