// 描いた文書で、段落の中の改行 1 つをどう見せるか（利用者の設定の項目）: 改行にするか、GFM のとおり空白にするか。
// 原文の読み方（parseMarkdown）は変えず、描くときの見た目で分ける（MarkdownDocumentView.tsx）。印刷も同じ見た目で測って切る。
// 描いた文書を使う所が、この設定の値を渡して描く
import { z } from "zod"
import { kit } from "../kit"

const SoftBreakSchema = z.enum(["line-break", "space"])
export type SoftBreak = z.infer<typeof SoftBreakSchema>

export const SOFT_BREAK = kit.defineSetting({
  id: "soft-break",
  shownToVisitors: true,
  title: "Line breaks in a paragraph",
  help: kit.message("How a single line break inside a paragraph looks. In GFM it becomes a space that joins the lines"),
  schema: SoftBreakSchema,
  default: "line-break",
  optionTitles: { "line-break": kit.message("Line break"), space: kit.message("Space (GFM)") },
})

// 設定の値（形に合わない値なら既定）
export function softBreakOf(value: unknown): SoftBreak {
  const parsed = SoftBreakSchema.safeParse(value)
  return parsed.success ? parsed.data : SOFT_BREAK.default
}
