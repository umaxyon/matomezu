// 本文の入力Form: 上の辺に枠のつながった装飾のボックス（RichBar）を付けた、複数行の見たまま編集の入力Form（RichInput）。高さは rows 行分から、縦にだけ伸ばせる
import { useRef } from "react"
import { controlClass } from "../dialog-host/FormParts"
import { RichBar } from "./RichBar"
import styles from "./RichBody.module.css"
import { RichInput, type RichInputHandle } from "./RichInput"

export function RichBody({
  id,
  label,
  value,
  rows,
  maxLength,
  onChange,
  onBlur,
  disabled = false,
}: {
  id: string
  label: string
  value: string
  rows: number
  maxLength: number
  onChange: (text: string) => void
  onBlur?: () => void // 焦点が外れたとき（書式のボタンへ移るときは呼ばない）
  disabled?: boolean
}) {
  const ref = useRef<RichInputHandle>(null)
  return (
    <div className={styles.joined}>
      <RichBar target={ref} className={styles.top} disabled={disabled} />
      <RichInput
        marks="rich-heads"
        ref={ref}
        id={id}
        label={label}
        multiline
        className={`${controlClass} ${styles.area}`}
        style={{ height: `calc(${rows}lh + 16px)` }}
        maxLength={maxLength}
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        disabled={disabled}
      />
    </div>
  )
}
