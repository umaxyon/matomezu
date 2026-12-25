import { expect, test } from "bun:test"
import { textWidth } from "../../../../web/src/plugins/base"
import {
  EMPTY_TEXT_WIDTH,
  TEXT_LINE_HEIGHT,
  textBoxInset,
  textDrawnVAlign,
  textFitSize,
  textFrameLines,
  textLinesHeight,
  textVShift,
  wrapsIn,
} from "../../../../web/src/plugins/items/slide/text-fit"

const font = (size: number) => ({ size, weight: 400 as const })

test("折り返さない枠: 空は空の幅と 1 行の高さ、文字があれば最長行の幅に合わせ、改行で高さが行の数になる", () => {
  expect(textFitSize("", { fontSize: 24 }, null)).toEqual({ w: EMPTY_TEXT_WIDTH, h: Math.ceil(24 * TEXT_LINE_HEIGHT) })
  const one = textFitSize("abcd", { fontSize: 24 }, null)
  expect(one.w).toBe(Math.ceil(textWidth("abcd", font(24))) + 2)
  const two = textFitSize("abcd\nab", { fontSize: 24 }, null)
  expect(two.w).toBe(one.w)
  expect(two.h).toBe(Math.ceil(2 * 24 * TEXT_LINE_HEIGHT))
})

test("折り返す枠: 幅は枠のまま、高さだけ折り返した行の数に合う", () => {
  const w = Math.ceil(textWidth("あいうえお", font(24)))
  const fit = textFitSize("あいうえおかきくけこ", { fontSize: 24 }, w)
  expect(fit.w).toBe(w)
  expect(fit.h).toBe(Math.ceil(2 * 24 * TEXT_LINE_HEIGHT))
})

test("始めから折り返している枠かは、枠の幅より長い行があるかで決まる", () => {
  const w = Math.ceil(textWidth("abcd", font(24)))
  expect(wrapsIn("abcd", { fontSize: 24 }, w)).toBe(false)
  expect(wrapsIn("abcdefgh", { fontSize: 24 }, w)).toBe(true)
  expect(wrapsIn("ab\nabcdefgh", { fontSize: 24 }, w)).toBe(true)
})

test("箱のある文字枠は、字の大きさの半分の余白と枠の太さだけ内側に字を置き、寄せる大きさもその分広い", () => {
  const plain = { fontSize: 24 }
  const boxed = { fontSize: 24, box: { form: "rounded" as const, width: 2 } }
  expect(textBoxInset(plain)).toBe(0)
  expect(textBoxInset(boxed)).toBe(12 + 2)
  expect(textBoxInset({ fontSize: 24, box: { stroke: "none" as const } })).toBe(12) // 枠を描かなければ余白だけ
  const one = textFitSize("abcd", plain, null)
  expect(textFitSize("abcd", boxed, null)).toEqual({ w: one.w + 28, h: Math.ceil(24 * TEXT_LINE_HEIGHT + 28) })
  // 折り返す幅も、字を置ける幅（文字枠の幅から両側の空きを引いた幅）で測る
  const w = Math.ceil(textWidth("abcd", font(24)))
  expect(wrapsIn("abcd", boxed, w + 28)).toBe(false)
  expect(wrapsIn("abcd", boxed, w)).toBe(true)
  expect(textFrameLines("abcdefgh", boxed, w + 28)).toEqual(textFrameLines("abcdefgh", plain, w))
})

test("縦の位置: 枠が字より高いときは寄せた所へずらし、入りきらないときは上寄せのまま", () => {
  const look = { fontSize: 24 }
  const fit = textFitSize("a", look, 200)
  expect(textDrawnVAlign("a", look, { w: 200, h: fit.h + 40 }, "bottom")).toBe("bottom")
  expect(textDrawnVAlign("a", look, { w: 200, h: fit.h - 4 }, "bottom")).toBe("top")
  expect(textVShift(fit.h + 40, 0, fit.h, "top")).toBe(0)
  expect(textVShift(fit.h + 40, 0, fit.h, "middle")).toBe(20)
  expect(textVShift(fit.h + 40, 0, fit.h, "bottom")).toBe(40)
  expect(textLinesHeight(0, 24)).toBe(24 * TEXT_LINE_HEIGHT)
  expect(textLinesHeight(2, 24)).toBe(2 * 24 * TEXT_LINE_HEIGHT)
})
