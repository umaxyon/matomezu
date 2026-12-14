import { expect, test } from "bun:test"
import { langFontFamily } from "../../web/src/ui/LangSync"

test("言語パックの字体を引用符で囲み、スキンの字体の前に置く", () => {
  expect(langFontFamily(["Microsoft YaHei UI", 'A"B'])).toBe('"Microsoft YaHei UI", "A\\"B", var(--skin-font)')
})
