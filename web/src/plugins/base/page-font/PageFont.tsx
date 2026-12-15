// ページの字の字体のビュー（何も描かない）: 窓の全体の --page-font を今の言語の並び（page-font.ts）にし、並びの先頭の字体のよく使う字を先に読ませる。
// 裏窓にも置く（drawPageLayout。裏窓は字を先に読まないので、並びを置くだけ）

import { useLayoutEffect } from "react"
import { useMatomezuState } from "../../../ui/store-context"
import { pageFontFamily, pageFonts } from "../text/page-font"
import { usePreloadFont } from "../window-io/hooks"

export function PageFont() {
  const lang = useMatomezuState(s => s.lang)
  const preloadFont = usePreloadFont()
  // 描く前に置く（裏窓は、描いた物が画面に出たら撮る）
  useLayoutEffect(() => {
    const root = document.documentElement
    root.style.setProperty("--page-font", pageFontFamily(lang))
    const first = pageFonts(lang)[0]
    if (first) preloadFont(first)
    return () => {
      root.style.removeProperty("--page-font")
    }
  }, [lang, preloadFont])
  return null
}
