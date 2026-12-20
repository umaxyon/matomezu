// ページの字の字体の並び: 配る字体（Noto Sans JP・KR・SC・TC）のうち、今の言語の字の字体を先に置く（日本語・韓国語・簡体字・繁体字。ほかの言語は日本語を先に）。
// 字の幅は並びによらず同じ（page-font-widths.ts。字体の間で幅の違う字は、後ろの字体が受け持たない）なので、並びは字の形だけを変える。
// 窓の全体の --page-font に page-font のウィジェットが置く（置かない UI マッピングでは既定の並び: page-font.module.css）。測る字の CSS は font-family にこれを読む
import type { Lang } from "../../../core/i18n/i18n"

const JP = "Noto Sans JP"
const KR = "Noto Sans KR"
const SC = "Noto Sans SC"
const TC = "Noto Sans TC"

// 言語の字（言語タグを補った字の種類）ごとの、先に置く字体
const FIRST: Readonly<Record<string, string>> = { Jpan: JP, Kore: KR, Hans: SC, Hant: TC }

// 言語 lang の字体の名前の並び（引用符の無い名前。先頭が今の言語の字の字体）
export function pageFonts(lang: Lang): readonly string[] {
  let script: string | undefined
  try {
    script = new Intl.Locale(lang).maximize().script
  } catch {
    script = undefined
  }
  const first = (script && FIRST[script]) ?? JP
  return [first, ...[JP, KR, SC, TC].filter(f => f !== first)]
}

// 言語 lang の字体の並び（font-family の値）
export function pageFontFamily(lang: Lang): string {
  return [...pageFonts(lang).map(f => `"${f}"`), "sans-serif"].join(", ")
}
