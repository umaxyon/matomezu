// Markdown の原文の範囲の、画面に見える字（base/markdown/visible-text.ts）
import { expect, test } from "bun:test"
import { parseMarkdown } from "../../../web/src/plugins/base/markdown/parse"
import { visibleTextIn } from "../../../web/src/plugins/base/markdown/visible-text"

// 原文 md の中の字 s の所の、見える字（空白は 1 つに）
const shown = (md: string, s: string) => {
  const start = md.indexOf(s)
  return visibleTextIn(parseMarkdown(md), start, start + s.length)
    .replace(/\s+/g, " ")
    .trim()
}

test("強調・リンクの記号と、見出し・リストの記号を外す。原文と同じ並びの字はかかる所だけ", () => {
  const md = "## 題\n\n- **太**字と [リンク](https://example.com) と _斜_\n"
  expect(shown(md, md)).toBe("題 太字と リンク と 斜")
  expect(shown(md, "字と [リ")).toBe("字と リ")
})

test("コードとエスケープ・文字参照を含む字は、かかる所だけ入る。画像の代わりの字と脚注の番号は入れない", () => {
  const md = "a `code` b \\* c ![絵](x.png) d[^1] &amp;e\n\n[^1]: 注\n"
  expect(shown(md, "a `code` b \\* c ![絵](x.png) d[^1]")).toBe("a code b * c d")
  expect(shown(md, "ode` b")).toBe("ode b")
  expect(shown(md, "* c")).toBe("* c")
  expect(shown(md, "amp;e")).toBe("&e")
  expect(shown(md, "注")).toBe("注")
})

test("表のセルとコードの塊。段落の境目は区切る", () => {
  const md = "| A | B |\n| - | - |\n| 1 | 2 |\n\n```\nx = 1\n```\n\n一\n\n二\n"
  expect(shown(md, "| A | B |\n| - | - |\n| 1 | 2 |")).toBe("A B 1 2")
  expect(shown(md, "```\nx = 1\n```")).toBe("x = 1")
  expect(shown(md, "= 1\n```")).toBe("= 1")
  expect(shown(md, "一\n\n二")).toBe("一 二")
})
