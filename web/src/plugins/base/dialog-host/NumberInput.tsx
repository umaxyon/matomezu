// 数の入力Form: 打った字を持ち、数として読めて accepts が受ける数なら、打つたびに onTyped で知らせる。外へ出たら（enterLeaves なら Enter でも）、
// 受ける数なら onLeave でその数を知らせて字をその数の字にし、受けない字なら onLeave で NOT_A_NUMBER を知らせて字を value に戻す。
// 字の始めは value を shown で書いた物（無ければそのまま）
import { useState } from "react"

// 打った字が、数として読めないか、受けない数のとき
export const NOT_A_NUMBER = "not-a-number"

export function NumberInput({
  id,
  label,
  value,
  min,
  max,
  step,
  disabled,
  enterLeaves = false,
  shown = String,
  accepts = () => true,
  onTyped,
  onLeave,
}: {
  id?: string
  label?: string // 名前（見える名前の label を htmlFor で付けるなら id を渡し、無くてよい）
  value: number
  min?: number
  max?: number
  step?: number
  disabled?: boolean
  enterLeaves?: boolean // Enter（変換中は除く）で外へ出る（ダイアログの中では Enter で決めるので出さない）
  shown?: (n: number) => string
  accepts?: (n: number) => boolean
  onTyped?: (n: number) => void
  onLeave?: (n: number | typeof NOT_A_NUMBER) => void
}) {
  const [text, setText] = useState(() => shown(value))
  const read = (s: string): number | typeof NOT_A_NUMBER => {
    const n = Number(s)
    return s.trim() === "" || !Number.isFinite(n) || !accepts(n) ? NOT_A_NUMBER : n
  }
  return (
    <input
      id={id}
      aria-label={label}
      type="number"
      min={min}
      max={max}
      step={step}
      value={text}
      disabled={disabled}
      onChange={e => {
        setText(e.target.value)
        const n = read(e.target.value)
        if (n !== NOT_A_NUMBER) onTyped?.(n)
      }}
      onBlur={() => {
        const n = read(text)
        setText(n === NOT_A_NUMBER ? shown(value) : shown(n))
        onLeave?.(n)
      }}
      onKeyDown={e => {
        if (enterLeaves && e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur()
      }}
    />
  )
}
