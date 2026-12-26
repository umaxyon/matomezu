// プロジェクト設定の一覧（レーン・チケットタグ）の行を、ダイアログの中で持つフック。片付け方は settings-rows の純関数。
// blank は、足す行の、鍵と名前とプロンプトを除いた中身。
// unfinished は行の書きかけの文字、restore はそれを行に戻す関数（書きかけ置き場に預けるのはダイアログ）。
// add は名前の空の行を足し、その行の名前の入力Formに入る（nameRef を名前の入力Formに付ける）。leave は名前の入力Formを離れた行を片付ける
import { useEffect, useRef, useState } from "react"
import { changeRow, type LaneRow, leaveRow, moveRow, type TagRow, unfinishedRowsText, withUnfinishedRows } from "./rows"

// 足す行の、鍵と名前とプロンプトを除いた中身（行の種類ごとに）
type Blank<R> = R extends { prompt: string } ? Omit<R, "key" | "name" | "prompt"> : never

export function useEditableRows<R extends LaneRow | TagRow>(initial: () => R[], blank: Blank<R>) {
  const [opened] = useState<R[]>(initial)
  const [rows, setRows] = useState<R[]>(opened)
  const next = useRef(1)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const focusRef = useRef<HTMLInputElement>(null)

  // 足した行の名前の入力Formに入る（行が描かれてから）
  useEffect(() => {
    if (focusKey === null) return
    focusRef.current?.focus()
    setFocusKey(null)
  }, [focusKey])

  const change = (key: string, patch: Partial<R>) => setRows(list => changeRow(list, key, patch))
  const added = (texts: { name: string; prompt: string }) =>
    ({ ...blank, ...texts, key: `new-${next.current++}` }) as unknown as R
  const add = () => {
    const row = added({ name: "", prompt: "" })
    setRows(list => [...list, row])
    setFocusKey(row.key)
    return row.key
  }
  const unfinished = unfinishedRowsText(opened, rows)
  const restore = (text: string) => setRows(withUnfinishedRows(rows, text, added))
  const leave = (key: string) => setRows(list => leaveRow(list, key))
  const move = (dragging: string, over: string) => setRows(list => moveRow(list, dragging, over))
  const nameRef = (key: string) => (key === focusKey ? focusRef : undefined)
  const apply = (f: (rows: readonly R[]) => R[]) => setRows(list => f(list)) // 行の並びを純関数で直す（完了のレーンにした行を small にするなど）

  return { rows, change, add, leave, move, nameRef, apply, unfinished, restore }
}

export type EditableRows<R extends LaneRow | TagRow> = ReturnType<typeof useEditableRows<R>>
