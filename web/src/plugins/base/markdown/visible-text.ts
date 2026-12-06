// Markdown の原文を読んだ形の、画面に見える字（描いた文書の字。記号・エスケープを外した字）
import type { MarkdownBlock, MarkdownDocument, MarkdownInline, MarkdownRange } from "./parse"

// 文中の字 text が、原文と同じ字の並びか（エスケープ・実体参照を含まない）。同じ並びなら、字ごとに原文の位置が引ける
export const isSourceText = (text: { value: string; range: MarkdownRange }): boolean =>
  text.range.end - text.range.start === text.value.length

// 読んだ文書 doc の、原文の [start, end) にある画面に見える字。ブロックの境目と改行は改行で区切る。
// 原文と同じ字の並びの字は、かかる所だけを切り出す。ほかの字（エスケープを含む字・コード・生の HTML）は、範囲がまるごと入るときだけ入れる。
// 画像の代わりの字と脚注の番号は入れない（描いた文書で字として選べない）
export function visibleTextIn(doc: MarkdownDocument, start: number, end: number): string {
  let out = ""
  const meets = (r: MarkdownRange) => r.start < end && start < r.end
  const inside = (r: MarkdownRange) => start <= r.start && r.end <= end
  const inline = (i: MarkdownInline) => {
    if (!meets(i.range)) return
    switch (i.kind) {
      case "text":
        if (isSourceText(i))
          out += i.value.slice(
            Math.max(start, i.range.start) - i.range.start,
            Math.min(end, i.range.end) - i.range.start,
          )
        else if (inside(i.range)) out += i.value
        return
      case "inlineCode":
        if (inside(i.range)) out += i.value
        return
      case "strong":
      case "emphasis":
      case "delete":
      case "link":
        for (const c of i.children) inline(c)
        return
      case "break":
        out += "\n"
        return
      case "image":
      case "footnoteReference":
        return
    }
  }
  const inlines = (children: readonly MarkdownInline[]) => {
    for (const c of children) inline(c)
    out += "\n"
  }
  const block = (b: MarkdownBlock) => {
    if (!meets(b.range)) return
    switch (b.kind) {
      case "paragraph":
      case "heading":
        inlines(b.children)
        return
      case "blockquote":
        for (const c of b.children) block(c)
        return
      case "list":
        for (const item of b.items) for (const c of item.children) block(c)
        return
      case "code":
      case "html":
        if (inside(b.range)) out += `${b.value}\n`
        return
      case "table":
        for (const cell of [...b.head, ...b.body.flat()]) if (meets(cell.range)) inlines(cell.children)
        return
      case "thematicBreak":
        return
    }
  }
  for (const b of doc.blocks) block(b)
  for (const f of doc.footnotes) for (const b of f.children) block(b)
  return out
}
