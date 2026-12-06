// 入力Formが消えるとき（ダイアログを閉じるときなど）に、そのときの run を呼ぶ（打ちかけの文字を書くのに使う。Esc で閉じると焦点が外れないため）
import { useEffect, useRef } from "react"

export function useOnUnmount(run: () => void) {
  const latest = useRef(run)
  latest.current = run
  useEffect(() => () => latest.current(), [])
}
