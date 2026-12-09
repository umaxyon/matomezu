// ページの外で描いた文書（MarkdownDocumentView）に当てる、スキンの値で描くための CSS 変数の組: ページのテーマが値を置かない所（コントロールセンターなど）が、文書を描く要素の style に置く。
// 色はスキンキー（--skin-text など）と、スキンの明暗ごとのコードの色（--skin-code-<種類>）から、ほかは MARKDOWN_DOCUMENT_TOKENS の既定の値で決める。使う所は、自分の見た目の上書きを重ねてよい
import type { CSSProperties } from "react"
import { CODE_COLORS } from "../../../core/color"
import { splitId } from "../../../core/names"
import { MARKDOWN_DOCUMENT_TOKENS } from "./tokens"

// 共通のテーマキー（MARKDOWN_DOCUMENT_TOKENS の fallback）に当たるスキンキー
const SKIN_KEY_OF = {
  text: "text",
  hint: "text-muted",
  line: "border",
  accent: "accent",
  surface: "surface-muted",
} as const

const CODE_COLOR_IDS = new Set(CODE_COLORS.map(kind => `markdown-code-color-${kind}`))

function documentStyle(colorsOnly: boolean): CSSProperties {
  const entries: [string, string][] = []
  for (const t of MARKDOWN_DOCUMENT_TOKENS) {
    if (colorsOnly && "shades" in t && t.shades === "one") continue
    const { name } = splitId(t.id)
    const value =
      "fallback" in t
        ? `var(--skin-${SKIN_KEY_OF[t.fallback]})`
        : CODE_COLOR_IDS.has(name)
          ? `var(--skin-code-${name.slice("markdown-code-color-".length)})`
          : t.value
    entries.push([`--${name}`, value])
  }
  return Object.fromEntries(entries)
}

const ON_SKIN = documentStyle(false)
// ページ上では、色以外の字体・余白などにページの値を使える
const COLORS_ON_SKIN = documentStyle(true)

export const markdownDocumentOnSkin = (colorsOnly = false): CSSProperties => (colorsOnly ? COLORS_ON_SKIN : ON_SKIN)
