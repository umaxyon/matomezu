// 名前の入力Form のキー（チケットの名前・レーンとタグの名前・ストーリー名）: Enter で決め、esc が "revert" なら Esc で直す前に戻す。
// どちらも入力Form を離れる（blur）ことで終え、終わり方は離れたときに endOf で受ける（終わり方を 1 か所にし、二度片付けない）。字を組んでいる間のキーは見ない
import { type KeyboardEvent, useRef } from "react"

type NameEnd = "commit" | "revert"

export function useNameKeys(esc: "revert" | "keep") {
  const ending = useRef<NameEnd>("commit")
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key !== "Enter" && !(e.key === "Escape" && esc === "revert")) return
    e.preventDefault()
    e.stopPropagation()
    ending.current = e.key === "Escape" ? "revert" : "commit"
    e.currentTarget.blur()
  }
  const endOf = (): NameEnd => {
    const end = ending.current
    ending.current = "commit"
    return end
  }
  return { onKeyDown, endOf }
}
