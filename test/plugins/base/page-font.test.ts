// ページの字の字体の並び（base/text/page-font.ts）: 今の言語の字の字体を先に、ほかは日本語を先に。窓の全体の既定（page-font.module.css。page-font のウィジェットが今の言語の並びで替える）は日本語を先にした並び
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { pageFontFamily } from "../../../web/src/plugins/base/text/page-font"

test("今の言語の字の字体を先に置き、ほかの言語と読めない言語は日本語を先に置く", () => {
  const first = (lang: string) => pageFontFamily(lang).split(", ")[0]
  expect(first("ja")).toBe('"Noto Sans JP"')
  expect(first("ko")).toBe('"Noto Sans KR"')
  expect(first("zh-CN")).toBe('"Noto Sans SC"')
  expect(first("zh-TW")).toBe('"Noto Sans TC"')
  expect(first("zh-HK")).toBe('"Noto Sans TC"')
  for (const lang of ["en", "de", "fr", "", "not a tag"]) expect(first(lang)).toBe('"Noto Sans JP"')
  expect(pageFontFamily("ko")).toBe('"Noto Sans KR", "Noto Sans JP", "Noto Sans SC", "Noto Sans TC", sans-serif')
})

test("窓の全体の既定の並びは、日本語を先にした並びと同じ", () => {
  const css = readFileSync(join(import.meta.dir, "../../../web/src/plugins/base/text/page-font.module.css"), "utf8")
  expect(/--page-font:\s*([^;]*);/.exec(css)?.[1]).toBe(pageFontFamily("en"))
})
