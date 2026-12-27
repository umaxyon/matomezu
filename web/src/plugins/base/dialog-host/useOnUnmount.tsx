// 入力Formが消えるとき（ダイアログを閉じるときなど）に、そのときの run を呼ぶ（打ちかけの文字を書くのに使う。Esc で閉じると焦点が外れないため）。
// 打ちかけの値と、それを戻す関数を undo で渡せば、内蔵ブラウザで AI が打ったかもしれない字を戻し、閉じるときに利用者の物として書かない（ui/unfinished-hooks.ts の useUndoPaneTyping）
import { useEffect, useRef } from "react"
import { useUndoPaneTyping } from "../../../ui/unfinished-hooks"

export function useOnUnmount<T>(run: () => void, undo?: { value: T; restore: (value: T) => void }) {
  const latest = useRef(run)
  latest.current = run
  useEffect(() => () => latest.current(), [])
  useUndoPaneTyping("", undo?.value, value => undo?.restore(value as T))
}
