// 根の要素（html）に CSS の値 name を置くフック。離れた所に描く物どうし（しおりと、その分を空ける帯）が、置いた値を CSS で読む。
// 相手が在るかを :root:has(...) で書くと、画面のどこに要素を足しても、ブラウザが全部の要素のスタイルを計算し直すので、描く側から置く
import { useLayoutEffect } from "react"

export const NO_ROOT_VALUE = "" // 値を置かない

export function useRootValue(name: `--${string}`, value: string): void {
  useLayoutEffect(() => {
    if (value === NO_ROOT_VALUE) return
    const { style } = document.documentElement
    style.setProperty(name, value)
    return () => {
      style.removeProperty(name)
    }
  }, [name, value])
}
