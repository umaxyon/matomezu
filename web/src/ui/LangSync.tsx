// 文書の言語（<html lang>）を今の言語に合わせ、その言語のパックが字体を書いていれば、matomezu 外観枠の字体の前に置く（--skin-lang-font。skin.css の body が読む）
import { useEffect } from "react"
import { useInstance, useMatomezuState } from "./store-context"

// 字体の名前の並び → スキンの字体より前に置く font-family の値（名前は引用符で囲む）
export function langFontFamily(fonts: readonly string[]): string {
  return [...fonts.map(f => `"${f.replace(/["\\]/g, "\\$&")}"`), "var(--skin-font)"].join(", ")
}

export function LangSync() {
  const {
    catalog: { core: catalog },
  } = useInstance()
  const lang = useMatomezuState(s => s.lang)
  useEffect(() => {
    const root = document.documentElement
    root.lang = lang
    const fonts = catalog.screenFonts.get(lang)
    if (fonts) root.style.setProperty("--skin-lang-font", langFontFamily(fonts))
    else root.style.removeProperty("--skin-lang-font")
  }, [lang, catalog])
  return null
}
