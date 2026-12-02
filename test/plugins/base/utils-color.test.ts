// 物に付ける色の書き方と、テーマキーの値を使う CSS の値（base の utils/color.ts・theme-var.ts）

import { expect, test } from "bun:test"
import { isPaletteName } from "../../../web/src/plugins/base/utils/color"
import { themeVar } from "../../../web/src/plugins/base/utils/theme-var"

test("代表色の名前は 6 つの役割だけ", () => {
  expect(isPaletteName("primary")).toBe(true)
  expect(isPaletteName("#ffffff")).toBe(false)
})

test("テーマキーの値を使う CSS の値: 土台のテーマキーは var(--theme-<名前>)、プラグインのテーマキーは見た目の中の var(--<名前>)", () => {
  expect(themeVar("palette.primary.ink")).toBe("var(--theme-palette-primary-ink)")
  expect(themeVar("ex3:star-fill")).toBe("var(--star-fill)")
})
