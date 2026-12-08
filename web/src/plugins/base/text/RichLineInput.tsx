// 1 行の文字の装飾を読む文字（キャプション・名前など）の入力Form: 1 行の見たまま編集の入力Form（RichInput）と、その上の装飾のボックス（RichBar）
import { useRef } from "react"
import { controlClass } from "../dialog-host/FormParts"
import { RichBar } from "./RichBar"
import { RichInput, type RichInputHandle } from "./RichInput"

export function RichLineInput({
  id,
  label,
  value,
  onChange,
  placeholder,
  autoFocus,
}: {
  id: string
  label: string
  value: string
  onChange: (text: string) => void
  placeholder?: string
  autoFocus?: boolean
}) {
  const ref = useRef<RichInputHandle>(null)
  return (
    <div>
      <RichBar target={ref} />
      <RichInput
        marks="rich"
        ref={ref}
        id={id}
        label={label}
        multiline={false}
        className={controlClass}
        value={value}
        autoFocus={autoFocus}
        placeholder={placeholder}
        onChange={onChange}
      />
    </div>
  )
}
